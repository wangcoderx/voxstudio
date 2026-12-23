// Realtime preview: sentence queue, streamed PCM scheduling and stale-playback control.
const ENDERS = '。！？!?…'
const CLOSERS = /["'”’」』）)\]]/
const CJK = /[\u3000-\u9fff]/

function cost(text) {
  let n = 0
  for (const char of text) n += CJK.test(char) ? 3 : 1
  return n
}

export function splitSentences(text) {
  const parts = []
  let start = 0, weight = 0, lastBreak = -1
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    weight += CJK.test(char) ? 3 : 1
    if (ENDERS.includes(char)) {
      let j = i + 1
      while (j < text.length && CLOSERS.test(text[j])) j++
      const part = text.slice(start, j).trim()
      if (part) parts.push(part)
      start = j; weight = 0; lastBreak = -1; i = j - 1
      continue
    }
    if (char === '\n') {
      const part = text.slice(start, i).trim()
      if (part) parts.push(part)
      start = i + 1; weight = 0; lastBreak = -1
      continue
    }
    if (char === '.' && (i + 1 === text.length || /\s/.test(text[i + 1]))) {
      const part = text.slice(start, i + 1).trim()
      if (part) parts.push(part)
      start = i + 1; weight = 0; lastBreak = -1
      continue
    }
    if (/\s/.test(char) || '，,、；;'.includes(char)) lastBreak = i + 1
    if (weight >= 120) {
      const cut = lastBreak > start ? lastBreak : i + 1
      const part = text.slice(start, cut).trim()
      if (part) parts.push(part)
      start = cut; weight = 0; lastBreak = -1; i = cut - 1
    }
  }
  const rest = text.slice(start).trim()
  if (rest) parts.push(rest)
  return parts
}

function join(a, b) {
  const latin = /[A-Za-z0-9\u0E00-\u0E7F.!?;:,]$/.test(a) && /^[A-Za-z0-9\u0E00-\u0E7F]/.test(b)
  return a + (latin ? ' ' : '') + b
}

export class LiveSession {
  constructor({ getText, buildRequest, snapshot, onStatus, onError, onEnabled }) {
    this.getText = getText
    this.buildRequest = buildRequest
    this.snapshot = snapshot
    this.onStatus = onStatus
    this.onError = onError
    this.onEnabled = onEnabled
    this.enabled = false
    this.composing = false
    this.queue = []
    this.prefix = ''
    this.epoch = 0
    this.pumping = false
    this.controller = null
    this.timer = null
    this.baselinePending = false
    this.baselineKey = null
    this.sources = new Set()
    this.nextTime = 0
    this.ctx = null
    this.gain = null
    this.lastLatency = null
  }

  audio() {
    if (!this.ctx) {
      const Context = window.AudioContext || window.webkitAudioContext
      this.ctx = new Context()
      this.gain = this.ctx.createGain()
      this.gain.gain.value = 0.92
      this.gain.connect(this.ctx.destination)
    }
    if (this.ctx.state === 'suspended') return this.ctx.resume()
    return Promise.resolve()
  }

