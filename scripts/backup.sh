#!/usr/bin/env bash
# Offline, fail-closed backup for a single-node PostHook instance.
# The server must be stopped: SQLite WAL files are copied as a set only after
# verifying that no process holds the database open and nothing changes mid-copy.
set -euo pipefail

usage() {
	cat <<'EOF'
Create a verified offline backup of a single-node PostHook instance.

Usage: scripts/backup.sh --db PATH [options]

The PostHook server MUST already be stopped before running this script. It
refuses to run if the database, WAL/SHM files, or master key file are held open
by any process, if a rollback journal is present, or if source files change
during the copy. The backup is staged and `ph doctor` verified before it is
published.

Options:
  --db PATH     SQLite database path (default: $POSTHOOK_DB; required if unset)
  --out DIR     Backup directory to create (default: ./posthook-backup-<UTC>)
  --ph PATH     PostHook binary for doctor verification (default: $PH_BIN, ./ph, or ph on PATH)
  -h, --help    Show this help

Artifact layout (directory mode 0700, files mode 0600):
  manifest.txt              Format, UTC/epoch timestamps, key source, per-file SHA-256/size/mode/mtime
  posthook.db               Database copy (always named posthook.db)
  posthook.db-wal           Present only if a WAL file existed when stopped
  posthook.db-shm           Present only if an SHM file existed when stopped
  posthook.db.master.key    Present when the key comes from <db>.master.key

If POSTHOOK_MASTER_KEY is set in the environment, the active key is the
environment value; it is noted in the manifest (key_source=env, key_included=0)
and never written to the backup. Back that value up separately and securely.
If the key is file-based, the key file is included (key_source=file).

Exit status: 0 on success, non-zero on any safety or verification failure.
EOF
}

fail() {
	echo "backup: error: $*" >&2
	exit 1
}

REPO_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
DB=""
OUT=""
PH="${PH_BIN:-}"

while [ "$#" -gt 0 ]; do
	case "$1" in
		--db)
			[ "$#" -ge 2 ] || fail "--db requires a path"
			DB="$2"
			shift 2
			;;
		--out)
			[ "$#" -ge 2 ] || fail "--out requires a path"
			OUT="$2"
			shift 2
			;;
		--ph)
			[ "$#" -ge 2 ] || fail "--ph requires a path"
			PH="$2"
			shift 2
			;;
		-h|--help)
			usage
			exit 0
			;;
		*)
			echo "backup: unknown option: $1" >&2
			usage >&2
			exit 2
			;;
	esac
done

if [ -z "$DB" ]; then
	DB="${POSTHOOK_DB:-}"
fi
[ -n "$DB" ] || fail "database path is required (--db PATH or POSTHOOK_DB)"

[ -e "$DB" ] || fail "database not found: $DB"
[ -L "$DB" ] && fail "database path must not be a symlink: $DB"
[ -f "$DB" ] || fail "database is not a regular file: $DB"
[ -r "$DB" ] || fail "database is not readable: $DB"

DB_ABS="$(readlink -f -- "$DB")" || fail "could not resolve database path: $DB"

if [ -z "$PH" ]; then
	if [ -x "$REPO_ROOT/ph" ]; then
		PH="$REPO_ROOT/ph"
	elif command -v ph >/dev/null 2>&1; then
		PH="$(command -v ph)"
	fi
