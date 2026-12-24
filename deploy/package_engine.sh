#!/usr/bin/env bash
# 打包预编译推理引擎（macOS arm64）为可分发的 tar.gz，用于 GitHub Release 或离线分发。
# 产物：dist/voxcpm2-engine-<rev8>-macos-arm64.tar.gz（约 15 MB）
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/00_config.sh"

require_volume
BIN="${VOXCPM_ENGINE_BIN:-$BUILD/bin}"
[[ -x "$BIN/voxcpm2-cli" ]] || fail "未找到编译产物：$BIN/voxcpm2-cli（请先执行 04_build.sh）"
command -v install_name_tool >/dev/null || fail "缺少 install_name_tool（需 Xcode Command Line Tools）"
command -v codesign >/dev/null || fail "缺少 codesign"

LIVE_WORKER="${VOXCPM_LIVE_WORKER:-}"
if [[ -z "$LIVE_WORKER" ]]; then
    for candidate in "$SNIPPET_DIR/../live-worker" "$SNIPPET_DIR/../VoxStudio/live-worker"; do
        if [[ -x "$candidate" ]]; then LIVE_WORKER="$candidate"; break; fi
    done
fi

STAGE="$(mktemp -d "${TMPDIR:-/tmp}/vox-bundle.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT
OUT="$STAGE/voxcpm2-engine"
mkdir -p "$OUT"
cp "$BIN/voxcpm2-cli" "$OUT/"
cp -a "$BIN"/lib*.dylib "$OUT/"
if [[ -n "$LIVE_WORKER" && -x "$LIVE_WORKER" ]]; then
    cp "$LIVE_WORKER" "$OUT/"
else
    printf '提示：未找到 live-worker，实时朗读将不可用（在 VoxStudio 目录执行 python3 build_live.py 后重试）\n' >&2
fi

# 唯一的外部动态库依赖：Homebrew OpenSSL，随包附带。
for lib in libssl.3.dylib libcrypto.3.dylib; do
    src="/opt/homebrew/opt/openssl@3/lib/$lib"
    [[ -f "$src" ]] || fail "未找到 $src，请先 brew install openssl@3"
    cp -L "$src" "$OUT/$lib"
done

rewrite() {
    local file="$1" name dep base rpath
    name="$(basename "$file")"
    if [[ "$name" == lib*.dylib ]]; then
        install_name_tool -id "@rpath/$name" "$file" 2>/dev/null || true
    fi
    while IFS= read -r rpath; do
        [[ -z "$rpath" || "$rpath" == @* ]] && continue
        install_name_tool -delete_rpath "$rpath" "$file"
    done < <(otool -l "$file" | awk '/LC_RPATH/{f=1;next} f&&/path /{print $2;f=0}')
    if ! otool -l "$file" | grep -q "@executable_path"; then
        install_name_tool -add_rpath "@executable_path" "$file"
    fi
    while IFS= read -r dep; do
        [[ "$dep" == /* ]] || continue
        case "$dep" in /usr/lib/*|/System/*) continue ;; esac
        base="$(basename "$dep")"
        [[ -f "$OUT/$base" ]] || { printf '警告：%s 依赖 %s 未打包\n' "$name" "$dep" >&2; continue; }
        install_name_tool -change "$dep" "@rpath/$base" "$file"
    done < <(otool -L "$file" | tail -n +2 | awk '{print $1}')
    codesign --force --sign - "$file" >/dev/null 2>&1
}

chmod -R u+w "$OUT"
for file in "$OUT"/*; do
    [[ -L "$file" || ! -f "$file" ]] && continue
    rewrite "$file"
done

# 包内自检：所有非系统依赖必须能在包内找到。
for file in "$OUT"/*; do
    [[ -L "$file" || ! -f "$file" ]] && continue
    while IFS= read -r dep; do
        case "$dep" in
            /usr/lib/*|/System/*) ;;
            @rpath/*|@loader_path/*)
                [[ -e "$OUT/$(basename "$dep")" ]] ||
                    fail "打包后缺少依赖：$dep（来自 $(basename "$file")）" ;;
            *) fail "仍存在未打包的绝对依赖：$dep（来自 $(basename "$file")）" ;;
        esac
    done < <(otool -L "$file" | tail -n +2 | awk '{print $1}')
done

{
    printf 'engine_rev=%s\n' "$ENGINE_REV"
    printf 'model_repo=%s@%s\n' "$MODEL_REPO" "$MODEL_REV"
    printf 'built=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    printf 'abi=macOS arm64 (Apple Silicon), Metal\n'
    (cd "$OUT" && for f in *; do [[ -f "$f" ]] && printf '%s  %s\n' "$(shasum -a 256 "$f" | awk '{print $1}')" "$f"; done)
} > "$OUT/MANIFEST.txt"

DIST="$SNIPPET_DIR/../dist"
mkdir -p "$DIST"
TARBALL="$DIST/$ENGINE_BUNDLE_NAME"
tar -czf "$TARBALL" -C "$STAGE" voxcpm2-engine
printf '打包完成：%s\n' "$TARBALL"
ls -lh "$TARBALL" | awk '{print "大小：" $5}'
printf 'SHA256：%s\n' "$(shasum -a 256 "$TARBALL" | awk '{print $1}')"
