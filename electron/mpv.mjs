import { spawn } from 'node:child_process'
import { createConnection } from 'node:net'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

export function resolveMpvBinary({ isPackaged, resourcesPath, appDir }) {
  const exe = process.platform === 'win32' ? '.exe' : ''
  const candidates = [
    process.env.REELROOM_MPV,
    isPackaged ? join(resourcesPath, 'bin', 'mpv' + exe) : '',
    join(appDir, 'vendor', 'mpv', 'mpv' + exe),
  ].filter(Boolean)
  for (const p of candidates) if (existsSync(p)) return p
  return ''
}

export class NativeMpvController {
  constructor(mpvPath, onState) {
    this.mpvPath = mpvPath
    this.onState = onState
    this.proc = null
    this.socket = null
    this.seq = 0
    this.reqId = 1
    this.buffer = ''
    this.state = this.emptyState()
  }
  emptyState() {
    return {
      active: false,
      mediaId: 0,
      title: '',
      paused: false,
      time: 0,
      duration: 0,
      volume: 100,
      muted: false,
      speed: 1,
      aid: 0,
      sid: 'no',
      audioTracks: [],
      subtitleTracks: [],
      ended: false,
    }
  }
  emit() {
    this.onState?.({ ...this.state })
  }
  getState() {
    return { ...this.state }
  }
  send(command) {
    if (!this.socket || this.socket.destroyed) return
    const payload = JSON.stringify({ command, request_id: this.reqId++ }) + '\n'
    try {
      this.socket.write(payload)
    } catch {}
  }
  async stop() {
    const proc = this.proc
    const socket = this.socket
    this.proc = null
    this.socket = null
    try {
      socket?.destroy()
    } catch {}
    if (proc && !proc.killed) {
      try {
        proc.kill()
      } catch {}
    }
    if (this.state.active) {
      this.state = { ...this.emptyState(), mediaId: this.state.mediaId, time: this.state.time, duration: this.state.duration }
      this.emit()
    }
  }
  async open({ mediaId, filePath, title, geometry, startSeconds = 0, speed = 1, volume = 1 }) {
    if (!this.mpvPath || !existsSync(this.mpvPath))
      throw Error('Native playback engine (mpv) is not bundled.')
    await this.stop()
    this.seq++
    const pipePath =
      process.platform === 'win32'
        ? `\\\\.\\pipe\\reelroom-mpv-${process.pid}-${this.seq}`
        : `/tmp/reelroom-mpv-${process.pid}-${this.seq}.sock`

    const args = [
      '--input-ipc-server=' + pipePath,
      '--no-border',
      '--keepaspect-window=no',
      '--force-window=immediate',
      '--hwdec=auto-safe',
      '--vo=gpu-next',
      '--keep-open=no',
      '--background-color=#020203',
      '--osc=no',
      '--osd-level=0',
      '--input-default-bindings=no',
      '--input-vo-keyboard=no',
      '--no-taskbar-progress',
      '--cursor-autohide=no',
      ...(geometry ? ['--geometry=' + geometry] : ['--autofit=1280x720']),
      '--sub-font=Inter',
      '--sub-font-size=44',
      '--sub-color=#FFFFFFFF',
      '--sub-border-size=1.8',
      '--sub-border-color=#CC000000',
      '--sub-back-color=#B0000000',
      '--sub-auto=fuzzy',
      '--sub-file-paths=Subs;Subtitles;subs;subtitles',
      '--title=' + (title || 'ReelRoom') + ' — ReelRoom',
      '--speed=' + String(Number(speed) || 1),
      '--volume=' + String(Math.round(Math.max(0, Math.min(1, Number(volume) ?? 1)) * 100)),
    ]
    if (startSeconds > 1) args.push('--start=' + String(Math.floor(startSeconds)))
    args.push(filePath)

    this.state = {
      ...this.emptyState(),
      active: true,
      mediaId,
      title: title || '',
      time: startSeconds > 0 ? startSeconds : 0,
      speed: Number(speed) || 1,
      volume: Math.round(Math.max(0, Math.min(1, Number(volume) ?? 1)) * 100),
    }
    this.emit()

    const proc = spawn(this.mpvPath, args, {
      stdio: 'ignore',
      windowsHide: false,
    })
    this.proc = proc
    proc.once('exit', () => {
      if (this.proc !== proc) return
      this.proc = null
      try {
        this.socket?.destroy()
      } catch {}
      this.socket = null
      this.state = { ...this.state, active: false }
      this.emit()
    })

    await this.connectPipe(pipePath, proc)
    return this.getState()
  }
  async connectPipe(pipePath, proc) {
    const deadline = Date.now() + 5000
    while (Date.now() < deadline && this.proc === proc) {
      const sock = await new Promise((resolve) => {
        const s = createConnection(pipePath)
        s.once('connect', () => resolve(s))
        s.once('error', () => {
          s.destroy()
          resolve(null)
        })
      })
      if (sock) {
        if (this.proc !== proc) {
          sock.destroy()
          return
        }
        this.socket = sock
        this.buffer = ''
        sock.setEncoding('utf8')
        sock.on('data', (chunk) => this.handleData(chunk))
        sock.on('error', () => {})
        const props = [
          'time-pos',
          'duration',
          'pause',
          'aid',
          'sid',
          'volume',
          'mute',
          'speed',
          'track-list',
        ]
        props.forEach((p, idx) => this.send(['observe_property', idx + 1, p]))
        return
      }
      await new Promise((r) => setTimeout(r, 80))
    }
  }
  handleData(chunk) {
    this.buffer += chunk
    let nl
    while ((nl = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, nl).trim()
      this.buffer = this.buffer.slice(nl + 1)
      if (!line) continue
      try {
        const msg = JSON.parse(line)
        this.handleMessage(msg)
      } catch {}
    }
  }
  handleMessage(msg) {
    if (msg.event === 'end-file' && msg.reason === 'eof') {
      this.state.ended = true
      this.emit()
      return
    }
    if (msg.event !== 'property-change') return
    const { name, data } = msg
    if (name === 'time-pos' && typeof data === 'number') this.state.time = data
    else if (name === 'duration' && typeof data === 'number') this.state.duration = data
    else if (name === 'pause' && typeof data === 'boolean') this.state.paused = data
    else if (name === 'aid') this.state.aid = data || 0
    else if (name === 'sid') this.state.sid = data === false || !data ? 'no' : data
    else if (name === 'volume' && typeof data === 'number') this.state.volume = Math.round(data)
    else if (name === 'mute' && typeof data === 'boolean') this.state.muted = data
    else if (name === 'speed' && typeof data === 'number') this.state.speed = data
    else if (name === 'track-list' && Array.isArray(data)) {
      this.state.audioTracks = data
        .filter((t) => t.type === 'audio')
        .map((t) => ({
          id: t.id,
          label: [
            t.lang ? t.lang.toUpperCase() : '',
            t.title || '',
            t.codec ? '(' + t.codec.toUpperCase() + ')' : '',
          ]
            .filter(Boolean)
            .join(' · ') || 'Audio ' + t.id,
          selected: Boolean(t.selected),
        }))
      this.state.subtitleTracks = data
        .filter((t) => t.type === 'sub')
        .map((t) => ({
          id: t.id,
          label: [
            t.lang ? t.lang.toUpperCase() : '',
            t.title || '',
            t.external ? '(External)' : '',
          ]
            .filter(Boolean)
            .join(' · ') || 'Subtitle ' + t.id,
          selected: Boolean(t.selected),
        }))
    } else return
    this.emit()
  }
  command(cmd, arg) {
    if (!this.state.active) return
    if (cmd === 'toggle-pause') this.send(['cycle', 'pause'])
    else if (cmd === 'seek') this.send(['seek', Number(arg) || 0, 'absolute'])
    else if (cmd === 'seek-rel') this.send(['seek', Number(arg) || 0, 'relative'])
    else if (cmd === 'set-audio') this.send(['set_property', 'aid', Number(arg) || 1])
    else if (cmd === 'set-sub')
      this.send(['set_property', 'sid', arg === 'no' || !arg ? 'no' : Number(arg)])
    else if (cmd === 'add-sub' && typeof arg === 'string') this.send(['sub-add', arg, 'select'])
    else if (cmd === 'set-volume') this.send(['set_property', 'volume', Number(arg) || 0])
    else if (cmd === 'toggle-mute') this.send(['cycle', 'mute'])
    else if (cmd === 'set-speed') this.send(['set_property', 'speed', Number(arg) || 1])
    else if (cmd === 'toggle-fullscreen') this.send(['cycle', 'fullscreen'])
    else if (cmd === 'set-fullscreen') this.send(['set_property', 'fullscreen', Boolean(arg)])
    else if (cmd === 'set-geometry' && typeof arg === 'string')
      this.send(['set_property', 'geometry', arg])
    else if (cmd === 'set-ontop') this.send(['set_property', 'ontop', Boolean(arg)])
    else if (cmd === 'set-minimized') this.send(['set_property', 'window-minimized', Boolean(arg)])
    else if (cmd === 'set-sub-style' && arg && typeof arg === 'object') {
      const sizeMap = { Small: 34, Medium: 44, Large: 58 }
      const colorMap = { White: '#FFFFFFFF', Yellow: '#FFFFE975', Cyan: '#FF00FFFF' }
      if (arg.subsize && sizeMap[arg.subsize])
        this.send(['set_property', 'sub-font-size', sizeMap[arg.subsize]])
      if (arg.subcolor && colorMap[arg.subcolor])
        this.send(['set_property', 'sub-color', colorMap[arg.subcolor]])
      if (typeof arg.subback === 'boolean')
        this.send(['set_property', 'sub-back-color', arg.subback ? '#B0000000' : '#00000000'])
    }
  }
}
