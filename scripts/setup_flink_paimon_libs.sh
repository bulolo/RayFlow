#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUNTIME_MANIFEST="$ROOT_DIR/backend/rayflow-server/src/main/resources/flink-runtime-manifest.properties"

manifest_value() {
  local key="$1"
  local fallback="$2"
  local value
  value="$(awk -F= -v key="$key" '$1 == key { print substr($0, length(key) + 2); exit }' "$RUNTIME_MANIFEST")"
  printf '%s' "${value:-$fallback}"
}

RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION_PROVIDED="${RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION+x}"
RAYFLOW_FLINK_VERSION="${RAYFLOW_FLINK_VERSION:-$(manifest_value flink.version 2.2.1)}"
RAYFLOW_PAIMON_VERSION="${RAYFLOW_PAIMON_VERSION:-$(manifest_value paimon.version 1.4.2)}"
RAYFLOW_FLINK_CDC_VERSION="${RAYFLOW_FLINK_CDC_VERSION:-$(manifest_value flink-cdc.version 3.6.0-2.2)}"
RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION="${RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION:-$(manifest_value flink-kafka.version 5.0.0-2.2)}"
RAYFLOW_MYSQL_DRIVER_VERSION="${RAYFLOW_MYSQL_DRIVER_VERSION:-$(manifest_value mysql-driver.version 8.0.27)}"
RAYFLOW_FLINK_HADOOP_SHADED_VERSION="${RAYFLOW_FLINK_HADOOP_SHADED_VERSION:-$(manifest_value flink-hadoop-shaded.version 2.8.3-10.0)}"
RAYFLOW_FLINK_LIB_DIR="${RAYFLOW_FLINK_LIB_DIR:-deploy/docker/flink/custom-lib}"
MAVEN_BASE_URL="${MAVEN_BASE_URL:-https://repo.maven.apache.org/maven2}"
MAVEN_FALLBACK_BASE_URLS="${MAVEN_FALLBACK_BASE_URLS:-https://repo1.maven.org/maven2 https://maven.aliyun.com/repository/public}"
INSTALL_CDC="${INSTALL_CDC:-1}"
INSTALL_KAFKA="${INSTALL_KAFKA:-1}"
INSTALL_HADOOP="${INSTALL_HADOOP:-1}"
INSTALL_MYSQL_DRIVER="${INSTALL_MYSQL_DRIVER:-1}"
WRITE_ENV="${WRITE_ENV:-1}"
FORCE="${FORCE:-0}"
CLEAN_STALE="${CLEAN_STALE:-1}"
SETUP_FLINK_PAIMON_INTERACTIVE="${SETUP_FLINK_PAIMON_INTERACTIVE:-auto}"

