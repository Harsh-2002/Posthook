#!/usr/bin/env bash
# Reproducible tests for scripts/install.sh using a prebuilt/stub binary.
# Covers unprivileged local install, env preservation/force, installed binary
# startup, and (when unshare/systemd-analyze are available) root+systemd unit
# generation inside an isolated mount namespace with a fake systemctl.
set -euo pipefail

REPO_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
BIN="${1:-${PH_BIN:-$REPO_ROOT/ph}}"
case "$BIN" in
	/*) ;;
	*) BIN="$PWD/$BIN" ;;
esac
[ -x "$BIN" ] || { echo "test-install: binary not found or not executable: $BIN" >&2; exit 1; }
for cmd in bash curl python3 sha256sum cmp mktemp stat install; do
	command -v "$cmd" >/dev/null 2>&1 || { echo "test-install: $cmd is required" >&2; exit 1; }
done

TMP="$(mktemp -d "${TMPDIR:-/tmp}/posthook-test-install.XXXXXX")"
PID=""
SIM_ROOT=""
cleanup() {
	if [ -n "$PID" ]; then
		kill "$PID" 2>/dev/null || true
		wait "$PID" 2>/dev/null || true
	fi
	if [ -n "$TMP" ] && [ -d "$TMP" ]; then
		rm -rf -- "$TMP"
	fi
	if [ -n "$SIM_ROOT" ] && [ -d "$SIM_ROOT" ]; then
		rm -rf -- "$SIM_ROOT"
	fi
}
trap cleanup EXIT

checks=0
ok() {
	checks=$((checks + 1))
	echo "test-install: ok: $*"
}
fail() {
	echo "test-install: FAIL: $*" >&2
	exit 1
}

free_port() {
	python3 - <<'PY'
import socket
s = socket.socket()
s.bind(("127.0.0.1", 0))
print(s.getsockname()[1])
s.close()
PY
}

wait_health() {
	local base="$1"
	for _ in $(seq 1 100); do
		if curl -fsS "$base/healthz" >"$TMP/health.json" 2>/dev/null; then
			return 0
		fi
		if [ -n "$PID" ] && ! kill -0 "$PID" 2>/dev/null; then
			return 1
		fi
		sleep 0.05
	done
	return 1
}

start_installed() {
	local env_file="$1" bin="$2" log="$3"
	env -u POSTHOOK_MASTER_KEY -u POSTHOOK_WEB_DIR -u POSTHOOK_API_KEY -u POSTHOOK_PUBLIC -u POSTHOOK_ACCESS \
		bash -c 'set -a; . "$1"; set +a; exec "$2" serve' _ "$env_file" "$bin" >"$log" 2>&1 &
	PID=$!
}

stop_running() {
	if [ -n "$PID" ]; then
		kill -TERM "$PID" 2>/dev/null || true
		for _ in $(seq 1 100); do
			if ! kill -0 "$PID" 2>/dev/null; then
				wait "$PID" 2>/dev/null || true
				PID=""
				return 0
			fi
			sleep 0.05
		done
		kill -KILL "$PID" 2>/dev/null || true
		wait "$PID" 2>/dev/null || true
		PID=""
		return 1
	fi
	return 0
}

sha_of() {
	sha256sum -- "$1" | awk '{print $1}'
}

# --- CLI / preflight checks ---
bash -n "$REPO_ROOT/scripts/install.sh" || fail "install.sh bash syntax check failed"
ok "install.sh passes bash -n"
if command -v shellcheck >/dev/null 2>&1; then
	shellcheck -S warning "$REPO_ROOT/scripts/install.sh" || fail "shellcheck failed for install.sh"
	ok "install.sh passes shellcheck -S warning"
fi
"$REPO_ROOT/scripts/install.sh" --help >"$TMP/help.txt"
grep -q '^Usage: scripts/install.sh' "$TMP/help.txt" || fail "--help usage text missing"
grep -q -- '--force-env' "$TMP/help.txt" || fail "--help does not document --force-env"
ok "install.sh --help documents options"

if [ "$(id -u)" -ne 0 ]; then
	set +e
	PH_BIN="$BIN" "$REPO_ROOT/scripts/install.sh" --skip-build --systemd \
		--prefix "$TMP/pre-systemd/prefix" --data-dir "$TMP/pre-systemd/data" \
		--config-dir "$TMP/pre-systemd/config" >"$TMP/pre-systemd.out" 2>&1
	rc=$?
	set -e
	[ "$rc" -ne 0 ] || fail "--systemd as non-root should fail"
	grep -q 'requires root' "$TMP/pre-systemd.out" || fail "--systemd as non-root error message missing"
	[ ! -e "$TMP/pre-systemd" ] || fail "--systemd preflight still created install directories"
	ok "--systemd non-root preflight fails before writing any files"
fi

set +e
PH_BIN="$BIN" "$REPO_ROOT/scripts/install.sh" --skip-build --port 0 \
	--prefix "$TMP/badport/prefix" --data-dir "$TMP/badport/data" --config-dir "$TMP/badport/config" \
	--no-systemd >"$TMP/badport.out" 2>&1
rc=$?
set -e
[ "$rc" -eq 2 ] || fail "invalid port did not exit 2 (got $rc)"
[ ! -e "$TMP/badport" ] || fail "invalid port still created directories"
ok "invalid port rejected with exit 2 before installation"

# --- Unprivileged local install ---
PREFIX="$TMP/prefix"
DATA="$TMP/data"
CONFIG="$TMP/config"
ENV_FILE="$CONFIG/posthook.env"
PORT1="$(free_port)"
BASE1="http://127.0.0.1:$PORT1"
PH_BIN="$BIN" "$REPO_ROOT/scripts/install.sh" --skip-build \
	--prefix "$PREFIX" --data-dir "$DATA" --config-dir "$CONFIG" \
	--addr 127.0.0.1 --port "$PORT1" --base-url "$BASE1" --no-systemd >"$TMP/install1.out"
cmp -s "$BIN" "$PREFIX/bin/ph" || fail "installed binary does not match the stub binary"
[ -x "$PREFIX/bin/ph" ] || fail "installed binary is not executable"
[ -f "$ENV_FILE" ] || fail "env file was not created"
[ "$(stat -c %a "$ENV_FILE")" = "600" ] || fail "new env file mode is not 600"
grep -Fxq "POSTHOOK_ADDR=127.0.0.1" "$ENV_FILE" || fail "env file addr missing"
grep -Fxq "POSTHOOK_PORT=$PORT1" "$ENV_FILE" || fail "env file port missing"
grep -Fxq "POSTHOOK_DB=$DATA/posthook.db" "$ENV_FILE" || fail "env file db path missing"
grep -Fxq "POSTHOOK_BASE_URL=$BASE1" "$ENV_FILE" || fail "env file base URL missing"
if grep -Eq '^[[:space:]]*POSTHOOK_MASTER_KEY=.+' "$ENV_FILE"; then
	fail "new env file contains a non-comment master key value"
fi
if grep -Eq '(whsec_|phk_)[A-Za-z0-9_-]+' "$ENV_FILE"; then
	fail "new env file contains a secret or token"
fi
ok "local install writes binary, mode-0600 env file, and data directory without secrets"

start_installed "$ENV_FILE" "$PREFIX/bin/ph" "$TMP/server1.log"
wait_health "$BASE1" || fail "installed server did not become healthy on $PORT1"
grep -q '"ok":true' "$TMP/health.json" || fail "health check did not report ok"
grep -q '"mode":"private"' "$TMP/health.json" || fail "health check did not report private mode"
curl -fsS "$BASE1/api/v1/session" >"$TMP/session1.json"
grep -q '"state":"setup_required"' "$TMP/session1.json" || fail "fresh install is not in setup_required state"
curl -fsS -X POST "$BASE1/api/v1/setup" -H 'Content-Type: application/json' \
	-d '{"username":"install-owner","password":"Install test passphrase 2026!"}' >"$TMP/setup.json"
grep -q '"csrf_token"' "$TMP/setup.json" || fail "owner setup failed on installed server"
ok "installed binary starts from env file, serves health, and completes owner setup"
stop_running || fail "installed server did not stop cleanly"
[ -f "$DATA/posthook.db" ] || fail "database was not created in data dir"
[ -f "$DATA/posthook.db.master.key" ] || fail "master key was not created in data dir"
[ "$(stat -c %a "$DATA/posthook.db")" = "600" ] || fail "database mode is not 600"
[ "$(stat -c %a "$DATA/posthook.db.master.key")" = "600" ] || fail "master key mode is not 600"
DB_SHA="$(sha_of "$DATA/posthook.db")"
KEY_SHA="$(sha_of "$DATA/posthook.db.master.key")"
ok "first server run creates mode-0600 database and master key in data dir"

# Re-run without --force-env keeps env file (except POSTHOOK_WEB_DIR), DB, and key.
printf 'POSTHOOK_WEB_DIR=/tmp/nonexistent-web-override\n' >>"$ENV_FILE"
PORT2="$(free_port)"
BASE2="http://127.0.0.1:$PORT2"
PH_BIN="$BIN" "$REPO_ROOT/scripts/install.sh" --skip-build \
	--prefix "$PREFIX" --data-dir "$DATA" --config-dir "$CONFIG" \
	--addr 127.0.0.1 --port "$PORT2" --base-url "$BASE2" --no-systemd >"$TMP/install2.out"
grep -q 'Keeping existing' "$TMP/install2.out" || fail "re-run did not report keeping existing env"
grep -q 'Removed POSTHOOK_WEB_DIR' "$TMP/install2.out" || fail "re-run did not remove POSTHOOK_WEB_DIR"
grep -Fxq "POSTHOOK_PORT=$PORT1" "$ENV_FILE" || fail "re-run without --force-env changed existing port"
grep -Fxq "POSTHOOK_BASE_URL=$BASE1" "$ENV_FILE" || fail "re-run without --force-env changed existing base URL"
if grep -q '^POSTHOOK_WEB_DIR=' "$ENV_FILE"; then
	fail "re-run left POSTHOOK_WEB_DIR in env file"
fi
[ "$(stat -c %a "$ENV_FILE")" = "600" ] || fail "existing env file mode is not 600 after re-run"
[ "$(sha_of "$DATA/posthook.db")" = "$DB_SHA" ] || fail "re-run modified database"
[ "$(sha_of "$DATA/posthook.db.master.key")" = "$KEY_SHA" ] || fail "re-run modified master key"
cmp -s "$BIN" "$PREFIX/bin/ph" || fail "re-run changed installed binary"
ok "re-run preserves existing env file, database, and master key and strips legacy POSTHOOK_WEB_DIR"

# --force-env replaces env file while preserving DB/key.
PH_BIN="$BIN" "$REPO_ROOT/scripts/install.sh" --skip-build --force-env \
	--prefix "$PREFIX" --data-dir "$DATA" --config-dir "$CONFIG" \
	--addr 127.0.0.1 --port "$PORT2" --base-url "$BASE2" --no-systemd >"$TMP/install3.out"
grep -Fxq "POSTHOOK_PORT=$PORT2" "$ENV_FILE" || fail "--force-env did not update port"
grep -Fxq "POSTHOOK_BASE_URL=$BASE2" "$ENV_FILE" || fail "--force-env did not update base URL"
[ "$(stat -c %a "$ENV_FILE")" = "600" ] || fail "forced env file mode is not 600"
[ "$(sha_of "$DATA/posthook.db")" = "$DB_SHA" ] || fail "--force-env modified database"
[ "$(sha_of "$DATA/posthook.db.master.key")" = "$KEY_SHA" ] || fail "--force-env modified master key"
ok "--force-env updates the env file while preserving database and master key"

start_installed "$ENV_FILE" "$PREFIX/bin/ph" "$TMP/server2.log"
wait_health "$BASE2" || fail "server with --force-env config did not become healthy on $PORT2"
curl -fsS "$BASE2/api/v1/session" >"$TMP/session2.json"
grep -q '"state":"signed_out"' "$TMP/session2.json" || fail "existing owner state was not preserved"
ok "forced env starts on new port and existing owner state is preserved"
stop_running || fail "second server instance did not stop cleanly"

# Relative PH_BIN from another working directory.
mkdir -p "$TMP/cwd"
REL_BIN="$(python3 -c 'import os,sys; print(os.path.relpath(sys.argv[1], sys.argv[2]))' "$BIN" "$TMP/cwd")"
(cd "$TMP/cwd" && PH_BIN="$REL_BIN" "$REPO_ROOT/scripts/install.sh" --skip-build \
	--prefix "$TMP/rel/prefix" --data-dir "$TMP/rel/data" --config-dir "$TMP/rel/config" \
	--no-systemd >"$TMP/install-rel.out")
cmp -s "$BIN" "$TMP/rel/prefix/bin/ph" || fail "relative PH_BIN install did not install the stub"
ok "relative PH_BIN works when invoked from another directory"

# Missing binary fails before installation.
set +e
PH_BIN="$TMP/does-not-exist" "$REPO_ROOT/scripts/install.sh" --skip-build \
	--prefix "$TMP/missing/prefix" --data-dir "$TMP/missing/data" --config-dir "$TMP/missing/config" \
	--no-systemd >"$TMP/install-missing.out" 2>&1
rc=$?
set -e
[ "$rc" -ne 0 ] || fail "missing PH_BIN should fail"
grep -q 'binary not found' "$TMP/install-missing.out" || fail "missing binary error message is unclear"
[ ! -e "$TMP/missing" ] || fail "missing binary still created install directories"
ok "missing binary fails cleanly without creating install directories"

# --- Root/systemd unit generation in an isolated mount namespace ---
# Uses user namespaces + bind-mounted unit/run dirs and a fake systemctl, so the
# host's systemd is never invoked and no host files are changed.
if command -v unshare >/dev/null 2>&1 && unshare -r -m true >/dev/null 2>&1; then
	SIM_BASE="${TMPDIR:-/tmp}"
	case "$SIM_BASE/" in
		/dev/*|/proc/*|/sys/*) SIM_BASE="/var/tmp" ;;
	esac
	if [ -d "$SIM_BASE" ] && [ -w "$SIM_BASE" ]; then
		SIM_ROOT="$(mktemp -d "$SIM_BASE/posthook-test-systemd.XXXXXX")"
		mkdir -p "$SIM_ROOT/units" "$SIM_ROOT/run-systemd" "$SIM_ROOT/fakebin"
		cat > "$SIM_ROOT/fakebin/systemctl" <<'FAKE'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "${FAKE_SYSTEMCTL_LOG:?}"
exit 0
FAKE
		chmod 0755 "$SIM_ROOT/fakebin/systemctl"
		: > "$SIM_ROOT/systemctl.log"
		chmod 0666 "$SIM_ROOT/systemctl.log"
		SIM_PORT="$(free_port)"
		SIM_BASE_URL="http://127.0.0.1:$SIM_PORT"
		if unshare -r -m bash -c '
			set -e
			mount --bind "$1/units" /etc/systemd/system
			mount --bind "$1/run-systemd" /run/systemd/system
			export PATH="$1/fakebin:$PATH"
			export FAKE_SYSTEMCTL_LOG="$1/systemctl.log"
			PH_BIN="$2" "$3/scripts/install.sh" --skip-build --systemd --user root \
				--prefix "$1/prefix" --data-dir "$1/data" --config-dir "$1/config" \
				--addr 127.0.0.1 --port "$4" --base-url "$5" >"$1/install.out" 2>&1
		' _ "$SIM_ROOT" "$BIN" "$REPO_ROOT" "$SIM_PORT" "$SIM_BASE_URL"; then
			UNIT="$SIM_ROOT/units/posthook.service"
			[ -f "$UNIT" ] || fail "systemd unit was not generated"
			[ "$(stat -c %a "$UNIT")" = "644" ] || fail "systemd unit mode is not 644"
			[ "$(stat -c %a "$SIM_ROOT/config/posthook.env")" = "640" ] || fail "systemd env file mode is not 640"
			cmp -s "$BIN" "$SIM_ROOT/prefix/bin/ph" || fail "systemd install binary mismatch"
			grep -q '^\[Unit\]$' "$UNIT" || fail "unit missing [Unit]"
			grep -Fxq 'Description=PostHook webhook server' "$UNIT" || fail "unit description missing"
			grep -q '^After=network-online.target$' "$UNIT" || fail "unit After missing"
			grep -q '^Type=simple$' "$UNIT" || fail "unit Type missing"
			grep -Fxq 'User=root' "$UNIT" || fail "unit User missing"
			grep -Fxq "WorkingDirectory=$SIM_ROOT/data" "$UNIT" || fail "unit WorkingDirectory wrong"
			grep -Fxq "EnvironmentFile=$SIM_ROOT/config/posthook.env" "$UNIT" || fail "unit EnvironmentFile wrong"
			grep -Fxq "ExecStart=$SIM_ROOT/prefix/bin/ph serve" "$UNIT" || fail "unit ExecStart wrong"
			grep -Fxq 'Restart=on-failure' "$UNIT" || fail "unit Restart missing"
			grep -Fxq 'NoNewPrivileges=true' "$UNIT" || fail "unit NoNewPrivileges missing"
			grep -Fxq 'PrivateTmp=true' "$UNIT" || fail "unit PrivateTmp missing"
			grep -Fxq 'ProtectSystem=strict' "$UNIT" || fail "unit ProtectSystem missing"
			grep -Fxq 'ProtectHome=true' "$UNIT" || fail "unit ProtectHome missing"
			grep -Fxq "ReadWritePaths=$SIM_ROOT/data" "$UNIT" || fail "unit ReadWritePaths wrong"
			grep -Fxq 'UMask=0077' "$UNIT" || fail "unit UMask missing"
			grep -Fxq 'WantedBy=multi-user.target' "$UNIT" || fail "unit Install target missing"
			grep -Fxq 'daemon-reload' "$SIM_ROOT/systemctl.log" || fail "systemctl daemon-reload not called"
			grep -Fxq "enable --now posthook.service" "$SIM_ROOT/systemctl.log" || fail "systemctl enable --now not called"
			grep -Fxq -- "--no-pager --lines=0 status posthook.service" "$SIM_ROOT/systemctl.log" || fail "systemctl status not called"
			grep -q 'PostHook is installed and running.' "$SIM_ROOT/install.out" || fail "systemd install summary missing"
			if grep -Eq '(whsec_|phk_)[A-Za-z0-9_-]+' "$UNIT" "$SIM_ROOT/config/posthook.env" "$SIM_ROOT/install.out"; then
				fail "systemd install artifacts contain a secret or token"
			fi
			if command -v systemd-analyze >/dev/null 2>&1; then
				if systemd-analyze verify "$UNIT" >"$TMP/analyze.out" 2>&1; then
					ok "systemd-analyze verify accepts the generated hardened unit"
				else
					cat "$TMP/analyze.out" >&2
					fail "systemd-analyze verify rejected the generated unit"
				fi
			else
				echo "test-install: skip: systemd-analyze not installed; unit text checked only"
			fi
			ok "root simulated systemd install generates hardened unit, calls systemctl, and sets modes"
		else
			sed -n '1,120p' "$SIM_ROOT/install.out" >&2 || true
			fail "simulated root/systemd install failed"
		fi
	else
		echo "test-install: skip: no writable non-/dev base for systemd unit simulation"
	fi
else
	echo "test-install: skip: unshare -r -m is unavailable; root/systemd unit generation was not exercised"
	echo "test-install: note: real systemd service activation was not tested on this host"
fi

echo "test-install: PASS (${checks} checks)"
