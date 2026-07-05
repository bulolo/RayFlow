#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MIGRATION_DIR="$ROOT_DIR/backend/rayflow-server/src/main/resources/db/migration"
INIT_DB="$ROOT_DIR/scripts/init-db.sql"
INIT_TEST="$ROOT_DIR/scripts/init-test.sql"
TMP_VERSIONS="$(mktemp)"
trap 'rm -f "$TMP_VERSIONS"' EXIT

has_forbidden_ddl() {
  local file="$1"
  local pattern='^[[:space:]]*(CREATE|ALTER|DROP)[[:space:]]+(TABLE|INDEX)|^[[:space:]]*ALTER[[:space:]]+TABLE[[:space:]]+.*[[:space:]]+(ADD|DROP)[[:space:]]+COLUMN'

  if command -v rg >/dev/null 2>&1; then
    rg -n -i "$pattern" "$file" >/dev/null
    return $?
  fi

  grep -Eni "$pattern" "$file" >/dev/null
}

echo "[Migration] Checking database migration rules..."

if has_forbidden_ddl "$INIT_DB"; then
  echo "[ERROR] scripts/init-db.sql must not contain executable DDL."
  exit 1
fi

if has_forbidden_ddl "$INIT_TEST"; then
  echo "[ERROR] scripts/init-test.sql is seed-only and must not contain DDL."
  exit 1
fi

if [[ ! -d "$MIGRATION_DIR" ]]; then
  echo "[ERROR] migration directory does not exist: $MIGRATION_DIR"
  exit 1
fi

while IFS= read -r file; do
  base="$(basename "$file")"
  if [[ "$base" =~ ^V([0-9]+\.[0-9]+\.[0-9]+)__[a-z0-9_]+\.sql$ ]]; then
    printf '%s\n' "${BASH_REMATCH[1]}" >> "$TMP_VERSIONS"
    continue
  fi

  if [[ "$base" =~ ^R__[a-z0-9_]+\.sql$ ]]; then
    continue
  fi

  echo "[ERROR] Invalid migration file name: $base"
  echo "[HINT] Allowed formats: V0.0.4__add_xxx.sql or R__refresh_xxx.sql"
  exit 1
done < <(find "$MIGRATION_DIR" -maxdepth 1 -type f -name '*.sql' | sort)

if [[ -s "$TMP_VERSIONS" ]]; then
  duplicates="$(sort "$TMP_VERSIONS" | uniq -d)"
  if [[ -n "$duplicates" ]]; then
    echo "[ERROR] Duplicate migration versions detected:"
    printf '%s\n' "$duplicates"
    exit 1
  fi
fi

echo "[Migration] Database migration rules passed"
