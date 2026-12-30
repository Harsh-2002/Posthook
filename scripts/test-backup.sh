#!/usr/bin/env bash
# End-to-end test for scripts/backup.sh and scripts/restore.sh.
# Runs a real PostHook binary in temporary directories and localhost ports.
set -euo pipefail

REPO_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
BIN="${1:-${PH_BIN:-$REPO_ROOT/ph}}"
case "$BIN" in
	/*) ;;
	*) BIN="$PWD/$BIN" ;;
esac
[ -x "$BIN" ] || { echo "test-backup: binary not found or not executable: $BIN" >&2; exit 1; }
command -v python3 >/dev/null 2>&1 || { echo "test-backup: python3 is required" >&2; exit 1; }

exec python3 - "$BIN" "$REPO_ROOT" <<'PY'
import base64
import hashlib
import hmac
import http.client
import http.server
import json
import os
import shutil
import signal
import socket
import stat
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse

BIN = sys.argv[1]
REPO_ROOT = sys.argv[2]
BACKUP_SH = os.path.join(REPO_ROOT, "scripts", "backup.sh")
RESTORE_SH = os.path.join(REPO_ROOT, "scripts", "restore.sh")

OWNER_USER = "backup-owner"
OWNER_PASS = "Backup test passphrase 2026!"
ENDPOINT_SECRET_FALLBACK = None
DEST_SECRET = "whsec_backup_destination_secret_9f2c"

procs = []
servers = []
tmp_root = tempfile.mkdtemp(prefix="posthook-test-backup-")
checks = 0


def check(cond, msg):
    global checks
    if not cond:
        raise AssertionError(msg)
    checks += 1
    print(f"test-backup: ok: {msg}")


def free_port():
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


class Sink:
    def __init__(self):
        self.port = free_port()
        self.requests = []
        self.lock = threading.Lock()
        outer = self

        class Handler(http.server.BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *args):
                pass

            def _handle(self):
                length = int(self.headers.get("Content-Length", "0") or "0")
                body = self.rfile.read(length) if length else b""
                headers = {k.lower(): v for k, v in self.headers.items()}
                with outer.lock:
                    outer.requests.append({
                        "method": self.command,
                        "path": self.path,
                        "headers": headers,
                        "body": body,
                    })
                data = b'{"ok":true}'
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            do_POST = _handle
            do_PUT = _handle
            do_PATCH = _handle

        self.httpd = http.server.ThreadingHTTPServer(("127.0.0.1", self.port), Handler)
        self.httpd.daemon_threads = True
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        servers.append(self)

    def wait_for(self, predicate, timeout=8.0):
        deadline = time.time() + timeout
        while time.time() < deadline:
            with self.lock:
                for r in self.requests:
                    if predicate(r):
                        return r
            time.sleep(0.05)
        return None

    def close(self):
        try:
            self.httpd.shutdown()
            self.httpd.server_close()
        except Exception:
            pass


class Resp:
    def __init__(self, status, headers, body):
        self.status = status
        self.headers = headers
        self.body = body

    def json(self):
        return json.loads(self.body.decode("utf-8"))

    def header(self, name):
        return self.headers.get(name)


def request(port, method, path, body=None, headers=None, cookie=None):
    h = dict(headers or {})
    if isinstance(body, (dict, list)):
        body = json.dumps(body).encode("utf-8")
        h.setdefault("Content-Type", "application/json")
    elif isinstance(body, str):
        body = body.encode("utf-8")
    if cookie:
        h["Cookie"] = cookie
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    try:
        conn.request(method, path, body=body, headers=h)
        r = conn.getresponse()
        data = r.read()
        hdrs = {}
        for k, v in r.getheaders():
            hdrs[k.lower()] = v
        return Resp(r.status, hdrs, data)
    finally:
        conn.close()


def start_server(db_path, port, base_url=None, public=False, env_extra=None, extra_key=None):
    os.makedirs(os.path.dirname(db_path), exist_ok=True)
    env = {
        "PATH": os.environ.get("PATH", "/usr/bin:/bin"),
        "HOME": os.environ.get("HOME", "/tmp"),
        "POSTHOOK_ADDR": "127.0.0.1",
        "POSTHOOK_PORT": str(port),
        "POSTHOOK_DB": db_path,
        "POSTHOOK_BASE_URL": base_url or f"http://127.0.0.1:{port}",
    }
    if public:
        env["POSTHOOK_PUBLIC"] = "1"
    if env_extra:
        env.update(env_extra)
    log_path = os.path.join(os.path.dirname(db_path), f"server-{port}.log")
    log = open(log_path, "wb")
    proc = subprocess.Popen([BIN], env=env, stdout=log, stderr=subprocess.STDOUT)
    proc._test_log = log
    proc._test_log_path = log_path
    procs.append(proc)
    deadline = time.time() + 10
    while time.time() < deadline:
        if proc.poll() is not None:
            log.flush()
            raise AssertionError(f"server exited early on port {port}")
        try:
            r = request(port, "GET", "/healthz")
            if r.status == 200:
                return proc
        except Exception:
            time.sleep(0.05)
    raise AssertionError(f"server did not become healthy on port {port}")


def stop_server(proc, expect_clean=True):
    if proc.poll() is not None:
        return proc.returncode
    proc.send_signal(signal.SIGTERM)
    try:
        rc = proc.wait(timeout=10)
    except subprocess.TimeoutExpired:
        proc.kill()
        rc = proc.wait(timeout=5)
    try:
        proc._test_log.close()
    except Exception:
        pass
    if expect_clean:
        assert rc == 0, f"server exited with {rc}"
    return rc


def run(cmd, env=None, expect=0):
    e = dict(os.environ)
    e.pop("POSTHOOK_MASTER_KEY", None)
    if env:
        e.update(env)
    p = subprocess.run(cmd, env=e, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    if expect is not None:
        assert p.returncode == expect, f"command {cmd[0]} returned {p.returncode}, expected {expect}: {p.stderr.strip()}"
    return p


def parse_manifest(path):
    fields = {}
    files = {}
    with open(path, "r", encoding="utf-8") as f:
        for line in f.read().splitlines():
            if line.startswith("file="):
                rest = line[len("file="):]
                name, rest2 = rest.split(" ", 1)
                kv = {}
                for item in rest2.split(" "):
                    k, v = item.split("=", 1)
                    kv[k] = v
                files[name] = kv
            else:
                k, v = line.split("=", 1)
                fields[k] = v
    return fields, files


def posthook_sign(secret, body, ts=None):
    ts = str(int(time.time()) if ts is None else ts)
    mac = hmac.new(secret.encode(), (ts + ".").encode() + body, hashlib.sha256).hexdigest()
    return ts, "sha256=" + mac


def verify_outbound(req, secret, expected_body, expected_event=None):
    headers = req["headers"]
    ts = headers.get("x-posthook-timestamp")
    sig = headers.get("x-posthook-signature")
    if not ts or not sig or not sig.startswith("sha256="):
        return False
    expected = hmac.new(secret.encode(), (ts + ".").encode() + req["body"], hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig[7:], expected):
        return False
    if req["body"] != expected_body:
        return False
    if expected_event is not None and headers.get("x-posthook-event") != expected_event:
        return False
    return True


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def copy_backup(name, src_backup):
    dst = os.path.join(tmp_root, name)
    shutil.copytree(src_backup, dst)
    return dst


def main():
    print("test-backup: temp root", tmp_root)
    r = run([BACKUP_SH, "--help"], expect=0)
    check("Usage:" in r.stdout and "stopped" in r.stdout, "backup --help documents the stopped-server requirement")
    r = run([RESTORE_SH, "--help"], expect=0)
    check("Usage:" in r.stdout and "--force" in r.stdout, "restore --help documents usage and --force")

    sink = Sink()
    app_port = free_port()
    app_base = f"http://127.0.0.1:{app_port}"
    db = os.path.join(tmp_root, "orig", "posthook.db")
    proc = start_server(db, app_port, base_url=app_base)

    # Setup owner and create an admin API key.
    r = request(app_port, "POST", "/api/v1/setup", {"username": OWNER_USER, "password": OWNER_PASS})
    check(r.status == 200, "owner setup succeeds")
    set_cookie = r.header("set-cookie") or ""
    cookie = set_cookie.split(";", 1)[0]
    csrf = r.json()["csrf_token"]
    check("HttpOnly" in set_cookie and "SameSite=Lax" in set_cookie, "session cookie is HttpOnly and SameSite=Lax")

    r = request(app_port, "POST", "/api/v1/api-keys",
                {"name": "backup-test-admin", "preset": "admin"},
                headers={"X-Posthook-CSRF": csrf, "Origin": app_base}, cookie=cookie)
    check(r.status == 201, "admin API key created")
    admin_token = r.json()["token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}

    # Endpoint, destination, route, signed event, delivery.
    r = request(app_port, "POST", "/api/v1/endpoints",
                {"name": "Backup Endpoint", "slug": "backup-hook",
                 "verification_preset": "posthook", "reject_invalid": True}, headers=admin_headers)
    check(r.status == 201, "endpoint created")
    ep_json = r.json()
    ep_id = ep_json["endpoint"]["id"]
    ep_slug = ep_json["endpoint"]["slug"]
    ep_hint = ep_json["endpoint"]["secret_hint"]
    ep_secret = ep_json["secret"]
    check(ep_slug == "backup-hook" and ep_secret.startswith("whsec_") and ep_hint and ep_secret.endswith(ep_hint[-4:]),
          "endpoint generated a sealed secret with a matching hint")

    r = request(app_port, "PATCH", "/api/v1/settings", {"allow_http_destinations": True}, headers=admin_headers)
    check(r.status == 200, "allow_http_destinations enabled")

    r = request(app_port, "POST", "/api/v1/destinations",
                {"name": "Backup Sink", "url": f"http://127.0.0.1:{sink.port}/sink",
                 "method": "POST", "signing_secret": DEST_SECRET,
                 "headers": [{"name": "X-Backup-Probe", "value": "header-proof-42"}],
                 "ssrf_policy": "private", "allow_http": True}, headers=admin_headers)
    check(r.status == 201, "local sink destination created with sealed secret and header")
    dst_json = r.json()
    dst_id = dst_json["destination"]["id"]
    dst_hint = dst_json["destination"]["signing_secret_hint"]

    r = request(app_port, "POST", "/api/v1/routes",
                {"endpoint_id": ep_id, "name": "Backup Route", "enabled": True,
                 "transform": "original", "destination_ids": [dst_id]}, headers=admin_headers)
    check(r.status == 201, "route created")
    route_id = r.json()["route"]["id"]

    body1 = b'{"backup":"before"}'
    ts1, sig1 = posthook_sign(ep_secret, body1)
    r = request(app_port, "POST", f"/{ep_slug}?source=before", body1,
                headers={"Content-Type": "application/json",
                         "X-Posthook-Timestamp": ts1, "X-Posthook-Signature": sig1})
    check(r.status == 202, "signed pre-backup ingress accepted")
    event1_id = r.json()["id"]
    got = sink.wait_for(lambda rec: verify_outbound(rec, DEST_SECRET, body1, event1_id))
    check(got is not None and got["headers"].get("x-backup-probe") == "header-proof-42" and got["path"] == "/sink",
          "pre-backup delivery uses sealed destination secret and extra header")

    # Active server must make backup refuse.
    active_out = os.path.join(tmp_root, "active-backup")
    p = run([BACKUP_SH, "--db", db, "--out", active_out, "--ph", BIN], expect=None)
    check(p.returncode != 0 and "stop PostHook" in p.stderr and not os.path.exists(active_out),
          "backup refuses while the server is running and leaves no artifact")

    stop_server(proc)
    # Clean stop checkpoints WAL; backup must include database and key.
    backup_dir = os.path.join(tmp_root, "backup-main")
    p = run([BACKUP_SH, "--db", db, "--out", backup_dir, "--ph", BIN])
    check(os.path.isdir(backup_dir) and (os.stat(backup_dir).st_mode & 0o777) == 0o700,
          "backup directory created with mode 0700")
    names = sorted(os.listdir(backup_dir))
    check("manifest.txt" in names and "posthook.db" in names and "posthook.db.master.key" in names,
          "backup contains manifest, database, and master key")
    for name in names:
        check((os.stat(os.path.join(backup_dir, name)).st_mode & 0o777) == 0o600,
              f"backup file {name} has mode 0600")
    fields, files = parse_manifest(os.path.join(backup_dir, "manifest.txt"))
    check(fields.get("format") == "posthook-backup-v1" and fields.get("created_at") and fields.get("created_at_epoch"),
          "manifest records format and timestamps")
    check(fields.get("key_source") == "file" and fields.get("key_included") == "1" and fields.get("doctor") == "healthy",
          "manifest records file-based key and healthy doctor result")
    check(set(files.keys()) == {"posthook.db", "posthook.db.master.key"},
          "clean-stop backup file set is database plus key")
    for name, meta in files.items():
        fpath = os.path.join(backup_dir, name)
        check(meta["sha256"] == sha256_file(fpath) and meta["size"] == str(os.path.getsize(fpath)) and meta["mode"] == "600",
              f"manifest hash, size, and mode match {name}")
    # Secrets must not leak into backup output or manifest.
    manifest_text = open(os.path.join(backup_dir, "manifest.txt"), encoding="utf-8").read()
    combined = p.stdout + p.stderr + manifest_text
    for secret in (ep_secret, DEST_SECRET, admin_token, OWNER_PASS):
        check(secret not in combined, "backup output/manifest does not contain secrets or tokens")

    # Tampered/corrupt artifacts are rejected before touching the target.
    corrupt_db = copy_backup("corrupt-db", backup_dir)
    target = os.path.join(tmp_root, "restore-corrupt-db")
    db_bytes = bytearray(open(os.path.join(corrupt_db, "posthook.db"), "rb").read())
    db_bytes[-1] ^= 0xFF
    open(os.path.join(corrupt_db, "posthook.db"), "wb").write(db_bytes)
    p = run([RESTORE_SH, "--backup", corrupt_db, "--target", target, "--ph", BIN], expect=None)
    check(p.returncode != 0 and "SHA-256 mismatch" in p.stderr and not os.path.exists(target),
          "restore rejects tampered database bytes without creating target")

    missing_key = copy_backup("missing-key", backup_dir)
    os.remove(os.path.join(missing_key, "posthook.db.master.key"))
    target = os.path.join(tmp_root, "restore-missing-key")
    p = run([RESTORE_SH, "--backup", missing_key, "--target", target, "--ph", BIN], expect=None)
    check(p.returncode != 0 and not os.path.exists(target), "restore rejects backup with missing key file")

    bad_manifest = copy_backup("bad-manifest", backup_dir)
    mpath = os.path.join(bad_manifest, "manifest.txt")
    text = open(mpath, encoding="utf-8").read()
    text = text.replace("format=posthook-backup-v1", "format=posthook-backup-v999")
    open(mpath, "w", encoding="utf-8").write(text)
    target = os.path.join(tmp_root, "restore-bad-manifest")
    p = run([RESTORE_SH, "--backup", bad_manifest, "--target", target, "--ph", BIN], expect=None)
    check(p.returncode != 0 and not os.path.exists(target), "restore rejects malformed/unsupported manifest")

    extra_file = copy_backup("extra-file", backup_dir)
    open(os.path.join(extra_file, "unexpected.txt"), "w", encoding="utf-8").write("extra")
    target = os.path.join(tmp_root, "restore-extra")
    p = run([RESTORE_SH, "--backup", extra_file, "--target", target, "--ph", BIN], expect=None)
    check(p.returncode != 0 and "unexpected file" in p.stderr and not os.path.exists(target),
          "restore rejects unexpected files in backup directory")

    # Non-empty target refused unless --force; --force replaces only managed files.
    nonempty = os.path.join(tmp_root, "target-nonempty")
    os.makedirs(nonempty)
    sentinel = os.path.join(nonempty, "keep.txt")
    open(sentinel, "w", encoding="utf-8").write("keep-me")
    # Stale database sidecars must not survive a forced restore.
    open(os.path.join(nonempty, "posthook.db-wal"), "wb").write(b"stale-wal")
    open(os.path.join(nonempty, "posthook.db-shm"), "wb").write(b"stale-shm")
    open(os.path.join(nonempty, "posthook.db"), "wb").write(b"stale-db")
    p = run([RESTORE_SH, "--backup", backup_dir, "--target", nonempty, "--ph", BIN], expect=None)
    check(p.returncode != 0 and "not empty" in p.stderr, "restore refuses non-empty target without --force")
    check(open(sentinel, encoding="utf-8").read() == "keep-me" and open(os.path.join(nonempty, "posthook.db"), "rb").read() == b"stale-db",
          "refused restore leaves target untouched")

    # Normal restore into a new directory.
    restored = os.path.join(tmp_root, "restored")
    p = run([RESTORE_SH, "--backup", backup_dir, "--target", restored, "--ph", BIN])
    check((os.stat(restored).st_mode & 0o777) == 0o700, "restored directory mode is 0700")
    restored_names = sorted(os.listdir(restored))
    check(restored_names == ["posthook.db", "posthook.db.master.key"], "restored target has database and key only")
    for name in restored_names:
        path = os.path.join(restored, name)
        check((os.stat(path).st_mode & 0o777) == 0o600, f"restored {name} has mode 0600")
        check(sha256_file(path) == files[name]["sha256"], f"restored {name} hash matches manifest")
    doctor_env = dict(os.environ)
    doctor_env.pop("POSTHOOK_MASTER_KEY", None)
    doctor_env["POSTHOOK_DB"] = os.path.join(restored, "posthook.db")
    dp = subprocess.run([BIN, "doctor"], env=doctor_env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    check(dp.returncode == 0 and "result: healthy" in dp.stdout and "integrity: ok" in dp.stdout,
          "ph doctor reports healthy restored database")
    for secret in (ep_secret, DEST_SECRET, admin_token, OWNER_PASS):
        check(secret not in dp.stdout, "doctor output does not expose secrets")

    # Force restore into non-empty target works, preserves unrelated file, removes stale sidecars.
    p = run([RESTORE_SH, "--backup", backup_dir, "--target", nonempty, "--force", "--ph", BIN])
    check(open(sentinel, encoding="utf-8").read() == "keep-me", "--force preserves unrelated files")
    check(not os.path.exists(os.path.join(nonempty, "posthook.db-wal")) and not os.path.exists(os.path.join(nonempty, "posthook.db-shm")),
          "--force removes stale sidecars not present in backup")
    check(sha256_file(os.path.join(nonempty, "posthook.db")) == files["posthook.db"]["sha256"],
          "--force replaces the database with the verified backup copy")

    # Existing empty target is allowed without --force.
    empty_target = os.path.join(tmp_root, "empty-target")
    os.makedirs(empty_target)
    p = run([RESTORE_SH, "--backup", backup_dir, "--target", empty_target, "--ph", BIN])
    check(sha256_file(os.path.join(empty_target, "posthook.db")) == files["posthook.db"]["sha256"],
          "restore accepts an existing empty target directory")

    # Start the restored binary and verify data and secret usability.
    restored_port = free_port()
    restored_base = f"http://127.0.0.1:{restored_port}"
    restored_proc = start_server(os.path.join(restored, "posthook.db"), restored_port, base_url=restored_base)
    r = request(restored_port, "GET", "/api/v1/session")
    check(r.status == 200 and r.json().get("state") == "signed_out", "restored private server requires sign-in")

    r = request(restored_port, "POST", "/api/v1/session", {"username": OWNER_USER, "password": OWNER_PASS})
    check(r.status == 200 and "ph_session=" in (r.header("set-cookie") or ""), "restored server accepts the original owner password")
    new_cookie = (r.header("set-cookie") or "").split(";", 1)[0]
    r = request(restored_port, "GET", "/api/v1/session", cookie=new_cookie)
    check(r.status == 200 and r.json().get("state") == "signed_in", "restored session works")

    r = request(restored_port, "GET", "/api/v1/endpoints", headers=admin_headers)
    check(r.status == 200 and len(r.json()["data"]) == 1, "restored API key still authenticates")
    ep_restored = r.json()["data"][0]
    check(ep_restored["id"] == ep_id and ep_restored["slug"] == ep_slug and ep_restored["secret_hint"] == ep_hint,
          "restored endpoint identity and secret hint match")

    r = request(restored_port, "GET", "/api/v1/destinations", headers=admin_headers)
    dlist = r.json()["data"]
    check(len(dlist) == 1 and dlist[0]["id"] == dst_id and dlist[0]["signing_secret_hint"] == dst_hint,
          "restored destination and secret hint match")
    r = request(restored_port, "GET", "/api/v1/routes", headers=admin_headers)
    check(len(r.json()["data"]) == 1 and r.json()["data"][0]["id"] == route_id, "restored route matches")
    r = request(restored_port, "GET", "/api/v1/settings", headers=admin_headers)
    check(r.json().get("allow_http_destinations") is True, "restored settings persisted")

    r = request(restored_port, "GET", f"/api/v1/events?endpoint_id={ep_id}", headers=admin_headers)
    check(r.status == 200 and len(r.json()["data"]) == 1 and r.json()["data"][0]["id"] == event1_id,
          "pre-backup event persisted")
    r = request(restored_port, "GET", f"/api/v1/events/{event1_id}", headers=admin_headers)
    check(r.status == 200 and r.json()["event"]["body_text"] == '{"backup":"before"}', "pre-backup event body persisted")

    # Invalid signature still rejected after restore.
    r = request(restored_port, "POST", f"/{ep_slug}", body1,
                headers={"Content-Type": "application/json", "X-Posthook-Timestamp": ts1, "X-Posthook-Signature": "sha256=" + "0" * 64})
    check(r.status == 401, "restored endpoint still rejects invalid signatures")

    # Valid signature uses the restored (decrypted) endpoint secret.
    body2 = b'{"backup":"after"}'
    ts2, sig2 = posthook_sign(ep_secret, body2)
    r = request(restored_port, "POST", f"/{ep_slug}?source=after", body2,
                headers={"Content-Type": "application/json", "X-Posthook-Timestamp": ts2, "X-Posthook-Signature": sig2})
    check(r.status == 202, "restored endpoint verifies signature with original secret")
    event2_id = r.json()["id"]
    got2 = sink.wait_for(lambda rec: verify_outbound(rec, DEST_SECRET, body2, event2_id))
    check(got2 is not None and got2["headers"].get("x-backup-probe") == "header-proof-42",
          "restored destination decrypts signing secret and sealed extra header for delivery")

    stop_server(restored_proc)

    # Crash-left WAL/SHM set: backup must copy the database files as a set,
    # verify on a copy, restore the exact set, and preserve committed events.
    wal_db_dir = os.path.join(tmp_root, "wal-orig")
    os.makedirs(wal_db_dir)
    wal_db = os.path.join(wal_db_dir, "posthook.db")
    wal_port = free_port()
    wal_proc = start_server(wal_db, wal_port, public=True)
    r = request(wal_port, "POST", "/api/v1/endpoints",
                {"name": "WAL Endpoint", "slug": "wal-hook", "verification_preset": "none"})
    check(r.status == 201, "WAL scenario endpoint created")
    wal_body = b'{"wal":"durable"}'
    r = request(wal_port, "POST", "/wal-hook", wal_body, headers={"Content-Type": "application/json"})
    check(r.status == 202, "WAL scenario event ingested")
    wal_event = r.json()["id"]
    wal_proc.kill()
    wal_proc.wait(timeout=5)
    try:
        wal_proc._test_log.close()
    except Exception:
        pass
    check(os.path.exists(wal_db + "-wal") and os.path.exists(wal_db + "-shm"),
          "crash-left WAL/SHM files exist after SIGKILL")
    wal_backup = os.path.join(tmp_root, "backup-wal")
    p = run([BACKUP_SH, "--db", wal_db, "--out", wal_backup, "--ph", BIN])
    wf, wfiles = parse_manifest(os.path.join(wal_backup, "manifest.txt"))
    check({"posthook.db", "posthook.db-wal", "posthook.db-shm", "posthook.db.master.key"}.issubset(set(wfiles.keys())) and
          wf.get("key_source") == "file" and wf.get("doctor") == "healthy",
          "backup copies and verifies WAL/SHM set when server is stopped")
    wal_restore = os.path.join(tmp_root, "wal-restored")
    p = run([RESTORE_SH, "--backup", wal_backup, "--target", wal_restore, "--ph", BIN])
    check(sorted(os.listdir(wal_restore)) == ["posthook.db", "posthook.db-shm", "posthook.db-wal", "posthook.db.master.key"],
          "restore of WAL/SHM backup restores the full file set")
    for name in ("posthook.db", "posthook.db-wal", "posthook.db-shm", "posthook.db.master.key"):
        check(sha256_file(os.path.join(wal_restore, name)) == wfiles[name]["sha256"],
              f"restored WAL-set file {name} matches manifest hash")
    wal_restored_port = free_port()
    wal_restored_proc = start_server(os.path.join(wal_restore, "posthook.db"), wal_restored_port, public=True)
    r = request(wal_restored_port, "GET", "/api/v1/events?limit=200")
    ev_ids = [e.get("id") for e in (r.json() or {}).get("data") or []]
    check(r.status == 200 and wal_event in ev_ids, "restored WAL-set server recovers committed event")
    stop_server(wal_restored_proc)

    # Env master key path: note only, never copy the key.
    env_key_raw = os.urandom(32)
    env_key = base64.urlsafe_b64encode(env_key_raw).decode().rstrip("=")
    env_db_dir = os.path.join(tmp_root, "envkey")
    os.makedirs(env_db_dir)
    env_db = os.path.join(env_db_dir, "posthook.db")
    env_port = free_port()
    env_proc = start_server(env_db, env_port, public=True, env_extra={"POSTHOOK_MASTER_KEY": env_key})
    stop_server(env_proc)
    env_backup = os.path.join(tmp_root, "backup-env")
    p = run([BACKUP_SH, "--db", env_db, "--out", env_backup, "--ph", BIN],
            env={"POSTHOOK_MASTER_KEY": env_key})
    ef, efl = parse_manifest(os.path.join(env_backup, "manifest.txt"))
    check(ef.get("key_source") == "env" and ef.get("key_included") == "0" and set(efl.keys()) == {"posthook.db"},
          "env-key backup notes env key and does not copy a key file")
    found_env_key = False
    for dirpath, _, filenames in os.walk(env_backup):
        for fn in filenames:
            data = open(os.path.join(dirpath, fn), "rb").read()
            if env_key.encode() in data:
                found_env_key = True
    check(not found_env_key and env_key not in (p.stdout + p.stderr), "env master key is never written to artifact/output")
    env_restore_fail = os.path.join(tmp_root, "env-restore-fail")
    p = run([RESTORE_SH, "--backup", env_backup, "--target", env_restore_fail, "--ph", BIN], expect=None)
    check(p.returncode != 0 and "POSTHOOK_MASTER_KEY" in p.stderr and not os.path.exists(env_restore_fail),
          "restore of env-key backup requires POSTHOOK_MASTER_KEY")
    env_restore = os.path.join(tmp_root, "env-restore")
    p = run([RESTORE_SH, "--backup", env_backup, "--target", env_restore, "--ph", BIN],
            env={"POSTHOOK_MASTER_KEY": env_key})
    check(os.path.isfile(os.path.join(env_restore, "posthook.db")) and
          not os.path.exists(os.path.join(env_restore, "posthook.db.master.key")),
          "env-key restore succeeds with POSTHOOK_MASTER_KEY and writes no key file")

    print(f"test-backup: PASS ({checks} checks)")


try:
    main()
except Exception as e:
    print(f"test-backup: FAIL: {e}", file=sys.stderr)
    sys.exit(1)
finally:
    for s in servers:
        s.close()
    for proc in procs:
        try:
            if proc.poll() is None:
                proc.send_signal(signal.SIGTERM)
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    proc.kill()
            try:
                proc._test_log.close()
            except Exception:
                pass
        except Exception:
            pass
    # Keep temp artifacts when debugging only if explicitly requested.
    if os.environ.get("TEST_KEEP_TMP") == "1":
        print("test-backup: kept", tmp_root, file=sys.stderr)
    else:
        shutil.rmtree(tmp_root, ignore_errors=True)
PY
