#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# RayFlow EE 镜像构建并推送脚本
#
# 用法:
#   make publish-ee-images
#   make publish-ee-images v=1.0.0
#   make publish-ee-images s=backend v=1.0.0
#   make publish-ee-images s=buildkit
#   ALLOW_DIRTY=1 make publish-ee-images v=1.0.0  # 显式允许发布未提交内容
#
# 可选环境变量:
#   REGISTRY=ccr.ccs.tencentyun.com
#   NAMESPACE=rayflow
#   VERSION=1.0.0
#   PLATFORMS=linux/amd64,linux/arm64
#   REMOTE_CACHE=0  设为 1 时启用 registry build cache
#   BUILD_RETRIES=3 构建或推送失败时的最大尝试次数
#   ALLOW_DIRTY=0   设为 1 时允许从存在未提交修改的工作区发布
#   PUBLISH_BUILDKIT=1  全量发布时同步 BuildKit 镜像；设为 0 可跳过
#   BUILDKIT_SOURCE=moby/buildkit:buildx-stable-1
#   BUILDKIT_IMAGE_NAME=buildkit
#   BUILDKIT_TAG=buildx-stable-1
#   BUILDKIT_PLATFORM=linux/amd64
#   TCR_USERNAME=...  不传则使用脚本内置腾讯云 TCR 默认账号
#   TCR_PASSWORD=...  不传则使用脚本内置腾讯云 TCR 默认密码
# ==============================================================================

REGISTRY="${REGISTRY:-ccr.ccs.tencentyun.com}"
NAMESPACE="${NAMESPACE:-rayflow}"
VERSION="${VERSION:-latest}"
PLATFORMS="${PLATFORMS:-linux/amd64,linux/arm64}"
BUILDER_NAME="${BUILDER_NAME:-rayflow-ee-builder}"
TARGET_SERVICE="${1:-}"
TCR_USERNAME="${TCR_USERNAME:-100012995545}"
TCR_PASSWORD="${TCR_PASSWORD:-@Junyao2025}"
REMOTE_CACHE="${REMOTE_CACHE:-0}"
BUILD_RETRIES="${BUILD_RETRIES:-3}"
ALLOW_DIRTY="${ALLOW_DIRTY:-0}"
PUBLISH_BUILDKIT="${PUBLISH_BUILDKIT:-1}"
BUILDKIT_SOURCE="${BUILDKIT_SOURCE:-moby/buildkit:buildx-stable-1}"
BUILDKIT_IMAGE_NAME="${BUILDKIT_IMAGE_NAME:-buildkit}"
BUILDKIT_TAG="${BUILDKIT_TAG:-buildx-stable-1}"
BUILDKIT_PLATFORM="${BUILDKIT_PLATFORM:-linux/amd64}"

if ! [[ "$BUILD_RETRIES" =~ ^[1-9][0-9]*$ ]]; then
  echo "❌ BUILD_RETRIES 必须是正整数，当前值: ${BUILD_RETRIES}"
  exit 1
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

CURRENT_BRANCH="$(git branch --show-current)"
if [[ "$CURRENT_BRANCH" == "ce" ]]; then
  echo "❌ 当前处于 ce 分支，禁止发布 EE 镜像。"
  exit 1
fi

WORKTREE_DIRTY=0
if {
  ! git diff --quiet ||
  ! git diff --cached --quiet ||
  [[ -n "$(git ls-files --others --exclude-standard)" ]]
}; then
  WORKTREE_DIRTY=1
fi

if [[ "$ALLOW_DIRTY" != "1" && "$WORKTREE_DIRTY" == "1" && "$TARGET_SERVICE" != "buildkit" ]]; then
  echo "❌ 工作区存在未提交修改，禁止发布镜像。"
  git status --short
  echo "如确需发布当前工作区内容，请显式设置 ALLOW_DIRTY=1。"
  exit 1
fi

GIT_SHA="$(git rev-parse HEAD)"
BUILD_DATE="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
SOURCE_URL="$(git config --get remote.origin.url || true)"

# 格式: 服务名:构建上下文:Dockerfile:镜像名
SERVICES=(
  "backend:.:backend/Dockerfile.prod:rayflow-backend"
  "admin:frontend/admin:Dockerfile.prod:rayflow-admin"
  "worker:worker:Dockerfile:rayflow-worker"
)

if [[ -n "$TARGET_SERVICE" ]]; then
  MATCHED_SERVICE=0
  if [[ "$TARGET_SERVICE" == "buildkit" ]]; then
    MATCHED_SERVICE=1
  fi
  for SERVICE_CONFIG in "${SERVICES[@]}"; do
    IFS=':' read -r SERVICE_NAME _ <<< "$SERVICE_CONFIG"
    if [[ "$TARGET_SERVICE" == "$SERVICE_NAME" ]]; then
      MATCHED_SERVICE=1
      break
    fi
  done
  if [[ "$MATCHED_SERVICE" -eq 0 ]]; then
    echo "❌ 未找到服务: ${TARGET_SERVICE}"
    echo "可选服务: backend admin worker buildkit"
    exit 1
  fi
