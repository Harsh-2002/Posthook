# PostHook guide

Webhook server written fully in Blood with an embedded Svelte console, management CLI, and SQLite storage in one executable.

Receive any HTTP request on a capability URL, keep the exact bytes, verify provider signatures,
deduplicate, filter, fan out to signed destinations with durable retries, and inspect or replay
everything from the operator console or API.

- **Backend:** Blood 0.0.25 (`posthook` package under `src/`), `pkg/http`, `sql` + `sql.sqlite`
  (pure-Blood SQLite, no FFI), Argon2id password hashing, AES-256-GCM secret sealing.
- **Console:** SvelteKit 3 SPA under `ui/`, built statically and served by the Blood binary.
- **Product and design contracts:** [`PRODUCT.md`](../PRODUCT.md), [`DESIGN.md`](../DESIGN.md),
  [`docs/API.md`](./API.md).

This is a v0.1 single-owner MVP. Blood is pre-alpha and its crypto/TLS are unaudited; see
[Security and limits](#security-and-limits).

![PostHook operator console showing the overview with demo webhook data](./console.png)

## Install and deploy

Build requirements: Linux x86-64 (Haswell/Zen or newer) with Clang 16+ and `blood` 0.0.25 on
`PATH`; Node.js 26+ with npm for building the console.

`scripts/build.sh` builds the Svelte console and embeds every built asset into the Blood binary, so
the compiled `ph` file is self-contained: server, console, API, management CLI, and assets in one
executable. At runtime only `ph`, a SQLite database, and its master key are needed.

The install script calls that build, installs the single binary, writes an environment file, and —
when run as root on a systemd host — installs and starts a hardened `posthook.service`. Re-running
it keeps your existing database, master key, and env file unless you pass `--force-env`.

```sh
# System service (root + systemd): installs to /usr/local/bin/ph, /etc/posthook, /var/lib/posthook
sudo ./scripts/install.sh

# Unprivileged local install: ~/.local/bin/ph, ~/.config/posthook, ~/.local/share/posthook
./scripts/install.sh
```

Options: `--prefix DIR`, `--data-dir DIR`, `--config-dir DIR`, `--addr ADDR`, `--port PORT`,
`--base-url URL`, `--user USER`, `--systemd` / `--no-systemd`, `--force-env`, `--skip-build`. Run
`./scripts/install.sh --help` for details.

A default root install creates:

| Path | Purpose |
| --- | --- |
| `/usr/local/bin/ph` | Self-contained server, console, and CLI binary (no asset directory needed). |
| `/etc/posthook/posthook.env` | `POSTHOOK_*` environment file (mode `640`). |
| `/var/lib/posthook/` | SQLite database + generated `<db>.master.key` (keep both backed up). |
| `/etc/systemd/system/posthook.service` | Runs `ph serve` as the `posthook` system user. |

Open the Base URL (default `http://127.0.0.1:8787`). On first start PostHook redirects to `/setup`
to create the single owner account (password at least 12 characters); after that sign in at
`/login`. Complete setup before exposing a private instance to an untrusted network.

### Reverse proxy and TLS

Terminate TLS in front of PostHook (Caddy example):

```caddyfile
hooks.example.com {
	reverse_proxy 127.0.0.1:8787
}
```

Set `POSTHOOK_BASE_URL=https://hooks.example.com` in `/etc/posthook/posthook.env`, then
`sudo systemctl restart posthook`. Keep `POSTHOOK_ADDR=127.0.0.1` so the server is only reachable
through the proxy. Back up the database (`posthook.db` plus any `-wal`/`-shm` files) and
`posthook.db.master.key` separately with the fail-closed offline scripts below; losing the master
key makes stored endpoint/destination secrets unrecoverable. Bundled SQLite has no online
backup/VACUUM INTO helper—stop PostHook before copying (never copy the main file while WAL writes
are in flight).

### Backup and restore (single node)

Backups require stopping the server first. `scripts/backup.sh` fails closed if any process holds
the database, WAL/SHM files, or master key open, if a rollback journal exists, or if source files
change during copying.

```sh
sudo systemctl stop posthook
./scripts/backup.sh --db /var/lib/posthook/posthook.db \
  --out /var/backups/posthook-$(date -u +%Y%m%dT%H%M%SZ) \
  --ph /usr/local/bin/ph
sudo systemctl start posthook

# Restore into a new/empty directory (--force replaces only managed PostHook files):
./scripts/restore.sh --backup /var/backups/posthook-... \
  --target /var/lib/posthook-restored \
  --ph /usr/local/bin/ph
```

Artifacts are mode-0700 directories with mode-0600 files: `manifest.txt` (format, timestamps,
`key_source`, and per-file SHA-256/size/mode/mtime), `posthook.db`, optional `-wal`/`-shm` files,
and `posthook.db.master.key` when the key is file-based. If `POSTHOOK_MASTER_KEY` is used, the
manifest records `key_source=env` and the key value is not copied—back it up separately. Restore
validates the manifest, exact file set, hashes, sizes/modes, key consistency, and `ph doctor`
integrity on a throwaway copy before writing; it refuses non-empty targets unless `--force`.

### Choose a mode

Private mode is the default. Public mode is enabled by adding `POSTHOOK_PUBLIC=1` to the env file
and restarting. Both modes have the same console, API, CLI, SSE stream, ingress, routes, deliveries,
dead letters, settings, and API key features — **only the authentication layer differs**:

| | Private (default) | Public (`POSTHOOK_PUBLIC=1`) |
| --- | --- | --- |
| Console, API, CLI, SSE, ingress | All features | All features |
| Owner sign-up (`/setup`), sign-in (`/login`), sign-out | Required | Disabled; console opens directly |
| CSRF + session cookie on browser mutations | Enforced | Not required |
| API keys | Required for CLI/API access | Optional; no key needed |
| Rate limits, validation, destinations, retries, dead letters | Same | Same |

## Run from source

```sh
# Build console + embed assets + compile self-contained binary
./scripts/build.sh

# Run with no external web directory
mkdir -p data
POSTHOOK_ADDR=127.0.0.1 POSTHOOK_PORT=8787 \
POSTHOOK_DB=./data/posthook.db \
POSTHOOK_BASE_URL=http://127.0.0.1:8787 \
./ph
```

`scripts/build.sh --skip-ui` reuses an existing `ui/build`. For fast frontend iteration only, set
`POSTHOOK_WEB_DIR=./ui/build` to serve files from disk instead of the embedded copy. `blood check`,
`blood test`, and `blood lint` work without rebuilding the console; `scripts/build.sh` is the
canonical binary build.

Open the URL and finish first-run setup at `/setup`, then create an endpoint and send a request to
its generated ingress URL. Frontend checks: `cd ui && npm run check && npm run test:unit`.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `POSTHOOK_ADDR` | `127.0.0.1` | Listen IPv4 address (`0.0.0.0` for all interfaces). |
| `POSTHOOK_PORT` | `8787` | Listen port. |
| `POSTHOOK_DB` | `posthook.db` | SQLite database path. WAL files appear alongside it. |
| `POSTHOOK_WEB_DIR` | unset (embedded console) | Optional development override to serve static files from a directory instead of the embedded console. |
| `POSTHOOK_BASE_URL` | `http://127.0.0.1:<port>` | Externally reachable origin, used on first start to seed Settings → Base URL. Later changes go through Settings. |
| `POSTHOOK_PUBLIC` | `0` | Set `1`/`true` for public mode: no authentication, no setup, no CSRF. `POSTHOOK_ACCESS=public` is also accepted. |
| `POSTHOOK_MASTER_KEY` | generated file `<db>.master.key` | 32-byte key, base64 or base64url. Encrypts endpoint/destination secrets and extra headers at rest. Back it up separately from the database. |

CLI: `ph` or `ph serve` runs the server, `ph --version` prints the version,
`printf '%s\n' 'new-password' | ph reset-password [username]` resets the owner password and
revokes all sessions (uses `POSTHOOK_DB`), and `ph doctor` inspects the local database named by
`POSTHOOK_DB` without starting the server, applying migrations, or creating a missing master key.
`ph doctor` checks database presence, master-key source/presence, `PRAGMA integrity_check`, the
12 application tables, `schema_migrations` versions/checksums, and row counts; it exits non-zero on
problems and never prints secrets. Run it with the server stopped or under normal WAL concurrency.
`ph help` lists the management CLI.

## CLI

The same binary is also a management CLI over the HTTP API. It works in public mode without
credentials and in private mode with an API key (create one under **API keys** in the console).

```sh
export POSTHOOK_URL=http://127.0.0.1:8787
export POSTHOOK_API_KEY=phk_...          # omit in public mode; or pass --api-key

ph status
ph overview
ph endpoints create "Stripe production" --slug stripe-production --preset stripe
ph endpoints list
ph endpoints delete ep_...
ph events --endpoint ep_...
ph events get evt_...
ph events replay evt_...
ph deliveries --status dead
ph dead-letters retry dlv_...
ph destinations test dst_...
ph keys create "CI runner" --preset operator
ph settings
ph api GET /api/v1/overview

# Send a test webhook to an ingress slug or full URL (development/testing)
ph send stripe-production --body '{"hello":"world"}' --header "X-Event: test"
```

`ph endpoints create` uses a random UUIDv7 ingress slug unless `--slug <slug>` is supplied (custom
slugs follow the same lowercase letter/number/hyphen/underscore rules and reserved-path checks as
the API and console).

Output is JSON so it composes with shell tooling and `jq`. Global options: `--url` (overrides
`POSTHOOK_URL`, then `POSTHOOK_BASE_URL`, then `http://127.0.0.1:$POSTHOOK_PORT`) and `--api-key`
(overrides `POSTHOOK_API_KEY`).

Local-only commands (no server or API key; `POSTHOOK_DB` selects the database):

```sh
ph doctor                                   # read-only database/key/schema/integrity diagnostics
printf '%s\n' 'new-password' | ph reset-password [username]
```

## What is implemented (v0.1)

- **Access modes:** private (default) and public (`POSTHOOK_PUBLIC=1` or `POSTHOOK_ACCESS=public`).
  Both expose the same features; only authentication differs. Private mode has first-run owner
  sign-up, owner sign-in/out, Argon2id passwords, `HttpOnly; SameSite=Lax` session cookie (`Secure`
  when Base URL is `https://`), CSRF token + Origin check for cookie mutations, API keys
  (`phk_<prefix>_<secret>`) with `read`, `replay`, `manage`, `keys` scopes, expiry and revocation.
  Public mode disables authentication entirely: the API is open, the console opens straight to the
  overview, and `/setup`/`/login` redirect there. Tokens are stored hashed; secrets are sealed with
  AES-256-GCM and only revealed once at creation/rotation.
- **Endpoints:** create/list/get/patch/delete, pause/resume, unique direct-root `/{slug}` ingress
  URLs (no `/in/` prefix; random UUIDv7 by default, optional custom slug on create/edit, one-click
  **Rotate URL** confirmed; old URL returns 404 immediately; routes, events, deliveries, and secret
  stay), request verification presets **PostHook**, **GitHub**, **Stripe** and **none**, signing
  secret generation/rotation with previous-secret grace window, reject-invalid toggle, synthetic
  test-event endpoint. Slugs allow lowercase letters, numbers, hyphens, and underscores (1–64
  chars, alphanumeric ends); reserved console/API paths are rejected. Deleting an endpoint
  permanently removes its routes, events, deliveries, and attempts from the header Delete action
  with confirmation.
- **Ingress:** any method accepted at the endpoint's generated ingress URL; exact raw bytes,
  headers, query, method and
  content type stored; provider signatures verified in constant time before storage; GitHub
  (`X-GitHub-Delivery`/`X-GitHub-Event`) and Stripe (`id`/`type`) metadata extraction; idempotency
  via provider ID or `Idempotency-Key`/`X-Posthook-Idempotency-Key` with duplicate counter;
  configurable max payload (16 KiB–10 MiB); 404/503/401/413/503 mappings.
- **Routes:** per-endpoint rules with enabled toggle, deterministic filters (`all`/`any` over
  method, path, header, query, JSON body fields; `equals`, `does_not_equal`, `contains`,
  `starts_with`, `exists`, `does_not_exist`), filter preview against recent events, `original`
  or `envelope` transform, multi-destination fan-out.
- **Destinations:** reusable HTTP(S) targets with method POST/PUT/PATCH, extra headers
  (write-only, sealed), optional timeout override, public/private SSRF policy and per-destination
  HTTP opt-in, signing secret (generated or supplied, rotate), pause/resume, send-test-request,
  delete protection while referenced by routes.
- **Delivery engine:** SQLite outbox; event + deliveries created atomically; worker pool
  (`concurrent_deliveries`, default 16) claims due deliveries with ownership token, claim epoch and
  lease; attempts performed outside DB transactions; conditional fenced completion; automatic
  retry with exponential backoff and ±10% jitter, `Retry-After` for 429/503, max attempts; 2xx
  delivered, other 4xx/3xx permanent dead, 408/425/429/5xx/transport errors retryable; startup and
  periodic lease recovery; response capture (16 KiB prefix, 256 KiB client cap); redacted request
  headers snapshot; attempt history; manual retry (bypasses backoff and does not count against
  automatic attempts), stop retries, bulk retry/stop, dead-letter delete.
- **Events:** cursor-paginated search/filter list with case-insensitive full-text search across ID,
  external ID, event type, path, query, headers, and body text (`q`), exact `event_type`, method,
  signature state, and inclusive `from_ms`/`to_ms` bounds; detail with parsed headers/body (UTF-8
  text or base64), raw body download, single and bulk replay re-evaluating current routes and
  skipping active duplicates by default. Search is parameterized `LIKE` with escaped `%`/`_`/`!`
  (no FTS index), bounded to 256 bytes; migration v2 adds `(event_type, received_at_ms)` indexes.
- **Overview:** real 24-hour counts, queue depth/oldest queued age, needs-attention deliveries, live
  recent events, next retries, busiest endpoints and hourly received/delivered/dead series.
- **Live updates:** one shared Server-Sent Events connection (`GET /api/v1/stream` via
  `EventSource`) pushes `ready`, `event.received`, `delivery.updated` and `config.updated` frames.
  The console refreshes affected views on those events (and performs a client-side REST resync
  after reconnects); there is no API polling and no manual pause control. A connection warning
  appears only while reconnecting or offline.
- **Settings:** base URL, retention, payload/rate limits, timeouts, retry policy, concurrency, HTTP
  destinations toggle, signing header names, tolerance, rotation grace, require-signing-secret;
  Account password change in private mode (keeps the current session, signs out other sessions).
- **Console:** Signal Ledger design system (light/dark, responsive desktop/tablet/phone, inline SVG
  icons, locally bundled Barlow + IBM Plex Mono), setup/login, onboarding, overview, endpoints and
  event inspector with URL-synced search/event-type/time filters, route/filter editor with filter
  preview and an unsaved-changes guard, destinations, deliveries/attempts, dead letters,
  API keys, settings, audit log viewer, keyboard shortcuts, offline banner and safe shell service
  worker. Rotate-URL and delete actions require confirmation. Public mode opens directly and hides
  setup/login/sign-out without showing mode labels in the console.
- **CLI:** management CLI on the same binary for status, endpoints, events, replays, deliveries,
  dead letters, routes, destinations, API keys, settings, generic API calls, ingress test sends,
  local `doctor` diagnostics, and `reset-password`; works in public mode without keys and in private
  mode with scoped API keys.
- **Audit log:** `GET /api/v1/audit` filters by action, actor type, resource type/ID, and time
  range; the console has a dedicated **Audit log** page under Configure/More that refreshes on
  configuration SSE updates. Audit writes are best-effort and metadata never includes secrets,
  tokens, or ingress slugs.
- **Operations:** one embedded-console binary, `/healthz`, `/readyz`, unauthenticated aggregate
  Prometheus `/metrics`, security headers with CSP hashes generated from the build, static SPA
  fallback to `200.html`, migration v2 search/audit indexes, retention purge for expired events and
  dead letters (background tick), graceful shutdown draining up to 5 s, `ph doctor`, GitHub Actions
  CI, and `scripts/smoke.sh` embedded-binary smoke tests.

## Architecture

```
ui/ (SvelteKit 3 SPA) ──build──► ui/build (200.html + _app/immutable + assets)
                                      │ scripts/embed-ui.mjs + scripts/build.sh
                                      ▼
     src/embedded_ui.blood (build-time generated) ──► self-contained ph binary
Blood binary: src/main.blood ── http.Exchange (src/web.blood) + SseHub.Memory
   ├── /{slug}[/...]   → ingest.blood (existing endpoint slugs; console/API reserved paths win):
   │                      verify signature → store_event transaction → 202; publishes event.received
   ├── /api/v1/stream  → SSE subscription (src/stream.blood topic); ready + live frames
   ├── /api/v1/*       → api*.blood: session/API-key auth → scope + CSRF → handlers
   ├── /healthz,/readyz,/metrics → health and aggregate Prometheus metrics
   └── everything else → embedded console assets, SPA fallback
SQLite (WAL, sql.sqlite/bsqlite): 12 application tables + schema_migrations
   (src/db.blood: SCHEMA_V1 frozen; migration v2 adds search/audit indexes)
Worker pool (src/delivery.blood): claim fenced due deliveries → HTTP attempt → finish/backoff
   └─ publishes delivery.updated on queue/attempt/delivery/retry/dead transitions
Maintenance task: purge expired events / dead letters every 60 s
```

Key files under `src/`: `db.blood` (schema + settings + rows), `security.blood` (HMAC, Argon2id,
AES-GCM sealing, tokens, URL/SSRF checks), `filters.blood` (filter evaluation + envelope),
`ingest.blood` (ingress + event transaction), `delivery.blood` (outbound attempts + workers),
`auth.blood` (sessions + auth), `stream.blood` (SSE publishers), `api*.blood` (management API,
including `api_audit.blood`), `metrics.blood` (Prometheus rendering), `web.blood` (Exchange routes +
embedded/static files), `cli.blood` (management CLI), `doctor.blood` (local database diagnostics),
`main.blood` (config, wiring), `embedded_ui.blood` (committed stub replaced during
`scripts/build.sh`). See [`API.md`](./API.md) for the exact JSON API and SSE contract.

### Repository layout

- `src/` — Blood backend (single binary, embedded console, management CLI, tests).
- `ui/` — SvelteKit 3 operator console source, scripts and PWA assets.
- `scripts/` — `build.sh` (console + embedded single binary), `embed-ui.mjs` (asset generator),
  `install.sh` (local or systemd deployment), `smoke.sh` (embedded-binary smoke test),
  `backend-e2e.py` / `cli-e2e.sh` / `security-e2e.py` (API, CLI, adversarial security suites),
  `backup.sh` / `restore.sh` + `test-backup.sh` / `test-install.sh` (fail-closed offline backup,
  restore, install/systemd validation), `bench-db.py` (search/audit volume benchmark).
- `ui/e2e/` + `ui/playwright.config.ts` — Playwright E2E and axe checks across Chromium, Firefox,
  WebKit (desktop + mobile, light/dark, public/private flows, PWA assets/offline fallback).
- `.github/workflows/ci.yml` — backend checks, API/CLI/security/backup/install integration,
  console checks/build, embedded-binary smoke test, and Playwright E2E + axe matrix.
- `docs/` — API reference and README screenshot.
- `PRODUCT.md`, `DESIGN.md`, `SECURITY.md`, `AGENTS.md` — product, design system, security policy
  and AI-agent working instructions.
- Generated/ignored: `ui/build/`, `ph`, `.svelte-kit/`, `node_modules/`, `data/`, databases, keys.

## Performance and footprint

SQLite tuning: WAL, `synchronous = NORMAL`, `foreign_keys = ON` and `busy_timeout = 5000` from
the SQLite layer, plus writer `cache_size = -32768` (32 MiB) and `wal_autocheckpoint = 2000`
(~8 MiB WAL). The local database is opened in trusted mode for write speed; keep it operator-owned
(mode `0600`). Event and delivery list queries bound the ordered window first and use the matching
index so latency stays flat as tables grow.

Measured on a 6 vCPU Debian host with the load generator on the same machine over loopback (final
build, up to 22k events; numbers are indicative and exclude public-internet latency/TLS):

| Workload | Result | Server memory / CPU |
| --- | --- | --- |
| 20,000 ingress POSTs, 64 concurrent | 361 req/s, 100% `202`; p50 142 ms, p99 604 ms | CPU 88% (one core); RSS 17.9 → 65.8 MiB |
| 5,000 event-list reads, 32 concurrent | 2,076 req/s; p50 14.8 ms, p99 29.8 ms; 0 errors | CPU ~104%; RSS 66 MiB |
| 200 concurrent SSE clients | ready in 44 ms; broadcast to all 200 in 14 ms; 0 dropped | RSS +0.1 MiB; 200 FDs released on close |
| 2,000 events delivered to one local signed destination | 2,000 attempts, 0 signature failures; 14.8 s end-to-end send + delivery | CPU ~124% while workers ran; RSS 76 → 82.7 MiB |
| 2,000 static UI requests, 32 concurrent (embedded console) | 10,447 req/s; p99 14.2 ms | CPU ~153%; RSS 82.7 MiB |
| Failing destination: 12 events, `max_attempts=2` | 24 attempts → 12 dead letters in ~1.5 s; retry and stop returned 200 | — |
| Graceful restart under load | shutdown 0.8 s, restart 55 ms; all event/delivery/attempt counts persisted | RSS 18.4 MiB after restart |

Footprint: `ph` binary **~9.8 MB** (9.3 MiB) with the console embedded (~643 KB raw assets); fresh DB + WAL + SHM **~245 KB**;
20,000 events ≈ **19.2 MB DB + 3.7 MB WAL** during load; 22,014 events + 2,012 deliveries/2,024
attempts ≈ **25.3 MB DB** after graceful checkpoint (WAL 0; up to ~6.8 MB WAL during load). Expect
roughly 1–1.5 KB per stored event including its body and delivery/attempt rows. Idle RSS is about
16–18 MiB; the 32 MiB SQLite writer cache is the main contributor to the ~83 MiB peak under load.

### Search and audit query benchmark

Measured on a local Debian host with `scripts/bench-db.py` on a stub binary (no console assets) and
10,000 stored JSON events, 25 iterations per query, loopback, 2026-12-30. Numbers are indicative
single-node results:

| Workload | Requests | req/s | p50 ms | p95 ms |
| --- | ---: | ---: | ---: | ---: |
| Ingest (10,000 events, concurrent) | 10,000 | 330.3 | 15.91 | 35.06 |
| Event list baseline | 25 | 612.4 | 1.32 | 3.21 |
| Search `q` in body | 25 | 17.5 | 56.27 | 64.28 |
| Search `q` in headers | 25 | 17.2 | 57.91 | 60.34 |
| `event_type` filter (indexed) | 25 | 703.9 | 1.25 | 2.34 |
| Time range filter (indexed) | 25 | 865.4 | 1.04 | 2.03 |
| Audit list | 25 | 2140.9 | 0.42 | 0.81 |
| 4 concurrent list readers | 100 | 1337.0 | 2.15 | 4.51 |

The LIKE-based full-text scan (`q` over body/headers) is the slow path (~17 req/s at 10k events);
indexed filters and audit queries are sub-millisecond at this volume. `blood test` includes a
v1→v2 populated-database migration preservation test.

## Security and limits

- **Pre-alpha dependencies:** Blood and its `std.crypto`, `pkg/http` TLS and related crypto are
  explicitly unaudited. Terminate public TLS at a reverse proxy (for example Caddy) and keep the
  Blood process on a private interface; do not expose the binary directly to the public internet.
- **Secrets at rest:** endpoint/destination secrets and extra headers are AES-256-GCM sealed with
  the master key; API/session/CSRF tokens are hashed. The master key file is mode `0600`; back it
  up separately from the database. Losing it makes stored secrets unrecoverable.
- **SSRF:** destinations are validated on save (`https://` required unless HTTP is explicitly
  enabled for the destination; cloud metadata names and link-local addresses always rejected;
  private/loopback hosts require the private policy; IPv4/IPv6 literals including IPv4-mapped
  IPv6 are parsed and non-canonical numeric IPv4 aliases such as decimal, hex, octal, and
  shorthand forms are rejected). The outbound client is configured with
  `allow_http`/`allow_private_ips` enabled so those validated targets work; DNS names are resolved
  by the HTTP client and not pinned/checked against private ranges at delivery time. Treat
  destination creation as an owner-only trusted action until DNS pinning is added.
- **Rate limits:** ingress rate limiting is in-memory per endpoint (resets on restart), and
  login/setup/password-change attempts are rate limited per process. There are no per-IP/global
  rate limits or per-route retry overrides. API-key `last_used_at` is updated at most once per
  minute per key; sessions idle-expire after 7 days of inactivity (sliding) and always expire after
  30 days.
- **Ingress URLs:** capability URLs are `{base_url}/{slug}` directly at the origin root, with
  optional subpaths accepted for an existing slug. Console/API/operations paths are reserved and
  cannot be chosen as slugs; `/in/*` is rejected. Anyone with the slug can send events unless
  request verification rejects them.
- **Search and audit:** full-text event search uses parameterized `LIKE` over the ordered candidate
  window (including raw headers JSON and body text), not an FTS index; query terms are limited to
  256 bytes and wildcard characters are escaped. Audit entries are best-effort, unfiltered metadata
  is `{}`, no secrets/slugs are written, and there is no automatic audit-log retention purge.
- **Metrics:** `GET /metrics` is unauthenticated in both modes by design and exposes only aggregate
  counts/ages plus build version and mode (no IDs, slugs, URLs, or secrets). Protect it at the
  reverse proxy if that metadata is sensitive. `ph doctor` is local-only, reads the database
  without migrating, checks for the master key without creating one, and prints no secret values.
- **Live stream:** SSE is an in-memory hub inside the single process (no cross-process fan-out, no
  `Last-Event-ID` replay). On reconnect the console resyncs through the REST API; events arriving
  while disconnected are not replayed over the stream.
  Retention purge uses the settings and runs every 60 s.
- **At-least-once delivery:** retries, lease expiry, manual retries and replay can duplicate
  deliveries. `X-Posthook-Delivery` is stable across attempts; timestamps/signatures are fresh per
  attempt. Redirects are not followed; 3xx is a permanent failure.
- **Public mode:** anyone who can reach the URL can read and change everything (endpoints,
  destinations, secrets shown once, API keys, settings, replays). Use it only on a trusted network
  or behind a reverse-proxy access gate. Restart with the flag removed to return to private mode;
  the existing owner account and data are preserved.
- **Single node:** one process/one SQLite database; there is no cross-process leadership lock.
  Use a process supervisor and keep a single instance per database file. Acknowledgements are
  written before the 202 response; SQLite runs in WAL with `synchronous = NORMAL` (a power loss can
  lose very recent commits), a 32 MiB writer page cache and 2000-page WAL autocheckpoint. The
  database file is opened in SQLite trusted mode, so keep it operator-owned (`0600`) and do not
  share it with untrusted writers.
- **Compatibility:** ingress accepts any method on the capability URL. API keys do not authenticate
  ingress. Session auth is browser-only; scripts should use API keys with the needed scope.

## Development and verification

```sh
blood pkg fetch             # fetch/verify locked Blood packages (also done by scripts/build.sh)
blood check
blood test
blood lint
./scripts/build.sh          # verifies packages, builds ui/build, embeds assets, produces self-contained ph

cd ui
npm run check                    # must stay 0 errors, 0 warnings
npm run lint
npm run test:unit
npm run build
npx playwright install chromium firefox webkit   # first time/after Playwright upgrade
POSTHOOK_BIN=../ph npm run test:e2e              # Playwright + axe, all 3 engines
cd ..

# Full integration suites against the built binary (stub binary is fine for API/CLI/security/ops)
python3 scripts/backend-e2e.py ./ph
./scripts/cli-e2e.sh ./ph
python3 scripts/security-e2e.py ./ph
./scripts/test-backup.sh ./ph
./scripts/test-install.sh ./ph
python3 scripts/bench-db.py ./ph --events 10000 --iterations 25 --concurrency 8
```

`blood build posthook.main -o ph` alone compiles with the stub embedded assets (useful for API/CLI
work only); use `scripts/build.sh` for any binary that should serve the console. Run
`blood test` for backend behavior/security/migration tests and UI checks for frontend changes.
`backend-e2e.py` covers public/private auth, CRUD, events/search/replay, deliveries/dead letters,
audit/metrics and negative cases; `security-e2e.py` covers CSRF/scopes/SSRF/signatures/rate limits/
headers/anonymization; `backup.sh`/`restore.sh` are tested by `test-backup.sh`; `test-install.sh`
validates local install plus systemd unit generation (in a namespace when available).

After `./scripts/build.sh`, `./scripts/smoke.sh ./ph` (optionally pass a port) starts the binary
with a temporary database and no `POSTHOOK_WEB_DIR`, then checks the embedded console/CSP/PWA, CLI,
SSE ready frame, direct-root ingress, UUIDv7 default/custom/renamed slugs, `/in/` rejection,
full-text/header search, event-type and time filters, URL rotation, audit API, Prometheus metrics,
and offline `ph doctor`. CI (`.github/workflows/ci.yml`) runs:
- `backend`: `blood check`/`lint`/`test` (16 tests incl. populated v1→v2 migration preservation).
- `integration`: stub binary build + backend API E2E, full CLI E2E, 169-check security E2E,
  75-check backup/restore test, install/systemd unit test.
- `ui-and-smoke`: Node 26 console `check`/`lint`/`test:unit`/`build`, Playwright browsers,
  embedded binary build + smoke script, then 30 Playwright tests across Chromium/Firefox/WebKit
  (88 passed, 2 intentional Firefox/WebKit skips for the Chromium-only service-worker offline
  fallback test) including browser axe WCAG 2.2 A/AA scans over desktop, tablet rail, mobile,
  dialogs, the command palette, the mobile event filter sheet, and auth pages with 0 violations.

Deployment notes: run the single binary under a supervisor on a private address, put Caddy (TLS)
in front, set `POSTHOOK_BASE_URL=https://hooks.example.com`, mount the database + master key on
persistent storage, and back up both with `scripts/backup.sh` while the server is stopped (see
[Backup and restore](#backup-and-restore-single-node)). No console asset directory is required.

## License

MIT — see [LICENSE](../LICENSE).
