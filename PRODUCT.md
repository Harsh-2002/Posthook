# PostHook — Product

<!-- impeccable:product-schema 1 -->

> Webhook infrastructure you run yourself: receive any HTTP request, inspect it, route it, deliver it, retry it, and see exactly what happened.

PostHook is a single-node webhook server. A **Blood** backend and **SQLite** store provide ingress, routing, delivery, retries, replay, and a management API. A **Svelte** operator console is embedded in and served by the same binary. There is no external database, queue, font CDN, or analytics script.

- **Design system and UI contract:** [`DESIGN.md`](./DESIGN.md)
- **Operator console entry point:** `{base_url}/` (UI), `{base_url}/{slug}` (ingress), `{base_url}/api/v1/*` (management API)

---

## Platform

web

## Users

- **Developers wiring a provider** who need to point a provider at an endpoint, confirm receipt, verify a signature, and inspect or forward the request.
- **Homelab and local-network operators** who need reliable webhook receiving and delivery on a LAN without a queue stack.
- **AI-agent and automation builders** who send events to ingress URLs and manage or inspect them through scoped API keys.

Not for multi-tenant SaaS teams, billing, public status pages, or high-volume analytics.

## Product Purpose

PostHook is a single-binary webhook inspector and delivery server written fully in Blood, with an embedded Svelte console and SQLite storage. It receives any HTTP request on a capability URL, preserves the exact bytes, verifies provider signatures, deduplicates, filters, fans out to signed destinations with durable retries, and lets the operator inspect or replay everything from the console or API. Success means the operator can answer what arrived, what left, and why a delivery failed without leaving the instance.

## Positioning

Single-node webhook infrastructure with no external database, queue, font CDN, or analytics script. A Blood backend owns ingress, verification, routing, durable delivery, replay, public/private access modes, and an SSE live stream; a bundled Svelte console is served from the same binary. The receipt — the stored event and its delivery attempts — is the primary artifact.

## Operating Context

Operators work from a desktop browser, tablet, or phone/PWA installed shell, and from scripts or agents using the management API. Common tasks are creating endpoints and routes, sending test events, inspecting payloads and headers, triaging dead letters, and adjusting retry or retention settings. The service runs on a private interface behind a TLS reverse proxy; it supports a private owner-authenticated mode (default) and a flag-selected public mode.

## Capabilities and Constraints

- Ingress at `/{slug}` directly after the base URL accepts any HTTP method, stores raw bytes, headers, query, and metadata, and applies PostHook, GitHub, Stripe, or no request verification. Slugs are random UUIDv7 by default, can be chosen/edited by the owner (reserved console/API paths are rejected), and can be rotated (confirmed; old URL 404s immediately) without deleting events or routes.
- Events support cursor-paginated search across IDs, event type, path, query, raw headers, and body text, plus exact event-type, method, signature, and inclusive time-range filters.
- Per-endpoint routes support deterministic filters, original/envelope transforms, multi-destination fan-out, replay, and dead-letter recovery.
- Durable SQLite outbox with exponential backoff, Retry-After handling, attempt history, retention, and single-node operation.
- Public and private access modes; private mode uses owner sessions, CSRF protection, scoped API keys, and SSE auth.
- Live updates use a single SSE stream; the hub is in-memory and single-node without `Last-Event-ID` replay.
- Operations include unauthenticated aggregate Prometheus `/metrics`, a filterable audit log API/console page, and local `ph doctor` database diagnostics.
- Secrets and API keys are write-only and shown once; payloads render as data only; no runtime third-party requests.
- Out of scope: multi-tenant SaaS, billing, public status pages, high-volume analytics, and cross-process leadership.

## Brand Commitments

- Product name is PostHook; wordmark is `PostHook`.
- The operator console uses the Signal Ledger design system documented in [`DESIGN.md`](./DESIGN.md): Barlow and IBM Plex Mono bundled locally, light/daybook and dark/night-rack themes, the Fork mark, and a calm, exact, operator-to-operator voice.
- No marketing patterns, fake telemetry, emoji-as-chrome, or third-party runtime assets.

## Evidence on Hand

