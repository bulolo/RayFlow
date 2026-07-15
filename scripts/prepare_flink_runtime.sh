#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SOURCE_DIR="${RAYFLOW_FLINK_LIB_DIR:-$ROOT_DIR/deploy/docker/flink/custom-lib}"

if [[ ! -d "$SOURCE_DIR/rayflow" ]]; then
  echo "Flink JAR source directory is incomplete: $SOURCE_DIR" >&2
  exit 1
fi

count_jars_by_pattern() {
  local pattern="$1"
  local minimum="$2"
  local maximum="${3:-}"
  local count
  count="$(find "$SOURCE_DIR/rayflow" -maxdepth 1 -type f -name "$pattern" | wc -l | tr -d '[:space:]')"
  if [[ "$count" -lt "$minimum" ]]; then
    echo "Expected at least $minimum JAR matching $pattern under $SOURCE_DIR/rayflow; found $count" >&2
    exit 1
  fi
  if [[ -n "$maximum" && "$count" -gt "$maximum" ]]; then
    echo "Expected at most $maximum JAR matching $pattern under $SOURCE_DIR/rayflow; found $count" >&2
    exit 1
  fi
}

count_jars_by_pattern 'paimon-flink-[0-9]*.[0-9]*-*.jar' 1 1
count_jars_by_pattern 'paimon-flink-action-*.jar' 1 1
count_jars_by_pattern 'paimon-flink-cdc-*.jar' 1 1
count_jars_by_pattern 'flink-shaded-hadoop-*.jar' 1 1
count_jars_by_pattern 'flink-sql-connector-*-cdc-*.jar' 1
count_jars_by_pattern 'mysql-connector-java-*.jar' 1 1
count_jars_by_pattern 'flink-sql-connector-kafka-*.jar' 1 1

source_jar_count="$(find "$SOURCE_DIR/rayflow" -maxdepth 1 -type f -name '*.jar' | wc -l | tr -d '[:space:]')"
runtime_jar_count="$(find "$SOURCE_DIR/rayflow" -maxdepth 1 -type f -name '*.jar' ! -name 'paimon-flink-action-*.jar' | wc -l | tr -d '[:space:]')"
custom_jar_count=0
if [[ -d "$SOURCE_DIR/custom" ]]; then
  custom_jar_count="$(find "$SOURCE_DIR/custom" -type f -name '*.jar' | wc -l | tr -d '[:space:]')"
fi

cat <<EOF

✅ RayFlow Standalone 运行时级依赖源已就绪
   源目录      : $SOURCE_DIR
   系统 JAR   : $source_jar_count 个
   运行时 JAR : $runtime_jar_count 个（排除 paimon-flink-action 作业主包）
   自定义 JAR : $custom_jar_count 个

内置 Docker Compose
   自动挂载: $SOURCE_DIR -> /opt/rayflow/flink-lib
   容器启动时会生成 /opt/flink/lib/rayflow 运行时视图，并排除 paimon-flink-action。

外部 Standalone
   如果作业选择外部 Standalone 运行时，请同步运行时级 JAR 到 SQL Gateway、JobManager 和所有 TaskManager：
   rsync -av --delete --exclude 'paimon-flink-action-*.jar' $SOURCE_DIR/rayflow/ root@<主机>:/opt/flink/lib/rayflow/

   如果 $SOURCE_DIR/custom/ 下有管理员自定义全局 JAR，也同步到同一目录：
   rsync -av $SOURCE_DIR/custom/ root@<主机>:/opt/flink/lib/rayflow/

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
