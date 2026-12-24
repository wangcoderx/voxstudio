#!/usr/bin/env bash
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/00_config.sh"

require_volume
command -v git >/dev/null || fail "从源码获取引擎需要 git：xcode-select --install"
[[ -d "$ROOT/engine" && -d "$TEMP_DIR" ]] || fail "请先执行 01_prepare.sh"
export TMPDIR="$TEMP_DIR/"

if [[ ! -d "$ENGINE/.git" ]]; then
    [[ ! -e "$ENGINE" ]] || fail "目标路径已存在，请确认：$ENGINE"
    git init "$ENGINE"
    git -C "$ENGINE" remote add origin "$ENGINE_URL"
fi
[[ "$(git -C "$ENGINE" remote get-url origin)" == "$ENGINE_URL" ]] ||
    fail "现有仓库 origin 与预定仓库不符"

if ! git -C "$ENGINE" cat-file -e "$ENGINE_REV^{commit}" 2>/dev/null; then
    git -C "$ENGINE" fetch --depth 1 origin "$ENGINE_REV"
fi
if [[ "$(git -C "$ENGINE" rev-parse HEAD 2>/dev/null || true)" != "$ENGINE_REV" ]]; then
    [[ -z "$(git -C "$ENGINE" status --porcelain)" ]] ||
        fail "仓库存在未提交修改，请先处理"
    git -C "$ENGINE" checkout --detach "$ENGINE_REV"
fi
printf '引擎版本：%s\n' "$(git -C "$ENGINE" rev-parse HEAD)"
