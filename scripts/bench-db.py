#!/usr/bin/env python3
"""Local HTTP/SQLite benchmark for a PostHook binary (Python 3 stdlib only).

Starts a fresh public-mode server on a temporary database, ingests N events, then measures
latency and throughput for event listing, full-text search, event_type filtering, time ranges,
audit listing, and concurrent list readers. Prints a concise table and JSON.

Usage: scripts/bench-db.py <binary> [--events N] [--iterations N] [--concurrency N] [--port P]
       POSTHOOK_BIN=/path/to/ph scripts/bench-db.py [options]
"""

import argparse
import http.client
import json
import math
import os
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import urllib.parse

DEFAULT_EVENTS = 10000
DEFAULT_PORT = 18830
DEFAULT_ITERATIONS = 25
DEFAULT_CONCURRENCY = 8
DEFAULT_READERS = 4


def now_ms():
    return int(time.time() * 1000)


def percentile(sorted_vals, pct):
    if not sorted_vals:
        return 0.0
    rank = max(1, math.ceil((pct / 100.0) * len(sorted_vals)))
    return sorted_vals[min(len(sorted_vals) - 1, rank - 1)]


class Client:
    def __init__(self, port, timeout=30):
        self.port = port
        self.timeout = timeout
        self.conn = None

    def _connect(self):
        self.close()
        self.conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=self.timeout)

    def close(self):
        if self.conn is not None:
            try:
                self.conn.close()
            except OSError:
                pass
            self.conn = None

    def request(self, method, path, body=None, headers=None):
        headers = dict(headers or {})
        if body is not None and isinstance(body, str):
            body = body.encode("utf-8")
        if body is not None:
            headers.setdefault("Content-Length", str(len(body)))
        last_err = None
        for attempt in range(2):
            try:
                if self.conn is None:
                    self._connect()
                self.conn.request(method, path, body=body, headers=headers)
                resp = self.conn.getresponse()
                data = resp.read()
                return resp.status, resp.getheaders(), data
            except (http.client.HTTPException, ConnectionError, OSError) as exc:
                last_err = exc
                self.close()
                if attempt == 1:
                    raise
        raise last_err


class Server:
    def __init__(self, binary, root, port):
        self.binary = binary
        self.port = port
        self.base = f"http://127.0.0.1:{port}"
        self.dir = os.path.join(root, "bench")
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
            POSTHOOK_PUBLIC="1",
        )
        self.proc = subprocess.Popen(
            [binary], cwd=self.dir, env=env,
            stdout=self.log_file, stderr=subprocess.STDOUT, start_new_session=True,
        )
        deadline = time.time() + 15
        while time.time() < deadline:
            if self.proc.poll() is not None:
                raise RuntimeError(f"server exited before healthy:\n{self.log_tail()}")
            try:
                c = Client(port, timeout=1)
                st, _, _ = c.request("GET", "/healthz")
                c.close()
                if st == 200:
                    return
            except Exception:  # noqa: BLE001 - wait for startup
                pass
            time.sleep(0.05)
        raise RuntimeError(f"server did not become healthy:\n{self.log_tail()}")

    def log_tail(self, n=8000):
        try:
            with open(self.log_path, "rb") as fh:
                return fh.read()[-n:].decode("utf-8", errors="replace")
        except OSError:
            return "(no log)"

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


def api_json(client, method, path, payload=None, headers=None):
    hdrs = dict(headers or {})
    body = None
    if payload is not None:
        body = json.dumps(payload).encode("utf-8")
        hdrs.setdefault("Content-Type", "application/json")
    st, resp_headers, data = client.request(method, path, body=body, headers=hdrs)
    try:
        parsed = json.loads(data.decode("utf-8")) if data else None
    except Exception:
        parsed = None
    return st, parsed, resp_headers, data


