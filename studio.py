"""VoxStudio · Local VoxCPM2 interface for macOS."""
import array
import base64
import hashlib
import io
import json
import math
import os
import re
import shutil
import signal
import subprocess
import tempfile
import threading
import time
import uuid
import wave
import webbrowser
import translate
from live import Live
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote
from urllib.request import Request, urlopen

APP = Path(__file__).resolve().parent


def default_volume():
    explicit = os.getenv('VOXCPM_VOLUME')
    return Path(explicit) if explicit else Path.home() / 'VoxCPM2Data'


VOLUME = default_volume()
ROOT = VOLUME / 'VoxCPM2'
MODEL_DIR = ROOT / 'models'
MODEL_REPO = 'DennisHuang648/VoxCPM2-GGUF'
MODEL_REV = '169f64d8b98bbaab1761e4ca3a83e6af653456cc'
MODEL_FILES = (
    ('VoxCPM2-BaseLM-Q8_0.gguf', 1727309920,
     '0113177abd11303503bf0b705e1613ec5f0a8508cc74a7dfd0f99312b962a962'),
    ('VoxCPM2-Acoustic-F16.gguf', 1825096352,
     '5bde898488ad635ff55d24da53543768fa33d5e5cdc538ce190e5ef831038e85'),
)
MODEL_ENDPOINTS = tuple(dict.fromkeys(
    [e.rstrip('/') for e in [os.getenv('VOXCPM_HF_ENDPOINT', '')] if e] +
    ['https://hf-mirror.com', 'https://huggingface.co']))
live = Live(ROOT)
RESULTS = ROOT / 'outputs'
PRESETS = ()
VOICE_DIR = ROOT / 'voices/studio'
VOICE_NAME = re.compile(r'[\w\u4e00-\u9fff][\w\u4e00-\u9fff .-]{0,23}')


def voice_path(name):
    return VOICE_DIR / (name + '.wav') if VOICE_NAME.fullmatch(name) else None


def voice_names():
    # Presets keep their fixed order, then saved voices sorted by name.
    builtin = [name for name in PRESETS if voice_path(name).is_file()]
    custom = sorted(path.stem for path in VOICE_DIR.glob('*.wav')
                    if path.stem not in PRESETS and VOICE_NAME.fullmatch(path.stem))
    return builtin + custom
MODEL = ROOT / 'translation/nllb'
CONFIG = ROOT / 'deploy/00_config.sh'
PORT = int(os.getenv('VOXSTUDIO_PORT', '8862'))
ADDRESS = f'127.0.0.1:{PORT}'
URL = 'http://' + ADDRESS
os.environ['PATH'] = '/opt/homebrew/bin:/usr/local/bin:' + os.environ['PATH']
PREVIEWS = []
EXPORT_RATES = (16000, 24000, 44100, 48000)
EXPORT_FORMATS = {
    'wav': ('audio/wav', ['-c:a', 'pcm_s16le']),
    'mp3': ('audio/mpeg', ['-c:a', 'libmp3lame', '-b:a', '192k']),
    'flac': ('audio/flac', ['-c:a', 'flac']),
    'm4a': ('audio/mp4', ['-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart']),
}
lock = threading.Lock()
job = {}
cancelled = threading.Event()
models_lock = threading.Lock()
models_run = {'state': 'idle', 'current': '', 'endpoint': '', 'current_have': 0,
              'done': 0, 'total': 0, 'error': ''}
models_thread = None
models_cancel = threading.Event()


def file_sha256(path):
    digest = hashlib.sha256()
    with path.open('rb') as handle:
        for block in iter(lambda: handle.read(4 << 20), b''):
            digest.update(block)
    return digest.hexdigest()


def model_status():
    files = []
    for name, size, checksum in MODEL_FILES:
        path = MODEL_DIR / name
        part = MODEL_DIR / (name + '.part')
        have, state = 0, 'missing'
        if path.is_file():
            have = path.stat().st_size
            state = 'ready' if have == size else 'invalid'
        elif part.is_file():
            have = min(part.stat().st_size, size)
            state = 'partial'
        files.append(dict(name=name, size=size, checksum=checksum, have=have, state=state))
    with models_lock:
        run = dict(models_run)
    return dict(ready=all(item['state'] == 'ready' for item in files),
                total=sum(item['size'] for item in files),
                have=sum(item['have'] for item in files),
                files=files, download=run, endpoints=list(MODEL_ENDPOINTS))


