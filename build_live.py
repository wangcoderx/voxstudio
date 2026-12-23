"""Build with the same ABI and libraries as the installed CLI."""
import json, os, shlex, subprocess, tempfile
from pathlib import Path
app = Path(__file__).resolve().parent
build = Path(os.getenv('VOXCPM_VOLUME','/Volumes/VoxCPMData'))/'VoxCPM2/engine/llama.cpp-omni/build'
entry = next(e for e in json.loads((build/'compile_commands.json').read_text()) if e['file'].endswith('/voxcpm2_cli.cpp'))
cwd = Path(entry['directory'])
compile_args = shlex.split(entry['command'])
link = shlex.split((cwd/'CMakeFiles/voxcpm2-cli.dir/link.txt').read_text())
with tempfile.TemporaryDirectory(dir=app) as temp:
    obj = str(Path(temp)/'live.o')
    subprocess.run(compile_args[:compile_args.index('-o')]+['-c',app/'live.cpp','-o',obj],cwd=cwd,check=True)
    link[link.index('-o')-1]=obj
    link[link.index('-o')+1]=str(Path(temp)/'live-worker')
    subprocess.run(link,cwd=cwd,check=True)
    (Path(temp)/'live-worker').replace(app/'live-worker')