def preflight_create(client, slug, events):
    st, data, _, raw = api_json(client, "POST", "/api/v1/endpoints", {
        "name": "Benchmark GitHub endpoint",
        "verification_preset": "github",
        "reject_invalid": False,
        "secret": "bench-secret-123",
        "slug": slug,
    })
    if st != 201:
        raise RuntimeError(f"create endpoint failed: {st} {raw[:300]!r}")
    ep = data["endpoint"]
    audit_target = max(10, min(100, max(1, events // 100)))
    for i in range(audit_target):
        st, _, _, raw = api_json(client, "POST", "/api/v1/endpoints", {
            "name": f"Bench audit {i}",
            "verification_preset": "none",
            "slug": f"bench-audit-{i}",
        })
        if st != 201:
            raise RuntimeError(f"create audit endpoint failed: {st} {raw[:300]!r}")
    return ep["id"], audit_target


def ingest_events(port, slug, events, concurrency):
    errors = []
    lock = threading.Lock()
    counts = [0] * concurrency
    local_latencies = [[] for _ in range(concurrency)]

    def worker(w):
        client = Client(port, timeout=30)
        try:
            for i in range(w, events, concurrency):
                body = json.dumps({
                    "index": i,
                    "kind": "bench",
                    "marker": f"bodyneedle-{i}",
                }).encode("utf-8")
                headers = {
                    "Content-Type": "application/json",
                    "X-GitHub-Event": "push" if i % 2 == 0 else "issues",
                    "X-GitHub-Delivery": f"bench-{i}",
                    "X-Bench-Header": f"headerneedle-{i}",
                }
                start = time.perf_counter()
                try:
                    st, _, data = client.request("POST", f"/{slug}", body=body, headers=headers)
                    elapsed = (time.perf_counter() - start) * 1000.0
                    if st != 202:
                        with lock:
                            errors.append(f"event {i}: HTTP {st} {data[:160]!r}")
                    else:
                        counts[w] += 1
                        local_latencies[w].append(elapsed)
                except Exception as exc:  # noqa: BLE001
                    with lock:
                        errors.append(f"event {i}: {exc!r}")
        finally:
            client.close()

    threads = [threading.Thread(target=worker, args=(w,)) for w in range(concurrency)]
    wall_start = time.perf_counter()
    wall_start_ms = now_ms()
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    wall_end_ms = now_ms()
    elapsed = time.perf_counter() - wall_start
    total = sum(counts)
    latencies = [x for xs in local_latencies for x in xs]
    latencies.sort()
    if errors:
        raise RuntimeError(f"ingest failures ({len(errors)}), first: {errors[0]}")
    return {
        "events": total,
        "concurrency": concurrency,
        "elapsed_s": round(elapsed, 3),
        "req_per_s": round(total / elapsed, 1) if elapsed > 0 else 0.0,
        "p50_ms": round(percentile(latencies, 50), 3),
        "p95_ms": round(percentile(latencies, 95), 3),
        "window_start_ms": wall_start_ms,
        "window_end_ms": wall_end_ms,
    }


def measure_sequential(name, port, path, iterations, validate=None):
    client = Client(port, timeout=60)
    try:
        # warmup
        st, _, data = client.request("GET", path)
        if st != 200:
            raise RuntimeError(f"{name}: warmup HTTP {st} {data[:200]!r}")
        if validate:
            validate(data)
        latencies = []
        start = time.perf_counter()
        for _ in range(iterations):
            s = time.perf_counter()
            st, _, data = client.request("GET", path)
            dt = (time.perf_counter() - s) * 1000.0
            if st != 200:
                raise RuntimeError(f"{name}: HTTP {st} {data[:200]!r}")
            latencies.append(dt)
        elapsed = time.perf_counter() - start
        if validate:
            validate(data)
        latencies.sort()
        return {
            "requests": iterations,
            "req_per_s": round(iterations / elapsed, 1) if elapsed > 0 else 0.0,
            "p50_ms": round(percentile(latencies, 50), 3),
            "p95_ms": round(percentile(latencies, 95), 3),
            "min_ms": round(latencies[0], 3),
            "max_ms": round(latencies[-1], 3),
        }
    finally:
        client.close()


def measure_concurrent(name, port, path, iterations, readers):
    total = iterations * readers
    latencies = []
    errors = []
    lock = threading.Lock()

    def reader():
        client = Client(port, timeout=60)
        local = []
        try:
            for _ in range(iterations):
                s = time.perf_counter()
                st, _, data = client.request("GET", path)
                dt = (time.perf_counter() - s) * 1000.0
                if st != 200:
                    with lock:
                        errors.append(f"HTTP {st} {data[:160]!r}")
                    continue
                local.append(dt)
        except Exception as exc:  # noqa: BLE001
            with lock:
                errors.append(repr(exc))
        finally:
            client.close()
        with lock:
            latencies.extend(local)

    threads = [threading.Thread(target=reader) for _ in range(readers)]
    start = time.perf_counter()
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    elapsed = time.perf_counter() - start
    if errors:
        raise RuntimeError(f"{name}: failures ({len(errors)}), first: {errors[0]}")
    latencies.sort()
    got = len(latencies)
    return {
        "requests": got,
        "readers": readers,
        "req_per_s": round(got / elapsed, 1) if elapsed > 0 else 0.0,
        "p50_ms": round(percentile(latencies, 50), 3),
        "p95_ms": round(percentile(latencies, 95), 3),
        "min_ms": round(latencies[0], 3),
        "max_ms": round(latencies[-1], 3),
    }


def validate_events(data, label, expect_nonempty=True):
    parsed = json.loads(data.decode("utf-8"))
    rows = parsed.get("data")
    if not isinstance(rows, list):
        raise RuntimeError(f"{label}: response missing data list")
    if expect_nonempty and not rows:
        raise RuntimeError(f"{label}: expected non-empty results")
    return rows


def main():
    parser = argparse.ArgumentParser(description="Benchmark PostHook HTTP list/search/audit paths.")
    parser.add_argument("binary", nargs="?", default=os.environ.get("POSTHOOK_BIN"))
    parser.add_argument("--events", type=int, default=DEFAULT_EVENTS)
    parser.add_argument("--iterations", type=int, default=DEFAULT_ITERATIONS)
    parser.add_argument("--concurrency", type=int, default=DEFAULT_CONCURRENCY)
    parser.add_argument("--readers", type=int, default=DEFAULT_READERS)
    parser.add_argument("--port", type=int, default=int(os.environ.get("POSTHOOK_BENCH_PORT", DEFAULT_PORT)))
    args = parser.parse_args()

    binary = args.binary
    if not binary:
        binary = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "ph")
    if not os.path.isabs(binary):
        binary = os.path.abspath(binary)
    if not os.path.isfile(binary) or not os.access(binary, os.X_OK):
        print(f"bench-db: binary not found or not executable: {binary}", file=sys.stderr)
        return 1
    if args.events < 4:
        print("bench-db: --events must be at least 4", file=sys.stderr)
        return 1
    if args.iterations < 1 or args.concurrency < 1 or args.readers < 1:
        print("bench-db: iterations/concurrency/readers must be >= 1", file=sys.stderr)
        return 1
    if not port_available(args.port):
        print(f"bench-db: port {args.port} is already in use; pass --port", file=sys.stderr)
        return 1

    tmp_root = os.environ.get("POSTHOOK_TEST_TMP_ROOT", "/tmp/opencode")
    os.makedirs(tmp_root, exist_ok=True)
    root = tempfile.mkdtemp(prefix="agent-backend-bench-", dir=tmp_root)
    srv = None
    try:
        srv = Server(binary, root, args.port)
        client = Client(args.port, timeout=30)
        ep_id, audit_rows = preflight_create(client, "bench-hook", args.events)
        client.close()

        print(f"bench-db: ingesting {args.events} events with {args.concurrency} workers...", file=sys.stderr)
        ingest = ingest_events(args.port, "bench-hook", args.events, args.concurrency)
        mid = args.events // 2
        start_ms = ingest["window_start_ms"]
        end_ms = ingest["window_end_ms"]
        if end_ms <= start_ms:
            end_ms = start_ms + 1

        paths = {
            "list baseline": "/api/v1/events?limit=50",
            "search q body": "/api/v1/events?q=" + urllib.parse.quote(f"bodyneedle-{mid}") + "&limit=50",
            "search q header": "/api/v1/events?q=" + urllib.parse.quote(f"headerneedle-{mid}") + "&limit=50",
            "event_type filter": "/api/v1/events?event_type=push&limit=50",
            "time range": f"/api/v1/events?from_ms={start_ms}&to_ms={end_ms}&limit=50",
            "audit list": "/api/v1/audit?limit=50",
        }
        results = {}
        for name, path in paths.items():
            validate = None
            if name == "search q body":
                def validate(data):
                    rows = validate_events(data, name)
                    if len(rows) != 1 or rows[0]["event_type"] not in ("push", "issues"):
                        raise RuntimeError(f"{name}: expected unique match, got {len(rows)} rows")
            elif name == "search q header":
                def validate(data):
                    rows = validate_events(data, name)
                    if len(rows) != 1:
                        raise RuntimeError(f"{name}: expected unique match, got {len(rows)} rows")
            elif name == "event_type filter":
                def validate(data):
                    rows = validate_events(data, name)
                    if any(r.get("event_type") != "push" for r in rows):
                        raise RuntimeError(f"{name}: non-push row returned")
            elif name in ("list baseline", "time range", "audit list"):
                validate = lambda data, n=name: validate_events(data, n, expect_nonempty=(n != "audit list" or audit_rows > 0))
            results[name] = measure_sequential(name, args.port, path, args.iterations, validate)
            results[name]["p50_ms"] = round(results[name]["p50_ms"], 3)
        results["concurrent list readers"] = measure_concurrent(
            "concurrent list readers", args.port, "/api/v1/events?limit=50", args.iterations, args.readers
        )

        # Print concise table
        print("")
        print(f"PostHook bench: events={args.events} iterations={args.iterations} "
              f"ingest_concurrency={args.concurrency} readers={args.readers}")
        print(f"Ingest: {ingest['events']} events in {ingest['elapsed_s']}s "
              f"({ingest['req_per_s']} req/s, p50 {ingest['p50_ms']} ms, p95 {ingest['p95_ms']} ms)")
        print("")
        header = f"{'benchmark':<26} {'requests':>8} {'req/s':>10} {'p50 ms':>9} {'p95 ms':>9}"
        print(header)
        print("-" * len(header))
        for name, res in results.items():
            print(f"{name:<26} {res['requests']:>8} {res['req_per_s']:>10.1f} "
                  f"{res['p50_ms']:>9.2f} {res['p95_ms']:>9.2f}")
        print("")
        output = {
            "binary": binary,
            "events": args.events,
            "iterations": args.iterations,
            "ingest_concurrency": args.concurrency,
            "readers": args.readers,
            "endpoint_id": ep_id,
            "audit_endpoints_created": audit_rows,
            "ingest": ingest,
            "results": results,
        }
        print(json.dumps(output, indent=2))
        return 0
    except Exception as exc:  # noqa: BLE001
        print(f"bench-db: FAIL: {exc}", file=sys.stderr)
        traceback.print_exc()
        if srv is not None:
            print("--- server log tail ---", file=sys.stderr)
            print(srv.log_tail(), file=sys.stderr)
        return 1
    finally:
        if srv is not None:
            srv.stop()
        shutil.rmtree(root, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