- Product and design contracts: [`PRODUCT.md`](./PRODUCT.md), [`DESIGN.md`](./DESIGN.md), [`README.md`](./README.md), [`docs/GUIDE.md`](./docs/GUIDE.md), [`docs/API.md`](./docs/API.md), and `ui/README.md`.
- Working implementation under `src/` (Blood backend) and `ui/` (Svelte console).
- No customer testimonials, case studies, press coverage, pricing, or performance benchmarks are present; do not fabricate them.

## Product Principles

1. **Receipts, not dashboards.** Show real events, deliveries, attempts, and queue state; no invented scores or fake telemetry.
2. **The event is the atom.** Every request is stored once and can be inspected, matched, transformed, fanned out, replayed, or expired.
3. **Live by default, quiet by design.** SSE updates stream in without moving the interface under the operator; there is no polling and no manual pause control.
4. **Every failure is recoverable or explained.** Errors state what happened and what to do next; retry, replay, and dead letters are first-class.
5. **Secrets are write-only.** Signing secrets and API keys are shown once and never stored client-side or echoed again.
6. **Payloads are data, never code.** Request content and destination URLs render as text only.
7. **Local and fast.** No runtime third-party requests; usable on LAN and a 320px phone screen.
8. **Plain words.** Controls name their outcome and errors name the recovery.

## Accessibility & Inclusion

- Target WCAG 2.2 AA for the console: semantic landmarks, keyboard operation, visible focus, labelled controls, inline recoverable errors, reduced-motion support, and WCAG-compliant contrast in both themes.
- Support 320px reflow, coarse-pointer touch targets, light/dark themes, and a shell PWA with an offline fallback page.

---

## 1. Who it is for

| User | Job | Typical moment |
| --- | --- | --- |
| Developer wiring a provider | Point Stripe, GitHub, or an internal service at an endpoint, confirm the request arrived, check the signature, forward it to a dev or staging service. | Laptop beside an editor; narrow split window or phone check-in. |
| Homelab tinkerer | Run a reliable receiver on the LAN for home automation, backups, or local apps without standing up a queue stack. | Browser on desktop; occasional phone check via installed PWA. |
| AI-agent / automation builder | Give agents a stable ingress URL and a scoped API key; inspect what an agent sent, replay failed deliveries, retry dead letters. | Scripts and agents use `/api/v1/*`; humans use the console for exceptions. |

**Not for:** multi-tenant SaaS teams, billing, public status pages, or high-volume analytics. PostHook is one owner, one node, one honest log of what arrived and what left.

---

## 2. Product principles

1. **Receipts, not dashboards.** Show real events, real deliveries, real attempts, and real queue state. No invented health scores, no decorative metric tiles, no fake telemetry.
2. **The event is the atom.** Every request is stored once, then inspected, matched, transformed, fanned out, replayed, or expired by retention. The inspector is the most-used screen in the product.
3. **Live by default, quiet by design.** New events and delivery updates stream in over SSE, but the interface never moves under the operator's hands. There is no polling and no pause/resume control; reconnects refetch and dedupe by ID.
4. **Every failure is recoverable or explained.** Delivery errors say what happened and what to do next. Retry, replay, and dead letters are first-class; nothing silently disappears.
5. **Secrets are write-only.** Signing secrets and API keys are shown once at generation, never prefilled or echoed again, and never placed in URLs, logs, or browser storage.
6. **Payloads are data, never code.** Request bodies, headers, paths, and destination URLs are hostile input. They render as text only.
7. **Local and fast.** No runtime third-party requests. The console loads from the binary, works on LAN, and stays usable on a 320 px phone screen.
8. **Plain words.** Buttons name the outcome ("Replay 3 events", "Stop retries"). Errors state the problem and the way back.

---

## 3. Concept model and vocabulary

One concept has one name everywhere: navigation, buttons, empty states, API fields, and documentation.

