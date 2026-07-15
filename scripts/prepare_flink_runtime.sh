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

echo "✅ 已生成 RayFlow Standalone 运行时级依赖目录："
echo "   $TARGET_LIB_DIR"
echo ""
echo "外部 Standalone 需要同步的目录："
echo "   $TARGET_LIB_DIR"
echo ""
echo "内置 Docker Compose 会自动只读挂载该目录到 /opt/flink/lib/rayflow。"
echo "如作业选择的是外部 Standalone 运行时，需手动同步该目录；以下远端路径以 FLINK_HOME=/opt/flink 为例，安装目录不同时请替换。"
echo "同步到 SQL Gateway（如独立部署）、每个 JobManager 和 TaskManager 节点："
echo "   rsync -av --delete $TARGET_LIB_DIR/ root@<主机>:/opt/flink/lib/rayflow/"
echo ""
echo "外部 Standalone 使用 S3 时，按目标 Flink 的部署方式启用其自带 Plugin（二选一）："
echo "   官方 Docker 镜像且保留入口脚本：在 Flink 容器中增加环境变量"
echo "   （先查看 <FLINK_HOME>/opt/，确认其中 JAR 的完整文件名）"
echo "   environment:"
echo "     ENABLE_BUILT_IN_PLUGINS: flink-s3-fs-hadoop-${FLINK_VERSION}.jar"
echo ""
echo "   裸机、自建服务或自定义入口（每个节点执行）："
echo "   rm -rf /opt/flink/plugins/s3-fs-hadoop"
echo "   mkdir -p /opt/flink/plugins/s3-fs-hadoop"
echo "   cp /opt/flink/opt/flink-s3-fs-hadoop-*.jar /opt/flink/plugins/s3-fs-hadoop/"
echo ""
echo "外部 Standalone 完成所有节点同步后，官方 Docker 重建容器，其他部署整体重启 Flink；本命令不会自动连接或修改外部机器。"
