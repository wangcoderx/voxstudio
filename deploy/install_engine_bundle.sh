#!/usr/bin/env bash
# 安装预编译推理引擎到 $ROOT/engine/bin。
# 用法：bash install_engine_bundle.sh [tar.gz 本地路径或 URL]（默认从 GitHub Release 下载）
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/00_config.sh"

require_volume
mkdir -p "$ROOT/engine" "$TEMP_DIR"
SOURCE="${1:-$ENGINE_BUNDLE_URL}"
if [[ "$SOURCE" == http://* || "$SOURCE" == https://* ]]; then
    ARCHIVE="$TEMP_DIR/$ENGINE_BUNDLE_NAME"
    if [[ ! -s "$ARCHIVE" ]]; then
        printf '下载预编译引擎包：%s\n' "$SOURCE"
        curl --fail --location --retry 3 --retry-delay 2 --connect-timeout 30 \
            --continue-at - --output "$ARCHIVE" "$SOURCE" ||
            fail "引擎包下载失败，可手动下载后执行：bash install_engine_bundle.sh /path/to/$ENGINE_BUNDLE_NAME"
    fi
else
    ARCHIVE="$SOURCE"
fi
[[ -f "$ARCHIVE" ]] || fail "找不到引擎包：$ARCHIVE"

STAGE="$(mktemp -d "$TEMP_DIR/engine-install.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT
tar -xzf "$ARCHIVE" -C "$STAGE"
[[ -x "$STAGE/voxcpm2-engine/voxcpm2-cli" ]] || fail "引擎包结构异常：缺少 voxcpm2-cli"

rm -rf "$ENGINE_BIN.new"
mkdir -p "$ENGINE_BIN.new"
cp -a "$STAGE/voxcpm2-engine/." "$ENGINE_BIN.new/"
rm -rf "$ENGINE_BIN"
mv "$ENGINE_BIN.new" "$ENGINE_BIN"
xattr -dr com.apple.quarantine "$ENGINE_BIN" 2>/dev/null || true

BANNER="$("$ENGINE_BIN/voxcpm2-cli" 2>&1 || true)"
[[ "$BANNER" == *"VoxCPM2 CLI"* ]] ||
    fail "引擎无法运行，请确认使用 Apple Silicon 且系统版本受支持"
printf '引擎已安装：%s\n' "$ENGINE_BIN/voxcpm2-cli"
[[ -x "$ENGINE_BIN/live-worker" ]] && printf '实时朗读 worker：%s\n' "$ENGINE_BIN/live-worker"
