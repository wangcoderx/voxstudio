"""One local streaming worker shared by the browser tabs. No network listener."""
import os
import select
import signal
import struct
import subprocess
import threading
import time
from pathlib import Path

class Live:
    def __init__(self, root):
        self.root = root
        self.lock = threading.Lock()
        self.proc = None
        self.idle = None

    def stop(self):
        if self.idle:
            self.idle.cancel()
        proc, self.proc = self.proc, None
        if proc:
            proc.kill()
            proc.wait()
            proc.stdout.close()
            proc.stdin.close()

    def expire(self):
        with self.lock:
            if threading.current_thread() is self.idle:
                self.stop()

    def read(self, n):
        buf = bytearray()
        fd = self.proc.stdout.fileno()
        while len(buf) < n:
            if not select.select([fd], [], [], 90)[0]:
                raise TimeoutError
            part = os.read(fd, n-len(buf))
            if not part:
                raise EOFError
            buf.extend(part)
        return buf

    def worker(self):
        local = Path(__file__).with_name('live-worker')
        if local.is_file():
            return local
        bundled = self.root/'engine/bin/live-worker'
        if bundled.is_file():
            return bundled
        raise ValueError('实时朗读组件未安装，请先运行 deploy/quick_start.sh 或 python3 build_live.py。')

    def warm(self):
        if not self.proc or self.proc.poll() is not None:
            self.stop()
            models = self.root/'models'
            self.proc = subprocess.Popen([self.worker(),
                models/'VoxCPM2-BaseLM-Q8_0.gguf', models/'VoxCPM2-Acoustic-F16.gguf'],
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
            if self.read(1) != b'\x01':
                raise EOFError

    def serve(self, handler, sentences, pcm, job):
        streaming = False
        with self.lock:
            if job.get('state') == 'running':
                raise ValueError('整稿生成中，请稍后试听。')
            try:
                self.warm()
                if not pcm:
                    return handler.send_data({'ready': True})
                if select.select([handler.connection], [], [], 0)[0]:
                    return
                handler.send_response(200)
                handler.send_header('Content-Type','application/octet-stream')
                handler.send_header('Cache-Control','no-store')
                handler.send_header('Cross-Origin-Resource-Policy','same-origin')
                handler.end_headers()
                streaming = True
                for sentence in sentences:
                    if select.select([handler.connection], [], [], 0)[0]:
                        return
                    text = sentence.encode()
                    self.proc.stdin.write(struct.pack('<III',len(text),len(pcm),4)+text+pcm)
                    self.proc.stdin.flush()
                    disconnected = False
                    while True:
                        header = self.read(4)
                        n, = struct.unpack('<i',header)
                        if n == 0:
                            break
                        if n < 0:
                            raise EOFError
                        if n > 960000 or n%2:
                            raise EOFError
                        audio = self.read(n)
                        if disconnected:
                            continue
                        try:
                            if select.select([handler.connection], [], [], 0)[0]:
                                raise BrokenPipeError
                            handler.wfile.write(header+audio)
                        except OSError:
                            self.proc.send_signal(signal.SIGUSR1)
                            disconnected = True
                    if disconnected:
                        return
                handler.wfile.write(bytes(4))
            except (BrokenPipeError, ConnectionResetError):
                if self.proc and self.proc.poll() is not None:
                    self.stop()
            except (OSError, EOFError) as exc:
                self.stop()
                if not streaming:
                    raise ValueError('实时引擎启动失败，请检查外置盘，或改用普通克隆。') from exc
            finally:
                if self.idle:
                    self.idle.cancel()
                self.idle = threading.Timer(300, self.expire)
                self.idle.daemon = True
                self.idle.start()
