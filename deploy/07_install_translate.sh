#!/usr/bin/env bash
# 可选组件：安装本地 NLLB 翻译（约 600 MB 模型 + Python 依赖）。
# 权重来自 mydubber-org/nllb-200-distilled-600M-ct2-int8，许可 CC-BY-NC-4.0（仅限非商业使用）。
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/00_config.sh"

require_volume
mkdir -p "$ROOT/translation" "$TEMP_DIR"
TARGET="$ROOT/translation/nllb"
VENV="$ROOT/translation/.venv"
REPO="${VOXCPM_NLLB_REPO:-mydubber-org/nllb-200-distilled-600M-ct2-int8}"
REV="${VOXCPM_NLLB_REV:-main}"
ENDPOINTS=()
[[ -n "${VOXCPM_HF_ENDPOINT:-}" ]] && ENDPOINTS+=("${VOXCPM_HF_ENDPOINT%/}")
ENDPOINTS+=("https://hf-mirror.com" "https://huggingface.co")

command -v python3 >/dev/null || fail "缺少 python3"
if [[ ! -x "$VENV/bin/python" ]]; then
    printf '创建 Python 虚拟环境：%s\n' "$VENV"
    python3 -m venv "$VENV"
fi
"$VENV/bin/python" -m pip install --quiet --upgrade pip
"$VENV/bin/python" -m pip install --quiet "ctranslate2>=4.0" sentencepiece py3langid

mkdir -p "$TARGET"
fetch() {
    local name="$1" sha="${2:-}" endpoint tmp
    local path="$TARGET/$name"
    if [[ -f "$path" ]]; then
        if [[ -z "$sha" ]] || printf '%s  %s\n' "$sha" "$path" | shasum -a 256 -c - >/dev/null 2>&1; then
            printf '已存在：%s\n' "$name"
            return
        fi
    fi
    tmp="$path.part"
    for endpoint in "${ENDPOINTS[@]}"; do
        if curl --fail --location --retry 3 --retry-delay 2 --connect-timeout 30 --continue-at - \
            --output "$tmp" "$endpoint/$REPO/resolve/$REV/$name"; then
            break
        fi
        printf '该源失败，尝试下一个…\n' >&2
    done
    [[ -s "$tmp" ]] || fail "下载失败：$name（已保留断点 $tmp）"
    if [[ -n "$sha" ]]; then
        printf '%s  %s\n' "$sha" "$tmp" | shasum -a 256 -c - >/dev/null || fail "校验失败：$name"
    fi
    mv "$tmp" "$path"
    printf '已就绪：%s\n' "$path"
}

fetch model.bin 2dd4860e679616ff223f46b7d8262d816996a7f25aea0adc39836131b1ef8558
fetch sentencepiece.bpe.model 14bb8dfb35c0ffdea7bc01e56cea38b9e3d5efcdcb9c251d6b40538e1aab555a
fetch shared_vocabulary.json
fetch config.json
fetch LICENSE
fetch README.md

printf '翻译组件安装完成。\n'
printf '启动时请使用该解释器（quick_start.sh 会自动检测）：%s\n' "$VENV/bin/python"
printf '提醒：NLLB 权重为 CC-BY-NC-4.0，仅限非商业使用。\n'
