#!/usr/bin/env bash
set -euo pipefail

RAYFLOW_FLINK_LIB_SOURCE="${RAYFLOW_FLINK_LIB_SOURCE:-/opt/rayflow/flink-lib}"
RAYFLOW_RUNTIME_LIB_DIR="${RAYFLOW_RUNTIME_LIB_DIR:-/opt/flink/lib/rayflow}"

link_unique_jar() {
  local source="$1"
  local target="$RAYFLOW_RUNTIME_LIB_DIR/$(basename "$source")"
  if [[ -e "$target" ]]; then
    echo "Duplicate RayFlow runtime JAR filename: $(basename "$source")" >&2
    exit 1
  fi
  ln -s "$source" "$target"
}

link_jars_by_pattern() {
  local pattern="$1"
  local minimum="$2"
  local maximum="${3:-}"
  local count=0
  while IFS= read -r -d '' jar; do
    link_unique_jar "$jar"
    count=$((count + 1))
  done < <(find "$RAYFLOW_FLINK_LIB_SOURCE/rayflow" -maxdepth 1 -type f -name "$pattern" -print0)
  if [[ "$count" -lt "$minimum" ]]; then
    echo "Expected at least $minimum JAR matching $pattern under $RAYFLOW_FLINK_LIB_SOURCE/rayflow; found $count" >&2
    exit 1
  fi
  if [[ -n "$maximum" && "$count" -gt "$maximum" ]]; then
    echo "Expected at most $maximum JAR matching $pattern under $RAYFLOW_FLINK_LIB_SOURCE/rayflow; found $count" >&2
    exit 1
  fi
}

prepare_rayflow_runtime_lib() {
  test -d "$RAYFLOW_FLINK_LIB_SOURCE/rayflow"
  rm -rf "$RAYFLOW_RUNTIME_LIB_DIR"
  mkdir -p "$RAYFLOW_RUNTIME_LIB_DIR"

  link_jars_by_pattern 'paimon-flink-[0-9]*.[0-9]*-*.jar' 1 1
  link_jars_by_pattern 'paimon-s3-*.jar' 1 1
  link_jars_by_pattern 'paimon-flink-action-*.jar' 1 1
  link_jars_by_pattern 'paimon-flink-cdc-*.jar' 1 1
  link_jars_by_pattern 'flink-shaded-hadoop-*.jar' 1 1
  link_jars_by_pattern 'flink-sql-connector-*-cdc-*.jar' 1
  link_jars_by_pattern 'mysql-connector-java-*.jar' 1 1
  link_jars_by_pattern 'flink-sql-connector-kafka-*.jar' 1 1

  if [[ -d "$RAYFLOW_FLINK_LIB_SOURCE/custom" ]]; then
    while IFS= read -r -d '' jar; do
      link_unique_jar "$jar"
    done < <(find "$RAYFLOW_FLINK_LIB_SOURCE/custom" -type f -name '*.jar' -print0)
  fi
}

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
  require_jar_count 'paimon-s3-*.jar' eq 1
  require_jar_count 'paimon-flink-action-*.jar' eq 1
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

prepare_rayflow_runtime_lib
enable_s3_plugin
verify_rayflow_runtime
if [[ "${RAYFLOW_VALIDATE_ONLY:-0}" == "1" ]]; then
  exit 0
fi
start_flink_processes