def _download_file(url, part, size):
    have = part.stat().st_size if part.is_file() else 0
    headers = {'User-Agent': 'VoxStudio'}
    if have:
        headers['Range'] = f'bytes={have}-'
    with urlopen(Request(url, headers=headers), timeout=30) as response:
        mode = 'ab'
        if have and response.status != 206:
            mode, have = 'wb', 0
        with models_lock:
            models_run['endpoint'] = url.split('/resolve/')[0]
        with part.open(mode) as out:
            while True:
                if models_cancel.is_set():
                    raise InterruptedError
                chunk = response.read(1 << 20)
                if not chunk:
                    break
                out.write(chunk)
                have += len(chunk)
                with models_lock:
                    models_run['current_have'] = have


def models_worker():
    global models_thread
    try:
        with models_lock:
            models_run.update(state='running', error='', current='', current_have=0, done=0)
        MODEL_DIR.mkdir(parents=True, exist_ok=True)
        pending = [item for item in MODEL_FILES
                   if not ((MODEL_DIR / item[0]).is_file() and (MODEL_DIR / item[0]).stat().st_size == item[1]
                           and file_sha256(MODEL_DIR / item[0]) == item[2])]
        with models_lock:
            models_run['total'] = sum(size for _, size, _ in pending)
        for name, size, checksum in pending:
            path = MODEL_DIR / name
            part = MODEL_DIR / (name + '.part')
            if part.is_file() and part.stat().st_size > size:
                part.unlink()
            with models_lock:
                models_run.update(current=name, state='running',
                                  current_have=part.stat().st_size if part.is_file() else 0)
            if not (part.is_file() and part.stat().st_size == size):
                error = ''
                for endpoint in MODEL_ENDPOINTS:
                    if models_cancel.is_set():
                        raise InterruptedError
                    try:
                        _download_file(f'{endpoint}/{MODEL_REPO}/resolve/{MODEL_REV}/{name}', part, size)
                    except InterruptedError:
                        raise
                    except Exception as exc:
                        error = str(exc) or type(exc).__name__
                        continue
                    if part.is_file() and part.stat().st_size == size:
                        break
                    error = '下载不完整'
                else:
                    raise RuntimeError(error or '模型下载失败')
            with models_lock:
                models_run['state'] = 'verifying'
            if not part.is_file() or part.stat().st_size != size:
                raise RuntimeError(f'{name} 下载不完整，已保留断点')
            if file_sha256(part) != checksum:
                part.unlink(missing_ok=True)
                raise RuntimeError(f'{name} 校验失败，已删除损坏文件，请重试')
            os.replace(part, path)
            with models_lock:
                models_run['done'] += size
                models_run['current_have'] = 0
                models_run['state'] = 'running'
        with models_lock:
            models_run.update(state='done', current='', current_have=0)
    except InterruptedError:
        with models_lock:
            models_run.update(state='cancelled', current='', current_have=0)
    except Exception as exc:
        print('Model download failed:', exc, flush=True)
        with models_lock:
            models_run.update(state='error', error=str(exc) or '模型下载失败', current='')
    finally:
        with models_lock:
            models_thread = None


def start_models():
    global models_thread
    with models_lock:
        if models_thread is not None:
            return
        models_cancel.clear()
        models_run.update(state='starting', error='')
        models_thread = threading.Thread(target=models_worker, daemon=True)
        models_thread.start()


def readiness():
    if not VOLUME.is_dir() or not os.access(VOLUME, os.W_OK):
        return f'数据目录不可写：{VOLUME}。请设置环境变量 VOXCPM_VOLUME 或运行 deploy/quick_start.sh。'
    if not CONFIG.is_file():
        return '缺少部署脚本，请先在项目目录运行 deploy/quick_start.sh。'
    check = subprocess.run(['/bin/bash', '-ec', 'source "$1"; require_ready', 'bash', CONFIG],
                           capture_output=True, text=True)
    if check.returncode:
        return check.stderr.strip() or '请检查 VoxCPM2 部署目录。'
    if not shutil.which('ffmpeg'):
        return '未找到 FFmpeg，请先安装：brew install ffmpeg'
    return ''


