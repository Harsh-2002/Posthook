#!/usr/bin/env bash
# Fail-closed restore of a PostHook offline backup into a new or empty directory.
set -euo pipefail

usage() {
	cat <<'EOF'
Restore a verified PostHook offline backup into a data directory.

Usage: scripts/restore.sh --backup DIR --target DIR [options]

The backup directory must be an artifact created by scripts/backup.sh. Every
payload hash, size, manifest field, and file set is verified before the target
is touched; `ph doctor` validates the database copy before publication. Files
are installed with mode 0600 (new target directories are mode 0700).

Options:
  --backup DIR   Backup artifact directory created by scripts/backup.sh
  --target DIR   Directory that will hold posthook.db (+ sidecars and key)
  --ph PATH      PostHook binary for doctor verification (default: $PH_BIN, ./ph, or ph on PATH)
  --force        Allow restoring into an existing non-empty directory; only
                 PostHook-managed names (posthook.db*, posthook.db.master.key)
                 are replaced/removed, other files are left untouched
  -h, --help     Show this help

Target contents after restore (when present in the backup):
  posthook.db, posthook.db-wal, posthook.db-shm, posthook.db.master.key

If the backup has key_source=env (key_included=0), POSTHOOK_MASTER_KEY must be
set in the environment for verification and for the restored server. If the
backup includes a key file, POSTHOOK_MASTER_KEY must be unset so the restored
key file is the active key. Exit status: 0 on success, non-zero on any failure.
EOF
}

fail() {
	echo "restore: error: $*" >&2
	exit 1
}

REPO_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP=""
TARGET=""
PH="${PH_BIN:-}"
FORCE=0

while [ "$#" -gt 0 ]; do
	case "$1" in
		--backup)
			[ "$#" -ge 2 ] || fail "--backup requires a path"
			BACKUP="$2"
			shift 2
			;;
		--target)
			[ "$#" -ge 2 ] || fail "--target requires a path"
			TARGET="$2"
			shift 2
			;;
		--ph)
			[ "$#" -ge 2 ] || fail "--ph requires a path"
			PH="$2"
			shift 2
			;;
		--force)
			FORCE=1
			shift
			;;
		-h|--help)
			usage
			exit 0
			;;
		*)
			echo "restore: unknown option: $1" >&2
			usage >&2
			exit 2
			;;
	esac
done

[ -n "$BACKUP" ] || fail "--backup DIR is required"
[ -n "$TARGET" ] || fail "--target DIR is required"
[ -d "$BACKUP" ] || fail "backup directory not found: $BACKUP"
[ -f "$BACKUP/manifest.txt" ] && [ ! -L "$BACKUP/manifest.txt" ] || fail "backup manifest.txt is missing or not a regular file"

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

FORMAT=""
CREATED_AT=""
CREATED_EPOCH=""
DB_NAME=""
KEY_SOURCE=""
KEY_INCLUDED=""
PH_VERSION=""
DOCTOR=""
SEEN_FORMAT=0
SEEN_CREATED_AT=0
SEEN_CREATED_EPOCH=0
SEEN_DB_NAME=0
SEEN_KEY_SOURCE=0
SEEN_KEY_INCLUDED=0
SEEN_PH_VERSION=0
SEEN_DOCTOR=0
NAMES=()
SHAS=()
SIZES=()
MODES=()
MTIMES=()
declare -A FILE_SEEN=()

