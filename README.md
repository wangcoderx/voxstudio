# VoxStudio

本地多语言语音克隆工作台，面向 Apple Silicon macOS。基于 VoxCPM2 与 llama.cpp-omni，提供录音／上传、音色选择、文本合成、历史记录、离线翻译接口和实时朗读实验。

## 部署

1. 安装 Xcode Command Line Tools、CMake、Git、FFmpeg、Python 3。
2. 挂载拥有至少 10 GiB 可用空间的外置卷，按实际修改路径：

```bash
export VOXCPM_VOLUME=/Volumes/VoxCPMData
bash deploy/01_prepare.sh
bash deploy/02_fetch_engine.sh
bash deploy/03_download_models.sh
bash deploy/04_build.sh
bash deploy/05_smoke_test.sh
mkdir -p "$VOXCPM_VOLUME/VoxCPM2/deploy"
cp deploy/*.sh "$VOXCPM_VOLUME/VoxCPM2/deploy/"
```

3. 参考音色存放于 `$VOXCPM_VOLUME/VoxCPM2/voices/studio/`。可将有授权的 WAV 文件直接放入该目录，也可以直接在网页录音或上传音频，再点击文件名旁的“保存音色”命名保存；音色会以 16 kHz 单声道 WAV 存回同一目录，名称支持 1–24 位中英文、数字、空格、短横线、下划线或点号。保存的音色随后可在音色列表直接选用，点击其右侧的 × 可删除。
4. 执行 `python3 studio.py`，打开 http://127.0.0.1:8862。实时 worker 需先执行 `python3 build_live.py`，使用相同固定版本引擎及编译环境。

离线翻译是独立可选模块，需另行部署符合许可的 NLLB CTranslate2 模型及 tokenizer 到 `translation/nllb`，并安装 `ctranslate2 sentencepiece py3langid`。

## 发布范围

本仓库保留 UI、Python 服务、C++ worker 源码和可复现的推理部署脚本，不包含模型权重、真实录音、参考音色和本机历史输出；`.gitignore` 已排除 `voices/`、`outputs/` 与常见音频文件，保存的自定义音色仅留在本机外置卷。实时功能依赖已编译的上游引擎，需要在目标设备提供模型后验证。

## 上游

[VoxCPM](https://github.com/OpenBMB/VoxCPM)、[llama.cpp-omni](https://github.com/tc-mb/llama.cpp-omni/tree/d999174973c6e35054779af91d7641c23f7dcfab)、[GGUF 权重](https://huggingface.co/DennisHuang648/VoxCPM2-GGUF/tree/169f64d8b98bbaab1761e4ca3a83e6af653456cc)。模型与依赖均按上游许可单独取得和使用。
