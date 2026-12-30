# PostHook API contract (v0.1)

## Access modes

PostHook runs in one of two modes selected by environment at startup:

- **Private (default):** owner setup/sign-in and scoped API keys are required. `GET /api/v1/session` returns `setup_required`, `signed_in`, or `signed_out`.
- **Public (`POSTHOOK_PUBLIC=1` / `POSTHOOK_PUBLIC=true`, or `POSTHOOK_ACCESS=public`):** no authentication and no CSRF requirement. `GET /api/v1/session` returns `{"state":"public"}`. The console opens directly on the overview; `/setup` and `/login` redirect there. `POST /api/v1/setup` returns `409 setup_disabled`, `POST /api/v1/session` returns `403 auth_disabled`. Every management API route is available without a cookie or key.

All management routes live under `/api/v1`. Ingress routes live directly at the root: `/{slug}` (with optional `/{slug}/...` subpaths). `/in/*` is not an ingress route and returns 404. Other `/api` and `/api/*` paths (for example `/api/v2/...`) return a JSON `404 not_found` with `Cache-Control: no-store` and standard security headers.
JSON field names are `snake_case`. Timestamps are integer Unix milliseconds (UTC).
Errors: `{"error":{"code":"...","message":"..."}}` with an HTTP status. Validation errors on PATCH endpoints are atomic: invalid fields return `400`/`409` without partially applying earlier fields.

Pagination on list endpoints: `?limit=50&cursor=<offset>`; responses include
`{"data":[...],"next_cursor": string|null}`. `next_cursor` is opaque to clients.

Auth: session cookie `ph_session` for the console; `Authorization: Bearer phk_<prefix>_<secret>`
for scripts/agents. Cookie-authenticated mutations require `X-Posthook-CSRF: <csrf_token>` from
`GET /api/v1/session`, and `Origin` must match the configured base URL when present.
API-key scopes: `read` (read endpoints, events, deliveries, audit, overview, settings and stream),
`replay` (replay events and retry/stop deliveries/dead letters), `manage` (create/update/delete
configuration: endpoints, routes, destinations, settings), `keys` (list/create/revoke API keys).
Presets: read-only (`read`), operator (`read`,`replay`), admin (all). Custom `scopes` must contain
only those four names: unknown names return `400 invalid_scope`; an empty custom scope list returns
`400 invalid_scopes`.

## Live event stream

`GET /api/v1/stream` opens a Server-Sent Events stream (`Content-Type: text/event-stream`). In
private mode it requires a session cookie or an API key with the `read` scope; in public mode no
credentials are required. The hub is in-memory and single-node.

Frames (`event:` name, `id:`, JSON `data:`):

- `ready` — sent immediately on connect, `data: {}`. Refresh current data through the regular API
  after `ready` and after any automatic reconnect.
- `event.received` — a new event was stored; `data` is a full `EventSummary`.
- `delivery.updated` — a delivery changed state; `data` is
  `{id, event_id, endpoint_id, status}` with `status` in `queued`, `attempting`, `retrying`,
  `delivered`, `dead`.
- `config.updated` — endpoint, route, destination, API key, or settings configuration changed;
  `data: {}`.

The server sends a heartbeat comment every 15 s and does not replay missed frames from
`Last-Event-ID`. After `ready` or an automatic reconnect the console performs a client-side
**resync** by refetching the affected views from the REST API (`resync` is not a server frame);
clients ignore unknown event names.

## Session / setup

- `GET /api/v1/session` (public) → `{state:"setup_required"|"signed_in"|"signed_out"|"public", user?: {id,username}, csrf_token?: string}`
- `POST /api/v1/setup` `{username, password}` → `{user:{id,username}, csrf_token}` + `Set-Cookie` (one-time; only while no owner exists)
- `POST /api/v1/session` `{username, password}` → `{user:{id,username}, csrf_token}` + `Set-Cookie`
- `DELETE /api/v1/session` → 204, clears cookie (owner cookie sessions require CSRF/Origin like other cookie mutations; API-key and public-mode logout behavior is unchanged)
- `POST /api/v1/session/password` `{current_password, new_password}` → `{changed: true, revoked_sessions: number}` (owner session + CSRF; keeps the current session, revokes other sessions; private mode only)

Password minimum 12 characters. Session cookie is `HttpOnly; SameSite=Lax; Path=/` (+ `Secure` when base_url is https). Idle 7 days (sliding), absolute 30 days. API key `last_used_at_ms` is updated at most once per minute per key.

## Settings

