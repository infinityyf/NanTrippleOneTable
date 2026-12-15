const codec = { codec: 'opus', sampleRate: 48000, numberOfChannels: 1 }
const config = { ...codec, bitrate: 24000, opus: { frameDuration: 20000, application: 'voip', usedtx: true } }
export const idle = { status: 'off', canSpeak: false, transmitting: false, receiving: false }

// Keep capture permission, playback and the controller outside the game frame.
export class Conversation {
  constructor(match, controller, report, update) {
    this.match = match
    this.controller = controller
    this.report = report
    this.update = update
    this.state = idle
    this.players = new Map()
    this.epoch = 0
    this.attempt = 0
    this.backoff = 500
  }
  publish(changes) {
    this.state = { ...this.state, ...changes }
    this.report(this.state)
    this.update({ state: this.state })
  }
  async listen() {
    if (this.done) return
    try {
      if (!globalThis.AudioDecoder || !globalThis.AudioContext) throw Error()
      this.ctx ??= new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' })
      await this.ctx.resume()
      if (!(await AudioDecoder.isConfigSupported(codec)).supported) throw Error()
      if (this.done || this.ws) return
      this.connect()
    } catch {
      if (!this.done) {
        this.publish({ ...idle, status: 'unavailable' })
        this.update({ note: '此浏览器无法播放 Opus，请使用文字交流' })
      }
    }
  }
  connect() {
    clearTimeout(this.retry)
    this.publish({ ...idle, status: 'connecting' })
    const ws = (this.ws = new WebSocket(
      location.origin.replace(/^http/, 'ws') + '/api/v1/voice?match=' + this.match,
    ))
    ws.binaryType = 'arraybuffer'
    const watch = () => {
      clearTimeout(this.watch)
      this.watch = setTimeout(() => ws.close(), 12000)
    }
    watch()
    ws.onopen = () => ws.send(JSON.stringify({ controller: this.controller }))
    ws.onmessage = ({ data }) => {
      if (this.ws !== ws || this.done) return
      if (typeof data !== 'string') return this.play(data)
      const msg = JSON.parse(data)
      if (msg.type === 'cut') return this.cut(msg.id)
      if (msg.type === 'busy') {
        this.update({ busy: true, note: '频道繁忙，请稍后发言或使用文字' })
        clearTimeout(this.congestion)
        this.congestion = setTimeout(() => this.update({ busy: false, note: '频道已恢复' }), 1700)
        return
      }
      watch()
      // A shared relay clock allows stale frames to expire after TCP stalls.
      const offset = msg.at - performance.now()
      this.offset = Math.max(this.offset ?? -Infinity, offset)
      if (msg.type === 'grant') {
        this.backoff = 500
        this.silence()
        this.grant = msg.grant
        this.publish({ status: 'ready', canSpeak: !!msg.grant, transmitting: false })
        this.update({ note: msg.grant ? '已加入，开麦需本人操作' : '当前仅可收听' })
      }
    }
    ws.onclose = ({ code }) => {
      if (this.ws !== ws || this.done) return
      this.disconnect()
      const stop = [4003, 4009, 4010, 1008].includes(code)
      this.publish({ ...idle, status: stop ? 'unavailable' : 'retry' })
      this.update({
        note:
          code === 4010
            ? '语音流量额度已用完，请使用文字'
            : stop
              ? '请确认座位控制权'
              : code === 4008
                ? '频道繁忙，文字仍可用'
                : '语音重连中，文字仍可用',
      })
      if (!stop) {
        this.retry = setTimeout(() => this.connect(), this.backoff)
        this.backoff = Math.min(15000, this.backoff * 2)
      }
    }
  }
  cut(id) {
    const player = this.players.get(id)
    if (!player) return
    this.players.delete(id)
    if (player.decoder.state !== 'closed') player.decoder.close()
    for (const node of player.sources) node.stop()
    player.gain.disconnect()
    if (!this.players.size) this.publish({ receiving: false })
  }
  play(data) {
    if (data.byteLength < 7 || !this.ctx || this.ctx.state !== 'running') return
    const view = new DataView(data)
    const id = view.getUint8(0)
    const age = (performance.now() + this.offset - view.getUint32(2)) | 0
    if (age > 260) return
    const ctx = this.ctx
    let p = this.players.get(id)
    if (!p) {
      const gain = ctx.createGain()
      gain.connect(ctx.destination)
      p = { next: 0, gain, sources: new Set() }
      this.players.set(id, p)
      p.decoder = new AudioDecoder({
        error: () => this.cut(id),
        output: (frame) => {
          try {
            if (this.players.get(id) !== p || frame.numberOfFrames !== 960 || ctx.state !== 'running') return
            const buf = ctx.createBuffer(1, 960, 48000)
            frame.copyTo(buf.getChannelData(0), { planeIndex: 0, format: 'f32-planar' })
            const now = ctx.currentTime
            if (p.next > now + 0.14) return
            if (p.next < now + 0.003) p.next = now + 0.045
            const source = ctx.createBufferSource()
            source.buffer = buf
            source.connect(gain)
            p.sources.add(source)
            source.onended = () => p.sources.delete(source)
            source.start(p.next)
            p.next += 0.02
            if (!this.state.receiving) this.publish({ receiving: true })
          } finally {
            frame.close()
          }
        },
      })
      p.decoder.configure(codec)
    }
    p.gain.gain.setTargetAtTime((view.getUint8(1) / 100) * 0.8, ctx.currentTime, 0.008)
    if (p.decoder.decodeQueueSize < 6) {
      try {
        p.decoder.decode(
          new EncodedAudioChunk({
            type: 'key',
            timestamp: view.getUint32(2) * 1000,
            data: new Uint8Array(data, 6),
          }),
        )
      } catch {
        this.cut(id)
      }
    }
  }
  async microphone(mode, device) {
    if (!this.grant || this.done) return
    this.silence()
    const attempt = ++this.attempt
    const ctx = this.ctx
    this.update({ note: '等待麦克风授权…', mode: 'pending' })
    try {
      await ctx.resume()
      if (
        !navigator.mediaDevices ||
        !ctx.audioWorklet ||
        !globalThis.AudioEncoder ||
        !(await AudioEncoder.isConfigSupported(config)).supported
      )
        throw Error('codec')
      if (!this.module) this.module = ctx.audioWorklet.addModule('/mic.js')
      await this.module
      if (this.attempt !== attempt) return
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
          ...(device ? { deviceId: { exact: device } } : {}),
        },
      })
      if (attempt !== this.attempt) {
        for (const track of stream.getTracks()) track.stop()
        return
      }
      this.stream = stream
      stream.getAudioTracks()[0].onended = () => {
        if (this.stream === stream) this.silence('麦克风已断开，请重新选择')
      }
      this.mode = mode
      this.worklet = new AudioWorkletNode(ctx, 'nan-mic', {
        numberOfOutputs: 0,
        channelCount: 1,
        channelCountMode: 'explicit',
      })
      this.source = ctx.createMediaStreamSource(stream)
      this.source.connect(this.worklet)
      this.worklet.port.onmessage = ({ data }) => this.capture(data)
      this.worklet.port.postMessage(++this.epoch)
      this.update({
        mode,
        note:
          mode === 'trial'
            ? '仅本机测音量，8 秒后自动停止'
            : mode === 'hold'
              ? '按住顶部按钮或聚焦后按空格'
              : '正在持续发言',
      })
      if (mode === 'trial') this.trial = setTimeout(() => this.silence('试麦结束，已释放麦克风'), 8000)
      if (mode === 'open') this.talk(true)
      const devices = await navigator.mediaDevices.enumerateDevices().catch(() => [])
      if (attempt === this.attempt) this.update({ devices: devices.filter((d) => d.kind === 'audioinput') })
    } catch (e) {
      if (attempt === this.attempt)
        this.silence(
          e.message === 'codec' ? '浏览器不支持发送，请收听或用文字' : '麦克风不可用，请检查权限或用文字',
        )
    }
  }
  talk(active) {
    if (
      !this.worklet ||
      !this.grant ||
      !['open', 'hold'].includes(this.mode) ||
      active === this.state.transmitting
    )
      return
    if (this.encoder?.state === 'configured') this.encoder.close()
    const epoch = ++this.epoch
    this.worklet.port.postMessage(epoch)
    this.tail = 0
    if (active) {
      try {
        const ws = this.ws,
          grant = this.grant
        this.encoder = new AudioEncoder({
          error: () => {
            if (this.epoch === epoch) this.silence('编码失败，请用文字')
          },
          output: (chunk) => {
            if (
              epoch !== this.epoch ||
              ws.readyState !== 1 ||
              ws.bufferedAmount > 900 ||
              chunk.byteLength > 200
            )
              return
            const packet = new ArrayBuffer(8 + chunk.byteLength)
            const view = new DataView(packet)
            view.setUint32(0, grant)
            view.setUint32(4, chunk.timestamp / 1000 + this.offset)
            chunk.copyTo(new Uint8Array(packet, 8))
            ws.send(packet)
          },
        })
        this.encoder.configure(config)
      } catch {
        return this.silence('编码失败，请用文字')
      }
    }
    this.publish({ transmitting: active })
  }
  capture({ epoch, samples, time }) {
    if (epoch !== this.epoch || this.ctx.currentTime - time > 0.12) return
    let power = 0
    for (const value of samples) power += value * value
    const rms = Math.sqrt(power / samples.length)
    const now = performance.now()
    if (!(this.meter > now)) {
      this.meter = now + 90
      this.update({ level: Math.min(1, rms * 8) })
    }
    if (!this.state.transmitting || this.encoder?.state !== 'configured' || this.encoder.encodeQueueSize > 4)
      return
    if (rms >= 0.003) this.tail = 12
    else if (this.tail-- <= 0) return
    const frame = new AudioData({
      format: 'f32-planar',
      sampleRate: 48000,
      numberOfChannels: 1,
      numberOfFrames: 960,
      timestamp: Math.round(now * 1000),
      data: samples,
    })
    try {
      this.encoder.encode(frame)
    } finally {
      frame.close()
    }
  }
  silence(note = '已静音，麦克风已释放') {
    clearTimeout(this.congestion)
    this.update({ busy: false })
    clearTimeout(this.trial)
    this.attempt++
    this.epoch++
    if (this.encoder?.state === 'configured') this.encoder.close()
    this.source?.disconnect()
    this.worklet?.port.close()
    for (const t of this.stream?.getTracks() ?? []) t.stop()
    this.worklet = this.stream = this.source = this.encoder = null
    this.mode = 'mute'
    if (this.state.transmitting) this.publish({ transmitting: false })
    this.update({ mode: 'mute', note, level: 0 })
  }
  disconnect() {
    clearTimeout(this.watch)
    this.grant = 0
    this.offset = undefined
    this.ws?.close()
    this.ws = null
    this.silence()
    for (const id of this.players.keys()) this.cut(id)
  }
  close() {
    this.done = true
    clearTimeout(this.retry)
    this.disconnect()
    this.ctx?.close().catch(() => {})
    this.publish(idle)
  }
}
