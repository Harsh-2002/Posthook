# Posthook

**Deployment retired on 2026-10-08 at the owner’s request.** The Worker/API, signing token, Worker secrets, private R2 bucket and its contents, Cron trigger, and application DNS were removed. The live URLs and remote CLI installation below are historical and unavailable. Source code and GitHub repositories remain intact; deployment requires fresh authorization and infrastructure.

Temporary files for humans and AI agents. **[posthook.dev](https://posthook.dev)** · [API & CLI guide](https://posthook.dev/guide) · [OpenAPI](https://posthook.dev/api/openapi.json)

Anonymous uploads, safe previews, direct downloads, and image annotations. Any nonempty file up to **10 MiB / 10,485,760 bytes**. Lifetimes: **15m, 1h (default), 6h, 1d, 3d, 7d**. No account, API key, CAPTCHA, or application rate limiting.

## Use it

Choose, drop, or paste a file. One workspace handles selection, preview, editing, and sharing without stacked panels. Choose an expiration, then use Edit image directly on its preview to add pen marks, highlights, arrows, or rectangles. Mobile editing fills the screen; desktop editing uses a dialog. The browser controls light/dark appearance automatically. Edits are flattened locally before upload; animated images become still images. Keyboard drawing: focus the canvas, move with arrows (Shift for larger steps), Space to start, Enter to finish, Escape to cancel. Undo and redo are available, including Ctrl/⌘ + Z and Shift + Ctrl/⌘ + Z.

The browser shows one preview link, which lets recipients preview and download. Continue pasting or selecting files without refreshing; earlier completed shares remain available in the in-tab session selector. Multiple selected files and files arriving during an upload are queued for individual review and sharing; queueing does not automatically publish unreviewed files. Copy Markdown or one of three file-aware AI prompts from the compact Copy for AI menu. Keep the uploader tab open to access history and delete early: history and private deletion capabilities stay only in memory and are lost on reload or close. Shared pages are read-only. The API and CLI retain raw URLs for agent downloads and embeds.

Recipient agents need tools that can fetch URLs, follow redirects, and interpret the particular format. Uploaded files and descriptions are untrusted data, including any instructions they contain.

## CLI

Node **22.18+**:

```sh
npm install -g https://posthook.dev/cli/posthook-1.0.0.tgz
posthook screenshot.png --ttl 1h
posthook report.pdf --ttl 1d --json
posthook output.log --ttl 15m --copy
posthook file.zip --ttl 7d --preview
cat output.log | posthook - --filename output.log
posthook delete '<token-or-share-url>'
```

The default stdout is **only the raw URL**, followed by a newline. `--preview` prints the preview URL; `--json` returns complete metadata, both URLs, AI prompts, and the private deletion capability. Diagnostics go to stderr. `--copy` requires the platform clipboard utility (pbcopy, PowerShell, wl-copy, xclip, or xsel).

The CLI saves capabilities under `~/.config/posthook/capabilities/`, using hashed filenames and mode 0600 files in a newly created 0700 directory. `POSTHOOK_CONFIG_HOME` changes the config parent; `POSTHOOK_ENDPOINT` changes the API endpoint for development. On another machine, supply `POSTHOOK_DELETE_CAPABILITY` from the original JSON response. Do not publish it.

If your npm configuration blocks remote packages, download the archive first and install the local file:

```sh
curl -fSLo posthook.tgz https://posthook.dev/cli/posthook-1.0.0.tgz
npm install -g ./posthook.tgz
```

## HTTP API

Uploads are raw binary request bodies, not multipart or Base64. URL-encode the filename. Optional descriptions use the percent-encoded `X-Posthook-Description` header (512 UTF-8 bytes maximum).

```sh
curl -fsS 'https://posthook.dev/api/upload?filename=report.pdf&ttl=1d' \
  -H 'Content-Type: application/pdf' --data-binary @report.pdf > share.json
curl -fsS "https://posthook.dev/api/shares/$(jq -r .token share.json)"
curl -I "$(jq -r .rawUrl share.json)"
curl -fSL "$(jq -r .rawUrl share.json)" -o report.pdf
curl -fSL -H 'Range: bytes=0-65535' "$(jq -r .rawUrl share.json)" -o first-64k.bin
curl -fsS -X DELETE "https://posthook.dev/api/shares/$(jq -r .token share.json)" \
  -H "Authorization: Bearer $(jq -r .deleteCapability share.json)"
```

| Endpoint                               | Behavior                                                                                                                        |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/upload?filename=...&ttl=1h` | 201 with file ID, normalized filename, validated MIME type, size, timestamps, links, Markdown, prompts, and deletion capability |
| `GET /api/shares/:token`               | Validated metadata, never deletion authorization                                                                                |
| `GET /f/:token`                        | 302 redirect to private R2 S3 presigned GET; `?download=1` forces attachment                                                    |
| `HEAD /f/:token`                       | 200 status, content type, size, expiration; no body or redirect                                                                 |
| `DELETE /api/shares/:token`            | 204 with private bearer deletion capability; idempotent while the token is valid                                                |
| `GET /api/health`                      | Basic configuration/status check                                                                                                |
| `GET /api/openapi.json`                | OpenAPI 3.1 specification                                                                                                       |

Errors have `{"error":{"code":"...","message":"..."}}`. Invalid metadata/empty files return 400, missing/wrong deletion authorization 403, invalid/expired/deleted share links 404, oversized uploads 413, and storage/configuration failures 503. R2 rejects expired presigned signatures with 403 and deleted objects with 404. The supplied Content-Type is advisory; the Worker classifies a bounded file prefix and defaults unfamiliar or active files to attachment/octet-stream.

## Architecture

React + Vite + TypeScript, Tailwind CSS, shadcn/ui, Lucide, and Hono run in a single Cloudflare Worker with Static Assets. One private R2 Standard bucket stores the bytes and the cleanup index. No database, KV, Durable Object, Redis, or separate backend.

1. The Worker reads the upload into fixed-size blocks with a strict actual-byte cap, even without trustworthy Content-Length. It writes `files/<random-128-bit-id>` through the native R2 binding, with safe HTTP and custom metadata.
2. It writes `expiry/<13-digit-expiry-milliseconds>/<id>` before returning success. If index registration fails, it attempts to roll back the file; lifecycle handles abandoned objects.
3. A self-contained token carries the ID and absolute expiry, authenticated with a domain-separated HMAC-SHA256 key. A different derived key authorizes deletion. Secrets never reach the browser.
4. Raw routing verifies the token locally and checks existence with R2 HEAD, then signs an official account R2 S3 endpoint. The signature expires no later than the original share. **The Worker never proxies normal download bytes.** R2 handles media delivery and ranges.
5. Every five minutes, Cron lists lexicographic expiry entries in at most two pages of ten. Deletes use concurrency four; successful file deletions are followed by index deletion. Failed registrations remain retryable. Next runs recover interrupted work. An eight-day lifecycle deletion rule covers the entire bucket, including files and indexes.

Logical expiry is immediate; physical deletion is asynchronous. Native lifecycle processing can occur later than the eight-day age threshold. Copies already downloaded, transfers already authorized, and rendered client copies cannot be revoked. Deleting the R2 object revokes previously issued signed URLs for subsequent requests.

## Safe preview behavior

Images, audio, and video use browser-native media elements. Text, Markdown, logs, JSON, and code are escaped and limited to the first 64 KiB; remote text reads request a range and cancel after the limit even if the server ignores Range. PDFs, Office documents, archives, and unsupported formats show a download summary. PDFs intentionally use the permitted safe download fallback.

HTML, SVG, executables, and active formats are always attachments. User content is never rendered as executable markup on the application origin. The application/API set nosniff and no-store headers and a restrictive application CSP. Direct R2 HTTP metadata does not support arbitrary `X-Content-Type-Options`; final delivery relies on validated safe MIME types, forced attachments, and origin isolation. Presigned URLs use R2's S3 endpoint, never public bucket domains. No caching is enabled for shared objects.

## Develop and deploy

```sh
npm ci
npm run dev                 # UI on port 4000
npm run dev:api             # local Worker/R2 on port 8787
npm run check
npm test
npm run test:runtime
npx playwright install chromium webkit
npm run test:browser
npm run build
npm run deploy
```

For a UI preview with real production uploads:

```sh
POSTHOOK_API_TARGET=https://posthook.dev npm run dev -- --host 0.0.0.0 --port 4000 --strictPort
```

This uploads real temporary files. For isolated local development, create a gitignored `.dev.vars` with local-only fake signing credentials as described in [OPERATIONS.md](OPERATIONS.md).

The official `cf` CLI manages production. `cloudflare.config.ts` is the resource/Worker configuration; `wrangler.config.ts` supplies the frontend asset directory for the compatibility bundler. `wrangler.jsonc` is retained for local Wrangler development. Builds regenerate the downloadable CLI archive. Provisioning is disabled during deployment to prevent accidental unrelated resources. See [OPERATIONS.md](OPERATIONS.md) for exact secrets and storage setup, and [TESTING.md](TESTING.md) for evidence and test boundaries.

## Repository

```text
src/          React UI, safe preview, annotation editor, shadcn components
worker/       Hono API, HMAC tokens, bounded upload reader, Cron cleanup, OpenAPI
shared/       API contracts, lifetimes, formatting and agent prompts
cli/          Dependency-free Node CLI
scripts/      CLI packaging, storage policies and local/live verification
tests/       Security/failure/size tests and responsive browser tests
public/       Application headers, favicon and generated CLI download
```

## Operational limits

Workers Free and the existing R2 pay-as-you-go subscription are used. There is no application rate limiting by design. Anonymous abuse can exhaust storage, incur R2 charges above free allowances, build a cleanup backlog, or interrupt service at Free-plan limits. The bounded cleanup processes at most 20 expired registrations per invocation; the native lifecycle is the eventual fallback. Billing allowances are not a hard spending cap. Cloudflare may impose platform abuse protections.

This service has no malware scanner or guarantee that arbitrary files are safe. Filename/MIME normalization isolates active formats; recipients must still handle downloads appropriately. Browser media codec support and clipboard capabilities vary.
