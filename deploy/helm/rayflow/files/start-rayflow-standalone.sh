#!/usr/bin/env bash
set -euo pipefail

# S3 is the sole artifact source. Files below are automatic container installation,
# never a host-mounted dependency directory. The running JVM is never hot-updated.
FLINK_HOME="${FLINK_HOME:-/opt/flink}"
RAYFLOW_RUNTIME_LIB_DIR="${RAYFLOW_RUNTIME_LIB_DIR:-$FLINK_HOME/lib/rayflow}"
PROFILE="${RAYFLOW_FLINK_DEPENDENCY_PROFILE:-flink-2.2.1}"
ENDPOINT="${RAYFLOW_ARTIFACT_S3_ENDPOINT:?Artifact S3 endpoint is required}"
BUCKET="${RAYFLOW_ARTIFACT_S3_BUCKET:?Artifact bucket is required}"
REGION="${RAYFLOW_ARTIFACT_S3_REGION:-us-east-1}"
ACCESS="${RAYFLOW_ARTIFACT_S3_ACCESS_KEY:?Artifact S3 access key is required}"
SECRET="${RAYFLOW_ARTIFACT_S3_SECRET_KEY:?Artifact S3 secret key is required}"
[[ "$PROFILE" =~ ^flink-[0-9]+\.[0-9]+\.[0-9]+$ && "$BUCKET" =~ ^[a-zA-Z0-9._-]+$ && "$REGION" =~ ^[a-z0-9-]+$ ]] || { echo 'Invalid runtime profile or S3 configuration' >&2; exit 1; }
[[ "$ENDPOINT" == http://* || "$ENDPOINT" == https://* ]] || { echo 'Invalid S3 endpoint' >&2; exit 1; }
[[ "$ACCESS$SECRET" != *$'\n'* && "$ACCESS$SECRET" != *$'\r'* ]] || exit 1
[[ -f "$FLINK_HOME/lib/flink-dist-${PROFILE#flink-}.jar" ]] || { echo 'Flink image version does not match dependency profile' >&2; exit 1; }

umask 077
WORK="$(mktemp -d)"
STAGE=""
cleanup() { rm -rf "$WORK"; [[ -z "$STAGE" ]] || rm -rf "$STAGE"; }
trap cleanup EXIT
trap 'exit 143' TERM
trap 'exit 130' INT
# Credentials stay out of the command line and logs.
AUTH="${ACCESS}:${SECRET}"
AUTH="${AUTH//\\/\\\\}"
AUTH="${AUTH//\"/\\\"}"
printf 'user = "%s"\n' "$AUTH" > "$WORK/curl.conf"
unset AUTH ACCESS SECRET

fetch() {
  local key="$1" target="$2" max_size="$3"
  curl --silent --show-error --fail --config "$WORK/curl.conf" \
    --aws-sigv4 "aws:amz:${REGION}:s3" --connect-timeout 10 --max-time 300 \
    --max-filesize "$max_size" --output "$target" "${ENDPOINT%/}/${BUCKET}/${key}"
}

MANIFEST_KEY="flink-runtime/$PROFILE/manifest.tsv"
echo "Waiting for published S3 dependency profile: $PROFILE"
until fetch "$MANIFEST_KEY" "$WORK/manifest.tsv" 65536; do
  if [[ "${RAYFLOW_VALIDATE_ONLY:-0}" == "1" ]]; then exit 1; fi
  echo 'Dependencies not published or S3 unavailable; platform UI remains independent.'
  sleep 10
done

IFS=$'\t' read -r format version expected extra < "$WORK/manifest.tsv"
[[ "$format" == rayflow-flink-runtime-v1 && "$version" == "${PROFILE#flink-}" && "$expected" =~ ^[1-9][0-9]*$ && "$expected" -le 100 && -z "$extra" ]] || { echo 'Invalid dependency manifest header' >&2; exit 1; }
mkdir -p "$(dirname "$RAYFLOW_RUNTIME_LIB_DIR")"
verify_installed_bundle() {
  [[ -f "$RAYFLOW_RUNTIME_LIB_DIR/.manifest.tsv" ]] && cmp -s "$WORK/manifest.tsv" "$RAYFLOW_RUNTIME_LIB_DIR/.manifest.tsv" || return 1
  local checksum filename key extra actual count=0
  local seen='|'
  while IFS=$'\t' read -r checksum filename key extra; do
    [[ "$checksum" =~ ^[a-f0-9]{64}$ && "$filename" =~ ^[a-zA-Z0-9._-]+\.jar$ && "$filename" != *..* && -z "$extra" ]] || return 1
    [[ "$key" == "flink-runtime/$PROFILE/$checksum/$filename" && "$seen" != *"|$filename|"* && -f "$RAYFLOW_RUNTIME_LIB_DIR/$filename" ]] || return 1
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

if verify_installed_bundle; then
  count="$expected"
  echo "Reusing $count verified dependencies for $PROFILE"
else
  STAGE="$(mktemp -d "${RAYFLOW_RUNTIME_LIB_DIR}.install.XXXXXX")"
  count=0
  staged='|'
  while IFS=$'\t' read -r checksum filename key extra; do
    [[ "$checksum" =~ ^[a-f0-9]{64}$ && "$filename" =~ ^[a-zA-Z0-9._-]+\.jar$ && "$filename" != *..* && -z "$extra" ]] || { echo 'Invalid dependency manifest entry' >&2; exit 1; }
    [[ "$key" == "flink-runtime/$PROFILE/$checksum/$filename" && "$staged" != *"|$filename|"* ]] || { echo 'Invalid or duplicate dependency object' >&2; exit 1; }
    staged="${staged}${filename}|"
    fetch "$key" "$STAGE/$filename" 536870912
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

s3_jar="$FLINK_HOME/opt/flink-s3-fs-hadoop-${PROFILE#flink-}.jar"
test -f "$s3_jar"
plugin_dir="$FLINK_HOME/plugins/s3-fs-hadoop"
mkdir -p "$plugin_dir"
ln -sfn "$s3_jar" "$plugin_dir/$(basename "$s3_jar")"
rm -rf "$WORK"
if [[ "${RAYFLOW_VALIDATE_ONLY:-0}" == "1" ]]; then exit 0; fi

"$FLINK_HOME/bin/jobmanager.sh" start-foreground &
jobmanager_pid=$!
"$FLINK_HOME/bin/taskmanager.sh" start-foreground &
taskmanager_pid=$!
"$FLINK_HOME/bin/sql-gateway.sh" start-foreground &
sql_gateway_pid=$!
trap 'kill "$jobmanager_pid" "$taskmanager_pid" "$sql_gateway_pid" 2>/dev/null || true' INT TERM
set +e
wait -n "$jobmanager_pid" "$taskmanager_pid" "$sql_gateway_pid"
status=$?
set -e
kill "$jobmanager_pid" "$taskmanager_pid" "$sql_gateway_pid" 2>/dev/null || true
wait "$jobmanager_pid" "$taskmanager_pid" "$sql_gateway_pid" 2>/dev/null || true
exit "$status"