while IFS= read -r line || [ -n "$line" ]; do
	case "$line" in
		format=*)
			[ "$SEEN_FORMAT" = 0 ] || fail "duplicate format field in manifest"
			SEEN_FORMAT=1
			FORMAT="${line#format=}"
			;;
		created_at=*)
			[ "$SEEN_CREATED_AT" = 0 ] || fail "duplicate created_at field in manifest"
			SEEN_CREATED_AT=1
			CREATED_AT="${line#created_at=}"
			;;
		created_at_epoch=*)
			[ "$SEEN_CREATED_EPOCH" = 0 ] || fail "duplicate created_at_epoch field in manifest"
			SEEN_CREATED_EPOCH=1
			CREATED_EPOCH="${line#created_at_epoch=}"
			;;
		db_name=*)
			[ "$SEEN_DB_NAME" = 0 ] || fail "duplicate db_name field in manifest"
			SEEN_DB_NAME=1
			DB_NAME="${line#db_name=}"
			;;
		key_source=*)
			[ "$SEEN_KEY_SOURCE" = 0 ] || fail "duplicate key_source field in manifest"
			SEEN_KEY_SOURCE=1
			KEY_SOURCE="${line#key_source=}"
			;;
		key_included=*)
			[ "$SEEN_KEY_INCLUDED" = 0 ] || fail "duplicate key_included field in manifest"
			SEEN_KEY_INCLUDED=1
			KEY_INCLUDED="${line#key_included=}"
			;;
		ph_version=*)
			[ "$SEEN_PH_VERSION" = 0 ] || fail "duplicate ph_version field in manifest"
			SEEN_PH_VERSION=1
			PH_VERSION="${line#ph_version=}"
			;;
		doctor=*)
			[ "$SEEN_DOCTOR" = 0 ] || fail "duplicate doctor field in manifest"
			SEEN_DOCTOR=1
			DOCTOR="${line#doctor=}"
			;;
		file=*)
			rest="${line#file=}"
			if [[ "$rest" =~ ^([a-z0-9._-]+)\ sha256=([0-9a-f]{64})\ size=([0-9]+)\ mode=(600)\ mtime=([0-9]+)$ ]]; then
				name="${BASH_REMATCH[1]}"
				sha="${BASH_REMATCH[2]}"
				size="${BASH_REMATCH[3]}"
				mode="${BASH_REMATCH[4]}"
				mtime="${BASH_REMATCH[5]}"
			else
				fail "malformed file line in manifest"
			fi
			case "$name" in
				posthook.db|posthook.db-wal|posthook.db-shm|posthook.db.master.key) ;;
				*) fail "unexpected file listed in manifest: $name" ;;
			esac
			[ -z "${FILE_SEEN[$name]:-}" ] || fail "duplicate file entry in manifest: $name"
			FILE_SEEN["$name"]=1
			NAMES+=("$name")
			SHAS+=("$sha")
			SIZES+=("$size")
			MODES+=("$mode")
			MTIMES+=("$mtime")
			;;
		"")
			fail "unexpected blank line in manifest"
			;;
		*)
			fail "unknown line in manifest"
			;;
	esac
done < "$BACKUP/manifest.txt"

[ "$SEEN_FORMAT" = 1 ] && [ "$FORMAT" = "posthook-backup-v1" ] || fail "unsupported or missing backup format"
[ "$SEEN_CREATED_AT" = 1 ] && [ -n "$CREATED_AT" ] || fail "manifest is missing created_at"
[ "$SEEN_CREATED_EPOCH" = 1 ] && [[ "$CREATED_EPOCH" =~ ^[0-9]+$ ]] || fail "manifest is missing a valid created_at_epoch"
[ "$SEEN_DB_NAME" = 1 ] && [ "$DB_NAME" = "posthook.db" ] || fail "manifest db_name must be posthook.db"
[ "$SEEN_KEY_SOURCE" = 1 ] || fail "manifest is missing key_source"
[ "$SEEN_KEY_INCLUDED" = 1 ] || fail "manifest is missing key_included"
[ "$SEEN_PH_VERSION" = 1 ] && [ -n "$PH_VERSION" ] || fail "manifest is missing ph_version"
[ "$SEEN_DOCTOR" = 1 ] && [ "$DOCTOR" = "healthy" ] || fail "manifest does not record a healthy doctor result"
[ -n "${FILE_SEEN[posthook.db]:-}" ] || fail "manifest does not list posthook.db"

case "$KEY_SOURCE" in
	file|env) ;;
	*) fail "manifest key_source must be file or env" ;;
esac
case "$KEY_INCLUDED" in
	0|1) ;;
	*) fail "manifest key_included must be 0 or 1" ;;
esac
if [ "$KEY_INCLUDED" = "1" ]; then
	[ "$KEY_SOURCE" = "file" ] || fail "manifest inconsistency: key_included=1 requires key_source=file"
	[ -n "${FILE_SEEN[posthook.db.master.key]:-}" ] || fail "manifest says key_included=1 but master key file is not listed"
else
	[ "$KEY_SOURCE" = "env" ] || fail "manifest inconsistency: key_included=0 requires key_source=env"
	[ -z "${FILE_SEEN[posthook.db.master.key]:-}" ] || fail "manifest says key_included=0 but master key file is listed"
fi