def audio_info(path):
    with wave.open(str(path), 'rb') as wav:
        return wav.getnframes() / wav.getframerate()


def export_audio(source, fmt, rate):
    # The stored result.wav stays canonical; conversions happen only on download.
    _, codec = EXPORT_FORMATS[fmt]
    with tempfile.TemporaryDirectory(dir=ROOT / 'tmp') as temp:
        target = Path(temp) / ('audio.' + fmt)
        done = subprocess.run(['ffmpeg', '-nostdin', '-v', 'error', '-y', '-i', str(source),
                               '-vn', '-ac', '1', '-ar', str(rate), *codec, str(target)],
                              capture_output=True, timeout=180)
        if done.returncode or not target.is_file() or not target.stat().st_size:
            raise RuntimeError(done.stderr.decode(errors='ignore').strip() or 'FFmpeg 导出失败')
        return target.read_bytes()


@lru_cache(maxsize=2048)
def identify(ref, modified, size, presets):
    # Recognize earlier results by exact reference audio, never by the upload filename.
    for name, length, _ in presets:
        if length == size and ref.read_bytes() == voice_path(name).read_bytes():
            return name
    return None


def history():
    entries = []
    if not RESULTS.is_dir():
        return entries
    presets = tuple((name, path.stat().st_size, path.stat().st_mtime_ns)
                    for name in voice_names() if (path := voice_path(name)).is_file())
    directories = sorted(RESULTS.glob('studio.*'), key=lambda p: p.name, reverse=True)
    for folder in directories + [RESULTS / name for name in PREVIEWS]:
        try:
            wav = folder / 'result.wav'
            ref = folder / 'reference-16k.wav'
            name = 'New Recording.m4a' if folder.name in PREVIEWS else (folder / 'source.txt').read_text()
            stat = ref.stat()
            voice = identify(ref, stat.st_mtime_ns, stat.st_size, presets)
            entries.append(dict(id=folder.name, name=voice or name, voice=voice, text=(folder / 'text.txt').read_text().strip(),
                                time=int(wav.stat().st_mtime * 1000), duration=audio_info(wav),
                                reference=audio_info(ref)))
            info = folder / 'translation.json'
            if info.is_file():
                entries[-1]['translation'] = json.loads(info.read_text())
        except (OSError, wave.Error, EOFError, ValueError):
            continue
    return entries


def prepare(data):
    # Decode only the local input. A single contiguous speech-rich window keeps natural phrasing.
    with tempfile.TemporaryDirectory(dir=ROOT / 'tmp') as temp:
        source = Path(temp) / 'upload'
        source.write_bytes(data)
        decoded = subprocess.run(['ffmpeg', '-nostdin', '-v', 'error', '-protocol_whitelist', 'file',
                                  '-format_whitelist', 'wav,mp3,flac,ogg,aac,mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,aiff,caf',
                                  '-i', source, '-t', '601', '-vn', '-ac', '1', '-ar', '16000',
                                  '-f', 's16le', 'pipe:1'], capture_output=True, timeout=45)
    pcm = array.array('h', decoded.stdout)
    if decoded.returncode or not pcm:
        raise ValueError('音频解码失败，请换用 WAV、MP3 或 M4A 文件。')
    if len(pcm) > 600 * 16000:
        raise ValueError('请截取 10 分钟以内的录音。')
    if len(pcm) < 16000:
        raise ValueError('录音太短，请至少录制 1 秒，建议 5 至 15 秒。')
    block = 1600
    levels = [math.sqrt(sum(x*x for x in pcm[i:i+block]) / block) for i in range(0, len(pcm), block)]
    top = sorted(levels)[int(.90 * len(levels))]
    if max(levels) < 55:
        raise ValueError('录音音量过低，请靠近麦克风后重新录制。')
    if len(pcm) > 15 * 16000:
        threshold = max(40, top * .09)
        def score(start):
            segment = levels[start:start+110]
            speech = sum(min(1, x / threshold) for x in segment)
            edges = (segment[0] + segment[-1]) / threshold
            return speech - edges
        first = max(range(len(levels)-109), key=score)
        pcm = pcm[first*block:(first+110)*block]
    peak = max(map(abs, pcm))
    if peak < 21000:
        gain = min(10, 21000 / max(1, peak))
        pcm = array.array('h', (round(x * gain) for x in pcm))
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as wav:
        wav.setparams((1, 2, 16000, 0, 'NONE', ''))
        wav.writeframes(pcm.tobytes())
    return buf.getvalue(), len(levels) > 150


