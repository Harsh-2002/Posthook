#!/usr/bin/env bash
# Build PostHook from source and install it as a single-node service.
# Works as an unprivileged local install (defaults under $HOME) or as root
# with a systemd unit (pass --systemd or let auto-detect enable it).
set -euo pipefail

usage() {
	cat <<'EOF'
Build and install PostHook from this repository.

Usage: scripts/install.sh [options]

Options:
  --prefix DIR       Install prefix for the binary (default: /usr/local as root, ~/.local otherwise)
  --lib-dir DIR      Where the built console is installed (default: <prefix>/lib/posthook)
  --data-dir DIR     Persistent database/master-key directory (default: /var/lib/posthook as root, ~/.local/share/posthook otherwise)
  --config-dir DIR   Environment file directory (default: /etc/posthook as root, ~/.config/posthook otherwise)
  --addr ADDR        Listen address (default: 127.0.0.1)
  --port PORT        Listen port (default: 8787)
  --base-url URL     Public origin used in generated ingress URLs (default: http://127.0.0.1:<port>)
  --user USER        Service user for the systemd unit (default: posthook system user when root)
  --systemd          Install and start the systemd service (requires root and systemd)
  --no-systemd       Do not install a systemd unit
  --force-env        Overwrite an existing posthook.env
  --skip-build       Reuse existing ui/build and built binary path from PH_BIN
  -h, --help         Show this help

Environment overrides: PREFIX, LIB_DIR, DATA_DIR, CONFIG_DIR, POSTHOOK_ADDR,
POSTHOOK_PORT, POSTHOOK_BASE_URL, SERVICE_NAME, SERVICE_USER, INSTALL_SYSTEMD,
FORCE_ENV, SKIP_BUILD, PH_BIN.
EOF
}

if [ "$(id -u)" -eq 0 ]; then
	default_prefix=/usr/local
	default_lib=/usr/local/lib/posthook
	default_data=/var/lib/posthook
	default_config=/etc/posthook
	default_systemd=auto
else
	default_prefix="${HOME}/.local"
	default_lib="${HOME}/.local/lib/posthook"
	default_data="${HOME}/.local/share/posthook"
	default_config="${HOME}/.config/posthook"
	default_systemd=0
fi

PREFIX="${PREFIX:-$default_prefix}"
LIB_DIR="${LIB_DIR:-$default_lib}"
DATA_DIR="${DATA_DIR:-$default_data}"
CONFIG_DIR="${CONFIG_DIR:-$default_config}"
POSTHOOK_ADDR="${POSTHOOK_ADDR:-127.0.0.1}"
POSTHOOK_PORT="${POSTHOOK_PORT:-8787}"
POSTHOOK_BASE_URL="${POSTHOOK_BASE_URL:-http://127.0.0.1:${POSTHOOK_PORT}}"
SERVICE_NAME="${SERVICE_NAME:-posthook}"
SERVICE_USER="${SERVICE_USER:-}"
INSTALL_SYSTEMD="${INSTALL_SYSTEMD:-$default_systemd}"
FORCE_ENV="${FORCE_ENV:-0}"
SKIP_BUILD="${SKIP_BUILD:-0}"
PH_BIN="${PH_BIN:-}"

while [ "$#" -gt 0 ]; do
	case "$1" in
		--prefix) PREFIX="$2"; shift 2 ;;
		--lib-dir) LIB_DIR="$2"; shift 2 ;;
		--data-dir) DATA_DIR="$2"; shift 2 ;;
		--config-dir) CONFIG_DIR="$2"; shift 2 ;;
		--addr) POSTHOOK_ADDR="$2"; shift 2 ;;
		--port) POSTHOOK_PORT="$2"; shift 2 ;;
		--base-url) POSTHOOK_BASE_URL="$2"; shift 2 ;;
		--user) SERVICE_USER="$2"; shift 2 ;;
		--systemd) INSTALL_SYSTEMD=1; shift ;;
		--no-systemd) INSTALL_SYSTEMD=0; shift ;;
		--force-env) FORCE_ENV=1; shift ;;
		--skip-build) SKIP_BUILD=1; shift ;;
		-h|--help) usage; exit 0 ;;
		*) echo "Unknown option: $1" >&2; usage >&2; exit 2 ;;
	esac
done

if ! [[ "$POSTHOOK_PORT" =~ ^[0-9]+$ ]] || [ "$POSTHOOK_PORT" -lt 1 ] || [ "$POSTHOOK_PORT" -gt 65535 ]; then
	echo "Invalid port: $POSTHOOK_PORT" >&2
	exit 2
fi

REPO_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/posthook-install.XXXXXX")"
cleanup() { rm -rf "$TMP_DIR"; }
trap cleanup EXIT

echo "==> Building PostHook from $REPO_ROOT"
if [ "$SKIP_BUILD" = "1" ]; then
	[ -f "$REPO_ROOT/ui/build/200.html" ] || { echo "ui/build is missing; run without --skip-build first." >&2; exit 1; }
	BIN_SRC="${PH_BIN:-$REPO_ROOT/ph}"
	[ -x "$BIN_SRC" ] || { echo "PH_BIN/binary not found: $BIN_SRC" >&2; exit 1; }
