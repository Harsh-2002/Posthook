#!/usr/bin/env python3
"""End-to-end HTTP API test for a PostHook binary (public + private modes, stdlib only).

Usage: scripts/backend-e2e.py <binary> [port]
       POSTHOOK_BIN=/path/to/ph scripts/backend-e2e.py [port]

Starts fresh temporary databases for a public server and a private server, runs a local
mock destination, exercises the HTTP API including negative cases, and cleans everything up.
"""

import base64
import concurrent.futures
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
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import urllib.parse

VERSION = "0.1.0"
DEFAULT_PORT = 18810
TMP_ROOT = os.environ.get("POSTHOOK_TEST_TMP_ROOT", "/tmp/opencode")
UUID7_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")
JSON_CT = "application/json"


class TestFailure(AssertionError):
    pass


def check(cond, msg):
    if not cond:
        raise TestFailure(msg)


def section(name):
    print(f"  - {name}")


def now_ms():
    return int(time.time() * 1000)


class Response:
    def __init__(self, status, headers, body):
        self.status = status
        self.headers = headers
        self.body = body

    @property
    def text(self):
        return self.body.decode("utf-8", errors="replace")

    def header(self, name, default=None):
        low = name.lower()
        for k, v in self.headers:
            if k.lower() == low:
                return v
        return default

    def header_all(self, name):
        low = name.lower()
        return [v for k, v in self.headers if k.lower() == low]

    def json(self):
        try:
            return json.loads(self.body.decode("utf-8"))
        except Exception as exc:
            raise TestFailure(f"expected JSON body, got {self.body[:300]!r}: {exc}")


def http_req(port, method, path, json_body=None, raw_body=None, headers=None, timeout=20):
    headers = dict(headers or {})
    if raw_body is not None:
        payload = raw_body
    elif json_body is not None:
        payload = json.dumps(json_body).encode("utf-8")
        headers.setdefault("Content-Type", JSON_CT)
    else:
        payload = None
    if isinstance(payload, str):
        payload = payload.encode("utf-8")
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
    try:
        conn.request(method, path, body=payload, headers=headers)
        resp = conn.getresponse()
        body = resp.read()
        return Response(resp.status, resp.getheaders(), body)
    finally:
        conn.close()


def expect(resp, status, label):
    if not isinstance(status, (tuple, list)):
        status = (status,)
    if resp.status not in status:
        raise TestFailure(
            f"{label}: expected HTTP {status}, got {resp.status}; body={resp.text[:500]!r}"
        )
    return resp


def expect_error(resp, status, code, label):
    expect(resp, status, label)
    data = resp.json()
    err = data.get("error")
    if not isinstance(err, dict) or err.get("code") != code or not isinstance(err.get("message"), str):
        raise TestFailure(f"{label}: expected error code {code!r}, got {data!r}")
    return resp


def expect_json_ok(resp, status, label):
    expect(resp, status, label)
    ct = resp.header("content-type", "")
    if "application/json" not in ct.lower():
        raise TestFailure(f"{label}: expected JSON content-type, got {ct!r}")
    return resp.json()


SECURITY_HEADERS = {
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "x-frame-options": "DENY",
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-resource-policy": "same-origin",
}


def check_security_headers(resp, label, csp=True, hsts=None):
    for name, value in SECURITY_HEADERS.items():
        got = resp.header(name)
        check(got == value, f"{label}: missing/wrong {name}: {got!r}")
    pp = resp.header("permissions-policy", "")
    check("camera=()" in pp and "microphone=()" in pp and "geolocation=()" in pp,
          f"{label}: bad permissions-policy {pp!r}")
    if csp:
        csp_val = resp.header("content-security-policy")
        check(csp_val is not None and "default-src 'self'" in csp_val and "object-src 'none'" in csp_val,
              f"{label}: missing/default CSP {csp_val!r}")
    if hsts is not None:
        got = resp.header("strict-transport-security")
        if hsts:
            check(got is not None and "max-age=31536000" in got, f"{label}: missing HSTS {got!r}")
        else:
            check(got is None, f"{label}: unexpected HSTS {got!r}")


def wait_for(fn, timeout=5.0, interval=0.05, label="condition"):
    deadline = time.time() + timeout
    last = None
    while time.time() < deadline:
        try:
            last = fn()
            if last:
                return last
        except Exception as exc:  # noqa: BLE001 - retry until timeout for polling
            last = exc
        time.sleep(interval)
    raise TestFailure(f"timed out waiting for {label}; last={last!r}")


class MockDestination:
    def __init__(self):
        self.records = []
        self.lock = threading.Lock()
        outer = self

        class Handler(http.server.BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, fmt, *args):
                return

            def _handle(self):
                length = int(self.headers.get("Content-Length", "0") or 0)
                body = self.rfile.read(length) if length else b""
                headers = {}
                for k, v in self.headers.items():
                    headers[k.lower()] = v
                rec = {
                    "method": self.command,
                    "path": self.path,
                    "headers": headers,
                    "body": body,
                }
                with outer.lock:
                    outer.records.append(rec)
                path = urllib.parse.urlsplit(self.path).path
                if path == "/slow":
                    time.sleep(1.2)
                if path == "/fail":
                    payload = b'{"error":"boom"}'
                    status = 500
                    extra = {}
                elif path == "/permanent":
                    payload = b'{"error":"bad"}'
                    status = 400
                    extra = {}
                elif path == "/retryafter":
                    payload = b'{"error":"busy"}'
                    status = 503
                    extra = {"Retry-After": "2"}
                elif path == "/ok":
                    payload = b'{"ok":true,"from":"mock"}'
                    status = 200
                    extra = {}
                else:
                    payload = json.dumps({"ok": True, "path": path}).encode()
                    status = 200
                    extra = {}
                try:
                    self.send_response(status)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(payload)))
                    for k, v in extra.items():
                        self.send_header(k, v)
                    self.end_headers()
                    if self.command != "HEAD":
                        self.wfile.write(payload)
                except (BrokenPipeError, ConnectionResetError):
                    pass

            do_GET = _handle
            do_POST = _handle
            do_PUT = _handle
            do_PATCH = _handle
            do_DELETE = _handle

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def start(self):
        self.thread.start()
        return self

    def url(self, path):
        return f"http://127.0.0.1:{self.port}{path}"

    def stop(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=3)

    def last(self, path=None):
        with self.lock:
            recs = list(self.records)
        if path is not None:
            recs = [r for r in recs if urllib.parse.urlsplit(r["path"]).path == path]
        check(len(recs) > 0, f"mock destination did not receive a request for {path}")
        return recs[-1]


class SseClient:
    def __init__(self, port, headers=None, timeout=5.0):
        self.sock = socket.create_connection(("127.0.0.1", port), timeout=timeout)
        self.sock.settimeout(timeout)
        self.buffer = b""
        lines = [
            "GET /api/v1/stream HTTP/1.1",
            f"Host: 127.0.0.1:{port}",
            "Accept: text/event-stream",
            "Connection: close",
        ]
        for k, v in (headers or {}).items():
            lines.append(f"{k}: {v}")
        self.sock.sendall(("\r\n".join(lines) + "\r\n\r\n").encode())
        head = b""
        while b"\r\n\r\n" not in head:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise TestFailure("SSE connection closed before headers")
            head += chunk
        raw_head, self.buffer = head.split(b"\r\n\r\n", 1)
        status_line = raw_head.split(b"\r\n", 1)[0].decode("latin1")
        self.status = int(status_line.split()[1])
        self.head = raw_head.decode("latin1")

    @property
    def content_type(self):
        for line in self.head.split("\r\n")[1:]:
            if line.lower().startswith("content-type:"):
                return line.split(":", 1)[1].strip()
        return ""

    def read_frame(self, timeout=5.0):
        deadline = time.time() + timeout
        while True:
            self.buffer = self.buffer.replace(b"\r\n", b"\n")
            idx = self.buffer.find(b"\n\n")
            if idx != -1:
                raw = self.buffer[:idx]
                self.buffer = self.buffer[idx + 2:]
                frame = {"event": "message", "id": "", "data": ""}
                data_lines = []
                for line in raw.decode("utf-8", errors="replace").split("\n"):
                    if line.startswith(":"):
                        continue
                    if line.startswith("event:"):
                        frame["event"] = line[6:].strip()
                    elif line.startswith("id:"):
                        frame["id"] = line[3:].strip()
                    elif line.startswith("data:"):
                        data_lines.append(line[5:].lstrip())
                frame["data"] = "\n".join(data_lines)
                if not data_lines and frame["event"] == "message":
                    continue
                return frame
            remaining = deadline - time.time()
            if remaining <= 0:
                raise TestFailure("timed out reading SSE frame")
            self.sock.settimeout(remaining)
            chunk = self.sock.recv(4096)
            if not chunk:
                raise TestFailure("SSE connection closed while waiting for frame")
            self.buffer += chunk.replace(b"\r\n", b"\n")

    def wait_for(self, event_name, timeout=5.0):
        deadline = time.time() + timeout
        seen = []
        while time.time() < deadline:
            frame = self.read_frame(timeout=max(0.1, deadline - time.time()))
            seen.append(frame["event"])
            if frame["event"] == event_name:
                return frame
        raise TestFailure(f"timed out waiting for SSE event {event_name!r}; seen={seen}")

    def close(self):
        try:
            self.sock.close()
        except OSError:
            pass


class Server:
    def __init__(self, binary, root, name, port, access, extra_env=None):
        self.binary = binary
        self.name = name
        self.port = port
        self.base = f"http://127.0.0.1:{port}"
        self.dir = os.path.join(root, name)
        os.makedirs(self.dir, exist_ok=True)
        self.db = os.path.join(self.dir, "posthook.db")
        self.log_path = os.path.join(self.dir, "server.log")
        self.log_file = open(self.log_path, "wb")
        env = {k: v for k, v in os.environ.items() if not k.startswith("POSTHOOK_")}
        env.update(
            POSTHOOK_ADDR="127.0.0.1",
            POSTHOOK_PORT=str(port),
            POSTHOOK_DB=self.db,
            POSTHOOK_BASE_URL=self.base,
            POSTHOOK_ACCESS=access,
        )
        if extra_env:
            env.update(extra_env)
        self.proc = subprocess.Popen(
            [binary],
            cwd=self.dir,
            env=env,
            stdout=self.log_file,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )
        self._wait_healthy()

    def _wait_healthy(self):
        deadline = time.time() + 15
        while time.time() < deadline:
            if self.proc.poll() is not None:
                raise TestFailure(
                    f"{self.name} server exited before healthy (rc={self.proc.returncode}):\n{self.log_tail()}"
                )
            try:
                r = http_req(self.port, "GET", "/healthz", timeout=1)
                if r.status == 200:
                    return
            except OSError:
                pass
            time.sleep(0.05)
        raise TestFailure(f"{self.name} server did not become healthy:\n{self.log_tail()}")

    def log_tail(self, n=12000):
        try:
            with open(self.log_path, "rb") as fh:
                data = fh.read()
            return data[-n:].decode("utf-8", errors="replace")
        except OSError:
            return "(no log)"

    def req(self, method, path, **kw):
        return http_req(self.port, method, path, **kw)

    def api(self, method, path, json_body=None, raw_body=None, headers=None, timeout=20):
        return self.req(method, path, json_body=json_body, raw_body=raw_body, headers=headers, timeout=timeout)

    def stop(self):
        if self.proc.poll() is None:
            try:
                os.killpg(os.getpgid(self.proc.pid), signal.SIGTERM)
            except ProcessLookupError:
                pass
            try:
                self.proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                try:
                    os.killpg(os.getpgid(self.proc.pid), signal.SIGKILL)
                except ProcessLookupError:
                    pass
                self.proc.wait(timeout=5)
        try:
            self.log_file.close()
        except OSError:
            pass

    def sqlite_counts(self, endpoint_id):
        conn = sqlite3.connect(f"file:{self.db}?mode=ro", uri=True, timeout=5)
        try:
            cur = conn.cursor()
            out = {}
            out["endpoints"] = cur.execute("SELECT count(*) FROM endpoints WHERE id = ?", (endpoint_id,)).fetchone()[0]
            out["routes"] = cur.execute("SELECT count(*) FROM routes WHERE endpoint_id = ?", (endpoint_id,)).fetchone()[0]
            out["route_destinations"] = cur.execute(
                "SELECT count(*) FROM route_destinations rd JOIN routes r ON r.id = rd.route_id WHERE r.endpoint_id = ?",
                (endpoint_id,),
            ).fetchone()[0]
            out["events"] = cur.execute("SELECT count(*) FROM events WHERE endpoint_id = ?", (endpoint_id,)).fetchone()[0]
            out["event_bodies"] = cur.execute(
                "SELECT count(*) FROM event_bodies b JOIN events e ON e.id = b.event_id WHERE e.endpoint_id = ?",
                (endpoint_id,),
            ).fetchone()[0]
            out["deliveries"] = cur.execute(
                "SELECT count(*) FROM deliveries d JOIN events e ON e.id = d.event_id WHERE e.endpoint_id = ?",
                (endpoint_id,),
            ).fetchone()[0]
            out["attempts"] = cur.execute(
                "SELECT count(*) FROM attempts a JOIN deliveries d ON d.id = a.delivery_id JOIN events e ON e.id = d.event_id WHERE e.endpoint_id = ?",
                (endpoint_id,),
            ).fetchone()[0]
            out["sqlite_events"] = cur.execute("SELECT count(*) FROM events").fetchone()[0]
            out["sqlite_endpoints"] = cur.execute("SELECT count(*) FROM endpoints WHERE deleted_at_ms IS NULL").fetchone()[0]
            out["sqlite_routes_enabled"] = cur.execute(
                "SELECT count(*) FROM routes WHERE deleted_at_ms IS NULL AND enabled = 1"
            ).fetchone()[0]
            out["sqlite_destinations"] = cur.execute(
                "SELECT count(*) FROM destinations WHERE deleted_at_ms IS NULL"
            ).fetchone()[0]
            out["sqlite_deliveries"] = cur.execute("SELECT count(*) FROM deliveries").fetchone()[0]
            out["sqlite_delivery_status"] = dict(
                cur.execute("SELECT status, count(*) FROM deliveries GROUP BY status").fetchall()
            )
            return out
        finally:
            conn.close()


def extract_cookie(resp):
    sc = resp.header("set-cookie")
    check(sc is not None, "response missing Set-Cookie header")
    check(sc.startswith("ph_session="), f"unexpected Set-Cookie: {sc!r}")
    check("HttpOnly" in sc and "SameSite=Lax" in sc and "Path=/" in sc, f"cookie flags missing: {sc!r}")
    value = sc.split(";", 1)[0].split("=", 1)[1]
    return value, sc


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def sign_posthook(secret, ts, body):
    if isinstance(body, str):
        body = body.encode()
    mac = hmac.new(secret.encode(), f"{ts}.".encode() + body, hashlib.sha256).hexdigest()
    return {
        "X-Posthook-Signature": f"sha256={mac}",
        "X-Posthook-Timestamp": str(ts),
    }