# Validate the backup directory contains exactly manifest.txt plus listed files.
while IFS= read -r -d '' entry; do
	base="${entry##*/}"
	[ -f "$entry" ] && [ ! -L "$entry" ] || fail "unexpected non-regular file in backup: $base"
	case "$base" in
		manifest.txt|posthook.db|posthook.db-wal|posthook.db-shm|posthook.db.master.key) ;;
		*) fail "unexpected file in backup directory: $base" ;;
	esac
	if [ "$base" != "manifest.txt" ] && [ -z "${FILE_SEEN[$base]:-}" ]; then
		fail "unlisted file in backup directory: $base"
	fi
done < <(find "$BACKUP" -mindepth 1 -maxdepth 1 -print0)

i=0
while [ "$i" -lt "${#NAMES[@]}" ]; do
	name="${NAMES[$i]}"
	path="$BACKUP/$name"
	[ -f "$path" ] && [ ! -L "$path" ] || fail "backup file missing or not a regular file: $name"
	actual_sha="$(sha256sum -- "$path" | awk '{print $1}')"
	[ "$actual_sha" = "${SHAS[$i]}" ] || fail "SHA-256 mismatch for backup file: $name"
	actual_size="$(stat -c %s -- "$path")"
	[ "$actual_size" = "${SIZES[$i]}" ] || fail "size mismatch for backup file: $name"
	if [ "$name" = "posthook.db.master.key" ]; then
		[ "$actual_size" = "32" ] || fail "backup master key file must be 32 bytes"
	fi
	i=$((i + 1))
done

if [ "$KEY_INCLUDED" = "0" ]; then
	[ -n "${POSTHOOK_MASTER_KEY:-}" ] || fail "backup was made with key_source=env; set POSTHOOK_MASTER_KEY before restoring"
else
	if [ -n "${POSTHOOK_MASTER_KEY:-}" ]; then
		fail "backup includes a key file; unset POSTHOOK_MASTER_KEY so the restored key file is active"
	fi
fi

