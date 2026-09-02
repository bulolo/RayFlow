#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MIGRATION_DIR="$ROOT_DIR/backend/rayflow-server/src/main/resources/db/migration"
CURRENT_BRANCH="$(git -C "$ROOT_DIR" rev-parse --abbrev-ref HEAD)"

if [[ ! "$CURRENT_BRANCH" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "❌ 当前分支不是版本分支: $CURRENT_BRANCH"
  echo "💡 请在类似 1.0.1 的版本分支上创建 migration。"
  exit 1
fi

mkdir -p "$MIGRATION_DIR"
TARGET_FILE="$MIGRATION_DIR/V${CURRENT_BRANCH}__changes.sql"

if [[ -e "$TARGET_FILE" ]]; then
  echo "💡 当前版本 migration 已存在: ${TARGET_FILE#$ROOT_DIR/}"
  exit 0
fi

cat > "$TARGET_FILE" <<EOF
-- ==============================================================================
-- RayFlow ${CURRENT_BRANCH} changes
-- 约束:
--   1. 当前版本发布前的结构变更统一追加到此文件
--   2. 版本发布后禁止回写、重命名或删除此文件
-- ==============================================================================

-- TODO: add migration SQL here
EOF

echo "✅ 已创建 migration: ${TARGET_FILE#$ROOT_DIR/}"