| Term | Meaning | Identity / notes |
| --- | --- | --- |
| **Endpoint** | An inbox with one ingress URL. Belongs to the instance. | `ep_…`; URL `{base_url}/{slug}`; the slug defaults to a generated UUIDv7, can be customized/edited with lowercase letters, numbers, hyphens, or underscores, and is unique per instance; rotating the URL keeps the endpoint, routes, events, deliveries, and secret. | `{base_url}/{slug}`. Anyone with it can send events unless request verification rejects invalid signatures. |
| **Event** | One HTTP request received by an endpoint (method, path, headers, query, body, signature state, size, source address). | `evt_…`; retained per **Event retention** (default 30 days). |
| **Route** | A rule under one endpoint: filter → transform → one or more destinations. | `rt_…`; enabled routes whose filter matches all receive a copy. |
| **Destination** | A reusable outbound target URL with its own signing secret, optional extra headers, and optional timeout override. | `dst_…`; referenced by routes; never owns events. |
| **Delivery** | One event being sent along one route to one destination. The unit of retry, attempts, status, and dead-lettering. | `dlv_…`; a route with two destinations creates two deliveries per matching event. |
| **Attempt** | One outbound HTTP request made for a delivery. | `att_…`; stores request snapshot, response status/headers/body (truncated), duration, or transport error. |
| **Dead letter** | A delivery that failed permanently or exhausted automatic attempts. | A delivery with status `dead`; appears in **Dead letters** until retried, deleted, or expired. |
| **Replay** | Queue new deliveries from an existing event using enabled routes whose filters match now. | Original event, deliveries, and attempts are unchanged. Available per event and in bulk. |
| **Retry now** | Make an immediate manual attempt for an existing delivery, skipping any backoff wait. | Works on waiting and dead deliveries; manual attempts do not count against **Max attempts**. |
| **Send again** | "Retry now" on a delivery that already succeeded; requires an extra confirmation because the destination may process it twice. | |
| **Stop retries** | Move a queued, attempting, or retrying delivery to dead letters now. | Confirmed; in-flight request cannot be recalled. |
| **Request verification** | Inbound signature check on an endpoint (PostHook, GitHub, or Stripe scheme) with a signing secret and optional reject-invalid mode. | Secret is write-only; rotating keeps the previous secret valid for the rotation grace window. |
| **Delivery signing** | Outbound HMAC signature on every attempt to a destination that has a signing secret. | Headers `X-Posthook-Signature`, `X-Posthook-Timestamp`, plus `X-Posthook-Event`, `X-Posthook-Delivery`. |
| **API key** | Bearer credential for the management API (`/api/v1/*`), with scopes and optional expiry. | `phk_<prefix>_<secret>`; secret shown once; hashed at rest. Ingress URLs do not use API keys. |
| **Session** | Browser sign-in for the single owner account. | HttpOnly cookie; no tokens in JavaScript-readable storage. |
| **Base URL** | The externally reachable origin of this instance, used to build ingress URLs and snippets. | Stored in Settings; changing it does not move the server. |

### Delivery states

| State | Chip text | Meaning |
| --- | --- | --- |
| `queued` | Queued | Accepted, waiting for the first attempt. |
| `attempting` | Attempting | An attempt is in flight right now. |
| `retrying` | Retrying | A previous attempt failed and the next attempt is scheduled (shows `attempt n of max`). |
| `delivered` | Delivered | Last attempt returned `2xx`. Terminal unless sent again. |
| `dead` | Dead | Permanent failure or automatic attempts exhausted. Listed in Dead letters. |

### Attempt outcome rules

- **`2xx` → delivered.**
- **Retryable:** network errors (DNS, connect, TLS, reset), timeout, `408`, `429`, and `5xx`. The delivery becomes `retrying` until **Max attempts** is reached, then `dead`.
- **Permanent:** all other `4xx`, and `3xx` (redirects are not followed). The delivery becomes `dead` immediately with the reason shown.
- **Backoff:** `min(max_delay, base_delay × 2^(automatic_attempt − 1))`, with ±10% jitter. A valid `Retry-After` header on `429`/`503` overrides the computed delay when **Honor Retry-After** is on, capped at **Max delay**.
- **Defaults:** Max attempts 5, base delay 30 s, max delay 1 h, timeout 10 s, honor Retry-After on.
- **Manual actions:** **Retry now** always adds one attempt immediately, regardless of automatic backoff or max attempts.

### Request verification schemes

| Preset | What is checked |
| --- | --- |
| PostHook (default) | `X-Posthook-Signature: sha256=<hex>` = HMAC-SHA256(secret, `"{X-Posthook-Timestamp}.{raw_body}"`), timestamp within **Signature tolerance** (default 300 s). |
| GitHub | `X-Hub-Signature-256: sha256=<hex>` = HMAC-SHA256(secret, `raw_body`). |
| Stripe | `Stripe-Signature` (`t=…,v1=…`) = HMAC-SHA256(secret, `"{t}.{raw_body}"`), timestamp within tolerance. |

