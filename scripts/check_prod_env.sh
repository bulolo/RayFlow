#!/usr/bin/env bash
set -euo pipefail

env_file="${1:-deploy/.env}"

if [[ ! -f "$env_file" ]]; then
  echo "❌ [RayFlow] 未找到 $env_file，请先执行: make prod-init" >&2
  exit 1
fi

missing_keys=""
unsafe_keys=""

require_nonempty() {
  local key="$1"
  if ! grep -Eq "^${key}=.+$" "$env_file"; then
    missing_keys="${missing_keys}${missing_keys:+, }${key}"
  fi
}

warn_default() {
  local key="$1"
  local value="$2"
  if grep -Fqx "${key}=${value}" "$env_file"; then
    unsafe_keys="${unsafe_keys}${unsafe_keys:+, }${key}"
  fi
}

require_nonempty RAYFLOW_DB_PASSWORD
require_nonempty RAYFLOW_JWT_SECRET
require_nonempty RAYFLOW_SECRET_ENCRYPTION_KEY
require_nonempty RAYFLOW_SUPER_ADMIN_PASSWORD
require_nonempty RAYFLOW_DEFAULT_TENANT_ADMIN_PASSWORD
require_nonempty RAYFLOW_ARTIFACT_S3_ACCESS_KEY
require_nonempty RAYFLOW_ARTIFACT_S3_SECRET_KEY

if [[ -n "$missing_keys" ]]; then
  echo "❌ [RayFlow] $env_file 缺少生产必需配置: $missing_keys" >&2
  exit 1
fi

warn_default RAYFLOW_DB_PASSWORD rayflow123
warn_default RAYFLOW_JWT_SECRET change-this-to-a-random-secret-at-least-32-bytes
warn_default RAYFLOW_JWT_SECRET rayflow-dev-jwt-secret-at-least-32-bytes
warn_default RAYFLOW_SECRET_ENCRYPTION_KEY change-this-to-a-random-secret-encryption-key
warn_default RAYFLOW_SUPER_ADMIN_PASSWORD superadmin123
warn_default RAYFLOW_DEFAULT_TENANT_ADMIN_PASSWORD admin123
warn_default RAYFLOW_ARTIFACT_S3_ACCESS_KEY rustfsadmin
warn_default RAYFLOW_ARTIFACT_S3_SECRET_KEY rustfsadmin

if [[ -n "$unsafe_keys" ]]; then
  echo "⚠️  [RayFlow] $env_file 仍使用模板/开发凭据: $unsafe_keys" >&2
  echo "💡 [RayFlow] 现有数据卷的数据库或对象存储凭据需要在服务端同步轮换，不能只修改 .env。" >&2
fi
