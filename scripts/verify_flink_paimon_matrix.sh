#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

cd "$ROOT_DIR"

echo "🔎 [Flink/Paimon] 使用统一运行时清单验证完整下载链路"
WRITE_ENV=0 \
FORCE=1 \
CLEAN_STALE=1 \
SETUP_FLINK_PAIMON_INTERACTIVE=0 \
RAYFLOW_FLINK_LIB_DIR="$TMP_DIR" \
bash scripts/setup_flink_paimon_libs.sh

echo "✅ [Flink/Paimon] 目标版本矩阵及全部 JAR 已验证"
