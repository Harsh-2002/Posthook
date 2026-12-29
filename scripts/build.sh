#!/usr/bin/env bash
# Build the PostHook console and produce a self-contained `ph` binary with the console embedded.
set -euo pipefail

REPO_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$REPO_ROOT/ph"
SKIP_UI=0

usage() {
	cat <<'EOF'
Build PostHook into a single self-contained binary.

Usage: scripts/build.sh [options]

Options:
  -o, --output PATH   Output binary path (default: ./ph)
  --skip-ui           Reuse the existing ui/build instead of rebuilding the console
  -h, --help          Show this help

Requirements: blood 0.0.25 on PATH; Node.js 26+ and npm for building the console.
EOF
}

while [ "$#" -gt 0 ]; do
	case "$1" in
		-o|--output) OUT="$2"; shift 2 ;;
		--skip-ui) SKIP_UI=1; shift ;;
		-h|--help) usage; exit 0 ;;
		*) echo "Unknown option: $1" >&2; usage >&2; exit 2 ;;
	esac
done

command -v blood >/dev/null 2>&1 || { echo "blood (0.0.25) is required on PATH: https://github.com/anomalyco/blood" >&2; exit 1; }

cd "$REPO_ROOT"

echo "==> Verifying Blood dependencies"
blood pkg fetch

if [ "$SKIP_UI" != "1" ]; then
	command -v node >/dev/null 2>&1 || { echo "Node.js 26+ is required on PATH." >&2; exit 1; }
	command -v npm >/dev/null 2>&1 || { echo "npm is required on PATH." >&2; exit 1; }
	echo "==> Building console"
	(
		cd ui
		if [ ! -d node_modules ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
			npm ci --no-audit --no-fund
		fi
		npm run build
	)
fi

[ -f ui/build/200.html ] || { echo "ui/build/200.html is missing; run without --skip-ui." >&2; exit 1; }

STUB="$REPO_ROOT/src/embedded_ui.blood"
BACKUP="$(mktemp "${TMPDIR:-/tmp}/posthook-embed-stub.XXXXXX")"
cp "$STUB" "$BACKUP"
restore_stub() {
	cp "$BACKUP" "$STUB"
	rm -f "$BACKUP"
}
trap restore_stub EXIT

echo "==> Embedding console assets"
node scripts/embed-ui.mjs ui/build "$STUB"

case "$OUT" in
	/*) ;;
	*) OUT="$REPO_ROOT/$OUT" ;;
esac
echo "==> Building self-contained binary"
blood build posthook.main -o "$OUT"
echo "Built $OUT"