def sections(text):
    # Count CJK characters more heavily than alphabetic text when splitting near punctuation.
    while text:
        cost = 0
        last_sentence = last_pause = 0
        for i, char in enumerate(text, 1):
            cost += 3 if '\u3000' <= char <= '\u9fff' else 1
            if char in '。！？!?\n' or (char == '.' and text[i:i+1].isspace()):
                last_sentence = i
            if char.isspace() or char in '，,、；;':
                last_pause = i
            if cost >= 210:
                break
        cut = len(text) if i == len(text) else last_sentence or last_pause or i
        part, text = text[:cut].strip(), text[cut:].strip()
        if part:
            yield part


def update(**values):
    with lock:
        job.update(values)


def generate(data, uid):
    with live.lock:
        live.stop()
    run_export(data, uid)


def run_export(data, uid):
    try:
        pieces = list(sections(data['text']))
        update(total=len(pieces))
        with tempfile.TemporaryDirectory(dir=ROOT / 'tmp') as temp:
            directory = Path(temp)
            base = directory / 'record'
            base.mkdir()
            ref = base / 'reference-16k.wav'
            ref.write_bytes(data['audio'])
            (base / 'text.txt').write_text(data['text'])
            (base / 'source.txt').write_text(data['name'])
            if data.get('translation'):
                (base / 'translation.json').write_text(json.dumps(data['translation'], ensure_ascii=False))
            with wave.open(str(base / 'result.wav'), 'wb') as output:
                output.setparams((1, 2, 48000, 0, 'NONE', ''))
                for index, part in enumerate(pieces):
                    if cancelled.is_set():
                        raise InterruptedError
                    update(current=index+1)
                    chunk = directory / f'{index}.wav'
                    command = 'source "$1"; require_ready; select_device; generate_wav "$2" -t "$3" -r "$4" --seed 42'
                    with (directory / 'engine.log').open('w') as log:
                        proc = subprocess.Popen(['/bin/bash', '-euo', 'pipefail', '-c', command,
                                                 'studio', CONFIG, chunk, part, ref],
                                                cwd=ROOT, stdout=log, stderr=log, start_new_session=True)
                        while proc.poll() is None:
                            if cancelled.wait(.2):
                                try:
                                    os.killpg(proc.pid, signal.SIGKILL)
                                except ProcessLookupError:
                                    pass
                                proc.wait()
                                raise InterruptedError
                    if proc.returncode:
                        raise RuntimeError('引擎未能生成音频，请检查外置盘并尝试缩短文字。')
                    with wave.open(str(chunk), 'rb') as wav:
                        if wav.getsampwidth() != 2 or wav.getnframes() < 1:
                            raise RuntimeError('生成的音频无效。')
                        if index:
                            output.writeframes(bytes(2 * 9600))
                        output.writeframes(wav.readframes(wav.getnframes()))
            with lock:
                if cancelled.is_set():
                    raise InterruptedError
                base.rename(RESULTS / uid)
                job.update(state='done')
    except InterruptedError:
        update(state='cancelled')
    except Exception as exc:
        print('Generation failed:', exc, flush=True)
        update(state='error', message=str(exc) if isinstance(exc, RuntimeError) else '生成失败，请检查外置硬盘和可用空间。')


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send_data(self, data, mime='application/json', code=200):
        if mime == 'application/json':
            data = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(data)

    def local(self):
        return self.headers.get('Host') == ADDRESS and self.headers.get('Origin', URL) == URL

    def do_GET(self):
        if not self.local():
            return self.send_error(403)
        if self.path == '/api/state':
            with lock:
                status = job.copy()
            names = voice_names()
            models = model_status()
            return self.send_data(dict(engine='VoxStudio', error=readiness(), items=history(), job=status,
                                       voices=names, custom=[name for name in names if name not in PRESETS],
                                       languages=translate.languages(MODEL),
                                       translation=translate.status(MODEL),
                                       models=dict(ready=models['ready'], have=models['have'],
                                                   total=models['total'], download=models['download'])))
        if self.path.startswith('/voices/'):
            path = voice_path(unquote(self.path.removeprefix('/voices/')))
            if path and path.is_file():
                return self.send_data(path.read_bytes(), 'audio/wav')
            return self.send_error(404)
        if self.path == '/api/job':
            with lock:
                status = job.copy()
            return self.send_data(status)
        if self.path == '/api/models':
            return self.send_data(model_status())
        assets = {'/': ('index.html','text/html; charset=utf-8'), '/style.css': ('style.css','text/css'),
                  '/app.js': ('app.js','text/javascript'), '/wave.js': ('wave.js','text/javascript')}
        assets['/listen.js'] = ('listen.js','text/javascript')
        if self.path in assets:
            name, mime = assets[self.path]
            return self.send_data((APP / name).read_bytes(), mime)
        match = re.fullmatch(r'/audio/([a-zA-Z0-9._-]+)/(reference-16k|result)\.wav', self.path)
        if match and (match[1] in PREVIEWS or re.fullmatch(r'studio\.\d+-[0-9a-f]+', match[1])):
            file = RESULTS / match[1] / (match[2]+'.wav')
            if file.is_file():
                return self.send_data(file.read_bytes(), 'audio/wav')
        path, _, query = self.path.partition('?')
        match = re.fullmatch(r'/audio/([a-zA-Z0-9._-]+)/export', path)
        if match and (match[1] in PREVIEWS or re.fullmatch(r'studio\.\d+-[0-9a-f]+', match[1])):
            file = RESULTS / match[1] / 'result.wav'
            if not file.is_file():
                return self.send_error(404)
            params = parse_qs(query)
            fmt = (params.get('format') or ['wav'])[0]
            rate = (params.get('rate') or ['48000'])[0]
            if fmt not in EXPORT_FORMATS or not rate.isdigit() or int(rate) not in EXPORT_RATES:
                return self.send_error(400)
            try:
                data = export_audio(file, fmt, int(rate))
            except (RuntimeError, OSError, subprocess.SubprocessError):
                return self.send_error(500)
            return self.send_data(data, EXPORT_FORMATS[fmt][0])
        self.send_error(404)

    def save_voice(self, data):
        name = str(data.get('name', '')).strip()
        if not VOICE_NAME.fullmatch(name):
            raise ValueError('音色名称仅支持 1 至 24 个中英文、数字或空格，且不能包含路径符号。')
        if name in PRESETS:
            raise ValueError('内置音色不可覆盖，请换一个名称。')
        audio = base64.b64decode(str(data.get('audio', '')), validate=True)
        with wave.open(io.BytesIO(audio), 'rb') as ref:
            if ref.getparams()[:3] != (1, 2, 16000) or not 16000 <= ref.getnframes() <= 240000:
                raise ValueError('请重新导入参考声音。')
        target = VOICE_DIR / (name + '.wav')
        if target.exists() and not data.get('overwrite'):
            return dict(message=f'已有名为“{name}”的音色，是否覆盖？', conflict=True)
        VOICE_DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
        temp = target.with_name(target.name + '.tmp')
        temp.write_bytes(audio)
        os.replace(temp, target)
        names = voice_names()
        return dict(voices=names, custom=[item for item in names if item not in PRESETS], saved=name)

    def do_DELETE(self):
        if not self.local() or self.headers.get('X-Studio') != '1':
            return self.send_error(403)
        try:
            if not self.path.startswith('/api/voices/'):
                return self.send_error(404)
            name = unquote(self.path.removeprefix('/api/voices/'))
            if name in PRESETS:
                raise ValueError('内置音色不可删除。')
            path = voice_path(name)
            if not path:
                raise ValueError('音色名称无效。')
            if not path.is_file():
                raise ValueError('音色不存在，可能已被删除。')
            path.unlink()
            names = voice_names()
            self.send_data(dict(voices=names, custom=[item for item in names if item not in PRESETS]))
        except ValueError as exc:
            self.send_data(dict(message=str(exc)), code=400)
        except OSError:
            self.send_data(dict(message='无法删除音色，请检查外置硬盘。'), code=400)

    def do_POST(self):
        if not self.local() or self.headers.get('X-Studio') != '1':
            return self.send_error(403)
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if not 0 < size <= 50 * 1024**2:
                raise ValueError('请选择 50 MB 以内的文件。')
            raw = self.rfile.read(size)
            if self.path == '/api/cancel':
                with lock:
                    if job.get('id') == raw.decode() and job.get('state') == 'running':
                        cancelled.set()
                return self.send_data({})
            if self.path == '/api/models/download':
                if not VOLUME.is_dir() or not os.access(VOLUME, os.W_OK):
                    raise ValueError(f'数据目录不可写：{VOLUME}')
                start_models()
                return self.send_data(model_status())
            if self.path == '/api/models/cancel':
                models_cancel.set()
                return self.send_data(model_status())
            error = readiness()
            if error:
                raise ValueError(error)
            if self.path == '/api/prepare':
                audio, trimmed = prepare(raw)
                return self.send_data(dict(audio=base64.b64encode(audio).decode(), trimmed=trimmed))
            if self.path == '/api/translate':
                return self.send_data(translate.translate(MODEL, json.loads(raw)))
            if self.path == '/api/warm':
                return live.serve(self, [], None, job)
            if self.path == '/api/voices':
                return self.send_data(self.save_voice(json.loads(raw)))
            if self.path not in ('/api/generate','/api/live'):
                return self.send_error(404)
            data = json.loads(raw)
            data['text'] = data['text'].strip()
            if data.get('translation'):
                data['translation'] = translate.validate(MODEL, data['translation'])
            if not 1 <= len(data['text']) <= 2000 or '\0' in data['text']:
                raise ValueError('请输入 1 至 2000 字的合成文本。')
            voice = data.get('voice')
            if voice:
                path = voice_path(voice)
                if not path or not path.is_file():
                    raise ValueError('音色不可用，请检查外置硬盘。')
                data['name'] = voice
                data['audio'] = path.read_bytes()
            else:
                data['name'] = str(data['name'])[:200]
                data['audio'] = base64.b64decode(data['audio'], validate=True)
            with wave.open(io.BytesIO(data['audio']), 'rb') as ref:
                if ref.getparams()[:3] != (1, 2, 16000) or not 16000 <= ref.getnframes() <= 240000:
                    raise ValueError('请重新导入参考声音。')
                if self.path == '/api/live':
                    return live.serve(self, sections(data['text']), ref.readframes(ref.getnframes()), job)
            with lock:
                if job.get('state') == 'running':
                    return self.send_data(dict(message='正在处理另一条语音，请稍后重试。'), code=409)
                uid = f'studio.{time.time_ns()}-{uuid.uuid4().hex[:8]}'
                job.clear()
                job.update(id=uid, state='running', current=1, total=1)
                cancelled.clear()
            threading.Thread(target=generate, args=(data, uid), daemon=True).start()
            self.send_data(dict(id=uid))
        except ValueError as exc:
            self.send_data(dict(message=str(exc)), code=400)
        except Exception:
            self.send_data(dict(message='处理失败，请检查文件格式和外置硬盘。'), code=400)


if __name__ == '__main__':
    class Server(ThreadingHTTPServer):
        request_queue_size = 24
    try:
        server = Server(('127.0.0.1', PORT), Handler)
    except OSError:
        if json.load(urlopen(URL+'/api/state', timeout=5)).get('engine') != 'VoxStudio':
            raise
        webbrowser.open(URL)
    else:
        print(f'VoxStudio  {URL}   按 Control+C 停止服务', flush=True)
        if not os.getenv('VOXSTUDIO_HEADLESS'):
            webbrowser.open(URL)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            cancelled.set()
            time.sleep(.4)
        finally:
            server.server_close()
            if live.proc:
                live.proc.kill()
