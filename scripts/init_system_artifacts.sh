#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SETUP_TARGET="${SETUP_TARGET:-dev}"
case "$SETUP_TARGET" in
  dev)
    ENV_FILE="backend/.env"
    COMPOSE=(docker compose --env-file "$ENV_FILE" -f docker-compose.dev.yml)
    ;;
  prod)
    ENV_FILE="deploy/.env"
    COMPOSE=(docker compose --env-file "$ENV_FILE" -f deploy/docker-compose.yml)
    ;;
  *)
    echo "SETUP_TARGET 仅支持 dev 或 prod，当前值: $SETUP_TARGET" >&2
    exit 1
    ;;
esac
RUNTIME_MANIFEST="backend/rayflow-server/src/main/resources/flink-runtime-manifest.properties"

FLINK_WORD_COUNT_NAME="flink-word-count"

read_env() {
  local key="$1"
  local default_value="$2"
  local value=""
  if [[ -f "$ROOT_DIR/$ENV_FILE" ]]; then
    value="$(awk -F= -v key="$key" '$1 == key { value = substr($0, length(key) + 2) } END { print value }' "$ROOT_DIR/$ENV_FILE")"
  fi
  printf '%s' "${value:-$default_value}"
}

read_manifest() {
  local key="$1"
  awk -F= -v key="$key" '$1 == key { print substr($0, length(key) + 2); exit }' "$RUNTIME_MANIFEST"
}

cd "$ROOT_DIR"

FLINK_VERSION="$(read_manifest flink.version)"
FLINK_LINE="$(read_manifest flink.line)"
PAIMON_VERSION="$(read_manifest paimon.version)"
FLINK_CDC_VERSION="$(read_manifest flink-cdc.version)"
FLINK_KAFKA_VERSION="$(read_manifest flink-kafka.version)"
MYSQL_DRIVER_VERSION="$(read_manifest mysql-driver.version)"
FLINK_HADOOP_VERSION="$(read_manifest flink-hadoop-shaded.version)"
FLINK_WORD_COUNT_FILENAME="${FLINK_WORD_COUNT_NAME}-${FLINK_VERSION}.jar"
FLINK_WORD_COUNT_JAR="backend/rayflow-server/src/main/resources/bootstrap/artifacts/${FLINK_WORD_COUNT_FILENAME}"
FLINK_WORD_COUNT_OBJECT="flink-jars/system/${FLINK_WORD_COUNT_FILENAME}"

echo "🔧 [Artifacts] 校验并补齐 Flink/Paimon 目标版本矩阵..."
WRITE_ENV=0 \
SETUP_FLINK_PAIMON_INTERACTIVE=0 \
bash scripts/setup_flink_paimon_libs.sh

if [[ ! -f "$FLINK_WORD_COUNT_JAR" ]]; then
  echo "❌ [Artifacts] 未找到 Flink WordCount 示例 JAR: $FLINK_WORD_COUNT_JAR"
  exit 1
fi

if ! "${COMPOSE[@]}" ps --status running --services | grep -q '^rustfs$'; then
  echo "❌ [Artifacts] RustFS 未运行，请先执行 make dev-up 或 make dev-rebuild"
  exit 1
fi
if ! "${COMPOSE[@]}" ps --status running --services | grep -q '^postgres$'; then
  echo "❌ [Artifacts] PostgreSQL 未运行，无法注册系统 JAR 资源"
  exit 1
fi

ARTIFACT_BUCKET="$(read_env RAYFLOW_ARTIFACT_S3_BUCKET rayflow-artifacts)"

echo "📦 [Artifacts] 重新创建后端，由 Bootstrap 同步系统 JAR 到 RustFS..."
"${COMPOSE[@]}" up -d --no-deps --force-recreate backend

backend_ready=0
for _ in $(seq 1 60); do
  if "${COMPOSE[@]}" exec -T backend wget -q -O - http://localhost:3000/api/health >/dev/null 2>&1; then
    backend_ready=1
    break
  fi
  sleep 2
done
if [[ "$backend_ready" != "1" ]]; then
  echo "❌ [Artifacts] 后端 Bootstrap 未能在 120 秒内完成，请检查 backend 日志" >&2
  exit 1
fi

"${COMPOSE[@]}" exec -T \
  -e RF_ARTIFACT_BUCKET="$ARTIFACT_BUCKET" \
  -e RF_FLINK_VERSION="$FLINK_VERSION" \
  -e RF_FLINK_LINE="$FLINK_LINE" \
  -e RF_PAIMON_VERSION="$PAIMON_VERSION" \
  -e RF_FLINK_CDC_VERSION="$FLINK_CDC_VERSION" \
  -e RF_FLINK_KAFKA_VERSION="$FLINK_KAFKA_VERSION" \
  -e RF_MYSQL_DRIVER_VERSION="$MYSQL_DRIVER_VERSION" \
  -e RF_FLINK_HADOOP_VERSION="$FLINK_HADOOP_VERSION" \
  postgres sh -c '
    psql -q -v ON_ERROR_STOP=1 \
      -v artifact_bucket="$RF_ARTIFACT_BUCKET" \
      -v flink_version="$RF_FLINK_VERSION" \
      -v flink_line="$RF_FLINK_LINE" \
      -v paimon_version="$RF_PAIMON_VERSION" \
      -v flink_cdc_version="$RF_FLINK_CDC_VERSION" \
      -v flink_kafka_version="$RF_FLINK_KAFKA_VERSION" \
      -v mysql_driver_version="$RF_MYSQL_DRIVER_VERSION" \
      -v flink_hadoop_version="$RF_FLINK_HADOOP_VERSION" \
      -U "$POSTGRES_USER" -d "$POSTGRES_DB"
  ' \
  < scripts/init-system-flink-jar-resources.sql

echo "✅ [Artifacts] 已同步系统必要 Artifact:"
echo "   - s3://$ARTIFACT_BUCKET/flink-jars/system/ (RayFlow 托管 Flink/Paimon 依赖)"
echo "   - s3://$ARTIFACT_BUCKET/$FLINK_WORD_COUNT_OBJECT"
