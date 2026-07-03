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
  rg -n --pcre2 '^\s*(CREATE|ALTER|DROP)\s+(TABLE|INDEX)|^\s*ALTER\s+TABLE\s+.*\s+(ADD|DROP)\s+COLUMN' "$file" >/dev/null
}

echo "🔍 校验数据库迁移规范..."

if has_forbidden_ddl "$INIT_DB"; then
  echo "❌ scripts/init-db.sql 不允许再包含可执行 DDL。"
  exit 1
fi

if has_forbidden_ddl "$INIT_TEST"; then
  echo "❌ scripts/init-test.sql 只允许 seed 数据，不允许 DDL。"
  exit 1
fi

if [[ ! -d "$MIGRATION_DIR" ]]; then
  echo "❌ migration 目录不存在: $MIGRATION_DIR"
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

  echo "❌ 非法 migration 文件名: $base"
  echo "💡 允许格式: V0.0.3__add_xxx.sql 或 R__refresh_xxx.sql"
  exit 1
done < <(find "$MIGRATION_DIR" -maxdepth 1 -type f -name '*.sql' | sort)

if [[ -s "$TMP_VERSIONS" ]]; then
  duplicates="$(sort "$TMP_VERSIONS" | uniq -d)"
  if [[ -n "$duplicates" ]]; then
    echo "❌ 检测到重复的 migration version:"
    printf '%s\n' "$duplicates"
    exit 1
  fi
fi

echo "✅ 数据库迁移规范校验通过"
