#!/usr/bin/env bash
# 新用户一键启动：建目录 → 安装预编译引擎（约 6 MB）→ 启动 VoxStudio，
# 模型（3.55 GB）由网页里的“下载模型”按钮带进度、断点续传下载，下载完即可离线使用。
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/00_config.sh"

require_volume
[[ "$(uname -m)" == arm64 ]] || fail "请使用 Apple Silicon 原生终端"
for tool in curl shasum tar python3; do
    command -v "$tool" >/dev/null || fail "缺少 $tool（提示：macOS 可用 xcode-select --install 安装 python3）"
done
if ! command -v ffmpeg >/dev/null || ! command -v ffprobe >/dev/null; then
    if command -v brew >/dev/null; then
        printf '未找到 FFmpeg，尝试通过 Homebrew 安装…\n'
        brew install ffmpeg
    else
        fail "缺少 FFmpeg，请先安装：brew install ffmpeg"
    fi
fi

mkdir -p "$ROOT/engine" "$ROOT/deploy" "$MODELS" "$VOICE_DIR" "$OUTPUT_DIR" "$TEMP_DIR"
cp "$SNIPPET_DIR"/*.sh "$ROOT/deploy/" 2>/dev/null || true
chmod +x "$ROOT/deploy"/*.sh 2>/dev/null || true

if [[ ! -x "$CLI" ]]; then
    if [[ -n "${VOXCPM_ENGINE_BUNDLE:-}" ]]; then
        bash "$SNIPPET_DIR/install_engine_bundle.sh" "$VOXCPM_ENGINE_BUNDLE"
    else
        bash "$SNIPPET_DIR/install_engine_bundle.sh"
    fi
fi

STUDIO_DIR=""
for candidate in "$SNIPPET_DIR/.." "$ROOT/VoxStudio" "$SNIPPET_DIR/../VoxStudio"; do
    if [[ -f "$candidate/studio.py" ]]; then STUDIO_DIR="$(cd "$candidate" && pwd)"; break; fi
done
[[ -n "$STUDIO_DIR" ]] || fail "未找到 studio.py，请在解压后的项目目录中运行 quick_start.sh"

PY="${VOXCPM_PYTHON:-}"
if [[ -z "$PY" ]]; then
    if [[ -x "$ROOT/translation/.venv/bin/python" ]]; then
        PY="$ROOT/translation/.venv/bin/python"
    else
        PY="$(command -v python3)"
    fi
fi

printf '数据目录：%s\n' "$ROOT"
printf '启动 VoxStudio：http://127.0.0.1:%s （首次使用请在网页里点击“下载模型”）\n' "${VOXSTUDIO_PORT:-8862}"
cd "$STUDIO_DIR"
exec "$PY" -B studio.py
