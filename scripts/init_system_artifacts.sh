#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE=(docker compose --env-file backend/.env -f docker-compose.dev.yml)

PAIMON_ACTION_JAR="deploy/docker/flink/custom-lib/rayflow/paimon/paimon-flink-action-1.4.2.jar"
PAIMON_ACTION_OBJECT="flink-jars/default/paimon-flink-action/1.4.2/paimon-flink-action-1.4.2.jar"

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
  -v "$ROOT_DIR/deploy/docker/flink/custom-lib:/artifacts:ro" \
  rustfs-init \
  -c '
set -eu
until mc alias set rayflow http://rustfs:9000 "$RAYFLOW_ARTIFACT_S3_ACCESS_KEY" "$RAYFLOW_ARTIFACT_S3_SECRET_KEY"; do sleep 2; done
mc mb --ignore-existing "rayflow/$RAYFLOW_ARTIFACT_S3_BUCKET"
mc cp "/artifacts/rayflow/paimon/paimon-flink-action-1.4.2.jar" "rayflow/$RAYFLOW_ARTIFACT_S3_BUCKET/flink-jars/default/paimon-flink-action/1.4.2/paimon-flink-action-1.4.2.jar"
'

echo "✅ [Artifacts] 已同步系统必要 Artifact: s3://$ARTIFACT_BUCKET/$PAIMON_ACTION_OBJECT"
