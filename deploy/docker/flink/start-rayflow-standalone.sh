#!/usr/bin/env bash
set -euo pipefail
# RAYFLOW_RUNTIME_RESTART_PROTOCOL=1

# S3 is the managed artifact source. A 1.3.6-compatible local-library fallback is
# retained so an upgrade can start on the existing JARs before the first S3 publish.
FLINK_HOME="${FLINK_HOME:-/opt/flink}"
RAYFLOW_RUNTIME_LIB_DIR="${RAYFLOW_RUNTIME_LIB_DIR:-$FLINK_HOME/lib/rayflow}"
RAYFLOW_FLINK_LIB_SOURCE="${RAYFLOW_FLINK_LIB_SOURCE:-/opt/rayflow/flink-lib}"
PROFILE="${RAYFLOW_FLINK_DEPENDENCY_PROFILE:-flink-2.2.x}"
[[ "$PROFILE" != "flink-2.2.1" ]] || PROFILE=flink-2.2.x
PROFILE_VERSION="${PROFILE#flink-}"
FLINK_RUNTIME_VERSION="${RAYFLOW_FLINK_VERSION:-}"
ENDPOINT="${RAYFLOW_ARTIFACT_S3_ENDPOINT:-}"
BUCKET="${RAYFLOW_ARTIFACT_S3_BUCKET:-}"
REGION="${RAYFLOW_ARTIFACT_S3_REGION:-us-east-1}"
ACCESS="${RAYFLOW_ARTIFACT_S3_ACCESS_KEY:-}"
SECRET="${RAYFLOW_ARTIFACT_S3_SECRET_KEY:-}"
[[ "$PROFILE" =~ ^flink-[0-9]+\.[0-9]+\.x$ ]] || { echo "Invalid runtime profile" >&2; exit 1; }
if [[ -z "$FLINK_RUNTIME_VERSION" ]]; then
  for dist in "$FLINK_HOME"/lib/flink-dist-*.jar; do
    [[ -e "$dist" ]] || continue
    FLINK_RUNTIME_VERSION="${dist##*/flink-dist-}"
    FLINK_RUNTIME_VERSION="${FLINK_RUNTIME_VERSION%.jar}"
    break
  done
