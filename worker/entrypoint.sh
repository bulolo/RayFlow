#!/bin/sh
set -e

normalize_buildkit_image() {
  IMAGE="$1"
  case "$IMAGE" in
    http://*) IMAGE="${IMAGE#http://}" ;;
    https://*) IMAGE="${IMAGE#https://}" ;;
  esac
  printf '%s' "$IMAGE"
}

buildkit_registry() {
  IMAGE="$(normalize_buildkit_image "$1")"
  REGISTRY="${IMAGE%%/*}"
  case "$REGISTRY" in
    *.*|*:*) printf '%s' "$REGISTRY" ;;
    *) printf '' ;;
  esac
}

buildkit_uses_http() {
  case "$1" in
    http://*) return 0 ;;
    *) return 1 ;;
  esac
}

# Start dockerd in background (DinD). The worker uses the local Unix socket;
# do not expose the unauthenticated Docker API on the Compose network.
if ! pgrep -x dockerd >/dev/null 2>&1; then
  rm -f /var/run/docker.sock /var/run/docker.pid
fi
if ! pgrep -x containerd >/dev/null 2>&1; then
  rm -rf /var/run/docker/containerd /run/docker/containerd
fi

DOCKERD_ARGS="--host=unix:///var/run/docker.sock"
if [ -n "${WORKER_BUILDKIT_IMAGE:-}" ] && buildkit_uses_http "$WORKER_BUILDKIT_IMAGE"; then
  BUILDKIT_REGISTRY="$(buildkit_registry "$WORKER_BUILDKIT_IMAGE")"
  if [ -n "$BUILDKIT_REGISTRY" ]; then
    DOCKERD_ARGS="$DOCKERD_ARGS --insecure-registry=$BUILDKIT_REGISTRY"
  fi
fi

TINI_SUBREAPER=1 dockerd-entrypoint.sh dockerd $DOCKERD_ARGS &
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

if [ "${WORKER_SSH_ENABLED:-false}" = "true" ]; then
  if [ -z "${WORKER_SSH_PASSWORD:-}" ]; then
    echo "[entrypoint] ERROR: WORKER_SSH_PASSWORD is required when worker SSH is enabled"
    exit 1
  fi
  ssh-keygen -A
  printf 'root:%s\n' "$WORKER_SSH_PASSWORD" | chpasswd
  sed -i 's/^#PasswordAuthentication.*/PasswordAuthentication yes/' /etc/ssh/sshd_config
  sed -i 's/^#PermitRootLogin.*/PermitRootLogin yes/' /etc/ssh/sshd_config
  /usr/sbin/sshd
  echo "[entrypoint] development-only SSH server started on the internal compose network"
fi

# Initialize a persistent buildx builder for reuse (best-effort).
# WORKER_BUILDKIT_IMAGE can point to an internal mirror of moby/buildkit:buildx-stable-1
# to avoid depending on Docker Hub when buildx boots BuildKit.
if [ -n "${WORKER_BUILDKIT_IMAGE:-}" ]; then
  NORMALIZED_BUILDKIT_IMAGE="$(normalize_buildkit_image "$WORKER_BUILDKIT_IMAGE")"
  BUILDER_HASH="$(printf '%s' "$NORMALIZED_BUILDKIT_IMAGE" | sha256sum | cut -c1-12)"
  BUILDER_NAME="rayflow-worker-${BUILDER_HASH}"
  docker buildx inspect "$BUILDER_NAME" >/dev/null 2>&1 || \
    docker buildx create --name "$BUILDER_NAME" --driver docker-container --driver-opt "image=${NORMALIZED_BUILDKIT_IMAGE}" --use 2>/dev/null || true
else
  docker buildx inspect rayflow-worker-builder >/dev/null 2>&1 || \
    docker buildx create --name rayflow-worker-builder --driver docker-container --use 2>/dev/null || true
fi

echo "[entrypoint] starting rayflow-worker HTTP server"
exec /app/worker
