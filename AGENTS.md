# AGENTS.md

Instructions for AI coding agents working in the PostHook repository.

## What this project is

PostHook is a webhook server written in **Blood**: one self-contained binary with the **SvelteKit 3**
operator console embedded at build time, one **SQLite** database, and a management CLI (`ph`) in the
same executable. Private mode (default) adds single-owner auth; public mode (`POSTHOOK_PUBLIC=1`)
keeps every feature and differs only in authentication.

Read first when relevant: `README.md` (quick start), `docs/GUIDE.md` (install/run/CLI/architecture/limits), `docs/API.md` (exact API/SSE contract),
`PRODUCT.md` (behavior), `DESIGN.md` (Signal Ledger UI system), `SECURITY.md`.

## Repository map

- `src/*.blood` — backend: `main` config/wiring, `web` HTTP exchange + embedded/static UI serving
  (+ `/healthz`, `/readyz`, `/metrics`), `metrics` Prometheus rendering, `ingest`, `delivery`,
  `api*` handlers (`api_audit` audit log), `auth`, `stream` SSE, `db` schema/migrations, `views`,
  `filters`, `security`, `cli`, `doctor` local DB diagnostics, tests (`behavior_tests.blood`,
  `security_tests.blood`).
- `src/embedded_ui.blood` — committed **stub**; `scripts/build.sh` temporarily replaces it with
  generated base64 assets and restores the stub on exit. Never edit it by hand.
- `ui/` — SvelteKit 3 SPA (`ui/src/lib/components`, `ui/src/routes`, stores, API client, styles);
  committed Playwright + axe suite in `ui/e2e/` with `ui/playwright.config.ts`.
  CRITICAL UI rules: SSE only (no polling), no global live/pause control, Signal Ledger tokens,
  responsive 320–1440, light/dark.
- `scripts/build.sh` — canonical build: verify Blood packages → UI build → embed assets → `blood build` → self-contained `ph`.
- `scripts/embed-ui.mjs` — walks `ui/build` and generates `src/embedded_ui.blood`.
- `scripts/install.sh` — local (`~/.local`) or root systemd install of the single binary.
- `scripts/smoke.sh` — embedded-binary smoke test (temp DB, no `POSTHOOK_WEB_DIR`).
- `scripts/backend-e2e.py`, `scripts/cli-e2e.sh`, `scripts/bench-db.py` — full HTTP API E2E,
  complete CLI command E2E, and large-volume search/audit benchmark (accept a binary path).
- `scripts/security-e2e.py` — adversarial auth/CSRF/scopes/SSRF/rate-limit/headers/anonymization checks.
- `scripts/backup.sh`, `scripts/restore.sh` — fail-closed offline backup and verified restore;
  `scripts/test-backup.sh`, `scripts/test-install.sh` cover backup/restore and install/systemd unit generation.
- `.github/workflows/ci.yml` — backend checks, API/CLI/security/ops integration, console
  checks/build, embedded-binary smoke test, and Playwright E2E + axe across Chromium/Firefox/WebKit.
- `docs/` — `GUIDE.md` (full operator/deployment guide), `API.md`, `console.png` (README screenshot, synthetic demo data).
- `ui/scripts/` — service-worker, CSP hash and icon generators used by `npm run build`.

## Build and checks

Requirements: `blood` 0.0.25, Node.js 26+/npm, Clang 16+.

```sh
# Backend static checks and tests (work without building the console)
blood pkg fetch      # fetch/verify locked Blood packages (scripts/build.sh does this too)
blood check
blood lint
blood test

# Frontend
cd ui
npm run check                      # must stay 0 errors, 0 warnings
npm run lint
npm run test:unit
npm run build
# Playwright + axe E2E against a built binary (all 3 engines; needs browsers installed)
POSTHOOK_BIN=/path/to/ph npm run test:e2e
cd ..

# Full standalone single binary (console embedded)
./scripts/build.sh                 # -> ./ph
./scripts/build.sh --skip-ui       # reuse ui/build
./scripts/smoke.sh ./ph            # embedded UI/API/CLI smoke test
python3 scripts/backend-e2e.py ./ph
./scripts/cli-e2e.sh ./ph
python3 scripts/security-e2e.py ./ph
./scripts/test-backup.sh ./ph && ./scripts/test-install.sh ./ph
```

Rules:

- **Single binary is a hard requirement.** Do not reintroduce a runtime dependency on `ui/build`
  or an asset directory. `POSTHOOK_WEB_DIR` is a development-only override; default runtime uses
  embedded assets and embedded CSP.
- Run backend and UI checks for changes touching both sides. Update `docs/API.md`, `docs/GUIDE.md` and `README.md` when API,
  env vars, scripts, or operator behavior changes.
- Do not commit build output or local state: `ph`, `ui/build/`, `.svelte-kit/`, `node_modules/`,
  `.blood/`, `data/`, `*.db*`, `*.master.key`, `.env*`, logs, or `.impeccable/`.
- `blood build posthook.main -o ph` alone uses stub assets (API/CLI only); use `scripts/build.sh`
  for anything serving the console.

## Backend conventions (Blood)

- Use the `blood` skill and 0.0.25 syntax (`pub`, `let`, `if x is .Some(v)`, `try/catch`,
  `sql"..."`/`sql.exec`, services via `needs { ... }`). Follow existing namespace/file placement.