- Events store a `signature` state: `verified`, `invalid`, or `unverified` (no secret configured).
- When **Reject invalid requests** is on, missing or invalid signatures receive `401` and the request is not stored. When off, invalid requests are stored and flagged **Invalid signature**.
- **Rotation grace:** after rotating an endpoint secret, the previous secret remains accepted for the grace window (default 60 minutes; 0 disables).

### Ingress responses

| Situation | Status |
| --- | --- |
| Stored and queued for routing | `202 Accepted` with `{"id":"evt_…","status":"queued"}` |
| Unknown endpoint / paused endpoint | `404` / `503` (paused endpoint stores nothing) |
| Invalid or missing signature when rejected | `401` |
| Body larger than **Max payload** | `413` |
| Endpoint rate limit exceeded | `429` with `Retry-After` |

---

## 4. Access model

- **Private or public mode.** The server runs in private mode by default (single owner, described below). Setting `POSTHOOK_PUBLIC=1` (or `POSTHOOK_ACCESS=public`) switches the instance to fully public mode: no owner, sign-in, API keys, or CSRF checks are required for API or console access, and `/setup` and `/login` redirect to the overview. The flag is read at startup.
- **Single owner (private mode).** One owner account per node. No public signup. `GET /api/v1/session` tells the SPA whether setup is required, signed in, signed out, or public.
- **First-run setup.** When no owner exists, `/setup` presents a single-owner sign-up form for a username and password (minimum 12 characters, no composition rules, paste and password managers allowed). Setup closes permanently once the owner exists; complete it before exposing a private instance.
- **Sign-in.** `/login` with username + password. Sessions use an opaque `HttpOnly; Secure; SameSite=Lax` cookie, rotated at login and invalidated at logout. Idle timeout 7 days, absolute 30 days. Expired sessions return to `/login?next=…` with an inline "Your session ended" notice. There is no email reset flow; the login screen states the server command `posthook reset-password`.
- **API keys** authenticate scripts and agents to `/api/v1/*` with `Authorization: Bearer phk_…`. Scopes: `read`, `replay`, `manage`, `keys`. Presets: Read-only, Operator (`read` + `replay`), Admin (all). Default preset when creating: Operator. Expiry: 30 / 90 / 365 days or never; default 90 days.
- **Ingress** is authenticated by the endpoint's capability URL (`{base_url}/{slug}`) plus optional request verification. API keys are not used on ingress paths.
- **Authorization is server-side.** Hiding a button is never a control. Every object and action is checked on the Blood side.

---

## 5. Scope

### In the MVP

- First-run setup, sign-in/out, session expiry, single owner.
- First-run onboarding: create the first endpoint, copy URL/curl, send a test event, watch it arrive.
- Endpoints: list, create (one-time ingress URL + secret), rename, pause/resume, request verification (3 presets, secret generate/rotate/remove, reject-invalid toggle, grace window), typed-confirm delete.
- Events: live tail, search, filters (method, signature, time range), load more, selection, bulk replay, signature status, replay per event.
- Event inspector: pretty JSON with raw fallback, raw text, hex preview for binary, headers, query, fan-out results, copy (body, headers, query, cURL, JSON), download JSON/body, newer/older navigation.
- Routes: per-endpoint list, create/edit/delete, enable toggle, filter builder (all/any conditions over method, path, header, query, JSON body field), transform (original body or JSON envelope), multi-destination fan-out, filter match preview against recent events.
- Destinations: list, create/edit/delete, URL validation, signing secret (write-once, rotate, remove), optional extra headers and timeout override, send test request.
- Deliveries: queue/all view with filters, status, attempt count, next retry, live updates; delivery detail with attempt timeline, request/response capture, error reasons, retry now / send again / stop retries.
- Dead letters: dedicated view, per-row and bulk retry, bulk delete with confirmation.
- Overview: real signal strip (received, delivered, dead, queue depth/oldest queued), needs-attention list, live events, hourly received and outcome charts with table alternatives, next retries, busiest endpoints.
- API keys: list, create with scopes/expiry and one-time reveal, revoke.
- Settings: instance base URL, timestamp display (local/UTC), retention & limits, delivery & retries, signing policy, appearance, about/update/install.
- Command palette (Cmd/Ctrl+K), scoped list shortcuts, shortcuts help.
- Tier-1 shell PWA: manifest, icons, versioned service worker, `/offline.html`, update control, install guidance.
- Light and dark themes, responsive desktop/tablet/phone layouts, WCAG 2.2 AA, inline loading/empty/error/offline/unauth states.

