#!/bin/bash
# ==============================================================================
# 🐟 RayFlow Community Edition (CE) 自动同步引擎
# ==============================================================================
# 描述: 从 Enterprise Edition (EE) 提取并构建纯净的 CE 开源版本。
#      支持分支切换、代码覆盖、私有脚本清理、Makefile 裁剪及自动提交。
# 场景: 仅在 ee 分支运行，用于同步下游 ce 开源版本。
# ==============================================================================

set -eo pipefail

# ------------------------------------------------------------------------------
# 1. 核心常量与色彩定义
# ------------------------------------------------------------------------------
SOURCE_BRANCH="ee"
CE_BRANCH="ce"
ORIGIN_REMOTE="origin"

BOLD="\033[1m"
RED="\033[31m"
GREEN="\033[32m"
YELLOW="\033[33m"
BLUE="\033[34m"
CYAN="\033[36m"
NC="\033[0m"

# ------------------------------------------------------------------------------
# 2. 辅助函数
# ------------------------------------------------------------------------------
sedi() {
    if [[ "$(uname -s)" == "Darwin" ]]; then
        sed -i '' "$@"
    else
        sed -i "$@"
    fi
}

log_info()    { echo -e "${BLUE}[INFO]${NC} $1"; }
log_success() { echo -e "${GREEN}[OK]${NC} $1"; }
log_warn()    { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error()   { echo -e "${RED}[ERROR]${NC} $1"; exit 1; }

# 故障恢复机制
cleanup() {
    local EXIT_CODE=$?
    if [[ "$EXIT_CODE" != "0" && "$(git branch --show-current)" != "$SOURCE_BRANCH" ]]; then
        log_warn "同步脚本异常退出，正在尝试切回主开发分支 $SOURCE_BRANCH ..."
        git checkout "$SOURCE_BRANCH"
    fi
}
trap cleanup EXIT

section_title() {
    echo -e "\n${BOLD}${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo -e " ${BOLD}$1${NC}"
    echo -e "${BOLD}${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
}

section_title "🐟 RayFlow CE 同步工具 ($SOURCE_BRANCH → $CE_BRANCH)"

# ------------------------------------------------------------------------------
# 3. 前置环境检查
# ------------------------------------------------------------------------------
log_info "正在验证运行环境与 Git 分支状态..."

[[ ! -f "Makefile" || ! -d "frontend" ]] && log_error "请在项目根目录下运行此脚本。"

# 检查 Git 状态 (排除 Makefile 和脚本自身的修改)
if [[ -n "$(git status --porcelain | grep -vE 'Makefile|scripts/sync_ce.sh|scripts/publish_ce_github.sh')" ]]; then
    git status --short
    log_error "本地工作区不干净，请先提交或暂存您的修改再运行同步。"
fi

# 确保在开发分支 ee
CURRENT_BRANCH=$(git branch --show-current)
if [[ "$CURRENT_BRANCH" != "$SOURCE_BRANCH" ]]; then
    log_error "当前处于 '$CURRENT_BRANCH' 分支。同步引擎限制只能在 '$SOURCE_BRANCH' 分支下运行！"
fi

log_success "前置环境检查通过。"

# ------------------------------------------------------------------------------
# 4. 准备 CE 分支并全量覆盖
# ------------------------------------------------------------------------------
section_title "Step 1: 准备本地 $CE_BRANCH 分支"

if git show-ref --verify --quiet "refs/heads/$CE_BRANCH"; then
    git checkout "$CE_BRANCH"
    log_info "已切换到本地已存在的 $CE_BRANCH 分支"
    if git fetch "$ORIGIN_REMOTE" "$CE_BRANCH" >/dev/null 2>&1; then
        git reset --hard "$ORIGIN_REMOTE/$CE_BRANCH" >/dev/null 2>&1 \
            && log_info "已成功与远程 $ORIGIN_REMOTE/$CE_BRANCH 同步最新版本" \
            || log_warn "reset 失败，将以本地覆盖为准。"
    else
        log_warn "拉取远程 $CE_BRANCH 失败，将以本地代码覆盖为准。"
    fi
elif git ls-remote --exit-code --heads "$ORIGIN_REMOTE" "$CE_BRANCH" > /dev/null 2>&1; then
    git checkout -b "$CE_BRANCH" "$ORIGIN_REMOTE/$CE_BRANCH"
    log_info "已基于远程 $ORIGIN_REMOTE 创建并切入 $CE_BRANCH"
else
    git checkout --orphan "$CE_BRANCH"
    log_info "已创建全新的孤立开源分支 $CE_BRANCH"
fi

# 使用 ee 分支的代码进行全量强行覆盖
log_info "正在使用 $SOURCE_BRANCH 的最新代码状态覆盖工作区..."
git rm -rf . >/dev/null 2>&1 || true
git restore --source="$SOURCE_BRANCH" --staged --worktree .
log_success "代码覆盖完成。"

# ------------------------------------------------------------------------------
# 5. 私有工具清理
# ------------------------------------------------------------------------------
section_title "Step 2: 彻底清除开源版本 (CE) 专属私有脚本"

PURGE_FILES=(
    "scripts/sync_ce.sh"
    "scripts/mint_license.py"
    "scripts/publish_ce_github.sh"
    "scripts/publish_ee_images.sh"
    "scripts/migrate_streampark_jobs.py"
    "scripts/setup-dev.sql"
    "frontend/website"
    "ee"
    "backend/rayflow-server/src/main/resources/ee"
    "backend/rayflow-server/src/test/java/com/rayflow/server/service/EditionServiceTest.java"
    "deploy/docker/flink/custom-lib/rayflow"
)

for file in "${PURGE_FILES[@]}"; do
    if [[ -d "$file" ]]; then
        rm -rf "$file"
        log_info "  - [🗑️ 删除私有目录] $file"
    elif [[ -f "$file" ]]; then
        rm -f "$file"
        log_info "  - [🗑️ 删除私有脚本] $file"
    fi
done

log_success "私有脚本清理完毕。"

# ------------------------------------------------------------------------------
# 6. Makefile 商业裁剪
# ------------------------------------------------------------------------------
section_title "Step 3: 自动裁剪 Makefile 中的商业发布选项"

if [[ -f "Makefile" ]]; then
    # 移除 ee-only 围栏包裹的代码块
    log_info "正在裁剪 Makefile 中的 ee-only 专属逻辑围栏..."
    sedi '/# ee-only:start/,/# ee-only:end/d' Makefile
    
    # 清理 .PHONY 中的商业与授权 targets 声明。逐个处理可避免同一行相邻 target 被跳过。
    for target in mint-license dev-license prod-license sync-ce publish-ce-github publish-ee-images; do
        sedi -E "s/[[:space:]]+$target([[:space:]]|\\\\|\\\\r)/\\1/g" Makefile
    done
    
    # 格式化 Makefile
    sedi -E '/^[[:space:]]+\\$/d' Makefile
    sedi -E 's/[[:space:]]+\\$/ \\/g' Makefile
    log_success "Makefile 裁剪完成。"
fi

# ------------------------------------------------------------------------------
# 7. 版本授权配置裁剪
# ------------------------------------------------------------------------------
section_title "Step 4: 锁定 Community Edition 配置"

log_info "正在清理企业版授权环境变量..."
for env_path in backend/.env.example deploy/.env; do
    if [[ -f "$env_path" ]]; then
        if grep -q "^RAYFLOW_EDITION=" "$env_path"; then
            sedi 's/^RAYFLOW_EDITION=.*/RAYFLOW_EDITION=community/g' "$env_path"
        else
            sedi '/^SPRING_PROFILES_ACTIVE=/a\
RAYFLOW_EDITION=community' "$env_path"
        fi
        if grep -q "^RAYFLOW_LICENSE_KEY=" "$env_path"; then
            sedi 's/^RAYFLOW_LICENSE_KEY=.*/RAYFLOW_LICENSE_KEY=/g' "$env_path"
        else
            sedi '/^RAYFLOW_EDITION=/a\
RAYFLOW_LICENSE_KEY=' "$env_path"
        fi
        log_info "  - [⚙️  锁定] $env_path"
    fi
done
log_success "Community Edition 配置已锁定。"

# ------------------------------------------------------------------------------
# 8. 授权材料残留审计
# ------------------------------------------------------------------------------
section_title "Step 5: 授权材料残留审计"

FORBIDDEN_PATHS=(
    "ee"
    "scripts/mint_license.py"
    "backend/rayflow-server/src/main/resources/ee"
)

for file in "${FORBIDDEN_PATHS[@]}"; do
    if [[ -e "$file" ]]; then
        log_error "CE 分支仍残留授权材料或签发工具: $file"
    fi
done

if grep -R "license-private.pem" . \
    --exclude-dir=.git \
    --exclude-dir=node_modules \
    --exclude-dir=target \
    --exclude='sync_ce.sh' >/dev/null 2>&1; then
    log_error "CE 分支仍残留 license 私钥引用。"
fi

if grep -R "BEGIN PUBLIC KEY" backend/rayflow-server/src/main/resources \
    --exclude-dir=target >/dev/null 2>&1; then
    log_error "CE 分支仍残留 license 公钥资源。"
fi

log_success "授权材料残留审计通过。"

# ------------------------------------------------------------------------------
# 9. 提交并推送到 Codeup 开源缓冲分支
# ------------------------------------------------------------------------------
section_title "Step 6: 提交并推送到 Codeup 开源缓冲分支"

git add -A

PREV_SOURCE_HEAD=$(git log -1 --pretty=format:"%B" | awk '
    /^Source-Head:/ {
        getline
        if (match($0, /[0-9a-f]{7,40}/)) {
            print substr($0, RSTART, RLENGTH)
        }
        exit
    }
')
PREV_SYNC_TIME=$(git show -s --format=%cI HEAD 2>/dev/null || true)
SOURCE_HEAD_LINE="$(git log -1 --pretty=format:'%h %s' "$SOURCE_BRANCH")"

if [[ -n "$PREV_SOURCE_HEAD" ]] && git cat-file -e "$PREV_SOURCE_HEAD^{commit}" 2>/dev/null; then
    CHANGES=$(git log "$PREV_SOURCE_HEAD..$SOURCE_BRANCH" --pretty=format:"- %h %s")
elif [[ -n "$PREV_SYNC_TIME" ]]; then
    CHANGES=$(git log "$SOURCE_BRANCH" --since="$PREV_SYNC_TIME" --pretty=format:"- %h %s")
else
    CHANGES=$(git log -1 --pretty=format:"- %h %s" "$SOURCE_BRANCH")
fi

[[ -z "$CHANGES" ]] && CHANGES=$(git log -1 --pretty=format:"- %h %s" "$SOURCE_BRANCH")

COMMIT_MSG="chore: release community edition (CE) sync from $SOURCE_BRANCH

Source-Head:
$SOURCE_HEAD_LINE

Upstream:
$CHANGES"

if git diff-index --quiet HEAD --; then
    log_info "没有发现任何与上一次 CE 分支的实质变更差异，跳过提交。"
else
    git commit -m "$COMMIT_MSG"
    log_success "同步提交已生成。"
fi

log_info "正在推送 $CE_BRANCH 分支到阿里云 Codeup 远程源..."
git push "$ORIGIN_REMOTE" "$CE_BRANCH"
log_success "推送成功！远程缓冲已建立。"

# ------------------------------------------------------------------------------
# 10. 安全切回 ee 分支
# ------------------------------------------------------------------------------
git checkout "$SOURCE_BRANCH"
log_success "已安全切换回开发分支 '$SOURCE_BRANCH'。"

echo -e "\n${BOLD}${GREEN}===============================================${NC}"
echo -e "  🐟 RayFlow CE 同步流已成功运行完毕！"
echo -e "  提示: 下一步可安全执行 'make publish-ce-github' 同步至 GitHub！"
echo -e "${BOLD}${GREEN}===============================================${NC}\n"
