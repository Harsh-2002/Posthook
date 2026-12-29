#!/usr/bin/env bash
# Smoke-test a built PostHook binary: embedded console/CSP/PWA, CLI, ingress, search,
# URL rotation, audit log, metrics, SSE ready frame, and offline doctor.
set -euo pipefail

REPO_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
BIN="${1:-$REPO_ROOT/ph}"
PORT="${2:-${SMOKE_PORT:-18787}}"

case "$BIN" in
	/*) ;;
	*) BIN="$PWD/$BIN" ;;
esac

[ -x "$BIN" ] || { echo "smoke: binary not found or not executable: $BIN" >&2; exit 1; }
command -v curl >/dev/null 2>&1 || { echo "smoke: curl is required" >&2; exit 1; }
command -v python3 >/dev/null 2>&1 || { echo "smoke: python3 is required" >&2; exit 1; }

TMP="$(mktemp -d "${TMPDIR:-/tmp}/posthook-smoke.XXXXXX")"
DB="$TMP/posthook.db"
BASE="http://127.0.0.1:$PORT"
PID=""

cleanup() {
	if [ -n "$PID" ]; then
		kill "$PID" 2>/dev/null || true
		wait "$PID" 2>/dev/null || true
	fi
	rm -rf "$TMP"
}
trap cleanup EXIT

fail() {
	echo "smoke: FAIL: $*" >&2
	if [ -f "$TMP/server.log" ]; then
		echo "--- server log ---" >&2
		cat "$TMP/server.log" >&2
	fi
	exit 1
}

json_py() {
	python3 -c "$1" "${@:2}"
}

http_code() {
	local out="$1"
	shift
	curl -sS -o "$out" -w '%{http_code}' "$@"
}

# Start the server with no external web dir and a fresh database.
env -u POSTHOOK_WEB_DIR -u POSTHOOK_MASTER_KEY -u POSTHOOK_API_KEY \
	POSTHOOK_ADDR=127.0.0.1 POSTHOOK_PORT="$PORT" POSTHOOK_DB="$DB" \
	POSTHOOK_BASE_URL="$BASE" POSTHOOK_ACCESS=public \
	"$BIN" >"$TMP/server.log" 2>&1 &
PID=$!

for _ in $(seq 1 150); do
	if curl -fsS "$BASE/healthz" >"$TMP/health.json" 2>/dev/null; then
		break
	fi
	kill -0 "$PID" 2>/dev/null || fail "server exited before becoming healthy"
	sleep 0.1
done
grep -q '"ok":true' "$TMP/health.json" || fail "/healthz did not report ok"

# Embedded console shell and security headers (no POSTHOOK_WEB_DIR).
code=$(http_code "$TMP/headers.txt" -D "$TMP/ui.headers" "$BASE/")
[ "$code" = "200" ] || fail "GET / returned $code"
grep -qi '^content-security-policy:' "$TMP/ui.headers" || fail "embedded UI response is missing CSP"
grep -qi '^x-content-type-options: nosniff' "$TMP/ui.headers" || fail "embedded UI response is missing nosniff"
curl -fsS "$BASE/" -o "$TMP/index.html"
grep -q 'PostHook' "$TMP/index.html" || fail "embedded index.html does not mention PostHook"
for asset in manifest.webmanifest sw.js offline.html; do
	code=$(http_code "$TMP/$asset" "$BASE/$asset")
	[ "$code" = "200" ] || fail "/$asset returned $code"
done
json_py 'import json,sys; d=json.loads(sys.argv[1]); assert d.get("name") == "PostHook"' "$(cat "$TMP/manifest.webmanifest")" ||
	fail "manifest.webmanifest is not valid PostHook JSON"
grep -q 'posthook' "$TMP/sw.js" || fail "service worker does not look like the PostHook SW"

# CLI version and health over HTTP in public mode (no API key).
"$BIN" --version | grep -q '^PostHook ' || fail "ph --version failed"
"$BIN" status --url "$BASE" >"$TMP/status.json"
json_py 'import json,sys; d=json.loads(sys.argv[1]); assert d.get("ok") is True' "$(cat "$TMP/status.json")" ||
	fail "ph status failed"

# SSE ready frame.
timeout 2 curl -sN "$BASE/api/v1/stream" >"$TMP/sse.txt" 2>/dev/null || true
grep -q '^event: ready' "$TMP/sse.txt" || fail "SSE stream did not emit a ready frame"

# Create an endpoint through the CLI and send a webhook to its ingress URL.
"$BIN" endpoints create "Smoke endpoint" --preset none --url "$BASE" >"$TMP/create.json"
EP_ID=$(json_py 'import json,sys; print(json.loads(sys.argv[1])["endpoint"]["id"])' "$(cat "$TMP/create.json")")
INGRESS=$(json_py 'import json,sys; print(json.loads(sys.argv[1])["endpoint"]["ingress_url"])' "$(cat "$TMP/create.json")")
[ -n "$EP_ID" ] && [ -n "$INGRESS" ] || fail "endpoint create response did not contain id/ingress_url"

code=$(http_code "$TMP/ingest.json" -X POST "$INGRESS?smoke=1" \
	-H 'Content-Type: application/json' -H 'X-Smoke-Header: headerneedle' \
	-d '{"hello":"smoke-marker"}')
[ "$code" = "202" ] || fail "ingress POST returned $code (expected 202)"

# Full-text search across body/headers and time bounds.
"$BIN" events --endpoint "$EP_ID" --search smoke-marker --url "$BASE" >"$TMP/search-body.json"
json_py 'import json,sys; d=json.loads(sys.argv[1]); assert len(d["data"]) == 1; assert d["data"][0]["query"] == "smoke=1"' "$(cat "$TMP/search-body.json")" ||
	fail "event body search did not match the ingested event"
"$BIN" events --endpoint "$EP_ID" --search headerneedle --url "$BASE" >"$TMP/search-header.json"
json_py 'import json,sys; d=json.loads(sys.argv[1]); assert len(d["data"]) == 1' "$(cat "$TMP/search-header.json")" ||
	fail "event header search did not match the ingested event"
curl -fsS "$BASE/api/v1/events?q=%25" >"$TMP/search-percent.json"
json_py 'import json,sys; d=json.loads(sys.argv[1]); assert d["data"] == []' "$(cat "$TMP/search-percent.json")" ||
	fail "search treated a literal % as a wildcard"
NOW_MS=$(python3 -c 'import time; print(int(time.time()*1000))')
code=$(http_code "$TMP/future.json" "$BASE/api/v1/events?endpoint_id=$EP_ID&from_ms=$((NOW_MS + 600000))")
[ "$code" = "200" ] || fail "future from_ms filter returned $code"
json_py 'import json,sys; d=json.loads(sys.argv[1]); assert d["data"] == []' "$(cat "$TMP/future.json")" ||
	fail "future from_ms filter returned events"
code=$(http_code "$TMP/badrange.json" "$BASE/api/v1/events?from_ms=200&to_ms=100")
[ "$code" = "400" ] || fail "inverted time range returned $code (expected 400)"

# GitHub preset metadata extraction and event_type filter.
curl -fsS -X POST "$BASE/api/v1/endpoints" -H 'Content-Type: application/json' \
	-d '{"name":"Smoke GitHub","verification_preset":"github","reject_invalid":false}' >"$TMP/gh-create.json"
GH_ID=$(json_py 'import json,sys; print(json.loads(sys.argv[1])["endpoint"]["id"])' "$(cat "$TMP/gh-create.json")")
GH_INGRESS=$(json_py 'import json,sys; print(json.loads(sys.argv[1])["endpoint"]["ingress_url"])' "$(cat "$TMP/gh-create.json")")
code=$(http_code "$TMP/gh-ingest.json" -X POST "$GH_INGRESS" \
	-H 'Content-Type: application/json' -H 'X-GitHub-Event: push' -H 'X-GitHub-Delivery: delivery-1' \
	-d '{"ref":"refs/heads/main"}')
[ "$code" = "202" ] || fail "GitHub preset ingress POST returned $code"
curl -fsS "$BASE/api/v1/events?endpoint_id=$GH_ID&event_type=push" >"$TMP/type.json"
json_py 'import json,sys; d=json.loads(sys.argv[1]); assert len(d["data"]) == 1; assert d["data"][0]["external_id"] == "delivery-1"' "$(cat "$TMP/type.json")" ||
	fail "event_type filter did not match the GitHub event"
curl -fsS "$BASE/api/v1/events?event_type=push" >"$TMP/type-global.json"
json_py 'import json,sys; d=json.loads(sys.argv[1]); assert len(d["data"]) == 1' "$(cat "$TMP/type-global.json")" ||
	fail "global event_type filter did not use the type index correctly"

# Rotate ingress URL: old URL 404s, new URL accepts and keeps existing events.
curl -fsS -X POST "$BASE/api/v1/endpoints/$EP_ID/rotate-url" -H 'Content-Type: application/json' -d '{}' >"$TMP/rotate.json"
NEW_INGRESS=$(json_py 'import json,sys; print(json.loads(sys.argv[1])["endpoint"]["ingress_url"])' "$(cat "$TMP/rotate.json")")
[ "$NEW_INGRESS" != "$INGRESS" ] || fail "rotate-url did not change the ingress URL"
code=$(http_code "$TMP/old.json" -X POST "$INGRESS" -H 'Content-Type: application/json' -d '{"hello":"old"}')
[ "$code" = "404" ] || fail "old ingress URL returned $code after rotation (expected 404)"
code=$(http_code "$TMP/new.json" -X POST "$NEW_INGRESS" -H 'Content-Type: application/json' -d '{"hello":"rotated-marker"}')
[ "$code" = "202" ] || fail "new ingress URL returned $code after rotation (expected 202)"
curl -fsS "$BASE/api/v1/events?endpoint_id=$EP_ID&q=rotated-marker" >"$TMP/search-rotated.json"
json_py 'import json,sys; d=json.loads(sys.argv[1]); assert len(d["data"]) == 1' "$(cat "$TMP/search-rotated.json")" ||
	fail "rotated ingress event was not searchable"
curl -fsS "$BASE/api/v1/events?q=rotated-marker" >"$TMP/search-global.json"
json_py 'import json,sys; d=json.loads(sys.argv[1]); assert len(d["data"]) == 1' "$(cat "$TMP/search-global.json")" ||
	fail "global event search did not work"

# Audit log endpoint and filters.
curl -fsS "$BASE/api/v1/audit?action=endpoint.rotate_url&resource_type=endpoint" >"$TMP/audit.json"
json_py 'import json,sys; d=json.loads(sys.argv[1]); assert len(d["data"]) >= 1; assert any(e["resource_id"] == sys.argv[2] and "slug" not in (e.get("metadata_json") or "") for e in d["data"])' "$(cat "$TMP/audit.json")" "$EP_ID" ||
	fail "audit log did not record endpoint.rotate_url safely"
code=$(http_code "$TMP/audit-bad.json" "$BASE/api/v1/audit?from_ms=nope")
[ "$code" = "400" ] || fail "invalid audit filter returned $code (expected 400)"

# Prometheus metrics are aggregate-only and unauthenticated in public mode.
curl -fsS -D "$TMP/metrics.headers" "$BASE/metrics" -o "$TMP/metrics.txt"
grep -qi '^content-type: text/plain; version=0.0.4' "$TMP/metrics.headers" || fail "/metrics content-type is wrong"
grep -qi '^cache-control: no-store' "$TMP/metrics.headers" || fail "/metrics is missing no-store"
grep -q '^posthook_events_stored 3$' "$TMP/metrics.txt" || fail "/metrics events_stored is wrong"
grep -q '^posthook_endpoints 2$' "$TMP/metrics.txt" || fail "/metrics endpoints gauge is wrong"
grep -q '^posthook_deliveries{status="dead"} 0$' "$TMP/metrics.txt" || fail "/metrics does not zero-fill delivery statuses"
for needle in "$EP_ID" "$INGRESS" "$NEW_INGRESS" "POSTHOOK_MASTER_KEY"; do
	if grep -qF "$needle" "$TMP/metrics.txt"; then
		fail "/metrics leaked identifiers or secrets"
	fi
done

# Stop the server, then run offline doctor against the database.
kill "$PID"
wait "$PID" 2>/dev/null || true
PID=""
POSTHOOK_DB="$DB" "$BIN" doctor >"$TMP/doctor.txt"
grep -q 'result: healthy' "$TMP/doctor.txt" || fail "ph doctor did not report a healthy database"
grep -q 'schema: version 2' "$TMP/doctor.txt" || fail "ph doctor did not report schema version 2"
if POSTHOOK_DB="$TMP/missing.db" "$BIN" doctor >"$TMP/doctor-missing.txt" 2>&1; then
	fail "ph doctor succeeded for a missing database"
fi
grep -q 'database file not found' "$TMP/doctor-missing.txt" || fail "ph doctor did not explain the missing database"

echo "smoke: ok"
