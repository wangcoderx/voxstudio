#!/usr/bin/env bash
# 此文件由其他脚本加载，统一配置部署路径及锁定版本。
VOLUME="${VOXCPM_VOLUME:-$HOME/VoxCPM2Data}"
ROOT="$VOLUME/VoxCPM2"
ENGINE="$ROOT/engine/llama.cpp-omni"
BUILD="$ENGINE/build"
ENGINE_BIN="$ROOT/engine/bin"
MODELS="$ROOT/models"
VOICE_DIR="$ROOT/voices"
OUTPUT_DIR="$ROOT/outputs"
TEMP_DIR="$ROOT/tmp"
SNIPPET_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

ENGINE_URL="https://github.com/tc-mb/llama.cpp-omni.git"
ENGINE_REV="d999174973c6e35054779af91d7641c23f7dcfab"
MODEL_REPO="DennisHuang648/VoxCPM2-GGUF"
MODEL_REV="169f64d8b98bbaab1761e4ca3a83e6af653456cc"
BASE_NAME="VoxCPM2-BaseLM-Q8_0.gguf"
ACOUSTIC_NAME="VoxCPM2-Acoustic-F16.gguf"
BASE_MODEL="$MODELS/$BASE_NAME"
ACOUSTIC_MODEL="$MODELS/$ACOUSTIC_NAME"
if [[ -x "$ENGINE_BIN/voxcpm2-cli" ]]; then
    CLI="$ENGINE_BIN/voxcpm2-cli"
else
    CLI="$BUILD/bin/voxcpm2-cli"
fi
ENGINE_BUNDLE_NAME="voxcpm2-engine-${ENGINE_REV:0:8}-macos-arm64.tar.gz"
ENGINE_BUNDLE_URL="${VOXCPM_ENGINE_BUNDLE_URL:-https://github.com/wangcoderx/voxstudio/releases/download/v0.2.0/$ENGINE_BUNDLE_NAME}"

fail() {
    printf '错误：%s\n' "$*" >&2
    exit 1
}

require_volume() {
    [[ -d "$VOLUME" && -w "$VOLUME" ]] || {
        mkdir -p "$VOLUME" 2>/dev/null || true
        [[ -d "$VOLUME" && -w "$VOLUME" ]] ||
            fail "数据目录不可写：$VOLUME（可设置 VOXCPM_VOLUME 指向有空间的磁盘）"
    }
}

require_ready() {
    require_volume
    [[ -x "$CLI" ]] ||
        fail "缺少推理引擎，请先运行 deploy/quick_start.sh（或 deploy/install_engine_bundle.sh）"
    [[ -s "$BASE_MODEL" && -s "$ACOUSTIC_MODEL" ]] ||
        fail "缺少 VoxCPM2 模型，请在网页点击“下载模型”或执行 03_download_models.sh"
    [[ -d "$TEMP_DIR" && -d "$OUTPUT_DIR" ]] || fail "请先执行 deploy/quick_start.sh 或 01_prepare.sh"
    command -v ffprobe >/dev/null || fail "缺少 ffprobe，请先安装 FFmpeg：brew install ffmpeg"
    export TMPDIR="$TEMP_DIR/"
}

# 默认使用 Metal，也可以通过 VOXCPM_DEVICE=cpu 切换。
select_device() {
    case "${VOXCPM_DEVICE:-metal}" in
        metal) DEVICE_ARGS=(--n-gpu-layers -1) ;;
        cpu) DEVICE_ARGS=(--cpu) ;;
        *) fail "VOXCPM_DEVICE 仅支持 metal 或 cpu" ;;
    esac
}

generate_wav() {
    local output_path="$1"
    local sample_rate channels duration
    shift
    "$CLI" "${DEVICE_ARGS[@]}" "$@" -o "$output_path" "$BASE_MODEL" "$ACOUSTIC_MODEL"
    [[ -s "$output_path" ]] || fail "未生成 WAV：$output_path"
    sample_rate="$(ffprobe -v error -select_streams a:0 -show_entries stream=sample_rate -of default=nw=1:nk=1 "$output_path")"
    channels="$(ffprobe -v error -select_streams a:0 -show_entries stream=channels -of default=nw=1:nk=1 "$output_path")"
    duration="$(ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 "$output_path")"
    [[ "$sample_rate" == 48000 && "$channels" == 1 ]] || fail "输出规格异常：$sample_rate Hz / $channels 声道"
    awk -v duration="$duration" 'BEGIN { exit !(duration + 0 > 0) }' ||
        fail "输出时长异常：$duration"
    printf '生成成功：%s（%s Hz, %s 秒）\n' "$output_path" "$sample_rate" "$duration"
}
