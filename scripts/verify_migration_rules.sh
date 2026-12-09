#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MIGRATION_DIR="$ROOT_DIR/backend/rayflow-server/src/main/resources/db/migration"
SETUP_DEV="$ROOT_DIR/scripts/setup-dev.sql"
SETUP_DEFAULT="$ROOT_DIR/scripts/setup-default.sql"
TMP_VERSIONS="$(mktemp)"
CURRENT_BRANCH="$(git -C "$ROOT_DIR" rev-parse --abbrev-ref HEAD)"
trap 'rm -f "$TMP_VERSIONS"' EXIT

has_forbidden_ddl() {
  local file="$1"
  local pattern='^[[:space:]]*(CREATE|ALTER|DROP)[[:space:]]+(TABLE|INDEX)|^[[:space:]]*ALTER[[:space:]]+TABLE[[:space:]]+.*[[:space:]]+(ADD|DROP)[[:space:]]+COLUMN'
  local content

  if command -v rg >/dev/null 2>&1; then
    content="$(strip_dollar_quoted_blocks "$file")"
    rg -n -i "$pattern" - <<< "$content" >/dev/null
    return $?
  fi

  content="$(strip_dollar_quoted_blocks "$file")"
  grep -Eni "$pattern" <<< "$content" >/dev/null
}

strip_dollar_quoted_blocks() {
  local file="$1"

  awk '
    {
      line = $0
      while (line != "") {
        if (in_quote) {
          end_pos = index(line, end_token)
          if (end_pos > 0) {
            line = substr(line, end_pos + length(end_token))
            in_quote = 0
          } else {
            line = ""
          }
        } else if (match(line, /\$[A-Za-z_][A-Za-z0-9_]*\$|\$\$/)) {
          print substr(line, 1, RSTART - 1)
          end_token = substr(line, RSTART, RLENGTH)
          line = substr(line, RSTART + RLENGTH)
          in_quote = 1
        } else {
          print line
          line = ""
        }
      }
    }
  ' "$file"
}

migration_matches_hash() {
  local file="$1"
  local expected_hash="$2"
  local actual_hash
  actual_hash="$(shasum -a 256 "$file" | awk '{print $1}')"
  [[ "$actual_hash" == "$expected_hash" ]]
}

require_occurrences() {
  local file="$1"
  local expected_count="$2"
  local text="$3"
  local actual_count

  actual_count="$(grep -F -c -- "$text" "$file" || true)"
  if [[ "$actual_count" -ne "$expected_count" ]]; then
    echo "[ERROR] $(basename "$file") must contain '$text' exactly $expected_count times; found $actual_count."
    exit 1
  fi
}

echo "[Migration] Checking database migration rules..."

if has_forbidden_ddl "$SETUP_DEV"; then
  echo "[ERROR] scripts/setup-dev.sql is dev-test-data-only and must not contain DDL."
  exit 1
fi

if has_forbidden_ddl "$SETUP_DEFAULT"; then
  echo "[ERROR] scripts/setup-default.sql must not contain executable DDL."
  exit 1
fi

# Application and Session are insert-only, with separate scheduling requirements.
require_occurrences "$SETUP_DEFAULT" 1 '    env: "dev"'
require_occurrences "$SETUP_DEFAULT" 1 '    dws: "true"'
require_occurrences "$SETUP_DEFAULT" 1 '    ads: "true"'
require_occurrences "$SETUP_DEFAULT" 1 '      value: "dev"'
require_occurrences "$SETUP_DEFAULT" 1 '    kubernetes.io/hostname: k8s-worker8'
require_occurrences "$SETUP_DEFAULT" 1 '      value: "k8s-session"'
require_occurrences "$SETUP_DEFAULT" 2 '        - mountPath: /mnt/points'
require_occurrences "$SETUP_DEFAULT" 1 'file:///mnt/points/checkpoints'
require_occurrences "$SETUP_DEFAULT" 1 'file:///mnt/points/savepoints'
if grep -Eq '^[[:space:]]*"pipeline\.name"[[:space:]]*:' "$SETUP_DEFAULT"; then
  echo "[ERROR] scripts/setup-default.sql must not seed the K8s-controlled pipeline.name option."
  exit 1
fi

# setup-dev defines matching UPDATE and INSERT pod templates for k8s and k8s-cdc.
require_occurrences "$SETUP_DEV" 4 '      value: "dev"'
if grep -Fq '      value: "dev-flink"' "$SETUP_DEV"; then
  echo "[ERROR] scripts/setup-dev.sql contains the obsolete env=dev-flink toleration."
  exit 1
