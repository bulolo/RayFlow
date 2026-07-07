#!/bin/bash
# ============================================================
# RayFlow 开源同步发布工具
# 将 Codeup 上的 origin/main 分支同步推送到 GitHub/main
#
# Usage: ./scripts/publish_ce_github.sh [--dry-run]
#   --dry-run  预览变更，不推送
# ============================================================

set -eo pipefail

# ---- 配置 ----
SRC_BRANCH="ce"
GITHUB_REMOTE="github"
GITHUB_BRANCH="main"

DRY_RUN=false
if [ "${1:-}" = "--dry-run" ]; then
    DRY_RUN=true
    echo "[DRY RUN] 预览模式，不会物理推送。"
fi

echo "================================================"
# 使用 🐟 呼应 RayFlow 品牌特色
echo "  🐟 RayFlow 开源仓库同步工具"
echo "  origin/${SRC_BRANCH} (Codeup) → ${GITHUB_REMOTE}/${GITHUB_BRANCH} (GitHub)"
echo "================================================"

# ---- 前置检查 ----
if ! git remote | grep -q "^${GITHUB_REMOTE}$"; then
    echo "❌ ERROR: 远程源 '$GITHUB_REMOTE' 不存在。"
    echo "💡 请先关联 GitHub 公开开源库地址："
    echo "   git remote add $GITHUB_REMOTE git@github.com:bulolo/RayFlow.git"
    exit 1
fi

# 检查 origin/main 是否存在
if ! git rev-parse --verify "origin/${SRC_BRANCH}" >/dev/null 2>&1; then
    echo "❌ ERROR: origin/${SRC_BRANCH} 分支不存在。"
    echo "   请确认 Codeup 的最新分支已推送到本地或远端。"
    exit 1
fi

echo "[OK] 前置环境校验通过。"
echo ""

# ---- 获取最新状态 ----
echo "[1/3] 获取 Codeup 和 GitHub 仓库最新状态..."
git fetch "$GITHUB_REMOTE" 2>/dev/null || true
git fetch origin "$SRC_BRANCH" 2>/dev/null || true

# ---- 显示差异 ----
echo "[2/3] 变更摘要统计..."
echo ""

SRC_COMMIT=$(git rev-parse "origin/${SRC_BRANCH}")
echo "   origin/${SRC_BRANCH} (Codeup) 最新提交: $(git log -1 --format='%h %s' origin/${SRC_BRANCH})"

if git rev-parse --verify "${GITHUB_REMOTE}/${GITHUB_BRANCH}" >/dev/null 2>&1; then
    GITHUB_COMMIT=$(git rev-parse "${GITHUB_REMOTE}/${GITHUB_BRANCH}")
    echo "   github/main (GitHub) 当前提交: $(git log -1 --format='%h %s' ${GITHUB_REMOTE}/${GITHUB_BRANCH})"
    echo ""

    if [ "$SRC_COMMIT" = "$GITHUB_COMMIT" ]; then
        echo "   [INFO] Codeup 与 GitHub 代码已完全一致，无需进行推送同步。"
        exit 0
    fi

    echo "   准备同步推送的差异列表:"
    git diff --stat "${GITHUB_REMOTE}/${GITHUB_BRANCH}..origin/${SRC_BRANCH}" 2>/dev/null || echo "   (无法自动计算差异，可能分支历史不同)"
else
    echo "   github/main (GitHub): 暂不存在，将作为全新分支推入"
    echo ""
fi

echo ""

# ---- 推送 ----
echo "[3/3] 执行同步推送..."

if [ "$DRY_RUN" = "true" ]; then
    echo "[DRY RUN] 预览完毕，跳过推送操作。"
    echo "   实际推送指令: git push $GITHUB_REMOTE origin/${SRC_BRANCH}:refs/heads/${GITHUB_BRANCH}"
else
    echo "正在将 Codeup origin/${SRC_BRANCH} 推送到 GitHub ${GITHUB_REMOTE}/${GITHUB_BRANCH}..."
    echo ""
    read -p "❓ 确认同步推送此版本到 GitHub？(y/N): " CONFIRM
    if [ "$CONFIRM" = "y" ] || [ "$CONFIRM" = "Y" ]; then
        if ! git push "$GITHUB_REMOTE" "origin/${SRC_BRANCH}:refs/heads/${GITHUB_BRANCH}"; then
            echo ""
            echo "❌ 推送失败！"
            echo "原因可能是 GitHub 上存在本地尚未合并的外部 PR / 修改。"
            echo "💡 解决方法："
            echo "   1. 运行 git fetch $GITHUB_REMOTE $GITHUB_BRANCH"
            echo "   2. 检查差异并手动合并冲突"
            echo ""
            echo "❗ 如果您确认需要用 Codeup 代码强行覆盖 GitHub，请手动执行："
            echo "   git push $GITHUB_REMOTE origin/${SRC_BRANCH}:refs/heads/${GITHUB_BRANCH} --force"
            exit 1
        fi
        echo ""
        echo "✅ [OK] 已成功同步推送到 ${GITHUB_REMOTE}/${GITHUB_BRANCH}"
    else
        echo "[CANCELLED] 同步推送已被用户取消。"
    fi
fi

echo ""
echo "================================================"
echo "  同步运行完成！"
echo "================================================"