`Settings` object fields:
`base_url, event_retention_days, dead_letter_retention_days, max_payload_bytes, ingress_rate_limit_rpm, request_timeout_ms, max_attempts, base_delay_ms, max_delay_ms, honor_retry_after, concurrent_deliveries, allow_http_destinations, require_signing_secret, signature_header, timestamp_header, signature_tolerance_s, rotation_grace_minutes`.

- `GET /api/v1/settings` → `Settings`
- `PATCH /api/v1/settings` (partial `Settings`) → updated `Settings` (validated atomically; no settings are written if any supplied field is invalid)

## Endpoints

`Endpoint`:
`{id, name, slug, verification_preset, secret_hint: string|null, previous_secret_hint: string|null, previous_secret_until_ms: number|null, reject_invalid, replay_tolerance_s, paused: bool, created_at_ms, updated_at_ms, ingress_url, event_count, route_count}`

- `GET /api/v1/endpoints` → `{data:[Endpoint]}`
- `POST /api/v1/endpoints` `{name, slug?: string, verification_preset?: "posthook"|"github"|"stripe"|"none", secret?, reject_invalid?: bool}` → 201 `{endpoint: Endpoint, secret: string|null}` (`secret` returned once). If `slug` is omitted or blank, a random UUIDv7 slug is generated. Custom slugs must be 1–64 lowercase letters, numbers, hyphens, or underscores, start and end with a letter or number, and not be reserved (`api`, `in`, `healthz`, `readyz`, `metrics`, `login`, `setup`, `endpoints`, `events`, `destinations`, `deliveries`, `dead-letters`, `api-keys`, `audit`, `settings`). Invalid slugs return `400 invalid_slug`; duplicate slugs return `409 slug_taken`.
- `GET /api/v1/endpoints/{id}` → `{endpoint: Endpoint}`
- `PATCH /api/v1/endpoints/{id}` partial `{name?, slug?, verification_preset?, reject_invalid?, replay_tolerance_s?, paused?}` → `{endpoint: Endpoint}`. Changing `slug` stops the old ingress URL immediately (404); routes, events, deliveries, and the secret are kept.
- `DELETE /api/v1/endpoints/{id}` → 204; permanently deletes the endpoint and its routes, events, deliveries, and attempts. Missing IDs return `404 not_found`.
- `POST /api/v1/endpoints/{id}/rotate-secret` `{secret?}` → `{endpoint: Endpoint, secret: string}`
- `POST /api/v1/endpoints/{id}/rotate-url` `{slug?}` → `{endpoint: Endpoint}`; with no `slug` (or a blank one) generates a new random UUIDv7 slug, otherwise applies the validated custom slug (which must differ from the current slug). The previous ingress URL stops resolving immediately (404). Routes, events, deliveries, and the signing secret are kept; historical events retain their stored `path`.
- `POST /api/v1/endpoints/{id}/test-event` `{body?}` → 201 `{id: string}` (synthetic locally-injected event; stored `path` is `/{slug}`)

`ingress_url` = `{base_url}/{slug}` directly after the base URL; there is no `/in/` prefix. Rotating or renaming the URL records audit metadata without including any slug or URL token.

## Destinations

`Destination`:
`{id, name, url, method, signing_secret_hint: string|null, previous_signing_secret_hint: string|null, previous_signing_secret_until_ms: number|null, extra_header_names: [string], timeout_ms: number|null, ssrf_policy: "public"|"private", allow_http: bool, paused: bool, breaker_open_until_ms: number|null, created_at_ms, updated_at_ms}`

- `GET /api/v1/destinations` → `{data:[Destination]}`
- `POST /api/v1/destinations` `{name, url, method?: "POST"|"PUT"|"PATCH", signing_secret?, headers?: [{name,value}], timeout_ms?: number|null, ssrf_policy?, allow_http?: bool, paused?: bool}` → 201 `{destination: Destination, signing_secret: string|null}` (generated secret returned once). Plain `http://` destinations require both the instance setting `allow_http_destinations` and the destination's `allow_http: true`. URL validation rejects cloud metadata/link-local names and literal addresses, canonicalizes/handles IPv4 and IPv6 (including IPv4-mapped IPv6) with private-policy rules for private/loopback addresses, and rejects non-canonical numeric IPv4 aliases (decimal, hex, octal/leading-zero, shorthand). DNS names are still resolved at delivery time and are not pinned/re-checked against private ranges.
- `GET /api/v1/destinations/{id}` → `{destination: Destination}`
- `PATCH /api/v1/destinations/{id}` partial (same fields without `signing_secret`) → `{destination: Destination}`
- `DELETE /api/v1/destinations/{id}` → 204, or 409 if referenced by a route
- `POST /api/v1/destinations/{id}/rotate-secret` `{signing_secret?}` → `{destination: Destination, signing_secret: string}`
- `POST /api/v1/destinations/{id}/pause` → `{destination: Destination}`
- `POST /api/v1/destinations/{id}/resume` → `{destination: Destination}`
- `POST /api/v1/destinations/{id}/test` → `{ok: bool, status: number|null, duration_ms: number|null, error: string|null}`

