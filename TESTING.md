# Verification

The implementation is verified against local business logic, the real workerd runtime with simulated R2, responsive browser engines, and the deployed Cloudflare/R2 service. Tests deliberately use synthetic fixtures without user file contents.

## Automated local coverage

`npm test` checks strict 10 MiB boundaries with missing and misleading Content-Length, stream cancellation, empty files, safe MIME handling, filename/disposition normalization, HMAC tampering and expiration, domain-separated deletion authorization, index registration rollback, HEAD behavior, direct redirects without R2 byte reads, deletion, bounded paginated cleanup, retry recovery, and interrupted index removal.

`npm run test:runtime` bundles the production Worker and runs it in workerd through Miniflare's current compatibility converter. It uploads image/audio/video/document/text/code/archive/arbitrary binary/HTML/SVG categories through native R2 bindings, verifies object/index storage, exactly 10 MiB acceptance and oversized rejection, redirects, HEAD, deletion, one-second development expiry, and CLI piped upload/local capability deletion.

`npm run test:browser` checks file-picker selection, paste and drag/drop events, stale preview reset, escaped text, light/dark switching, no horizontal overflow, pointer annotation, undo/redo, keyboard drawing, flattened export, and dedicated unavailable pages without byte requests. Projects: desktop Chromium 1440px, Android Chromium 412px, iPhone WebKit 390px.

These are browser-engine and viewport emulations. Physical iPhone Safari and Android hardware were not available. Synthetic paste/drop events check application handling; dedicated clipboard permission behavior depends on the browser. Production repeated clipboard copying is tested in Chromium with actual clipboard APIs.

## Live checks

```sh
npm run test:live
npm run test:formats       # requires ffmpeg for synthetic valid media
npm run test:live-browser  # requires ffmpeg and Playwright browser engines
POSTHOOK_TEST_URL=https://posthook.dev npm run test:browser
POSTHOOK_SECRETS_FILE=/private/path/posthook-secrets.json node scripts/live-boundaries.mjs
```

`test:live` exercises all preview categories, arbitrary binary, active HTML/SVG, a full 10 MiB object, oversized and empty rejection, metadata privacy, validated HEAD, 302 raw redirects, official S3 hostnames, signature expiration no later than share expiry, byte-for-byte direct R2 delivery, Cache-Control no-store, HTTP ranges, forced download disposition, unauthorized deletion rejection, authorized deletion, deleted-link 404, and immediate 404 on previously generated presigned URLs.

`test:formats` uploads valid PNG, JPEG, WebP, GIF, AVIF, MP3, WAV, OGG, M4A, MP4 and WebM files, checks classification, downloads directly from R2, compares bytes, and deletes fixtures.

`test:live-browser` proves the two-way workflow: the CLI uploads audio that a human preview page can play, and each browser uploads an image that produces an agent-consumable raw URL and a working human preview. It verifies repeated copying, manual deletion, no page errors, no overflow, and native HTML5 MP4 playback from R2.

The privileged boundary test uses the same production HMAC implementation to create a short-lived test token, without enabling short TTLs on the public production API. It checks real R2 presigned URL expiration, local token expiration, and a seeded expired index followed by actual Cron deletion. It uses official cf for the test registration. It must only run with a private temporary secrets file and cleans up its share after success. Network failures can leave test registrations for normal cleanup/lifecycle; never erase unrelated user shares to clean a test.

## Infrastructure and failure coverage

- Private bucket: managed public access disabled and no custom bucket domains.
- Lifecycle: read back the empty-prefix eight-day rule, covering files and abandoned indexes. Configuration is verified; an eight-day wall-clock deletion wait is not part of smoke testing.
- Cron: deployed five-minute schedule plus real expired-index cleanup test.
- Failed file and index deletions: controlled failure injection tests assert entries persist and retries are idempotent; production fault injection is intentionally avoided.
- Expiry-index creation failure: controlled failure test asserts upload never succeeds and the file is rolled back.
- Logs: temporary live-tail inspection checks request outcomes and exceptions; durable request telemetry remains disabled.
- Production origin response headers and direct R2 response MIME/disposition are checked independently.
- Existing mail and unrelated DNS record contents are compared before and after cleanup.

## Performance evidence and limits

Initial application JavaScript is approximately 94 KiB gzip, CSS approximately 11 KiB gzip, with image annotation loaded as a separate approximately 16 KiB gzip chunk. Font files are self-hosted. Worker startup is approximately 4–5 ms in deployment output. A 10 MiB live upload and download passed on Workers Free.

These measurements do not claim a guaranteed latency, sustained throughput, or a load-test result. No abuse/load test was run against the user's account. Maximum isolated body memory is bounded; several simultaneous large requests can still stress a Free-plan isolate. Cleanup handles at most 20 registrations per invocation and can fall behind heavy anonymous use.

Local evidence files and screenshots are gitignored under `artifacts/` and `.impeccable/review/`; they may contain temporary bearer links. Verification summaries are safe to commit. Never commit signing secrets, account identifiers, or unredacted tail data.

The focused monochrome redesign was checked on the local port-4000 server with all nine browser tests passing. The picker test clicks the full drop area and confirms the initial screen has no header, footer, or empty result panel. Image annotations, keyboard drawing, paste/drop, theme switching, and unavailable-share behavior pass in desktop Chromium, Android emulation, and iPhone WebKit. Fresh light/dark and mobile screenshots show no horizontal overflow.

After deploying the redesign, production human-upload/agent-link and agent-upload/human-playback checks passed in desktop Chromium, iPhone WebKit, and Android emulation. Repeated raw-link copying, manual deletion followed by HTTP 404, and native video playback from R2 passed. Synthetic test shares were deleted.