### Not in the MVP

- Multiple users, teams, roles, SSO/OIDC, public signup, email flows.
- Tier-2 offline data, offline outbox, or cached event/delivery pages.
- Arbitrary JavaScript/regex transforms or custom template languages.
- Regex filter operators (MVP operators: equals, does not equal, contains, starts with, exists, does not exist).
- Cross-endpoint routes, scheduled/delayed sends, rate shaping per destination, or payload editing on replay.
- CSV/NDJSON exports (if added later, spreadsheet-formula injection guards are required).
- Browser push notifications, email alerts, or third-party telemetry.
- Physical-device native apps.

---

## 6. Settings (labels, defaults, constraints)

| Section | Setting | Default | Constraint / hint |
| --- | --- | --- | --- |
| Instance | Base URL | Detected at setup | `http(s)://host[:port]`, no path/query; hint: used in ingress URLs and snippets; changing it doesn't move the server. |
| Instance | Timestamp display | Local | Local / UTC radio. Detail views always show the zone. |
| Retention & limits | Event retention | 30 days | 1–365 days. Events, deliveries, and attempts are deleted after this window. |
| Retention & limits | Dead-letter retention | 30 days | 1–365 days. Dead letters keep their event payload until retried, deleted, or expired. |
| Retention & limits | Max payload | 1 MiB | 16 KiB–10 MiB. Larger ingress requests receive 413. |
| Retention & limits | Ingress rate limit | 0 (off) | Requests per minute per endpoint; 0 = unlimited. Exceeding returns 429. |
| Delivery & retries | Request timeout | 10 s | 1–60 s. |
| Delivery & retries | Max attempts | 5 | 1–12; includes the first attempt; manual retries are extra. |
| Delivery & retries | Base delay | 30 s | 1–300 s. |
| Delivery & retries | Max delay | 1 h | 30 s–24 h. |
| Delivery & retries | Honor Retry-After | On | On/off. |
| Delivery & retries | Concurrent deliveries | 16 | 1–128. |
| Delivery & retries | Allow http destinations | Off | On/off with warning; when off, destination URLs must be `https://`. |
| Signing | Signature header | `X-Posthook-Signature` | Header name for the PostHook preset. |
| Signing | Timestamp header | `X-Posthook-Timestamp` | Header name for the PostHook and Stripe-style presets. |
| Signing | Signature tolerance | 300 s | 30–3600 s. |
| Signing | Rotation grace | 60 min | 0–1440 min; 0 disables the grace window. |
| Signing | Require signing secrets on new destinations | On | On/off. Existing secretless destinations keep working and show "Unsigned". |
| Appearance | Theme | System | System / Light / Dark; applies immediately and persists on this device only. |
| Appearance | List shortcuts | On | Enables focus-scoped j/k/x/r shortcuts inside lists. |
| About | Version, update, install | — | Shows build version, "Reload for update" when waiting, and install guidance. |

Every settings section is its own form with **Save** and **Discard** controls, inline validation, and a leave guard for unsaved changes.

---

## 7. Core flows

1. **First run:** open instance → `/setup` sign-up → create owner → onboarding `/` → name the first endpoint → copy ingress URL or curl → send test event → first event arrives in live tail → open event or add a route.
2. **Wire a provider:** create endpoint (copy URL + signing secret once) → paste URL at provider → configure Request verification to match provider preset or PostHook signature → send real request → event appears with **Verified** or **Invalid signature** → inspect body/headers/query.
3. **Fan out:** add destination (URL + optional secret + extra headers) → send test request → create route under endpoint → filter conditions with match preview → choose transform and destinations → save → next matching event creates one delivery per destination.
4. **Triage a failure:** Overview **Needs attention** or **Deliveries → Retrying/Dead** → open delivery → read attempt timeline: request snapshot, response status/headers/body or transport error → **Retry now** after fixing destination, or inspect why permanent → **Stop retries** if unwanted.
5. **Recover dead letters:** **Dead letters** → filter/inspect → retry one or select several → confirm retry → deliveries requeue immediately; or delete with confirmation.
6. **Replay:** open event (or select several events) → **Replay** → confirm route/destination scope → new deliveries queued using current filters; inline result reports counts.
7. **Automate:** create API key (name, scopes, expiry) → copy once → script calls `/api/v1/*` with bearer token; owner later revokes key with confirmation.
8. **Operate:** Overview shows real 24-hour signals and live events; switch theme; install as PWA; reload when an update is waiting.