fi
[[ "$FLINK_RUNTIME_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo 'Cannot determine exact Flink runtime version' >&2; exit 1; }
PROFILE_LINE="${PROFILE_VERSION%.x}"
[[ "$FLINK_RUNTIME_VERSION" == "$PROFILE_LINE".* ]] || { echo 'Flink image version does not match dependency compatibility line' >&2; exit 1; }
MINIMUM_VERSION="${RAYFLOW_FLINK_MINIMUM_VERSION:-${PROFILE_LINE}.0}"
[[ "$PROFILE" != "flink-2.2.x" || -n "${RAYFLOW_FLINK_MINIMUM_VERSION:-}" ]] || MINIMUM_VERSION=2.2.1
version_is_at_least() { awk -v actual="$1" -v minimum="$2" 'BEGIN { split(actual,a,"."); split(minimum,b,"."); for (i=1;i<=3;i++) { if ((a[i]+0) > (b[i]+0)) exit 0; if ((a[i]+0) < (b[i]+0)) exit 1 } exit 0 }'; }
version_is_at_least "$FLINK_RUNTIME_VERSION" "$MINIMUM_VERSION" || { echo "Flink $FLINK_RUNTIME_VERSION is below minimum supported $MINIMUM_VERSION" >&2; exit 1; }

umask 077
WORK="$(mktemp -d)"
STAGE=""
cleanup() { rm -rf "$WORK"; [[ -z "$STAGE" ]] || rm -rf "$STAGE"; }
trap cleanup EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

fetch() {
  local key="$1" target="$2" max_size="$3"
  curl --silent --show-error --fail --config "$WORK/curl.conf" \
    --aws-sigv4 "aws:amz:${REGION}:s3" --connect-timeout 10 --max-time 300 \
    --max-filesize "$max_size" --output "$target" "${ENDPOINT%/}/${BUCKET}/${key}"
}

start_flink_processes() {
  "$FLINK_HOME/bin/jobmanager.sh" start-foreground &
  local jobmanager_pid=$!
  "$FLINK_HOME/bin/taskmanager.sh" start-foreground &
  local taskmanager_pid=$!
  "$FLINK_HOME/bin/sql-gateway.sh" start-foreground &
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

enable_s3_plugin() {
  local s3_jar="$FLINK_HOME/opt/flink-s3-fs-hadoop-${FLINK_RUNTIME_VERSION}.jar"
  test -f "$s3_jar"
  local plugin_dir="$FLINK_HOME/plugins/s3-fs-hadoop"
  mkdir -p "$plugin_dir"
  ln -sfn "$s3_jar" "$plugin_dir/$(basename "$s3_jar")"
}

prepare_legacy_runtime() {
  local source="$RAYFLOW_FLINK_LIB_SOURCE/rayflow"
  [[ -d "$source" ]] || return 1
  rm -rf "$RAYFLOW_RUNTIME_LIB_DIR"
  mkdir -p "$RAYFLOW_RUNTIME_LIB_DIR" || return 1
  local pattern minimum maximum count jar
  link_legacy_pattern() {
    pattern="$1"; minimum="$2"; maximum="${3:-}"
    count=0
    while IFS= read -r -d '' jar; do
      local target="$RAYFLOW_RUNTIME_LIB_DIR/$(basename "$jar")"
      [[ ! -e "$target" ]] || { echo "Duplicate RayFlow runtime JAR filename: $(basename "$jar")" >&2; return 1; }
      ln -s "$jar" "$target" || return 1
      count=$((count + 1))
    done < <(find "$source" -maxdepth 1 -type f -name "$pattern" -print0)
    [[ "$count" -ge "$minimum" ]] || return 1
    [[ -z "$maximum" || "$count" -le "$maximum" ]] || return 1
  }
  link_legacy_pattern 'paimon-flink-[0-9]*.[0-9]*-*.jar' 1 1 || return 1
  link_legacy_pattern 'paimon-s3-*.jar' 1 1 || return 1
  link_legacy_pattern 'paimon-flink-action-*.jar' 1 1 || return 1
  link_legacy_pattern 'paimon-flink-cdc-*.jar' 1 1 || return 1
  link_legacy_pattern 'flink-shaded-hadoop-*.jar' 1 1 || return 1
  link_legacy_pattern 'flink-sql-connector-*-cdc-*.jar' 1 || return 1
  link_legacy_pattern 'mysql-connector-java-*.jar' 1 1 || return 1
  link_legacy_pattern 'flink-sql-connector-kafka-*.jar' 1 1 || return 1
  if [[ -d "$RAYFLOW_FLINK_LIB_SOURCE/custom" ]]; then
    while IFS= read -r -d '' jar; do
      local target="$RAYFLOW_RUNTIME_LIB_DIR/$(basename "$jar")"
      [[ ! -e "$target" ]] || { echo "Duplicate RayFlow runtime JAR filename: $(basename "$jar")" >&2; return 1; }
      ln -s "$jar" "$target" || return 1
    done < <(find "$RAYFLOW_FLINK_LIB_SOURCE/custom" -type f -name '*.jar' -print0)
  fi
  enable_s3_plugin
  echo "Using existing 1.3.6-compatible Flink JARs from $RAYFLOW_FLINK_LIB_SOURCE; publish the S3 runtime profile to complete migration."
}

validate_manifest_header() {
  local format version manifest_minimum extra
  IFS=$'\t' read -r format version expected manifest_minimum extra < "$WORK/manifest.tsv"
  [[ "$format" == rayflow-flink-runtime-v1 && ( "$version" == "$PROFILE_VERSION" || ( "$PROFILE" == flink-2.2.x && "$version" == 2.2.1 ) ) && "$expected" =~ ^[1-9][0-9]*$ && "$expected" -le 100 && -z "$extra" ]] || return 1
  if [[ -n "$manifest_minimum" ]]; then
    [[ "$manifest_minimum" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$manifest_minimum" == "$PROFILE_LINE".* ]] || return 1
    version_is_at_least "$FLINK_RUNTIME_VERSION" "$manifest_minimum" || { echo "Published dependencies require Flink >= $manifest_minimum" >&2; return 1; }
  fi
}

verify_installed_bundle() {
  [[ -f "$RAYFLOW_RUNTIME_LIB_DIR/.manifest.tsv" ]] && cmp -s "$WORK/manifest.tsv" "$RAYFLOW_RUNTIME_LIB_DIR/.manifest.tsv" || return 1
  local checksum filename key extra actual count=0
  local seen='|'
  while IFS=$'\t' read -r checksum filename key extra; do
    [[ "$checksum" =~ ^[a-f0-9]{64}$ && "$filename" =~ ^[a-zA-Z0-9._+-]+\.jar$ && "$filename" != *..* && -z "$extra" ]] || return 1
    [[ ( "$key" == "flink-runtime/$PROFILE/$checksum/$filename" || ( "$PROFILE" == flink-2.2.x && "$key" == "flink-runtime/flink-2.2.1/$checksum/$filename" ) ) && "$seen" != *"|$filename|"* && -f "$RAYFLOW_RUNTIME_LIB_DIR/$filename" ]] || return 1
    seen="${seen}${filename}|"
    actual="$(sha256sum "$RAYFLOW_RUNTIME_LIB_DIR/$filename" | awk '{print $1}')"
    [[ "$actual" == "$checksum" ]] || return 1
    count=$((count + 1))
  done < <(tail -n +2 "$WORK/manifest.tsv")
  [[ "$count" -eq "$expected" ]] || return 1
  local installed_count=0 installed
  for installed in "$RAYFLOW_RUNTIME_LIB_DIR"/*.jar; do
    [[ -e "$installed" ]] || continue
    installed_count=$((installed_count + 1))
  done
  [[ "$installed_count" -eq "$expected" ]]
}

fetch_manifest() {
  fetch "flink-runtime/$PROFILE/manifest.tsv" "$WORK/manifest.tsv" 65536 && return 0
  [[ "$PROFILE" == flink-2.2.x ]] && fetch "flink-runtime/flink-2.2.1/manifest.tsv" "$WORK/manifest.tsv" 65536
}

# Existing 1.3.6 containers see this bind-mounted script after a code update,
# but do not acquire the new Compose environment until explicitly recreated.
if [[ -z "$ENDPOINT" || -z "$BUCKET" || -z "$ACCESS" || -z "$SECRET" ]]; then
  if prepare_legacy_runtime; then
    [[ "${RAYFLOW_VALIDATE_ONLY:-0}" != "1" ]] || exit 0
    start_flink_processes
  fi
  echo 'Artifact S3 configuration is incomplete and no complete legacy JAR set is mounted.' >&2
  exit 1
fi
[[ "$PROFILE" =~ ^flink-[0-9]+\.[0-9]+\.x$ && "$BUCKET" =~ ^[a-zA-Z0-9._-]+$ && "$REGION" =~ ^[a-z0-9-]+$ ]] || { echo 'Invalid runtime profile or S3 configuration' >&2; exit 1; }
[[ "$ENDPOINT" == http://* || "$ENDPOINT" == https://* ]] || { echo 'Invalid S3 endpoint' >&2; exit 1; }
[[ "$ACCESS$SECRET" != *$'\n'* && "$ACCESS$SECRET" != *$'\r'* ]] || exit 1
# Credentials stay out of the command line and logs.
AUTH="${ACCESS}:${SECRET}"
AUTH="${AUTH//\\/\\\\}"
AUTH="${AUTH//\"/\\\"}"
printf 'user = "%s"\n' "$AUTH" > "$WORK/curl.conf"
unset AUTH ACCESS SECRET

echo "Loading published S3 dependency profile: $PROFILE"
cached_manifest=0
if ! fetch_manifest; then
  if [[ -f "$RAYFLOW_RUNTIME_LIB_DIR/.manifest.tsv" ]]; then
    cp "$RAYFLOW_RUNTIME_LIB_DIR/.manifest.tsv" "$WORK/manifest.tsv"
    cached_manifest=1
    echo 'S3 manifest unavailable; checking the last verified runtime bundle.'
  elif prepare_legacy_runtime; then
    [[ "${RAYFLOW_VALIDATE_ONLY:-0}" != "1" ]] || exit 0
    start_flink_processes
  else
    if [[ "${RAYFLOW_VALIDATE_ONLY:-0}" == "1" ]]; then exit 1; fi
    echo 'Dependencies not published and no complete legacy JAR set is mounted; waiting for S3 publication.'
    until fetch_manifest; do sleep 10; done
  fi
fi

if ! validate_manifest_header; then
  if [[ "$cached_manifest" == "1" ]]; then
    if prepare_legacy_runtime; then
      [[ "${RAYFLOW_VALIDATE_ONLY:-0}" != "1" ]] || exit 0
      start_flink_processes
    fi
    if [[ "${RAYFLOW_VALIDATE_ONLY:-0}" == "1" ]]; then exit 1; fi
    echo 'Cached runtime manifest is invalid and no complete legacy JAR set is mounted; waiting for S3 publication.'
    until fetch_manifest; do sleep 10; done
    cached_manifest=0
    validate_manifest_header || { echo 'Invalid dependency manifest header' >&2; exit 1; }
  else
    echo 'Invalid dependency manifest header' >&2
    exit 1
  fi
fi

mkdir -p "$(dirname "$RAYFLOW_RUNTIME_LIB_DIR")"
if [[ "$cached_manifest" == "1" ]] && ! verify_installed_bundle; then
  if prepare_legacy_runtime; then
    [[ "${RAYFLOW_VALIDATE_ONLY:-0}" != "1" ]] || exit 0
    start_flink_processes
  fi
  if [[ "${RAYFLOW_VALIDATE_ONLY:-0}" == "1" ]]; then exit 1; fi
  echo 'Cached dependencies failed verification and no complete legacy JAR set is mounted; waiting for S3 publication.'
  until fetch_manifest; do sleep 10; done
  validate_manifest_header || { echo 'Invalid dependency manifest header' >&2; exit 1; }
fi

if verify_installed_bundle; then
  count="$expected"
  echo "Reusing $count verified dependencies for $PROFILE"
else
  STAGE="$(mktemp -d "${RAYFLOW_RUNTIME_LIB_DIR}.install.XXXXXX")"
  count=0
  staged='|'
  while IFS=$'\t' read -r checksum filename key extra; do
    [[ "$checksum" =~ ^[a-f0-9]{64}$ && "$filename" =~ ^[a-zA-Z0-9._+-]+\.jar$ && "$filename" != *..* && -z "$extra" ]] || { echo 'Invalid dependency manifest entry' >&2; exit 1; }
    [[ ( "$key" == "flink-runtime/$PROFILE/$checksum/$filename" || ( "$PROFILE" == flink-2.2.x && "$key" == "flink-runtime/flink-2.2.1/$checksum/$filename" ) ) && "$staged" != *"|$filename|"* ]] || { echo 'Invalid or duplicate dependency object' >&2; exit 1; }
    staged="${staged}${filename}|"
    if [[ -f "$RAYFLOW_RUNTIME_LIB_DIR/$filename" ]] && [[ "$(sha256sum "$RAYFLOW_RUNTIME_LIB_DIR/$filename" | awk '{print $1}')" == "$checksum" ]]; then
      cp "$RAYFLOW_RUNTIME_LIB_DIR/$filename" "$STAGE/$filename"
    else
      fetch "$key" "$STAGE/$filename" 536870912
    fi
    actual="$(sha256sum "$STAGE/$filename" | awk '{print $1}')"
    [[ "$actual" == "$checksum" ]] || { echo "Checksum mismatch: $filename" >&2; exit 1; }
    count=$((count + 1))
  done < <(tail -n +2 "$WORK/manifest.tsv")
  [[ "$count" -eq "$expected" ]] || { echo 'Incomplete dependency manifest' >&2; exit 1; }
  cp "$WORK/manifest.tsv" "$STAGE/.manifest.tsv"
  # Installation is performed before starting any Flink process. Preserve the old
  # directory until the complete new profile is verified.
  backup="${RAYFLOW_RUNTIME_LIB_DIR}.previous"
  rm -rf "$backup"
  if [[ -e "$RAYFLOW_RUNTIME_LIB_DIR" ]]; then mv "$RAYFLOW_RUNTIME_LIB_DIR" "$backup"; fi
  if ! mv "$STAGE" "$RAYFLOW_RUNTIME_LIB_DIR"; then
    [[ ! -e "$backup" ]] || mv "$backup" "$RAYFLOW_RUNTIME_LIB_DIR"
    exit 1
  fi
  STAGE=""
  rm -rf "$backup"
  echo "Installed $count verified dependencies from S3 for $PROFILE"
fi

enable_s3_plugin
rm -rf "$WORK"
if [[ "${RAYFLOW_VALIDATE_ONLY:-0}" == "1" ]]; then exit 0; fi

start_flink_processes