## Routes

`Filter`: `{match: "all"|"any", conditions: [{field: "method"|"path"|"header"|"query"|"body", name?: string, op: "equals"|"does_not_equal"|"contains"|"starts_with"|"exists"|"does_not_exist", value?: string}]}`

`Route`:
`{id, endpoint_id, name, enabled: bool, filter: Filter|null, transform: "original"|"envelope", destination_ids: [string], destinations: [{id, name, url}], created_at_ms, updated_at_ms}`

- `GET /api/v1/routes?endpoint_id=` → `{data:[Route]}`
- `POST /api/v1/routes` `{endpoint_id, name?, enabled?, filter?, transform?, destination_ids:[...]}` → 201 `{route: Route}`
- `GET /api/v1/routes/{id}` → `{route: Route}`
- `PATCH /api/v1/routes/{id}` partial `{name?, enabled?, filter?, transform?, destination_ids?}` → `{route: Route}`. Passing `"filter": null` explicitly clears the filter (matches all events); omitting `filter` leaves the existing filter unchanged.
- `DELETE /api/v1/routes/{id}` → 204
- `POST /api/v1/filters/preview` `{endpoint_id, filter, limit?}` → `{matched, unmatched, samples:[EventSummary]}`

## Events

`EventSummary`:
`{id, endpoint_id, endpoint_slug, endpoint_name, received_at_ms, method, path, query, content_type, signature_state: "verified"|"invalid"|"unverified", signature_preset, event_type, external_id: string|null, body_size, duplicate_count, delivery_count, delivered_count, dead_count}`

- `GET /api/v1/events?endpoint_id=&event_type=&method=&signature_state=&q=&from_ms=&to_ms=&limit=&cursor=` → `{data:[EventSummary], next_cursor}`
  - `q` (max 256 bytes) searches `id`, `external_id`, `event_type`, `path`, `query`, raw
    `headers_json`, and body text case-insensitively as a substring. `%` and `_` are literal
    characters, not wildcards.
  - `event_type` is an exact match (for example `push` or `invoice.paid`).
  - `from_ms` and `to_ms` are inclusive Unix-millisecond bounds on `received_at_ms`; invalid numbers
    or `from_ms > to_ms` return `400 invalid_filter`.
- `GET /api/v1/events/{id}` → `{event: EventDetail, deliveries:[DeliverySummary]}`
  `EventDetail` = EventSummary fields + `{headers: [[name,value],...], body_text: string|null, body_base64: string|null, body_encoding: "utf8"|"base64", idempotency_kind, idempotency_key, body_sha256, last_duplicate_at_ms}`
- `GET /api/v1/events/{id}/body` → raw event body bytes with original `Content-Type`
- `POST /api/v1/events/{id}/replay` `{route_ids?: [string], allow_active_duplicates?: bool}` → `{created, skipped, delivery_ids:[string]}`
- `POST /api/v1/events/replay` `{event_ids:[string], allow_active_duplicates?: bool}` → `{created, skipped, results:[{event_id, created, skipped}]}`

## Deliveries

`DeliverySummary`:
`{id, event_id, route_id, destination_id, destination_name, destination_url, status: "queued"|"attempting"|"retrying"|"delivered"|"dead", origin, attempts_total, automatic_attempts_used, max_attempts, next_attempt_at_ms: number|null, last_http_status: number|null, last_error: string|null, dead_reason: string|null, created_at_ms, updated_at_ms, event: {id, endpoint_id, endpoint_slug, method, path, received_at_ms, signature_state}}`

`Attempt`:
`{id, delivery_id, attempt_no, manual, state, started_at_ms, finished_at_ms: number|null, duration_ms: number|null, request_headers_json, request_body_sha256, request_body_bytes, http_status: number|null, error_code: string|null, error_message: string|null, response_headers_json: string|null, response_body_text: string|null, response_body_base64: string|null, response_body_bytes: number|null, response_truncated}`