BACKUP_ABS="$(readlink -f -- "$BACKUP")" || fail "could not resolve backup path"
TARGET_ABS="$(readlink -m -- "$TARGET")" || fail "could not resolve target path"
[ "$TARGET_ABS" != "/" ] || fail "refusing to restore into /"
[ -L "$TARGET_ABS" ] && fail "target must not be a symlink: $TARGET_ABS"
case "$TARGET_ABS/" in
	"$BACKUP_ABS"/*) fail "target must not be inside the backup directory" ;;
esac
case "$BACKUP_ABS/" in
	"$TARGET_ABS"/*) fail "target must not contain the backup directory" ;;
esac

TARGET_EXISTS=0
TARGET_NONEMPTY=0
if [ -e "$TARGET_ABS" ]; then
	TARGET_EXISTS=1
	[ -d "$TARGET_ABS" ] || fail "target exists and is not a directory: $TARGET_ABS"
	if [ -n "$(find "$TARGET_ABS" -mindepth 1 -maxdepth 1 -print -quit)" ]; then
		TARGET_NONEMPTY=1
	fi
fi
if [ "$TARGET_NONEMPTY" = "1" ] && [ "$FORCE" != "1" ]; then
	fail "target directory is not empty: $TARGET_ABS (use --force to overwrite PostHook files)"
fi

TARGET_PARENT="$(dirname -- "$TARGET_ABS")"
mkdir -p -- "$TARGET_PARENT" || fail "could not create target parent directory: $TARGET_PARENT"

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

STAGE="$(mktemp -d "${TARGET_PARENT}/.posthook-restore.tmp.XXXXXX")" || fail "could not create staging directory"
chmod 700 -- "$STAGE"
i=0
while [ "$i" -lt "${#NAMES[@]}" ]; do
	name="${NAMES[$i]}"
	install -m 0600 -- "$BACKUP/$name" "$STAGE/$name" || fail "failed to stage ${name}"
	staged_sha="$(sha256sum -- "$STAGE/$name" | awk '{print $1}')"
	[ "$staged_sha" = "${SHAS[$i]}" ] || fail "staged SHA-256 mismatch for ${name}"
	i=$((i + 1))
done

CHECK="$(mktemp -d "${TARGET_PARENT}/.posthook-restore.check.XXXXXX")" || fail "could not create verification directory"
chmod 700 -- "$CHECK"
i=0
while [ "$i" -lt "${#NAMES[@]}" ]; do
	name="${NAMES[$i]}"
	install -m 0600 -- "$STAGE/$name" "$CHECK/$name" || fail "failed to prepare verification copy"
	i=$((i + 1))
done

if [ "$KEY_INCLUDED" = "1" ]; then
	DOCTOR_OUT="$(env -u POSTHOOK_MASTER_KEY POSTHOOK_DB="$CHECK/posthook.db" "$PH" doctor 2>&1)" || {
		echo "$DOCTOR_OUT" >&2
		fail "ph doctor failed on the restored database"
	}
else
	DOCTOR_OUT="$(POSTHOOK_DB="$CHECK/posthook.db" "$PH" doctor 2>&1)" || {
		echo "$DOCTOR_OUT" >&2
		fail "ph doctor failed on the restored database (check POSTHOOK_MASTER_KEY)"
	}
fi
printf '%s\n' "$DOCTOR_OUT" | grep -q '^result: healthy$' || {
	echo "$DOCTOR_OUT" >&2
	fail "ph doctor did not report a healthy restored database"
}
printf '%s\n' "$DOCTOR_OUT" | grep -q '^integrity: ok$' || {
	echo "$DOCTOR_OUT" >&2
	fail "ph doctor did not confirm database integrity"
}
rm -rf -- "$CHECK"
CHECK=""

if [ "$TARGET_EXISTS" = "0" ]; then
	[ ! -e "$TARGET_ABS" ] || fail "target appeared during restore: $TARGET_ABS"
	mv -T -- "$STAGE" "$TARGET_ABS" || fail "could not publish restored directory"
	STAGE=""
elif [ "$TARGET_NONEMPTY" = "0" ]; then
	rmdir -- "$TARGET_ABS" || fail "target directory became non-empty during restore"
	mv -T -- "$STAGE" "$TARGET_ABS" || fail "could not publish restored directory"
	STAGE=""
else
	for managed in posthook.db posthook.db-wal posthook.db-shm posthook.db-journal posthook.db.master.key; do
		if [ -d "$TARGET_ABS/$managed" ] && [ ! -L "$TARGET_ABS/$managed" ]; then
			fail "managed path in target is a directory: $managed"
		fi
	done
	for managed in posthook.db posthook.db-wal posthook.db-shm posthook.db-journal posthook.db.master.key; do
		if [ -L "$TARGET_ABS/$managed" ] || [ -e "$TARGET_ABS/$managed" ]; then
			rm -f -- "$TARGET_ABS/$managed" || fail "could not remove existing ${managed}"
		fi
	done
	i=0
	while [ "$i" -lt "${#NAMES[@]}" ]; do
		name="${NAMES[$i]}"
		mv -f -- "$STAGE/$name" "$TARGET_ABS/$name" || fail "could not install ${name}"
		i=$((i + 1))
	done
	rmdir -- "$STAGE" || fail "could not clean staging directory"
	STAGE=""
fi

i=0
while [ "$i" -lt "${#NAMES[@]}" ]; do
	name="${NAMES[$i]}"
	path="$TARGET_ABS/$name"
	[ -f "$path" ] && [ ! -L "$path" ] || fail "restored file missing: $name"
	actual_sha="$(sha256sum -- "$path" | awk '{print $1}')"
	[ "$actual_sha" = "${SHAS[$i]}" ] || fail "restored SHA-256 mismatch for $name"
	actual_size="$(stat -c %s -- "$path")" || fail "could not stat restored $name"
	[ "$actual_size" = "${SIZES[$i]}" ] || fail "restored size mismatch for $name"
	actual_mode="$(stat -c %a -- "$path")" || fail "could not stat restored mode for $name"
	[ "$actual_mode" = "600" ] || fail "restored mode for $name is ${actual_mode}, expected 600"
	i=$((i + 1))
done

echo "restore: verified backup from ${CREATED_AT} (${#NAMES[@]} file(s), manifest SHA-256)"
echo "restore: restored posthook.db into ${TARGET_ABS} (files mode 0600, doctor healthy)"
if [ "$KEY_INCLUDED" = "1" ]; then
	echo "restore: master key file restored as posthook.db.master.key (mode 0600)"
else
	echo "restore: master key not included; set POSTHOOK_MASTER_KEY in the server environment"
fi
