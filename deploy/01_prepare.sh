#!/usr/bin/env bash
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/00_config.sh"

require_volume
[[ "$(uname -m)" == arm64 ]] || fail "请使用 Apple Silicon 原生终端"
xcode-select -p >/dev/null 2>&1 || fail "请先运行 xcode-select --install"
for tool in git cmake curl shasum ffmpeg ffprobe; do
    command -v "$tool" >/dev/null || fail "缺少 $tool，请安装对应工具"
done

printf '硬件：%s\n' "$(sysctl -n machdep.cpu.brand_string)"
printf '内存：%s GiB\n' "$(( $(sysctl -n hw.memsize) / 1024 / 1024 / 1024 ))"
df -h "$VOLUME"
available_kib="$(df -Pk "$VOLUME" | awk 'NR == 2 {print $4}')"
[[ "$available_kib" -ge 10485760 ]] || fail "外置卷建议至少预留 10 GiB"

mkdir -p "$ROOT/engine" "$MODELS" "$VOICE_DIR" "$OUTPUT_DIR" "$TEMP_DIR"
printf '部署目录：%s\n' "$ROOT"
printf '下一步：bash 02_fetch_engine.sh\n'
