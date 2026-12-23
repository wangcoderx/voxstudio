#!/usr/bin/env bash
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/00_config.sh"

require_ready
select_device
test_dir="$(mktemp -d "$OUTPUT_DIR/test.XXXXXXXX")"
cd "$ROOT"

generate_wav "$test_dir/zh.wav" -t "你好，欢迎使用本地语音合成系统。" --seed 42
generate_wav "$test_dir/en.wav" -t "Hello, welcome to our local speech synthesis system." --seed 42
generate_wav "$test_dir/vi.wav" -t "Xin chào, rất vui được gặp bạn." --seed 42
generate_wav "$test_dir/th.wav" -t "สวัสดีค่ะ ยินดีที่ได้รู้จัก" --seed 42

printf '四种语言的试听文件：%s\n' "$test_dir"
