#!/usr/bin/env bash
# 建立数据目录并检查运行所需工具；源码编译所需的 git/cmake/Xcode 仅在 02/04 步骤才需要。
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/00_config.sh"

[[ "$(uname -m)" == arm64 ]] || fail "请使用 Apple Silicon 原生终端"
for tool in curl shasum tar python3 ffmpeg ffprobe; do
    command -v "$tool" >/dev/null || fail "缺少 $tool"
done

printf '硬件：%s\n' "$(sysctl -n machdep.cpu.brand_string)"
printf '内存：%s GiB\n' "$(( $(sysctl -n hw.memsize) / 1024 / 1024 / 1024 ))"
printf '数据目录：%s\n' "$VOLUME"
df -h "$VOLUME" 2>/dev/null || true

mkdir -p "$ROOT/engine" "$MODELS" "$VOICE_DIR" "$OUTPUT_DIR" "$TEMP_DIR"
available_kib="$(df -Pk "$VOLUME" | awk 'NR == 2 {print $4}')"
[[ "$available_kib" -ge 5242880 ]] ||
    fail "建议至少预留 5 GiB（模型 3.55 GB + 运行余量）；当前可用空间不足"

printf '部署目录：%s\n' "$ROOT"
printf '下一步：运行 bash quick_start.sh（推荐，自动安装预编译引擎并在网页下载模型）\n'
