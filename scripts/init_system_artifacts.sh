#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE=(docker compose --env-file backend/.env -f docker-compose.dev.yml)

PAIMON_ACTION_NAME="paimon-flink-action"
PAIMON_ACTION_VERSION="1.4.2"
PAIMON_ACTION_FILENAME="${PAIMON_ACTION_NAME}-${PAIMON_ACTION_VERSION}.jar"
PAIMON_ACTION_JAR="deploy/docker/flink/custom-lib/rayflow/paimon/${PAIMON_ACTION_FILENAME}"
PAIMON_ACTION_OBJECT="flink-jars/system/${PAIMON_ACTION_FILENAME}"
FLINK_WORD_COUNT_NAME="flink-word-count"
FLINK_WORD_COUNT_VERSION="2.2.1"
FLINK_WORD_COUNT_FILENAME="${FLINK_WORD_COUNT_NAME}-${FLINK_WORD_COUNT_VERSION}.jar"
FLINK_WORD_COUNT_JAR="backend/rayflow-server/src/main/resources/bootstrap/artifacts/${FLINK_WORD_COUNT_FILENAME}"
FLINK_WORD_COUNT_OBJECT="flink-jars/system/${FLINK_WORD_COUNT_FILENAME}"

read_env() {
  local key="$1"
  local default_value="$2"
  local value=""
  if [[ -f "$ROOT_DIR/backend/.env" ]]; then
    value="$(awk -F= -v key="$key" '$1 == key { value = substr($0, length(key) + 2) } END { print value }' "$ROOT_DIR/backend/.env")"
  fi
  printf '%s' "${value:-$default_value}"
}

cd "$ROOT_DIR"

if [[ ! -f "$PAIMON_ACTION_JAR" ]]; then
  echo "❌ [Artifacts] 未找到 Paimon Action JAR: $PAIMON_ACTION_JAR"
  echo "   请先执行 make setup-flink-paimon"
  exit 1
fi

if [[ ! -f "$FLINK_WORD_COUNT_JAR" ]]; then
  echo "❌ [Artifacts] 未找到 Flink WordCount 示例 JAR: $FLINK_WORD_COUNT_JAR"
  exit 1
fi

if ! "${COMPOSE[@]}" ps --status running --services | grep -q '^rustfs$'; then
  echo "❌ [Artifacts] RustFS 未运行，请先执行 make dev-up 或 make dev-rebuild"
  exit 1
fi

ARTIFACT_ACCESS_KEY="$(read_env RAYFLOW_ARTIFACT_S3_ACCESS_KEY rustfsadmin)"
ARTIFACT_SECRET_KEY="$(read_env RAYFLOW_ARTIFACT_S3_SECRET_KEY rustfsadmin)"
ARTIFACT_BUCKET="$(read_env RAYFLOW_ARTIFACT_S3_BUCKET rayflow-artifacts)"

echo "📦 [Artifacts] 正在同步系统必要 Flink JAR 到 RustFS..."
"${COMPOSE[@]}" run --rm \
  --entrypoint /bin/sh \
  -e RAYFLOW_ARTIFACT_S3_ACCESS_KEY="$ARTIFACT_ACCESS_KEY" \
  -e RAYFLOW_ARTIFACT_S3_SECRET_KEY="$ARTIFACT_SECRET_KEY" \
  -e RAYFLOW_ARTIFACT_S3_BUCKET="$ARTIFACT_BUCKET" \
  -e PAIMON_ACTION_FILENAME="$PAIMON_ACTION_FILENAME" \
  -e PAIMON_ACTION_OBJECT="$PAIMON_ACTION_OBJECT" \
  -e FLINK_WORD_COUNT_FILENAME="$FLINK_WORD_COUNT_FILENAME" \
  -e FLINK_WORD_COUNT_OBJECT="$FLINK_WORD_COUNT_OBJECT" \
  -v "$ROOT_DIR/deploy/docker/flink/custom-lib:/artifacts:ro" \
  -v "$ROOT_DIR/backend/rayflow-server/src/main/resources/bootstrap/artifacts:/bootstrap-artifacts:ro" \
  rustfs-init \
  -c '
set -eu
until mc alias set rayflow http://rustfs:9000 "$RAYFLOW_ARTIFACT_S3_ACCESS_KEY" "$RAYFLOW_ARTIFACT_S3_SECRET_KEY"; do sleep 2; done
mc mb --ignore-existing "rayflow/$RAYFLOW_ARTIFACT_S3_BUCKET"
mc cp "/artifacts/rayflow/paimon/$PAIMON_ACTION_FILENAME" "rayflow/$RAYFLOW_ARTIFACT_S3_BUCKET/$PAIMON_ACTION_OBJECT"
mc cp "/bootstrap-artifacts/$FLINK_WORD_COUNT_FILENAME" "rayflow/$RAYFLOW_ARTIFACT_S3_BUCKET/$FLINK_WORD_COUNT_OBJECT"
'

echo "✅ [Artifacts] 已同步系统必要 Artifact:"
echo "   - s3://$ARTIFACT_BUCKET/$PAIMON_ACTION_OBJECT"
echo "   - s3://$ARTIFACT_BUCKET/$FLINK_WORD_COUNT_OBJECT"
