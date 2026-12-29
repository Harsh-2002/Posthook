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

- `src/*.blood` — backend: `main` config/wiring, `web` HTTP exchange + embedded/static UI serving,
  `ingest`, `delivery`, `api*` handlers, `auth`, `stream` SSE, `db` schema, `views`, `filters`,
  `security`, `cli`, tests (`behavior_tests.blood`, `security_tests.blood`).
- `src/embedded_ui.blood` — committed **stub**; `scripts/build.sh` temporarily replaces it with
  generated base64 assets and restores the stub on exit. Never edit it by hand.
- `ui/` — SvelteKit 3 SPA (`ui/src/lib/components`, `ui/src/routes`, stores, API client, styles).
  CRITICAL UI rules: SSE only (no polling), no global live/pause control, Signal Ledger tokens,
  responsive 320–1440, light/dark.
- `scripts/build.sh` — canonical build: UI build → embed assets → `blood build` → self-contained `ph`.
- `scripts/embed-ui.mjs` — walks `ui/build` and generates `src/embedded_ui.blood`.
- `scripts/install.sh` — local (`~/.local`) or root systemd install of the single binary.
- `docs/` — `GUIDE.md` (full operator/deployment guide), `API.md`, `console.png` (README screenshot, synthetic demo data).
- `ui/scripts/` — service-worker, CSP hash and icon generators used by `npm run build`.

## Build and checks

Requirements: `blood` 0.0.25, Node.js 26+/npm, Clang 16+.

```sh
# Backend static checks and tests (work without building the console)
blood check
blood lint
blood test

# Frontend
cd ui
npm run check
npm run lint
npm run test:unit
npm run build

# Full standalone single binary (console embedded)
./scripts/build.sh                 # -> ./ph
./scripts/build.sh --skip-ui       # reuse ui/build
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
- Routes: management API under `/api/v1/*` handled by `api.blood` dispatch + handlers; ingress
  `/in/{path}` in `ingest.blood`; SSE `/api/v1/stream` in `web.blood`/`stream.blood`; health in `web.blood`.
- Auth: `authenticate` in `auth.blood`; cookie sessions carry CSRF (`X-Posthook-CSRF`) plus
  Origin check for mutations; API keys use bearer `phk_...` with scopes. Public mode has no auth
  layer but must keep feature parity with private mode.
- SQLite: schema/migrations in `db.blood`; `sql.sqlite.Open` with WAL, tuned pragmas via
  `configure_sqlite`; use transactions (`sql.tx_write`) for multi-row writes. Parameterize values.
- Secrets: endpoint/destination secrets and extra headers are AES-256-GCM sealed with the master
  key; never log/print secrets, tokens, master keys, or raw untrusted bodies unnecessarily.
- Endpoint URLs: `slug` is an auto-generated internal path token; there is no user-entered slug.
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
- Endpoint UI: creating asks only name + verification; ingress URL is generated and shown once;
  editing changes name/verification/replay tolerance only; delete is in the endpoint header with
  confirmation.
- Verify UI changes in a headless browser (isolated Playwright, never a real browser profile)
  across 320/390/768/1024/1280/1440 and light/dark, including no horizontal overflow, console
  errors, focus/keyboard behavior and empty/loading/error states.
- PWA shell is cached only for public shell assets; never cache `/api/*` or auth responses.
- README screenshot (`docs/console.png`) must use synthetic demo data only.

## Change checklist

1. Keep changes scoped; preserve unrelated edits.
2. Update tests for new logic; run `blood check`, `blood lint`, `blood test`, UI lint/check/unit/build.
3. Build the standalone binary with `./scripts/build.sh` when backend/UI/embedding changed; smoke
   test with a temp DB and no `POSTHOOK_WEB_DIR`.
4. Update README/docs/AGENTS when behavior, commands, env, or architecture changes.
5. Ensure `git status` is clean of generated/local files; commit only source/docs/scripts/assets.
