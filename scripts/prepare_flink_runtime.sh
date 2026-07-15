#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUNTIME_MANIFEST="$ROOT_DIR/backend/rayflow-server/src/main/resources/flink-runtime-manifest.properties"
FLINK_VERSION="$(awk -F= '$1 == "flink.version" { print substr($0, length($1) + 2); exit }' "$RUNTIME_MANIFEST")"
SOURCE_DIR="${RAYFLOW_FLINK_LIB_DIR:-$ROOT_DIR/deploy/docker/flink/custom-lib}"
OUTPUT_DIR="$ROOT_DIR/runtime/flink"
case "$OUTPUT_DIR" in
  /|"$ROOT_DIR"|"$HOME"|"$SOURCE_DIR")
    echo "Unsafe Flink runtime output directory: $OUTPUT_DIR" >&2
    exit 1
    ;;
esac
TARGET_LIB_DIR="$OUTPUT_DIR/lib/rayflow"

if [[ ! -d "$SOURCE_DIR/rayflow" ]]; then
  echo "Flink JAR source directory is incomplete: $SOURCE_DIR" >&2
  exit 1
fi

mkdir -p "$TARGET_LIB_DIR"
find "$TARGET_LIB_DIR" -mindepth 1 -maxdepth 1 -exec rm -rf {} +

copy_unique_jar() {
  local source="$1"
  local target="$TARGET_LIB_DIR/$(basename "$source")"
  if [[ -e "$target" ]]; then
    echo "Duplicate RayFlow runtime JAR filename: $(basename "$source")" >&2
    exit 1
  fi
  ln "$source" "$target" 2>/dev/null || cp "$source" "$target"
}

copy_jars_by_pattern() {
  local pattern="$1"
  local minimum="$2"
  local maximum="${3:-}"
  local count=0
  while IFS= read -r -d '' jar; do
    copy_unique_jar "$jar"
    count=$((count + 1))
  done < <(find "$SOURCE_DIR/rayflow" -maxdepth 1 -type f -name "$pattern" -print0)
  if [[ "$count" -lt "$minimum" ]]; then
    echo "Expected at least $minimum JAR matching $pattern under $SOURCE_DIR/rayflow; found $count" >&2
    exit 1
  fi
  if [[ -n "$maximum" && "$count" -gt "$maximum" ]]; then
    echo "Expected at most $maximum JAR matching $pattern under $SOURCE_DIR/rayflow; found $count" >&2
    exit 1
  fi
}

copy_jars_by_pattern 'paimon-flink-[0-9]*.[0-9]*-*.jar' 1 1
copy_jars_by_pattern 'paimon-flink-cdc-*.jar' 1 1
copy_jars_by_pattern 'flink-shaded-hadoop-*.jar' 1 1
copy_jars_by_pattern 'flink-sql-connector-*-cdc-*.jar' 1
copy_jars_by_pattern 'mysql-connector-java-*.jar' 1 1
copy_jars_by_pattern 'flink-sql-connector-kafka-*.jar' 1 1

if [[ -d "$SOURCE_DIR/custom" ]]; then
  while IFS= read -r -d '' jar; do
    copy_unique_jar "$jar"
  done < <(find "$SOURCE_DIR/custom" -type f -name '*.jar' -print0)
fi

(
  cd "$TARGET_LIB_DIR"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum ./*.jar > SHA256SUMS
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 ./*.jar > SHA256SUMS
  else
    echo "Neither sha256sum nor shasum is available; cannot write SHA256SUMS" >&2
    exit 1
  fi
)

jar_count="$(find "$TARGET_LIB_DIR" -maxdepth 1 -type f -name '*.jar' | wc -l | tr -d '[:space:]')"
cat <<EOF

✅ RayFlow Standalone 运行时级依赖已就绪
   目录: $TARGET_LIB_DIR
   JAR : $jar_count 个
   说明: Standalone 运行时级会把 Flink Lib 类默认依赖放入全局 classpath；作业主包仍按作业管理。

内置 Docker Compose
   自动挂载: $TARGET_LIB_DIR -> /opt/flink/lib/rayflow
   无需手动复制。

外部 Standalone
   如果作业选择外部 Standalone 运行时，请同步到 SQL Gateway、JobManager 和所有 TaskManager：
   rsync -av --delete $TARGET_LIB_DIR/ root@<主机>:/opt/flink/lib/rayflow/

S3 Plugin
   统一使用 symlink 启用目标 Flink 发行包自带的 JAR：
     FLINK_HOME=/opt/flink
     S3_JAR="\$(find "\$FLINK_HOME/opt" -maxdepth 1 -name 'flink-s3-fs-hadoop-*.jar' | sort | head -n 1)"
     test -n "\$S3_JAR"
     rm -rf "\$FLINK_HOME/plugins/s3-fs-hadoop"
     mkdir -p "\$FLINK_HOME/plugins/s3-fs-hadoop"
     ln -s "\$S3_JAR" "\$FLINK_HOME/plugins/s3-fs-hadoop/\$(basename "\$S3_JAR")"

外部 Standalone 同步完成后，重建容器或整体重启 Flink。本命令不会连接或修改外部机器。
EOF
