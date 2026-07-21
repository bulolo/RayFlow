#!/bin/sh
set -e

build_dockerd_args() {
  DOCKERD_ARGS="--host=unix:///var/run/docker.sock"

  add_insecure_registry() {
    REGISTRY="$1"
    if [ -z "$REGISTRY" ]; then
      return
    fi
    case " $DOCKERD_ARGS " in
      *" --insecure-registry=$REGISTRY "*) ;;
      *) DOCKERD_ARGS="$DOCKERD_ARGS --insecure-registry=$REGISTRY" ;;
    esac
  }

  if [ -n "${WORKER_BUILDKIT_IMAGE:-}" ]; then
    BUILDKIT_REGISTRY="${WORKER_BUILDKIT_IMAGE%%/*}"
    case "$BUILDKIT_REGISTRY" in
      *.*|*:*)
        add_insecure_registry "$BUILDKIT_REGISTRY"
        ;;
    esac
  fi

  printf '%s' "$DOCKERD_ARGS"
}

# Start dockerd in background (DinD). The worker uses the local Unix socket;
# do not expose the unauthenticated Docker API on the Compose network.
TINI_SUBREAPER=1 dockerd-entrypoint.sh dockerd $(build_dockerd_args) &
DOCKERD_PID=$!

echo "[entrypoint] waiting for dockerd to be ready..."
RETRIES=30
until docker info >/dev/null 2>&1; do
  sleep 1
  RETRIES=$((RETRIES - 1))
  if [ "$RETRIES" -le 0 ]; then
    echo "[entrypoint] ERROR: dockerd did not start in time"
    exit 1
  fi
done
echo "[entrypoint] dockerd is ready"

# Initialize a persistent buildx builder for reuse (best-effort).
# WORKER_BUILDKIT_IMAGE can point to an internal mirror of moby/buildkit:buildx-stable-1
# to avoid depending on Docker Hub when buildx boots BuildKit.
if [ -n "${WORKER_BUILDKIT_IMAGE:-}" ]; then
  BUILDER_HASH="$(printf '%s' "$WORKER_BUILDKIT_IMAGE" | sha256sum | cut -c1-12)"
  BUILDER_NAME="rayflow-worker-${BUILDER_HASH}"
  docker buildx inspect "$BUILDER_NAME" >/dev/null 2>&1 || \
    docker buildx create --name "$BUILDER_NAME" --driver docker-container --driver-opt "image=${WORKER_BUILDKIT_IMAGE}" --use 2>/dev/null || true
else
  docker buildx inspect rayflow-worker-builder >/dev/null 2>&1 || \
    docker buildx create --name rayflow-worker-builder --driver docker-container --use 2>/dev/null || true
fi

echo "[entrypoint] starting rayflow-worker HTTP server"
exec /app/worker
