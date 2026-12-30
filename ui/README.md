# PostHook console

The operator console for PostHook: a client-only SvelteKit SPA that Blood serves from the same
binary as the API. It has no server routes, no SSR, no Node runtime in production, and no
third-party runtime requests. Every font, icon, and script is bundled locally.

Stack (resolved versions in `package-lock.json`): SvelteKit 3.7.0, Svelte 5.63.0 (runes mode),
Vite 8.4.6, TypeScript 6.0.3, `@sveltejs/adapter-static` 4.0.2, Vitest 5.1.2. Icons are an inline
SVG sprite in `src/lib/components/Icon.svelte`; fonts are Barlow 400/500/600 and IBM Plex Mono
400/500 via `@fontsource/*` (about 104 KB of WOFF2 in the build).

## Commands

```sh
cd ui
npm install          # or npm ci with the lockfile
npm run dev          # Vite dev server on http://localhost:5173, proxies /api → 127.0.0.1:8787 (root ingress URLs are served by Blood directly)
npm run check        # svelte-kit sync + svelte-check (0 errors)
npm run lint         # prettier --check + eslint
npm run test:unit    # Vitest unit tests (format, JSON, validation, cURL, API client)
npm run test:e2e     # Playwright E2E + axe suite (requires a built binary; see E2E below)
npm run test:e2e:ui  # Playwright interactive UI mode
npm run build        # vite build + CSP hashes + versioned service worker → ui/build
npm run preview      # Vite preview only; not a model for production headers (serve via Blood)
npm run icons        # regenerate PNG icons from the Fork mark geometry (static/, static/icons/)
```

`POSTHOOK_DEV_API` overrides the dev proxy target (default `http://127.0.0.1:8787`). The browser
only talks to `/api/v1/*` on its own origin, so cookies work without CORS in development and in
production.

## Routes

| Path                                                       | Screen                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/setup`, `/login`                                         | First-run owner creation; sign in (`?next=`, `?expired=1`). Bare layout.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `/`                                                        | Overview, or first-run onboarding when there are zero endpoints.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `/endpoints`                                               | Endpoint list + create dialog (one-time secret reveal).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `/endpoints/[id]`                                          | Endpoint workspace. Tabs: **Events** (URL-synced search across path/headers/body, event type, method, signature and time-range filters; live tail; selection; bulk replay; split inspector at ≥1200px with `?event=`; compact viewports keep search visible and move the remaining filters into a bottom sheet) and **Routes** (list + inline editor with filter builder, `/filters/preview` test, and unsaved-changes guard). Header actions: Send test event, Edit (name, ingress slug, verification, rotation, tolerance), Pause/Resume, Delete (confirmation; removes routes/events/deliveries). The direct-root ingress URL (`/{slug}`) has Copy and confirmed **Rotate URL** actions (old URL 404s immediately); create/edit accepts an optional custom slug (default is random UUIDv7). |
| `/events/[id]`                                             | Standalone event inspector (`?back=` safe relative path).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `/destinations`, `/destinations/new`, `/destinations/[id]` | Destination list, create form, edit form with extra headers, timeout override, rotate secret, send test request, pause/resume, delete.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `/deliveries`, `/deliveries/[id]`                          | Delivery queue with filters and live updates; detail with attempt timeline, request/response snapshots, Retry now, Send again (confirm), Stop retries (confirm).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `/dead-letters`                                            | Dead deliveries with filters, selection, bulk retry / delete confirmations, scoped list shortcuts.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `/api-keys`                                                | Create key (presets or custom scopes, expiry), one-time token reveal, revoke confirm.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `/audit`                                                   | Audit log viewer with action, actor, and time-range filters; URL-synced filters, cursor pagination, resource links, and SSE refresh on `config.updated`. Linked under Configure and More.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `/settings`                                                | Instance, Retention & limits, Delivery & retries, Signing, Appearance, About. Each server section is its own form with Save/Discard, inline validation, and a leave guard.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `*`                                                        | Not found inside the shell.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

Global command palette: `Ctrl/Cmd+K`, the sidebar **Jump to…** button, or the compact top-bar
search button opens a native dialog combobox. It searches pages, actions (New endpoint, Add
destination, Create API key, Copy base URL, toggle theme, Keyboard shortcuts, Sign out), endpoints,
destinations, and events through `GET /api/v1/events?q=`. Arrow keys move the active option, Enter
runs it, Escape closes and restores focus to the opener, and new-endpoint/create-key actions land
on `/endpoints?new=1` and `/api-keys?new=1`.

Session bootstrap: `(app)/+layout.ts` calls `GET /api/v1/session`; `setup_required` → `/setup`,
`signed_out` → `/login?next=…`. The CSRF token returned by `GET /session`, `POST /setup`, and
`POST /session` is kept in memory (`src/lib/api/client.ts`) and sent as `X-Posthook-CSRF` on every
non-GET request. A 401 from any authenticated request clears session state and redirects to
`/login?next=<path>&expired=1`. Nothing auth-related is written to `localStorage` or
`sessionStorage`; storage holds only `posthook:theme` and `posthook:prefs` (timestamp display, list
shortcuts).

## Source layout

```text
src/
  app.html, app.css, app.d.ts
  lib/
    api/client.ts            typed fetch wrapper, CSRF, error normalization, 401 hook
    types.ts                 API contract types (snake_case, Unix ms timestamps)
    format.ts, json.ts       timestamp/byte/duration formatting, JSON tokenizer, hex dump, query parser
    timeRange.ts             event/audit time-range presets and custom datetime parsing
    validation.ts, curl.ts   URL/header/filter validation, cURL builder
    download.ts              sanitized downloads and clipboard with fallback
    title.ts
    stores/                  session, prefs (theme + client prefs), toasts, pwa, stream
    styles/                  tokens.css (Signal Ledger) and base.css (tokens only)
    components/              Icon, Brand, Button, CopyButton, Dialog, ConfirmDialog, SecretDialog,
                             SecretReveal, StatusChip, SignatureChip, MethodBadge, TimeText, Alert,
                             EmptyState, Skeleton, PageHeader, Input, PasswordInput, Field,
                             ThemeControl, JsonViewer, FilterBuilder, ReplayDialog, BulkReplayDialog,
                             EventInspector, EventsPanel, CreateEndpointDialog, DestinationForm,
                             Onboarding, ReceivedChart, OutcomeChart, AppShell, CommandPalette,
                             ShortcutsDialog, ToastRegion
  routes/                    file-based client routes listed above
