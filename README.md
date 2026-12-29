# PostHook

Webhook server written fully in Blood with an embedded Svelte console, management CLI, and SQLite storage, shipped as one executable. Receive any HTTP request on a generated ingress URL, keep the exact bytes, verify signatures, filter and fan out to signed destinations with durable retries, and inspect or replay everything from the console or the `ph` CLI.

![PostHook operator console showing the Overview with demo webhook data: signal counts, needs-attention deliveries, live events, and 24-hour charts](./docs/console.png)

## Get started

Requirements: Linux x86-64 (Haswell/Zen or newer) with Clang 16+, `blood` 0.0.25, and Node.js 26+ with npm.

```sh
# Install as a systemd service (includes the single self-contained binary)
sudo ./scripts/install.sh

# Or install locally without systemd (~/.local/bin/ph)
./scripts/install.sh

# Or build and run from source
./scripts/build.sh
mkdir -p data
POSTHOOK_ADDR=127.0.0.1 POSTHOOK_PORT=8787 \
POSTHOOK_DB=./data/posthook.db \
POSTHOOK_BASE_URL=http://127.0.0.1:8787 \
./ph
```

Open `http://127.0.0.1:8787`. Private mode is the default: create the single owner account at `/setup`. For public mode, set `POSTHOOK_PUBLIC=1` in your env file and restart. Both modes expose the same features; only authentication differs.

```sh
# CLI quick example (omit POSTHOOK_API_KEY in public mode)
export POSTHOOK_URL=http://127.0.0.1:8787
export POSTHOOK_API_KEY=phk_...
ph status
ph endpoints create "Stripe production" --preset stripe
ph events list
ph send stripe-production-a1b2c3 --body '{"hello":"world"}'
```

## Documentation

- **[Detailed guide](./docs/GUIDE.md)** — deployment, reverse proxy, modes, configuration, CLI, architecture, performance and security limits.
- **[API reference](./docs/API.md)** — REST/SSE contract.
- **[Product](./PRODUCT.md)**, **[Design](./DESIGN.md)**, **[Security](./SECURITY.md)** and **[AGENTS.md](./AGENTS.md)** — product/design contracts and AI-agent instructions.

MIT — see [LICENSE](./LICENSE).
