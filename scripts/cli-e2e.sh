#!/usr/bin/env bash
# End-to-end test of the `ph` management CLI and local commands against temporary servers.
set -euo pipefail

REPO_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
BIN="${1:-${POSTHOOK_BIN:-$REPO_ROOT/ph}}"
case "$BIN" in
	/*) ;;
	*) BIN="$PWD/$BIN" ;;
esac
if [ ! -x "$BIN" ]; then
	echo "cli-e2e: binary not found or not executable: $BIN" >&2
	exit 1
fi
command -v python3 >/dev/null 2>&1 || { echo "cli-e2e: python3 is required" >&2; exit 1; }
command -v curl >/dev/null 2>&1 || { echo "cli-e2e: curl is required" >&2; exit 1; }

PUB_PORT="${POSTHOOK_CLI_PORT:-18820}"
PRIV_PORT="${POSTHOOK_CLI_PRIV_PORT:-18821}"
MOCK_PORT="${POSTHOOK_CLI_MOCK_PORT:-18822}"
case "$PUB_PORT $PRIV_PORT $MOCK_PORT" in
	*[!0-9\ ]*) echo "cli-e2e: ports must be numeric" >&2; exit 1 ;;
esac
TMP_ROOT="${POSTHOOK_TEST_TMP_ROOT:-/tmp/opencode}"
mkdir -p "$TMP_ROOT"
TMP="$(mktemp -d "$TMP_ROOT/agent-backend-cli.XXXXXX")"
PUB_DB="$TMP/public.db"
PRIV_DB="$TMP/private.db"
BASE="http://127.0.0.1:$PUB_PORT"
PRIV_BASE="http://127.0.0.1:$PRIV_PORT"
MOCK_BASE="http://127.0.0.1:$MOCK_PORT"
PUB_PID=""
PRIV_PID=""
MOCK_PID=""

cleanup() {
	for pid in "$PUB_PID" "$PRIV_PID" "$MOCK_PID"; do
		if [ -n "$pid" ]; then
			kill "$pid" 2>/dev/null || true
			wait "$pid" 2>/dev/null || true
		fi
	done
	rm -rf "$TMP"
}
trap cleanup EXIT

fail() {
	echo "cli-e2e: FAIL: $*" >&2
	for log in "$TMP"/*.log; do
		[ -f "$log" ] || continue
		echo "--- $(basename "$log") tail ---" >&2
		tail -n 40 "$log" >&2 || true
	done
	exit 1
}

python3 - "$PUB_PORT" "$PRIV_PORT" "$MOCK_PORT" <<'PY' || fail "port preflight failed"
import socket, sys
for raw in sys.argv[1:]:
    port = int(raw)
    s = socket.socket()
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        s.bind(("127.0.0.1", port))
    except OSError:
        print(f"port {port} is already in use; set POSTHOOK_CLI_PORT/PRIV_PORT/MOCK_PORT", file=sys.stderr)
        sys.exit(1)
    finally:
        s.close()
PY

jget() {
	python3 - "$1" "$2" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
v = eval(sys.argv[2], {"d": d, "json": json})
if isinstance(v, bool):
    print("true" if v else "false")
elif isinstance(v, (dict, list)):
    print(json.dumps(v))
elif v is None:
    print("")
else:
    print(v)
PY
}

jcheck() {
	local label="$1" file="$2" code="$3"
	python3 - "$file" "$code" <<'PY' || fail "$label"
import json, sys
d = json.load(open(sys.argv[1]))
exec(sys.argv[2], {"d": d, "json": json})
PY
}

wait_health() {
	local base="$1" pid="$2" name="$3"
	for _ in $(seq 1 150); do
		if curl -fsS "$base/healthz" >"$TMP/$name-health.json" 2>/dev/null; then
			return 0
		fi
		if ! kill -0 "$pid" 2>/dev/null; then
			fail "$name server exited before becoming healthy"
		fi
		sleep 0.1
	done
	fail "$name server did not become healthy"
}

start_server() {
	local name="$1" port="$2" access="$3" db="$4"
	local log="$TMP/$name.log"
	env -u POSTHOOK_WEB_DIR -u POSTHOOK_MASTER_KEY -u POSTHOOK_API_KEY \
		POSTHOOK_ADDR=127.0.0.1 POSTHOOK_PORT="$port" POSTHOOK_DB="$db" \
		POSTHOOK_BASE_URL="http://127.0.0.1:$port" POSTHOOK_ACCESS="$access" \
		"$BIN" >"$log" 2>&1 &
	echo $!
}

stop_server() {
	local pid="$1"
	if [ -n "$pid" ]; then
		kill "$pid" 2>/dev/null || true
		wait "$pid" 2>/dev/null || true
	fi
}

# Start mock destination.
cat >"$TMP/mock.py" <<'PY'
import http.server

class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, fmt, *args):
        return
    def do_POST(self):
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length:
            self.rfile.read(length)
        body = b'{"ok":true,"from":"cli-mock"}'
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

http.server.ThreadingHTTPServer(("127.0.0.1", int(__import__("sys").argv[1])), Handler).serve_forever()
PY
python3 "$TMP/mock.py" "$MOCK_PORT" >"$TMP/mock.log" 2>&1 &
MOCK_PID=$!
for _ in $(seq 1 100); do
	if python3 - "$MOCK_PORT" <<'PY' 2>/dev/null
import socket, sys
s = socket.create_connection(("127.0.0.1", int(sys.argv[1])), timeout=0.2)
s.close()
PY
	then
		break
	fi
	sleep 0.05
done
kill -0 "$MOCK_PID" 2>/dev/null || fail "mock destination exited"

# Start public server.
PUB_PID="$(start_server public "$PUB_PORT" public "$PUB_DB")"
wait_health "$BASE" "$PUB_PID" public

export POSTHOOK_URL="$BASE"
unset POSTHOOK_API_KEY || true
unset POSTHOOK_DB || true

section() { echo "  - $*"; }

# ---------------------------------------------------------------- help/version/status/overview
section "help, version, status, overview"
"$BIN" help >"$TMP/help.txt" || fail "ph help failed"
grep -q 'Usage:' "$TMP/help.txt" || fail "help missing Usage"
grep -q 'ph endpoints create <name> \[--slug slug\]' "$TMP/help.txt" || fail "help missing endpoints create --slug"
grep -q 'ph doctor' "$TMP/help.txt" || fail "help missing doctor"
grep -q 'ph reset-password' "$TMP/help.txt" || fail "help missing reset-password"
"$BIN" --version >"$TMP/version.txt" || fail "ph --version failed"
grep -q '^PostHook ' "$TMP/version.txt" || fail "version output wrong: $(cat "$TMP/version.txt")"
"$BIN" version >"$TMP/version2.txt" || fail "ph version failed"
grep -q '^PostHook ' "$TMP/version2.txt" || fail "version subcommand output wrong"
"$BIN" status >"$TMP/status.json" || fail "ph status failed"
jcheck "status shape" "$TMP/status.json" 'assert d["ok"] is True and d["mode"] == "public" and d["version"]'
"$BIN" status --url "$BASE" >"$TMP/status-url.json" || fail "ph status --url failed"
jcheck "status --url" "$TMP/status-url.json" 'assert d["ok"] is True'
"$BIN" overview >"$TMP/overview.json" || fail "ph overview failed"
jcheck "overview shape" "$TMP/overview.json" 'assert set(d.keys()) == {"signals","recent_events","needs_attention","next_retries","busiest_endpoints","series"} and len(d["series"]) == 24'

# ---------------------------------------------------------------- endpoints
section "endpoints list/get/create --slug/delete/test"
"$BIN" endpoints list >"$TMP/endpoints0.json" || fail "ph endpoints list failed"
jcheck "endpoints initial empty" "$TMP/endpoints0.json" 'assert d == {"data": []}'
"$BIN" endpoints create "CLI endpoint" --slug cli-hook --preset none >"$TMP/ep-create.json" || fail "ph endpoints create --slug failed"
EP_ID="$(jget "$TMP/ep-create.json" 'd["endpoint"]["id"]')"
jcheck "endpoint create custom slug" "$TMP/ep-create.json" '
e = d["endpoint"]
assert e["slug"] == "cli-hook"
assert e["ingress_url"] == "'"$BASE"'/cli-hook"
assert "/in/" not in e["ingress_url"]
assert e["verification_preset"] == "none"
assert d["secret"] is None
'
"$BIN" endpoints create "CLI default" --preset none >"$TMP/ep-default.json" || fail "ph endpoints create default slug failed"
EP_DEFAULT="$(jget "$TMP/ep-default.json" 'd["endpoint"]["id"]')"
jcheck "default endpoint UUIDv7 root slug" "$TMP/ep-default.json" '
import re
e = d["endpoint"]
assert re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}", e["slug"]), e["slug"]
assert e["ingress_url"] == "'"$BASE"'/" + e["slug"]
'
"$BIN" endpoints get "$EP_DEFAULT" >"$TMP/ep-get-default.json" || fail "ph endpoints get failed"
jcheck "endpoint get" "$TMP/ep-get-default.json" 'assert d["endpoint"]["id"] == "'"$EP_DEFAULT"'"'
"$BIN" endpoints list >"$TMP/endpoints-list.json" || fail "ph endpoints list failed"
jcheck "endpoint list contains created" "$TMP/endpoints-list.json" '
ids = {e["id"] for e in d["data"]}
assert "'"$EP_ID"'" in ids and "'"$EP_DEFAULT"'" in ids
'
if "$BIN" endpoints create "Bad slug" --slug api --preset none >"$TMP/bad-slug.json" 2>"$TMP/bad-slug.err"; then
	fail "reserved --slug api should fail"
fi
grep -q 'invalid_slug' "$TMP/bad-slug.err" || fail "reserved slug error missing invalid_slug: $(cat "$TMP/bad-slug.err")"
"$BIN" endpoints delete "$EP_DEFAULT" >"$TMP/ep-delete.out" || fail "ph endpoints delete failed"
if "$BIN" endpoints get "$EP_DEFAULT" >"$TMP/ep-gone.out" 2>"$TMP/ep-gone.err"; then
	fail "deleted endpoint still returned by CLI"
fi
grep -q 'not_found' "$TMP/ep-gone.err" || fail "deleted endpoint error missing not_found"
"$BIN" endpoints test "$EP_ID" --body '{"cli":"test"}' >"$TMP/ep-test.json" || fail "ph endpoints test failed"
TEST_EV="$(jget "$TMP/ep-test.json" 'd["id"]')"
[ -n "$TEST_EV" ] || fail "endpoints test did not return event id"

# ---------------------------------------------------------------- api + fixtures
section "api GET/POST/PATCH/DELETE and route/destination fixtures"
"$BIN" api GET /api/v1/overview >"$TMP/api-overview.json" || fail "ph api GET failed"
jcheck "ph api GET overview" "$TMP/api-overview.json" 'assert "signals" in d and len(d["series"]) == 24'
"$BIN" api GET overview >"$TMP/api-overview-rel.json" || fail "ph api GET relative path failed"
jcheck "ph api GET relative" "$TMP/api-overview-rel.json" 'assert "signals" in d'
"$BIN" api GET "$BASE/api/v1/overview" >"$TMP/api-overview-url.json" || fail "ph api GET full URL failed"
jcheck "ph api GET full URL" "$TMP/api-overview-url.json" 'assert "signals" in d'
if "$BIN" api GET /api/v1/nope >"$TMP/api-nope.out" 2>"$TMP/api-nope.err"; then
	fail "ph api unknown route should fail"
fi
grep -q 'not_found' "$TMP/api-nope.err" || fail "ph api error missing not_found"
"$BIN" api POST /api/v1/endpoints --body '{"name":"CLI API endpoint","verification_preset":"none","slug":"cli-api-ep"}' >"$TMP/api-ep.json" || fail "ph api POST endpoint failed"
API_EP_ID="$(jget "$TMP/api-ep.json" 'd["endpoint"]["id"]')"
"$BIN" api PATCH "/api/v1/endpoints/$API_EP_ID" --body '{"name":"CLI API renamed"}' >"$TMP/api-ep-patch.json" || fail "ph api PATCH endpoint failed"
jcheck "ph api PATCH endpoint" "$TMP/api-ep-patch.json" 'assert d["endpoint"]["name"] == "CLI API renamed"'
"$BIN" api DELETE "/api/v1/endpoints/$API_EP_ID" >"$TMP/api-ep-del.out" || fail "ph api DELETE endpoint failed"
if "$BIN" api GET "/api/v1/endpoints/$API_EP_ID" >"$TMP/api-ep-gone.out" 2>"$TMP/api-ep-gone.err"; then
	fail "ph api GET deleted endpoint should fail"
fi

"$BIN" settings --body '{"allow_http_destinations":true}' >"$TMP/settings-http.json" || fail "ph settings enable http failed"
jcheck "settings allow http" "$TMP/settings-http.json" 'assert d["allow_http_destinations"] is True'
"$BIN" api POST /api/v1/destinations --body '{"name":"CLI mock","url":"'"$MOCK_BASE"'/ok","ssrf_policy":"private","allow_http":true}' >"$TMP/dst-create.json" || fail "ph api create destination failed"
DST_ID="$(jget "$TMP/dst-create.json" 'd["destination"]["id"]')"
"$BIN" api POST /api/v1/destinations --body '{"name":"CLI paused","url":"'"$MOCK_BASE"'/ok","ssrf_policy":"private","allow_http":true,"paused":true}' >"$TMP/dst-paused.json" || fail "create paused destination failed"
DST_PAUSED="$(jget "$TMP/dst-paused.json" 'd["destination"]["id"]')"
"$BIN" api POST /api/v1/routes --body '{"endpoint_id":"'"$EP_ID"'","name":"CLI route","destination_ids":["'"$DST_ID"'"]}' >"$TMP/route-create.json" || fail "create route failed"
ROUTE_ID="$(jget "$TMP/route-create.json" 'd["route"]["id"]')"

# ---------------------------------------------------------------- events + send
section "send, events list/get/replay, root ingress"
"$BIN" send cli-hook --body '{"cli":"first","marker":"cli-send-marker"}' --header 'X-Cli: yes' >"$TMP/send1.json" || fail "ph send slug failed"
jcheck "send ack" "$TMP/send1.json" 'assert d["status"] == "queued" and d["id"].startswith("evt_")'
SEND1_EV="$(jget "$TMP/send1.json" 'd["id"]')"
"$BIN" events list --endpoint "$EP_ID" --limit 10 >"$TMP/events.json" || fail "ph events list failed"
jcheck "events list endpoint" "$TMP/events.json" '
ids = {e["id"] for e in d["data"]}
assert "'"$TEST_EV"'" in ids and "'"$SEND1_EV"'" in ids
'
"$BIN" events list --endpoint "$EP_ID" --search cli-send-marker >"$TMP/events-search.json" || fail "ph events --search failed"
jcheck "events search" "$TMP/events-search.json" 'assert len(d["data"]) == 1 and d["data"][0]["id"] == "'"$SEND1_EV"'"'
"$BIN" events list --endpoint "$EP_ID" --method POST --signature unverified --limit 10 >"$TMP/events-filter.json" || fail "ph events filters failed"
jcheck "events method/signature filters" "$TMP/events-filter.json" 'assert len(d["data"]) >= 2 and all(e["method"] == "POST" and e["signature_state"] == "unverified" for e in d["data"])'
"$BIN" events get "$TEST_EV" >"$TMP/ev-test.json" || fail "ph events get test event failed"
jcheck "test event detail" "$TMP/ev-test.json" 'assert d["event"]["path"] == "/cli-hook" and d["event"]["event_type"] == "posthook.test"'
"$BIN" events get "$SEND1_EV" >"$TMP/ev-send1.json" || fail "ph events get failed"
jcheck "sent event detail" "$TMP/ev-send1.json" '
e = d["event"]
hdrs = {k.lower(): v for k, v in e["headers"]}
assert e["path"] == "/cli-hook" and e["method"] == "POST"
assert "cli-send-marker" in e["body_text"]
assert hdrs.get("x-cli") == "yes"
'
# Full URL send with PUT and multiple headers
"$BIN" send "$BASE/cli-hook?via=full" --method PUT --body '{"cli":"full-url","marker":"cli-full-marker"}' --header 'X-Full: one' --header 'X-Second: two' >"$TMP/send-full.json" || fail "ph send full URL failed"
FULL_EV="$(jget "$TMP/send-full.json" 'd["id"]')"
"$BIN" events get "$FULL_EV" >"$TMP/ev-full.json" || fail "get full-url event failed"
jcheck "full URL send event" "$TMP/ev-full.json" '
e = d["event"]
hdrs = {k.lower(): v for k, v in e["headers"]}
assert e["method"] == "PUT" and e["path"] == "/cli-hook" and e["query"] == "via=full"
assert hdrs.get("x-full") == "one" and hdrs.get("x-second") == "two"
assert "cli-full-marker" in e["body_text"]
'
# Legacy /in/ path must fail with 404
if "$BIN" send "$BASE/in/cli-hook" --body '{"legacy":true}' >"$TMP/send-in.out" 2>"$TMP/send-in.err"; then
	fail "ph send /in/ legacy URL should fail"
fi
grep -q 'not_found\|404' "$TMP/send-in.err" || fail "legacy /in/ send error did not mention not_found/404"
# Deliverable event after route exists
"$BIN" send cli-hook --body '{"cli":"deliver","marker":"cli-deliver-marker"}' >"$TMP/send-deliver.json" || fail "ph send deliver event failed"
DELIVER_EV="$(jget "$TMP/send-deliver.json" 'd["id"]')"

# ---------------------------------------------------------------- deliveries
section "deliveries list/get/retry/stop, dead-letters list/retry/delete"
for _ in $(seq 1 60); do
	"$BIN" deliveries list --endpoint "$EP_ID" --status delivered --limit 10 >"$TMP/delivs.json" || fail "ph deliveries list failed"
	count="$(jget "$TMP/delivs.json" 'len(d["data"])')"
	if [ "$count" -ge 1 ]; then
		break
	fi
	sleep 0.1
done
[ "${count:-0}" -ge 1 ] || fail "delivery did not reach delivered"
DLV_ID="$(jget "$TMP/delivs.json" 'd["data"][0]["id"]')"
jcheck "delivered list item" "$TMP/delivs.json" 'assert all(x["status"] == "delivered" for x in d["data"])'
"$BIN" deliveries get "$DLV_ID" >"$TMP/dlv-get.json" || fail "ph deliveries get failed"
jcheck "delivery detail" "$TMP/dlv-get.json" '
assert d["delivery"]["status"] == "delivered" and len(d["attempts"]) == 1
assert d["attempts"][0]["http_status"] == 200
'
"$BIN" deliveries list --status delivered --destination "$DST_ID" --limit 5 >"$TMP/delivs-filter.json" || fail "ph deliveries list filters failed"
jcheck "deliveries destination filter" "$TMP/delivs-filter.json" 'assert len(d["data"]) >= 1 and all(x["destination_id"] == "'"$DST_ID"'" for x in d["data"])'
"$BIN" deliveries retry "$DLV_ID" >"$TMP/dlv-retry.json" || fail "ph deliveries retry failed"
jcheck "retry response" "$TMP/dlv-retry.json" 'assert d["delivery"]["id"] == "'"$DLV_ID"'"'
for _ in $(seq 1 60); do
	"$BIN" deliveries get "$DLV_ID" >"$TMP/dlv-get2.json" || fail "ph deliveries get after retry failed"
	status="$(jget "$TMP/dlv-get2.json" 'd["delivery"]["status"]')"
	attempts="$(jget "$TMP/dlv-get2.json" 'len(d["attempts"])')"
	if [ "$status" = "delivered" ] && [ "$attempts" -ge 2 ]; then
		break
	fi
	sleep 0.1
done
[ "$status" = "delivered" ] && [ "$attempts" -ge 2 ] || fail "manual retry did not produce second delivered attempt"
"$BIN" events replay "$DELIVER_EV" >"$TMP/ev-replay.json" || fail "ph events replay failed"
jcheck "single replay" "$TMP/ev-replay.json" 'assert d["created"] == 1 and d["skipped"] == 0 and len(d["delivery_ids"]) == 1'

# second endpoint routed to paused destination for queued/dead/retry/stop/delete flows
"$BIN" endpoints create "CLI dead" --slug cli-dead --preset none >"$TMP/ep-dead.json" || fail "create dead endpoint failed"
EP_DEAD="$(jget "$TMP/ep-dead.json" 'd["endpoint"]["id"]')"
"$BIN" api POST /api/v1/routes --body '{"endpoint_id":"'"$EP_DEAD"'","name":"Dead route","destination_ids":["'"$DST_PAUSED"'"]}' >"$TMP/route-dead.json" || fail "create dead route failed"
ROUTE_DEAD="$(jget "$TMP/route-dead.json" 'd["route"]["id"]')"
"$BIN" send cli-dead --body '{"dead":1}' >"$TMP/send-dead1.json" || fail "send dead1 failed"
"$BIN" send cli-dead --body '{"dead":2}' >"$TMP/send-dead2.json" || fail "send dead2 failed"
for _ in $(seq 1 40); do
	"$BIN" deliveries list --endpoint "$EP_DEAD" --status queued --limit 10 >"$TMP/dead-queued.json" || fail "list queued dead deliveries failed"
	qcount="$(jget "$TMP/dead-queued.json" 'len(d["data"])')"
	if [ "$qcount" -ge 2 ]; then
		break
	fi
	sleep 0.1
done
[ "${qcount:-0}" -ge 2 ] || fail "expected two queued deliveries on paused destination"
D1="$(jget "$TMP/dead-queued.json" 'd["data"][0]["id"]')"
D2="$(jget "$TMP/dead-queued.json" 'd["data"][1]["id"]')"
"$BIN" deliveries stop "$D1" >"$TMP/stop1.json" || fail "ph deliveries stop failed"
jcheck "stop response" "$TMP/stop1.json" 'assert d["delivery"]["status"] == "dead" and d["delivery"]["dead_reason"] == "stopped_by_operator"'
"$BIN" deliveries stop "$D2" >"$TMP/stop2.json" || fail "ph deliveries stop second failed"
"$BIN" dead-letters list --endpoint "$EP_DEAD" >"$TMP/dead-list.json" || fail "ph dead-letters list failed"
jcheck "dead letters list" "$TMP/dead-list.json" '
ids = {x["id"] for x in d["data"]}
assert {"'"$D1"'", "'"$D2"'"} <= ids and all(x["status"] == "dead" for x in d["data"])
'
"$BIN" dead-letters retry "$D1" >"$TMP/dead-retry.json" || fail "ph dead-letters retry failed"
jcheck "dead-letters retry result" "$TMP/dead-retry.json" 'assert d["updated"] == 1 and d["results"][0]["ok"] is True'
"$BIN" deliveries get "$D1" >"$TMP/d1.json" || fail "get retried dead delivery failed"
jcheck "dead-letter retry requeued" "$TMP/d1.json" 'assert d["delivery"]["status"] == "queued"'
"$BIN" dead-letters delete "$D2" >"$TMP/dead-delete.json" || fail "ph dead-letters delete failed"
jcheck "dead-letters delete result" "$TMP/dead-delete.json" 'assert d["deleted"] == 1 and d["results"][0]["ok"] is True'
if "$BIN" deliveries get "$D2" >"$TMP/d2-gone.out" 2>"$TMP/d2-gone.err"; then
	fail "deleted dead letter still returned"
fi
grep -q 'not_found' "$TMP/d2-gone.err" || fail "deleted dead letter error missing not_found"
"$BIN" deliveries stop "$D1" >"$TMP/stop-d1.json" || fail "re-stop D1 failed"
"$BIN" deliveries get "$D1" >"$TMP/d1-dead.json" || fail "get D1 dead failed"
jcheck "D1 stopped" "$TMP/d1-dead.json" 'assert d["delivery"]["status"] == "dead"'

# ---------------------------------------------------------------- destinations
section "destinations list/get/test/pause/resume/delete"
"$BIN" destinations list >"$TMP/dests.json" || fail "ph destinations list failed"
jcheck "destinations list" "$TMP/dests.json" '
ids = {x["id"] for x in d["data"]}
assert {"'"$DST_ID"'", "'"$DST_PAUSED"'"} <= ids
assert "token" not in json.dumps(d)
'
"$BIN" destinations get "$DST_ID" >"$TMP/dst-get.json" || fail "ph destinations get failed"
jcheck "destination get" "$TMP/dst-get.json" 'assert d["destination"]["id"] == "'"$DST_ID"'"'
"$BIN" destinations test "$DST_ID" >"$TMP/dst-test.json" || fail "ph destinations test failed"
jcheck "destination test ok" "$TMP/dst-test.json" 'assert d["ok"] is True and d["status"] == 200 and isinstance(d["duration_ms"], int)'
"$BIN" destinations pause "$DST_ID" >"$TMP/dst-pause.json" || fail "ph destinations pause failed"
jcheck "destination pause" "$TMP/dst-pause.json" 'assert d["destination"]["paused"] is True'
"$BIN" destinations resume "$DST_ID" >"$TMP/dst-resume.json" || fail "ph destinations resume failed"
jcheck "destination resume" "$TMP/dst-resume.json" 'assert d["destination"]["paused"] is False'
if "$BIN" destinations delete "$DST_PAUSED" >"$TMP/dst-del-block.out" 2>"$TMP/dst-del-block.err"; then
	fail "deleting routed destination should fail"
fi
grep -q 'destination_in_use' "$TMP/dst-del-block.err" || fail "routed destination delete error missing destination_in_use"
"$BIN" api POST /api/v1/destinations --body '{"name":"CLI lone","url":"'"$MOCK_BASE"'/ok","ssrf_policy":"private","allow_http":true}' >"$TMP/dst-lone.json" || fail "create lone destination failed"
DST_LONE="$(jget "$TMP/dst-lone.json" 'd["destination"]["id"]')"
"$BIN" destinations delete "$DST_LONE" >"$TMP/dst-lone-del.out" || fail "ph destinations delete failed"
if "$BIN" destinations get "$DST_LONE" >"$TMP/dst-lone-gone.out" 2>"$TMP/dst-lone-gone.err"; then
	fail "deleted destination still returned"
fi
grep -q 'not_found' "$TMP/dst-lone-gone.err" || fail "deleted destination error missing not_found"

# ---------------------------------------------------------------- routes
section "routes list/get/delete"
"$BIN" routes list --endpoint "$EP_ID" >"$TMP/routes-list.json" || fail "ph routes list failed"
jcheck "routes list" "$TMP/routes-list.json" 'assert "'"$ROUTE_ID"'" in {r["id"] for r in d["data"]}'
"$BIN" routes get "$ROUTE_ID" >"$TMP/route-get.json" || fail "ph routes get failed"
jcheck "route get" "$TMP/route-get.json" 'assert d["route"]["id"] == "'"$ROUTE_ID"'" and d["route"]["endpoint_id"] == "'"$EP_ID"'"'
"$BIN" routes delete "$ROUTE_DEAD" >"$TMP/route-del.out" || fail "ph routes delete failed"
if "$BIN" routes get "$ROUTE_DEAD" >"$TMP/route-gone.out" 2>"$TMP/route-gone.err"; then
	fail "deleted route still returned"
fi
grep -q 'not_found' "$TMP/route-gone.err" || fail "deleted route error missing not_found"
"$BIN" routes list --endpoint "$EP_DEAD" >"$TMP/routes-dead.json" || fail "routes list after delete failed"
jcheck "route deleted from list" "$TMP/routes-dead.json" 'assert d["data"] == []'

# ---------------------------------------------------------------- keys
section "keys list/create/revoke"
"$BIN" keys list >"$TMP/keys0.json" || fail "ph keys list failed"
jcheck "keys initial list" "$TMP/keys0.json" 'assert d["data"] == []'
"$BIN" keys create "CLI read key" --preset read >"$TMP/key-create.json" || fail "ph keys create failed"
KEY_ID="$(jget "$TMP/key-create.json" 'd["api_key"]["id"]')"
jcheck "key create" "$TMP/key-create.json" '
assert d["token"].startswith("phk_")
assert d["api_key"]["scopes"] == ["read"] and d["api_key"]["revoked_at_ms"] is None
'
"$BIN" keys list >"$TMP/keys1.json" || fail "ph keys list after create failed"
jcheck "keys list contains key" "$TMP/keys1.json" '
assert "'"$KEY_ID"'" in {k["id"] for k in d["data"]}
assert "token" not in json.dumps(d)
'
"$BIN" keys revoke "$KEY_ID" >"$TMP/key-revoke.json" || fail "ph keys revoke failed"
jcheck "key revoke" "$TMP/key-revoke.json" 'assert d["api_key"]["revoked_at_ms"] is not None'
if "$BIN" keys revoke key_missing >"$TMP/key-missing.out" 2>"$TMP/key-missing.err"; then
	fail "revoking missing key should fail"
fi
grep -q 'not_found' "$TMP/key-missing.err" || fail "missing key error missing not_found"

# ---------------------------------------------------------------- settings
section "settings get/patch validation"
"$BIN" settings >"$TMP/settings-get.json" || fail "ph settings get failed"
jcheck "settings get" "$TMP/settings-get.json" 'assert d["max_attempts"] == 5 and d["allow_http_destinations"] is True'
"$BIN" settings --body '{"max_attempts":4,"rotation_grace_minutes":0}' >"$TMP/settings-patch.json" || fail "ph settings patch failed"
jcheck "settings patch" "$TMP/settings-patch.json" 'assert d["max_attempts"] == 4 and d["rotation_grace_minutes"] == 0'
"$BIN" settings >"$TMP/settings-get2.json" || fail "ph settings get after patch failed"
jcheck "settings persisted" "$TMP/settings-get2.json" 'assert d["max_attempts"] == 4 and d["rotation_grace_minutes"] == 0'
if "$BIN" settings --body '{"max_attempts":99}' >"$TMP/settings-bad.out" 2>"$TMP/settings-bad.err"; then
	fail "invalid settings patch should fail"
fi
grep -q 'invalid_setting' "$TMP/settings-bad.err" || fail "invalid settings error missing invalid_setting"
"$BIN" settings --body '{"max_attempts":5,"rotation_grace_minutes":60,"allow_http_destinations":false}' >"$TMP/settings-restore.json" || fail "settings restore failed"
jcheck "settings restore" "$TMP/settings-restore.json" 'assert d["max_attempts"] == 5 and d["rotation_grace_minutes"] == 60 and d["allow_http_destinations"] is False'

# ---------------------------------------------------------------- doctor (server stopped)
section "doctor healthy/missing DB"
stop_server "$PUB_PID"
PUB_PID=""
POSTHOOK_DB="$PUB_DB" "$BIN" doctor >"$TMP/doctor.txt" 2>"$TMP/doctor.err" || fail "doctor healthy exited nonzero: $(cat "$TMP/doctor.txt")"
grep -q 'result: healthy' "$TMP/doctor.txt" || fail "doctor did not report healthy"
grep -q 'schema: version 2 (up to date)' "$TMP/doctor.txt" || fail "doctor did not report schema version 2"
grep -q 'tables: 12/12' "$TMP/doctor.txt" || fail "doctor tables check wrong"
grep -q 'master key: file .* (present)' "$TMP/doctor.txt" || fail "doctor master key check wrong"
if POSTHOOK_DB="$TMP/missing.db" "$BIN" doctor >"$TMP/doctor-missing.txt" 2>"$TMP/doctor-missing.err"; then
	fail "doctor succeeded for missing database"
fi
grep -q 'database file not found' "$TMP/doctor-missing.txt" || fail "doctor missing DB message wrong"
[ ! -e "$TMP/missing.db" ] || fail "doctor created a missing database file"
[ ! -e "$TMP/missing.db.master.key" ] || fail "doctor created a master key for missing database"

# ---------------------------------------------------------------- reset-password
section "reset-password success, short password, session revocation"
PRIV_PID="$(start_server private "$PRIV_PORT" private "$PRIV_DB")"
wait_health "$PRIV_BASE" "$PRIV_PID" private
curl -fsS -X POST "$PRIV_BASE/api/v1/setup" -H 'Content-Type: application/json' \
	-d '{"username":"owner","password":"first-password-123"}' -c "$TMP/jar1.txt" >"$TMP/priv-setup.json" || fail "private setup failed"
curl -fsS -X POST "$PRIV_BASE/api/v1/session" -H 'Content-Type: application/json' \
	-d '{"username":"owner","password":"first-password-123"}' -c "$TMP/jar2.txt" >"$TMP/priv-login.json" || fail "private login failed"
curl -fsS -b "$TMP/jar1.txt" "$PRIV_BASE/api/v1/session" >"$TMP/priv-s1.json" || fail "session1 check failed"
curl -fsS -b "$TMP/jar2.txt" "$PRIV_BASE/api/v1/session" >"$TMP/priv-s2.json" || fail "session2 check failed"
jcheck "private sessions signed in" "$TMP/priv-s1.json" 'assert d["state"] == "signed_in"'
jcheck "private session2 signed in" "$TMP/priv-s2.json" 'assert d["state"] == "signed_in"'
stop_server "$PRIV_PID"
PRIV_PID=""
# short password (11 chars) rejected
if printf 'elevenchars\n' | POSTHOOK_DB="$PRIV_DB" "$BIN" reset-password >"$TMP/reset-short.out" 2>"$TMP/reset-short.err"; then
	fail "reset-password accepted a short password"
fi
grep -q 'at least 12 characters' "$TMP/reset-short.err" || fail "short password error message missing"
# unknown username rejected
if printf 'second-password-456\n' | POSTHOOK_DB="$PRIV_DB" "$BIN" reset-password nosuchuser >"$TMP/reset-nouser.out" 2>"$TMP/reset-nouser.err"; then
	fail "reset-password accepted unknown username"
fi
grep -q 'no owner account exists yet' "$TMP/reset-nouser.err" || fail "unknown user reset message missing"
# success
printf 'second-password-456\n' | POSTHOOK_DB="$PRIV_DB" "$BIN" reset-password >"$TMP/reset-ok.out" 2>"$TMP/reset-ok.err" || fail "reset-password failed: $(cat "$TMP/reset-ok.err")"
grep -q 'password updated for owner; existing sessions revoked' "$TMP/reset-ok.err" || fail "reset-password success message missing"
# restart private server, verify sessions revoked and password changed
PRIV_PID="$(start_server private "$PRIV_PORT" private "$PRIV_DB")"
wait_health "$PRIV_BASE" "$PRIV_PID" private
curl -fsS -b "$TMP/jar1.txt" "$PRIV_BASE/api/v1/session" >"$TMP/priv-s1-after.json" || fail "session1 after reset failed"
curl -fsS -b "$TMP/jar2.txt" "$PRIV_BASE/api/v1/session" >"$TMP/priv-s2-after.json" || fail "session2 after reset failed"
jcheck "session1 revoked" "$TMP/priv-s1-after.json" 'assert d["state"] == "signed_out"'
jcheck "session2 revoked" "$TMP/priv-s2-after.json" 'assert d["state"] == "signed_out"'
OLD_CODE="$(curl -sS -o "$TMP/old-login.json" -w '%{http_code}' -X POST "$PRIV_BASE/api/v1/session" -H 'Content-Type: application/json' -d '{"username":"owner","password":"first-password-123"}')"
[ "$OLD_CODE" = "401" ] || fail "old password login returned $OLD_CODE (expected 401)"
jcheck "old password rejected" "$TMP/old-login.json" 'assert d["error"]["code"] == "invalid_credentials"'
NEW_CODE="$(curl -sS -o "$TMP/new-login.json" -w '%{http_code}' -X POST "$PRIV_BASE/api/v1/session" -H 'Content-Type: application/json' -d '{"username":"owner","password":"second-password-456"}')"
[ "$NEW_CODE" = "200" ] || fail "new password login returned $NEW_CODE (expected 200)"
jcheck "new password login" "$TMP/new-login.json" 'assert d["user"]["username"] == "owner" and d["csrf_token"]'
stop_server "$PRIV_PID"
PRIV_PID=""

echo "cli-e2e: ok"
