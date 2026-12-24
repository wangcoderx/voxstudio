#!/usr/bin/env bash
# 命令行下载模型（网页里的“下载模型”按钮等价且更省事）。
# 可选：VOXCPM_MODEL_SOURCE=/path/to/models 从本地目录或 U 盘拷贝。
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/00_config.sh"

require_volume
mkdir -p "$MODELS" "$TEMP_DIR"
export TMPDIR="$TEMP_DIR/"
MODEL_SOURCE="${VOXCPM_MODEL_SOURCE:-}"
ENDPOINTS=()
[[ -n "${VOXCPM_HF_ENDPOINT:-}" ]] && ENDPOINTS+=("${VOXCPM_HF_ENDPOINT%/}")
ENDPOINTS+=("https://hf-mirror.com" "https://huggingface.co")

check_file() {
    local path="$1" bytes="$2" checksum="$3"
    [[ -f "$path" && "$(stat -f '%z' "$path")" == "$bytes" ]] || return 1
    printf '%s  %s\n' "$checksum" "$path" | shasum -a 256 -c - >/dev/null
}

download_model() {
    local name="$1" bytes="$2" checksum="$3"
    local target="$MODELS/$name"
    local partial="$target.part"

    if [[ -e "$target" ]]; then
        check_file "$target" "$bytes" "$checksum" ||
            fail "现有模型不完整或校验失败，请检查或移动该文件：$target"
        printf '模型已就绪：%s\n' "$target"
        return
    fi

    if [[ -n "$MODEL_SOURCE" ]]; then
        [[ -f "$MODEL_SOURCE/$name" ]] || fail "本地源缺少文件：$MODEL_SOURCE/$name"
        printf '从本地源复制：%s\n' "$MODEL_SOURCE/$name"
        if ! check_file "$MODEL_SOURCE/$name" "$bytes" "$checksum"; then
            fail "本地源文件校验失败：$MODEL_SOURCE/$name"
        fi
        rm -f "$partial"
        cp "$MODEL_SOURCE/$name" "$partial"
    else
        if [[ ! -f "$partial" || "$(stat -f '%z' "$partial")" -gt "$bytes" ]]; then
            rm -f "$partial"
        fi
        local ok="" endpoint
        for endpoint in "${ENDPOINTS[@]}"; do
            printf '下载 %s（%s）\n' "$name" "$endpoint"
            if curl --fail --location --retry 3 --retry-delay 2 --connect-timeout 30 \
                --continue-at - --output "$partial" \
                "$endpoint/$MODEL_REPO/resolve/$MODEL_REV/$name" &&
                [[ -f "$partial" && "$(stat -f '%z' "$partial")" == "$bytes" ]]; then
                ok=1
                break
            fi
            printf '该源失败，尝试下一个…\n' >&2
        done
        [[ -n "$ok" ]] || fail "下载失败，已保留断点：$partial"
    fi

    check_file "$partial" "$bytes" "$checksum" ||
        fail "校验失败，保留 .part；如需重新下载，请先移走：$partial"
    mv "$partial" "$target"
    printf '模型就绪：%s\n' "$target"
}

download_model "$BASE_NAME" 1727309920 \
    0113177abd11303503bf0b705e1613ec5f0a8508cc74a7dfd0f99312b962a962
download_model "$ACOUSTIC_NAME" 1825096352 \
    5bde898488ad635ff55d24da53543768fa33d5e5cdc538ce190e5ef831038e85

du -h "$BASE_MODEL" "$ACOUSTIC_MODEL"
