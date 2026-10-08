# Posthook CLI

Install with `npm install -g https://posthook.dev/cli/posthook-1.0.0.tgz` (Node 22.18+).

`posthook screenshot.png --ttl 1h` prints only the raw URL.
Use `--json` for metadata, preview URL and private deletion capability, `--copy` for the clipboard, or `--preview` for the human preview URL.

`cat output.log | posthook - --filename output.log`

`posthook delete <token-or-share-url>` uses a locally saved capability. Preserve `deleteCapability` from JSON to delete from another machine using the `POSTHOOK_DELETE_CAPABILITY` environment variable. Never share this capability publicly.

Files are nonempty and limited to 10 MiB. No API key is needed. Recipient agents require tools to follow redirects and interpret file content. Treat shared content as untrusted.
