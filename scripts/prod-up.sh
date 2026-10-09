#!/usr/bin/env bash
set -euo pipefail

# Receive the complete Compose command as arguments; preserve quoting of paths.
[[ $# -gt 0 ]] || { echo 'Compose command is required' >&2; exit 1; }
compose=("$@")
repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
expected_version="$(sed -n 's/^[[:space:]]*"version": "\([^"]*\)".*/\1/p' "$repo_dir/frontend/admin/package.json")"
[[ -n "$expected_version" ]] || { echo '无法读取当前代码版本，未更新容器。' >&2; exit 1; }
# Compose resolves shell overrides as well as .env; do not parse .env ourselves.
images="$("${compose[@]}" config --images)"
while IFS= read -r image; do
  case "$image" in
    */rayflow-backend:*|rayflow-backend:*|*/rayflow-admin:*|rayflow-admin:*|*/rayflow-worker:*|rayflow-worker:*)
      [[ "${image##*:}" == "$expected_version" ]] || {
        echo "镜像 $image 与代码版本 $expected_version 不一致。请检查 deploy/.env 和 shell 的 RAYFLOW_IMAGE_TAG；本次未更新容器。" >&2
        exit 1
      }
      ;;
  esac
done <<< "$images"
existing="$("${compose[@]}" ps -a -q)"
if [[ -n "$existing" ]]; then
  # Never recreate infrastructure as a side effect of a platform update.
  # Refuse an incomplete/stopped installation instead of silently replacing it.
  for service in postgres redis rustfs; do
    running="$("${compose[@]}" ps --status running -q "$service")"
    [[ -n "$running" ]] || {
      echo "已有部署的 $service 未运行。请检查并启动原容器后重试；本次未更新平台。" >&2
      exit 1
    }
  done
  echo '更新平台服务；保留 Flink、Postgres、Redis 和对象存储容器。生产升级前请先完成备份与目标版本检查，详见 docs/production-upgrade.md。'
  "${compose[@]}" pull backend admin worker
  "${compose[@]}" up -d --no-deps --wait backend admin worker
  # Nginx resolves upstream container addresses at startup.
  "${compose[@]}" up -d --no-deps --force-recreate --wait nginx
else
  echo '首次启动完整环境。'
  "${compose[@]}" pull backend admin worker
  "${compose[@]}" up -d
  "${compose[@]}" up -d --wait backend admin worker nginx
fi
echo '平台服务已就绪。内置 Flink 的依赖切换和重启须单独安排。'