fi
[ -n "$PH" ] || fail "PostHook binary not found; pass --ph PATH or set PH_BIN"
case "$PH" in
	/*) ;;
	*) PH="$PWD/$PH" ;;
esac
[ -x "$PH" ] || fail "PostHook binary is not executable: $PH"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
if [ -z "$OUT" ]; then
	OUT="./posthook-backup-$STAMP"
fi
OUT_ABS="$(readlink -m -- "$OUT")" || fail "could not resolve output path: $OUT"
[ -n "$OUT_ABS" ] && [ "$OUT_ABS" != "/" ] || fail "invalid output path: $OUT"
[ -e "$OUT_ABS" ] && fail "backup destination already exists: $OUT_ABS"
[ -L "$OUT_ABS" ] && fail "backup destination must not be a symlink: $OUT_ABS"

OUT_PARENT="$(dirname -- "$OUT_ABS")"
mkdir -p -- "$OUT_PARENT" || fail "could not create output parent directory: $OUT_PARENT"

SRC_DB="$DB_ABS"
SRC_WAL="${DB_ABS}-wal"
SRC_SHM="${DB_ABS}-shm"
SRC_JOURNAL="${DB_ABS}-journal"
SRC_KEY="${DB_ABS}.master.key"

if [ -e "$SRC_JOURNAL" ]; then
	fail "SQLite rollback journal exists (${SRC_JOURNAL}); database is not cleanly stopped. Recover it first."
fi

# Decide which master key is active. The binary prefers POSTHOOK_MASTER_KEY over the file.
KEY_SOURCE="none"
KEY_INCLUDED=0
if [ -n "${POSTHOOK_MASTER_KEY:-}" ]; then
	KEY_SOURCE="env"
else
	[ -e "$SRC_KEY" ] || fail "master key file not found: $SRC_KEY (and POSTHOOK_MASTER_KEY is not set)"
	[ -L "$SRC_KEY" ] && fail "master key path must not be a symlink: $SRC_KEY"
	[ -f "$SRC_KEY" ] || fail "master key is not a regular file: $SRC_KEY"
	[ -r "$SRC_KEY" ] || fail "master key is not readable: $SRC_KEY"
	[ "$(stat -c %s -- "$SRC_KEY")" = "32" ] || fail "master key file must be exactly 32 bytes: $SRC_KEY"
	KEY_SOURCE="file"
	KEY_INCLUDED=1
fi

SOURCE_NAMES=("posthook.db")
SOURCE_PATHS=("$SRC_DB")
if [ -e "$SRC_WAL" ]; then
	[ -L "$SRC_WAL" ] && fail "WAL path must not be a symlink: $SRC_WAL"
	[ -f "$SRC_WAL" ] || fail "WAL path is not a regular file: $SRC_WAL"
	SOURCE_NAMES+=("posthook.db-wal")
	SOURCE_PATHS+=("$SRC_WAL")
fi
if [ -e "$SRC_SHM" ]; then
	[ -L "$SRC_SHM" ] && fail "SHM path must not be a symlink: $SRC_SHM"
	[ -f "$SRC_SHM" ] || fail "SHM path is not a regular file: $SRC_SHM"
	SOURCE_NAMES+=("posthook.db-shm")
	SOURCE_PATHS+=("$SRC_SHM")
fi
if [ "$KEY_INCLUDED" = "1" ]; then
	SOURCE_NAMES+=("posthook.db.master.key")
	SOURCE_PATHS+=("$SRC_KEY")
fi

STAGE=""
CHECK=""
cleanup() {
	if [ -n "$STAGE" ] && [ -d "$STAGE" ]; then
		rm -rf -- "$STAGE"
	fi
	if [ -n "$CHECK" ] && [ -d "$CHECK" ]; then
		rm -rf -- "$CHECK"
	fi
}
trap cleanup EXIT

check_no_open_handles() {
	[ -d /proc ] || fail "/proc is unavailable; cannot verify that the server is stopped"
	[ -r /proc/self/fd ] || fail "/proc file descriptors are unreadable; cannot verify that the server is stopped"
	local targets=("$SRC_DB")
	[ -e "$SRC_WAL" ] && targets+=("$SRC_WAL")
	[ -e "$SRC_SHM" ] && targets+=("$SRC_SHM")
	[ -e "$SRC_KEY" ] && targets+=("$SRC_KEY")
	local fd target t pid
	for fd in /proc/[0-9]*/fd/*; do
		[ -L "$fd" ] || continue
		target="$(readlink -- "$fd" 2>/dev/null || true)"
		[ -n "$target" ] || continue
		target="${target% (deleted)}"
		for t in "${targets[@]}"; do
			if [ "$target" = "$t" ]; then
				pid="${fd#/proc/}"
				pid="${pid%%/*}"
				fail "database files are open by pid ${pid} (${target}); stop PostHook before backup"
			fi
		done
	done
}

source_metadata() {
	local p
	for p in "${SOURCE_PATHS[@]}"; do
		stat -c '%d:%i:%s:%y' -- "$p"
	done
}

check_no_open_handles
META_BEFORE="$(source_metadata)"

STAGE="$(mktemp -d "${OUT_PARENT}/.posthook-backup.tmp.XXXXXX")" || fail "could not create staging directory"
chmod 700 -- "$STAGE"

i=0
while [ "$i" -lt "${#SOURCE_PATHS[@]}" ]; do
	src="${SOURCE_PATHS[$i]}"
	name="${SOURCE_NAMES[$i]}"
	cp -p -- "$src" "$STAGE/$name" || fail "failed to copy ${src}"
	chmod 600 -- "$STAGE/$name"
	i=$((i + 1))
done

check_no_open_handles
META_AFTER="$(source_metadata)"
[ "$META_BEFORE" = "$META_AFTER" ] || fail "source database files changed during backup; stop PostHook and retry"

CHECK="$(mktemp -d "${OUT_PARENT}/.posthook-backup.check.XXXXXX")" || fail "could not create verification directory"
chmod 700 -- "$CHECK"
i=0
while [ "$i" -lt "${#SOURCE_NAMES[@]}" ]; do
	name="${SOURCE_NAMES[$i]}"
	install -m 0600 -- "$STAGE/$name" "$CHECK/$name" || fail "failed to stage verification copy"
	i=$((i + 1))
done

# Verify integrity/schema/key presence on the throwaway copy so the published
# artifact stays byte-identical to the copied database set.
if [ "$KEY_INCLUDED" = "1" ]; then
	DOCTOR_OUT="$(env -u POSTHOOK_MASTER_KEY POSTHOOK_DB="$CHECK/posthook.db" "$PH" doctor 2>&1)" || {
		echo "$DOCTOR_OUT" >&2
		fail "ph doctor failed on the staged backup"
	}
else
	DOCTOR_OUT="$(POSTHOOK_DB="$CHECK/posthook.db" "$PH" doctor 2>&1)" || {
		echo "$DOCTOR_OUT" >&2
		fail "ph doctor failed on the staged backup (POSTHOOK_MASTER_KEY must identify the active key)"
	}
fi
printf '%s\n' "$DOCTOR_OUT" | grep -q '^result: healthy$' || {
	echo "$DOCTOR_OUT" >&2
	fail "ph doctor did not report a healthy staged backup"
}
printf '%s\n' "$DOCTOR_OUT" | grep -q '^integrity: ok$' || {
	echo "$DOCTOR_OUT" >&2
	fail "ph doctor did not confirm database integrity"
}
rm -rf -- "$CHECK"
CHECK=""

PH_VERSION="$("$PH" --version 2>/dev/null | head -n 1 || true)"
[ -n "$PH_VERSION" ] || PH_VERSION="unknown"

CREATED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
CREATED_EPOCH="$(date -u +%s)"

{
	printf 'format=posthook-backup-v1\n'
	printf 'created_at=%s\n' "$CREATED_AT"
	printf 'created_at_epoch=%s\n' "$CREATED_EPOCH"
	printf 'db_name=posthook.db\n'
	printf 'key_source=%s\n' "$KEY_SOURCE"
	printf 'key_included=%s\n' "$KEY_INCLUDED"
	printf 'ph_version=%s\n' "$PH_VERSION"
	printf 'doctor=healthy\n'
	i=0
	while [ "$i" -lt "${#SOURCE_NAMES[@]}" ]; do
		name="${SOURCE_NAMES[$i]}"
		src_path="${SOURCE_PATHS[$i]}"
		sha="$(sha256sum -- "$STAGE/$name" | awk '{print $1}')"
		[ "${#sha}" = "64" ] || fail "could not compute SHA-256 for ${name}"
		size="$(stat -c %s -- "$STAGE/$name")"
		mtime="$(stat -c %Y -- "$src_path")"
		printf 'file=%s sha256=%s size=%s mode=600 mtime=%s\n' "$name" "$sha" "$size" "$mtime"
		i=$((i + 1))
	done
} > "$STAGE/manifest.txt"
chmod 600 -- "$STAGE/manifest.txt"

[ -e "$OUT_ABS" ] && fail "backup destination appeared during backup: $OUT_ABS"
mv -T -- "$STAGE" "$OUT_ABS" || fail "could not publish backup directory: $OUT_ABS"
STAGE=""

FILE_COUNT="${#SOURCE_NAMES[@]}"
DB_SIZE="$(stat -c %s -- "$OUT_ABS/posthook.db")"
echo "backup: wrote ${OUT_ABS}"
echo "backup: ${FILE_COUNT} file(s), database ${DB_SIZE} bytes, doctor healthy, hashes written to manifest.txt"
if [ "$KEY_INCLUDED" = "1" ]; then
	echo "backup: master key file included as posthook.db.master.key (mode 0600)"
else
	echo "backup: master key NOT included (active key is POSTHOOK_MASTER_KEY env); back it up separately"
fi
