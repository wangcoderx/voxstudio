#!/usr/bin/env bash
# 此文件由其他脚本加载，统一配置部署路径及锁定版本。
VOLUME="${VOXCPM_VOLUME:-/Volumes/VoxCPMData}"
ROOT="$VOLUME/VoxCPM2"
ENGINE="$ROOT/engine/llama.cpp-omni"
BUILD="$ENGINE/build"
MODELS="$ROOT/models"
VOICE_DIR="$ROOT/voices"
OUTPUT_DIR="$ROOT/outputs"
TEMP_DIR="$ROOT/tmp"

ENGINE_URL="https://github.com/tc-mb/llama.cpp-omni.git"
ENGINE_REV="d999174973c6e35054779af91d7641c23f7dcfab"
MODEL_REPO="DennisHuang648/VoxCPM2-GGUF"
MODEL_REV="169f64d8b98bbaab1761e4ca3a83e6af653456cc"
BASE_NAME="VoxCPM2-BaseLM-Q8_0.gguf"
ACOUSTIC_NAME="VoxCPM2-Acoustic-F16.gguf"
BASE_MODEL="$MODELS/$BASE_NAME"
ACOUSTIC_MODEL="$MODELS/$ACOUSTIC_NAME"
CLI="$BUILD/bin/voxcpm2-cli"

fail() {
    printf '错误：%s\n' "$*" >&2
    exit 1
}

require_volume() {
    local mount_point
    mount_point="$(/usr/sbin/diskutil info -plist "$VOLUME" 2>/dev/null |
        /usr/bin/plutil -extract MountPoint raw -o - - 2>/dev/null)" ||
        fail "外置卷未挂载：$VOLUME"
    [[ "$mount_point" == "$VOLUME" && -d "$VOLUME" && -w "$VOLUME" ]] ||
        fail "预期外置卷不可写或挂载点不一致：$VOLUME"
}

require_ready() {
    require_volume
    [[ -x "$CLI" ]] || fail "请先执行 04_build.sh"
    [[ -s "$BASE_MODEL" && -s "$ACOUSTIC_MODEL" ]] ||
        fail "请先执行 03_download_models.sh"
    [[ -d "$TEMP_DIR" && -d "$OUTPUT_DIR" ]] || fail "请先执行 01_prepare.sh"
    command -v ffprobe >/dev/null || fail "缺少 ffprobe，请检查 FFmpeg"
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
