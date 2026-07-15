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

if [[ ! -d "$SOURCE_DIR/rayflow/paimon" || ! -d "$SOURCE_DIR/rayflow/filesystem" ]]; then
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
  cp "$source" "$target"
}

copy_jars_from_dir() {
  local dir="$1"
  local pattern="$2"
  local count=0
  if [[ ! -d "$dir" ]]; then
    echo "Required RayFlow runtime JAR directory is missing: $dir" >&2
    exit 1
  fi
  while IFS= read -r -d '' jar; do
    copy_unique_jar "$jar"
    count=$((count + 1))
  done < <(find "$dir" -type f -name "$pattern" -print0)
  if [[ "$count" -lt 1 ]]; then
    echo "Expected at least one JAR matching $pattern under $dir" >&2
    exit 1
  fi
}

paimon_count=0
while IFS= read -r -d '' jar; do
  copy_unique_jar "$jar"
  paimon_count=$((paimon_count + 1))
done < <(find "$SOURCE_DIR/rayflow/paimon" -type f -name 'paimon-flink-[0-9]*.[0-9]*-*.jar' -print0)

paimon_cdc_count=0
while IFS= read -r -d '' jar; do
  copy_unique_jar "$jar"
  paimon_cdc_count=$((paimon_cdc_count + 1))
done < <(find "$SOURCE_DIR/rayflow/paimon" -type f -name 'paimon-flink-cdc-*.jar' -print0)

hadoop_count=0
while IFS= read -r -d '' jar; do
  copy_unique_jar "$jar"
  hadoop_count=$((hadoop_count + 1))
done < <(find "$SOURCE_DIR/rayflow/filesystem" -type f -name 'flink-shaded-hadoop-*.jar' -print0)

if [[ "$paimon_count" -ne 1 || "$paimon_cdc_count" -ne 1 || "$hadoop_count" -ne 1 ]]; then
  echo "Expected exactly one Paimon runtime, one Paimon CDC and one shaded Hadoop JAR; found paimon=$paimon_count paimon_cdc=$paimon_cdc_count hadoop=$hadoop_count" >&2
  exit 1
fi

copy_jars_from_dir "$SOURCE_DIR/rayflow/cdc" 'flink-sql-connector-*-cdc-*.jar'
copy_jars_from_dir "$SOURCE_DIR/rayflow/jdbc" 'mysql-connector-java-*.jar'
copy_jars_from_dir "$SOURCE_DIR/rayflow/messaging" 'flink-sql-connector-kafka-*.jar'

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
   说明: Standalone 运行时级统一进入 Flink 全局 classpath，不按 User Lib / Flink Lib 分目录。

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
