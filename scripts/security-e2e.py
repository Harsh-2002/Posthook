#!/usr/bin/env python3
"""PostHook security and operational-scope end-to-end tests (stdlib only).

Starts temporary private/public PostHook servers on localhost with disposable
SQLite databases and exercises adversarial negative cases:
  - private management API auth, setup closure, login/setup rate limits
  - cookie session CSRF/Origin enforcement and cookie flags
  - API key scopes, revocation, expiry, malformed bearer/cookie handling
  - ingress signature rejection, rotation grace, presets, paused endpoints
  - payload limit, endpoint rate limit, slug validation and path traversal
  - destination SSRF policy and HTTP opt-in
  - security headers/CSP, metrics/audit secret hygiene
  - public-mode intended open behavior
  - malformed input handling (no 5xx) and dependency hygiene notes

Operational scope assumptions verified/documented here: single node, single
database, single owner; no HA, multi-tenancy, or cross-process leadership;
audit log has no automatic retention purge; login/setup rate limits and ingress
rate limits are in-memory per process/per endpoint and reset on restart;
/metrics is unauthenticated aggregate-only by design; offline backups require
stopping the server (see scripts/backup.sh). Blood 0.0.25 and its crypto/TLS
are unaudited external limitations; terminate public TLS at a reverse proxy.
"""

import base64
import hashlib
import hmac
import http.client
import http.server
import json
import os
import re
import shutil
import signal
import socket
import sqlite3
import stat
import subprocess
import sys
import tempfile
import threading
import time

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if len(sys.argv) > 1 and sys.argv[1] in ("-h", "--help"):
    print(__doc__)
    raise SystemExit(0)
BIN = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("PH_BIN") or os.path.join(REPO_ROOT, "ph")

passes = 0
failures = []
servers = []
procs = []
tmp_root = None


def check(name, cond, detail=""):
    global passes
    if cond:
        passes += 1
        print(f"security-e2e: ok: {name}")
    else:
        failures.append((name, detail))
        print(f"security-e2e: FAIL: {name}" + (f" ({detail})" if detail else ""))


def fatal(msg):
    print(f"security-e2e: FATAL: {msg}", file=sys.stderr)
    raise SystemExit(2)


def section(title):
    print(f"security-e2e: -- {title} --")


def free_port():
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def avoid_minute_boundary():
    ms = int(time.time() * 1000) % 60000
    if ms > 57000:
        time.sleep((60000 - ms) / 1000.0 + 0.1)


class Resp:
    def __init__(self, status, headers, body):
        self.status = status
        self.headers = headers
        self.body = body

    def get(self, name):
        return self.headers.get(name.lower())

    def all(self, name):
        return [v for k, v in self.headers.items() if k.lower() == name.lower()]

    def json(self):
        try:
            return json.loads(self.body.decode("utf-8"))
        except Exception:
            return None

    def code(self):
        j = self.json()
        if isinstance(j, dict) and isinstance(j.get("error"), dict):
            return j["error"].get("code") or ""
        return ""


class Server:
    def __init__(self, label, public=False, access_public=False, base_url=None, env_extra=None):
        self.label = label
        self.dir = tempfile.mkdtemp(prefix=f"posthook-sec-{label}-")
        self.port = free_port()
        self.db = os.path.join(self.dir, "posthook.db")
        self.base = base_url or f"http://127.0.0.1:{self.port}"
        env = {}
        strip = {
            "POSTHOOK_MASTER_KEY", "POSTHOOK_WEB_DIR", "POSTHOOK_API_KEY", "POSTHOOK_PUBLIC",
            "POSTHOOK_ACCESS", "POSTHOOK_DB", "POSTHOOK_ADDR", "POSTHOOK_PORT", "POSTHOOK_BASE_URL",
            "POSTHOOK_URL",
        }
        for k, v in os.environ.items():
            if k not in strip:
                env[k] = v
        env.update({
            "POSTHOOK_ADDR": "127.0.0.1",
            "POSTHOOK_PORT": str(self.port),
            "POSTHOOK_DB": self.db,
            "POSTHOOK_BASE_URL": self.base,
        })
        if public:
            env["POSTHOOK_PUBLIC"] = "1"
        if access_public:
            env["POSTHOOK_ACCESS"] = "public"
        if env_extra:
            env.update(env_extra)
        self.log_path = os.path.join(self.dir, "server.log")
        self.log = open(self.log_path, "wb")
        self.proc = subprocess.Popen([BIN], env=env, stdout=self.log, stderr=subprocess.STDOUT)
        procs.append(self.proc)
        deadline = time.time() + 12
        while time.time() < deadline:
            if self.proc.poll() is not None:
                self.log.flush()
                tail = open(self.log_path, "rb").read()[-2000:].decode("utf-8", "replace")
                raise RuntimeError(f"server {label} exited early: {tail}")
            try:
                r = req(self.port, "GET", "/healthz")
                if r.status == 200:
                    break
            except Exception:
                pass
            time.sleep(0.05)
        else:
            raise RuntimeError(f"server {label} did not become healthy")
        servers.append(self)

    def stop(self):
        if self.proc.poll() is None:
            self.proc.send_signal(signal.SIGTERM)
            try:
                self.proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                self.proc.wait(timeout=5)
        try:
            self.log.close()
        except Exception:
            pass


def req(port, method, path, body=None, headers=None, cookie=None, token=None, csrf=None, origin=None):
    h = dict(headers or {})
    if isinstance(body, (dict, list)):
        body = json.dumps(body).encode("utf-8")
        h.setdefault("Content-Type", "application/json")
    elif isinstance(body, str):
        body = body.encode("utf-8")
    if cookie is not None:
        h["Cookie"] = cookie
    if token is not None:
        h["Authorization"] = f"Bearer {token}"
    if csrf is not None:
        h["X-Posthook-CSRF"] = csrf
    if origin is not None:
        h["Origin"] = origin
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


def raw_http(port, method, path, headers=None, body=b"", timeout=2.5, stop_marker=None):
    lines = [f"{method} {path} HTTP/1.1", f"Host: 127.0.0.1:{port}", "Connection: close"]
    for k, v in (headers or {}).items():
        lines.append(f"{k}: {v}")
    if body:
        lines.append(f"Content-Length: {len(body)}")
    raw_req = ("\r\n".join(lines) + "\r\n\r\n").encode("latin1") + body
    s = socket.create_connection(("127.0.0.1", port), timeout=timeout)
    s.settimeout(timeout)
    try:
        s.sendall(raw_req)
        chunks = []
        deadline = time.time() + timeout
        while time.time() < deadline:
            try:
                chunk = s.recv(65536)
            except socket.timeout:
                break
            if not chunk:
                break
            chunks.append(chunk)
            joined = b"".join(chunks)
            if stop_marker and stop_marker in joined:
                break
        raw = b"".join(chunks)
    finally:
        s.close()
    head, _, body_bytes = raw.partition(b"\r\n\r\n")
    head_lines = head.split(b"\r\n")
    status = 0
    if head_lines:
        parts = head_lines[0].split()
        if len(parts) >= 2:
            try:
                status = int(parts[1])
            except ValueError:
                status = 0
    hdrs = {}
    for line in head_lines[1:]:
        if b":" in line:
            k, v = line.split(b":", 1)
            hdrs[k.strip().decode("latin1").lower()] = v.strip().decode("latin1")
    return Resp(status, hdrs, body_bytes)


def cookie_from(resp):
    sc = resp.get("set-cookie") or ""
    return sc.split(";", 1)[0]


def ph_sign(secret, body, ts=None):
    ts = str(int(time.time()) if ts is None else ts)
    mac = hmac.new(secret.encode(), (ts + ".").encode() + body, hashlib.sha256).hexdigest()
    return ts, "sha256=" + mac


def err_status(resp, status, code=None):
    return resp.status == status and (code is None or resp.code() == code)


SECURITY_HEADER_CHECKS = {
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "x-frame-options": "DENY",
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-resource-policy": "same-origin",
}


def security_header_problem(resp, expect_hsts=False):
    for k, v in SECURITY_HEADER_CHECKS.items():
        if (resp.get(k) or "") != v:
            return f"missing/wrong {k}"
    pp = resp.get("permissions-policy") or ""
    if "camera=()" not in pp or "microphone=()" not in pp or "geolocation=()" not in pp:
        return "missing/wrong permissions-policy"
    csp = resp.get("content-security-policy") or ""
    if "default-src 'self'" not in csp or "frame-ancestors 'none'" not in csp or "object-src 'none'" not in csp or "base-uri 'none'" not in csp:
        return "missing/weak CSP"
    if "unsafe-eval" in csp:
        return "CSP allows unsafe-eval"
    if (resp.get("access-control-allow-origin") or "") == "*":
        return "wildcard CORS header"
    if expect_hsts:
        if "max-age=" not in (resp.get("strict-transport-security") or ""):
            return "missing HSTS"
    else:
        if resp.get("strict-transport-security"):
            return "unexpected HSTS over http"
    return ""