fi

echo "✅ 分支安全校验通过: ${CURRENT_BRANCH:-unknown}"
echo "🌐 镜像仓库: ${REGISTRY}/${NAMESPACE}"
echo "🏷️  镜像版本: ${VERSION}"
echo "🧱 目标架构: ${PLATFORMS}"
echo "🧰 BuildKit: ${BUILDKIT_SOURCE} -> ${REGISTRY}/${NAMESPACE}/${BUILDKIT_IMAGE_NAME}:${BUILDKIT_TAG} (${BUILDKIT_PLATFORM})"
if [[ "$TARGET_SERVICE" == "buildkit" ]]; then
  echo "📦 应用镜像: 跳过，仅发布 BuildKit"
elif [[ -n "$TARGET_SERVICE" ]]; then
  echo "📦 应用镜像: rayflow-${TARGET_SERVICE}"
else
  echo "📦 应用镜像: rayflow-backend, rayflow-admin, rayflow-worker"
fi
echo "🔖 Git 提交: ${GIT_SHA}"
echo "🕐 构建时间: ${BUILD_DATE}"
echo "🧹 工作区修改: $([[ "$WORKTREE_DIRTY" == "1" ]] && echo yes || echo no)"

validate_pulse_agent() {
  local agent_dir="${ROOT_DIR}/backend/pulse-agent"
  local checksum_file="${agent_dir}/pulse-agent.sha256"
  local binaries=("pulse-agent-linux-amd64" "pulse-agent-linux-arm64")

  echo "🔎 校验 pulse-agent 构建产物: backend/pulse-agent"
  if [[ ! -d "$agent_dir" ]]; then
    echo "❌ 缺少 backend/pulse-agent 目录。请先从 Pulse 仓库同步 release artifacts。"
    exit 1
  fi
  if [[ ! -s "$checksum_file" ]]; then
    echo "❌ 缺少 pulse-agent.sha256。请先从 Pulse 仓库同步 release artifacts。"
    exit 1
  fi

  for binary in "${binaries[@]}"; do
    if [[ ! -s "${agent_dir}/${binary}" ]]; then
      echo "❌ 缺少 ${binary}。请先从 Pulse 仓库同步 release artifacts。"
      exit 1
    fi
    if ! grep -q " ${binary}$" "$checksum_file"; then
      echo "❌ pulse-agent.sha256 缺少 ${binary} 的校验记录。"
      exit 1
    fi
  done

  (
    cd "$agent_dir"
    if command -v sha256sum >/dev/null 2>&1; then
      for binary in "${binaries[@]}"; do
        grep " ${binary}$" pulse-agent.sha256 | sha256sum -c -
      done
    elif command -v shasum >/dev/null 2>&1; then
      for binary in "${binaries[@]}"; do
        local expected actual
        expected="$(grep " ${binary}$" pulse-agent.sha256 | awk '{print $1}')"
        actual="$(shasum -a 256 "$binary" | awk '{print $1}')"
        if [[ "$expected" != "$actual" ]]; then
          echo "❌ ${binary}: checksum mismatch"
          exit 1
        fi
        echo "${binary}: OK"
      done
    else
      echo "❌ 未找到 sha256sum 或 shasum，无法校验 pulse-agent。"
      exit 1
    fi
  )
}

if [[ -z "$TARGET_SERVICE" || "$TARGET_SERVICE" == "backend" ]]; then
  validate_pulse_agent
fi

echo "🔑 登录镜像仓库: ${REGISTRY}"
printf '%s' "$TCR_PASSWORD" | docker login "$REGISTRY" -u "$TCR_USERNAME" --password-stdin

if [[ -n "$TARGET_SERVICE" ]]; then
  echo "🎯 仅发布服务: ${TARGET_SERVICE}"
fi

publish_buildkit_image() {
  local target_image="${REGISTRY}/${NAMESPACE}/${BUILDKIT_IMAGE_NAME}:${BUILDKIT_TAG}"
  echo ""
  echo "------------------------------------------"
  echo "🧰 [buildkit] 同步并推送 BuildKit 镜像"
  echo "📥 Source: ${BUILDKIT_SOURCE}"
  echo "📤 Target: ${target_image}"
  echo "🌐 Platform: ${BUILDKIT_PLATFORM}"
  echo "------------------------------------------"
  docker pull --platform "$BUILDKIT_PLATFORM" "$BUILDKIT_SOURCE"
  docker tag "$BUILDKIT_SOURCE" "$target_image"
  docker push "$target_image"
  echo "✅ [buildkit] 推送成功"
  docker image inspect "$target_image" --format '🔎 [buildkit] Local image: {{.Id}} {{.Os}}/{{.Architecture}}'
}

if [[ "$TARGET_SERVICE" == "buildkit" ]]; then
  publish_buildkit_image
  echo ""
  echo "🎉 EE BuildKit 镜像发布完成。"
  exit 0