else
	command -v blood >/dev/null 2>&1 || { echo "blood (0.0.25) is required on PATH: https://github.com/anomalyco/blood" >&2; exit 1; }
	command -v node >/dev/null 2>&1 || { echo "Node.js 26+ is required on PATH." >&2; exit 1; }
	command -v npm >/dev/null 2>&1 || { echo "npm is required on PATH." >&2; exit 1; }
	echo "==> Installing console dependencies"
	(cd ui && npm ci --no-audit --no-fund)
	echo "==> Building console"
	(cd ui && npm run build)
	echo "==> Building server binary"
	blood build posthook.main -o "$TMP_DIR/ph"
	BIN_SRC="$TMP_DIR/ph"
fi

echo "==> Installing files"
install -d -m 0755 "$PREFIX/bin" "$LIB_DIR" "$CONFIG_DIR" "$DATA_DIR"
install -m 0755 "$BIN_SRC" "$PREFIX/bin/ph"
rm -rf "$LIB_DIR/ui.next"
cp -R "$REPO_ROOT/ui/build" "$LIB_DIR/ui.next"
chmod -R u=rwX,go=rX "$LIB_DIR/ui.next"
rm -rf "$LIB_DIR/ui"
mv "$LIB_DIR/ui.next" "$LIB_DIR/ui"

ENV_FILE="$CONFIG_DIR/posthook.env"
if [ -f "$ENV_FILE" ] && [ "$FORCE_ENV" != "1" ]; then
	echo "==> Keeping existing $ENV_FILE (use --force-env to replace)"
else
	umask 077
	cat > "$ENV_FILE" <<EOF
POSTHOOK_ADDR=${POSTHOOK_ADDR}
POSTHOOK_PORT=${POSTHOOK_PORT}
POSTHOOK_DB=${DATA_DIR%/}/posthook.db
POSTHOOK_WEB_DIR=${LIB_DIR%/}/ui
POSTHOOK_BASE_URL=${POSTHOOK_BASE_URL}
# Uncomment for public mode (no authentication):
# POSTHOOK_PUBLIC=1
# Optional: supply a 32-byte base64 key instead of the generated <db>.master.key file:
# POSTHOOK_MASTER_KEY=
EOF
	chmod 600 "$ENV_FILE"
fi

USE_SYSTEMD=0
case "$INSTALL_SYSTEMD" in
	1|true|yes)
		if [ "$(id -u)" -ne 0 ]; then
			echo "--systemd requires root; rerun with sudo or use --no-systemd." >&2
			exit 1
		fi
		command -v systemctl >/dev/null 2>&1 || { echo "systemctl is not available." >&2; exit 1; }
		[ -d /run/systemd/system ] || { echo "systemd is not running on this host." >&2; exit 1; }
		USE_SYSTEMD=1
		;;
	auto)
		if [ "$(id -u)" -eq 0 ] && command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
			USE_SYSTEMD=1
		fi
		;;
	0|false|no) ;;
	*) echo "Invalid INSTALL_SYSTEMD=$INSTALL_SYSTEMD" >&2; exit 2 ;;
esac

if [ "$USE_SYSTEMD" = "1" ]; then
	if [ -z "$SERVICE_USER" ]; then
		SERVICE_USER="posthook"
	fi
	if ! id -u "$SERVICE_USER" >/dev/null 2>&1; then
		if [ "$SERVICE_USER" = "posthook" ]; then
			useradd --system --home-dir "$DATA_DIR" --shell /usr/sbin/nologin posthook
		else
			echo "Service user does not exist: $SERVICE_USER" >&2
			exit 1
		fi
	fi
	SERVICE_GROUP="$(id -gn "$SERVICE_USER")"
	chown -R "$SERVICE_USER:$SERVICE_GROUP" "$DATA_DIR"
	chown root:"$SERVICE_GROUP" "$ENV_FILE" 2>/dev/null || true
	chmod 640 "$ENV_FILE" 2>/dev/null || true
	UNIT_FILE="/etc/systemd/system/${SERVICE_NAME}.service"
	cat > "$UNIT_FILE" <<EOF
[Unit]
Description=PostHook webhook server
Documentation=https://github.com/Harsh-2002/Posthook
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${SERVICE_USER}
Group=${SERVICE_GROUP}
WorkingDirectory=${DATA_DIR}
EnvironmentFile=${ENV_FILE}
ExecStart=${PREFIX%/}/bin/ph serve
Restart=on-failure
RestartSec=2
LimitNOFILE=65536
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=${DATA_DIR}
ProtectKernelTunables=true
ProtectControlGroups=true
RestrictSUIDSGID=true
LockPersonality=true
UMask=0077

[Install]
WantedBy=multi-user.target
EOF
	chmod 644 "$UNIT_FILE"
	echo "==> Starting ${SERVICE_NAME}.service"
	systemctl daemon-reload
	systemctl enable --now "${SERVICE_NAME}.service"
	systemctl --no-pager --lines=0 status "${SERVICE_NAME}.service" || true
	echo
	echo "PostHook is installed and running."
	echo "  Console: ${POSTHOOK_BASE_URL}"
	echo "  Config:  ${ENV_FILE}"
	echo "  Data:    ${DATA_DIR}"
	echo "Open ${POSTHOOK_BASE_URL} to finish first-run setup (or create endpoints directly in public mode)."
else
	echo
	echo "PostHook files installed."
	echo "  Binary: ${PREFIX%/}/bin/ph"
	echo "  Console: ${LIB_DIR%/}/ui"
	echo "  Config:  ${ENV_FILE}"
	echo "  Data:    ${DATA_DIR}"
	echo "Start it manually with:"
	echo "  set -a; . '${ENV_FILE}'; set +a; '${PREFIX%/}/bin/ph' serve"
	echo "Or rerun this script with sudo (or --systemd on a systemd host) to install the service."
fi
