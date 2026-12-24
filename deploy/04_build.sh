#!/usr/bin/env bash
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/00_config.sh"

require_volume
xcode-select -p >/dev/null 2>&1 || fail "源码编译需要 Xcode Command Line Tools：xcode-select --install"
command -v cmake >/dev/null || fail "源码编译需要 cmake：brew install cmake"
[[ -d "$ENGINE/.git" && -d "$TEMP_DIR" ]] || fail "请先执行 02_fetch_engine.sh"
[[ "$(git -C "$ENGINE" rev-parse HEAD)" == "$ENGINE_REV" ]] ||
    fail "引擎版本不匹配，请检查 02_fetch_engine.sh"
export TMPDIR="$TEMP_DIR/"
JOBS="${VOXCPM_BUILD_JOBS:-4}"

cmake -S "$ENGINE" -B "$BUILD" \
    -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_OSX_ARCHITECTURES=arm64 \
    -DGGML_METAL=ON \
    -DGGML_METAL_EMBED_LIBRARY=ON \
    -DGGML_CUDA=OFF \
    -DENABLE_COREML=OFF \
    -DLLAMA_BUILD_TESTS=OFF \
    -DLLAMA_BUILD_EXAMPLES=OFF \
    -DLLAMA_BUILD_SERVER=OFF \
    -DLLAMA_BUILD_TOOLS=ON

cmake --build "$BUILD" --target voxcpm2-cli --parallel "$JOBS"
[[ -x "$CLI" ]] || fail "未找到编译产物：$CLI"
printf '编译完成：%s\n' "$CLI"
