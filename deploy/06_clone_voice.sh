#!/usr/bin/env bash
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/00_config.sh"

if [[ "$#" -lt 2 || "$#" -gt 3 ]]; then
    printf '用法：bash 06_clone_voice.sh 参考音频 "目标语言文本" ["参考音频原文"]\n' >&2
    exit 2
fi

require_ready
select_device
command -v ffmpeg >/dev/null || fail "缺少 ffmpeg"
reference="$1"
text="$2"
transcript="${3:-}"
[[ -f "$reference" ]] || fail "找不到参考音频：$reference"
[[ -n "$text" ]] || fail "目标文本不能为空"

# 每次生成都有独立目录，避免覆盖已有成品。
run_dir="$(mktemp -d "$OUTPUT_DIR/clone.XXXXXXXX")"
reference_wav="$run_dir/reference-16k.wav"
ffmpeg -nostdin -hide_banner -loglevel error -i "$reference" \
    -vn -ac 1 -ar 16000 -c:a pcm_s16le "$reference_wav"
printf '%s\n' "$text" > "$run_dir/text.txt"

clone_args=(-r "$reference_wav")
if [[ -n "$transcript" ]]; then
    printf '%s\n' "$transcript" > "$run_dir/reference.txt"
    clone_args=(--prompt-wav "$reference_wav" --prompt-text "$transcript")
fi

cd "$ROOT"
generate_wav "$run_dir/result.wav" -t "$text" "${clone_args[@]}" --seed 42