  async enable() {
    this.enabled = true
    this.epoch++
    this.queue = []
    try {
      await this.audio()
    } catch {
      this.fail('浏览器无法启动音频播放，请重试。')
      return
    }
    this.baselineKey = this.snapshot?.() ?? null
    const text = this.getText()
    if (text == null) {
      this.prefix = ''
      this.baselinePending = true
    } else {
      this.prefix = text
      this.baselinePending = false
    }
    this.setStatus('loading')
    try {
      const response = await fetch('/api/warm', {
        method: 'POST', headers: { 'X-Studio': '1' }, body: '{}'
      })
      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        throw Error(data.message || '实时引擎未就绪，请检查外置硬盘。')
      }
    } catch (error) {
      if (!this.enabled) return
      this.fail(error.message || '实时引擎未就绪，请检查外置硬盘。')
      return
    }
    if (!this.enabled) return
    this.setStatus('idle')
  }

  disable() {
    if (!this.enabled && !this.sources.size && !this.queue.length && !this.controller) return
    this.enabled = false
    this.epoch++
    clearTimeout(this.timer)
    this.timer = null
    this.baselinePending = false
    this.prefix = ''
    this.queue = []
    this.controller?.abort()
    this.controller = null
    this.stopSources()
    this.setStatus('off')
  }

  fail(message) {
    this.disable()
    this.onError(message || '实时合成失败，请关闭实时模式后使用普通克隆。')
  }

  setStatus(status) {
    this.onStatus?.(status)
  }

  setComposing(value) {
    this.composing = value
    if (!value) this.input()
  }

  input() {
    if (!this.enabled) return
    clearTimeout(this.timer)
    if (this.composing) return
    const text = this.getText()
    if (text != null && this.prefix && !text.startsWith(this.prefix)) {
      if (this.prefix.startsWith(text)) {
        this.softStop()
        this.prefix = text
        return
      }
      this.softStop()
      this.prefix = ''
    }
    this.timer = setTimeout(() => { this.timer = null; this.flush() }, 600)
  }

  sync() {
    if (!this.enabled) return
    if (this.baselinePending) {
      const text = this.getText()
      if (text == null) return
      this.baselinePending = false
      if ((this.snapshot?.() ?? null) === this.baselineKey) {
        this.prefix = text
        this.setStatus(this.sources.size ? 'playing' : 'idle')
        return
      }
      this.prefix = ''
      this.flush()
      return
    }
    this.flush()
  }

  voiceChanged() {
    if (!this.enabled) return
    this.hardStop()
    this.queue = []
    const text = this.getText()
    if (text == null) {
      this.prefix = ''
      this.baselinePending = true
      return
    }
    this.prefix = ''
    this.flush()
  }

  hardStop() {
    this.epoch++
    clearTimeout(this.timer)
    this.timer = null
    this.controller?.abort()
    this.controller = null
    this.stopSources()
  }

  softStop() {
    this.hardStop()
    this.queue = []
  }

  stopSources() {
    for (const source of this.sources) {
      try { source.stop() } catch {}
    }
    this.sources.clear()
    this.nextTime = 0
  }

  enqueue(parts) {
    if (!parts.length) return
    this.queue.push(...parts)
    this.pump()
  }

  flush() {
    if (!this.enabled || this.composing) return
    const text = this.getText()
    if (text == null) return
    if (this.baselinePending) {
      this.baselinePending = false
      if ((this.snapshot?.() ?? null) === this.baselineKey) {
        this.prefix = text
        return
      }
      this.prefix = ''
    }
    if (!text) {
      if (this.prefix) this.softStop()
      this.prefix = ''
      return
    }
    if (text === this.prefix) return
    if (text.startsWith(this.prefix)) {
      const delta = text.slice(this.prefix.length)
      this.prefix = text
      this.enqueue(splitSentences(delta))
    } else {
      // Earlier words changed: drop stale audio/requests and read the new version.
      this.softStop()
      this.prefix = text
      this.enqueue(splitSentences(text))
    }
  }

  takeBatch() {
    let text = this.queue.shift() || ''
    let weight = cost(text)
    while (this.queue.length) {
      const next = this.queue[0]
      if (weight + cost(next) > 170) break
      this.queue.shift()
      text = join(text, next)
      weight = cost(text)
    }
    return text
  }

  async pump() {
    if (this.pumping || !this.enabled) return
    this.pumping = true
    const epoch = this.epoch
    try {
      while (this.queue.length && this.enabled && epoch === this.epoch) {
        const text = this.takeBatch()
        if (!text) continue
        this.setStatus(this.sources.size ? 'playing' : 'generating')
        await this.stream(text, epoch)
      }
    } catch (error) {
      if (epoch === this.epoch && this.enabled) {
        this.fail(error.name === 'AbortError' ? null : error.message)
      }
    } finally {
      this.pumping = false
      if (this.enabled) {
        if (this.queue.length) this.pump()
        else if (!this.sources.size && epoch === this.epoch) this.setStatus('idle')
      }
    }
  }

  async stream(text, epoch) {
    let request
    try {
      request = await this.buildRequest(text)
    } catch (error) {
      throw Error('参考声音读取失败，请重新选择音色。')
    }
    if (!this.enabled || epoch !== this.epoch) return
    const controller = new AbortController()
    this.controller = controller
    const started = performance.now()
    let response
    try {
      response = await fetch('/api/live', {
        method: 'POST', headers: { 'X-Studio': '1' },
        body: JSON.stringify(request), signal: controller.signal
      })
    } catch (error) {
      if (!this.enabled || epoch !== this.epoch) return
      throw Error('无法连接实时引擎，请确认本地服务正在运行。')
    }
    if (!this.enabled || epoch !== this.epoch) {
      controller.abort()
      return
    }
    if (!response.ok) {
      const data = await response.json().catch(() => ({}))
      throw Error(data.message || '实时合成失败，请重试或关闭实时模式。')
    }
    const reader = response.body.getReader()
    let pending = new Uint8Array(0)
    let sawEnd = false
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (!this.enabled || epoch !== this.epoch) {
          controller.abort()
          return
        }
        if (done) break
        if (pending.length) {
          const merged = new Uint8Array(pending.length + value.length)
          merged.set(pending)
          merged.set(value, pending.length)
          pending = merged
        } else {
          pending = value
        }
        while (pending.length >= 4) {
          const size = new DataView(pending.buffer, pending.byteOffset, 4).getInt32(0, true)
          if (size === 0) {
            sawEnd = true
            pending = pending.subarray(4)
            break
          }
          if (size < 0 || size > 960000 || size % 2) throw Error('实时音频数据异常，请重试。')
          if (pending.length < 4 + size) break
          const bytes = pending.slice(4, 4 + size)
          pending = pending.subarray(4 + size)
          this.playChunk(new Int16Array(bytes.buffer), !this.sources.size, started)
        }
        if (sawEnd) break
      }
    } catch (error) {
      if (!this.enabled || epoch !== this.epoch || error.name === 'AbortError') return
      throw error
    } finally {
      if (this.controller === controller) this.controller = null
    }
    if (!sawEnd) throw Error('实时引擎中断，请关闭实时模式后使用普通克隆。')
  }

  playChunk(samples, first, started) {
    if (!this.ctx || !this.enabled) return
    if (this.ctx.state === 'suspended') this.ctx.resume()
    const buffer = this.ctx.createBuffer(1, samples.length, 48000)
    const channel = buffer.getChannelData(0)
    for (let i = 0; i < samples.length; i++) channel[i] = samples[i] / 32768
    const source = this.ctx.createBufferSource()
    source.buffer = buffer
    source.connect(this.gain)
    const now = this.ctx.currentTime
    if (this.nextTime < now + 0.02) this.nextTime = now + 0.04
    source.start(this.nextTime)
    this.nextTime += buffer.duration
    this.sources.add(source)
    if (first) {
      this.lastLatency = Math.round(performance.now() - started)
      this.setStatus('playing')
    }
    source.onended = () => {
      this.sources.delete(source)
      if (!this.sources.size && !this.pumping && !this.queue.length && this.enabled) {
        this.nextTime = 0
        this.setStatus('idle')
      }
    }
  }
}