---

## 8. UX contract (summary — full detail in DESIGN.md)

- **Mode:** Operate. Compact, high-signal operator console; one primary action per view; hairline structure; no marketing patterns, cards-inside-cards, gradients, glass, or emoji chrome.
- **Identity:** "Signal Ledger" — a daybook by light, an instrument rack by dark; Postmark vermilion accent; Barlow + IBM Plex Mono; small radii; crisp 100–220 ms state motion.
- **States:** every screen defines loading (geometry-matched skeletons), refresh (content preserved), empty (first-use vs no-results), error (inline, actionable, retry), offline, unauthorized/expired, permission/not-found, success, busy, and destructive confirmation.
- **Updates:** SSE updates prepend and flash new rows without shifting the viewport; no polling, no live/pause control, no "updated" clock. Reconnecting/offline is shown as a warning chip only.
- **Destructive actions:** always name the exact object and consequence; endpoint deletion is confirmed with its name, route/event counts and consequence; revoke/rotate/delete confirmations use explicit verbs; never `window.confirm` or `alert`.
- **Secrets:** one-time reveal panels with copy; write-only fields never prefill; states are "Secret set ····1f9a" or "No signing secret".
- **Accessibility:** WCAG 2.2 AA — semantic landmarks/headings, keyboard-first operation, visible focus, 44 px coarse targets, 16 px inputs on touch, reduced motion, forced colors, 320 px reflow, 200% zoom.
- **Copy:** sentence case, plain verbs, no blame, no dead ends; see DESIGN.md §9 for concrete microcopy.

---

## 9. PWA and offline posture

- **Tier 1 (shell) installable PWA.** Manifest, icons, build-versioned service worker, cached static shell assets, and a static `/offline.html` fallback.
- **No private data caching.** `/api/*`, SSE, non-GET requests, and all HTML navigations are network-only. No IndexedDB, no offline queue, no optimistic mutations.
- **Offline behavior:** navigation falls back to `/offline.html` ("PostHook is offline… Try again"); inside a loaded page an offline banner states that events won't update and changes can't be saved; reconnect refreshes data.
- **Updates:** waiting service worker never auto-applies during dirty forms or in-flight mutations; **Reload** appears in Settings → About, the sidebar footer, and the mobile More sheet.

---

## 10. Security posture (summary — full detail in DESIGN.md §12)

- Session cookie `HttpOnly; Secure; SameSite=Lax`, opaque server-side session, rotation and logout invalidation, `Cache-Control: no-store` on API and HTML.
- CSRF: double-submit token plus `X-Posthook-CSRF` header on every mutation, strict `Origin`/`Sec-Fetch-Site` checks, JSON content type required, no state-changing GETs.
- Strict CSP (`script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`), HSTS in HTTPS deployments, `nosniff`, referrer and permissions policies.
- All request payloads, headers, query values, paths, names, and URLs are rendered as text; no `{@html}`, no HTML/SVG previews, no innerHTML.
- Secrets and API keys shown once, never stored client-side, never cached by the service worker.
- Egress: redirects not followed, metadata/link-local addresses blocked, HTTPS required unless the owner explicitly enables http destinations.

---

## 11. Success criteria

The MVP is done when a new owner can complete this loop end to end on desktop and phone, in light and dark, with keyboard only:

**setup → create endpoint → send a real HTTP request → see it live → inspect payload/headers/query/signature → route with filter and transform → fan out to two destinations (one failing) → watch retries → inspect attempts → dead-letter → retry to success → replay → create and revoke an API key → adjust settings**, with all loading, empty, error, offline, and destructive states verified by the test matrix in DESIGN.md §10.
