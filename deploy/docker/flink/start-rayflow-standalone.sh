#!/usr/bin/env bash
set -euo pipefail

enable_s3_plugin() {
  local s3_jar plugin_dir
  s3_jar="$(find /opt/flink/opt -maxdepth 1 -name 'flink-s3-fs-hadoop-*.jar' | sort | head -n 1)"
  test -n "$s3_jar"

  plugin_dir=/opt/flink/plugins/s3-fs-hadoop
  rm -rf "$plugin_dir"
  mkdir -p "$plugin_dir"
  ln -s "$s3_jar" "$plugin_dir/$(basename "$s3_jar")"
  test -L "$plugin_dir/$(basename "$s3_jar")"
}

require_jar_count() {
  local pattern="$1"
  local operator="$2"
  local expected="$3"
  local count
  count="$(find /opt/flink/lib/rayflow -maxdepth 1 -name "$pattern" | wc -l | tr -d ' ')"
  case "$operator" in
    eq) test "$count" -eq "$expected" ;;
    ge) test "$count" -ge "$expected" ;;
    *) echo "Unsupported jar count operator: $operator" >&2; return 2 ;;
  esac
}

verify_rayflow_runtime() {
  require_jar_count 'paimon-flink-[0-9]*.[0-9]*-*.jar' eq 1
  require_jar_count 'paimon-flink-cdc-*.jar' eq 1
  require_jar_count 'flink-shaded-hadoop-*.jar' eq 1
  require_jar_count 'flink-sql-connector-*-cdc-*.jar' ge 1
  require_jar_count 'flink-sql-connector-kafka-*.jar' eq 1
  require_jar_count 'mysql-connector-java-*.jar' eq 1
}

start_flink_processes() {
  /opt/flink/bin/jobmanager.sh start-foreground &
  local jobmanager_pid=$!
  /opt/flink/bin/taskmanager.sh start-foreground &
  local taskmanager_pid=$!
  /opt/flink/bin/sql-gateway.sh start-foreground &
  local sql_gateway_pid=$!

  trap 'kill "$jobmanager_pid" "$taskmanager_pid" "$sql_gateway_pid" 2>/dev/null || true' INT TERM
  set +e
  wait -n "$jobmanager_pid" "$taskmanager_pid" "$sql_gateway_pid"
  local status=$?
  set -e
  kill "$jobmanager_pid" "$taskmanager_pid" "$sql_gateway_pid" 2>/dev/null || true
  wait "$jobmanager_pid" "$taskmanager_pid" "$sql_gateway_pid" 2>/dev/null || true
  exit "$status"
}

enable_s3_plugin
verify_rayflow_runtime
start_flink_processes