def sign_github(secret, body):
    if isinstance(body, str):
        body = body.encode()
    return {"X-Hub-Signature-256": "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()}


def sign_stripe(secret, ts, body):
    if isinstance(body, str):
        body = body.encode()
    mac = hmac.new(secret.encode(), f"{ts}.".encode() + body, hashlib.sha256).hexdigest()
    return {"Stripe-Signature": f"t={ts},v1={mac}"}


def check_slug_shape(endpoint, base, label):
    slug = endpoint.get("slug", "")
    check(UUID7_RE.match(slug), f"{label}: expected UUIDv7 slug, got {slug!r}")
    check(endpoint.get("ingress_url") == f"{base}/{slug}", f"{label}: wrong ingress_url {endpoint.get('ingress_url')!r}")
    check("/in/" not in endpoint.get("ingress_url", ""), f"{label}: legacy /in/ still present")


def test_public(binary, root, port, mock):
    srv = Server(binary, root, "public", port, "public")
    base = srv.base
    state = {"secrets": set(), "slugs": set(), "ids": set(), "tokens": set(), "passwords": set()}

    def remember_slug(slug):
        state["slugs"].add(slug)

    def remember_id(i):
        state["ids"].add(i)

    try:
        # ---------------------------------------------------------------- operations
        section("public operations, headers, errors, legacy /in, SSE")
        r = expect(srv.req("GET", "/healthz"), 200, "GET /healthz")
        body = r.json()
        check(body == {"ok": True, "version": VERSION, "mode": "public"}, f"healthz body: {body!r}")
        check_security_headers(r, "/healthz", hsts=False)
        r = expect(srv.req("GET", "/readyz"), 200, "GET /readyz")
        check(r.json() == {"ok": True, "version": VERSION, "mode": "public"}, "readyz body wrong")
        check_security_headers(r, "/readyz", hsts=False)
        expect(srv.req("HEAD", "/readyz"), 200, "HEAD /readyz")
        r = expect(srv.req("POST", "/healthz"), 405, "POST /healthz")
        expect_error(r, 405, "method_not_allowed", "POST /healthz body")
        check_security_headers(r, "POST /healthz", hsts=False)

        r = expect(srv.req("GET", "/metrics"), 200, "GET /metrics")
        check(r.header("content-type") == "text/plain; version=0.0.4; charset=utf-8",
              f"metrics content-type {r.header('content-type')!r}")
        check(r.header("cache-control") == "no-store", "metrics missing Cache-Control: no-store")
        check_security_headers(r, "/metrics", hsts=False)
        mtext = r.text
        check(f'posthook_info{{version="{VERSION}",mode="public"}} 1' in mtext, "metrics info line missing")
        for status in ("queued", "attempting", "retrying", "delivered", "dead"):
            check(f'posthook_deliveries{{status="{status}"}}' in mtext, f"metrics missing status {status}")
        check("posthook_events_stored 0" in mtext, "metrics initial events_stored wrong")
        check("posthook_endpoints 0" in mtext, "metrics initial endpoints wrong")
        expect(srv.req("HEAD", "/metrics"), 200, "HEAD /metrics")
        r = expect(srv.req("POST", "/metrics"), 405, "POST /metrics")
        expect_error(r, 405, "method_not_allowed", "POST /metrics body")
        check_security_headers(r, "POST /metrics", hsts=False)

        # security headers on API errors and stub UI response
        r = expect_error(srv.req("GET", "/api/v1/nope"), 404, "not_found", "unknown API route")
        check_security_headers(r, "unknown API route")
        r = expect_error(srv.req("GET", "/api/v1"), 404, "not_found", "bare /api/v1")
        check_security_headers(r, "bare /api/v1")
        for method, path in (("GET", "/api/v2/nope"), ("POST", "/api/v2/nope"),
                             ("GET", "/api"), ("POST", "/api/other")):
            r = expect_error(srv.req(method, path), 404, "not_found", f"unknown API path {method} {path}")
            check("application/json" in (r.header("content-type") or "").lower(),
                  f"{method} {path}: expected JSON content-type, got {r.header('content-type')!r}")
            check("<!doctype" not in r.text.lower() and "<html" not in r.text.lower(),
                  f"{method} {path}: unknown API path returned HTML")
            check(r.header("cache-control") == "no-store", f"{method} {path}: missing Cache-Control no-store")
            check_security_headers(r, f"unknown API path {method} {path}")
        for method, path in (
            ("POST", "/api/v1/settings"),
            ("PUT", "/api/v1/endpoints"),
            ("DELETE", "/api/v1/settings"),
            ("POST", "/api/v1/events"),
            ("PUT", "/api/v1/session"),
        ):
            r = expect_error(srv.req(method, path), 405, "method_not_allowed", f"{method} {path}")
            check_security_headers(r, f"{method} {path}")
        for method in ("GET", "POST"):
            r = expect_error(srv.req(method, "/in/anything"), 404, "not_found", f"{method} /in/anything")
            check_security_headers(r, f"{method} /in/anything")
        expect_error(srv.req("GET", "/in"), 404, "not_found", "GET /in")
        r = srv.req("GET", "/")
        check(r.status in (200, 404), f"GET / unexpected status {r.status}")
        check_security_headers(r, "GET /")
        r = expect_json_ok(srv.req("GET", "/api/v1/session"), 200, "public session")
        check(r.get("state") == "public" and r.get("user") is None and r.get("csrf_token") is None,
              f"public session body: {r!r}")
        expect_error(srv.api("POST", "/api/v1/setup", {"username": "owner", "password": "correct-horse-12"}),
                     409, "setup_disabled", "public setup")
        expect_error(srv.api("POST", "/api/v1/session", {"username": "owner", "password": "correct-horse-12"}),
                     403, "auth_disabled", "public login")
        expect(srv.req("DELETE", "/api/v1/session"), 204, "public logout")

        # SSE ready, config.updated, event.received and delivery.updated
        sse = SseClient(port)
        check(sse.status == 200, f"SSE status {sse.status}")
        check(sse.content_type.startswith("text/event-stream"), f"SSE content-type {sse.content_type!r}")
        ready = sse.wait_for("ready")
        check(ready["data"] == "{}", f"SSE ready data {ready['data']!r}")
        r = expect(srv.api("POST", "/api/v1/endpoints",
                           {"name": "SSE endpoint", "verification_preset": "none", "slug": "e2e-sse"}), 201,
                    "create endpoint for SSE")
        ep_sse = r.json()["endpoint"]
        remember_id(ep_sse["id"])
        remember_slug("e2e-sse")
        frame = sse.wait_for("config.updated")
        check(frame["data"] == "{}", f"config.updated data {frame['data']!r}")
        r = expect(srv.req("POST", "/e2e-sse", json_body={"marker": "sse-event-marker"}), 202, "ingest for SSE")
        sse_ev = r.json()["id"]
        frame = sse.wait_for("event.received")
        fdata = json.loads(frame["data"])
        check(fdata.get("id") == sse_ev and fdata.get("endpoint_id") == ep_sse["id"],
              f"SSE event.received data wrong: {fdata!r}")
        sse.close()

        # ---------------------------------------------------------------- endpoints
        section("endpoints CRUD, slugs, rename, rotate, test-event, pause")
        r = expect(srv.api("POST", "/api/v1/endpoints",
                           {"name": "None endpoint", "verification_preset": "none", "slug": "e2e-none"}), 201,
                    "create endpoint")
        data = r.json()
        ep_none = data["endpoint"]
        remember_id(ep_none["id"]); remember_slug("e2e-none")
        check(data.get("secret") is None, "preset none should not return a secret")
        check(ep_none["slug"] == "e2e-none" and ep_none["ingress_url"] == f"{base}/e2e-none", "custom slug wrong")
        check(ep_none["verification_preset"] == "none" and ep_none["paused"] is False, "created endpoint fields wrong")
        check(ep_none["event_count"] == 0 and ep_none["route_count"] == 0, "created endpoint counts wrong")
        check(ep_none["secret_hint"] is None, "preset none secret_hint should be null")

        r = expect(srv.api("POST", "/api/v1/endpoints", {"name": "UUID endpoint"}), 201, "default UUIDv7 endpoint")
        ep_uuid = r.json()["endpoint"]
        remember_id(ep_uuid["id"]); remember_slug(ep_uuid["slug"])
        check_slug_shape(ep_uuid, base, "default UUIDv7 endpoint")
        check(r.json()["secret"] is not None and r.json()["secret"].startswith("whsec_"), "generated endpoint secret")
        state["secrets"].add(r.json()["secret"])
        check(ep_uuid["secret_hint"].endswith(r.json()["secret"][-4:]), "endpoint secret hint mismatch")
        r = expect(srv.api("POST", "/api/v1/endpoints",
                           {"name": "Blank slug endpoint", "verification_preset": "none", "slug": "   "}), 201,
                    "blank custom slug generates UUID")
        ep_blank = r.json()["endpoint"]
        remember_id(ep_blank["id"]); remember_slug(ep_blank["slug"])
        check_slug_shape(ep_blank, base, "blank slug endpoint")

        for bad_name in ("", " ", "x" * 81):
            expect_error(srv.api("POST", "/api/v1/endpoints", {"name": bad_name, "verification_preset": "none"}),
                         400, "invalid_name", f"invalid endpoint name {bad_name!r}")
        expect_error(srv.api("POST", "/api/v1/endpoints", {"name": "Bad preset", "verification_preset": "nope"}),
                     400, "invalid_preset", "invalid preset")
        expect_error(srv.api("POST", "/api/v1/endpoints",
                             {"name": "Short secret", "verification_preset": "posthook", "secret": "short"}),
                     400, "invalid_secret", "short endpoint secret")
        expect_error(srv.api("POST", "/api/v1/endpoints", raw_body=b"{", headers={"Content-Type": JSON_CT}),
                     400, "bad_request", "malformed endpoint JSON")
        expect_error(srv.req("POST", "/api/v1/endpoints", raw_body=b""),
                     400, "bad_request", "missing endpoint body")
        expect_error(srv.api("POST", "/api/v1/endpoints", {"name": 123}),
                     400, "bad_request", "wrong endpoint JSON type")

        reserved = ["api", "in", "healthz", "readyz", "metrics", "login", "setup", "endpoints", "events",
                    "destinations", "deliveries", "dead-letters", "api-keys", "audit", "settings"]
        invalid_slugs = ["UpperCase", "-lead", "trail-", "has space", "has/slash", "has.dot", "a" * 65, "é"]
        for slug in reserved + invalid_slugs:
            expect_error(srv.api("POST", "/api/v1/endpoints",
                                 {"name": "Bad slug", "verification_preset": "none", "slug": slug}),
                         400, "invalid_slug", f"invalid custom slug {slug!r}")
        expect_error(srv.api("POST", "/api/v1/endpoints",
                             {"name": "Dup", "verification_preset": "none", "slug": "e2e-none"}),
                     409, "slug_taken", "duplicate custom slug")

        r = expect(srv.req("GET", "/api/v1/endpoints"), 200, "list endpoints")
        ids = [e["id"] for e in r.json()["data"]]
        for ep in (ep_none, ep_uuid, ep_blank, ep_sse):
            check(ep["id"] in ids, f"endpoint {ep['id']} missing from list")
        r = expect(srv.req("GET", f"/api/v1/endpoints/{ep_none['id']}"), 200, "get endpoint")
        check(r.json()["endpoint"]["id"] == ep_none["id"], "get endpoint id mismatch")
        expect_error(srv.req("GET", "/api/v1/endpoints/ep_missing"), 404, "not_found", "missing endpoint")
        r = srv.req("GET", "/api/v1/endpoints/..%2F..%2Fsettings")
        check(r.status in (400, 404), f"traversal endpoint id: expected 400/404, got {r.status}: {r.text[:200]!r}")
        expect_error(srv.req("GET", "/api/v1/endpoints/" + "x" * 500), 404, "not_found", "long endpoint id")

        # PATCH endpoint + atomicity
        r = expect(srv.api("PATCH", f"/api/v1/endpoints/{ep_none['id']}",
                           {"name": "Renamed endpoint", "reject_invalid": False, "replay_tolerance_s": 0}), 200,
                    "patch endpoint")
        e = r.json()["endpoint"]
        check(e["name"] == "Renamed endpoint" and e["reject_invalid"] is False and e["replay_tolerance_s"] == 0,
              f"patch endpoint fields wrong: {e!r}")
        for tol in (-1, 86401):
            expect_error(srv.api("PATCH", f"/api/v1/endpoints/{ep_none['id']}", {"replay_tolerance_s": tol}),
                         400, "invalid_tolerance", f"invalid replay tolerance {tol}")
        expect_error(srv.api("PATCH", f"/api/v1/endpoints/{ep_none['id']}", {"verification_preset": "bad"}),
                     400, "invalid_preset", "patch invalid preset")
        expect_error(srv.api("PATCH", f"/api/v1/endpoints/{ep_none['id']}", {"name": "x" * 81}),
                     400, "invalid_name", "patch invalid name")
        expect_error(srv.api("PATCH", f"/api/v1/endpoints/{ep_none['id']}", {"slug": "api"}),
                     400, "invalid_slug", "patch reserved slug")
        expect_error(srv.api("PATCH", f"/api/v1/endpoints/{ep_none['id']}", {"slug": ep_uuid["slug"]}),
                     409, "slug_taken", "patch duplicate slug")
        r = expect(srv.api("PATCH", f"/api/v1/endpoints/{ep_none['id']}", {"slug": "e2e-none"}),
                   200, "patch same slug")
        # atomicity: valid name + invalid preset must not partially update
        expect_error(srv.api("PATCH", f"/api/v1/endpoints/{ep_none['id']}",
                             {"name": "Should Not Stick", "verification_preset": "bad"}),
                     400, "invalid_preset", "patch atomicity")
        r = expect(srv.req("GET", f"/api/v1/endpoints/{ep_none['id']}"), 200, "get after atomic patch")
        check(r.json()["endpoint"]["name"] == "Renamed endpoint",
              f"PATCH partially applied despite 400: {r.json()['endpoint']['name']!r}")
        # malformed patch
        expect_error(srv.api("PATCH", f"/api/v1/endpoints/{ep_none['id']}", raw_body=b"{"),
                     400, "bad_request", "malformed endpoint patch")
        # pause/resume
        r = expect(srv.api("PATCH", f"/api/v1/endpoints/{ep_none['id']}", {"paused": True}), 200, "pause endpoint")
        check(r.json()["endpoint"]["paused"] is True, "paused flag not set")
        expect_error(srv.req("POST", "/e2e-none", json_body={"paused": True}), 503, "endpoint_paused",
                     "ingress while paused")
        r = expect(srv.api("PATCH", f"/api/v1/endpoints/{ep_none['id']}", {"paused": False}), 200, "resume endpoint")
        check(r.json()["endpoint"]["paused"] is False, "paused flag not cleared")

        # rename old URL 404, new 202
        code = expect(srv.req("POST", "/e2e-none", json_body={"marker": "old-path-event"}), 202, "ingest old slug")
        old_event_id = code.json()["id"]
        r = expect(srv.api("PATCH", f"/api/v1/endpoints/{ep_none['id']}", {"slug": "e2e-renamed"}), 200,
                   "rename endpoint slug")
        ep_none = r.json()["endpoint"]
        remember_slug("e2e-renamed")
        check(ep_none["slug"] == "e2e-renamed" and ep_none["ingress_url"] == f"{base}/e2e-renamed",
              "renamed endpoint slug/url wrong")
        expect_error(srv.req("POST", "/e2e-none", json_body={"marker": "old"}), 404, "not_found", "old slug ingress")
        r = expect(srv.req("POST", "/e2e-renamed?x=1", json_body={"marker": "new-path-event"}), 202,
                   "new slug ingress")
        new_event_id = r.json()["id"]
        r = expect(srv.req("GET", f"/api/v1/events/{old_event_id}"), 200, "old event survives rename")
        check(r.json()["event"]["path"] == "/e2e-none", "historical event path changed on rename")
        check(r.json()["event"]["endpoint_slug"] == "e2e-renamed", "event endpoint_slug did not follow rename")
        check(r.json()["event"]["endpoint_id"] == ep_none["id"], "old event endpoint_id wrong")

        # rotate-url
        r = expect(srv.api("POST", "/api/v1/endpoints",
                           {"name": "Rotate endpoint", "verification_preset": "none", "slug": "e2e-rot-orig"}), 201,
                    "create rotate endpoint")
        ep_rot = r.json()["endpoint"]
        remember_id(ep_rot["id"]); remember_slug("e2e-rot-orig")
        ev_before = expect(srv.req("POST", "/e2e-rot-orig", json_body={"keep": "rotate-marker"}), 202,
                           "pre-rotate ingest").json()["id"]
        r = expect(srv.api("POST", f"/api/v1/endpoints/{ep_rot['id']}/rotate-url", {}), 200, "rotate-url random")
        new_rot = r.json()["endpoint"]
        remember_slug(new_rot["slug"])
        check(UUID7_RE.match(new_rot["slug"]) and new_rot["slug"] != "e2e-rot-orig", "rotate-url did not generate UUIDv7")
        check(new_rot["ingress_url"] == f"{base}/{new_rot['slug']}", "rotate-url ingress_url wrong")
        expect_error(srv.req("POST", "/e2e-rot-orig", json_body={}), 404, "not_found", "old rotate URL")
        expect(srv.req("POST", f"/{new_rot['slug']}", json_body={"rot": 1}), 202, "new rotate URL ingress")
        r = expect(srv.req("GET", f"/api/v1/events/{ev_before}"), 200, "event retained after rotate-url")
        check(r.json()["event"]["path"] == "/e2e-rot-orig", "event path changed after rotate-url")
        r = expect(srv.req("GET", f"/api/v1/endpoints/{ep_rot['id']}"), 200, "endpoint after rotate-url")
        check(r.json()["endpoint"]["event_count"] == 2, "rotate-url lost events")

        r = expect(srv.api("POST", f"/api/v1/endpoints/{ep_rot['id']}/rotate-url", {"slug": "  "}), 200,
                   "rotate-url blank generates random")
        rot_blank = r.json()["endpoint"]
        remember_slug(rot_blank["slug"])
        check(UUID7_RE.match(rot_blank["slug"]) and rot_blank["slug"] != new_rot["slug"], "blank rotate-url not random UUIDv7")
        r = expect(srv.api("POST", f"/api/v1/endpoints/{ep_rot['id']}/rotate-url", {"slug": "e2e-rot-custom"}),
                   200, "rotate-url custom")
        rot_custom = r.json()["endpoint"]
        remember_slug("e2e-rot-custom")
        check(rot_custom["slug"] == "e2e-rot-custom" and rot_custom["ingress_url"] == f"{base}/e2e-rot-custom",
              "rotate-url custom wrong")
        expect_error(srv.req("POST", f"/{rot_blank['slug']}", json_body={}), 404, "not_found", "previous slug after rotate")
        expect(srv.req("POST", "/e2e-rot-custom", json_body={"rot": 2}), 202, "custom rotated ingress")
        expect_error(srv.api("POST", f"/api/v1/endpoints/{ep_rot['id']}/rotate-url", {"slug": "e2e-rot-custom"}),
                     400, "invalid_slug", "rotate-url same slug")
        expect_error(srv.api("POST", f"/api/v1/endpoints/{ep_rot['id']}/rotate-url", {"slug": "Bad Slug"}),
                     400, "invalid_slug", "rotate-url invalid slug")
        expect_error(srv.api("POST", f"/api/v1/endpoints/{ep_rot['id']}/rotate-url", {"slug": "e2e-renamed"}),
                     409, "slug_taken", "rotate-url taken slug")
        expect_error(srv.api("POST", "/api/v1/endpoints/ep_missing/rotate-url", {}),
                     404, "not_found", "rotate-url missing endpoint")
        r = expect(srv.req("GET", f"/api/v1/events/{ev_before}"), 200, "event retained after second rotations")
        check(r.json()["event"]["path"] == "/e2e-rot-orig", "event path changed after rotations")

        # rotate-secret and signature verification/grace
        r = expect(srv.api("POST", "/api/v1/endpoints",
                           {"name": "Secret endpoint", "verification_preset": "posthook", "slug": "e2e-secret",
                            "secret": "endpoint-secret-one"}), 201, "create secret endpoint")
        ep_sec = r.json()["endpoint"]
        remember_id(ep_sec["id"]); remember_slug("e2e-secret")
        state["secrets"].add("endpoint-secret-one")
        check(r.json()["secret"] == "endpoint-secret-one", "supplied endpoint secret not returned")
        ts = int(time.time())
        body = b'{"signed":true}'
        r = srv.req("POST", "/e2e-secret", raw_body=body,
                    headers={"Content-Type": JSON_CT, **sign_posthook("endpoint-secret-one", ts, body)})
        expect(r, 202, "valid posthook signature")
        signed_ev = r.json()["id"]
        r = expect(srv.req("GET", f"/api/v1/events/{signed_ev}"), 200, "signed event detail")
        check(r.json()["event"]["signature_state"] == "verified", "valid signature not verified")
        before = len(expect(srv.req("GET", f"/api/v1/events?endpoint_id={ep_sec['id']}"), 200, "secret events").json()["data"])
        expect_error(srv.req("POST", "/e2e-secret", raw_body=body,
                             headers={"Content-Type": JSON_CT, **sign_posthook("wrong-secret-12345", ts, body)}),
                     401, "invalid_signature", "wrong signature")
        expect_error(srv.req("POST", "/e2e-secret", raw_body=body, headers={"Content-Type": JSON_CT}),
                     401, "invalid_signature", "missing signature")
        old_ts = ts - 10000
        expect_error(srv.req("POST", "/e2e-secret", raw_body=body,
                             headers={"Content-Type": JSON_CT, **sign_posthook("endpoint-secret-one", old_ts, body)}),
                     401, "invalid_signature", "expired signature")
        after = len(expect(srv.req("GET", f"/api/v1/events?endpoint_id={ep_sec['id']}"), 200, "secret events").json()["data"])
        check(before == after, "rejected signatures stored events")

        r = expect(srv.api("POST", f"/api/v1/endpoints/{ep_sec['id']}/rotate-secret",
                           {"secret": "endpoint-secret-two"}), 200, "rotate endpoint secret")
        rot_sec = r.json()
        state["secrets"].add("endpoint-secret-two")
        check(rot_sec["secret"] == "endpoint-secret-two", "rotate-secret custom value wrong")
        check(rot_sec["endpoint"]["secret_hint"].endswith("two"), "rotated secret hint wrong")
        check(rot_sec["endpoint"]["previous_secret_hint"].endswith("one"), "previous secret hint wrong")
        check(rot_sec["endpoint"]["previous_secret_until_ms"] is not None and
              rot_sec["endpoint"]["previous_secret_until_ms"] > now_ms(), "previous secret grace deadline missing")
        r = expect(srv.req("POST", "/e2e-secret", raw_body=body,
                           headers={"Content-Type": JSON_CT, **sign_posthook("endpoint-secret-two", ts, body)}),
                   202, "new secret signature")
        r = expect(srv.req("POST", "/e2e-secret", raw_body=body,
                           headers={"Content-Type": JSON_CT, **sign_posthook("endpoint-secret-one", ts, body)}),
                   202, "old secret within grace")
        check(expect(srv.req("GET", f"/api/v1/events/{r.json()['id']}"), 200, "grace event").json()["event"]["signature_state"] == "verified",
              "old secret grace signature not verified")
        expect_error(srv.api("POST", f"/api/v1/endpoints/{ep_sec['id']}/rotate-secret", {"secret": "short"}),
                     400, "invalid_secret", "rotate-secret short")
        r = expect(srv.api("POST", f"/api/v1/endpoints/{ep_sec['id']}/rotate-secret", {}), 200,
                   "rotate-secret generated")
        state["secrets"].add(r.json()["secret"])
        check(r.json()["secret"].startswith("whsec_"), "generated rotated secret prefix wrong")
        expect_error(srv.api("POST", "/api/v1/endpoints/ep_missing/rotate-secret", {}),
                     404, "not_found", "rotate-secret missing endpoint")

        # reject_invalid false stores invalid signatures
        r = expect(srv.api("POST", "/api/v1/endpoints",
                           {"name": "Lenient endpoint", "verification_preset": "posthook", "slug": "e2e-lenient",
                            "reject_invalid": False}), 201, "create lenient endpoint")
        ep_len = r.json()["endpoint"]
        remember_id(ep_len["id"]); remember_slug("e2e-lenient"); state["secrets"].add(r.json()["secret"])
        r = expect(srv.req("POST", "/e2e-lenient", json_body={"x": 1}), 202, "lenient unsigned")
        ev_len = r.json()["id"]
        r = expect(srv.req("GET", f"/api/v1/events/{ev_len}"), 200, "lenient event detail")
        check(r.json()["event"]["signature_state"] == "invalid", "lenient unsigned not marked invalid")
        r = expect(srv.req("POST", "/e2e-lenient", json_body={"x": 2},
                           headers=sign_posthook("wrong-secret", ts, '{"x": 2}')), 202, "lenient bad signature")
        check(expect(srv.req("GET", f"/api/v1/events/{r.json()['id']}"), 200, "lenient bad detail").json()["event"]["signature_state"] == "invalid",
              "lenient bad signature not marked invalid")

        # test-event
        r = expect(srv.api("POST", f"/api/v1/endpoints/{ep_none['id']}/test-event",
                           {"body": "{\"synthetic\":true}"}), 201, "test-event")
        test_ev = r.json()["id"]
        remember_id(test_ev)
        d = expect(srv.req("GET", f"/api/v1/events/{test_ev}"), 200, "test-event detail").json()
        ev = d["event"]
        check(ev["path"] == "/e2e-renamed" and ev["method"] == "POST" and ev["event_type"] == "posthook.test",
              f"test-event metadata wrong: {ev!r}")
        check(ev["body_text"] == '{"synthetic":true}' and ev["content_type"] == "application/json",
              "test-event body/content_type wrong")
        r = expect(srv.api("POST", f"/api/v1/endpoints/{ep_none['id']}/test-event", {}), 201, "test-event default body")
        d = expect(srv.req("GET", f"/api/v1/events/{r.json()['id']}"), 200, "test-event default detail").json()
        check(d["event"]["body_text"] == '{"test":true}', "test-event default body wrong")
        expect_error(srv.api("POST", "/api/v1/endpoints/ep_missing/test-event", {}), 404, "not_found", "test-event missing endpoint")

        # delete simple endpoint
        r = expect(srv.req("DELETE", f"/api/v1/endpoints/{ep_blank['id']}"), 204, "delete endpoint")
        check(r.body == b"", "DELETE endpoint should have empty body")
        expect_error(srv.req("GET", f"/api/v1/endpoints/{ep_blank['id']}"), 404, "not_found", "deleted endpoint get")
        expect_error(srv.req("POST", f"/{ep_blank['slug']}", json_body={}), 404, "not_found", "deleted endpoint ingress")
        expect_error(srv.req("DELETE", f"/api/v1/endpoints/{ep_blank['id']}"), 404, "not_found", "delete endpoint again")

        # ---------------------------------------------------------------- destinations
        section("destinations validation, SSRF/HTTP policy, CRUD, rotate, test")
        r = expect(srv.api("GET", "/api/v1/settings"), 200, "get settings initial")
        initial_settings = r.json()
        state["initial_settings"] = initial_settings
        r = expect(srv.api("PATCH", "/api/v1/settings", {"allow_http_destinations": True}), 200,
                   "enable http destinations")
        check(r.json()["allow_http_destinations"] is True, "allow_http_destinations not enabled")

        valid_dsts = []
        def create_dest(payload, label, expected=201):
            resp = srv.api("POST", "/api/v1/destinations", payload)
            if expected == 201:
                expect(resp, 201, label)
                data = resp.json()
                remember_id(data["destination"]["id"])
                valid_dsts.append(data["destination"]["id"])
                return data
            return expect_error(resp, expected[0] if isinstance(expected, tuple) else expected,
                                expected[1], label)

        # negative validations
        expect_error(srv.api("POST", "/api/v1/destinations", raw_body=b"{"), 400, "bad_request", "malformed dest JSON")
        expect_error(srv.api("POST", "/api/v1/destinations", {"name": "No URL"}), 400, "bad_request", "dest missing url")
        expect_error(srv.api("POST", "/api/v1/destinations", {"url": mock.url("/ok")}), 400, "bad_request", "dest missing name")
        for bad_name in ("", "x" * 81):
            expect_error(srv.api("POST", "/api/v1/destinations",
                                 {"name": bad_name, "url": mock.url("/ok"), "ssrf_policy": "private", "allow_http": True}),
                         400, "invalid_name", f"dest invalid name {bad_name!r}")
        for method in ("GET", "DELETE", "post"):
            expect_error(srv.api("POST", "/api/v1/destinations",
                                 {"name": "Bad method", "url": mock.url("/ok"), "ssrf_policy": "private",
                                  "allow_http": True, "method": method}),
                         400, "invalid_method", f"dest invalid method {method}")
        for timeout in (999, 60001):
            expect_error(srv.api("POST", "/api/v1/destinations",
                                 {"name": "Bad timeout", "url": mock.url("/ok"), "ssrf_policy": "private",
                                  "allow_http": True, "timeout_ms": timeout}),
                         400, "invalid_timeout", f"dest invalid timeout {timeout}")
        expect_error(srv.api("POST", "/api/v1/destinations",
                             {"name": "Bad policy", "url": mock.url("/ok"), "ssrf_policy": "bogus",
                              "allow_http": True}),
                     400, "invalid_policy", "dest invalid ssrf policy")
        bad_urls = [
            ("ftp://example.com/x", "public", False),
            ("https://", "public", False),
            ("https://user:pass@example.com/x", "public", False),
            ("https://example.com:bad/x", "public", False),
            ("https://metadata.google.internal/x", "private", True),
            ("https://169.254.169.254/latest", "private", True),
            ("https://localhost/x", "public", True),
            ("https://10.0.0.5/x", "public", True),
            ("http://127.0.0.1:9999/x", "public", True),
            ("http://127.0.0.1:9999/x", "private", False),
            ("https://[::ffff:169.254.169.254]/meta", "private", False),
            ("http://[::ffff:169.254.169.254]/meta", "private", True),
            ("https://[::ffff:a9fe:a9fe]/meta", "private", False),
            ("https://2852039166/meta", "public", False),
            ("https://0xa9fea9fe/meta", "public", False),
            ("https://0177.0.0.1/hook", "public", False),
            ("https://127.1/hook", "public", False),
            ("https://[::1]/hook", "public", False),
            ("https://[fe80::1]/hook", "private", False),
            ("https://[fd00:ec2::254]/hook", "private", False),
            ("https://[not-ipv6]/hook", "private", False),
        ]
        for url, policy, allow_http in bad_urls:
            expect_error(srv.api("POST", "/api/v1/destinations",
                                 {"name": "Bad URL", "url": url, "ssrf_policy": policy, "allow_http": allow_http}),
                         400, "invalid_url", f"dest invalid url {url} policy={policy} allow_http={allow_http}")
        expect_error(srv.api("POST", "/api/v1/destinations",
                             {"name": "Short secret", "url": "https://example.com/x", "signing_secret": "short"}),
                     400, "invalid_secret", "dest short secret")
        expect_error(srv.api("POST", "/api/v1/destinations",
                             {"name": "Bad hdr", "url": "https://example.com/x",
                              "headers": [{"name": "Bad Header", "value": "x"}]}),
                     400, "invalid_headers", "dest invalid header name")
        expect_error(srv.api("POST", "/api/v1/destinations",
                             {"name": "Bad hdr val", "url": "https://example.com/x",
                              "headers": [{"name": "X-Test", "value": "bad\nvalue"}]}),
                     400, "invalid_headers", "dest invalid header value")

        # private policy https allowed, http example allowed with global
        d = create_dest({"name": "Private https", "url": "https://10.0.0.5/x", "ssrf_policy": "private"},
                        "private https destination")
        check(d["destination"]["ssrf_policy"] == "private" and d["destination"]["allow_http"] is False,
              "private https dest fields wrong")
        d = create_dest({"name": "Private IPv6", "url": "https://[::1]/hook", "ssrf_policy": "private"},
                        "private IPv6 destination")
        check(d["destination"]["url"] == "https://[::1]/hook", "private IPv6 destination url wrong")
        d = create_dest({"name": "Public http allowed", "url": "http://example.com/hook",
                         "ssrf_policy": "public", "allow_http": True, "signing_secret": "public-http-secret"},
                        "public http destination")
        check(d["destination"]["url"] == "http://example.com/hook", "public http url wrong")
        state["secrets"].add("public-http-secret")

        # main mock ok destination with supplied secret/headers/timeout
        r = srv.api("POST", "/api/v1/destinations",
                    {"name": "Mock OK", "url": mock.url("/ok"), "method": "POST", "ssrf_policy": "private",
                     "allow_http": True, "signing_secret": "dst-secret-1234",
                     "headers": [{"name": "X-Custom", "value": "custom-val"},
                                 {"name": "Authorization", "value": "Bearer topsecret"}],
                     "timeout_ms": 5000})
        expect(r, 201, "create mock ok destination")
        data = r.json()
        dst_ok = data["destination"]
        remember_id(dst_ok["id"]); state["secrets"].add("dst-secret-1234"); state["secrets"].add("topsecret")
        check(data["signing_secret"] == "dst-secret-1234", "dest supplied secret not returned")
        check(dst_ok["extra_header_names"] == ["X-Custom", "Authorization"], "extra_header_names wrong")
        check("topsecret" not in r.text, "destination response leaked extra header value")
        check(dst_ok["timeout_ms"] == 5000 and dst_ok["method"] == "POST" and dst_ok["paused"] is False,
              "mock ok destination fields wrong")
        check(dst_ok["signing_secret_hint"].endswith("1234"), "dest signing hint wrong")
        state["dst_ok_secret"] = "dst-secret-1234"

        r = expect(srv.api("POST", "/api/v1/destinations",
                           {"name": "Generated", "url": "https://example.com/hook"}), 201, "generated dest secret")
        dst_gen = r.json()["destination"]
        remember_id(dst_gen["id"])
        check(r.json()["signing_secret"].startswith("whsec_"), "destination generated secret prefix wrong")
        check(dst_gen["signing_secret_hint"].endswith(r.json()["signing_secret"][-4:]), "dest hint mismatch")
        state["secrets"].add(r.json()["signing_secret"])

        # require_signing_secret false + restore
        r = expect(srv.api("PATCH", "/api/v1/settings", {"require_signing_secret": False}), 200, "disable require secret")
        check(r.json()["require_signing_secret"] is False, "require_signing_secret false not applied")
        d = create_dest({"name": "Unsigned dest", "url": "https://example.com/unsigned"},
                        "unsigned destination when optional")
        check(d["signing_secret"] is None and d["destination"]["signing_secret_hint"] is None,
              "unsigned destination should have no secret/hint")
        r = expect(srv.api("PATCH", "/api/v1/settings", {"require_signing_secret": True}), 200, "restore require secret")
        check(r.json()["require_signing_secret"] is True, "require_signing_secret restore failed")

        # list/get/missing
        r = expect(srv.req("GET", "/api/v1/destinations"), 200, "list destinations")
        dids = [d["id"] for d in r.json()["data"]]
        check(dst_ok["id"] in dids, "dst_ok missing from list")
        r = expect(srv.req("GET", f"/api/v1/destinations/{dst_ok['id']}"), 200, "get destination")
        check(r.json()["destination"]["id"] == dst_ok["id"], "get destination wrong")
        expect_error(srv.req("GET", "/api/v1/destinations/dst_missing"), 404, "not_found", "missing destination")
        expect_error(srv.req("GET", "/api/v1/destinations/" + "x" * 500), 404, "not_found", "long destination id")

        # PATCH destination + validation + atomicity
        r = expect(srv.api("PATCH", f"/api/v1/destinations/{dst_gen['id']}",
                           {"name": "Generated Renamed", "method": "PUT", "timeout_ms": 60000}), 200,
                   "patch destination")
        dg = r.json()["destination"]
        check(dg["name"] == "Generated Renamed" and dg["method"] == "PUT" and dg["timeout_ms"] == 60000,
              f"patched destination fields wrong: {dg!r}")
        for timeout in (999, 60001):
            expect_error(srv.api("PATCH", f"/api/v1/destinations/{dst_gen['id']}", {"timeout_ms": timeout}),
                         400, "invalid_timeout", f"patch dest timeout {timeout}")
        expect_error(srv.api("PATCH", f"/api/v1/destinations/{dst_gen['id']}", {"method": "GET"}),
                     400, "invalid_method", "patch dest invalid method")
        expect_error(srv.api("PATCH", f"/api/v1/destinations/{dst_gen['id']}", {"ssrf_policy": "x"}),
                     400, "invalid_policy", "patch dest invalid policy")
        expect_error(srv.api("PATCH", f"/api/v1/destinations/{dst_gen['id']}", {"name": ""}),
                     400, "invalid_name", "patch dest invalid name")
        expect_error(srv.api("PATCH", f"/api/v1/destinations/{dst_gen['id']}",
                             {"url": "https://example.com/new", "method": "BAD"}),
                     400, "invalid_method", "patch dest atomicity")
        dg2 = expect(srv.req("GET", f"/api/v1/destinations/{dst_gen['id']}"), 200, "dest after atomic patch").json()["destination"]
        check(dg2["url"] == "https://example.com/hook",
              f"PATCH destination partially applied on 400: {dg2['url']!r}")
        # headers update
        r = expect(srv.api("PATCH", f"/api/v1/destinations/{dst_gen['id']}",
                           {"headers": [{"name": "X-New", "value": "secret-new-value"}]}), 200, "patch dest headers")
        check(r.json()["destination"]["extra_header_names"] == ["X-New"], "dest headers names update failed")
        check("secret-new-value" not in r.text, "patched destination leaked header value")
        state["secrets"].add("secret-new-value")
        r = expect(srv.api("PATCH", f"/api/v1/destinations/{dst_gen['id']}", {"headers": []}), 200, "clear dest headers")
        check(r.json()["destination"]["extra_header_names"] == [], "dest headers clear failed")

        # rotate secret
        expect_error(srv.api("POST", f"/api/v1/destinations/{dst_gen['id']}/rotate-secret",
                             {"signing_secret": "short"}), 400, "invalid_secret", "dest rotate short secret")
        r = expect(srv.api("POST", f"/api/v1/destinations/{dst_gen['id']}/rotate-secret",
                           {"signing_secret": "rotated-secret-9999"}), 200, "rotate destination secret")
        rd = r.json()
        state["secrets"].add("rotated-secret-9999")
        check(rd["signing_secret"] == "rotated-secret-9999", "dest rotate custom secret wrong")
        check(rd["destination"]["signing_secret_hint"].endswith("9999"), "dest rotated hint wrong")
        check(rd["destination"]["previous_signing_secret_hint"] is not None, "dest previous hint missing")
        check(rd["destination"]["previous_signing_secret_until_ms"] is not None, "dest previous grace missing")
        r = expect(srv.api("POST", f"/api/v1/destinations/{dst_gen['id']}/rotate-secret", {}), 200,
                   "rotate dest secret generated")
        check(r.json()["signing_secret"].startswith("whsec_"), "dest generated rotated secret prefix wrong")
        state["secrets"].add(r.json()["signing_secret"])
        expect_error(srv.api("POST", "/api/v1/destinations/dst_missing/rotate-secret", {}),
                     404, "not_found", "rotate-secret missing dest")

        # pause/resume destination endpoints
        r = expect(srv.api("POST", f"/api/v1/destinations/{dst_gen['id']}/pause"), 200, "pause dest")
        check(r.json()["destination"]["paused"] is True, "dest pause failed")
        r = expect(srv.api("POST", f"/api/v1/destinations/{dst_gen['id']}/resume"), 200, "resume dest")
        check(r.json()["destination"]["paused"] is False, "dest resume failed")
        r = expect(srv.api("PATCH", f"/api/v1/destinations/{dst_gen['id']}", {"paused": True}), 200, "patch dest paused")
        check(r.json()["destination"]["paused"] is True, "patch dest paused failed")
        r = expect(srv.api("PATCH", f"/api/v1/destinations/{dst_gen['id']}", {"paused": False}), 200, "patch dest resume")
        check(r.json()["destination"]["paused"] is False, "patch dest resume failed")
        expect_error(srv.api("POST", "/api/v1/destinations/dst_missing/pause"), 404, "not_found", "pause missing dest")
        expect_error(srv.api("POST", "/api/v1/destinations/dst_missing/resume"), 404, "not_found", "resume missing dest")

        # destinations test endpoint
        r = expect(srv.api("POST", f"/api/v1/destinations/{dst_ok['id']}/test"), 200, "dest test ok")
        tr = r.json()
        check(tr["ok"] is True and tr["status"] == 200 and isinstance(tr["duration_ms"], int) and tr["error"] is None,
              f"destination test ok result wrong: {tr!r}")
        rec = mock.last("/ok")
        check(rec["headers"].get("x-posthook-test") == "1", "dest test missing X-Posthook-Test")
        check(rec["headers"].get("user-agent", "").startswith("PostHook/"), "dest test User-Agent wrong")
        check(rec["headers"].get("x-custom") == "custom-val", "dest test extra header missing")
        check(rec["headers"].get("authorization") == "Bearer topsecret", "dest test Authorization missing")
        check(rec["headers"].get("content-type") == "application/json", "dest test content-type wrong")
        ts_header = rec["headers"].get("x-posthook-timestamp")
        sig_header = rec["headers"].get("x-posthook-signature")
        check(ts_header is not None and sig_header is not None, "dest test signature headers missing")
        expected_sig = "sha256=" + hmac.new(b"dst-secret-1234", ts_header.encode() + b"." + rec["body"], hashlib.sha256).hexdigest()
        check(sig_header == expected_sig, "dest test signature mismatch")
        check(json.loads(rec["body"].decode()).get("destination_id") == dst_ok["id"], "dest test body wrong")

        r = expect(srv.api("POST", "/api/v1/destinations",
                           {"name": "Mock Fail", "url": mock.url("/fail"), "ssrf_policy": "private",
                            "allow_http": True}), 201, "create mock fail destination")
        dst_fail = r.json()["destination"]; remember_id(dst_fail["id"])
        state["secrets"].add(r.json()["signing_secret"])
        r = expect(srv.api("POST", f"/api/v1/destinations/{dst_fail['id']}/test"), 200, "dest test fail")
        tr = r.json()
        check(tr["ok"] is False and tr["status"] == 500 and tr["error"] is None and isinstance(tr["duration_ms"], int),
              f"dest test 500 result wrong: {tr!r}")
        # unreachable local port destination
        s = socket.socket(); s.bind(("127.0.0.1", 0)); dead_port = s.getsockname()[1]; s.close()
        r = expect(srv.api("POST", "/api/v1/destinations",
                           {"name": "Unreachable", "url": f"http://127.0.0.1:{dead_port}/x",
                            "ssrf_policy": "private", "allow_http": True}), 201, "create unreachable dest")
        dst_dead = r.json()["destination"]; remember_id(dst_dead["id"]); state["secrets"].add(r.json()["signing_secret"])
        r = expect(srv.api("POST", f"/api/v1/destinations/{dst_dead['id']}/test"), 200, "dest test unreachable")
        tr = r.json()
        check(tr["ok"] is False and tr["status"] is None and isinstance(tr["error"], str) and tr["error"] != "",
              f"dest test unreachable result wrong: {tr!r}")
        expect_error(srv.api("POST", "/api/v1/destinations/dst_missing/test"), 404, "not_found", "test missing dest")

        # global allow_http_destinations false blocks http even when destination allow_http true
        r = expect(srv.api("PATCH", "/api/v1/settings", {"allow_http_destinations": False}), 200, "disable global http")
        expect_error(srv.api("POST", "/api/v1/destinations",
                             {"name": "Blocked", "url": mock.url("/ok"), "ssrf_policy": "private", "allow_http": True}),
                     400, "invalid_url", "http blocked by global setting")
        r = expect(srv.api("PATCH", "/api/v1/settings", {"allow_http_destinations": True}), 200, "re-enable global http")
        check(r.json()["allow_http_destinations"] is True, "allow_http restore failed")

        # ---------------------------------------------------------------- routes
        section("routes CRUD, filters, preview")
        r = expect(srv.api("POST", "/api/v1/endpoints",
                           {"name": "Flow endpoint", "verification_preset": "none", "slug": "e2e-flow"}), 201,
                    "create flow endpoint")
        ep_flow = r.json()["endpoint"]; remember_id(ep_flow["id"]); remember_slug("e2e-flow")
        expect_error(srv.api("POST", "/api/v1/routes", {}), 400, "bad_request", "route missing body fields")
        expect_error(srv.api("POST", "/api/v1/routes",
                             {"endpoint_id": "ep_missing", "destination_ids": [dst_ok["id"]]}),
                     404, "not_found", "route missing endpoint")
        expect_error(srv.api("POST", "/api/v1/routes",
                             {"endpoint_id": ep_flow["id"], "name": "x" * 81, "destination_ids": [dst_ok["id"]]}),
                     400, "invalid_name", "route name too long")
        expect_error(srv.api("POST", "/api/v1/routes",
                             {"endpoint_id": ep_flow["id"], "transform": "bad", "destination_ids": [dst_ok["id"]]}),
                     400, "invalid_transform", "route bad transform")
        expect_error(srv.api("POST", "/api/v1/routes",
                             {"endpoint_id": ep_flow["id"], "destination_ids": ["dst_missing"]}),
                     400, "invalid_destinations", "route missing destination")
        bad_filters = [
            {"match": "xor", "conditions": []},
            {"match": "all", "conditions": [{"field": "cookie", "name": "x", "op": "equals", "value": "1"}]},
            {"match": "all", "conditions": [{"field": "header", "name": "", "op": "equals", "value": "1"}]},
            {"match": "all", "conditions": [{"field": "header", "name": "X-A", "op": "regex", "value": "1"}]},
            {"match": "all", "conditions": [{"field": "query", "name": "a", "op": "equals", "value": ""}]},
            {"match": "all", "conditions": [{"field": "body", "name": "a", "op": "contains"}]},
        ]
        for f in bad_filters:
            expect_error(srv.api("POST", "/api/v1/routes",
                                 {"endpoint_id": ep_flow["id"], "filter": f, "destination_ids": [dst_ok["id"]]}),
                         400, "invalid_filter", f"route bad filter {f}")
        r = expect(srv.api("POST", "/api/v1/routes",
                           {"endpoint_id": ep_flow["id"], "name": "Main route",
                            "destination_ids": [dst_ok["id"]]}), 201, "create main route")
        route_main = r.json()["route"]; remember_id(route_main["id"])
        check(route_main["endpoint_id"] == ep_flow["id"] and route_main["enabled"] is True and
              route_main["transform"] == "original" and route_main["filter"] is None and
              route_main["destination_ids"] == [dst_ok["id"]], f"main route fields wrong: {route_main!r}")
        check(len(route_main["destinations"]) == 1 and route_main["destinations"][0]["id"] == dst_ok["id"],
              "route destinations view wrong")
        r = expect(srv.req("GET", f"/api/v1/routes?endpoint_id={ep_flow['id']}"), 200, "list routes")
        check([x["id"] for x in r.json()["data"]] == [route_main["id"]], "route list filter wrong")
        r = expect(srv.req("GET", f"/api/v1/routes/{route_main['id']}"), 200, "get route")
        check(r.json()["route"]["id"] == route_main["id"], "get route wrong")
        expect_error(srv.req("GET", "/api/v1/routes/rt_missing"), 404, "not_found", "missing route")
        expect_error(srv.req("GET", "/api/v1/routes/" + "x" * 500), 404, "not_found", "long route id")
        r = expect(srv.req("GET", "/api/v1/routes"), 200, "list all routes")
        check(route_main["id"] in [x["id"] for x in r.json()["data"]], "main route missing from all list")
        # destination delete protection while routed
        expect_error(srv.req("DELETE", f"/api/v1/destinations/{dst_ok['id']}"), 409, "destination_in_use",
                     "delete routed destination")
        # patch route + atomicity
        r = expect(srv.api("PATCH", f"/api/v1/routes/{route_main['id']}", {"name": "Renamed route", "enabled": True}),
                   200, "patch route")
        check(r.json()["route"]["name"] == "Renamed route", "route name patch failed")
        expect_error(srv.api("PATCH", f"/api/v1/routes/{route_main['id']}",
                             {"name": "Partial Name", "transform": "bad"}),
                     400, "invalid_transform", "route patch atomicity")
        rr = expect(srv.req("GET", f"/api/v1/routes/{route_main['id']}"), 200, "route after atomic patch").json()["route"]
        check(rr["name"] == "Renamed route", f"PATCH route partially applied on 400: {rr['name']!r}")
        expect_error(srv.api("PATCH", f"/api/v1/routes/{route_main['id']}", {"name": "x" * 81}),
                     400, "invalid_name", "route patch long name")
        expect_error(srv.api("PATCH", f"/api/v1/routes/{route_main['id']}", {"destination_ids": ["dst_missing"]}),
                     400, "invalid_destinations", "route patch bad destinations")
        expect_error(srv.api("PATCH", f"/api/v1/routes/{route_main['id']}",
                             {"filter": {"match": "all", "conditions": [{"field": "header", "op": "equals", "value": "x"}]}}),
                     400, "invalid_filter", "route patch bad filter")
        expect_error(srv.api("PATCH", f"/api/v1/routes/{route_main['id']}", raw_body=b"{"),
                     400, "bad_request", "route malformed patch")
        # disable/enable route
        r = expect(srv.api("PATCH", f"/api/v1/routes/{route_main['id']}", {"enabled": False}), 200, "disable route")
        check(r.json()["route"]["enabled"] is False, "route disable failed")
        r = expect(srv.api("PATCH", f"/api/v1/routes/{route_main['id']}", {"enabled": True}), 200, "enable route")
        check(r.json()["route"]["enabled"] is True, "route enable failed")
        # filter preview fixtures
        r = expect(srv.api("POST", "/api/v1/endpoints",
                           {"name": "Filter endpoint", "verification_preset": "none", "slug": "e2e-filter"}), 201,
                    "create filter endpoint")
        ep_filter = r.json()["endpoint"]; remember_id(ep_filter["id"]); remember_slug("e2e-filter")
        e1 = expect(srv.req("POST", "/e2e-filter/foo?branch=main&x=1", raw_body=json.dumps(
            {"action": "opened", "nested": {"n": 3, "ok": True}, "tag": "alpha", "needle": "contentneedle"}).encode(),
            headers={"Content-Type": JSON_CT, "X-Event": "push", "X-Search": "headerneedle"}),
            202, "filter event 1").json()["id"]
        e2 = expect(srv.req("GET", "/e2e-filter/bar?branch=dev", raw_body=b"hello world",
                            headers={"Content-Type": "text/plain", "X-Event": "issues"}),
                   202, "filter event 2 (GET)").json()["id"]
        e3 = expect(srv.req("POST", "/e2e-filter/foo?x=2", raw_body=b'{"action":"closed","nested":{"n":5}}',
                            headers={"Content-Type": JSON_CT, "X-Other": "yes"}),
                   202, "filter event 3").json()["id"]
        state["filter_events"] = {"e1": e1, "e2": e2, "e3": e3}
        f_match = {"match": "all", "conditions": [
            {"field": "method", "op": "equals", "value": "POST"},
            {"field": "header", "name": "X-Event", "op": "equals", "value": "push"},
            {"field": "query", "name": "branch", "op": "equals", "value": "main"},
            {"field": "body", "name": "action", "op": "contains", "value": "open"},
            {"field": "body", "name": "nested.n", "op": "equals", "value": "3"},
            {"field": "body", "name": "nested.ok", "op": "equals", "value": "true"},
            {"field": "path", "op": "starts_with", "value": "/e2e-filter"},
        ]}
        r = expect(srv.api("POST", "/api/v1/filters/preview",
                           {"endpoint_id": ep_filter["id"], "filter": f_match, "limit": 5}), 200, "filter preview all")
        pv = r.json()
        check(pv["matched"] == 1 and pv["unmatched"] == 2 and len(pv["samples"]) == 1 and pv["samples"][0]["id"] == e1,
              f"filter preview all wrong: {pv!r}")
        r = expect(srv.api("POST", "/api/v1/filters/preview",
                           {"endpoint_id": ep_filter["id"], "limit": 1,
                            "filter": {"match": "any", "conditions": [
                                {"field": "header", "name": "X-Missing", "op": "exists"},
                                {"field": "query", "name": "branch", "op": "equals", "value": "dev"},
                            ]}}), 200, "filter preview any")
        pv = r.json()
        check(pv["matched"] == 1 and pv["unmatched"] == 2 and pv["samples"][0]["id"] == e2, f"preview any wrong: {pv!r}")
        r = expect(srv.api("POST", "/api/v1/filters/preview",
                           {"endpoint_id": ep_filter["id"],
                            "filter": {"match": "all", "conditions": [
                                {"field": "header", "name": "X-Other", "op": "does_not_exist"}]}}), 200,
                   "filter preview does_not_exist")
        check(r.json()["matched"] == 2 and r.json()["unmatched"] == 1, f"preview does_not_exist wrong: {r.json()!r}")
        r = expect(srv.api("POST", "/api/v1/filters/preview",
                           {"endpoint_id": ep_filter["id"],
                            "filter": {"match": "all", "conditions": [
                                {"field": "header", "name": "X-Event", "op": "does_not_equal", "value": "issues"}]}}),
                   200, "filter preview does_not_equal")
        check(r.json()["matched"] == 1 and r.json()["unmatched"] == 2, f"preview does_not_equal wrong: {r.json()!r}")
        r = expect(srv.api("POST", "/api/v1/filters/preview",
                           {"endpoint_id": ep_filter["id"],
                            "filter": {"match": "all", "conditions": [
                                {"field": "body", "name": "action", "op": "exists"}]}}), 200, "filter preview body exists")
        check(r.json()["matched"] == 2 and r.json()["unmatched"] == 1, f"preview body exists wrong: {r.json()!r}")
        expect_error(srv.api("POST", "/api/v1/filters/preview",
                             {"endpoint_id": ep_filter["id"], "filter": {"match": "bad", "conditions": []}}),
                     400, "invalid_filter", "preview invalid filter")
        expect_error(srv.api("POST", "/api/v1/filters/preview", raw_body=b"{"),
                     400, "bad_request", "preview malformed JSON")

        # filtered route + envelope transform
        r = expect(srv.api("POST", "/api/v1/routes",
                           {"endpoint_id": ep_filter["id"], "name": "Only pushes",
                            "filter": {"match": "all", "conditions": [
                                {"field": "header", "name": "X-Event", "op": "equals", "value": "push"}]},
                            "destination_ids": [dst_ok["id"]]}), 201, "filtered route")
        route_filter = r.json()["route"]; remember_id(route_filter["id"])
        r = expect(srv.req("POST", "/e2e-filter/foo",
                           raw_body=b'{"kind":"matching-push"}',
                           headers={"Content-Type": JSON_CT, "X-Event": "push"}), 202, "ingest matching filter")
        push_ev = r.json()["id"]
        r = expect(srv.req("POST", "/e2e-filter/foo",
                           raw_body=b'{"kind":"nonmatching-push"}',
                           headers={"Content-Type": JSON_CT, "X-Event": "issues"}), 202, "ingest nonmatching filter")
        nonmatch_ev = r.json()["id"]
        wait_for(lambda: len(expect(srv.req("GET", f"/api/v1/events/{push_ev}"), 200, "push event").json()["deliveries"]) == 1,
                 label="matching event delivery")
        d = wait_for(lambda: next((x for x in expect(srv.req("GET", f"/api/v1/events/{push_ev}"), 200, "push event").json()["deliveries"] if x["status"] == "delivered"), None),
                     label="matching delivery delivered")
        check(d["destination_id"] == dst_ok["id"], "mixture delivery destination wrong")
        r = expect(srv.req("GET", f"/api/v1/events/{nonmatch_ev}"), 200, "nonmatching event")
        check(r.json()["deliveries"] == [], "nonmatching event created a delivery")
        check(r.json()["event"]["delivery_count"] == 0, "nonmatching event delivery_count nonzero")

        r = expect(srv.api("POST", "/api/v1/endpoints",
                           {"name": "Envelope endpoint", "verification_preset": "none", "slug": "e2e-envelope"}),
                   201, "create envelope endpoint")
        ep_env = r.json()["endpoint"]; remember_id(ep_env["id"]); remember_slug("e2e-envelope")
        r = expect(srv.api("POST", "/api/v1/routes",
                           {"endpoint_id": ep_env["id"], "name": "Envelope route", "transform": "envelope",
                            "destination_ids": [dst_ok["id"]]}), 201, "create envelope route")
        route_env = r.json()["route"]; remember_id(route_env["id"])
        r = expect(srv.req("POST", "/e2e-envelope/sub?z=9",
                           raw_body=b'{"raw":1}',
                           headers={"Content-Type": "application/json", "X-Env": "yes"}), 202, "ingest envelope event")
        env_ev = r.json()["id"]
        env_delivery = wait_for(lambda: next((x for x in expect(srv.req("GET", f"/api/v1/events/{env_ev}"), 200, "env event").json()["deliveries"] if x["status"] == "delivered"), None),
                                label="envelope delivery delivered")
        rec = mock.last("/ok")
        env_body = json.loads(rec["body"].decode())
        check(env_body["id"] == env_ev and env_body["endpoint"]["id"] == ep_env["id"] and
              env_body["endpoint"]["slug"] == "e2e-envelope", f"envelope identity wrong: {env_body!r}")
        check(env_body["path"] == "/e2e-envelope/sub" and env_body["query"] == "z=9" and
              env_body["method"] == "POST" and env_body["body_encoding"] == "utf8" and
              env_body["body_text"] == '{"raw":1}', f"envelope body fields wrong: {env_body!r}")
        check(env_body["signature"]["state"] == "unverified" and env_body["signature"]["preset"] == "none",
              "envelope signature metadata wrong")
        check(rec["headers"].get("content-type") == "application/json", "envelope content-type wrong")
        # verify outbound signature on envelope body with destination secret
        ts_h = rec["headers"].get("x-posthook-timestamp")
        sig_h = rec["headers"].get("x-posthook-signature")
        expected_sig = "sha256=" + hmac.new(b"dst-secret-1234", ts_h.encode() + b"." + rec["body"], hashlib.sha256).hexdigest()
        check(sig_h == expected_sig, "outbound envelope signature mismatch")

        # ---------------------------------------------------------------- events
        section("events ingest, signatures, metadata, idempotency, search, detail, body, replay")
        # unknown ingress and method support
        expect_error(srv.req("POST", "/totally-unknown-slug-xyz", json_body={}), 404, "not_found", "unknown ingress")
        r = expect(srv.req("PUT", "/e2e-renamed?put=1", raw_body=b"put-body",
                           headers={"Content-Type": "text/plain"}), 202, "PUT ingress")
        put_ev = r.json()["id"]
        d = expect(srv.req("GET", f"/api/v1/events/{put_ev}"), 200, "PUT event detail").json()["event"]
        check(d["method"] == "PUT" and d["query"] == "put=1" and d["content_type"] == "text/plain" and
              d["body_text"] == "put-body", f"PUT event fields wrong: {d!r}")
        r = expect(srv.req("DELETE", "/e2e-renamed", raw_body=b""), 202, "DELETE ingress with empty body")
        del_ev = r.json()["id"]
        d = expect(srv.req("GET", f"/api/v1/events/{del_ev}"), 200, "DELETE event detail").json()["event"]
        check(d["method"] == "DELETE" and d["body_size"] == 0 and d["body_text"] == "",
              f"DELETE empty event wrong: {d!r}")

        # GitHub preset metadata + signatures + idempotency
        r = expect(srv.api("POST", "/api/v1/endpoints",
                           {"name": "GitHub endpoint", "verification_preset": "github", "slug": "e2e-github",
                            "secret": "github-secret-123"}), 201, "create github endpoint")
        ep_gh = r.json()["endpoint"]; remember_id(ep_gh["id"]); remember_slug("e2e-github")
        state["secrets"].add("github-secret-123")
        gh_body = b'{"ref":"refs/heads/main"}'
        ts = int(time.time())
        expect_error(srv.req("POST", "/e2e-github", raw_body=gh_body,
                             headers={"Content-Type": JSON_CT, "X-GitHub-Event": "push",
                                      "X-GitHub-Delivery": "gh-deliv-1"}),
                     401, "invalid_signature", "github missing signature")
        r = srv.req("POST", "/e2e-github", raw_body=gh_body,
                    headers={"Content-Type": JSON_CT, "X-GitHub-Event": "push",
                             "X-GitHub-Delivery": "gh-deliv-1", **sign_github("github-secret-123", gh_body)})
        expect(r, 202, "github signed ingest")
        gh1 = r.json()["id"]
        d = expect(srv.req("GET", f"/api/v1/events/{gh1}"), 200, "github event detail").json()["event"]
        check(d["signature_state"] == "verified" and d["signature_preset"] == "github", "github verification wrong")
        check(d["event_type"] == "push" and d["external_id"] == "gh-deliv-1", f"github metadata wrong: {d!r}")
        check(d["idempotency_kind"] == "provider" and d["idempotency_key"] == "gh-deliv-1", "github idempotency metadata wrong")
        # duplicate same delivery id + different event type header
        r = srv.req("POST", "/e2e-github", raw_body=b'{"ref":"changed"}',
                    headers={"Content-Type": JSON_CT, "X-GitHub-Event": "issues",
                             "X-GitHub-Delivery": "gh-deliv-1", **sign_github("github-secret-123", b'{"ref":"changed"}')})
        expect(r, 202, "github duplicate ingest")
        check(r.json()["id"] == gh1, "github duplicate returned new event id")
        d = expect(srv.req("GET", f"/api/v1/events/{gh1}"), 200, "github duplicate detail").json()["event"]
        check(d["duplicate_count"] == 1 and d["last_duplicate_at_ms"] is not None, "github duplicate count not incremented")
        check(d["body_text"] == gh_body.decode() and d["event_type"] == "push", "github duplicate overwrote stored event")
        # second delivery id
        r = srv.req("POST", "/e2e-github", raw_body=b'{"ref":"other"}',
                    headers={"Content-Type": JSON_CT, "X-GitHub-Event": "issues",
                             "X-GitHub-Delivery": "gh-deliv-2", **sign_github("github-secret-123", b'{"ref":"other"}')})
        expect(r, 202, "github distinct delivery ingest")
        gh2 = r.json()["id"]
        check(gh2 != gh1, "distinct github delivery deduped")
        # GitHub lenient metadata extraction without signature
        r = expect(srv.api("POST", "/api/v1/endpoints",
                           {"name": "GitHub lenient", "verification_preset": "github", "slug": "e2e-github-lenient",
                            "reject_invalid": False}), 201, "create github lenient")
        ep_ghl = r.json()["endpoint"]; remember_id(ep_ghl["id"]); remember_slug("e2e-github-lenient")
        state["secrets"].add(r.json()["secret"])
        r = expect(srv.req("POST", "/e2e-github-lenient", raw_body=b'{"x":1}',
                           headers={"Content-Type": JSON_CT, "X-GitHub-Event": "ping",
                                    "X-GitHub-Delivery": "gh-lenient-1"}), 202, "github lenient ingest")
        d = expect(srv.req("GET", f"/api/v1/events/{r.json()['id']}"), 200, "github lenient detail").json()["event"]
        check(d["signature_state"] == "invalid" and d["event_type"] == "ping" and d["external_id"] == "gh-lenient-1",
              f"github lenient metadata wrong: {d!r}")

        # Stripe preset
        r = expect(srv.api("POST", "/api/v1/endpoints",
                           {"name": "Stripe endpoint", "verification_preset": "stripe", "slug": "e2e-stripe",
                            "secret": "stripe-secret-123"}), 201, "create stripe endpoint")
        ep_st = r.json()["endpoint"]; remember_id(ep_st["id"]); remember_slug("e2e-stripe")
        state["secrets"].add("stripe-secret-123")
        st_body = b'{"id":"evt_stripe_1","type":"invoice.paid","data":{"object":{"id":"in_1"}}}'
        ts = int(time.time())
        expect_error(srv.req("POST", "/e2e-stripe", raw_body=st_body,
                             headers={"Content-Type": JSON_CT, "Stripe-Signature": f"t={ts},v1={'0'*64}"}),
                     401, "invalid_signature", "stripe wrong signature")
        old = int(time.time()) - 10000
        expect_error(srv.req("POST", "/e2e-stripe", raw_body=st_body,
                             headers={"Content-Type": JSON_CT, **sign_stripe("stripe-secret-123", old, st_body)}),
                     401, "invalid_signature", "stripe expired signature")
        r = srv.req("POST", "/e2e-stripe", raw_body=st_body,
                    headers={"Content-Type": JSON_CT, **sign_stripe("stripe-secret-123", ts, st_body)})
        expect(r, 202, "stripe signed ingest")
        st1 = r.json()["id"]
        d = expect(srv.req("GET", f"/api/v1/events/{st1}"), 200, "stripe detail").json()["event"]
        check(d["signature_state"] == "verified" and d["signature_preset"] == "stripe", "stripe verification wrong")
        check(d["event_type"] == "invoice.paid" and d["external_id"] == "evt_stripe_1", f"stripe metadata wrong: {d!r}")
        check(d["idempotency_kind"] == "provider" and d["idempotency_key"] == "evt_stripe_1", "stripe idempotency wrong")
        r = srv.req("POST", "/e2e-stripe", raw_body=b'{"id":"evt_stripe_1","type":"invoice.paid"}',
                    headers={"Content-Type": JSON_CT, **sign_stripe("stripe-secret-123", ts, b'{"id":"evt_stripe_1","type":"invoice.paid"}')})
        expect(r, 202, "stripe duplicate")
        check(r.json()["id"] == st1, "stripe duplicate created new event")
        # stripe malformed JSON body accepted without metadata
        bad_st = b'not-json'
        r = srv.req("POST", "/e2e-stripe", raw_body=bad_st,
                    headers={"Content-Type": JSON_CT, **sign_stripe("stripe-secret-123", ts, bad_st)})
        expect(r, 202, "stripe non-JSON body accepted")
        d = expect(srv.req("GET", f"/api/v1/events/{r.json()['id']}"), 200, "stripe non-json detail").json()["event"]
        check(d["event_type"] == "" and d["external_id"] is None, "stripe non-json metadata should be empty")

        # idempotency headers
        r = expect(srv.req("POST", "/e2e-renamed", raw_body=b'{"idem":1}',
                           headers={"Content-Type": JSON_CT, "Idempotency-Key": "idem-key-1"}), 202,
                   "idempotency key first")
        idem1 = r.json()["id"]
        r = expect(srv.req("POST", "/e2e-renamed", raw_body=b'{"idem":2}',
                           headers={"Content-Type": JSON_CT, "Idempotency-Key": "idem-key-1"}), 202,
                   "idempotency key duplicate")
        check(r.json()["id"] == idem1, "Idempotency-Key duplicate returned new event")
        d = expect(srv.req("GET", f"/api/v1/events/{idem1}"), 200, "idem detail").json()["event"]
        check(d["idempotency_kind"] == "header" and d["idempotency_key"] == "idem-key-1" and
              d["duplicate_count"] == 1 and d["body_text"] == '{"idem":1}', f"idempotency detail wrong: {d!r}")
        r = expect(srv.req("POST", "/e2e-renamed", raw_body=b'{"idem":3}',
                           headers={"Content-Type": JSON_CT, "X-Posthook-Idempotency-Key": "idem-key-2"}), 202,
                   "x-posthook idempotency key")
        d = expect(srv.req("GET", f"/api/v1/events/{r.json()['id']}"), 200, "idem2 detail").json()["event"]
        check(d["idempotency_kind"] == "header" and d["idempotency_key"] == "idem-key-2", "X-Posthook-Idempotency-Key wrong")
        # same header key on another endpoint creates separate event
        r = expect(srv.req("POST", "/e2e-flow", raw_body=b'{"other":1}',
                           headers={"Content-Type": JSON_CT, "Idempotency-Key": "idem-key-1"}), 202,
                   "idempotency key different endpoint")
        check(r.json()["id"] != idem1, "idempotency key leaked across endpoints")
        # no key: identical bodies create distinct events
        b_dup = b'{"same":true}'
        a1 = expect(srv.req("POST", "/e2e-renamed", raw_body=b_dup, headers={"Content-Type": JSON_CT}), 202, "dup body 1").json()["id"]
        a2 = expect(srv.req("POST", "/e2e-renamed", raw_body=b_dup, headers={"Content-Type": JSON_CT}), 202, "dup body 2").json()["id"]
        check(a1 != a2, "identical body without idempotency key was deduped")
        d = expect(srv.req("GET", f"/api/v1/events/{a1}"), 200, "none idem detail").json()["event"]
        check(d["idempotency_kind"] == "none" and d["idempotency_key"] == f"none:{a1}", "none idempotency metadata wrong")

        # event search/filter
        r = expect(srv.req("GET", f"/api/v1/events?endpoint_id={ep_filter['id']}&q=contentneedle"), 200, "search body")
        check([e["id"] for e in r.json()["data"]] == [e1], f"body search wrong: {r.json()!r}")
        r = expect(srv.req("GET", f"/api/v1/events?endpoint_id={ep_filter['id']}&q=headerneedle"), 200, "search header")
        check([e["id"] for e in r.json()["data"]] == [e1], f"header search wrong: {r.json()!r}")
        r = expect(srv.req("GET", f"/api/v1/events?endpoint_id={ep_filter['id']}&q=branch%3Ddev"), 200, "search query")
        check([e["id"] for e in r.json()["data"]] == [e2], f"query search wrong: {r.json()!r}")
        r = expect(srv.req("GET", f"/api/v1/events?q={e1}"), 200, "search event id")
        check(any(e["id"] == e1 for e in r.json()["data"]), "id search did not match")
        r = expect(srv.req("GET", "/api/v1/events?q=gh-deliv-2"), 200, "search external_id")
        check([e["id"] for e in r.json()["data"]] == [gh2], f"external_id search wrong: {r.json()!r}")
        r = expect(srv.req("GET", "/api/v1/events?q=/e2e-filter/bar"), 200, "search path")
        check([e["id"] for e in r.json()["data"]] == [e2], f"path search wrong: {r.json()!r}")
        r = expect(srv.req("GET", "/api/v1/events?q=invoice.paid"), 200, "search event_type")
        check([e["id"] for e in r.json()["data"]] == [st1], f"event_type search wrong: {r.json()!r}")
        # literal % and _ search
        r = expect(srv.api("POST", "/api/v1/endpoints",
                           {"name": "Search symbols", "verification_preset": "none", "slug": "e2e-symbols"}),
                   201, "create symbols endpoint")
        ep_sym = r.json()["endpoint"]; remember_id(ep_sym["id"]); remember_slug("e2e-symbols")
        sym1 = expect(srv.req("POST", "/e2e-symbols", raw_body=b'literal 100%_done_here', headers={"Content-Type": "text/plain"}), 202, "symbol event 1").json()["id"]
        sym2 = expect(srv.req("POST", "/e2e-symbols", raw_body=b'plain needle', headers={"Content-Type": "text/plain"}), 202, "symbol event 2").json()["id"]
        for term, expected in [("100%25_done", [sym1]), ("%25", [sym1]), ("_needle", []), ("needle", [sym2])]:
            r = expect(srv.req("GET", f"/api/v1/events?endpoint_id={ep_sym['id']}&q={term}"), 200, f"search literal {term}")
            got = [e["id"] for e in r.json()["data"]]
            check(got == expected, f"literal search {term!r} expected {expected}, got {got}")
        r = expect(srv.req("GET", "/api/v1/events?q=" + "a" * 256), 200, "256-byte search term")
        expect_error(srv.req("GET", "/api/v1/events?q=" + "a" * 257), 400, "invalid_filter", "257-byte search term")
        # event_type / method / signature_state filters
        r = expect(srv.req("GET", "/api/v1/events?event_type=push"), 200, "filter event_type push")
        check([e["id"] for e in r.json()["data"]] == [gh1], f"event_type filter wrong: {r.json()!r}")
        r = expect(srv.req("GET", "/api/v1/events?event_type=pus"), 200, "filter event_type partial")
        check(r.json()["data"] == [], "event_type should be exact match")
        r = expect(srv.req("GET", f"/api/v1/events?endpoint_id={ep_gh['id']}&event_type=issues"), 200, "combined type filter")
        check([e["id"] for e in r.json()["data"]] == [gh2], f"combined endpoint/type filter wrong: {r.json()!r}")
        r = expect(srv.req("GET", f"/api/v1/events?endpoint_id={ep_filter['id']}&method=get"), 200, "method lowercase filter")
        got = [e["id"] for e in r.json()["data"]]
        check(got == [e2], f"method filter expected only GET event, got {got}")
        r = expect(srv.req("GET", f"/api/v1/events?endpoint_id={ep_sec['id']}&signature_state=verified"), 200, "signature filter verified")
        check(len(r.json()["data"]) >= 1 and all(e["signature_state"] == "verified" for e in r.json()["data"]),
              "signature_state verified filter wrong")
        r = expect(srv.req("GET", f"/api/v1/events?endpoint_id={ep_len['id']}&signature_state=invalid"), 200, "signature filter invalid")
        check(len(r.json()["data"]) == 2 and all(e["signature_state"] == "invalid" for e in r.json()["data"]),
              "signature_state invalid filter wrong")
        r = expect(srv.req("GET", f"/api/v1/events?endpoint_id={ep_none['id']}&signature_state=unverified"), 200, "signature filter unverified")
        check(all(e["signature_state"] == "unverified" for e in r.json()["data"]), "unverified filter wrong")
        # time filters inclusive
        ev_t = expect(srv.req("GET", f"/api/v1/events/{e1}"), 200, "time fixture event").json()["event"]
        t_ms = ev_t["received_at_ms"]
        r = expect(srv.req("GET", f"/api/v1/events?endpoint_id={ep_filter['id']}&from_ms={t_ms}&to_ms={t_ms}"), 200, "inclusive time range")
        check(e1 in [e["id"] for e in r.json()["data"]], "inclusive time range missed event")
        r = expect(srv.req("GET", f"/api/v1/events?endpoint_id={ep_filter['id']}&from_ms={t_ms + 1}&to_ms={t_ms + 1}"), 200, "exclusive time range")
        check(r.json()["data"] == [], "time range unexpectedly matched")
        r = expect(srv.req("GET", f"/api/v1/events?endpoint_id={ep_filter['id']}&to_ms={t_ms - 1}"), 200, "upper bound before event")
        check(r.json()["data"] == [], "upper bound included later event")
        for q in ("from_ms=abc", "to_ms=abc", "from_ms=200&to_ms=100"):
            expect_error(srv.req("GET", f"/api/v1/events?{q}"), 400, "invalid_filter", f"invalid event time filter {q}")

        # pagination
        r = expect(srv.api("POST", "/api/v1/endpoints",
                           {"name": "Pagination", "verification_preset": "none", "slug": "e2e-page"}), 201,
                    "create pagination endpoint")
        ep_page = r.json()["endpoint"]; remember_id(ep_page["id"]); remember_slug("e2e-page")
        page_ids = []
        for i in range(5):
            r = expect(srv.req("POST", "/e2e-page", json_body={"page": i}), 202, "pagination ingest")
            page_ids.append(r.json()["id"])
        collected = []; cursor = None; pages = 0
        while True:
            path = f"/api/v1/events?endpoint_id={ep_page['id']}&limit=2"
            if cursor:
                path += f"&cursor={urllib.parse.quote(cursor)}"
            r = expect(srv.req("GET", path), 200, "pagination request")
            data = r.json()
            collected.extend(e["id"] for e in data["data"])
            pages += 1
            check(pages < 10, "pagination did not terminate")
            if data["next_cursor"] is None:
                break
            cursor = data["next_cursor"]
        check(len(collected) == 5 and set(collected) == set(page_ids), f"pagination collected {collected!r}")
        # limit=0 defaults to 50; huge limit clamps
        expect(srv.req("GET", "/api/v1/events?limit=0"), 200, "limit zero")
        expect(srv.req("GET", "/api/v1/events?limit=9999"), 200, "limit clamp")
        expect(srv.req("GET", "/api/v1/events?limit=bad&cursor=bad"), 200, "bad limit/cursor fallback")

        # event detail/body binary
        bin_data = b"\x00\xff\xfehello\x80"
        r = expect(srv.req("POST", "/e2e-renamed", raw_body=bin_data,
                           headers={"Content-Type": "application/octet-stream", "X-Bin": "yes"}), 202,
                   "binary ingest")
        bin_ev = r.json()["id"]
        d = expect(srv.req("GET", f"/api/v1/events/{bin_ev}"), 200, "binary event detail").json()["event"]
        check(d["body_encoding"] == "base64" and d["body_text"] is None and
              base64.b64decode(d["body_base64"]) == bin_data, f"binary detail wrong: {d!r}")
        check(d["body_sha256"] == hashlib.sha256(bin_data).hexdigest(), "body sha256 wrong")
        hdrs = {k.lower(): v for k, v in d["headers"]}
        check(hdrs.get("x-bin") == "yes", f"stored headers missing x-bin: {d['headers']!r}")
        r = expect(srv.req("GET", f"/api/v1/events/{bin_ev}/body"), 200, "raw body endpoint")
        check(r.body == bin_data, "raw body bytes mismatch")
        check(r.header("content-type") == "application/octet-stream", f"raw body content-type {r.header('content-type')!r}")
        check(r.header("x-posthook-event") == bin_ev, "raw body event header wrong")
        check(r.header("x-posthook-body-sha256") == d["body_sha256"], "raw body sha header wrong")
        check("attachment" in r.header("content-disposition", ""), "raw body content-disposition wrong")
        check(r.header("cache-control") == "no-store", "raw body cache-control wrong")
        expect_error(srv.req("GET", "/api/v1/events/evt_missing"), 404, "not_found", "missing event")
        expect_error(srv.req("GET", "/api/v1/events/evt_missing/body"), 404, "not_found", "missing event body")
        r = srv.req("GET", "/api/v1/events/..%2F..%2Fsettings")
        check(r.status in (400, 404), f"traversal event id: expected 400/404, got {r.status}: {r.text[:200]!r}")

        # replay behavior with paused destination
        r = expect(srv.api("POST", "/api/v1/destinations",
                           {"name": "Paused dest", "url": mock.url("/ok"), "ssrf_policy": "private",
                            "allow_http": True, "paused": True}), 201, "create paused destination")
        dst_paused = r.json()["destination"]; remember_id(dst_paused["id"]); state["secrets"].add(r.json()["signing_secret"])
        r = expect(srv.api("POST", "/api/v1/endpoints",
                           {"name": "Replay endpoint", "verification_preset": "none", "slug": "e2e-replay"}),
                   201, "create replay endpoint")
        ep_replay = r.json()["endpoint"]; remember_id(ep_replay["id"]); remember_slug("e2e-replay")
        r = expect(srv.api("POST", "/api/v1/routes",
                           {"endpoint_id": ep_replay["id"], "name": "Replay route",
                            "destination_ids": [dst_paused["id"]]}), 201, "create replay route")
        route_replay = r.json()["route"]; remember_id(route_replay["id"])
        r = expect(srv.req("POST", "/e2e-replay", json_body={"replay": "original"}), 202, "replay fixture event")
        replay_ev = r.json()["id"]
        d = expect(srv.req("GET", f"/api/v1/events/{replay_ev}"), 200, "replay event detail").json()
        check(len(d["deliveries"]) == 1 and d["deliveries"][0]["status"] == "queued" and
              d["deliveries"][0]["origin"] == "event", f"replay fixture deliveries wrong: {d['deliveries']!r}")
        r = expect(srv.api("POST", f"/api/v1/events/{replay_ev}/replay", {}), 200, "replay active duplicate skipped")
        check(r.json()["created"] == 0 and r.json()["skipped"] == 1 and r.json()["delivery_ids"] == [],
              f"replay skip active wrong: {r.json()!r}")
        r = expect(srv.api("POST", f"/api/v1/events/{replay_ev}/replay", {"allow_active_duplicates": True}), 200,
                   "replay allow active duplicates")
        check(r.json()["created"] == 1 and r.json()["skipped"] == 0 and len(r.json()["delivery_ids"]) == 1,
              f"replay allow active wrong: {r.json()!r}")
        replay_dlv = r.json()["delivery_ids"][0]
        d = expect(srv.req("GET", f"/api/v1/events/{replay_ev}"), 200, "replay event after duplicate").json()
        check(len(d["deliveries"]) == 2, "replay did not create second delivery")
        rd = next(x for x in d["deliveries"] if x["id"] == replay_dlv)
        check(rd["origin"] == "replay" and rd["status"] == "queued", f"replay delivery origin/status wrong: {rd!r}")
        # replay with unrelated route_ids creates none
        r = expect(srv.api("POST", f"/api/v1/events/{replay_ev}/replay",
                           {"route_ids": [route_main["id"]], "allow_active_duplicates": True}), 200, "replay route filter")
        check(r.json()["created"] == 0 and r.json()["skipped"] == 0, f"replay route_ids wrong: {r.json()!r}")
        # replay unmatched route filter
        r = expect(srv.api("PATCH", f"/api/v1/routes/{route_replay['id']}",
                           {"filter": {"match": "all", "conditions": [
                               {"field": "header", "name": "X-Never", "op": "equals", "value": "yes"}]}}),
                   200, "patch replay route filter")
        r = expect(srv.api("POST", f"/api/v1/events/{replay_ev}/replay", {"allow_active_duplicates": True}), 200,
                   "replay unmatched filter")
        check(r.json()["created"] == 0 and r.json()["skipped"] == 0, f"replay unmatched wrong: {r.json()!r}")
        # clearing the filter with explicit null makes the route match again
        r = expect(srv.api("PATCH", f"/api/v1/routes/{route_replay['id']}", {"filter": None}), 200,
                   "clear replay filter with null")
        check(r.json()["route"]["filter"] is None,
              f"filter:null did not clear route filter: {r.json()['route']['filter']!r}")
        r = expect(srv.api("POST", f"/api/v1/events/{replay_ev}/replay", {"allow_active_duplicates": True}), 200,
                   "replay after filter clear")
        check(r.json()["created"] == 1 and r.json()["skipped"] == 0,
              f"replay after filter clear wrong: {r.json()!r}")
        # setting a filter then omitting filter leaves it unchanged
        stored_filter = {"match": "all", "conditions": [
            {"field": "header", "name": "X-Keep", "op": "exists", "value": ""}]}
        r = expect(srv.api("PATCH", f"/api/v1/routes/{route_replay['id']}", {"filter": stored_filter}), 200,
                   "set replay filter for omission test")
        check(r.json()["route"]["filter"] == stored_filter,
              f"filter patch response wrong: {r.json()['route']['filter']!r}")
        r = expect(srv.api("PATCH", f"/api/v1/routes/{route_replay['id']}", {"name": "Replay route renamed"}), 200,
                   "patch route without filter field")
        check(r.json()["route"]["filter"] == stored_filter and r.json()["route"]["name"] == "Replay route renamed",
              f"omitted filter changed existing filter: {r.json()['route']!r}")
        # invalid sibling field with filter:null must not apply any change
        expect_error(srv.api("PATCH", f"/api/v1/routes/{route_replay['id']}",
                             {"name": "Should Not Stick", "filter": None, "transform": "bad"}),
                     400, "invalid_transform", "route clear filter atomicity")
        rr = expect(srv.req("GET", f"/api/v1/routes/{route_replay['id']}"), 200, "route after failed clear").json()["route"]
        check(rr["filter"] == stored_filter and rr["name"] == "Replay route renamed",
              f"failed route patch partially applied: {rr!r}")
        r = expect(srv.api("PATCH", f"/api/v1/routes/{route_replay['id']}", {"filter": None}), 200,
                   "clear replay filter again")
        check(r.json()["route"]["filter"] is None, "second filter:null clear failed")
        # disabled route is not replayed
        r = expect(srv.api("PATCH", f"/api/v1/routes/{route_replay['id']}", {"enabled": False}), 200, "disable replay route")
        r = expect(srv.api("POST", f"/api/v1/events/{replay_ev}/replay", {"allow_active_duplicates": True}), 200,
                   "replay disabled route")
        check(r.json()["created"] == 0 and r.json()["skipped"] == 0, f"replay disabled route wrong: {r.json()!r}")
        r = expect(srv.api("PATCH", f"/api/v1/routes/{route_replay['id']}", {"enabled": True}), 200, "enable replay route")
        # bulk replay
        r = expect(srv.api("POST", "/api/v1/events/replay",
                           {"event_ids": [replay_ev], "allow_active_duplicates": True}), 200, "bulk replay allow")
        br = r.json()
        check(br["created"] == 1 and br["skipped"] == 0 and len(br["results"]) == 1 and
              br["results"][0]["event_id"] == replay_ev and br["results"][0]["created"] == 1,
              f"bulk replay wrong: {br!r}")
        r = expect(srv.api("POST", "/api/v1/events/replay", {"event_ids": [replay_ev]}), 200, "bulk replay skip active")
        check(r.json()["created"] == 0 and r.json()["skipped"] == 1, f"bulk replay skip wrong: {r.json()!r}")
        r = expect(srv.api("POST", "/api/v1/events/replay",
                           {"event_ids": [replay_ev, "evt_missing"], "allow_active_duplicates": True}), 200,
                   "bulk replay with missing")
        br = r.json()
        check(br["created"] == 1 and any(x["event_id"] == "evt_missing" and x["created"] == 0 and x["skipped"] == 0
                                         for x in br["results"]), f"bulk replay missing wrong: {br!r}")
        expect_error(srv.api("POST", "/api/v1/events/replay", {"event_ids": []}), 400, "bad_request", "bulk replay empty")
        expect_error(srv.api("POST", "/api/v1/events/replay", {"event_ids": ["x"] * 101}), 400, "too_many", "bulk replay too many")
        expect_error(srv.api("POST", "/api/v1/events/replay", raw_body=b"{"),
                     400, "bad_request", "bulk replay malformed")
        expect_error(srv.api("POST", "/api/v1/events/evt_missing/replay", {}), 404, "not_found", "replay missing event")

        # ---------------------------------------------------------------- deliveries / dead letters
        section("deliveries, retries, stop, dead letters, destination pause/delete, SSE delivery")
        # Main route on ep_flow uses dst_ok; success delivery + SSE frames
        sse2 = SseClient(port)
        sse2.wait_for("ready")
        r = expect(srv.req("POST", "/e2e-flow?flow=1",
                           json_body={"hello": "success-marker"}, headers={"X-Trace": "trace-1"}), 202,
                   "ingest success delivery")
        flow_ev = r.json()["id"]
        d = wait_for(lambda: next((x for x in expect(srv.req("GET", f"/api/v1/events/{flow_ev}"), 200, "flow event").json()["deliveries"] if x["status"] == "delivered"), None),
                     timeout=8, label="successful delivery")
        dlv_success = d["id"]
        detail = expect(srv.req("GET", f"/api/v1/deliveries/{dlv_success}"), 200, "delivery detail").json()
        dl = detail["delivery"]
        check(dl["status"] == "delivered" and dl["origin"] == "event" and dl["destination_id"] == dst_ok["id"] and
              dl["route_id"] == route_main["id"] and dl["attempts_total"] == 1 and
              dl["automatic_attempts_used"] == 1 and dl["max_attempts"] == initial_settings["max_attempts"] and
              dl["next_attempt_at_ms"] is None and dl["last_http_status"] == 200 and
              dl["last_error"] is None and dl["dead_reason"] is None, f"delivered summary wrong: {dl!r}")
        check(dl["event"]["id"] == flow_ev and dl["event"]["endpoint_slug"] == "e2e-flow" and
              dl["event"]["method"] == "POST" and dl["event"]["path"] == "/e2e-flow" and
              dl["event"]["signature_state"] == "unverified", f"delivery event brief wrong: {dl['event']!r}")
        check(len(detail["attempts"]) == 1, "delivered delivery should have one attempt")
        att = detail["attempts"][0]
        check(att["attempt_no"] == 1 and att["manual"] is False and att["state"] == "delivered" and
              att["http_status"] == 200 and att["error_code"] is None and att["error_message"] is None and
              att["request_body_bytes"] == len(b'{"hello": "success-marker"}') and
              isinstance(att["duration_ms"], int) and att["finished_at_ms"] is not None,
              f"attempt fields wrong: {att!r}")
        ev_detail = expect(srv.req("GET", f"/api/v1/events/{flow_ev}"), 200, "flow event detail").json()["event"]
        check(att["request_body_sha256"] == ev_detail["body_sha256"], "attempt request sha mismatch")
        req_headers = json.loads(att["request_headers_json"])
        rh = {k.lower(): v for k, v in req_headers}
        check(rh.get("authorization") == "[redacted]", f"attempt headers did not redact authorization: {req_headers!r}")
        check("topsecret" not in att["request_headers_json"], "attempt headers leaked secret")
        check(rh.get("x-posthook-event") == flow_ev and rh.get("x-posthook-delivery") == dlv_success and
              rh.get("x-posthook-attempt") == "1", f"attempt request headers missing posthook headers: {req_headers!r}")
        check(rh.get("content-type") == "application/json", "attempt request content-type wrong")
        check(att["response_body_text"] == '{"ok":true,"from":"mock"}', f"attempt response body wrong: {att['response_body_text']!r}")
        check(att["response_body_bytes"] == len(att["response_body_text"]) and att["response_truncated"] is False,
              "attempt response metadata wrong")
        check(att["response_headers_json"] is not None and "content-type" in att["response_headers_json"].lower(),
              "attempt response headers missing")
        rec = mock.last("/ok")
        check(rec["body"] == b'{"hello": "success-marker"}', f"delivered body mismatch: {rec['body']!r}")
        check(rec["headers"].get("x-custom") == "custom-val" and
              rec["headers"].get("authorization") == "Bearer topsecret", "destination extra headers not sent")
        check(rec["headers"].get("x-posthook-event") == flow_ev and
              rec["headers"].get("x-posthook-delivery") == dlv_success, "outbound PostHook headers missing")
        check(rec["headers"].get("x-posthook-signature", "").startswith("sha256="), "outbound signature missing")
        # SSE event.received + delivery.updated
        ev_frame = sse2.wait_for("event.received")
        check(json.loads(ev_frame["data"]).get("id") == flow_ev, "SSE event.received mismatch on flow")
        # read frames until delivery.updated with delivered status
        deadline = time.time() + 5
        got_dlv_frame = None
        while time.time() < deadline:
            fr = sse2.read_frame(timeout=max(0.1, deadline - time.time()))
            if fr["event"] == "delivery.updated":
                dd = json.loads(fr["data"])
                if dd.get("id") == dlv_success:
                    got_dlv_frame = dd
                    break
        check(got_dlv_frame is not None and got_dlv_frame.get("status") == "delivered" and
              got_dlv_frame.get("event_id") == flow_ev and got_dlv_frame.get("endpoint_id") == ep_flow["id"],
              f"SSE delivery.updated wrong: {got_dlv_frame!r}")
        sse2.close()

        # helper to create endpoint + route
        def make_route_ep(name, slug, dest_id, **route_extra):
            rr = expect(srv.api("POST", "/api/v1/endpoints",
                                {"name": name, "verification_preset": "none", "slug": slug}), 201, f"create {slug}")
            ep = rr.json()["endpoint"]; remember_id(ep["id"]); remember_slug(slug)
            rp = {"endpoint_id": ep["id"], "destination_ids": [dest_id]}
            rp.update(route_extra)
            rr = expect(srv.api("POST", "/api/v1/routes", rp), 201, f"create route for {slug}")
            return ep, rr.json()["route"]

        # permanent failure
        ep_perm, route_perm = make_route_ep("Permanent", "e2e-perm", dst_fail["id"])
        # dst_fail returns 500 (retryable); create /permanent destination for 400
        r = expect(srv.api("POST", "/api/v1/destinations",
                           {"name": "Mock Permanent", "url": mock.url("/permanent"), "ssrf_policy": "private",
                            "allow_http": True}), 201, "create permanent destination")
        dst_perm = r.json()["destination"]; remember_id(dst_perm["id"]); state["secrets"].add(r.json()["signing_secret"])
        r = expect(srv.api("POST", "/api/v1/endpoints",
                           {"name": "Permanent endpoint", "verification_preset": "none", "slug": "e2e-permanent"}),
                   201, "create permanent endpoint")
        ep_permf = r.json()["endpoint"]; remember_id(ep_permf["id"]); remember_slug("e2e-permanent")
        route_permf = expect(srv.api("POST", "/api/v1/routes",
                                     {"endpoint_id": ep_permf["id"], "destination_ids": [dst_perm["id"]]}),
                             201, "create permanent route").json()["route"]
        ev_perm = expect(srv.req("POST", "/e2e-permanent", json_body={"perm": True}), 202, "ingest permanent").json()["id"]
        dl_perm = wait_for(lambda: next((x for x in expect(srv.req("GET", f"/api/v1/events/{ev_perm}"), 200, "perm event").json()["deliveries"] if x["status"] == "dead"), None),
                           timeout=5, label="permanent failure dead")
        check(dl_perm["dead_reason"] == "permanent_failure" and dl_perm["last_http_status"] == 400 and
              dl_perm["attempts_total"] == 1 and dl_perm["automatic_attempts_used"] == 1,
              f"permanent failure delivery wrong: {dl_perm!r}")
        pd = expect(srv.req("GET", f"/api/v1/deliveries/{dl_perm['id']}"), 200, "permanent delivery detail").json()
        check(len(pd["attempts"]) == 1 and pd["attempts"][0]["state"] == "permanent_failure" and
              pd["attempts"][0]["http_status"] == 400 and pd["attempts"][0]["error_code"] == "http_400",
              f"permanent attempt wrong: {pd['attempts']!r}")

        # retry-after retrying state + stop + manual retry
        r = expect(srv.api("POST", "/api/v1/destinations",
                           {"name": "Mock RetryAfter", "url": mock.url("/retryafter"), "ssrf_policy": "private",
                            "allow_http": True}), 201, "create retryafter destination")
        dst_ra = r.json()["destination"]; remember_id(dst_ra["id"]); state["secrets"].add(r.json()["signing_secret"])
        r = expect(srv.api("PATCH", "/api/v1/settings",
                           {"max_attempts": 3, "base_delay_ms": 1000, "honor_retry_after": True}), 200,
                   "patch delivery retry settings")
        ep_ra, route_ra = make_route_ep("RetryAfter", "e2e-retryafter", dst_ra["id"])
        ev_ra = expect(srv.req("POST", "/e2e-retryafter", json_body={"ra": 1}), 202, "ingest retryafter").json()["id"]
        dl_ra = wait_for(lambda: next((x for x in expect(srv.req("GET", f"/api/v1/events/{ev_ra}"), 200, "ra event").json()["deliveries"] if x["status"] == "retrying"), None),
                         timeout=5, label="retrying delivery")
        check(dl_ra["attempts_total"] == 1 and dl_ra["automatic_attempts_used"] == 1 and
              dl_ra["max_attempts"] == 3 and dl_ra["last_http_status"] == 503 and
              dl_ra["last_error"] == "HTTP 503" and dl_ra["dead_reason"] is None and
              dl_ra["next_attempt_at_ms"] is not None, f"retrying delivery wrong: {dl_ra!r}")
        delay = dl_ra["next_attempt_at_ms"] - dl_ra["updated_at_ms"]
        check(1000 <= delay <= 3000, f"Retry-After delay not honored: {delay} ms")
        rad = expect(srv.req("GET", f"/api/v1/deliveries/{dl_ra['id']}"), 200, "retrying detail").json()
        check(len(rad["attempts"]) == 1 and rad["attempts"][0]["state"] == "retryable_failure" and
              rad["attempts"][0]["http_status"] == 503, f"retrying attempt wrong: {rad['attempts']!r}")
        r = expect(srv.api("POST", f"/api/v1/deliveries/{dl_ra['id']}/stop"), 200, "stop retrying delivery")
        check(r.json()["delivery"]["status"] == "dead" and r.json()["delivery"]["dead_reason"] == "stopped_by_operator" and
              r.json()["delivery"]["next_attempt_at_ms"] is None, f"stopped delivery wrong: {r.json()!r}")
        # manual retry dead delivery -> attempt 2 does not consume automatic attempts
        expect(srv.api("POST", f"/api/v1/deliveries/{dl_ra['id']}/retry"), 200, "retry stopped delivery")
        def ra_attempts():
            dd = expect(srv.req("GET", f"/api/v1/deliveries/{dl_ra['id']}"), 200, "retry detail").json()
            return dd if len(dd["attempts"]) >= 2 and dd["attempts"][0]["finished_at_ms"] is not None else None
        rad2 = wait_for(ra_attempts, timeout=5, label="manual retry attempt")
        check(rad2["delivery"]["automatic_attempts_used"] == 1 and rad2["delivery"]["attempts_total"] == 2,
              f"manual retry changed automatic attempts: {rad2['delivery']!r}")
        a2 = rad2["attempts"][0]
        check(a2["attempt_no"] == 2 and a2["manual"] is True and a2["http_status"] == 503 and
              a2["state"] == "retryable_failure", f"manual retry attempt wrong: {a2!r}")
        check(rad2["delivery"]["status"] == "retrying", f"manual retry final status wrong: {rad2['delivery']['status']!r}")

        # retries exhausted dead (500)
        r = expect(srv.api("PATCH", "/api/v1/settings", {"max_attempts": 1, "base_delay_ms": 1000}), 200,
                   "settings max_attempts 1")
        ep_ex, route_ex = make_route_ep("Exhaust", "e2e-exhaust", dst_fail["id"])
        ev_ex = expect(srv.req("POST", "/e2e-exhaust", json_body={"fail": True}), 202, "ingest exhaust").json()["id"]
        dl_ex = wait_for(lambda: next((x for x in expect(srv.req("GET", f"/api/v1/events/{ev_ex}"), 200, "exhaust event").json()["deliveries"] if x["status"] == "dead"), None),
                         timeout=5, label="retries exhausted dead")
        check(dl_ex["dead_reason"] == "retries_exhausted" and dl_ex["last_http_status"] == 500 and
              dl_ex["attempts_total"] == 1 and dl_ex["automatic_attempts_used"] == 1 and
              dl_ex["max_attempts"] == 1, f"exhausted delivery wrong: {dl_ex!r}")
        exd = expect(srv.req("GET", f"/api/v1/deliveries/{dl_ex['id']}"), 200, "exhaust detail").json()
        check(len(exd["attempts"]) == 1 and exd["attempts"][0]["state"] == "retryable_failure" and
              exd["attempts"][0]["error_code"] == "http_500", f"exhaust attempt wrong: {exd['attempts']!r}")

        # slow attempting: retry 409, stop while attempting
        r = expect(srv.api("POST", "/api/v1/destinations",
                           {"name": "Mock Slow", "url": mock.url("/slow"), "ssrf_policy": "private",
                            "allow_http": True, "timeout_ms": 5000}), 201, "create slow destination")
        dst_slow = r.json()["destination"]; remember_id(dst_slow["id"]); state["secrets"].add(r.json()["signing_secret"])
        ep_slow, route_slow = make_route_ep("Slow", "e2e-slow", dst_slow["id"])
        ev_slow = expect(srv.req("POST", "/e2e-slow", json_body={"slow": True}), 202, "ingest slow").json()["id"]
        dl_slow = wait_for(lambda: next((x for x in expect(srv.req("GET", f"/api/v1/events/{ev_slow}"), 200, "slow event").json()["deliveries"] if x["status"] == "attempting"), None),
                           timeout=5, label="attempting delivery")
        expect_error(srv.api("POST", f"/api/v1/deliveries/{dl_slow['id']}/retry"), 409, "attempt_in_progress",
                     "retry attempting delivery")
        r = expect(srv.api("POST", f"/api/v1/deliveries/{dl_slow['id']}/stop"), 200, "stop attempting delivery")
        check(r.json()["delivery"]["status"] == "dead" and r.json()["delivery"]["dead_reason"] == "stopped_by_operator",
              f"stop attempting delivery wrong: {r.json()!r}")
        time.sleep(1.5)
        after_stop = expect(srv.req("GET", f"/api/v1/deliveries/{dl_slow['id']}"), 200, "slow after stop").json()
        check(after_stop["delivery"]["status"] == "dead" and
              after_stop["delivery"]["dead_reason"] == "stopped_by_operator",
              f"fenced completion overwrote stopped delivery: {after_stop['delivery']!r}")
        check(after_stop["attempts"][0]["state"] == "abandoned", f"stopped attempt state wrong: {after_stop['attempts']!r}")

        # bulk stop/retry, dead-letter retry/delete, paused destination resume
        r = expect(srv.api("POST", "/api/v1/destinations",
                           {"name": "Mock Bulk Paused", "url": mock.url("/ok"), "ssrf_policy": "private",
                            "allow_http": True, "paused": True}), 201, "create bulk paused destination")
        dst_bulk = r.json()["destination"]; remember_id(dst_bulk["id"]); state["secrets"].add(r.json()["signing_secret"])
        ep_bulk, route_bulk = make_route_ep("Bulk", "e2e-bulk", dst_bulk["id"])
        b1_ev = expect(srv.req("POST", "/e2e-bulk", json_body={"bulk": 1}), 202, "bulk event 1").json()["id"]
        b2_ev = expect(srv.req("POST", "/e2e-bulk", json_body={"bulk": 2}), 202, "bulk event 2").json()["id"]
        b_ids = []
        for evid in (b1_ev, b2_ev):
            dl = wait_for(lambda evid=evid: next((x for x in expect(srv.req("GET", f"/api/v1/events/{evid}"), 200, "bulk event").json()["deliveries"] if x["status"] == "queued"), None),
                          timeout=3, label="queued paused delivery")
            b_ids.append(dl["id"])
        time.sleep(0.3)
        still = expect(srv.req("GET", f"/api/v1/events/{b1_ev}"), 200, "bulk event after wait").json()["deliveries"]
        check(still[0]["status"] == "queued", "paused destination delivery was claimed")
        expect_error(srv.api("POST", "/api/v1/deliveries/stop", {"delivery_ids": []}), 400, "bad_request", "bulk stop empty")
        expect_error(srv.api("POST", "/api/v1/deliveries/stop", {"delivery_ids": ["x"] * 101}), 400, "too_many", "bulk stop too many")
        expect_error(srv.api("POST", "/api/v1/deliveries/retry", {"delivery_ids": []}), 400, "bad_request", "bulk retry empty")
        expect_error(srv.api("POST", "/api/v1/deliveries/retry", {"delivery_ids": ["x"] * 101}), 400, "too_many", "bulk retry too many")
        expect_error(srv.api("POST", "/api/v1/deliveries/stop", raw_body=b"{"),
                     400, "bad_request", "bulk stop malformed")
        r = expect(srv.api("POST", "/api/v1/deliveries/stop",
                           {"delivery_ids": [b_ids[0], b_ids[1], "dlv_missing"]}), 200, "bulk stop")
        bs = r.json()
        check(bs["updated"] == 2 and len(bs["results"]) == 3 and bs["results"][0]["ok"] and bs["results"][1]["ok"] and
              bs["results"][2]["ok"] is False and bs["results"][2]["error"] == "not_found", f"bulk stop wrong: {bs!r}")
        for bid in b_ids:
            dd = expect(srv.req("GET", f"/api/v1/deliveries/{bid}"), 200, "stopped bulk delivery").json()["delivery"]
            check(dd["status"] == "dead" and dd["dead_reason"] == "stopped_by_operator", "bulk stop did not mark dead")
        # retry one dead -> queued (paused dest)
        r = expect(srv.api("POST", "/api/v1/deliveries/retry",
                           {"delivery_ids": [b_ids[0], "dlv_missing"]}), 200, "bulk retry")
        br = r.json()
        check(br["updated"] == 1 and br["results"][0]["ok"] and br["results"][1]["ok"] is False and
              br["results"][1]["error"] == "not_found", f"bulk retry wrong: {br!r}")
        dd0 = expect(srv.req("GET", f"/api/v1/deliveries/{b_ids[0]}"), 200, "retried bulk delivery").json()["delivery"]
        check(dd0["status"] == "queued" and dd0["dead_reason"] is None, f"bulk retry did not requeue: {dd0!r}")
        # dead-letters retry alias on b_ids[1]
        r = expect(srv.api("POST", "/api/v1/dead-letters/retry", {"delivery_ids": [b_ids[1]]}), 200, "dead-letters retry")
        check(r.json()["updated"] == 1 and r.json()["results"][0]["ok"], f"dead-letters retry wrong: {r.json()!r}")
        # dead-letters delete: make b_ids[1] dead again, use permanent dead + non-dead b_ids[0]
        r = expect(srv.api("POST", f"/api/v1/deliveries/{b_ids[1]}/stop"), 200, "re-stop b1")
        dead_perm = dl_perm["id"]
        expect_error(srv.api("POST", "/api/v1/dead-letters/delete", {"delivery_ids": []}), 400, "bad_request", "dead delete empty")
        expect_error(srv.api("POST", "/api/v1/dead-letters/delete", {"delivery_ids": ["x"] * 101}),
                     400, "too_many", "dead delete too many")
        expect_error(srv.api("POST", "/api/v1/dead-letters/delete", raw_body=b"{"),
                     400, "bad_request", "dead delete malformed")
        r = expect(srv.api("POST", "/api/v1/dead-letters/delete",
                           {"delivery_ids": [dead_perm, b_ids[0], "dlv_missing"]}), 200, "dead-letters delete")
        dlres = r.json()
        check(dlres["deleted"] == 1 and len(dlres["results"]) == 3 and dlres["results"][0]["ok"] and
              dlres["results"][1]["ok"] is False and dlres["results"][1]["error"] == "not_dead" and
              dlres["results"][2]["ok"] is False and dlres["results"][2]["error"] == "not_found",
              f"dead-letters delete wrong: {dlres!r}")
        expect_error(srv.req("GET", f"/api/v1/deliveries/{dead_perm}"), 404, "not_found", "deleted dead letter")
        # resume destination delivers remaining queued deliveries
        r = expect(srv.api("POST", f"/api/v1/destinations/{dst_bulk['id']}/resume"), 200, "resume bulk dest")
        check(r.json()["destination"]["paused"] is False, "resume bulk dest failed")
        wait_for(lambda: expect(srv.req("GET", f"/api/v1/deliveries/{b_ids[0]}"), 200, "resumed bulk").json()["delivery"]["status"] == "delivered",
                 timeout=5, label="resumed delivery delivered")
        b1_final = expect(srv.req("GET", f"/api/v1/deliveries/{b_ids[1]}"), 200, "re-stopped bulk").json()["delivery"]
        check(b1_final["status"] == "dead" and b1_final["dead_reason"] == "stopped_by_operator",
              "re-stopped delivery changed unexpectedly")
        # deliveries list filters
        r = expect(srv.req("GET", f"/api/v1/deliveries?status=delivered&endpoint_id={ep_bulk['id']}&destination_id={dst_bulk['id']}"), 200,
                   "deliveries filtered list")
        check({x["id"] for x in r.json()["data"]} == {b_ids[0]}, f"deliveries filter wrong: {r.json()!r}")
        r = expect(srv.req("GET", f"/api/v1/deliveries?event_id={b1_ev}"), 200, "deliveries by event")
        check([x["id"] for x in r.json()["data"]] == [b_ids[0]], "deliveries event_id filter wrong")
        r = expect(srv.req("GET", "/api/v1/deliveries?limit=1"), 200, "deliveries pagination")
        check(len(r.json()["data"]) == 1 and r.json()["next_cursor"] is not None, "deliveries pagination wrong")
        expect_error(srv.req("GET", "/api/v1/deliveries/dlv_missing"), 404, "not_found", "missing delivery")
        expect_error(srv.req("GET", "/api/v1/deliveries/" + "x" * 500), 404, "not_found", "long delivery id")
        # single retry missing / single stop missing / retry delivered succeeds again
        expect_error(srv.api("POST", "/api/v1/deliveries/dlv_missing/retry"), 404, "not_found", "retry missing delivery")
        expect_error(srv.api("POST", "/api/v1/deliveries/dlv_missing/stop"), 404, "not_found", "stop missing delivery")
        r = expect(srv.api("POST", f"/api/v1/deliveries/{dlv_success}/retry"), 200, "retry delivered delivery")
        wait_for(lambda: len(expect(srv.req("GET", f"/api/v1/deliveries/{dlv_success}"), 200, "retry delivered detail").json()["attempts"]) == 2 and
                 expect(srv.req("GET", f"/api/v1/deliveries/{dlv_success}"), 200, "retry delivered detail").json()["delivery"]["status"] == "delivered",
                 timeout=5, label="retried delivered delivery")
        retry_detail = expect(srv.req("GET", f"/api/v1/deliveries/{dlv_success}"), 200, "retry delivered final").json()
        check(retry_detail["attempts"][0]["attempt_no"] == 2 and retry_detail["attempts"][0]["manual"] is True,
              "retry delivered did not create manual attempt 2")
        expect_error(srv.api("POST", f"/api/v1/deliveries/{dlv_success}/stop"), 409, "already_delivered",
                     "stop delivered delivery")

        # route delete marks queued dead route_deleted; destination delete marks pending dead
        r = expect(srv.api("POST", "/api/v1/destinations",
                           {"name": "Route delete dest", "url": mock.url("/ok"), "ssrf_policy": "private",
                            "allow_http": True, "paused": True}), 201, "route-delete destination")
        dst_rd = r.json()["destination"]; remember_id(dst_rd["id"]); state["secrets"].add(r.json()["signing_secret"])
        ep_rd, route_rd = make_route_ep("RouteDelete", "e2e-route-delete", dst_rd["id"])
        ev_rd = expect(srv.req("POST", "/e2e-route-delete", json_body={"rd": 1}), 202, "route-delete event").json()["id"]
        dl_rd = wait_for(lambda: next((x for x in expect(srv.req("GET", f"/api/v1/events/{ev_rd}"), 200, "rd event").json()["deliveries"] if x["status"] == "queued"), None),
                         label="route delete queued delivery")
        expect(srv.req("DELETE", f"/api/v1/routes/{route_rd['id']}"), 204, "delete route with queued delivery")
        dd = expect(srv.req("GET", f"/api/v1/deliveries/{dl_rd['id']}"), 200, "route-deleted delivery").json()["delivery"]
        check(dd["status"] == "dead" and dd["dead_reason"] == "route_deleted", f"route delete delivery state wrong: {dd!r}")
        expect_error(srv.req("GET", f"/api/v1/routes/{route_rd['id']}"), 404, "not_found", "deleted route get")
        expect_error(srv.req("DELETE", f"/api/v1/routes/{route_rd['id']}"), 404, "not_found", "delete route again")
        # destination delete pending delivery
        r = expect(srv.api("POST", "/api/v1/destinations",
                           {"name": "Pending dest", "url": mock.url("/ok"), "ssrf_policy": "private",
                            "allow_http": True, "paused": True}), 201, "pending destination")
        dst_pend = r.json()["destination"]; remember_id(dst_pend["id"]); state["secrets"].add(r.json()["signing_secret"])
        ep_pend, route_pend = make_route_ep("Pending", "e2e-pending", dst_pend["id"])
        ev_pend = expect(srv.req("POST", "/e2e-pending", json_body={"pend": 1}), 202, "pending event").json()["id"]
        dl_pend = wait_for(lambda: next((x for x in expect(srv.req("GET", f"/api/v1/events/{ev_pend}"), 200, "pend event").json()["deliveries"] if x["status"] == "queued"), None),
                           label="pending queued delivery")
        expect(srv.api("PATCH", f"/api/v1/routes/{route_pend['id']}", {"destination_ids": []}), 200, "detach destination from route")
        expect(srv.req("DELETE", f"/api/v1/destinations/{dst_pend['id']}"), 204, "delete detached destination")
        dd = expect(srv.req("GET", f"/api/v1/deliveries/{dl_pend['id']}"), 200, "destination-deleted delivery").json()["delivery"]
        check(dd["status"] == "dead" and dd["dead_reason"] == "destination_deleted",
              f"destination delete pending delivery wrong: {dd!r}")
        expect_error(srv.req("GET", f"/api/v1/destinations/{dst_pend['id']}"), 404, "not_found", "deleted destination get")
        expect_error(srv.req("DELETE", f"/api/v1/destinations/{dst_pend['id']}"), 404, "not_found", "delete destination again")

        # endpoint delete cascade with real rows
        r = expect(srv.api("POST", "/api/v1/endpoints",
                           {"name": "Cascade", "verification_preset": "none", "slug": "e2e-cascade"}), 201,
                    "create cascade endpoint")
        ep_cas = r.json()["endpoint"]; remember_id(ep_cas["id"]); remember_slug("e2e-cascade")
        rc = expect(srv.api("POST", "/api/v1/routes",
                            {"endpoint_id": ep_cas["id"], "destination_ids": [dst_ok["id"]]}), 201,
                   "create cascade route").json()["route"]
        ev_cas = expect(srv.req("POST", "/e2e-cascade", json_body={"cascade": True}), 202, "cascade ingest").json()["id"]
        dl_cas = wait_for(lambda: next((x for x in expect(srv.req("GET", f"/api/v1/events/{ev_cas}"), 200, "cascade event").json()["deliveries"] if x["status"] == "delivered"), None),
                          timeout=5, label="cascade delivery")
        check(srv.sqlite_counts(ep_cas["id"])["attempts"] >= 1, "cascade fixture has no attempts")
        expect(srv.req("DELETE", f"/api/v1/endpoints/{ep_cas['id']}"), 204, "delete cascade endpoint")
        counts = srv.sqlite_counts(ep_cas["id"])
        for key in ("endpoints", "routes", "route_destinations", "events", "event_bodies", "deliveries", "attempts"):
            check(counts[key] == 0, f"cascade delete left {key}={counts[key]}")
        expect_error(srv.req("GET", f"/api/v1/events/{ev_cas}"), 404, "not_found", "cascade event gone")
        expect_error(srv.req("GET", f"/api/v1/deliveries/{dl_cas['id']}"), 404, "not_found", "cascade delivery gone")
        expect_error(srv.req("GET", f"/api/v1/routes/{rc['id']}"), 404, "not_found", "cascade route gone")
        expect(srv.req("POST", "/e2e-cascade", json_body={}), 404, "cascade ingress gone")

        # ---------------------------------------------------------------- settings
        section("settings validation boundaries and atomicity")
        r = expect_error(srv.api("PATCH", "/api/v1/settings",
                                 {"max_attempts": 4, "event_retention_days": 0}), 400, "invalid_setting", "settings atomicity")
        cur = expect(srv.req("GET", "/api/v1/settings"), 200, "settings after atomic fail").json()
        check(cur["max_attempts"] == 1, f"settings partially applied despite 400: max_attempts={cur['max_attempts']}")
        # restore working values before boundary sweep
        expect(srv.api("PATCH", "/api/v1/settings",
                       {"max_attempts": initial_settings["max_attempts"],
                        "base_delay_ms": initial_settings["base_delay_ms"],
                        "honor_retry_after": initial_settings["honor_retry_after"],
                        "rotation_grace_minutes": initial_settings["rotation_grace_minutes"],
                        "event_retention_days": initial_settings["event_retention_days"]}), 200,
               "restore baseline settings")
        bounds = [
            ("event_retention_days", 1, 365),
            ("dead_letter_retention_days", 1, 365),
            ("max_payload_bytes", 16384, 10485760),
            ("request_timeout_ms", 1000, 60000),
            ("max_attempts", 1, 12),
            ("base_delay_ms", 1000, 300000),
            ("max_delay_ms", 30000, 86400000),
            ("concurrent_deliveries", 1, 128),
            ("signature_tolerance_s", 30, 3600),
            ("rotation_grace_minutes", 0, 1440),
        ]
        for field, low, high in bounds:
            for value in (low, high):
                rr = srv.api("PATCH", "/api/v1/settings", {field: value})
                expect(rr, 200, f"settings {field}={value}")
                check(rr.json()[field] == value, f"settings {field}={value} not applied")
            for value in (low - 1, high + 1):
                expect_error(srv.api("PATCH", "/api/v1/settings", {field: value}), 400, "invalid_setting",
                             f"settings {field}={value} out of range")
            rr = srv.api("PATCH", "/api/v1/settings", {field: initial_settings[field]})
            expect(rr, 200, f"restore {field}")
            check(rr.json()[field] == initial_settings[field], f"settings {field} restore failed")
        # ingress_rate_limit_rpm negative invalid / zero valid
        expect_error(srv.api("PATCH", "/api/v1/settings", {"ingress_rate_limit_rpm": -1}), 400, "invalid_setting", "negative rate limit")
        expect(srv.api("PATCH", "/api/v1/settings", {"ingress_rate_limit_rpm": 0}), 200, "zero rate limit")
        # booleans
        for field in ("honor_retry_after", "allow_http_destinations", "require_signing_secret"):
            orig = initial_settings[field]
            rr = expect(srv.api("PATCH", "/api/v1/settings", {field: not orig}), 200, f"settings toggle {field}")
            check(rr.json()[field] is (not orig), f"settings toggle {field} not applied")
            rr = expect(srv.api("PATCH", "/api/v1/settings", {field: orig}), 200, f"settings restore {field}")
            check(rr.json()[field] is orig, f"settings restore {field} failed")
        # headers
        for field in ("signature_header", "timestamp_header"):
            for bad in ("", "Bad Header", "bad\nheader"):
                expect_error(srv.api("PATCH", "/api/v1/settings", {field: bad}), 400, "invalid_setting",
                             f"settings {field} invalid {bad!r}")
            rr = expect(srv.api("PATCH", "/api/v1/settings", {field: "X-Custom-Header"}), 200, f"settings valid {field}")
            check(rr.json()[field] == "X-Custom-Header", f"settings {field} not applied")
            rr = expect(srv.api("PATCH", "/api/v1/settings", {field: initial_settings[field]}), 200, f"restore {field}")
            check(rr.json()[field] == initial_settings[field], f"settings {field} restore failed")
        # base_url validation + HSTS/ingress URL effects
        for bad in ("ftp://example.com", "hooks.example.com", "https://example.com?x=1", "https://example.com#frag"):
            expect_error(srv.api("PATCH", "/api/v1/settings", {"base_url": bad}), 400, "invalid_base_url",
                         f"invalid base_url {bad!r}")
        rr = expect(srv.api("PATCH", "/api/v1/settings", {"base_url": "https://hooks.example.com/"}), 200, "https base_url")
        check(rr.json()["base_url"] == "https://hooks.example.com/", "base_url patch not applied")
        h = expect(srv.req("GET", "/healthz"), 200, "healthz https base_url")
        check_security_headers(h, "healthz https base_url", hsts=True)
        epview = expect(srv.req("GET", f"/api/v1/endpoints/{ep_none['id']}"), 200, "endpoint with https base").json()["endpoint"]
        check(epview["ingress_url"] == "https://hooks.example.com/e2e-renamed", f"ingress_url base_url trim wrong: {epview['ingress_url']!r}")
        rr = expect(srv.api("PATCH", "/api/v1/settings", {"base_url": base}), 200, "restore base_url")
        check(rr.json()["base_url"] == base, "base_url restore failed")
        h = expect(srv.req("GET", "/healthz"), 200, "healthz restored base_url")
        check_security_headers(h, "healthz restored base_url", hsts=False)
        expect_error(srv.api("PATCH", "/api/v1/settings", raw_body=b"{"),
                     400, "bad_request", "settings malformed JSON")
        # final settings match baseline
        final_settings = expect(srv.req("GET", "/api/v1/settings"), 200, "final settings").json()
        check(final_settings == initial_settings, f"settings not restored to baseline: {final_settings!r} vs {initial_settings!r}")

        # ---------------------------------------------------------------- API keys
        section("API keys CRUD, scopes, expiry, revocation")
        r = expect(srv.api("POST", "/api/v1/api-keys", {"name": "Read key", "preset": "read"}), 201, "create read key")
        kread = r.json()
        remember_id(kread["api_key"]["id"]); state["tokens"].add(kread["token"])
        check(kread["token"].startswith("phk_") and kread["api_key"]["prefix"] in kread["token"], "key token/prefix format wrong")
        check(kread["api_key"]["scopes"] == ["read"] and kread["api_key"]["revoked_at_ms"] is None and
              kread["api_key"]["last_used_at_ms"] is None and kread["api_key"]["expires_at_ms"] is None,
              f"read key view wrong: {kread!r}")
        r = expect(srv.api("POST", "/api/v1/api-keys", {"name": "Op key", "preset": "operator"}), 201, "create operator key")
        kop = r.json(); remember_id(kop["api_key"]["id"]); state["tokens"].add(kop["token"])
        check(set(kop["api_key"]["scopes"]) == {"read", "replay"}, "operator key scopes wrong")
        r = expect(srv.api("POST", "/api/v1/api-keys", {"name": "Admin key", "preset": "admin"}), 201, "create admin key")
        kadmin = r.json(); remember_id(kadmin["api_key"]["id"]); state["tokens"].add(kadmin["token"])
        check(set(kadmin["api_key"]["scopes"]) == {"read", "replay", "manage", "keys"}, "admin key scopes wrong")
        r = expect(srv.api("POST", "/api/v1/api-keys",
                           {"name": "Custom key", "scopes": ["replay", "read", "replay"]}), 201, "custom key")
        kcustom = r.json(); remember_id(kcustom["api_key"]["id"]); state["tokens"].add(kcustom["token"])
        check(kcustom["api_key"]["scopes"] == ["replay", "read"], f"custom key scopes wrong: {kcustom['api_key']['scopes']!r}")
        r = expect(srv.api("POST", "/api/v1/api-keys",
                           {"name": "Read-only alias", "preset": "read-only", "expires_in_days": 30}), 201,
                   "read-only alias key with expiry")
        kalias = r.json(); remember_id(kalias["api_key"]["id"]); state["tokens"].add(kalias["token"])
        check(kalias["api_key"]["scopes"] == ["read"] and kalias["api_key"]["expires_at_ms"] is not None and
              kalias["api_key"]["expires_at_ms"] > now_ms(), "read-only alias/expiry wrong")
        r = expect(srv.api("POST", "/api/v1/api-keys", {"name": "Zero expiry", "preset": "read", "expires_in_days": 0}), 201,
                   "zero expiry key")
        kzero = r.json(); remember_id(kzero["api_key"]["id"]); state["tokens"].add(kzero["token"])
        check(kzero["api_key"]["expires_at_ms"] is None, "zero expires_in_days should mean no expiry")
        expect_error(srv.api("POST", "/api/v1/api-keys", {"name": "Bad scopes", "scopes": ["nope", "bad"]}),
                     400, "invalid_scopes", "all-invalid custom scopes")
        expect_error(srv.api("POST", "/api/v1/api-keys",
                             {"name": "Mixed invalid scopes", "scopes": ["read", "bogus"]}),
                     400, "invalid_scope", "mixed unknown custom scope")
        expect_error(srv.api("POST", "/api/v1/api-keys",
                             {"name": "Mixed invalid scopes 2", "scopes": ["manage", "bogus", "keys"]}),
                     400, "invalid_scope", "mixed unknown custom scope with multiple valid")
        expect_error(srv.api("POST", "/api/v1/api-keys",
                             {"name": "Unknown valid-looking scope", "scopes": ["admin"]}),
                     400, "invalid_scopes", "preset name is not a valid custom scope")
        expect_error(srv.api("POST", "/api/v1/api-keys", {"name": "Empty scopes", "scopes": []}),
                     400, "invalid_scopes", "empty custom scopes")
        expect_error(srv.api("POST", "/api/v1/api-keys", raw_body=b"{"),
                     400, "bad_request", "api key malformed JSON")
        expect_error(srv.api("POST", "/api/v1/api-keys", {"name": ""}), 400, "invalid_name", "api key empty name")
        expect_error(srv.api("POST", "/api/v1/api-keys", {"name": "x" * 81}), 400, "invalid_name", "api key long name")
        r = expect(srv.req("GET", "/api/v1/api-keys"), 200, "list api keys")
        keys = r.json()["data"]
        check(all("token" not in k for k in keys), "API key list leaked token field")
        check(all(k["id"] in [x["id"] for x in keys] for k in (kread["api_key"], kop["api_key"], kadmin["api_key"])),
              "created API keys missing from list")
        check(kread["token"] not in r.text, "API key list leaked token value")
        expect_error(srv.api("POST", "/api/v1/api-keys/key_missing/revoke"), 404, "not_found", "revoke missing key")
        r = expect(srv.api("POST", f"/api/v1/api-keys/{kread['api_key']['id']}/revoke"), 200, "revoke key")
        revoked_at = r.json()["api_key"]["revoked_at_ms"]
        check(revoked_at is not None, "revoked_at_ms missing")
        r = expect(srv.api("POST", f"/api/v1/api-keys/{kread['api_key']['id']}/revoke"), 200, "revoke key again")
        check(r.json()["api_key"]["revoked_at_ms"] == revoked_at, "re-revoke changed revoked_at_ms")
        r = expect(srv.req("GET", "/api/v1/api-keys"), 200, "list keys after revoke")
        kr = next(k for k in r.json()["data"] if k["id"] == kread["api_key"]["id"])
        check(kr["revoked_at_ms"] == revoked_at, "revoked key list view wrong")

        # ---------------------------------------------------------------- audit
        section("audit log filters, order, pagination, metadata hygiene")
        r = expect(srv.req("GET", "/api/v1/audit?limit=200"), 200, "audit list")
        entries = r.json()["data"]
        check(len(entries) > 0, "audit log empty")
        for prev, cur_e in zip(entries, entries[1:]):
            check(prev["at_ms"] > cur_e["at_ms"] or (prev["at_ms"] == cur_e["at_ms"] and prev["id"] > cur_e["id"]),
                  "audit entries not ordered newest-first")
        actions = {e["action"] for e in entries}
        for expected_action in ("endpoint.create", "endpoint.update", "endpoint.delete", "endpoint.rotate_url",
                                "endpoint.rotate_secret", "endpoint.test_event", "destination.create",
                                "destination.update", "destination.delete", "destination.rotate_secret",
                                "destination.test", "destination.pause", "destination.resume", "route.create",
                                "route.update", "route.delete", "event.replay", "event.replay_bulk",
                                "delivery.retry", "delivery.stop", "delivery.retry_bulk", "delivery.stop_bulk",
                                "dead_letter.delete", "api_key.create", "api_key.revoke", "settings.update"):
            check(expected_action in actions, f"audit log missing action {expected_action}")
        for e in entries:
            check(set(e.keys()) == {"id", "at_ms", "actor_type", "actor_id", "action", "resource_type", "resource_id", "metadata_json"},
                  f"audit entry shape wrong: {e!r}")
            check(e["actor_type"] in ("owner", "api_key", "public"), f"audit actor_type wrong: {e!r}")
            meta = e.get("metadata_json") or ""
            try:
                json.loads(meta)
            except Exception:
                raise TestFailure(f"audit metadata_json not valid JSON: {meta!r}")
            low = meta.lower()
            check("slug" not in low and "secret" not in low and "token" not in low and "password" not in low,
                  f"audit metadata has sensitive key: {e!r}")
            for needle in list(state["secrets"]) + list(state["tokens"]) + list(state["slugs"]):
                if len(needle) >= 4:
                    check(needle not in meta, f"audit metadata leaked {needle!r}: {e!r}")
            if e["action"] in ("endpoint.rotate_url", "endpoint.update", "endpoint.create"):
                check(meta == "{}", f"endpoint audit metadata should be empty object: {e!r}")
        # filters
        r = expect(srv.req("GET", "/api/v1/audit?action=endpoint.rotate_url&resource_type=endpoint&limit=200"), 200,
                   "audit action filter")
        ae = r.json()["data"]
        check(len(ae) >= 3 and all(e["action"] == "endpoint.rotate_url" and e["resource_type"] == "endpoint" for e in ae),
              f"audit action/resource_type filter wrong: {ae[:2]!r}")
        check(any(e["resource_id"] == ep_rot["id"] for e in ae), "audit rotate_url missing endpoint resource_id")
        check(all("e2e-rot" not in (e["metadata_json"] or "") for e in ae), "audit rotate_url metadata included slug")
        r = expect(srv.req("GET", f"/api/v1/audit?resource_id={ep_rot['id']}&limit=200"), 200, "audit resource_id filter")
        check(all(e["resource_id"] == ep_rot["id"] for e in r.json()["data"]) and len(r.json()["data"]) >= 3,
              "audit resource_id filter wrong")
        r = expect(srv.req("GET", "/api/v1/audit?actor_type=public&limit=200"), 200, "audit actor_type filter")
        check(all(e["actor_type"] == "public" for e in r.json()["data"]) and len(r.json()["data"]) > 0,
              "audit actor_type filter wrong")
        sample = ae[0]
        r = expect(srv.req("GET", f"/api/v1/audit?action=endpoint.rotate_url&from_ms={sample['at_ms']}&to_ms={sample['at_ms']}&limit=200"),
                   200, "audit inclusive time filter")
        check(any(e["id"] == sample["id"] for e in r.json()["data"]), "audit inclusive time filter missed entry")
        for q in ("from_ms=nope", "to_ms=nope", "from_ms=10&to_ms=5"):
            expect_error(srv.req("GET", f"/api/v1/audit?{q}"), 400, "invalid_filter", f"audit bad time {q}")
        r = expect(srv.req("GET", "/api/v1/audit?limit=1"), 200, "audit pagination page 1")
        p1 = r.json()
        check(len(p1["data"]) == 1 and p1["next_cursor"] is not None, "audit pagination page 1 wrong")
        r = expect(srv.req("GET", f"/api/v1/audit?limit=1&cursor={urllib.parse.quote(p1['next_cursor'])}"), 200,
                   "audit pagination page 2")
        p2 = r.json()
        check(len(p2["data"]) == 1 and p2["data"][0]["id"] != p1["data"][0]["id"], "audit pagination page 2 wrong")
        r = expect(srv.req("GET", "/api/v1/audit"), 200, "audit default limit")
        check(len(r.json()["data"]) <= 50, "audit default limit exceeded")

        # ---------------------------------------------------------------- overview, metrics, concurrency
        section("overview shape, metrics consistency, malformed inputs, concurrency")
        r = expect(srv.req("GET", "/api/v1/overview"), 200, "overview")
        ov = r.json()
        check(set(ov.keys()) == {"signals", "recent_events", "needs_attention", "next_retries", "busiest_endpoints", "series"},
              f"overview keys wrong: {ov.keys()!r}")
        check(set(ov["signals"].keys()) == {"received_24h", "delivered_24h", "dead_total", "retrying", "queued", "oldest_queued_age_ms"},
              f"overview signals keys wrong: {ov['signals']!r}")
        check(all(isinstance(v, int) and v >= 0 for v in ov["signals"].values()), f"overview signals values wrong: {ov['signals']!r}")
        check(len(ov["series"]) == 24, f"overview series length {len(ov['series'])}")
        for i, pt in enumerate(ov["series"]):
            check(set(pt.keys()) == {"hour_start_ms", "received", "delivered", "dead"}, f"series point keys wrong: {pt!r}")
            if i > 0:
                check(pt["hour_start_ms"] - ov["series"][i - 1]["hour_start_ms"] == 3_600_000, "series spacing wrong")
        check(len(ov["recent_events"]) <= 15, "recent_events > 15")
        check(all(e["id"] and e["endpoint_id"] for e in ov["recent_events"]), "recent event shape wrong")
        check(len(ov["needs_attention"]) <= 10 and all(d["status"] in ("dead", "retrying") for d in ov["needs_attention"]),
              "needs_attention wrong")
        check(len(ov["next_retries"]) <= 10 and all(d["status"] in ("queued", "retrying") and d["next_attempt_at_ms"] is not None for d in ov["next_retries"]),
              "next_retries wrong")
        check(len(ov["busiest_endpoints"]) <= 5 and all(set(b.keys()) == {"id", "name", "slug", "event_count"} for b in ov["busiest_endpoints"]),
              "busiest_endpoints shape wrong")
        check(any(b["id"] == ep_filter["id"] or b["id"] == ep_flow["id"] for b in ov["busiest_endpoints"]),
              "busiest_endpoints missing active endpoints")
        # metrics consistency
        counts = srv.sqlite_counts(ep_none["id"])
        r = expect(srv.req("GET", "/metrics"), 200, "metrics final")
        mt = r.text
        check(f"posthook_events_stored {counts['sqlite_events']}" in mt, "metrics events_stored mismatch")
        check(f"posthook_endpoints {counts['sqlite_endpoints']}" in mt, "metrics endpoints mismatch")
        check(f"posthook_routes_enabled {counts['sqlite_routes_enabled']}" in mt, "metrics routes_enabled mismatch")
        check(f"posthook_destinations {counts['sqlite_destinations']}" in mt, "metrics destinations mismatch")
        status_map = counts["sqlite_delivery_status"]
        for st in ("queued", "attempting", "retrying", "delivered", "dead"):
            line = f'posthook_deliveries{{status="{st}"}} {status_map.get(st, 0)}'
            check(line in mt, f"metrics delivery count wrong; expected {line!r}")
        for needle in list(state["secrets"]) + list(state["tokens"]) + list(state["slugs"]) + list(state["ids"]):
            if len(needle) >= 6:
                check(needle not in mt, f"metrics leaked identifier/secret {needle!r}")
        check(base not in mt, "metrics leaked base URL")

        # extra malformed / invalid ID smoke
        expect_error(srv.api("POST", "/api/v1/routes", raw_body=b"["), 400, "bad_request", "malformed route JSON")
        expect_error(srv.api("POST", "/api/v1/destinations", raw_body=b"null"), 400, "bad_request", "null destination JSON")
        expect_error(srv.api("POST", "/api/v1/api-keys", {"name": 5}), 400, "bad_request", "api key wrong type")
        expect_error(srv.req("PATCH", "/api/v1/settings", raw_body=b"not json"), 400, "bad_request", "settings invalid JSON")
        expect_error(srv.api("POST", "/api/v1/endpoints/ep_missing/rotate-url", {}), 404, "not_found", "rotate-url missing again")
        expect_error(srv.req("DELETE", "/api/v1/routes/rt_missing"), 404, "not_found", "delete missing route")
        expect_error(srv.req("DELETE", "/api/v1/destinations/dst_missing"), 404, "not_found", "delete missing dest")
        # path traversal-ish ingress paths
        for path in ("/..%2F..%2Fsettings", "/%2e%2e/%2e%2e/etc/passwd", "/api%2fv1/endpoints"):
            rr = srv.req("POST", path, json_body={})
            check(rr.status in (400, 404, 405), f"traversal ingress {path} returned {rr.status}")

        # concurrency: 20 ingests + reads
        r = expect(srv.api("POST", "/api/v1/endpoints",
                           {"name": "Concurrent", "verification_preset": "none", "slug": "e2e-conc"}), 201,
                    "create concurrent endpoint")
        ep_conc = r.json()["endpoint"]; remember_id(ep_conc["id"]); remember_slug("e2e-conc")
        def conc_ingest(i):
            return srv.req("POST", f"/e2e-conc?i={i}",
                           raw_body=json.dumps({"conc": i, "marker": f"conc-marker-{i}"}).encode(),
                           headers={"Content-Type": JSON_CT, "X-Conc": f"h{i}"}, timeout=30)
        def conc_read(kind):
            if kind == "list":
                return srv.req("GET", "/api/v1/events?limit=50", timeout=30)
            if kind == "search":
                return srv.req("GET", "/api/v1/events?q=conc-marker&limit=200", timeout=30)
            if kind == "overview":
                return srv.req("GET", "/api/v1/overview", timeout=30)
            return srv.req("GET", "/metrics", timeout=30)
        with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
            ingest_futs = [pool.submit(conc_ingest, i) for i in range(20)]
            read_futs = []
            for k in range(4):
                read_futs.append(pool.submit(conc_read, ["list", "search", "overview", "metrics"][k]))
            ingest_results = [f.result() for f in ingest_futs]
            read_results = [f.result() for f in read_futs]
        for i, resp in enumerate(ingest_results):
            expect(resp, 202, f"concurrent ingest {i}")
        conc_ids = [resp.json()["id"] for resp in ingest_results]
        check(len(set(conc_ids)) == 20, "concurrent ingests returned duplicate ids")
        for resp in read_results:
            expect(resp, 200, "concurrent read")
        r = expect(srv.req("GET", f"/api/v1/events?endpoint_id={ep_conc['id']}&limit=200"), 200, "concurrent events final")
        check(len(r.json()["data"]) == 20 and {e["id"] for e in r.json()["data"]} == set(conc_ids),
              f"concurrent ingest stored {len(r.json()['data'])} events")
        r = expect(srv.req("GET", "/api/v1/events?q=conc-marker-7&limit=200"), 200, "concurrent search final")
        check(len(r.json()["data"]) == 1 and r.json()["data"][0]["id"] == conc_ids[7], "concurrent search wrong")
        # concurrent rotate-url
        r = expect(srv.api("POST", "/api/v1/endpoints",
                           {"name": "Concurrent rotate", "verification_preset": "none", "slug": "e2e-conc-rot"}),
                   201, "create concurrent rotate endpoint")
        ep_cr = r.json()["endpoint"]; remember_id(ep_cr["id"]); remember_slug("e2e-conc-rot")
        def conc_rotate(_i):
            return srv.api("POST", f"/api/v1/endpoints/{ep_cr['id']}/rotate-url", {})
        with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
            rot_results = list(pool.map(conc_rotate, range(5)))
        candidates = []
        for resp in rot_results:
            expect(resp, 200, "concurrent rotate-url")
            candidates.append(resp.json()["endpoint"]["slug"])
            remember_slug(resp.json()["endpoint"]["slug"])
        final_ep = expect(srv.req("GET", f"/api/v1/endpoints/{ep_cr['id']}"), 200, "concurrent rotate final").json()["endpoint"]
        check(final_ep["slug"] in candidates, "final rotated slug not among responses")
        expect_error(srv.req("POST", "/e2e-conc-rot", json_body={}), 404, "not_found", "original slug after concurrent rotate")
        for slug in set(candidates) - {final_ep["slug"]}:
            expect_error(srv.req("POST", f"/{slug}", json_body={}), 404, "not_found", "superseded concurrent slug")
        expect(srv.req("POST", f"/{final_ep['slug']}", json_body={"final": True}), 202, "final concurrent slug ingress")

        print("  public mode checks passed")
    finally:
        srv.stop()


def test_private(binary, root, port):
    srv = Server(binary, root, "private", port, "private")
    base = srv.base
    secrets = set()
    slugs = set()
    tokens = set()
    try:
        # ---------------------------------------------------------------- setup / session
        section("private setup, session, login validation, CSRF, logout")
        r = expect(srv.req("GET", "/healthz"), 200, "private healthz")
        check(r.json()["mode"] == "private" and r.json()["ok"] is True, "private healthz body wrong")
        check_security_headers(r, "private healthz", hsts=False)
        expect(srv.req("GET", "/readyz"), 200, "private readyz")
        r = expect(srv.req("GET", "/metrics"), 200, "private metrics unauth")
        check('posthook_info{version="' + VERSION + '",mode="private"} 1' in r.text, "private metrics info wrong")
        check_security_headers(r, "private metrics", hsts=False)
        expect_error(srv.req("GET", "/api/v1/endpoints"), 401, "unauthorized", "private unauth API")
        expect_error(srv.req("GET", "/api/v1/nope"), 401, "unauthorized", "private unauth unknown API")
        sse_unauth = SseClient(port)
        check(sse_unauth.status == 401, f"private unauth SSE status {sse_unauth.status}")
        sse_unauth.close()
        r = expect(srv.req("GET", "/api/v1/session"), 200, "session setup_required")
        check(r.json()["state"] == "setup_required" and r.json().get("user") is None,
              f"initial session body wrong: {r.json()!r}")
        expect_error(srv.api("POST", "/api/v1/setup", {"username": "owner", "password": "short"}), 400, "weak_password", "short setup password")
        expect_error(srv.api("POST", "/api/v1/setup", {"username": "bad user!", "password": "correct-horse-12"}), 400, "invalid_username", "invalid setup username")
        expect_error(srv.api("POST", "/api/v1/setup", raw_body=b"{"),
                     400, "bad_request", "malformed setup JSON")
        OWNER = "owner"
        PW1 = "correct-horse-12"
        secrets.add(PW1)
        r = expect(srv.api("POST", "/api/v1/setup", {"username": OWNER, "password": PW1}), 200, "setup once")
        setup = r.json()
        check(setup["user"]["username"] == OWNER and re.match(r"^usr_", setup["user"]["id"]) and
              isinstance(setup["csrf_token"], str) and len(setup["csrf_token"]) > 20, f"setup response wrong: {setup!r}")
        cookie_a, sc = extract_cookie(r)
        check("Secure" not in sc, f"http base_url cookie should not be Secure: {sc!r}")
        csrf_a = setup["csrf_token"]
        expect_error(srv.api("POST", "/api/v1/setup", {"username": "other", "password": "correct-horse-12"}),
                     409, "setup_closed", "second setup rejected")
        r = expect(srv.req("GET", "/api/v1/session", headers={"Cookie": f"ph_session={cookie_a}"}), 200,
                   "session signed_in")
        sess = r.json()
        check(sess["state"] == "signed_in" and sess["user"]["username"] == OWNER and sess["csrf_token"] == csrf_a,
              f"signed_in session wrong: {sess!r}")
        r = expect(srv.req("GET", "/api/v1/session"), 200, "session signed_out")
        check(r.json()["state"] == "signed_out" and r.json().get("user") is None,
              f"signed_out session body wrong: {r.json()!r}")
        # CSRF enforcement
        r = expect(srv.req("GET", "/api/v1/endpoints", headers={"Cookie": f"ph_session={cookie_a}"}), 200,
                   "cookie GET endpoints")
        check(r.json() == {"data": []}, "initial endpoints not empty")
        ep_payload = {"name": "Private endpoint", "verification_preset": "none", "slug": "e2e-priv"}
        expect_error(srv.api("POST", "/api/v1/endpoints", ep_payload, headers={"Cookie": f"ph_session={cookie_a}"}),
                     403, "csrf_failed", "cookie mutation without CSRF")
        expect_error(srv.api("POST", "/api/v1/endpoints", ep_payload,
                             headers={"Cookie": f"ph_session={cookie_a}", "X-Posthook-CSRF": "wrong"}),
                     403, "csrf_failed", "cookie mutation wrong CSRF")
        expect_error(srv.api("POST", "/api/v1/endpoints", ep_payload,
                             headers={"Cookie": f"ph_session={cookie_a}", "X-Posthook-CSRF": csrf_a,
                                      "Origin": "https://evil.example"}),
                     403, "csrf_failed", "cookie mutation bad Origin")
        expect_error(srv.api("POST", "/api/v1/endpoints", ep_payload,
                             headers={"Cookie": f"ph_session={cookie_a}", "X-Posthook-CSRF": csrf_a,
                                      "Origin": "null"}),
                     403, "csrf_failed", "cookie mutation null Origin")
        r = expect(srv.api("POST", "/api/v1/endpoints", ep_payload,
                           headers={"Cookie": f"ph_session={cookie_a}", "X-Posthook-CSRF": csrf_a,
                                    "Origin": base}), 201, "cookie mutation with CSRF and good Origin")
        ep_priv = r.json()["endpoint"]
        slugs.add("e2e-priv")
        check(ep_priv["ingress_url"] == f"{base}/e2e-priv", "private ingress_url wrong")
        # logout without CSRF fails, then succeeds
        expect_error(srv.req("DELETE", "/api/v1/session", headers={"Cookie": f"ph_session={cookie_a}"}),
                     403, "csrf_failed", "logout without CSRF")
        r = expect(srv.req("DELETE", "/api/v1/session",
                           headers={"Cookie": f"ph_session={cookie_a}", "X-Posthook-CSRF": csrf_a}), 204,
                   "logout with CSRF")
        check("Max-Age=0" in (r.header("set-cookie") or ""), "logout cookie not cleared")
        expect_error(srv.req("GET", "/api/v1/endpoints", headers={"Cookie": f"ph_session={cookie_a}"}),
                     401, "unauthorized", "revoked logout session")
        r = expect(srv.req("GET", "/api/v1/session", headers={"Cookie": f"ph_session={cookie_a}"}), 200,
                   "session after logout")
        check(r.json()["state"] == "signed_out", "logout did not sign out")

        # login
        expect_error(srv.api("POST", "/api/v1/session", raw_body=b"{"),
                     400, "bad_request", "malformed login")
        expect_error(srv.api("POST", "/api/v1/session", {"username": OWNER, "password": "wrong-password"}),
                     401, "invalid_credentials", "login wrong password")
        expect_error(srv.api("POST", "/api/v1/session", {"username": "nobody", "password": "wrong-password"}),
                     401, "invalid_credentials", "login unknown user")
        # rate limit on a throwaway username (10 allowed, 11th 429)
        for i in range(10):
            expect_error(srv.api("POST", "/api/v1/session", {"username": "ratelimit-user", "password": "wrong-password"}),
                         401, "invalid_credentials", f"rate-limit login {i + 1}")
        r = srv.api("POST", "/api/v1/session", {"username": "ratelimit-user", "password": "wrong-password"})
        expect_error(r, 429, "rate_limited", "login 11th rate limited")
        check(r.header("retry-after") == "60", "login 429 Retry-After wrong")
        r = expect(srv.api("POST", "/api/v1/session", {"username": OWNER, "password": PW1}), 200, "login success")
        login = r.json()
        cookie_b, sc = extract_cookie(r)
        csrf_b = login["csrf_token"]
        check(login["user"]["username"] == OWNER and csrf_b != csrf_a, "login response wrong")
        r = expect(srv.req("GET", "/api/v1/session", headers={"Cookie": f"ph_session={cookie_b}"}), 200, "session B")
        check(r.json()["state"] == "signed_in" and r.json()["csrf_token"] == csrf_b, "session B not signed in")

        # private event + replay fixture via ingress (ingress itself is unauthenticated)
        r = expect(srv.req("POST", "/e2e-priv?secret=1", json_body={"private": True}), 202, "private ingress")
        priv_ev = r.json()["id"]
        r = expect(srv.req("GET", "/api/v1/events?q=private", headers={"Cookie": f"ph_session={cookie_b}"}), 200,
                   "private events list via cookie")
        check(any(e["id"] == priv_ev for e in r.json()["data"]), "private event missing")
        expect_error(srv.req("GET", "/api/v1/events?q=private"), 401, "unauthorized", "private events unauth")

        # ---------------------------------------------------------------- API keys & scopes
        section("private API key scopes, revocation, last_used, password change, SSE auth")
        cookie_hdr = {"Cookie": f"ph_session={cookie_b}", "X-Posthook-CSRF": csrf_b}
        def make_key(name, preset=None, scopes=None):
            payload = {"name": name}
            if preset is not None:
                payload["preset"] = preset
            if scopes is not None:
                payload["scopes"] = scopes
            rr = srv.api("POST", "/api/v1/api-keys", payload, headers=cookie_hdr)
            expect(rr, 201, f"create key {name}")
            d = rr.json()
            tokens.add(d["token"])
            return d
        k_read = make_key("Read", preset="read")
        k_op = make_key("Operator", preset="operator")
        k_admin = make_key("Admin", preset="admin")
        k_manage = make_key("ManageOnly", scopes=["manage"])
        k_keys = make_key("KeysOnly", scopes=["keys"])
        k_replay = make_key("ReplayOnly", scopes=["replay"])

        # read key
        H = bearer(k_read["token"])
        r = expect(srv.req("GET", "/api/v1/endpoints", headers=H), 200, "read key list endpoints")
        check(len(r.json()["data"]) >= 1, "read key list empty")
        r = expect(srv.req("GET", "/api/v1/session", headers=H), 200, "session with API key")
        check(r.json()["state"] == "signed_out", f"API key session should be signed_out: {r.json()!r}")
        expect_error(srv.api("POST", "/api/v1/endpoints", {"name": "No", "verification_preset": "none"}, headers=H),
                     403, "forbidden", "read key mutation")
        expect_error(srv.api("POST", f"/api/v1/events/{priv_ev}/replay", {}, headers=H),
                     403, "forbidden", "read key replay")
        expect_error(srv.req("GET", "/api/v1/api-keys", headers=H),
                     403, "forbidden", "read key cannot list api keys")
        expect_error(srv.api("POST", "/api/v1/api-keys", {"name": "NoCopy"}, headers=H),
                     403, "forbidden", "read key create key")
        # operator key
        H = bearer(k_op["token"])
        r = expect(srv.api("POST", f"/api/v1/events/{priv_ev}/replay", {}, headers=H), 200, "operator replay")
        check(r.json()["created"] == 0 and r.json()["skipped"] == 0, "operator replay result wrong")
        r = expect(srv.api("POST", "/api/v1/events/replay", {"event_ids": [priv_ev]}, headers=H), 200, "operator bulk replay")
        expect_error(srv.req("GET", "/api/v1/api-keys", headers=H),
                     403, "forbidden", "operator cannot list api keys")
        expect_error(srv.api("POST", "/api/v1/endpoints", {"name": "No", "verification_preset": "none"}, headers=H),
                     403, "forbidden", "operator manage forbidden")
        expect_error(srv.api("POST", "/api/v1/api-keys", {"name": "No"}, headers=H),
                     403, "forbidden", "operator keys forbidden")
        # admin key (mutations without CSRF)
        H_adm = bearer(k_admin["token"])
        r = expect(srv.req("GET", "/api/v1/api-keys", headers=H_adm), 200, "admin can list api keys")
        check(all("token" not in k for k in r.json()["data"]), "private api key list leaked token")
        r = expect(srv.api("POST", "/api/v1/endpoints",
                           {"name": "Admin endpoint", "verification_preset": "none", "slug": "e2e-admin"},
                           headers=H_adm), 201, "admin create endpoint no CSRF")
        ep_adm = r.json()["endpoint"]; slugs.add("e2e-admin")
        r = expect(srv.api("POST", "/api/v1/api-keys", {"name": "AdminChild"}, headers=H_adm), 201, "admin create key")
        admin_child_id = r.json()["api_key"]["id"]
        tokens.add(r.json()["token"])
        r = expect(srv.api("PATCH", "/api/v1/settings", {"max_attempts": 4}, headers=H_adm), 200, "admin patch settings")
        check(r.json()["max_attempts"] == 4, "admin settings patch not applied")
        expect(srv.api("PATCH", "/api/v1/settings", {"max_attempts": 5}, headers=H_adm), 200, "admin restore settings")
        # manage-only can mutate but not read; keys-only can manage keys but not read endpoints
        H_m = bearer(k_manage["token"])
        expect_error(srv.req("GET", "/api/v1/endpoints", headers=H_m), 403, "forbidden", "manage-only read forbidden")
        r = expect(srv.api("POST", "/api/v1/endpoints",
                           {"name": "Manage endpoint", "verification_preset": "none", "slug": "e2e-manage"},
                           headers=H_m), 201, "manage-only create endpoint")
        slugs.add("e2e-manage")
        expect_error(srv.req("GET", "/api/v1/api-keys", headers=H_m),
                     403, "forbidden", "manage-only list keys forbidden")
        expect_error(srv.api("POST", "/api/v1/api-keys", {"name": "No"}, headers=H_m),
                     403, "forbidden", "manage-only create key forbidden")
        H_k = bearer(k_keys["token"])
        r = expect(srv.req("GET", "/api/v1/api-keys", headers=H_k), 200, "keys-only can list api keys")
        check(all("token" not in k for k in r.json()["data"]), "keys-only list leaked token")
        expect_error(srv.req("GET", "/api/v1/endpoints", headers=H_k),
                     403, "forbidden", "keys-only cannot list endpoints")
        expect_error(srv.api("POST", "/api/v1/endpoints", {"name": "No", "verification_preset": "none"}, headers=H_k),
                     403, "forbidden", "keys-only cannot create endpoint")
        r = expect(srv.api("POST", "/api/v1/api-keys", {"name": "KeysChild"}, headers=H_k),
                   201, "keys-only create key")
        keys_child_id = r.json()["api_key"]["id"]
        tokens.add(r.json()["token"])
        r = expect(srv.api("POST", f"/api/v1/api-keys/{keys_child_id}/revoke", headers=H_k),
                   200, "keys-only revoke key")
        check(r.json()["api_key"]["revoked_at_ms"] is not None, "keys-only revoke missing timestamp")
        # replay-only can replay but not read or list keys
        H_r = bearer(k_replay["token"])
        expect_error(srv.req("GET", "/api/v1/events", headers=H_r), 403, "forbidden", "replay-only read forbidden")
        expect_error(srv.req("GET", "/api/v1/api-keys", headers=H_r),
                     403, "forbidden", "replay-only list keys forbidden")
        expect(srv.api("POST", "/api/v1/events/replay", {"event_ids": [priv_ev]}, headers=H_r), 200, "replay-only bulk replay")
        # wrong tokens / revoked
        for bad in ("Bearer phk_bad_bad", "Bearer not-a-key", "Bearer phk_nounderscorehere"):
            expect_error(srv.req("GET", "/api/v1/endpoints", headers={"Authorization": bad}),
                         401, "unauthorized", f"bad bearer {bad!r}")
        expect_error(srv.req("GET", "/api/v1/endpoints", headers={"Authorization": "Bearer "}),
                     401, "unauthorized", "empty bearer")
        r = expect(srv.api("POST", f"/api/v1/api-keys/{k_read['api_key']['id']}/revoke", headers=H_adm),
                   200, "admin revoke read key")
        check(r.json()["api_key"]["revoked_at_ms"] is not None, "key revoke timestamp missing")
        r = expect(srv.api("POST", f"/api/v1/api-keys/{admin_child_id}/revoke", headers=H_adm),
                   200, "admin revoke admin child key")
        check(r.json()["api_key"]["revoked_at_ms"] is not None, "admin child revoke timestamp missing")
        expect_error(srv.req("GET", "/api/v1/endpoints", headers=bearer(k_read["token"])),
                     401, "unauthorized", "revoked read key")
        # last_used_at_ms updated for used key (operator)
        r = expect(srv.req("GET", "/api/v1/api-keys", headers=H_adm), 200, "list keys after use")
        kop_view = next(k for k in r.json()["data"] if k["id"] == k_op["api_key"]["id"])
        check(kop_view["last_used_at_ms"] is not None, "API key last_used_at_ms not updated")

        # SSE auth: read key connects, config.updated after admin mutation; revoked key rejected
        sse_key = SseClient(port, headers={"Authorization": f"Bearer {k_op['token']}"})
        check(sse_key.status == 200, f"private SSE with read key status {sse_key.status}")
        check(sse_key.wait_for("ready")["data"] == "{}", "private SSE ready wrong")
        r = expect(srv.api("PATCH", f"/api/v1/endpoints/{ep_priv['id']}",
                           {"name": "Private endpoint renamed"}, headers=H_adm), 200, "mutate for private SSE")
        check(sse_key.wait_for("config.updated")["event"] == "config.updated", "private SSE config frame wrong")
        sse_key.close()
        sse_bad = SseClient(port, headers={"Authorization": f"Bearer {k_read['token']}"})
        check(sse_bad.status == 401, f"revoked key SSE status {sse_bad.status}")
        sse_bad.close()
        sse_cookie = SseClient(port, headers={"Cookie": f"ph_session={cookie_b}"})
        check(sse_cookie.status == 200, f"private SSE with cookie status {sse_cookie.status}")
        check(sse_cookie.wait_for("ready")["data"] == "{}", "private SSE cookie ready wrong")
        sse_cookie.close()

        # password change
        r = expect(srv.api("POST", "/api/v1/session", {"username": OWNER, "password": PW1}), 200, "second login for password change")
        cookie_c, _ = extract_cookie(r)
        expect_error(srv.api("POST", "/api/v1/session/password",
                             {"current_password": PW1, "new_password": "new-correct-horse-34"},
                             headers=H_adm), 403, "forbidden", "API key password change forbidden")
        expect_error(srv.api("POST", "/api/v1/session/password",
                             {"current_password": PW1, "new_password": "new-correct-horse-34"},
                             headers={"Cookie": f"ph_session={cookie_b}"}),
                     403, "csrf_failed", "password change without CSRF")
        for current, new, status, code, label in [
            (PW1, "short", 400, "weak_password", "password change weak new"),
            (PW1, PW1, 400, "same_password", "password change same"),
            ("wrong-current-password", "new-correct-horse-34", 401, "invalid_current_password", "password change wrong current"),
        ]:
            expect_error(srv.api("POST", "/api/v1/session/password",
                                 {"current_password": current, "new_password": new}, headers=cookie_hdr),
                         status, code, label)
        expect_error(srv.api("POST", "/api/v1/session/password", raw_body=b"{", headers=cookie_hdr),
                     400, "bad_request", "password change malformed JSON")
        PW2 = "new-correct-horse-34"
        secrets.add(PW2)
        r = expect(srv.api("POST", "/api/v1/session/password",
                           {"current_password": PW1, "new_password": PW2}, headers=cookie_hdr), 200,
                   "password change success")
        pwd = r.json()
        check(pwd["changed"] is True and isinstance(pwd["revoked_sessions"], int) and pwd["revoked_sessions"] >= 1,
              f"password change response wrong: {pwd!r}")
        r = expect(srv.req("GET", "/api/v1/session", headers={"Cookie": f"ph_session={cookie_b}"}), 200,
                   "current session survives password change")
        check(r.json()["state"] == "signed_in", "current session invalidated by password change")
        r = expect(srv.req("GET", "/api/v1/session", headers={"Cookie": f"ph_session={cookie_c}"}), 200,
                   "other session revoked")
        check(r.json()["state"] == "signed_out", "other session not revoked by password change")
        expect_error(srv.api("POST", "/api/v1/session", {"username": OWNER, "password": PW1}),
                     401, "invalid_credentials", "old password login after change")
        r = expect(srv.api("POST", "/api/v1/session", {"username": OWNER, "password": PW2}), 200, "new password login")
        cookie_d, _ = extract_cookie(r)
        csrf_d = r.json()["csrf_token"]
        cookie_hdr = {"Cookie": f"ph_session={cookie_d}", "X-Posthook-CSRF": csrf_d}
        # basic management via new owner session: delete endpoint admin and check ingress gone
        expect(srv.api("DELETE", f"/api/v1/endpoints/{ep_adm['id']}", headers=cookie_hdr), 204, "owner delete endpoint")
        expect_error(srv.req("POST", "/e2e-admin", json_body={}), 404, "not_found", "deleted private endpoint ingress")
        # read key remains revoked; operator key remains valid after password change
        expect(srv.req("GET", "/api/v1/events", headers=bearer(k_op["token"])), 200, "operator key after password change")

        # private audit checks
        section("private audit entries and hygiene")
        r = expect(srv.req("GET", "/api/v1/audit?limit=200", headers=cookie_hdr), 200, "private audit")
        entries = r.json()["data"]
        actions = {e["action"] for e in entries}
        for needed in ("setup", "login", "password.change", "api_key.create", "api_key.revoke",
                       "endpoint.create", "endpoint.update", "endpoint.delete", "settings.update"):
            check(needed in actions, f"private audit missing {needed}")
        check(any(e["action"] == "setup" and e["actor_type"] == "owner" for e in entries), "setup audit actor wrong")
        check(any(e["action"] == "api_key.create" and e["actor_type"] == "owner" for e in entries), "api key audit actor wrong")
        check(any(e["action"] == "endpoint.create" and e["actor_type"] == "api_key" for e in entries), "api key management audit actor wrong")
        r = expect(srv.req("GET", "/api/v1/audit?action=password.change", headers=cookie_hdr), 200, "audit password filter")
        check(len(r.json()["data"]) == 1, "password.change audit count wrong")
        for e in entries:
            meta = e.get("metadata_json") or ""
            low = meta.lower()
            check("slug" not in low and "secret" not in low and "token" not in low and "password" not in low,
                  f"private audit metadata has sensitive key: {e!r}")
            for needle in list(secrets) + list(tokens) + list(slugs):
                if len(needle) >= 4:
                    check(needle not in meta, f"private audit metadata leaked {needle!r}: {e!r}")
        # metrics leaks check
        r = expect(srv.req("GET", "/metrics"), 200, "private metrics final")
        for needle in list(secrets) + list(tokens) + list(slugs):
            if len(needle) >= 6:
                check(needle not in r.text, f"private metrics leaked {needle!r}")
        # overview with owner session
        r = expect(srv.req("GET", "/api/v1/overview", headers=cookie_hdr), 200, "private overview")
        check(set(r.json().keys()) == {"signals", "recent_events", "needs_attention", "next_retries", "busiest_endpoints", "series"},
              "private overview keys wrong")
        print("  private mode checks passed")
    finally:
        srv.stop()


def port_available(port):
    s = socket.socket()
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        s.bind(("127.0.0.1", port))
        return True
    except OSError:
        return False
    finally:
        s.close()


def main():
    args = sys.argv[1:]
    binary = os.environ.get("POSTHOOK_BIN")
    port = None
    if args:
        if not binary and not args[0].isdigit():
            binary = args[0]
            args = args[1:]
        elif not binary and os.path.exists(args[0]):
            binary = args[0]
            args = args[1:]
        if args:
            port = int(args[0])
    if not binary:
        binary = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "ph")
    if not os.path.isabs(binary):
        binary = os.path.abspath(binary)
    if not os.path.isfile(binary) or not os.access(binary, os.X_OK):
        print(f"backend-e2e: binary not found or not executable: {binary}", file=sys.stderr)
        return 1
    if port is None:
        port = int(os.environ.get("POSTHOOK_E2E_PORT", DEFAULT_PORT))
    private_port = port + 1
    if private_port > 65535:
        print("backend-e2e: port must be <= 65534", file=sys.stderr)
        return 1
    for p in (port, private_port):
        if not port_available(p):
            print(f"backend-e2e: port {p} is already in use; pass another port or set POSTHOOK_E2E_PORT", file=sys.stderr)
            return 1
    os.makedirs(TMP_ROOT, exist_ok=True)
    root = tempfile.mkdtemp(prefix="agent-backend-e2e-", dir=TMP_ROOT)
    mock = MockDestination().start()
    ok = False
    try:
        print(f"backend-e2e: binary={binary} public_port={port} private_port={private_port} tmp={root}")
        test_public(binary, root, port, mock)
        test_private(binary, root, private_port)
        ok = True
        print("backend-e2e: ok")
        return 0
    except Exception as exc:  # noqa: BLE001 - report failure with context
        print(f"backend-e2e: FAIL: {exc}", file=sys.stderr)
        traceback.print_exc()
        for name in ("public", "private"):
            log_path = os.path.join(root, name, "server.log")
            if os.path.exists(log_path):
                print(f"--- {name} server log tail ---", file=sys.stderr)
                try:
                    with open(log_path, "rb") as fh:
                        print(fh.read()[-8000:].decode("utf-8", errors="replace"), file=sys.stderr)
                except OSError:
                    pass
        return 1
    finally:
        mock.stop()
        if ok or os.environ.get("POSTHOOK_E2E_KEEP") != "1":
            shutil.rmtree(root, ignore_errors=True)
        else:
            print(f"backend-e2e: kept temp dir at {root}", file=sys.stderr)
            # Still remove nothing else; servers are stopped in test functions.


if __name__ == "__main__":
    sys.exit(main())