- Routes: management API under `/api/v1/*` handled by `api.blood` dispatch + handlers; ingress at
  direct-root `/{slug}` (and `/{slug}/...` subpaths for an existing slug) in `ingest.blood`, with
  console/API/static reserved paths taking precedence and `/in/*` returning 404; SSE
  `/api/v1/stream` in `web.blood`/`stream.blood`; `/healthz`, `/readyz`, and aggregate Prometheus
  `/metrics` in `web.blood` (`metrics.blood` helpers). `/metrics` is unauthenticated in both modes
  and must never expose IDs, slugs, URLs, or secrets.
- Auth: `authenticate` in `auth.blood`; cookie sessions carry CSRF (`X-Posthook-CSRF`) plus
  Origin check for mutations; API keys use bearer `phk_...` with scopes. Public mode has no auth
  layer but must keep feature parity with private mode.
- SQLite: schema/migrations in `db.blood`; `sql.sqlite.Open` with WAL, tuned pragmas via
  `configure_sqlite`; use transactions (`sql.tx_write`) for multi-row writes. Parameterize values.
  Never edit an applied migration (`SCHEMA_V1` checksum is frozen); append new `sql.Migration`
  entries (v2 adds `event_type`/audit indexes). Event search is parameterized `LIKE ... ESCAPE '!'`
  with escaped `%`/`_`/`!` and a 256-byte term cap; `ph doctor` must read DB/key state without
  migrating or generating a master key and must not print secrets.
- Secrets: endpoint/destination secrets and extra headers are AES-256-GCM sealed with the master
  key; never log/print secrets, tokens, master keys, or raw untrusted bodies unnecessarily.
- Endpoint URLs: `ingress_url` is `{base_url}/{slug}` with no `/in/` prefix. New endpoints default
  to a random UUIDv7 slug; create/patch (and `ph endpoints create --slug`) accept an optional custom
  slug validated by `validate_custom_slug` (1–64 lowercase letters/numbers/hyphens/underscores,
  alphanumeric ends, reserved console/API paths rejected, unique 409 on conflict). `POST /api/v1/endpoints/{id}/rotate-url`
  generates a new random UUIDv7 slug (or accepts `{slug?}`); old ingress URLs return 404 immediately
  while routes/events/deliveries/secret remain. Audit actions without slugs.
- Deleting an endpoint permanently deletes its routes, events, event bodies, deliveries, and
  attempts in one transaction; active ingress returns 404.
- Event delivery is durable at-least-once; worker/replay paths must preserve lease fencing and
  delivery state transitions. Publish `event.received`, `delivery.updated`, `config.updated`
  through `stream.blood`; UI relies on these instead of polling.
- Validation helpers live in `api_util.blood`; errors must use safe user-facing messages.

## Frontend conventions (Svelte 5)

- Tokens/colors/spacing/typography from `ui/src/lib/styles/tokens.css` and `DESIGN.md`; no raw
  palette colors in components. Barlow + IBM Plex Mono are bundled locally; no external runtime
  requests or CDNs (CSP is strict).
- Shared SSE store `ui/src/lib/stores/stream.svelte.ts`: one `EventSource` per tab; watch via
  `watchStream`; reconnect refetches and dedupes. Never add interval polling; refresh in response
  to SSE events. No manual pause/resume control or “updated at” clock.
- Session store/API client handle CSRF automatically. Fetch errors map via `errorMessage`.
  Public/private UI differences are auth-only (no mode labels in app chrome).
- Endpoint UI: creating asks name, optional custom ingress slug, and verification; ingress URL is
  `/{slug}`, shown with Copy and confirmed **Rotate URL** actions; editing changes name, custom
  slug/verification/replay tolerance; delete is in the endpoint header with confirmation. Event filters sync to the URL
  (`q`, `event_type`, `method`, `sig`, `range`, `from`, `to`); the route editor guards unsaved
  changes on cancel, tab/page navigation, and unload. Audit log is a separate `/audit` page linked
  from Configure/More, refreshed on SSE `config.updated` (never poll).
- Verify UI changes in a headless browser (isolated Playwright, never a real browser profile)
  across 320/390/768/1024/1280/1440 and light/dark, including no horizontal overflow, console
  errors, focus/keyboard behavior and empty/loading/error states. Run the committed Playwright + axe
  suite (`ui/e2e/`) for public/private flows; `svelte-check` must remain 0 errors and 0 warnings.
- PWA shell is cached only for public shell assets; never cache `/api/*` or auth responses.
- README screenshot (`docs/console.png`) must use synthetic demo data only.

## Change checklist

1. Keep changes scoped; preserve unrelated edits.
2. Update tests for new logic; run `blood check`, `blood lint`, `blood test`, UI lint/check/unit/build.
3. Build the standalone binary with `./scripts/build.sh` when backend/UI/embedding changed; run
   `./scripts/smoke.sh ./ph` (temp DB, no `POSTHOOK_WEB_DIR`). CI runs the same checks.
4. Update README/docs/AGENTS when behavior, commands, env, or architecture changes.
5. Ensure `git status` is clean of generated/local files; commit only source/docs/scripts/assets.
