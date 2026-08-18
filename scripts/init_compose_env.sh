#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MANIFEST="$ROOT_DIR/backend/rayflow-server/src/main/resources/flink-runtime-manifest.properties"
ENV_FILE="${1:?usage: init_compose_env.sh <env-file> <dev|prod>}"
PROFILE="${2:?usage: init_compose_env.sh <env-file> <dev|prod>}"

if [[ "$PROFILE" != "dev" && "$PROFILE" != "prod" ]]; then
  echo "unsupported profile: $PROFILE" >&2
  exit 1
fi

manifest_value() {
  local value
  value="$(awk -F= -v key="$1" '$1 == key { print substr($0, length(key) + 2); exit }' "$MANIFEST")"
  if [[ -z "$value" ]]; then
    echo "运行时清单缺少配置: $1" >&2
    exit 1
  fi
  printf '%s' "$value"
}

set_env() {
  local key="$1"
  local value="$2"
  local escaped
  escaped="${value//&/\\&}"
  if grep -q "^${key}=" "$ENV_FILE"; then
    sed -i.bak "s|^${key}=.*|${key}=${escaped}|" "$ENV_FILE"
    rm -f "$ENV_FILE.bak"
  elif grep -q "^# ${key}=" "$ENV_FILE"; then
    sed -i.bak "s|^# ${key}=.*|${key}=${escaped}|" "$ENV_FILE"
    rm -f "$ENV_FILE.bak"
  else
    printf '%s=%s\n' "$key" "$value" >> "$ENV_FILE"
  fi
}

detect_local_ip() {
  local local_ip=""
  if command -v ip >/dev/null 2>&1; then
    local_ip="$(ip route get 1.1.1.1 2>/dev/null | awk '{for (i = 1; i <= NF; i++) if ($i == "src") {print $(i + 1); exit}}')"
  fi
  if [[ -z "$local_ip" ]] && command -v route >/dev/null 2>&1 && command -v ipconfig >/dev/null 2>&1; then
    local iface
    iface="$(route -n get default 2>/dev/null | awk '/interface:/{print $2; exit}')"
    [[ -z "$iface" ]] || local_ip="$(ipconfig getifaddr "$iface" 2>/dev/null || true)"
  fi
  if [[ -z "$local_ip" ]] && command -v hostname >/dev/null 2>&1; then
    local_ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
  fi
  printf '%s' "$local_ip"
}

set_default_runtime_image() {
  local key="$1"
  local default_value="$2"
  local current_value
  current_value="$(awk -F= -v key="$key" '$1 == key { print substr($0, length(key) + 2); exit }' "$ENV_FILE")"
  if [[ -z "$current_value" || "$current_value" == flink:* ]]; then
    set_env "$key" "$default_value"
  fi
}

flink_version="$(manifest_value flink.version)"
set_env SPRING_PROFILES_ACTIVE "$PROFILE"
if [[ "$PROFILE" == "prod" ]]; then
  set_env RAYFLOW_ENVIRONMENT production
  set_env PULSE_HEARTBEAT_URL https://pulse.catwiki.cn/api/rayflow/v1/telemetry/heartbeat
else
  set_env RAYFLOW_ENVIRONMENT development
  set_env PULSE_HEARTBEAT_URL http://host.docker.internal:7080/api/rayflow/v1/telemetry/heartbeat
fi
set_env RAYFLOW_FLINK_VERSION "$flink_version"
set_env RAYFLOW_PAIMON_VERSION "$(manifest_value paimon.version)"
set_env RAYFLOW_FLINK_CDC_VERSION "$(manifest_value flink-cdc.version)"
set_env RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION "$(manifest_value flink-kafka.version)"
set_env RAYFLOW_MYSQL_DRIVER_VERSION "$(manifest_value mysql-driver.version)"
set_env RAYFLOW_FLINK_HADOOP_SHADED_VERSION "$(manifest_value flink-hadoop-shaded.version)"
set_env RAYFLOW_BUILTIN_FLINK_VERSION "$flink_version"
set_env RAYFLOW_IMAGE_BUILDKIT_IMAGE "https://ccr.ccs.tencentyun.com/rayflow/buildkit:buildx-stable-1"
set_default_runtime_image RAYFLOW_BUILTIN_FLINK_IMAGE "flink:$flink_version"
set_default_runtime_image RAYFLOW_FLINK_IMAGE "flink:$flink_version"

if [[ "$PROFILE" == "dev" ]] && grep -q '^RAYFLOW_JWT_SECRET=change-this-to-a-random-secret-at-least-32-bytes' "$ENV_FILE"; then
  set_env RAYFLOW_JWT_SECRET rayflow-dev-jwt-secret-at-least-32-bytes
fi

if [[ "${AUTO_K8S_S3_ENDPOINT:-1}" == "1" ]]; then
  local_ip="$(detect_local_ip)"
  rustfs_api_port="$(awk -F= '$1 == "RAYFLOW_RUSTFS_API_PORT" { print substr($0, length($1) + 2); exit }' "$ENV_FILE")"
  rustfs_api_port="${rustfs_api_port:-9000}"
  if [[ -n "$local_ip" ]]; then
    set_env RAYFLOW_ARTIFACT_S3_K8S_ENDPOINT "http://$local_ip:$rustfs_api_port"
    echo "💡 已设置 K8s Pod 访问内置 RustFS 的地址: http://$local_ip:$rustfs_api_port"
    echo "💡 开发 Compose 默认监听 0.0.0.0；生产或安全收敛场景可手动设置 RAYFLOW_RUSTFS_API_BIND。"
  else
    echo "⚠️  未能自动识别本机 IP，跳过 K8s RustFS Endpoint。"
  fi
fi

if [[ "$PROFILE" == "dev" && "${AUTO_PREVIEW_CALLBACK_BASE_URL:-1}" == "1" ]]; then
  local_ip="$(detect_local_ip)"
  nginx_port="$(awk -F= '$1 == "RAYFLOW_NGINX_PORT" { print substr($0, length($1) + 2); exit }' "$ENV_FILE")"
  nginx_port="${nginx_port:-8080}"
  if [[ -n "$local_ip" ]]; then
    set_env RAYFLOW_PREVIEW_CALLBACK_BASE_URL "http://$local_ip:$nginx_port"
    echo "💡 已设置外部 Flink 访问 RayFlow Preview Collector 的地址: http://$local_ip:$nginx_port"
  else
    echo "⚠️  未能自动识别本机 IP，跳过 Preview Collector 回调地址。"
  fi
fi
