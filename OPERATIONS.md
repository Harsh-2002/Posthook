# Operations

**Retired on 2026-10-08.** All Posthook deployment resources listed below were deleted at the owner’s request. See `docs/retirement.json` for the verified removal record. Domain registration, mail/verification DNS, unrelated services, source code, and GitHub repositories were preserved. The configuration below documents the retired system; do not reprovision it without a new request.

## Production resources

- Worker `posthook`, custom domain `posthook.dev`, Workers Free.
- One private R2 Standard bucket `posthook`; native binding `FILES`.
- Static Assets binding `ASSETS`, frontend SPA fallback; Worker first for `/api/*` and `/f/*` only.
- Scheduled Trigger `*/5 * * * *`.
- Eight-day lifecycle fallback at empty prefix, covering every object. Multipart abort at seven days.
- Bucket CORS GET/HEAD only, wildcard origins for bearer URLs, Range allowed. No public listing or upload permission.
- `r2.dev` disabled; no public R2 custom domains; workers.dev/previews disabled.
- Persistent request telemetry disabled. Application logs contain aggregate counts/event codes, never file bodies, descriptions, filenames, deletion capabilities, or credentials.

The old `posthook-docs` Worker, both old repository build triggers, `docs`, `api`, `submit`, `files`, and `forms` application DNS/public bucket endpoints were retired. The old bucket contents were removed and the bucket recreated. The archive GitHub repository, mail records, and unrelated Workers/buckets were preserved.

## Signing credentials

Worker secrets: `TOKEN_SECRET`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`. `PUBLIC_ORIGIN=https://posthook.dev` is a nonsecret variable. No account ID or credentials belong in tracked files.

The production R2 credential is an **account-owned, private, bucket-scoped Bucket Item Read token** limited to `posthook`. Its access key is the token ID and its secret access key is the SHA-256 digest of the token value, using the documented R2 token conversion. Upload/delete use the native Worker binding, so this credential needs no write permission.

The official cf CLI was able to provision the scoped credential automatically; no manual credential step was required. For future replacement, use `cf cli search "create account owned API token"`, inspect help, and create a policy with the **Bucket Item Read** permission group's ID and resource `com.cloudflare.edge.r2.bucket.<ACCOUNT_ID>_default_posthook`. Capture the response privately, derive the S3 secret, and upload secrets from a mode-0600 file outside the repository.

If token creation is unavailable with future authentication, the exact manual alternative is Cloudflare Dashboard → R2 Object Storage → Manage R2 API Tokens → Create Account API Token → **Object Read only** → **Apply to specific buckets only: posthook**. Save the Access Key ID and Secret Access Key once shown. Set these as the Worker secrets, along with the account ID and a cryptographically random TOKEN_SECRET of at least 32 characters.

Deploy a private JSON secrets file with:

```sh
npm run build
cf deploy --provision=false --secrets-file /private/path/posthook-secrets.json
```

Subsequent deployment preserves existing secrets. Never use sample credentials in production. Rotating TOKEN_SECRET invalidates all current sharing and deletion tokens. Rotating R2 credentials invalidates outstanding presigned URLs; new raw redirects use the new credential. Remove temporary secret files after verification.

## Storage configuration

```sh
cf r2 buckets lifecycle update posthook --rules @scripts/lifecycle.json --force
cf r2 buckets cors update posthook --rules @scripts/cors.json --force
cf r2 buckets lifecycle get posthook
cf r2 buckets cors get posthook
cf r2 buckets domains managed list --bucket-name posthook
cf r2 buckets domains custom list --bucket-name posthook
```

Use `cf cli search` first when discovering commands; commands above were verified for the deployed CLI version. Keep discovery queries generic and anonymous. Never turn on a public bucket domain.

Cleanup is idempotent: when a file deletion fails, its expiry entry remains. If index deletion fails after the file was deleted, the next pass retries harmlessly. Malformed index records cannot redirect deletion to arbitrary keys; lifecycle eventually removes them. A large backlog is processed over several runs. Confirm configuration and observe a small expired test registration before relying on cleanup after a change.

## Local development

Create `.dev.vars` (gitignored) with entirely fake values:

```dotenv
TOKEN_SECRET=local-development-only-secret-at-least-32-characters
R2_ACCOUNT_ID=local
R2_ACCESS_KEY_ID=local
R2_SECRET_ACCESS_KEY=local
ALLOW_TEST_TTL=local-only
```

Run `npm run dev:api` and `npm run dev`. Local-only TTLs such as `1s` work only with `ALLOW_TEST_TTL=local-only`; never set that variable in production. The simulated R2 binding stores objects locally, but fake S3 credentials cannot deliver bytes from the public R2 endpoint. Local pre-upload previews work; use browser fixtures or the explicit production proxy for delivery tests.

## Boundaries

Logical expiry uses absolute server timestamps; frontend countdowns are advisory and depend on client clocks. No database operations occur. The API's basic health endpoint checks required signing configuration, not an exhaustive storage read/write probe. Lifecycle is a configured asynchronous fallback, not an eight-day exact-time deletion guarantee.

Do not enable paid Workers services, attach public bucket domains, overwrite conflicting DNS, change unrelated resources, or reconnect archive-repository build triggers during maintenance. Review current Free-plan quotas and R2 billing before high-volume use; no application throttle is installed.
