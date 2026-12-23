#!/bin/bash
set -e
cd "$(dirname "$0")"
export PATH="/Library/Frameworks/Python.framework/Versions/3.13/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
py="${VOXCPM_VOLUME:-/Volumes/VoxCPMData}/VoxCPM2/translation/.venv/bin/python"
if [[ ! -x "$py" ]]; then py=python3; fi
exec "$py" -B studio.py
