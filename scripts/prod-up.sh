#!/usr/bin/env bash
set -euo pipefail

# Receive the complete Compose command as arguments; preserve quoting of paths.
[[ $# -gt 0 ]] || { echo 'Compose command is required' >&2; exit 1; }
compose=("$@")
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
  echo '更新平台服务；保留 Flink、Postgres、Redis 和对象存储容器。升级前须备份数据库，详见 docs/upgrade-1.3.6-to-1.3.8.md。'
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