fi

if [[ ! -d "$MIGRATION_DIR" ]]; then
  echo "[ERROR] migration directory does not exist: $MIGRATION_DIR"
  exit 1
fi

while IFS= read -r status_line; do
  status="${status_line:0:2}"
  relative_file="${status_line:3}"
  if [[ ("$status" == *D* || "$status" == *R*) && "$relative_file" == *.sql ]]; then
    # Before release, feature migrations for the active branch may be folded
    # into that branch's single aggregated changes file as required by README.
    if [[ "$CURRENT_BRANCH" =~ ^([0-9]+\.[0-9]+)\.([0-9]+)$ ]]; then
      next_patch_version="${BASH_REMATCH[1]}.$((BASH_REMATCH[2] + 1))"
      provisional_suffix="${relative_file##*/V${CURRENT_BRANCH}.}"
      if [[ ("$relative_file" == *"/V${CURRENT_BRANCH}__"*.sql \
        || "$relative_file" == *"/V${next_patch_version}__"*.sql \
        || "$provisional_suffix" =~ ^[0-9]+__[a-z0-9_]+\.sql$) \
        && -f "$MIGRATION_DIR/V${CURRENT_BRANCH}__changes.sql" ]]; then
        continue
      fi
    fi
    echo "[ERROR] Applied migration files must not be deleted or renamed: $(basename "$relative_file")"
    echo "[HINT] Keep historical migrations unchanged and add fixes to the current release migration."
    exit 1
  fi
done < <(git -C "$ROOT_DIR" status --porcelain=v1 -- \
  "backend/rayflow-server/src/main/resources/db/migration")

while IFS= read -r file; do
  base="$(basename "$file")"
  if [[ "$base" =~ ^V([0-9]+\.[0-9]+\.[0-9]+)__([a-z0-9_]+)\.sql$ ]]; then
    version="${BASH_REMATCH[1]}"
    description="${BASH_REMATCH[2]}"
    relative_file="${file#$ROOT_DIR/}"
    if [[ "$CURRENT_BRANCH" == "1.6.5" && "$base" == "V1.6.4__changes.sql" ]] \
      && migration_matches_hash "$file" "f29a27c9b6cdd3954a40e1252bfe67ba7b8af7cc4fc24d356a04b471a2e228fc"; then
      printf '%s\n' "$version" >> "$TMP_VERSIONS"
      continue
    fi
    if [[ "$CURRENT_BRANCH" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ \
      && -n "$(git -C "$ROOT_DIR" status --porcelain -- "$relative_file")" \
      && "$version" != "$CURRENT_BRANCH" ]]; then
      echo "[ERROR] Release branch $CURRENT_BRANCH may only change V${CURRENT_BRANCH}__changes.sql: $base"
      echo "[HINT] One release branch has exactly one aggregated migration file."
      exit 1
    fi
    if [[ "$description" != "changes" \
      && "$base" != "V1.0.0__init_schema.sql" \
      && "$base" != "V1.2.1__scheduler_execution_heartbeat_index.sql" \
      && "$base" != "V1.2.2__flink_job_baseline.sql" \
      && "$base" != "V1.3.1__license_management.sql" \
      && "$base" != "V1.4.1__workspace_role_authority.sql" ]]; then
      echo "[ERROR] New version migrations must use V<version>__changes.sql: $base"
      echo "[HINT] Historical deployed migration names are preserved by an explicit compatibility allowlist."
      exit 1
    fi
    printf '%s\n' "$version" >> "$TMP_VERSIONS"
    continue
  fi

  if [[ "$base" == "V1.6.4.1__data_source_preview_permission.sql" ]]; then
    if ! migration_matches_hash "$file" "6c589c6306af5a3625c5d752b3c6646535b567e4ecc02f8d5d6481666ad48b89"; then
      echo "[ERROR] Historical migration V1.6.4.1 was restored with unexpected contents."
      exit 1
    fi
    printf '%s\n' "1.6.4.1" >> "$TMP_VERSIONS"
    continue
  fi

  if [[ "$base" =~ ^R__[a-z0-9_]+\.sql$ ]]; then
    continue
  fi

  echo "[ERROR] Invalid migration file name: $base"
  echo "[HINT] Allowed formats: V1.2.3__changes.sql or R__refresh_xxx.sql"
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