def main():
    global tmp_root
    abs_bin = BIN if os.path.isabs(BIN) else os.path.abspath(BIN)
    if not os.path.isfile(abs_bin) or not os.access(abs_bin, os.X_OK):
        fatal(f"binary not found or not executable: {abs_bin}")
    tmp_root = tempfile.mkdtemp(prefix="posthook-sec-e2e-")
    print("security-e2e: temp root", tmp_root)

    # ================= MAIN PRIVATE SERVER =================
    section("private auth, setup, sessions, CSRF")
    srv = Server("main")
    port = srv.port
    base = srv.base
    OWNER = "sec-owner"
    PASS = "Security E2E passphrase 2026!"

    r = req(port, "GET", "/healthz")
    j = r.json() or {}
    check("private /healthz is 200 with ok/version/private mode", r.status == 200 and j.get("ok") is True and j.get("mode") == "private" and bool(j.get("version")))
    r = req(port, "GET", "/readyz")
    check("private /readyz is 200 ready", r.status == 200 and (r.json() or {}).get("ok") is True)
    r = req(port, "GET", "/api/v1/session")
    check("fresh private session is setup_required", r.status == 200 and (r.json() or {}).get("state") == "setup_required")

    unauth_cases = [
        ("GET", "/api/v1/overview"),
        ("GET", "/api/v1/endpoints"),
        ("POST", "/api/v1/endpoints"),
        ("GET", "/api/v1/events"),
        ("GET", "/api/v1/deliveries"),
        ("GET", "/api/v1/destinations"),
        ("GET", "/api/v1/routes"),
        ("GET", "/api/v1/settings"),
        ("GET", "/api/v1/api-keys"),
        ("POST", "/api/v1/api-keys"),
        ("GET", "/api/v1/audit"),
        ("POST", "/api/v1/events/replay"),
        ("DELETE", "/api/v1/endpoints/ep_x"),
        ("GET", "/api/v1/stream"),
        ("GET", "/api/v1/does-not-exist"),
    ]
    unauth_ok = True
    unauth_bad = ""
    for method, path in unauth_cases:
        r = req(port, method, path, body={} if method in ("POST", "PUT", "PATCH") else None)
        if not err_status(r, 401, "unauthorized"):
            unauth_ok = False
            unauth_bad = f"{method} {path} -> {r.status}/{r.code()}"
            break
    check("private management API and stream require auth (401 unauthorized)", unauth_ok, unauth_bad)

    # Malformed setup bodies before owner exists (also consumes 3 of 10 setup rate tokens).
    r = req(port, "POST", "/api/v1/setup", body=b"{", headers={"Content-Type": "application/json"})
    check("malformed setup JSON returns 400", err_status(r, 400, "bad_request"), f"{r.status}/{r.code()}")
    r = req(port, "POST", "/api/v1/setup", body={"username": "bad user!", "password": PASS})
    check("invalid setup username returns 400", err_status(r, 400, "invalid_username"), f"{r.status}/{r.code()}")
    r = req(port, "POST", "/api/v1/setup", body={"username": OWNER, "password": "too-short"})
    check("weak setup password returns 400", err_status(r, 400, "weak_password"), f"{r.status}/{r.code()}")

    r = req(port, "POST", "/api/v1/setup", body={"username": OWNER, "password": PASS})
    check("valid setup succeeds with 200", r.status == 200 and (r.json() or {}).get("user", {}).get("username") == OWNER, f"status={r.status}")
    sc = r.get("set-cookie") or ""
    check("session cookie has HttpOnly, SameSite=Lax, Path=/, and no Secure over http",
          "HttpOnly" in sc and "SameSite=Lax" in sc and "Path=/" in sc and "Secure" not in sc)
    owner_cookie = cookie_from(r)
    owner_csrf = (r.json() or {}).get("csrf_token") or ""
    check("setup returns a non-empty CSRF token", len(owner_csrf) >= 32)

    r = req(port, "POST", "/api/v1/setup", body={"username": "second-owner", "password": PASS})
    check("setup is closed after first owner (409 setup_closed)", err_status(r, 409, "setup_closed"), f"{r.status}/{r.code()}")

    r = req(port, "GET", "/api/v1/session")
    check("session without cookie is signed_out", r.status == 200 and (r.json() or {}).get("state") == "signed_out")
    r = req(port, "GET", "/api/v1/session", cookie=owner_cookie)
    sj = r.json() or {}
    check("session with cookie is signed_in and exposes CSRF", sj.get("state") == "signed_in" and sj.get("user", {}).get("username") == OWNER and sj.get("csrf_token") == owner_csrf)

    r = req(port, "POST", "/api/v1/session", body={"username": OWNER, "password": "wrong-password-123"})
    check("wrong login password returns 401 invalid_credentials", err_status(r, 401, "invalid_credentials"), f"{r.status}/{r.code()}")
    r = req(port, "POST", "/api/v1/session", body={"username": OWNER, "password": PASS})
    check("valid login returns 200 and a session cookie", r.status == 200 and "ph_session=" in (r.get("set-cookie") or ""), f"status={r.status}")
    login_cookie = cookie_from(r)
    login_csrf = (r.json() or {}).get("csrf_token") or ""

    # Logout lifecycle/CSRF on the secondary session.
    r = req(port, "DELETE", "/api/v1/session", cookie=login_cookie)
    check("cookie logout without CSRF header is rejected (403 csrf_failed)", err_status(r, 403, "csrf_failed"), f"{r.status}/{r.code()}")
    r = req(port, "DELETE", "/api/v1/session", cookie=login_cookie, csrf=login_csrf, origin="http://evil.example")
    check("cookie logout with bad Origin is rejected (403 csrf_failed)", err_status(r, 403, "csrf_failed"), f"{r.status}/{r.code()}")
    r = req(port, "DELETE", "/api/v1/session", cookie=login_cookie, csrf=login_csrf, origin=base)
    check("logout with valid CSRF returns 204 and clears the session cookie", r.status == 204 and "Max-Age=0" in (r.get("set-cookie") or ""), f"status={r.status}")
    r = req(port, "GET", "/api/v1/session", cookie=login_cookie)
    check("logged-out session is signed_out", (r.json() or {}).get("state") == "signed_out")

    # CSRF/Origin on cookie-authenticated mutations.
    r = req(port, "POST", "/api/v1/endpoints", body={"name": "csrf-none", "verification_preset": "none"}, cookie=owner_cookie)
    check("cookie mutation without CSRF header is rejected (403 csrf_failed)", err_status(r, 403, "csrf_failed"), f"{r.status}/{r.code()}")
    r = req(port, "POST", "/api/v1/endpoints", body={"name": "csrf-wrong", "verification_preset": "none"}, cookie=owner_cookie, csrf="0" * 64, origin=base)
    check("cookie mutation with wrong CSRF header is rejected (403 csrf_failed)", err_status(r, 403, "csrf_failed"), f"{r.status}/{r.code()}")
    r = req(port, "POST", "/api/v1/endpoints", body={"name": "csrf-origin", "verification_preset": "none"}, cookie=owner_cookie, csrf=owner_csrf, origin="http://evil.example")
    check("cookie mutation with bad Origin is rejected (403 csrf_failed)", err_status(r, 403, "csrf_failed"), f"{r.status}/{r.code()}")
    r = req(port, "POST", "/api/v1/endpoints", body={"name": "csrf-ok", "slug": "csrf-probe", "verification_preset": "none"}, cookie=owner_cookie, csrf=owner_csrf, origin=base)
    check("cookie mutation with valid CSRF and matching Origin succeeds", r.status == 201, f"status={r.status}")
    csrf_ep = (r.json() or {}).get("endpoint", {}).get("id")
    r = req(port, "PATCH", f"/api/v1/endpoints/{csrf_ep}", body={"paused": True}, cookie=owner_cookie, csrf=owner_csrf, origin="https://evil.example")
    check("cookie PATCH with bad Origin is rejected", err_status(r, 403, "csrf_failed"), f"{r.status}/{r.code()}")
    r = req(port, "DELETE", f"/api/v1/endpoints/{csrf_ep}", cookie=owner_cookie, csrf=owner_csrf, origin="https://evil.example")
    check("cookie DELETE with bad Origin is rejected", err_status(r, 403, "csrf_failed"), f"{r.status}/{r.code()}")
    r = req(port, "DELETE", f"/api/v1/endpoints/{csrf_ep}", cookie=owner_cookie, csrf=owner_csrf, origin=base)
    check("cookie DELETE with valid CSRF/Origin succeeds", r.status == 204, f"status={r.status}")

    r = req(port, "POST", "/api/v1/api-keys", body={"name": "admin-main", "preset": "admin"}, cookie=owner_cookie, csrf=owner_csrf, origin=base)
    check("owner can create admin API key with cookie+CSRF", r.status == 201 and (r.json() or {}).get("token", "").startswith("phk_"), f"status={r.status}")
    admin = (r.json() or {}).get("token") or ""
    admin_id = (r.json() or {}).get("api_key", {}).get("id")
    check("admin API key has all four scopes", set((r.json() or {}).get("api_key", {}).get("scopes") or []) == {"read", "replay", "manage", "keys"})

    # Bearer API key mutations do not require CSRF.
    r = req(port, "POST", "/api/v1/endpoints", body={"name": "bearer-no-csrf", "verification_preset": "none"}, token=admin)
    check("bearer API key mutation works without CSRF/Origin", r.status == 201, f"status={r.status}")
    bearer_ep = (r.json() or {}).get("endpoint", {}).get("id")
    if bearer_ep:
        req(port, "DELETE", f"/api/v1/endpoints/{bearer_ep}", token=admin)

    section("API key scopes, revocation, expiry, malformed auth")
    keys = {}
    for label, payload in [
        ("read", {"name": "read-key", "preset": "read"}),
        ("operator", {"name": "operator-key", "preset": "operator"}),
        ("manage", {"name": "manage-only-key", "scopes": ["manage"]}),
        ("replay", {"name": "replay-only-key", "scopes": ["replay"]}),
        ("wrongscopes", {"name": "bad-scopes-key", "scopes": ["bogus"]}),
    ]:
        r = req(port, "POST", "/api/v1/api-keys", body=payload, token=admin)
        if label == "wrongscopes":
            check("API key with no valid scopes returns 400 invalid_scopes", err_status(r, 400, "invalid_scopes"), f"{r.status}/{r.code()}")
        else:
            keys[label] = (r.json() or {}).get("token") or ""
            check(f"{label} API key created with expected scopes", r.status == 201 and bool(keys[label]), f"status={r.status}")

    read_tok = keys["read"]
    op_tok = keys["operator"]
    manage_tok = keys["manage"]
    replay_tok = keys["replay"]

    r = req(port, "GET", "/api/v1/overview", token=read_tok)
    check("read key can GET overview", r.status == 200, f"status={r.status}")
    r = req(port, "GET", "/api/v1/endpoints", token=read_tok)
    check("read key can GET endpoints", r.status == 200, f"status={r.status}")
    r = req(port, "POST", "/api/v1/endpoints", body={"name": "no", "verification_preset": "none"}, token=read_tok)
    check("read key cannot create endpoint (403 forbidden)", err_status(r, 403, "forbidden"), f"{r.status}/{r.code()}")
    r = req(port, "POST", "/api/v1/settings", body={}, token=read_tok)
    check("read key cannot mutate settings", err_status(r, 403, "forbidden"), f"{r.status}/{r.code()}")
    r = req(port, "PATCH", "/api/v1/settings", body={"rotation_grace_minutes": 60}, token=read_tok)
    check("read key cannot PATCH settings", err_status(r, 403, "forbidden"), f"{r.status}/{r.code()}")
    r = req(port, "GET", "/api/v1/api-keys", token=read_tok)
    check("read key cannot list API keys (keys scope required)", err_status(r, 403, "forbidden"), f"{r.status}/{r.code()}")
    r = req(port, "POST", "/api/v1/api-keys", body={"name": "x"}, token=read_tok)
    check("read key cannot create API keys", err_status(r, 403, "forbidden"), f"{r.status}/{r.code()}")
    r = req(port, "POST", "/api/v1/events/evt_missing/replay", body={}, token=read_tok)
    check("read key cannot replay event before handler (403 forbidden)", err_status(r, 403, "forbidden"), f"{r.status}/{r.code()}")

    r = req(port, "POST", "/api/v1/endpoints", body={"name": "op-no"}, token=op_tok)
    check("operator key cannot create endpoints (needs manage)", err_status(r, 403, "forbidden"), f"{r.status}/{r.code()}")
    r = req(port, "GET", "/api/v1/api-keys", token=op_tok)
    check("operator key cannot list API keys (needs keys)", err_status(r, 403, "forbidden"), f"{r.status}/{r.code()}")
    r = req(port, "GET", "/api/v1/audit", token=read_tok)
    check("read key can GET audit log", r.status == 200, f"status={r.status}")

    # manage-only key: can mutate config, cannot read or replay or manage keys.
    r = req(port, "POST", "/api/v1/endpoints", body={"name": "manage-created", "verification_preset": "none"}, token=manage_tok)
    check("manage-only key can create endpoint (POST requires manage)", r.status == 201, f"status={r.status}")
    manage_ep = (r.json() or {}).get("endpoint", {}).get("id")
    r = req(port, "GET", "/api/v1/endpoints", token=manage_tok)
    check("manage-only key cannot GET endpoints (read scope required)", err_status(r, 403, "forbidden"), f"{r.status}/{r.code()}")
    r = req(port, "GET", "/api/v1/api-keys", token=manage_tok)
    check("manage-only key cannot list API keys", err_status(r, 403, "forbidden"), f"{r.status}/{r.code()}")
    r = req(port, "POST", "/api/v1/api-keys", body={"name": "x"}, token=manage_tok)
    check("manage-only key cannot create API keys", err_status(r, 403, "forbidden"), f"{r.status}/{r.code()}")
    if manage_ep:
        req(port, "DELETE", f"/api/v1/endpoints/{manage_ep}", token=admin)

    # Stream scope/auth checks.
    r = raw_http(port, "GET", "/api/v1/stream", timeout=1.5, stop_marker=b"event: ready")
    check("private SSE stream without credentials returns 401", r.status == 401, f"status={r.status}")
    r = raw_http(port, "GET", "/api/v1/stream", headers={"Authorization": f"Bearer {read_tok}"}, timeout=2.0, stop_marker=b"event: ready")
    check("private SSE stream with read key returns ready frame", r.status == 200 and b"event: ready" in r.body, f"status={r.status}")
    r = raw_http(port, "GET", "/api/v1/stream", headers={"Authorization": f"Bearer {manage_tok}"}, timeout=1.5)
    check("private SSE stream with read-less key returns 403", r.status == 403, f"status={r.status}")

    # Malformed bearer/cookie auth.
    malformed_auth = [
        "Bearer",
        "Bearer ",
        "Bearer garbage",
        "Bearer phk_",
        "Bearer phk__abc",
        "Bearer phk_abc",
        "Bearer phk_zzzz_wrongsecret",
        "Basic dXNlcjpwYXNz",
        "Bearer " + "A" * 5000,
    ]
    auth_ok = True
    auth_detail = ""
    for value in malformed_auth:
        r = req(port, "GET", "/api/v1/overview", headers={"Authorization": value})
        if r.status != 401:
            auth_ok = False
            auth_detail = f"{value[:18]}... -> {r.status}"
            break
    check("malformed Authorization headers return 401 (no 500)", auth_ok, auth_detail)
    bad_cookies = [
        "ph_session=%%%",
        "ph_session=",
        "ph_session=abc; ph_session=def",
        "=;;;",
        "ph_session=" + "A" * 4000,
    ]
    cookie_ok = True
    cookie_detail = ""
    for c in bad_cookies:
        r = req(port, "GET", "/api/v1/overview", headers={"Cookie": c})
        if r.status != 401:
            cookie_ok = False
            cookie_detail = f"{c[:20]}... -> {r.status}"
            break
    check("malformed/invalid session cookies return 401 (no 500)", cookie_ok, cookie_detail)

    # Revocation.
    r = req(port, "POST", "/api/v1/api-keys", body={"name": "revoke-me", "preset": "read"}, token=admin)
    rev_id = (r.json() or {}).get("api_key", {}).get("id")
    rev_tok = (r.json() or {}).get("token")
    r = req(port, "GET", "/api/v1/overview", token=rev_tok)
    check("fresh key works before revocation", r.status == 200, f"status={r.status}")
    r = req(port, "POST", f"/api/v1/api-keys/{rev_id}/revoke", token=admin)
    check("admin can revoke API key", r.status == 200 and (r.json() or {}).get("api_key", {}).get("revoked_at_ms") is not None, f"status={r.status}")
    r = req(port, "GET", "/api/v1/overview", token=rev_tok)
    check("revoked API key returns 401", err_status(r, 401, "unauthorized"), f"{r.status}/{r.code()}")

    # Expiry via direct DB column update on the temp database (API only accepts days).
    r = req(port, "POST", "/api/v1/api-keys", body={"name": "expire-me", "preset": "read", "expires_in_days": 1}, token=admin)
    exp_id = (r.json() or {}).get("api_key", {}).get("id")
    exp_tok = (r.json() or {}).get("token")
    check("key with expiry is created and works before expiry", r.status == 201 and req(port, "GET", "/api/v1/overview", token=exp_tok).status == 200)
    con = sqlite3.connect(srv.db, timeout=5)
    try:
        con.execute("UPDATE api_keys SET expires_at_ms = ? WHERE id = ?", (int(time.time() * 1000) - 1000, exp_id))
        con.commit()
    finally:
        con.close()
    r = req(port, "GET", "/api/v1/overview", token=exp_tok)
    check("expired API key returns 401", err_status(r, 401, "unauthorized"), f"{r.status}/{r.code()}")

    # ================= INGRESS / SIGNATURE TESTS =================
    section("ingress signatures, rotation grace, presets")
    def mk_ep(name, slug, preset="none", reject_invalid=None, secret=None):
        body = {"name": name, "slug": slug, "verification_preset": preset}
        if reject_invalid is not None:
            body["reject_invalid"] = reject_invalid
        if secret is not None:
            body["secret"] = secret
        r = req(port, "POST", "/api/v1/endpoints", body=body, token=admin)
        return r

    r = mk_ep("Sec Sig", "sec-sig-hook", "posthook")
    s1 = (r.json() or {}).get("secret") or ""
    sig_ep = (r.json() or {}).get("endpoint", {})
    sig_id = sig_ep.get("id")
    check("posthook endpoint created with generated secret", r.status == 201 and sig_ep.get("slug") == "sec-sig-hook" and s1.startswith("whsec_") and sig_ep.get("ingress_url") == base + "/sec-sig-hook")

    r = mk_ep("Sec Open", "sec-open-hook", "none")
    open_id = (r.json() or {}).get("endpoint", {}).get("id")
    check("open ingress endpoint created (preset none)", r.status == 201)

    r = mk_ep("Sec GH", "sec-gh-hook", "github")
    gh_secret = (r.json() or {}).get("secret") or ""
    gh_ep = (r.json() or {}).get("endpoint", {})
    gh_id = gh_ep.get("id")
    check("github endpoint created with generated secret", r.status == 201 and gh_secret.startswith("whsec_"))

    r = mk_ep("Sec Stripe", "sec-stripe-hook", "stripe")
    stripe_secret = (r.json() or {}).get("secret") or ""
    stripe_id = (r.json() or {}).get("endpoint", {}).get("id")
    check("stripe endpoint created with generated secret", r.status == 201 and stripe_secret.startswith("whsec_"))

    r = mk_ep("Sec Lax", "sec-lax-hook", "posthook", reject_invalid=False)
    lax_secret = (r.json() or {}).get("secret") or ""
    lax_id = (r.json() or {}).get("endpoint", {}).get("id")
    check("reject_invalid=false endpoint created", r.status == 201)

    # Valid signed request.
    body = b'{"hello":"sec-e2e"}'
    ts, sig = ph_sign(s1, body)
    r = req(port, "POST", "/sec-sig-hook?source=test", body, headers={"Content-Type": "application/json", "X-Posthook-Timestamp": ts, "X-Posthook-Signature": sig})
    check("valid posthook signature returns 202", r.status == 202, f"{r.status}/{r.code()}")
    ev1 = (r.json() or {}).get("id")
    r = req(port, "GET", f"/api/v1/events/{ev1}", token=read_tok)
    ev1j = (r.json() or {}).get("event", {})
    check("valid ingress stores verified event with body and subpath/query",
          r.status == 200 and ev1j.get("signature_state") == "verified" and ev1j.get("body_text") == '{"hello":"sec-e2e"}' and ev1j.get("path") == "/sec-sig-hook" and ev1j.get("query") == "source=test")

    # Rejections and no event stored.
    count_before = len((req(port, "GET", f"/api/v1/events?endpoint_id={sig_id}&limit=200", token=read_tok).json() or {}).get("data") or [])
    reject_cases = [
        ("missing signature headers", {"Content-Type": "application/json"}),
        ("wrong signature hex", {"Content-Type": "application/json", "X-Posthook-Timestamp": ts, "X-Posthook-Signature": "sha256=" + "0" * 64}),
        ("malformed signature value", {"Content-Type": "application/json", "X-Posthook-Timestamp": ts, "X-Posthook-Signature": "not-a-signature"}),
        ("missing sha256 prefix", {"Content-Type": "application/json", "X-Posthook-Timestamp": ts, "X-Posthook-Signature": sig.split("=", 1)[1]}),
        ("non-numeric timestamp", {"Content-Type": "application/json", "X-Posthook-Timestamp": "abc", "X-Posthook-Signature": sig}),
    ]
    old_ts, old_sig = ph_sign(s1, body, ts=int(time.time()) - 1000)
    reject_cases.append(("stale timestamp", {"Content-Type": "application/json", "X-Posthook-Timestamp": old_ts, "X-Posthook-Signature": old_sig}))
    reject_ok = True
    reject_detail = ""
    for label, hdrs in reject_cases:
        r = req(port, "POST", "/sec-sig-hook", body, headers=hdrs)
        if not err_status(r, 401, "invalid_signature"):
            reject_ok = False
            reject_detail = f"{label}: {r.status}/{r.code()}"
            break
    check("invalid/missing/stale posthook signatures are rejected 401", reject_ok, reject_detail)
    count_after = len((req(port, "GET", f"/api/v1/events?endpoint_id={sig_id}&limit=200", token=read_tok).json() or {}).get("data") or [])
    check("rejected ingress requests do not store events", count_after == count_before, f"before={count_before} after={count_after}")

    # Subpath accepted for existing slug.
    body_sub = b'{"subpath":true}'
    ts, sig = ph_sign(s1, body_sub)
    r = req(port, "POST", "/sec-sig-hook/sub/path?x=1", body_sub, headers={"Content-Type": "application/json", "X-Posthook-Timestamp": ts, "X-Posthook-Signature": sig})
    check("existing ingress slug accepts subpaths", r.status == 202, f"{r.status}/{r.code()}")
    sub_ev = (r.json() or {}).get("id")
    r = req(port, "GET", f"/api/v1/events/{sub_ev}", token=read_tok)
    check("subpath event stores full path", (r.json() or {}).get("event", {}).get("path") == "/sec-sig-hook/sub/path")

    # GitHub preset.
    gh_body = b'{"ref":"refs/heads/main"}'
    gh_sig = "sha256=" + hmac.new(gh_secret.encode(), gh_body, hashlib.sha256).hexdigest()
    r = req(port, "POST", "/sec-gh-hook", gh_body, headers={"Content-Type": "application/json", "X-Hub-Signature-256": gh_sig, "X-GitHub-Event": "push", "X-GitHub-Delivery": "delivery-sec-1"})
    check("valid GitHub signature returns 202", r.status == 202, f"{r.status}/{r.code()}")
    r = req(port, "GET", f"/api/v1/events?endpoint_id={gh_id}&event_type=push", token=read_tok)
    evs = (r.json() or {}).get("data") or []
    check("GitHub preset stores event_type and external_id", len(evs) == 1 and evs[0].get("external_id") == "delivery-sec-1")
    r = req(port, "POST", "/sec-gh-hook", gh_body, headers={"Content-Type": "application/json", "X-Hub-Signature-256": "sha256=" + "f" * 64})
    check("invalid GitHub signature rejected 401", err_status(r, 401, "invalid_signature"), f"{r.status}/{r.code()}")
    r = req(port, "POST", "/sec-gh-hook", gh_body, headers={"Content-Type": "application/json"})
    check("missing GitHub signature rejected 401", err_status(r, 401, "invalid_signature"), f"{r.status}/{r.code()}")

    # Stripe preset.
    stripe_body = b'{"id":"evt_sec_1","type":"invoice.paid"}'
    st = str(int(time.time()))
    v1 = hmac.new(stripe_secret.encode(), (st + ".").encode() + stripe_body, hashlib.sha256).hexdigest()
    r = req(port, "POST", "/sec-stripe-hook", stripe_body, headers={"Content-Type": "application/json", "Stripe-Signature": f"t={st},v1={v1}"})
    check("valid Stripe signature returns 202", r.status == 202, f"{r.status}/{r.code()}")
    r = req(port, "GET", f"/api/v1/events?endpoint_id={stripe_id}&event_type=invoice.paid", token=read_tok)
    evs = (r.json() or {}).get("data") or []
    check("Stripe preset stores event_type and external_id", len(evs) == 1 and evs[0].get("external_id") == "evt_sec_1")
    r = req(port, "POST", "/sec-stripe-hook", stripe_body, headers={"Content-Type": "application/json", "Stripe-Signature": f"t={st},v1={'0' * 64}"})
    check("invalid Stripe signature rejected 401", err_status(r, 401, "invalid_signature"), f"{r.status}/{r.code()}")

    # reject_invalid=false stores invalid signature events as invalid.
    r = req(port, "POST", "/sec-lax-hook", body, headers={"Content-Type": "application/json", "X-Posthook-Timestamp": ts, "X-Posthook-Signature": "sha256=" + "0" * 64})
    check("reject_invalid=false accepts invalid signature with 202", r.status == 202, f"{r.status}/{r.code()}")
    lax_ev = (r.json() or {}).get("id")
    r = req(port, "GET", f"/api/v1/events/{lax_ev}", token=read_tok)
    check("reject_invalid=false event records signature_state invalid", (r.json() or {}).get("event", {}).get("signature_state") == "invalid")

    # Previous-secret grace, then zero grace.
    r = req(port, "POST", f"/api/v1/endpoints/{sig_id}/rotate-secret", body={}, token=admin)
    s2 = (r.json() or {}).get("secret") or ""
    prev_hint = (r.json() or {}).get("endpoint", {}).get("previous_secret_hint")
    prev_until = (r.json() or {}).get("endpoint", {}).get("previous_secret_until_ms")
    check("rotate-secret returns new secret and exposes previous hint/grace window", r.status == 200 and bool(s2) and s2 != s1 and bool(prev_hint) and isinstance(prev_until, int))
    ts, sig = ph_sign(s1, body)
    r = req(port, "POST", "/sec-sig-hook", body, headers={"Content-Type": "application/json", "X-Posthook-Timestamp": ts, "X-Posthook-Signature": sig})
    check("previous endpoint secret accepted during grace window", r.status == 202, f"{r.status}/{r.code()}")
    ts, sig = ph_sign(s2, body)
    r = req(port, "POST", "/sec-sig-hook", body, headers={"Content-Type": "application/json", "X-Posthook-Timestamp": ts, "X-Posthook-Signature": sig})
    check("rotated endpoint secret accepted", r.status == 202, f"{r.status}/{r.code()}")
    r = req(port, "PATCH", "/api/v1/settings", body={"rotation_grace_minutes": 0}, token=admin)
    check("rotation grace can be set to zero", r.status == 200 and (r.json() or {}).get("rotation_grace_minutes") == 0)
    r = req(port, "POST", f"/api/v1/endpoints/{sig_id}/rotate-secret", body={}, token=admin)
    s3 = (r.json() or {}).get("secret") or ""
    check("second rotation with zero grace has no previous grace window", r.status == 200 and s3 != s2 and (r.json() or {}).get("endpoint", {}).get("previous_secret_until_ms") is None)
    ts, sig = ph_sign(s2, body)
    r = req(port, "POST", "/sec-sig-hook", body, headers={"Content-Type": "application/json", "X-Posthook-Timestamp": ts, "X-Posthook-Signature": sig})
    check("old secret rejected when grace is zero", err_status(r, 401, "invalid_signature"), f"{r.status}/{r.code()}")
    ts, sig = ph_sign(s3, body)
    r = req(port, "POST", "/sec-sig-hook", body, headers={"Content-Type": "application/json", "X-Posthook-Timestamp": ts, "X-Posthook-Signature": sig})
    check("current secret accepted after zero-grace rotation", r.status == 202, f"{r.status}/{r.code()}")
    s_cur = s3

    # Paused endpoint.
    r = req(port, "PATCH", f"/api/v1/endpoints/{sig_id}", body={"paused": True}, token=admin)
    check("endpoint can be paused", r.status == 200 and (r.json() or {}).get("endpoint", {}).get("paused") is True)
    ts, sig = ph_sign(s_cur, body)
    r = req(port, "POST", "/sec-sig-hook", body, headers={"Content-Type": "application/json", "X-Posthook-Timestamp": ts, "X-Posthook-Signature": sig})
    check("paused endpoint returns 503 endpoint_paused", err_status(r, 503, "endpoint_paused"), f"{r.status}/{r.code()}")
    r = req(port, "PATCH", f"/api/v1/endpoints/{sig_id}", body={"paused": False}, token=admin)
    check("endpoint can be resumed", r.status == 200 and (r.json() or {}).get("endpoint", {}).get("paused") is False)
    ts, sig = ph_sign(s_cur, body)
    r = req(port, "POST", "/sec-sig-hook", body, headers={"Content-Type": "application/json", "X-Posthook-Timestamp": ts, "X-Posthook-Signature": sig})
    check("resumed endpoint accepts valid ingress again", r.status == 202, f"{r.status}/{r.code()}")

    # ================= PAYLOAD, RATE LIMIT, SLUGS, TRAVERSAL =================
    section("payload limit and endpoint rate limit")
    r = req(port, "PATCH", "/api/v1/settings", body={"max_payload_bytes": 16384}, token=admin)
    check("max_payload_bytes lowered to 16 KiB", r.status == 200 and (r.json() or {}).get("max_payload_bytes") == 16384)
    big = b"x" * 16385
    r = req(port, "POST", "/sec-open-hook", big, headers={"Content-Type": "application/octet-stream"})
    check("oversized ingress payload returns 413 payload_too_large", err_status(r, 413, "payload_too_large"), f"{r.status}/{r.code()}")
    edge = b"x" * 16384
    r = req(port, "POST", "/sec-open-hook", edge, headers={"Content-Type": "application/octet-stream"})
    check("exact max_payload_bytes payload accepted", r.status == 202, f"{r.status}/{r.code()}")
    req(port, "PATCH", "/api/v1/settings", body={"max_payload_bytes": 1048576}, token=admin)

    r = mk_ep("Sec Rate", "sec-rate-hook", "none")
    rate_id = (r.json() or {}).get("endpoint", {}).get("id")
    req(port, "PATCH", "/api/v1/settings", body={"ingress_rate_limit_rpm": 2}, token=admin)
    avoid_minute_boundary()
    statuses = []
    last = None
    for i in range(3):
        last = req(port, "POST", "/sec-rate-hook", b"{}", headers={"Content-Type": "application/json"})
        statuses.append(last.status)
    check("endpoint ingress rate limit returns 429 after configured RPM", statuses == [202, 202, 429], f"statuses={statuses}")
    check("ingress 429 includes Retry-After and rate_limited code", last is not None and last.code() == "rate_limited" and last.get("retry-after") == "60", f"code={last.code() if last else ''} retry_after={last.get('retry-after') if last else ''}")
    r = req(port, "POST", "/sec-open-hook", b"{}", headers={"Content-Type": "application/json"})
    check("endpoint rate limit is isolated per endpoint", r.status == 202, f"status={r.status}")
    req(port, "PATCH", "/api/v1/settings", body={"ingress_rate_limit_rpm": 0}, token=admin)

    section("slug validation, reserved paths, legacy /in, path traversal")
    reserved = ["api", "in", "healthz", "readyz", "metrics", "login", "setup", "endpoints", "events",
                "destinations", "deliveries", "dead-letters", "api-keys", "audit", "settings"]
    reserved_ok = True
    reserved_detail = ""
    for slug in reserved:
        r = mk_ep("Reserved " + slug, slug, "none")
        if not err_status(r, 400, "invalid_slug"):
            reserved_ok = False
            reserved_detail = f"{slug}: {r.status}/{r.code()}"
            break
    check("all reserved slug names are rejected (400 invalid_slug)", reserved_ok, reserved_detail)
    invalid_slugs = ["Bad-Slug", "-lead", "_lead", "trail-", "trail_", "has/slash", "has.dot", "has space",
                     "..", "../x", "%2e%2e", "a*b", "a" * 65, "é", "a\nb", "x--"]
    invalid_ok = True
    invalid_detail = ""
    for slug in invalid_slugs:
        r = mk_ep("Bad " + slug[:8], slug, "none")
        if not err_status(r, 400, "invalid_slug"):
            invalid_ok = False
            invalid_detail = f"{slug!r}: {r.status}/{r.code()}"
            break
    check("invalid/traversal slug values are rejected (400 invalid_slug)", invalid_ok, invalid_detail)

    r = mk_ep("Custom Slug", "sec-custom_1", "none")
    custom_id = (r.json() or {}).get("endpoint", {}).get("id")
    check("valid custom slug with letters/numbers/_/- accepted", r.status == 201 and (r.json() or {}).get("endpoint", {}).get("slug") == "sec-custom_1")
    r = mk_ep("Duplicate Slug", "sec-custom_1", "none")
    check("duplicate custom slug rejected 409 slug_taken", err_status(r, 409, "slug_taken"), f"{r.status}/{r.code()}")
    r = mk_ep("Blank Slug", "", "none")
    blank_slug = (r.json() or {}).get("endpoint", {}).get("slug") or ""
    check("blank custom slug generates a UUIDv7 slug", r.status == 201 and bool(re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}", blank_slug)))
    blank_id = (r.json() or {}).get("endpoint", {}).get("id")
    if blank_id:
        req(port, "DELETE", f"/api/v1/endpoints/{blank_id}", token=admin)

    r = mk_ep("Rename Slug", "sec-rename-hook", "none")
    rename_id = (r.json() or {}).get("endpoint", {}).get("id")
    r = req(port, "PATCH", f"/api/v1/endpoints/{rename_id}", body={"slug": "metrics"}, token=admin)
    check("PATCH to reserved slug rejected", err_status(r, 400, "invalid_slug"), f"{r.status}/{r.code()}")
    r = req(port, "PATCH", f"/api/v1/endpoints/{rename_id}", body={"slug": "../evil"}, token=admin)
    check("PATCH to traversal slug rejected", err_status(r, 400, "invalid_slug"), f"{r.status}/{r.code()}")
    r = req(port, "PATCH", f"/api/v1/endpoints/{rename_id}", body={"slug": "sec-custom_1"}, token=admin)
    check("PATCH to existing slug rejected 409", err_status(r, 409, "slug_taken"), f"{r.status}/{r.code()}")
    r = req(port, "PATCH", f"/api/v1/endpoints/{rename_id}", body={"slug": "sec-renamed-hook"}, token=admin)
    check("PATCH to valid new slug succeeds", r.status == 200 and (r.json() or {}).get("endpoint", {}).get("slug") == "sec-renamed-hook")
    r = req(port, "POST", "/sec-rename-hook", b"{}", headers={"Content-Type": "application/json"})
    check("old slug stops resolving immediately after rename (404)", r.status == 404, f"status={r.status}")
    r = req(port, "POST", "/sec-renamed-hook", b"{}", headers={"Content-Type": "application/json"})
    check("new renamed slug accepts ingress", r.status == 202, f"status={r.status}")

    # Legacy /in and traversal attempts.
    r = req(port, "POST", "/sec-custom_1", b'{"ok":true}', headers={"Content-Type": "application/json"})
    check("valid custom slug ingress accepted", r.status == 202, f"status={r.status}")
    r = req(port, "POST", "/in/sec-custom_1", b"{}", headers={"Content-Type": "application/json"})
    check("legacy /in/<slug> returns 404", r.status == 404, f"status={r.status}")
    r = req(port, "GET", "/in")
    check("legacy /in path returns 404", r.status == 404, f"status={r.status}")
    count_custom_before = len((req(port, "GET", f"/api/v1/events?endpoint_id={custom_id}&limit=200", token=read_tok).json() or {}).get("data") or [])
    raw_cases = [
        ("POST", "/in/sec-custom_1", b"{}"),
        ("POST", "/api/v1/../sec-custom_1", b"{}"),
        ("POST", "/api/v1/../../sec-custom_1", b"{}"),
        ("POST", "/%2e%2e/api/v1/overview", b"{}"),
        ("POST", "/sec-custom_1%2f..%2fapi%2fv1%2foverview", b"{}"),
    ]
    traversal_ok = True
    traversal_detail = ""
    for method, path, b in raw_cases:
        r = raw_http(port, method, path, headers={"Content-Type": "application/json"}, body=b)
        if r.status == 202 or (r.status == 200 and b'"signals"' in r.body):
            traversal_ok = False
            traversal_detail = f"{method} {path} -> {r.status}"
            break
    check("traversal/encoded paths do not reach ingress or unauthenticated API", traversal_ok, traversal_detail)
    count_custom_after = len((req(port, "GET", f"/api/v1/events?endpoint_id={custom_id}&limit=200", token=read_tok).json() or {}).get("data") or [])
    check("traversal and /in attempts do not store events", count_custom_after == count_custom_before, f"{count_custom_before}->{count_custom_after}")
    r = req(port, "POST", "///sec-custom_1", b"{}")
    check("double-slash path does not bypass ingress handling", r.status != 202, f"status={r.status}")

    # ================= SSRF / DESTINATION POLICY =================
    section("destination SSRF policy and HTTP opt-in")
    def dst(name, url, policy=None, allow_http=None):
        body = {"name": name, "url": url}
        if policy is not None:
            body["ssrf_policy"] = policy
        if allow_http is not None:
            body["allow_http"] = allow_http
        return req(port, "POST", "/api/v1/destinations", body=body, token=admin)

    # Global allow_http_destinations is false by default.
    r = dst("http-disabled", "http://127.0.0.1:9/hook", policy="private", allow_http=True)
    check("HTTP destination rejected while global allow_http_destinations=false", err_status(r, 400, "invalid_url"), f"{r.status}/{r.code()}")
    r = req(port, "PATCH", "/api/v1/settings", body={"allow_http_destinations": True}, token=admin)
    check("global allow_http_destinations enabled for policy tests", r.status == 200 and (r.json() or {}).get("allow_http_destinations") is True)

    reject_urls = [
        ("public http loopback", "http://127.0.0.1:9/hook", "public", True),
        ("public https loopback", "https://127.0.0.1:9/hook", "public", False),
        ("public localhost", "https://localhost/hook", "public", False),
        ("public 10/8", "https://10.1.2.3/hook", "public", False),
        ("public 172.16/12", "https://172.31.255.1/hook", "public", False),
        ("public 192.168/16", "https://192.168.1.5/hook", "public", False),
        ("public CGNAT 100.64/10", "https://100.64.0.1/hook", "public", False),
        ("public 0/8", "https://0.0.0.1/hook", "public", False),
        ("public .internal hostname", "https://service.internal/hook", "public", False),
        ("public .local hostname", "https://printer.local/hook", "public", False),
        ("link-local metadata https", "https://169.254.169.254/latest/meta-data/", "private", False),
        ("link-local metadata http", "http://169.254.169.254/latest/meta-data/", "private", True),
        ("metadata.google.internal", "https://metadata.google.internal/", "private", False),
        ("metadata hostname", "https://metadata/", "private", False),
        ("instance-data hostname", "https://instance-data/", "private", False),
        ("IPv6 link-local", "https://[fe80::1]/hook", "private", False),
        ("IPv6 metadata fd00:ec2", "https://[fd00:ec2::254]/", "private", False),
        ("IPv6 multicast", "https://[ff02::1]/hook", "private", False),
        ("public-policy IPv6 loopback", "https://[::1]/hook", "public", False),
        ("private-policy http without opt-in", "http://127.0.0.1:9/hook", "private", False),
        ("credentials in URL", "https://user:pass@example.com/hook", "public", False),
        ("ftp scheme", "ftp://example.com/hook", "public", False),
        ("missing host", "https:///path", "public", False),
        ("non-numeric port", "https://example.com:abc/hook", "public", False),
        ("overlong URL", "https://example.com/" + "a" * 2040, "public", False),
    ]
    rej_ok = True
    rej_detail = ""
    for label, url, policy, allow in reject_urls:
        r = dst("reject-" + label[:20], url, policy=policy, allow_http=allow)
        if not err_status(r, 400, "invalid_url"):
            rej_ok = False
            rej_detail = f"{label}: {r.status}/{r.code()}"
            break
    check("SSRF/URL validation rejects private/metadata/link-local/HTTP violations", rej_ok, rej_detail)
    r = dst("bad-policy", "https://example.com/hook", policy="weird")
    check("invalid ssrf_policy value rejected 400 invalid_policy", err_status(r, 400, "invalid_policy"), f"{r.status}/{r.code()}")

    # Alternate IP literal encodings that map to metadata/loopback must also be rejected.
    alt_checks = [
        ("IPv4-mapped IPv6 metadata [::ffff:169.254.169.254]", "https://[::ffff:169.254.169.254]/meta", "private", False),
        ("IPv4-mapped IPv6 link-local http", "http://[::ffff:169.254.169.254]/meta", "private", True),
        ("decimal IPv4 metadata 2852039166", "https://2852039166/meta", "public", False),
        ("hex IPv4 metadata 0xa9fea9fe", "https://0xa9fea9fe/meta", "public", False),
        ("octal IPv4 loopback 0177.0.0.1", "https://0177.0.0.1/hook", "public", False),
        ("short IPv4 loopback 127.1", "https://127.1/hook", "public", False),
    ]
    for label, url, policy, allow in alt_checks:
        r = dst("alt-" + label[:20], url, policy=policy, allow_http=allow)
        check(f"SSRF rejects alternate literal: {label}", err_status(r, 400, "invalid_url"), f"{r.status}/{r.code()}")

    accept_ok = True
    accept_detail = ""
    for label, url, policy, allow in [
        ("public https example.com", "https://example.com/hook", "public", False),
        ("public https 8.8.8.8", "https://8.8.8.8/hook", "public", False),
        ("public https public 172.32", "https://172.32.0.1/hook", "public", False),
        ("private https .internal", "https://service.internal/hook", "private", False),
        ("private https IPv6 loopback", "https://[::1]/hook", "private", False),
        ("private http loopback opt-in", "http://127.0.0.1:9/private-hook", "private", True),
    ]:
        r = dst("accept-" + label[:20], url, policy=policy, allow_http=allow)
        if r.status != 201:
            accept_ok = False
            accept_detail = f"{label}: {r.status}/{r.code()}"
            break
    check("SSRF policy allows public HTTPS, private-policy hosts, and HTTP only with both opt-ins", accept_ok, accept_detail)

    r = dst("patch-dest", "https://example.org/patch-hook", policy="public")
    patch_dst = (r.json() or {}).get("destination", {})
    patch_dst_id = patch_dst.get("id")
    r = req(port, "PATCH", f"/api/v1/destinations/{patch_dst_id}", body={"url": "http://127.0.0.1:9/hook"}, token=admin)
    check("PATCH destination to private HTTP URL is rejected", err_status(r, 400, "invalid_url"), f"{r.status}/{r.code()}")
    r = req(port, "GET", f"/api/v1/destinations/{patch_dst_id}", token=admin)
    check("rejected destination PATCH leaves URL unchanged", (r.json() or {}).get("destination", {}).get("url") == "https://example.org/patch-hook")
    # Create private http dest then try to relax ssrf_policy without changing url.
    r = dst("relax-dest", "http://127.0.0.1:9/relax-hook", policy="private", allow_http=True)
    relax_id = (r.json() or {}).get("destination", {}).get("id")
    r = req(port, "PATCH", f"/api/v1/destinations/{relax_id}", body={"ssrf_policy": "public"}, token=admin)
    check("PATCH destination ssrf_policy to public is rejected for private URL", err_status(r, 400, "invalid_url"), f"{r.status}/{r.code()}")

    # ================= HEADERS / METRICS / AUDIT HYGIENE =================
    section("security headers, metrics, audit hygiene")
    # Create marker resources
    leak_slug = "leakprobe-slug-7q2z"
    r = mk_ep("Leak Probe", leak_slug, "none")
    leak_ep = (r.json() or {}).get("endpoint", {})
    leak_ep_id = leak_ep.get("id")
    leak_dst_secret = "whsec_leakprobe_secret_7q2z_abcd"
    r = dst("Leak Dest", "https://leakprobe-dest-7q2z.example/hook", policy="public")
    leak_dst = (r.json() or {}).get("destination", {})
    leak_dst_id = leak_dst.get("id")
    leak_body = b'{"leakprobe":"metrics-marker-7q2z"}'
    r = req(port, "POST", f"/{leak_slug}", leak_body, headers={"Content-Type": "application/json", "X-Probe-Header": "leakprobe-header-7q2z"})
    check("leak-probe event ingested", r.status == 202, f"status={r.status}")
    leak_ev = (r.json() or {}).get("id")

    header_cases = []
    header_cases.append(("UI /", req(port, "GET", "/")))
    header_cases.append(("healthz", req(port, "GET", "/healthz")))
    header_cases.append(("healthz 405", req(port, "POST", "/healthz")))
    header_cases.append(("readyz", req(port, "GET", "/readyz")))
    header_cases.append(("readyz 405", req(port, "POST", "/readyz")))
    metrics_resp = req(port, "GET", "/metrics")
    header_cases.append(("metrics", metrics_resp))
    header_cases.append(("API 401", req(port, "GET", "/api/v1/overview")))
    header_cases.append(("API 200", req(port, "GET", "/api/v1/overview", token=read_tok)))
    header_cases.append(("API 400", req(port, "GET", "/api/v1/events?from_ms=bad", token=read_tok)))
    header_cases.append(("setup 409", req(port, "POST", "/api/v1/setup", body={"username": "x", "password": PASS})))
    header_cases.append(("ingress 202", req(port, "POST", "/sec-open-hook", b"{}", headers={"Content-Type": "application/json"})))
    header_cases.append(("ingress 404", req(port, "POST", "/no-such-slug", b"{}")))
    header_cases.append(("ingress 401", req(port, "POST", "/sec-sig-hook", b"{}")))
    header_cases.append(("legacy /in 404", req(port, "GET", "/in")))
    header_cases.append(("API unknown 404", req(port, "GET", "/api/v1/does-not-exist", token=read_tok)))
    # 413 and 429 headers
    req(port, "PATCH", "/api/v1/settings", body={"max_payload_bytes": 16384}, token=admin)
    header_cases.append(("ingress 413", req(port, "POST", "/sec-open-hook", b"x" * 16385)))
    req(port, "PATCH", "/api/v1/settings", body={"max_payload_bytes": 1048576}, token=admin)
    req(port, "PATCH", "/api/v1/settings", body={"ingress_rate_limit_rpm": 1}, token=admin)
    avoid_minute_boundary()
    req(port, "POST", "/sec-rate-hook", b"{}")
    header_cases.append(("ingress 429", req(port, "POST", "/sec-rate-hook", b"{}")))
    req(port, "PATCH", "/api/v1/settings", body={"ingress_rate_limit_rpm": 0}, token=admin)

    hdr_ok = True
    hdr_detail = ""
    for label, resp in header_cases:
        problem = security_header_problem(resp, expect_hsts=False)
        if problem:
            hdr_ok = False
            hdr_detail = f"{label}: {problem}"
            break
    check("security headers and CSP present/correct on UI/API/ingress/ops responses", hdr_ok, hdr_detail)
    r = req(port, "POST", "/metrics")
    hdr_problem = security_header_problem(r, expect_hsts=False)
    check("405 Method Not Allowed on /metrics still carries security headers", r.status == 405 and not hdr_problem, f"status={r.status} {hdr_problem}")
    r = req(port, "POST", "/healthz")
    hdr_problem = security_header_problem(r, expect_hsts=False)
    check("405 Method Not Allowed on /healthz still carries security headers", r.status == 405 and not hdr_problem, f"status={r.status} {hdr_problem}")
    r = req(port, "POST", "/readyz")
    hdr_problem = security_header_problem(r, expect_hsts=False)
    check("405 Method Not Allowed on /readyz still carries security headers", r.status == 405 and not hdr_problem, f"status={r.status} {hdr_problem}")
    r = req(port, "GET", "/api/v1/overview", token=read_tok)
    check("authenticated API responses use Cache-Control: no-store", (r.get("cache-control") or "") == "no-store")

    # Metrics content and hygiene.
    check("/metrics is accessible without auth and returns 200 prometheus text", metrics_resp.status == 200 and "text/plain" in (metrics_resp.get("content-type") or "") and (metrics_resp.get("cache-control") or "") == "no-store")
    mtext = metrics_resp.body.decode("utf-8", "replace")
    series = [
        "posthook_info{", "posthook_events_stored", "posthook_events_received_24h",
        'posthook_deliveries{status="queued"}', 'posthook_deliveries{status="attempting"}',
        'posthook_deliveries{status="retrying"}', 'posthook_deliveries{status="delivered"}',
        'posthook_deliveries{status="dead"}', "posthook_oldest_queued_delivery_age_seconds",
        "posthook_endpoints", "posthook_routes_enabled", "posthook_destinations",
    ]
    check("/metrics exposes expected aggregate series with all delivery states zero-filled", all(s in mtext for s in series) and 'mode="private"' in mtext)
    markers = [leak_slug, leak_ep_id or "", leak_dst_id or "", "leakprobe-dest-7q2z.example", leak_dst_secret,
               "metrics-marker-7q2z", "leakprobe-header-7q2z", owner_cookie, owner_csrf, admin, read_tok,
               "phk_", "whsec_", PASS]
    leak_found = next((m for m in markers if m and m in mtext), None)
    check("/metrics leaks no IDs, slugs, URLs, secrets, tokens, cookies, or payload markers", leak_found is None, f"leaked marker" if leak_found else "")

    r = req(port, "GET", "/api/v1/audit?limit=200", token=admin)
    audit_entries = (r.json() or {}).get("data") or []
    check("audit log readable by admin/read and returns entries", r.status == 200 and len(audit_entries) > 0)
    actions = {e.get("action") for e in audit_entries}
    expected_actions = {"setup", "api_key.create", "endpoint.create", "endpoint.rotate_secret", "destination.create", "settings.update"}
    check("audit log records key security-relevant actions", expected_actions.issubset(actions), f"missing={sorted(expected_actions - actions)}")
    audit_blob = json.dumps(audit_entries)
    secret_markers = [s1, s2, s3, gh_secret, stripe_secret, lax_secret, leak_dst_secret,
                      owner_cookie, owner_csrf, admin, read_tok, op_tok, manage_tok, replay_tok, PASS,
                      leak_slug, "leakprobe-dest-7q2z.example"]
    leak_found = next((m for m in secret_markers if m and m in audit_blob), None)
    check("audit entries contain no secrets, tokens, cookies, passwords, or ingress slugs", leak_found is None, "sensitive marker found")
    meta_leak = False
    for e in audit_entries:
        meta = e.get("metadata_json")
        if not meta:
            continue
        for marker in ("phk_", "whsec_", "secret", "token", "slug", "password", "leakprobe"):
            if marker in meta.lower():
                meta_leak = True
                break
        if meta_leak:
            break
    check("audit metadata_json contains no secret/token/slug markers", not meta_leak)

    # ================= MALFORMED INPUTS =================
    section("malformed inputs and no-500 sweep")
    malformed_cases = [
        ("POST", "/api/v1/endpoints", b"{", admin, 400),
        ("POST", "/api/v1/endpoints", b"[]", admin, 400),
        ("POST", "/api/v1/endpoints", b'{"name":123}', admin, 400),
        ("POST", "/api/v1/endpoints", b'{"name":""}', admin, 400),
        ("POST", "/api/v1/endpoints", json.dumps({"name": "x", "verification_preset": "bogus"}).encode(), admin, 400),
        ("POST", "/api/v1/endpoints", json.dumps({"name": "x", "slug": "ok", "verification_preset": "posthook", "secret": "short"}).encode(), admin, 400),
        ("POST", "/api/v1/destinations", b"{", admin, 400),
        ("POST", "/api/v1/destinations", json.dumps({"name": "x"}).encode(), admin, 400),
        ("POST", "/api/v1/destinations", b'{"name":123,"url":"https://example.com"}', admin, 400),
        ("POST", "/api/v1/routes", b"{", admin, 400),
        ("POST", "/api/v1/routes", b'{"endpoint_id":"ep_missing","destination_ids":[]}', admin, 404),
        ("POST", "/api/v1/routes", json.dumps({"endpoint_id": open_id, "transform": "bogus"}).encode(), admin, 400),
        ("PATCH", f"/api/v1/endpoints/{sig_id}", b"{", admin, 400),
        ("PATCH", f"/api/v1/endpoints/{sig_id}", b'{"replay_tolerance_s":-1}', admin, 400),
        ("PATCH", "/api/v1/settings", b"{", admin, 400),
        ("PATCH", "/api/v1/settings", b'{"event_retention_days":0}', admin, 400),
        ("PATCH", "/api/v1/settings", b'{"max_payload_bytes":1}', admin, 400),
        ("PATCH", "/api/v1/settings", b'{"base_url":"ftp://example.com"}', admin, 400),
        ("PATCH", "/api/v1/settings", b'{"signature_header":"bad header"}', admin, 400),
        ("POST", "/api/v1/api-keys", b"{", admin, 400),
        ("POST", "/api/v1/api-keys", b'{"name":"x","scopes":["nope"]}', admin, 400),
        ("POST", "/api/v1/events/replay", b"{", admin, 400),
        ("POST", "/api/v1/events/replay", b'{"event_ids":[]}', admin, 400),
        ("POST", "/api/v1/events/replay", json.dumps({"event_ids": ["evt_missing"]}).encode(), admin, 200),
        ("POST", "/api/v1/deliveries/retry", b"{", admin, 400),
        ("POST", "/api/v1/deliveries/stop", b'{"delivery_ids":[]}', admin, 400),
        ("GET", "/api/v1/events?from_ms=abc", None, admin, 400),
        ("GET", "/api/v1/events?to_ms=abc", None, admin, 400),
        ("GET", "/api/v1/events?from_ms=10&to_ms=5", None, admin, 400),
        ("GET", "/api/v1/events?q=" + "a" * 257, None, admin, 400),
        ("GET", "/api/v1/events?limit=abc&cursor=nope", None, admin, 200),
        ("GET", "/api/v1/audit?from_ms=abc", None, admin, 400),
        ("GET", "/api/v1/audit?from_ms=5&to_ms=1", None, admin, 400),
        ("GET", "/api/v1/endpoints/does-not-exist", None, admin, 404),
        ("GET", "/api/v1/does-not-exist", None, admin, 404),
        ("PUT", "/api/v1/settings", b"{}", admin, 405),
        ("POST", "/api/v1/session", b"{", None, 400),
    ]
    mal_ok = True
    mal_detail = ""
    for method, path, body, tok, expected in malformed_cases:
        r = req(port, method, path, body=body, token=tok)
        if r.status >= 500:
            mal_ok = False
            mal_detail = f"{method} {path} -> {r.status}"
            break
        if expected is not None and r.status != expected:
            mal_ok = False
            mal_detail = f"{method} {path} -> {r.status}/{r.code()} expected {expected}"
            break
    check("malformed API bodies/filters/methods return expected 4xx and no 5xx", mal_ok, mal_detail)

    r = req(port, "POST", "/sec-sig-hook", b"{}", headers={"X-Posthook-Timestamp": "-999999999999999999999999", "X-Posthook-Signature": "sha256=" + "z" * 64})
    check("extreme malformed ingress signature/timestamp does not 500", r.status == 401, f"status={r.status}")
    r = req(port, "POST", "/sec-gh-hook", b"{}", headers={"X-Hub-Signature-256": "sha256="})
    check("malformed GitHub signature header returns 401", r.status == 401, f"status={r.status}")
    r = req(port, "POST", "/sec-stripe-hook", b"{}", headers={"Stripe-Signature": "t=abc,v1=" + "z" * 64})
    check("malformed Stripe signature header returns 401", r.status == 401, f"status={r.status}")

    # ================= RATE LIMIT FRESH SERVERS =================
    section("setup/login rate limits on fresh instances")
    avoid_minute_boundary()
    setup_srv = Server("setup-limit")
    ok_codes = []
    for _ in range(10):
        r = req(setup_srv.port, "POST", "/api/v1/setup", body={"username": "x", "password": "short"})
        ok_codes.append(r.status)
    r = req(setup_srv.port, "POST", "/api/v1/setup", body={"username": "owner", "password": PASS})
    check("setup attempts are rate limited after 10/min with 429 + Retry-After", ok_codes == [400] * 10 and r.status == 429 and r.code() == "rate_limited" and r.get("retry-after") == "60", f"first={ok_codes[:2]} last={r.status}/{r.code()} ra={r.get('retry-after')}")

    avoid_minute_boundary()
    login_srv = Server("login-limit")
    r = req(login_srv.port, "POST", "/api/v1/setup", body={"username": OWNER, "password": PASS})
    if r.status != 200:
        fatal("could not setup login-limit server")
    codes = []
    for _ in range(10):
        r = req(login_srv.port, "POST", "/api/v1/session", body={"username": OWNER, "password": "wrong-password-123"})
        codes.append(r.status)
    r = req(login_srv.port, "POST", "/api/v1/session", body={"username": OWNER, "password": "wrong-password-123"})
    check("login attempts are rate limited after 10/min for a username (429 + Retry-After)", codes == [401] * 10 and r.status == 429 and r.code() == "rate_limited" and r.get("retry-after") == "60", f"first={codes[:2]} last={r.status}/{r.code()}")
    r = req(login_srv.port, "POST", "/api/v1/session", body={"username": OWNER, "password": PASS})
    check("rate-limited login also blocks correct password until window resets", r.status == 429, f"status={r.status}")

    # ================= HTTPS FLAGS SERVER =================
    section("HTTPS base URL cookie/header flags")
    https_srv = Server("https-flags", base_url="https://hooks.example.invalid")
    r = req(https_srv.port, "POST", "/api/v1/setup", body={"username": OWNER, "password": PASS})
    https_sc = r.get("set-cookie") or ""
    check("Secure session cookie flag set when base_url is https", r.status == 200 and "Secure" in https_sc and "HttpOnly" in https_sc and "SameSite=Lax" in https_sc)
    r = req(https_srv.port, "GET", "/healthz")
    check("HSTS header present when base_url is https", "max-age=31536000" in (r.get("strict-transport-security") or ""))
    check("security headers present on https server API response", not security_header_problem(req(https_srv.port, "GET", "/api/v1/overview"), expect_hsts=True))
    r = req(https_srv.port, "GET", "/metrics")
    check("HSTS and security headers present on https /metrics", not security_header_problem(r, expect_hsts=True))

    # ================= PUBLIC MODE SERVERS =================
    section("public mode open behavior")
    pub_srv = Server("public", public=True)
    p = pub_srv.port
    pb = pub_srv.base
    r = req(p, "GET", "/healthz")
    check("public /healthz reports mode public", r.status == 200 and (r.json() or {}).get("mode") == "public")
    r = req(p, "GET", "/api/v1/session")
    check("public session returns state public", r.status == 200 and (r.json() or {}).get("state") == "public")
    r = req(p, "GET", "/api/v1/overview")
    check("public overview open without auth", r.status == 200)
    r = req(p, "POST", "/api/v1/endpoints", body={"name": "Public EP", "slug": "public-hook", "verification_preset": "posthook"})
    pub_ep = (r.json() or {}).get("endpoint", {})
    pub_secret = (r.json() or {}).get("secret") or ""
    check("public endpoint creation works without auth/CSRF", r.status == 201 and pub_ep.get("slug") == "public-hook" and pub_secret.startswith("whsec_"))
    r = req(p, "POST", "/api/v1/setup", body={"username": "x", "password": PASS})
    check("public setup returns 409 setup_disabled", err_status(r, 409, "setup_disabled"), f"{r.status}/{r.code()}")
    r = req(p, "POST", "/api/v1/session", body={"username": "x", "password": PASS})
    check("public login returns 403 auth_disabled", err_status(r, 403, "auth_disabled"), f"{r.status}/{r.code()}")
    r = req(p, "POST", "/api/v1/api-keys", body={"name": "public-key", "preset": "read"})
    check("public API key creation works without auth", r.status == 201)
    r = req(p, "GET", "/api/v1/audit")
    check("public audit log open without auth", r.status == 200)
    r = req(p, "PATCH", "/api/v1/settings", body={"ingress_rate_limit_rpm": 0})
    check("public settings mutation works without CSRF", r.status == 200)
    r = req(p, "POST", "/public-hook", b"{}", headers={"Content-Type": "application/json"})
    check("public ingress still rejects invalid signature 401", err_status(r, 401, "invalid_signature"), f"{r.status}/{r.code()}")
    pts, psig = ph_sign(pub_secret, b'{"pub":1}')
    r = req(p, "POST", "/public-hook", b'{"pub":1}', headers={"Content-Type": "application/json", "X-Posthook-Timestamp": pts, "X-Posthook-Signature": psig})
    check("public ingress accepts valid signature with 202", r.status == 202, f"{r.status}/{r.code()}")
    r = req(p, "GET", "/metrics")
    check("public /metrics open and aggregate", r.status == 200 and 'mode="public"' in r.body.decode("utf-8", "replace"))
    hdr_problem = security_header_problem(r)
    check("public /metrics has security headers", not hdr_problem, hdr_problem)
    r = req(p, "GET", "/")
    hdr_problem = security_header_problem(r)
    check("public UI/root has security headers", r.status in (200, 404) and not hdr_problem, f"status={r.status} {hdr_problem}")

    pub_alt = Server("public-alt", access_public=True)
    r = req(pub_alt.port, "GET", "/api/v1/session")
    check("POSTHOOK_ACCESS=public enables public mode", r.status == 200 and (r.json() or {}).get("state") == "public")

    # ================= DEPENDENCY HYGIENE / SCOPE NOTES =================
    section("dependency hygiene and operational scope")
    lock_path = os.path.join(REPO_ROOT, "package.lock")
    try:
        lock_text = open(lock_path, encoding="utf-8").read()
        deps = lock_text.count("LockedDep {")
        commits = lock_text.count("commit:")
        hashes = lock_text.count("hash:")
        check("Blood packages lock pins dependencies with commits and hashes", deps >= 1 and commits >= deps and hashes >= deps, f"deps={deps} commits={commits} hashes={hashes}")
    except Exception:
        check("Blood packages lock present", False)
    lock_path = os.path.join(REPO_ROOT, "ui", "package-lock.json")
    try:
        ul = json.load(open(lock_path, encoding="utf-8"))
        pkgs = ul.get("packages") or {}
        check("UI package-lock is lockfile v3 with locked package entries", ul.get("lockfileVersion") == 3 and len(pkgs) > 1)
    except Exception:
        check("UI package-lock present and parseable", False)
    if os.path.isdir(os.path.join(REPO_ROOT, "ui", "node_modules")) and shutil.which("npm"):
        cache = os.path.join(tmp_root, "npm-cache")
        try:
            ap = subprocess.run(["npm", "audit", "--omit=dev", "--json", "--cache", cache],
                                cwd=os.path.join(REPO_ROOT, "ui"), stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                text=True, timeout=45)
            aj = json.loads(ap.stdout)
            vuln = (aj.get("metadata") or {}).get("vulnerabilities") or {}
            total = int(vuln.get("total", 0))
            high = int(vuln.get("high", 0))
            crit = int(vuln.get("critical", 0))
            print(f"security-e2e: info: npm audit --omit=dev: total={total} high={high} critical={crit}")
            check("npm audit --omit=dev reports no high/critical vulnerabilities", high == 0 and crit == 0, f"high={high} critical={crit}")
        except Exception as e:
            print(f"security-e2e: skip: npm audit --omit=dev not completed ({type(e).__name__})")
    else:
        print("security-e2e: skip: ui/node_modules not present; npm audit not run (not installing into ui)")
    print("security-e2e: limitation: Blood 0.0.25 and its std.crypto/pkg HTTP TLS are unaudited; terminate TLS at a reverse proxy")
    print("security-e2e: scope: single-node/single-owner; audit log has no automatic retention purge; rate limits are in-memory per process/per endpoint; metrics unauthenticated aggregate-only; backup requires stopped server")
    print("security-e2e: scope: dependency note: npm audit covers production UI dependencies only")


def cleanup():
    for s in servers:
        try:
            s.stop()
        except Exception:
            pass
    for p in procs:
        try:
            if p.poll() is None:
                p.kill()
        except Exception:
            pass
    if tmp_root and os.environ.get("TEST_KEEP_TMP") != "1":
        shutil.rmtree(tmp_root, ignore_errors=True)
    elif tmp_root:
        print("security-e2e: kept", tmp_root, file=sys.stderr)


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception as e:
        print(f"security-e2e: FATAL: {type(e).__name__}: {e}", file=sys.stderr)
        failures.append(("fatal", str(e)))
    finally:
        cleanup()
    if failures:
        print(f"security-e2e: FAIL ({len(failures)} failed, {passes} passed)")
        for name, detail in failures:
            print(f"security-e2e:   failed: {name}" + (f" ({detail})" if detail else ""), file=sys.stderr)
        sys.exit(1)
    print(f"security-e2e: PASS ({passes} checks)")
