#!/usr/bin/env bash
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/00_config.sh"

require_volume
[[ -d "$MODELS" && -d "$TEMP_DIR" ]] || fail "请先执行 01_prepare.sh"
export TMPDIR="$TEMP_DIR/"
MODEL_ENDPOINT="${VOXCPM_HF_ENDPOINT:-https://huggingface.co}"

check_file() {
    local path="$1" bytes="$2" checksum="$3"
    [[ -f "$path" && "$(stat -f '%z' "$path")" == "$bytes" ]] || return 1
    printf '%s  %s\n' "$checksum" "$path" | shasum -a 256 -c -
}

download_model() {
    local name="$1" bytes="$2" checksum="$3"
    local target="$MODELS/$name"
    local partial="$target.part"

    if [[ -e "$target" ]]; then
        check_file "$target" "$bytes" "$checksum" ||
            fail "现有模型不完整或校验失败，请检查或移动该文件：$target"
        return
    fi

    # 已完整下载的临时文件可直接校验并恢复，部分下载则断点续传。
    if [[ ! -f "$partial" || "$(stat -f '%z' "$partial")" != "$bytes" ]]; then
        curl --fail --location --retry 3 --retry-delay 2 --connect-timeout 30 \
            --continue-at - --output "$partial" \
            "$MODEL_ENDPOINT/$MODEL_REPO/resolve/$MODEL_REV/$name"
    fi
    check_file "$partial" "$bytes" "$checksum" ||
        fail "下载校验失败，保留 .part；如需重新下载，请先移走该临时文件：$partial"
    mv "$partial" "$target"
    printf '模型就绪：%s\n' "$target"
}

download_model "$BASE_NAME" 1727309920 \
    0113177abd11303503bf0b705e1613ec5f0a8508cc74a7dfd0f99312b962a962
download_model "$ACOUSTIC_NAME" 1825096352 \
    5bde898488ad635ff55d24da53543768fa33d5e5cdc538ce190e5ef831038e85

du -h "$BASE_MODEL" "$ACOUSTIC_MODEL"