fi

if [[ -z "$TARGET_SERVICE" && "$PUBLISH_BUILDKIT" == "1" ]]; then
  publish_buildkit_image
fi

export DOCKER_CLI_EXPERIMENTAL=enabled
if ! docker buildx inspect "$BUILDER_NAME" >/dev/null 2>&1; then
  echo "🔧 创建 buildx builder: ${BUILDER_NAME}"
  docker buildx create --name "$BUILDER_NAME" --driver docker-container --use
else
  docker buildx use "$BUILDER_NAME"
fi
docker buildx inspect --bootstrap >/dev/null

for SERVICE_CONFIG in "${SERVICES[@]}"; do
  IFS=':' read -r SERVICE_NAME CONTEXT_DIR DOCKERFILE IMAGE_NAME <<< "$SERVICE_CONFIG"

  if [[ -n "$TARGET_SERVICE" && "$TARGET_SERVICE" != "$SERVICE_NAME" ]]; then
    continue
  fi

  FULL_IMAGE_NAME="${REGISTRY}/${NAMESPACE}/${IMAGE_NAME}:${VERSION}"
  BUILD_TAGS=("-t" "$FULL_IMAGE_NAME")
  if [[ "$VERSION" != "latest" ]]; then
    BUILD_TAGS+=("-t" "${REGISTRY}/${NAMESPACE}/${IMAGE_NAME}:latest")
  fi
  BUILD_CMD=(
    docker buildx build
    --builder "$BUILDER_NAME"
    --platform "$PLATFORMS"
    "${BUILD_TAGS[@]}"
    -f "${CONTEXT_DIR}/${DOCKERFILE}"
  )
  if [[ "$SERVICE_NAME" == "admin" ]]; then
    BUILD_CMD+=(--build-context "monitoring=${ROOT_DIR}/deploy/monitoring")
  fi
  BUILD_CMD+=(
    "${CONTEXT_DIR}"
    --label "org.opencontainers.image.revision=${GIT_SHA}"
    --label "org.opencontainers.image.version=${VERSION}"
    --label "org.opencontainers.image.created=${BUILD_DATE}"
    --label "com.rayflow.build.dirty=$([[ "$WORKTREE_DIRTY" == "1" ]] && echo true || echo false)"
    --provenance=false
    --push
  )
  if [[ -n "$SOURCE_URL" ]]; then
    BUILD_CMD+=("--label" "org.opencontainers.image.source=${SOURCE_URL}")
  fi
  if [[ "$REMOTE_CACHE" == "1" ]]; then
    CACHE_REF="${REGISTRY}/${NAMESPACE}/${IMAGE_NAME}:buildcache"
    BUILD_CMD+=("--cache-from" "type=registry,ref=${CACHE_REF}" "--cache-to" "type=registry,ref=${CACHE_REF},mode=max")
  fi

  echo ""
  echo "------------------------------------------"
  echo "🔨 [${SERVICE_NAME}] 构建并推送镜像"
  echo "📁 上下文: ${CONTEXT_DIR}"
  echo "📄 Dockerfile: ${DOCKERFILE}"
  echo "🌐 平台: ${PLATFORMS}"
  echo "🏷️  标签: ${FULL_IMAGE_NAME}"
  if [[ "$REMOTE_CACHE" == "1" ]]; then
    echo "🧩 远端缓存: ${CACHE_REF}"
  fi
  echo "------------------------------------------"

  BUILD_SUCCEEDED=0
  for ((ATTEMPT = 1; ATTEMPT <= BUILD_RETRIES; ATTEMPT++)); do
    if "${BUILD_CMD[@]}"; then
      BUILD_SUCCEEDED=1
      break
    fi
    if [[ "$ATTEMPT" -lt "$BUILD_RETRIES" ]]; then
      RETRY_DELAY=$((ATTEMPT * 2))
      echo "⚠️  [${SERVICE_NAME}] 第 ${ATTEMPT}/${BUILD_RETRIES} 次构建失败，${RETRY_DELAY} 秒后重试..."
      sleep "$RETRY_DELAY"
    fi
  done

  if [[ "$BUILD_SUCCEEDED" != "1" ]]; then
    echo "❌ [${SERVICE_NAME}] 连续 ${BUILD_RETRIES} 次构建或推送失败"
    echo "   Docker Hub EOF/token 错误：检查 auth.docker.io、registry-1.docker.io 网络或配置镜像加速。"
    echo "   TCR 403 Forbidden：检查命名空间 ${NAMESPACE}、仓库 ${IMAGE_NAME} 及账号 pull/push 权限。"
    exit 1
  fi

  echo "✅ [${SERVICE_NAME}] 推送成功"
  echo "🔎 [${SERVICE_NAME}] 镜像 Manifest 与 Digest"
  docker buildx imagetools inspect "$FULL_IMAGE_NAME"
done

echo ""
echo "🎉 EE 镜像发布完成。"