e2e/                         Playwright E2E + axe specs and per-test binary/mock fixtures
playwright.config.ts         Chromium, Firefox, and WebKit projects (1280×800; mobile cases inline)
scripts/
  csp-hashes.mjs             postbuild CSP hash + policy generator
  build-sw.mjs               postbuild versioned service worker from scripts/sw.template.js
  sw.template.js             service worker template (not copied to build)
  generate-icons.mjs         PNG icon generator for static/
static/
  theme.js                   pre-paint theme resolver (external, CSP-safe)
  manifest.webmanifest, offline.html, offline.css, robots.txt
  favicon.svg, favicon-32.png, apple-touch-icon.png, icons/icon-{192,512,maskable-512}.png
```

## Live updates (SSE)

The console keeps one shared, ref-counted `EventSource` connection to `GET /api/v1/stream`
(`src/lib/stores/stream.svelte.ts`). Components subscribe with `watchStream(types, callback,
debounceMs)`; the connection opens when the first subscriber mounts, closes after the last one
unmounts, and `EventSource` reconnects automatically. There is no API polling; the only interval
left in the app is the display clock in `TimeText.svelte`.

- **Frames:** `ready` (connect/reconnect), `resync`, `event.received` (full `EventSummary` payload),
  `delivery.updated` (`{id, event_id, endpoint_id, status}`) and `config.updated`. `watchStream`
  always includes `ready`/`resync` so subscribers can refresh after a reconnect.
- **Event tail:** `EventsPanel` prepends `event.received` payloads directly without a fetch when no
  full-text `q` is active; while searching it debounces a server query instead because headers and
  body text are not in `EventSummary`. There is no manual Live/Pause control, pause buffer or
  “updated at” clock; list shortcuts are `j`/`k`/`x`/`r`.
- **Other views:** overview, event inspector, delivery detail/list, dead letters, endpoints,
  destinations, API keys, audit log, and settings debounce notifications and refresh from the REST
  API. Delivery detail selects a newly finished attempt and announces it; paginated lists only
  replace page one.
- **Connection state:** no Live label is shown while connected; a warning chip appears only while
  reconnecting or offline. A failed fetch keeps existing data and the next `ready`/`resync` retries.

## Build output and Blood integration

`npm run build` writes `ui/build/`. `scripts/build.sh` then embeds every file into `src/embedded_ui.blood` (temporarily) and compiles a standalone `ph`; `POSTHOOK_WEB_DIR` is only a development override:

| Path                                                                                                                                                      | Serve as                                                                                                                                                                                                 | Cache-Control                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `build/200.html`                                                                                                                                          | SPA fallback for HTML-accepting `GET`/`HEAD` navigations not owned by Blood (`/api/*`, reserved console/API paths, existing ingress slugs, `/healthz`, `/readyz`, `/metrics`). There is no `index.html`. | `no-cache`                            |
| `build/_app/immutable/**`                                                                                                                                 | Hashed JS/CSS/fonts/WOFF2. Missing files here must return `404`, never `200.html`.                                                                                                                       | `public, max-age=31536000, immutable` |
| `build/theme.js`, `favicon.svg`, `favicon-32.png`, `apple-touch-icon.png`, `icons/*`, `manifest.webmanifest`, `offline.html`, `offline.css`, `robots.txt` | Embedded/static files with their MIME type (`text/javascript`, `text/css`, `font/woff2`, `image/svg+xml`, `image/png`, `application/manifest+json`, `text/html` for `offline.html`).                     | `no-cache`                            |
| `build/sw.js`                                                                                                                                             | Service worker at root scope. Must be served at `/sw.js` with `no-cache`; bytes change every build (embedded version + precache list).                                                                   | `no-cache`                            |
| `build/csp-hashes.json`                                                                                                                                   | Build artifact; `embed-ui.mjs` reads its `csp` value into the binary (also readable as a file).                                                                                                          | —                                     |

Additional Blood routing rules the SPA relies on:

- Blood-owned routes always win: `/api/*` (JSON, `Cache-Control: no-store`, unknown API routes are
  JSON 404s), `/healthz`, `/readyz`, `/metrics`, and registered root-level ingress slugs `/{slug}`
  (never SPA HTML).
- `/{slug}` is reachable at runtime only from senders, not fetched by the console. Copied ingress
  URLs come from the API `ingress_url` field; `/in/*` is rejected with 404.
- Non-GET requests to unknown/console paths return 404/405, never the fallback.
- `/offline.html` is a self-contained no-JS page that links `/offline.css` (external, so it complies
  with strict `style-src 'self'` CSP).

### CSP and security headers

`scripts/csp-hashes.mjs` runs after every build and computes the SHA-256 of the inline SvelteKit
bootstrap script in `200.html`, writing `build/csp-hashes.json`. `scripts/embed-ui.mjs` embeds that CSP string into the binary;
Blood sends it as an HTTP header on API, HTML and static responses (or reads the file when
`POSTHOOK_WEB_DIR` is set):

```http
Content-Security-Policy: default-src 'self'; script-src 'self' 'sha256-<BOOTSTRAP_HASH>'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
```

Append `; upgrade-insecure-requests` on HTTPS deployments. `frame-ancestors` cannot be set from the
meta tag, so the header is required; keep header and meta identical for the other directives (the
intersection of both is enforced). `style-src-attr 'unsafe-inline'` is required because SvelteKit 3
writes the route announcer's hidden-position style as an attribute and charts use computed bar
heights; `script-src` stays strict with no `'unsafe-inline'`/`'unsafe-eval'`. The pre-paint theme
script is the external same-origin `/theme.js`. The build fails if unexpected inline `<style>`
blocks appear in `200.html`.

Response headers sent by the Blood binary: `Strict-Transport-Security: max-age=31536000; includeSubDomains`
on HTTPS base URLs, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
`Permissions-Policy: camera=(), microphone=(), geolocation=()`, `Cross-Origin-Opener-Policy: same-origin`,
`Cross-Origin-Resource-Policy: same-origin`, `X-Frame-Options: DENY`. The console never uses
`{@html}`, `innerHTML`, `eval`, or `new Function`; ESLint enforces `svelte/no-at-html-tags` and all
payloads render as text nodes from a JSON tokenizer.

## PWA

- `manifest.webmanifest` (standalone, `start_url: /`, icons 192/512 any + 512 maskable, shortcuts
  for Endpoints and Deliveries), icons generated from the Fork mark, and `offline.html`/`offline.css`.
- `sw.js` is generated at build time from `scripts/sw.template.js`: install precaches hashed
  `/_app/immutable/*` assets and the public shell files; activate deletes older `posthook-shell-*`
  caches and claims clients. Fetch handling bypasses `/api/*`, `/auth/*`, `/login`, `/setup`,
  `/sw.js`, non-GET, cross-origin, and range requests. Navigations are network-only with
  an `/offline.html` fallback and are never cached. Hashed assets are cache-first; shell files are
  network-first.
- The worker is registered only in production builds in secure contexts. A waiting worker never
  activates on its own: the app shows "A new version is ready" with **Reload** in the sidebar,
  Settings → About, and the mobile More sheet; Reload posts `SKIP_WAITING` and reloads once on
  `controllerchange`.

## Verification

- `npm run check`: 0 errors, 0 warnings (includes `e2e/` and `playwright.config.ts`).
- `npm run lint`: Prettier and ESLint pass.
- `npm run test:unit`: 50 unit tests cover `format`, `json`, `validation`, `timeRange`, and `api/client`.
- `npm run test:e2e`: Playwright + axe E2E suite across Chromium, Firefox, and WebKit.
- `npm run build`: emits `build/200.html`, `build/_app/immutable/**`, `build/csp-hashes.json`,
  and `build/sw.js`.

## E2E, browser matrix, and accessibility

The committed Playwright suite lives in `e2e/` and runs against the self-contained binary, not a
live server. Each test starts its own PostHook process on a dynamic port with a fresh temp DB and
cleans up its process, temp directory, and local mock destination server.

```sh
# from the repository root: build the binary with the embedded console
./scripts/build.sh -o /tmp/posthook-ph

cd ui
npx playwright install chromium firefox webkit          # local; add --with-deps on Linux CI
POSTHOOK_BIN=/tmp/posthook-ph npm run test:e2e
POSTHOOK_BIN=/tmp/posthook-ph npm run test:e2e -- --project=chromium
POSTHOOK_BIN=/tmp/posthook-ph npm run test:e2e:ui
```

`POSTHOOK_BIN` may be absolute or relative to the `ui/` working directory; when unset, tests look
for `<repo>/ph`. Playwright projects are `chromium`, `firefox`, and `webkit` at 1280×800. Mobile
cases (390×844, `hasTouch`) and light/dark themes are covered inside the specs. Set `TMPDIR` to a
location with space for browser profiles and artifacts when the default temporary filesystem is
small.

Coverage includes public and private mode flows (setup, onboarding, login, password change, session
expiry, sign-out), endpoints/slugs/URL rotation, routes with filter preview and discard guards,
URL-synced event and audit filters, event inspector tabs/cURL/replay, deliveries and dead letters
against a local mock receiver, destinations, API keys, settings sections, the command palette and
mobile event filter sheet, 404, keyboard shortcuts, mobile/desktop overflow and touch targets, PWA
assets, and WCAG 2.2 A/AA axe scans across key routes, dialogs, sheets, themes, and auth pages.
Service-worker offline fallback is verified in Chromium
and skipped in Firefox/WebKit. Physical iOS/Android/Safari device install and PWA launch behavior
are not covered locally; coverage is browser-engine level only.

CI runs the browser install (`npx playwright install --with-deps chromium firefox webkit`) and
`POSTHOOK_BIN="$RUNNER_TEMP/ph" npm run test:e2e` in the `ui-and-smoke` job after building the
embedded binary, with a Playwright browser cache in `.github/workflows/ci.yml`.

## Known limitations

- **SSE, single node.** Live updates use the in-memory SSE hub; there is no `Last-Event-ID`
  replay, so reconnect resyncs through REST. The overview signal strip uses `dead_total`
  (all-time) since the contract has no 24-hour dead count.
- **Endpoint settings live in the Edit dialog; deletion is separate.** Endpoint tabs are
  **Events · Routes**; name, custom ingress slug, request verification, secret rotation and replay
  tolerance are in the Edit dialog. Delete is a header button with a confirmation dialog.
- **Route editor is inline in the Routes tab** (no separate `/routes/new` URLs) and guards unsaved
  changes on cancel, navigation, and unload. The API's `transform` supports only `original` and
  `envelope`; header/query inclusion toggles are not exposed because the backend contract has no
  fields for them.
- **Replay dialog** lists all enabled routes for the endpoint with per-route selection. The API has
  no endpoint to preview which filters match a single event before replay, so unmatched events or
  duplicates are reported via the `created`/`skipped` response counts after confirmation.
- **Destination secrets:** rotation and create-time one-time reveal are supported; removing a
  signing secret is omitted because the contract has no endpoint for it. Extra headers are
  write-only: the edit form shows stored names and requires re-entering every value when replacing
  headers, and saving replaces the whole header set. A custom signing secret can be supplied on
  create; rotation uses a server-generated secret.
- **Filters:** events support search (`q`), event type, method, signature state, and preset/custom
  time ranges (there is no multi-endpoint event filter). Deliveries filter by status, endpoint, and
  destination; dead letters by endpoint and destination.
- **Unsaved changes guard** is implemented for the route editor (cancel, tab/page navigation, and
  `beforeunload`) and Settings sections (in-app link capture plus `beforeunload`). Destination forms
  do not intercept navigation; service worker updates are never applied automatically, but the
  Reload button is not blocked by dirty forms (its copy warns that unsaved changes are lost).
- **Dead-letter bulk delete** and endpoint deletion use explicit confirmation dialogs naming the
  target and consequences (no typed phrase).
- **Browser coverage is engine-level only.** The committed Playwright suite covers Chromium,
  Firefox, and WebKit at desktop and mobile viewport sizes, including axe checks and a Chromium
  service-worker offline fallback. Physical devices and browser install prompts are not tested.
- **Offline behavior:** cold offline navigations use `offline.html`; inside a loaded page the shell
  shows an offline banner and disables nothing beyond what the server rejects, relying on inline
  request errors. No private data is cached and there is no offline queue.
- **Svelte diagnostics:** `svelte-check` must stay at 0 errors and 0 warnings; the build is expected
  to emit no Svelte deprecation/a11y warnings.
