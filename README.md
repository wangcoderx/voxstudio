# VoxStudio

本地多语言语音克隆工作台，面向 Apple Silicon macOS。基于 VoxCPM2 与 llama.cpp-omni，提供录音／上传、音色保存与管理、文本合成、多格式导出、历史记录、实时朗读和可选的离线翻译。

## 快速开始（推荐，不需要编译）

1. 获取代码（`git clone` 或下载 ZIP 并解压）。
2. 在项目目录运行：

```bash
bash deploy/quick_start.sh
```

脚本会建立数据目录（默认 `~/VoxCPM2Data`，可设 `VOXCPM_VOLUME=/Volumes/你的盘`）、从 GitHub Release 安装预编译引擎（约 6 MB，免 Xcode / CMake / 编译）、检查 FFmpeg，并启动 http://127.0.0.1:8862。
3. 首次打开页面会出现「首次设置」卡片，点击**下载模型**：两份 GGUF 共 3.55 GB，优先走 `hf-mirror.com`，失败自动回退 `huggingface.co`，支持断点续传、暂停/继续，完成后自动做 SHA-256 校验。下载完成即可完全离线使用。
4. 可选：需要文本翻译时再安装本地翻译组件（约 600 MB 模型 + Python 依赖）：

```bash
bash deploy/07_install_translate.sh
```

安装后重启 `quick_start.sh` 即可在页面启用翻译。NLLB 权重为 CC-BY-NC-4.0，仅限非商业使用。

已有的模型目录可以直接复用，不必重复下载：

```bash
VOXCPM_MODEL_SOURCE=/path/to/models bash deploy/03_download_models.sh
```

## 功能

- 录音或上传音频（自动解码为 16 kHz 单声道并截取约 11 秒人声）
- 保存自定义参考音色到 `voices/studio/`，之后直接在音色列表选用、删除或覆盖
- 中文、英文、越南语、泰语等 30 种语言合成与跨语言音色克隆
- 导出 WAV / MP3 / FLAC / M4A，采样率 48 / 44.1 / 24 / 16 kHz（下载时由本机 FFmpeg 转换，历史保留 48 kHz 原始 WAV）
- 实时朗读（需要引擎包内的 `live-worker` 或自行执行 `python3 build_live.py`）
- 可选的离线 NLLB 翻译（未安装时页面会禁用翻译并给出提示）
- 生成历史、参考音频回放、应用内帮助

## 从源码编译引擎

预编译引擎不可用或不匹配时，可按原步骤自行编译（需要 Xcode Command Line Tools、CMake、Git、FFmpeg、Python 3）：

```bash
export VOXCPM_VOLUME=/Volumes/VoxCPMData
bash deploy/01_prepare.sh
bash deploy/02_fetch_engine.sh
bash deploy/04_build.sh
bash deploy/05_smoke_test.sh
```

引擎固定为 llama.cpp-omni 提交 `d999174973c6e35054779af91d7641c23f7dcfab`，模型固定为 `DennisHuang648/VoxCPM2-GGUF@169f64d8b98bbaab1761e4ca3a83e6af653456cc`（BaseLM Q8_0 1.73 GB + Acoustic F16 1.83 GB，页面向导与 `03_download_models.sh` 都会校验字节数与 SHA-256）。

## 打包与分发引擎

```bash
bash deploy/package_engine.sh
```

输出 `dist/voxcpm2-engine-<rev8>-macos-arm64.tar.gz`（约 6 MB），已用 `install_name_tool` 把 rpath 改为 `@executable_path`、随包附带 OpenSSL 动态库并重新 ad-hoc 签名，可上传到 GitHub Release。安装：

```bash
bash deploy/install_engine_bundle.sh <本地路径或 URL>
```

默认从 GitHub Release `v0.2.0` 下载，也可用 `VOXCPM_ENGINE_BUNDLE_URL` 覆盖；`quick_start.sh` 会在缺少引擎时自动调用它。数据目录布局：

```text
<VoxCPM 数据目录>/VoxCPM2/
├── engine/bin/          # 预编译引擎（voxcpm2-cli、dylib、live-worker）
├── deploy/              # quick_start.sh 同步的部署脚本
├── models/              # 模型权重（网页或脚本下载）
├── voices/studio/       # 参考音色
├── outputs/             # 生成历史
└── translation/         # 可选的 NLLB 翻译组件
```

## 发布范围

本仓库保留 UI、Python 服务、C++ worker 源码和可复现的推理部署脚本，不包含模型权重、真实录音、参考音色和本机历史输出；`.gitignore` 已排除 `voices/`、`outputs/`、`dist/` 与常见音频/模型文件，保存的自定义音色仅留在本机数据目录。

## 上游

[VoxCPM](https://github.com/OpenBMB/VoxCPM)、[llama.cpp-omni](https://github.com/tc-mb/llama.cpp-omni/tree/d999174973c6e35054779af91d7641c23f7dcfab)、[GGUF 权重](https://huggingface.co/DennisHuang648/VoxCPM2-GGUF/tree/169f64d8b98bbaab1761e4ca3a83e6af653456cc)、[NLLB CTranslate2 权重](https://huggingface.co/mydubber-org/nllb-200-distilled-600M-ct2-int8)（CC-BY-NC-4.0）。模型与依赖均按上游许可单独取得和使用。