resolve_target_dir() {
  if [[ "$RAYFLOW_FLINK_LIB_DIR" = /* ]]; then
    printf '%s' "$RAYFLOW_FLINK_LIB_DIR"
  else
    printf '%s/%s' "$ROOT_DIR" "$RAYFLOW_FLINK_LIB_DIR"
  fi
}

TARGET_DIR="$(resolve_target_dir)"
RAYFLOW_LIB_DIR="$TARGET_DIR/rayflow"
ENV_FILE="$ROOT_DIR/backend/.env"
PAIMON_LIB_DIR="$RAYFLOW_LIB_DIR/paimon"
CDC_LIB_DIR="$RAYFLOW_LIB_DIR/cdc"
MESSAGING_LIB_DIR="$RAYFLOW_LIB_DIR/messaging"
JDBC_LIB_DIR="$RAYFLOW_LIB_DIR/jdbc"
FILESYSTEM_LIB_DIR="$RAYFLOW_LIB_DIR/filesystem"

fetch_maven_metadata() {
  local path="$1"
  local base_url

  for base_url in "$MAVEN_BASE_URL" $MAVEN_FALLBACK_BASE_URLS; do
    if curl -fsSL --retry 3 --retry-all-errors --retry-delay 1 --connect-timeout 10 "${base_url%/}/${path#/}/maven-metadata.xml"; then
      return 0
    fi
  done

  return 1
}

resolve_flink_version() {
  local version="$1"

  if [[ "$version" =~ ^[0-9]+\.[0-9]+$ ]]; then
    local resolved
    resolved="$(
      fetch_maven_metadata "org/apache/flink/flink-clients" \
        | sed -n 's|.*<version>\([^<]*\)</version>.*|\1|p' \
        | grep "^${version//./\\.}\\.[0-9][0-9]*$" \
        | sort -V \
        | tail -n 1
    )"
    if [[ -z "$resolved" ]]; then
      echo "无法解析 Flink $version 版本线的最新 patch 版本" >&2
      exit 1
    fi
    echo "$resolved"
    return
  fi

  echo "$version"
}

interactive_enabled() {
  [[ -t 0 && -t 1 ]] || return 1
  [[ "${CI:-}" != "true" ]] || return 1
  [[ "$SETUP_FLINK_PAIMON_INTERACTIVE" != "0" ]] || return 1
  return 0
}

prompt_value() {
  local label="$1"
  local variable_name="$2"
  local default_value="$3"
  local input_value

  printf "%s [%s]: " "$label" "$default_value" > /dev/tty
  IFS= read -r input_value < /dev/tty || input_value=""
  printf -v "$variable_name" "%s" "${input_value:-$default_value}"
}

prompt_runtime_versions() {
  interactive_enabled || return 0

  echo "🧭 [Flink/Paimon] 交互式初始化，直接回车使用默认值。"
  prompt_value "Flink 版本或版本线" RAYFLOW_FLINK_VERSION "$RAYFLOW_FLINK_VERSION"
  prompt_value "Paimon 版本" RAYFLOW_PAIMON_VERSION "$RAYFLOW_PAIMON_VERSION"
  RAYFLOW_FLINK_VERSION="$(resolve_flink_version "$RAYFLOW_FLINK_VERSION")"
  local kafka_connector_default="$RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION"
  if [[ -z "$RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION_PROVIDED" ]]; then
    kafka_connector_default="5.0.0-${RAYFLOW_FLINK_VERSION%.*}"
  fi
  prompt_value "Flink CDC Maven 版本" RAYFLOW_FLINK_CDC_VERSION "$RAYFLOW_FLINK_CDC_VERSION"
  prompt_value "Flink Kafka Connector 版本" RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION "$kafka_connector_default"
  prompt_value "MySQL 驱动版本" RAYFLOW_MYSQL_DRIVER_VERSION "$RAYFLOW_MYSQL_DRIVER_VERSION"
  prompt_value "Flink Shaded Hadoop 版本" RAYFLOW_FLINK_HADOOP_SHADED_VERSION "$RAYFLOW_FLINK_HADOOP_SHADED_VERSION"
  prompt_value "是否清理旧版本托管依赖？1=是，0=否" CLEAN_STALE "$CLEAN_STALE"
  prompt_value "是否强制重新下载？1=是，0=否" FORCE "$FORCE"

  TARGET_DIR="$(resolve_target_dir)"
  RAYFLOW_LIB_DIR="$TARGET_DIR/rayflow"
  PAIMON_LIB_DIR="$RAYFLOW_LIB_DIR/paimon"
  CDC_LIB_DIR="$RAYFLOW_LIB_DIR/cdc"
  MESSAGING_LIB_DIR="$RAYFLOW_LIB_DIR/messaging"
  JDBC_LIB_DIR="$RAYFLOW_LIB_DIR/jdbc"
  FILESYSTEM_LIB_DIR="$RAYFLOW_LIB_DIR/filesystem"
}

validate_version_matrix() {
  local flink_line="${RAYFLOW_FLINK_VERSION%.*}"

  if [[ "$RAYFLOW_FLINK_CDC_VERSION" != *-"$flink_line" ]]; then
    echo "Flink CDC Maven 版本必须匹配 Flink ${flink_line}，当前为 ${RAYFLOW_FLINK_CDC_VERSION}。" >&2
    echo "Flink 2.2 推荐使用 RAYFLOW_FLINK_CDC_VERSION=3.6.0-2.2。" >&2
    exit 1
  fi

  if [[ "$RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION" != *-"$flink_line" ]]; then
    echo "Flink Kafka Connector 版本必须匹配 Flink ${flink_line}，当前为 ${RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION}。" >&2
    exit 1
  fi
}

download_file() {
  local path="$1"
  local target="$2"
  local name
  name="$(basename "$target")"

  if [[ -f "$target" && "$FORCE" != "1" ]]; then
    echo "  - 已存在: $name"
    return
  fi

  echo "  - 下载: $name"
  local tmp="${target}.tmp"
  rm -f "$tmp"

  local base_url
  for base_url in "$MAVEN_BASE_URL" $MAVEN_FALLBACK_BASE_URLS; do
    local url="${base_url%/}/${path#/}"
    echo "    源: $base_url"
    if curl -fsSL --retry 5 --retry-all-errors --retry-delay 2 --connect-timeout 15 -o "$tmp" "$url"; then
      mv "$tmp" "$target"
      return
    fi
    rm -f "$tmp"
  done

  echo "下载失败: $name，所有 Maven 仓库源均不可用" >&2
  exit 1
}

ensure_env_value() {
  local key="$1"
  local value="$2"

  [[ "$WRITE_ENV" == "1" ]] || return 0
  [[ -f "$ENV_FILE" ]] || return 0

  if grep -q "^${key}=" "$ENV_FILE"; then
    sed -i.bak "s|^${key}=.*|${key}=${value}|" "$ENV_FILE"
    rm -f "${ENV_FILE}.bak"
  else
    printf '%s=%s\n' "$key" "$value" >> "$ENV_FILE"
  fi
}

remove_env_value() {
  local key="$1"

  [[ "$WRITE_ENV" == "1" ]] || return 0
  [[ -f "$ENV_FILE" ]] || return 0
  sed -i.bak "/^${key}=/d" "$ENV_FILE"
  rm -f "${ENV_FILE}.bak"
}

validate_jar() {
  local jar_path="$1"
  local name
  name="$(basename "$jar_path")"

  if command -v jar >/dev/null 2>&1; then
    jar tf "$jar_path" >/dev/null
  elif command -v unzip >/dev/null 2>&1; then
    unzip -tq "$jar_path" >/dev/null
  elif [[ ! -s "$jar_path" ]]; then
    echo "JAR 文件为空或不可用: $name" >&2
    exit 1
  fi
}

remove_stale_file() {
  local file_path="$1"
  local expected_path="$2"

  [[ "$file_path" != "$expected_path" ]] || return 0
  echo "  - 清理旧版本: $(basename "$file_path")"
  rm -f "$file_path"
}

clean_stale_by_name() {
  local dir="$1"
  local pattern="$2"
  local expected_path="$3"
  local file_path

  [[ -d "$dir" ]] || return 0
  while IFS= read -r file_path; do
    remove_stale_file "$file_path" "$expected_path"
  done < <(find "$dir" -maxdepth 1 -type f -name "$pattern" | sort)
}

clean_stale_managed_libs() {
  [[ "$CLEAN_STALE" == "1" ]] || return 0

  echo "🧹 [Flink/Paimon] 清理旧版本托管依赖"

  local expected_paimon_flink="$PAIMON_LIB_DIR/paimon-flink-${PAIMON_FLINK_LINE}-${RAYFLOW_PAIMON_VERSION}.jar"
  local expected_paimon_action="$PAIMON_LIB_DIR/paimon-flink-action-${RAYFLOW_PAIMON_VERSION}.jar"
  local expected_paimon_cdc="$PAIMON_LIB_DIR/paimon-flink-cdc-${RAYFLOW_PAIMON_VERSION}.jar"
  local expected_hadoop="$FILESYSTEM_LIB_DIR/flink-shaded-hadoop-2-uber-${RAYFLOW_FLINK_HADOOP_SHADED_VERSION}.jar"
  local expected_mysql_driver="$JDBC_LIB_DIR/mysql-connector-java-${RAYFLOW_MYSQL_DRIVER_VERSION}.jar"
  local expected_kafka="$MESSAGING_LIB_DIR/flink-sql-connector-kafka-${RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION}.jar"
  clean_stale_by_name "$PAIMON_LIB_DIR" "paimon-flink-[0-9]*.jar" "$expected_paimon_flink"
  clean_stale_by_name "$PAIMON_LIB_DIR" "paimon-flink-action-*.jar" "$expected_paimon_action"
  clean_stale_by_name "$PAIMON_LIB_DIR" "paimon-flink-cdc-*.jar" "$expected_paimon_cdc"
  clean_stale_by_name "$PAIMON_LIB_DIR" "paimon-s3-*.jar" ""
  if [[ "$INSTALL_HADOOP" == "1" ]]; then
    clean_stale_by_name "$FILESYSTEM_LIB_DIR" "flink-shaded-hadoop-2-uber-*.jar" "$expected_hadoop"
  fi
  if [[ "$INSTALL_MYSQL_DRIVER" == "1" ]]; then
    clean_stale_by_name "$JDBC_LIB_DIR" "mysql-connector-java-*.jar" "$expected_mysql_driver"
  fi
  if [[ "$INSTALL_KAFKA" == "1" ]]; then
    clean_stale_by_name "$MESSAGING_LIB_DIR" "flink-sql-connector-kafka-*.jar" "$expected_kafka"
  fi

  if [[ "$INSTALL_CDC" == "1" ]]; then
    for connector in mysql postgres mongodb sqlserver; do
      local expected_cdc="$CDC_LIB_DIR/flink-sql-connector-${connector}-cdc-${RAYFLOW_FLINK_CDC_VERSION}.jar"
      clean_stale_by_name "$CDC_LIB_DIR" "flink-sql-connector-${connector}-cdc-*.jar" "$expected_cdc"
    done
  fi
}

prompt_runtime_versions
RAYFLOW_FLINK_VERSION="$(resolve_flink_version "$RAYFLOW_FLINK_VERSION")"
PAIMON_FLINK_LINE="${RAYFLOW_FLINK_VERSION%.*}"
if [[ -z "$RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION_PROVIDED" ]]; then
  RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION="5.0.0-${RAYFLOW_FLINK_VERSION%.*}"
fi
validate_version_matrix

mkdir -p "$PAIMON_LIB_DIR" "$CDC_LIB_DIR" "$MESSAGING_LIB_DIR" "$JDBC_LIB_DIR" "$FILESYSTEM_LIB_DIR" "$TARGET_DIR/custom"

echo "🔧 [Flink/Paimon] 准备运行依赖"
printf '%-25s  %s\n' "━━━━━━━━━━━━━━━━━━━━━━━━━" "━━━━━━━━━━━━━"
printf ' %-24s  %s\n' "Flink" "$RAYFLOW_FLINK_VERSION"
printf '%-25s  %s\n' "─────────────────────────" "─────────────"
printf ' %-24s  %s\n' "Paimon" "$RAYFLOW_PAIMON_VERSION"
printf '%-25s  %s\n' "─────────────────────────" "─────────────"
printf ' %-24s  %s\n' "Flink CDC" "$RAYFLOW_FLINK_CDC_VERSION"
printf '%-25s  %s\n' "━━━━━━━━━━━━━━━━━━━━━━━━━" "━━━━━━━━━━━━━"
echo "  - 依赖目录: $RAYFLOW_FLINK_LIB_DIR"

clean_stale_managed_libs

download_file \
  "org/apache/paimon/paimon-flink-${PAIMON_FLINK_LINE}/${RAYFLOW_PAIMON_VERSION}/paimon-flink-${PAIMON_FLINK_LINE}-${RAYFLOW_PAIMON_VERSION}.jar" \
  "$PAIMON_LIB_DIR/paimon-flink-${PAIMON_FLINK_LINE}-${RAYFLOW_PAIMON_VERSION}.jar"

download_file \
  "org/apache/paimon/paimon-flink-action/${RAYFLOW_PAIMON_VERSION}/paimon-flink-action-${RAYFLOW_PAIMON_VERSION}.jar" \
  "$PAIMON_LIB_DIR/paimon-flink-action-${RAYFLOW_PAIMON_VERSION}.jar"

download_file \
  "org/apache/paimon/paimon-flink-cdc/${RAYFLOW_PAIMON_VERSION}/paimon-flink-cdc-${RAYFLOW_PAIMON_VERSION}.jar" \
  "$PAIMON_LIB_DIR/paimon-flink-cdc-${RAYFLOW_PAIMON_VERSION}.jar"

if [[ "$INSTALL_HADOOP" == "1" ]]; then
  download_file \
    "org/apache/flink/flink-shaded-hadoop-2-uber/${RAYFLOW_FLINK_HADOOP_SHADED_VERSION}/flink-shaded-hadoop-2-uber-${RAYFLOW_FLINK_HADOOP_SHADED_VERSION}.jar" \
    "$FILESYSTEM_LIB_DIR/flink-shaded-hadoop-2-uber-${RAYFLOW_FLINK_HADOOP_SHADED_VERSION}.jar"
fi

if [[ "$INSTALL_MYSQL_DRIVER" == "1" ]]; then
  download_file \
    "mysql/mysql-connector-java/${RAYFLOW_MYSQL_DRIVER_VERSION}/mysql-connector-java-${RAYFLOW_MYSQL_DRIVER_VERSION}.jar" \
    "$JDBC_LIB_DIR/mysql-connector-java-${RAYFLOW_MYSQL_DRIVER_VERSION}.jar"
fi

if [[ "$INSTALL_CDC" == "1" ]]; then
  for connector in mysql postgres mongodb sqlserver; do
    download_file \
      "org/apache/flink/flink-sql-connector-${connector}-cdc/${RAYFLOW_FLINK_CDC_VERSION}/flink-sql-connector-${connector}-cdc-${RAYFLOW_FLINK_CDC_VERSION}.jar" \
      "$CDC_LIB_DIR/flink-sql-connector-${connector}-cdc-${RAYFLOW_FLINK_CDC_VERSION}.jar"
  done
fi

if [[ "$INSTALL_KAFKA" == "1" ]]; then
  download_file \
    "org/apache/flink/flink-sql-connector-kafka/${RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION}/flink-sql-connector-kafka-${RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION}.jar" \
    "$MESSAGING_LIB_DIR/flink-sql-connector-kafka-${RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION}.jar"
fi

echo "🔍 [Flink/Paimon] 校验 JAR 文件"
jar_files="$(find "$RAYFLOW_LIB_DIR" -name '*.jar' -type f | sort)"
if [[ -n "$jar_files" ]]; then
  while IFS= read -r jar_path; do
    [[ -n "$jar_path" ]] && validate_jar "$jar_path"
  done <<< "$jar_files"
fi

ensure_env_value "RAYFLOW_FLINK_VERSION" "$RAYFLOW_FLINK_VERSION"
ensure_env_value "RAYFLOW_FLINK_LIB_DIR" "./${RAYFLOW_FLINK_LIB_DIR#./}"
ensure_env_value "RAYFLOW_PAIMON_VERSION" "$RAYFLOW_PAIMON_VERSION"
ensure_env_value "RAYFLOW_FLINK_CDC_VERSION" "$RAYFLOW_FLINK_CDC_VERSION"
remove_env_value "RAYFLOW_PAIMON_FLINK_MINOR"
ensure_env_value "RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION" "$RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION"
ensure_env_value "RAYFLOW_MYSQL_DRIVER_VERSION" "$RAYFLOW_MYSQL_DRIVER_VERSION"
ensure_env_value "RAYFLOW_FLINK_HADOOP_SHADED_VERSION" "$RAYFLOW_FLINK_HADOOP_SHADED_VERSION"
ensure_env_value "RAYFLOW_BUILTIN_FLINK_VERSION" "$RAYFLOW_FLINK_VERSION"
ensure_env_value "RAYFLOW_BUILTIN_FLINK_IMAGE" "flink:$RAYFLOW_FLINK_VERSION"

echo "✅ [Flink/Paimon] 运行依赖已准备完成"
