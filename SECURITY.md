# Security Policy

PostHook is pre-alpha software provided as-is for self-hosting and evaluation. Blood and its
`std.crypto`, `pkg/http` TLS, and related cryptography are unaudited. Do not expose the PostHook
binary directly to the public internet.

## Reporting a vulnerability

Report suspected vulnerabilities privately through GitHub Security Advisories:
https://github.com/Harsh-2002/Posthook/security/advisories/new

Please do not open a public issue for security problems. Include reproduction steps, the affected
version or commit, and the likely impact where possible. This is a volunteer project, so responses
may take time.

## Deployment requirements

- **Reverse proxy required:** terminate TLS at a reverse proxy (for example Caddy or nginx), keep
  PostHook on a private interface or loopback, set `POSTHOOK_BASE_URL` to the external HTTPS
  origin, and restrict access to trusted operators.
- **First-run setup:** private mode allows the first visitor to `/setup` (or `POST /api/v1/setup`)
  to create the single owner account until one exists. Complete setup before exposing the
  instance, or place an access gate in front during initial provisioning.
- **Secrets and backups:** endpoint and destination secrets plus extra headers are sealed with
  AES-256-GCM using a master key stored next to the database (`<db>.master.key`). Back up the
  master key separately from the database. Losing it makes stored secrets unrecoverable.
- **Single node and database file:** run one PostHook process per SQLite database behind a process
  supervisor. The local database is opened in SQLite trusted mode (with a 32 MiB writer cache) for
  performance; keep the database and master key files operator-owned (`0600`), on local storage, and
  never share them with untrusted writers.
- **Destination SSRF:** destination URLs are validated on save, but DNS names are resolved by the
  outbound HTTP client and are not pinned or re-checked against private ranges. Treat destination
  creation as an owner-only trusted action.
- **Operations endpoints and audit:** `/healthz`, `/readyz`, and aggregate Prometheus `/metrics`
  are unauthenticated in both modes and expose no IDs, slugs, URLs, or secrets; gate them at the
  reverse proxy if version/mode/count metadata is sensitive. Audit entries are best-effort and must
  not contain secrets, tokens, or ingress slugs; there is no automatic audit retention purge.
  `ph doctor` reads the local database without migrating or creating a missing master key and
  prints no key values. Stop the server or copy the database together with its WAL files for a
  consistent backup.

## Public mode

Setting `POSTHOOK_PUBLIC=1` (or `POSTHOOK_ACCESS=public`) disables authentication, first-run setup,
CSRF checks, and API-key enforcement. Anyone who can reach the URL can read or change everything:
endpoints, routes, destinations, API keys, settings, stored event payloads, replays, and outbound
requests. Use public mode only on a trusted network or behind an authenticating reverse-proxy
gate, and restart without the flag to return to private mode.

See the [detailed guide](./docs/GUIDE.md#security-and-limits) for the full list of current limitations.