- `GET /api/v1/deliveries?status=&endpoint_id=&destination_id=&event_id=&limit=&cursor=` → `{data:[DeliverySummary], next_cursor}`
- `GET /api/v1/deliveries/{id}` → `{delivery: DeliverySummary, attempts:[Attempt]}`
- `POST /api/v1/deliveries/{id}/retry` → `{delivery: DeliverySummary}` (409 when attempting)
- `POST /api/v1/deliveries/{id}/stop` → `{delivery: DeliverySummary}`
- `POST /api/v1/deliveries/retry` `{delivery_ids:[string], max 100}` → `{updated, results:[{id, ok, error?: string}]}`
- `POST /api/v1/deliveries/stop` `{delivery_ids:[string], max 100}` → same shape
- `POST /api/v1/dead-letters/retry` `{delivery_ids:[string], max 100}` → same as bulk retry
- `POST /api/v1/dead-letters/delete` `{delivery_ids:[string], max 100}` → `{deleted}` (over 100 IDs returns `400 too_many`)

## Overview

- `GET /api/v1/overview` →
  `{signals:{received_24h, delivered_24h, dead_total, retrying, queued, oldest_queued_age_ms}, recent_events:[EventSummary], needs_attention:[DeliverySummary], next_retries:[DeliverySummary], busiest_endpoints:[{id,name,slug,event_count}], series:[{hour_start_ms, received, delivered, dead}]}`

## API keys

`ApiKey`: `{id, name, prefix, scopes:[string], created_at_ms, last_used_at_ms: number|null, expires_at_ms: number|null, revoked_at_ms: number|null}`

- `GET /api/v1/api-keys` → `{data:[ApiKey]}` (requires `keys` scope; read/operator/manage-only keys get `403 forbidden`)
- `POST /api/v1/api-keys` `{name, preset?: "read"|"operator"|"admin", scopes?: [string], expires_in_days?: 30|90|365|null}` → 201 `{api_key: ApiKey, token: string}` (token shown once; requires `keys` scope)
- `POST /api/v1/api-keys/{id}/revoke` → `{api_key: ApiKey}` (requires `keys` scope)

## Audit log

`AuditEntry`:
`{id, at_ms, actor_type: "owner"|"api_key"|"public", actor_id: string|null, action, resource_type: string|null, resource_id: string|null, metadata_json: string|null}`

- `GET /api/v1/audit?action=&resource_type=&resource_id=&actor_type=&from_ms=&to_ms=&limit=&cursor=` → `{data:[AuditEntry], next_cursor}`

Entries are ordered newest first (`at_ms DESC, id DESC`). Filters are exact matches except the
inclusive time bounds; invalid time values or `from_ms > to_ms` return `400 invalid_filter`.
Actions include `setup`, `login`, `password.change`,
`endpoint.create/update/delete/rotate_url/rotate_secret/test_event`,
`destination.create/update/delete/rotate_secret/test`, `destination.pause/resume`,
`route.create/update/delete`, `event.replay`, `event.replay_bulk`,
`delivery.retry/stop/retry_bulk/stop_bulk`, `dead_letter.delete`, `api_key.create/revoke`, and
`settings.update`. Audit writes are best-effort and metadata must never contain secrets, tokens, or
ingress slugs. The log is not retention-purged automatically.

## Operations endpoints

These endpoints are not under `/api/v1` and require no authentication in either mode; they expose
only aggregate state or build metadata (never IDs, slugs, URLs, payloads, or secrets):

- `GET/HEAD /healthz` → `{ok: true, version, mode: "private"|"public"}`
- `GET/HEAD /readyz` → same shape when the database answers, otherwise `503 not_ready`
- `GET/HEAD /metrics` → Prometheus text exposition (`Content-Type: text/plain; version=0.0.4; charset=utf-8`,
  `Cache-Control: no-store`). Series: `posthook_info{version,mode}`,
  `posthook_events_stored`, `posthook_events_received_24h`,
  `posthook_deliveries{status="queued"|"attempting"|"retrying"|"delivered"|"dead"}` (all labels
  zero-filled), `posthook_oldest_queued_delivery_age_seconds`, `posthook_endpoints`,
  `posthook_routes_enabled`, and `posthook_destinations`.
- Other methods on these operations endpoints return `405 method_not_allowed`.

All of these responses carry the same security headers as the API and console. `/metrics` is
unauthenticated aggregate metadata in both modes; never expose IDs, slugs, URLs, payloads, or
secrets.
