#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ENV_FILE:-$ROOT_DIR/backend/.env}"
RUNTIME_MANIFEST="$ROOT_DIR/backend/rayflow-server/src/main/resources/flink-runtime-manifest.properties"

if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

MANIFEST_FLINK_VERSION="$(awk -F= '$1 == "flink.version" { print substr($0, length($1) + 2); exit }' "$RUNTIME_MANIFEST")"
RAYFLOW_FLINK_VERSION="${RAYFLOW_FLINK_VERSION:-${RAYFLOW_BUILTIN_FLINK_VERSION:-$MANIFEST_FLINK_VERSION}}"
SOURCE_IMAGE="${SOURCE_IMAGE:-flink:${RAYFLOW_FLINK_VERSION}}"
TARGET_IMAGE="${TARGET_IMAGE:-${RAYFLOW_BUILTIN_FLINK_IMAGE:-}}"
PLATFORM="${PLATFORM:-linux/amd64}"

if [[ -z "$TARGET_IMAGE" ]]; then
  echo "[mirror-flink-base-image] TARGET_IMAGE is empty. Set TARGET_IMAGE or RAYFLOW_BUILTIN_FLINK_IMAGE." >&2
  exit 1
fi

if ! command -v docker >/dev/null 2>&1; then
  echo "[mirror-flink-base-image] docker is required." >&2
  exit 1
fi

target_without_tag="${TARGET_IMAGE%:*}"
registry_authority="${target_without_tag%%/*}"

echo "[mirror-flink-base-image] source: ${SOURCE_IMAGE}"
echo "[mirror-flink-base-image] target: ${TARGET_IMAGE}"
echo "[mirror-flink-base-image] platform: ${PLATFORM}"

if [[ -n "${REGISTRY_USERNAME:-}" && -n "${REGISTRY_PASSWORD:-}" ]]; then
  echo "[mirror-flink-base-image] docker login ${registry_authority}"
  printf '%s' "$REGISTRY_PASSWORD" | docker login "$registry_authority" -u "$REGISTRY_USERNAME" --password-stdin
fi

source_arch="$(docker image inspect "$SOURCE_IMAGE" --format '{{.Architecture}}' 2>/dev/null || true)"
expected_arch="${PLATFORM#linux/}"
expected_arch="${expected_arch%%/*}"

if [[ -z "$source_arch" || "$source_arch" != "$expected_arch" ]]; then
  if [[ -n "$source_arch" ]]; then
    echo "[mirror-flink-base-image] local source image arch=${source_arch}, expected=${expected_arch}; pulling ${PLATFORM}"
  else
    echo "[mirror-flink-base-image] local source image missing, pulling ${SOURCE_IMAGE}"
  fi
  docker pull --platform "$PLATFORM" "$SOURCE_IMAGE"
  source_arch="$(docker image inspect "$SOURCE_IMAGE" --format '{{.Architecture}}')"
fi

if [[ "$source_arch" != "$expected_arch" ]]; then
  echo "[mirror-flink-base-image] source image architecture mismatch after pull: got=${source_arch}, expected=${expected_arch}" >&2
  exit 1
fi

echo "[mirror-flink-base-image] tag ${SOURCE_IMAGE} -> ${TARGET_IMAGE}"
docker tag "$SOURCE_IMAGE" "$TARGET_IMAGE"

echo "[mirror-flink-base-image] push ${TARGET_IMAGE}"
docker push "$TARGET_IMAGE"

echo "[mirror-flink-base-image] done"
