import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointer,
} from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  AudioLines,
  Captions,
  Check,
  Lock,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Settings,
  SkipForward,
  Unlock,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { request, useMedia } from './service'
import { useStore, useProfile } from './store'
import { type Media, type SubtitleTrack } from './catalog'
import { IconBtn, Empty, urlFor } from './ui'
import './settings.css'
import './player.css'

const time = (v: number) =>
  [...(v >= 3600 ? [Math.floor(v / 3600)] : []), Math.floor(v / 60) % 60, Math.floor(v) % 60]
    .map((x) => String(x).padStart(2, '0'))
    .join(':')

function qualityTier(w: number, h: number) {
  if (w >= 3800 || h >= 2000) return 2160
  if (w >= 2500 || h >= 1400) return 1440
  if (w >= 1800 || h >= 1000) return 1080
  if (w >= 1200 || h >= 700) return 720
  if (w >= 800 || h >= 460) return 480
  return h || 0
}

type BrowserVideo = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void
  webkitSupportsFullscreen?: boolean
  webkitAudioDecodedByteCount?: number
  mozHasAudio?: boolean
}
type ParsedCue = { start: number; end: number; text: string }
type LocalSubtitle = SubtitleTrack & { local: true; cues: ParsedCue[] }
type AnySubtitle = SubtitleTrack | LocalSubtitle

const unsupportedContainers = new Set([
  '.avi',
  '.wmv',
  '.flv',
  '.mpg',
  '.mpeg',
  '.m2ts',
  '.3gp',
])

function isSafariBrowser() {
  return (
    typeof navigator !== 'undefined' &&
    /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent)
  )
}

function probeDirectMime(mime: string) {
  if (typeof document === 'undefined') return false
  return document.createElement('video').canPlayType(mime) === 'probably'
}

function probeMseMime(mime: string) {
  if (typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported(mime)) return true
  if (isSafariBrowser()) return probeDirectMime(mime)
  return false
}

function browserSupportsHevc(pixFmt = '', mse = false) {
  const probe = mse ? probeMseMime : (m: string) => probeDirectMime(m) || probeMseMime(m)
  if (/(10|12)(le|be)?$/.test(pixFmt)) {
    return (
      probe('video/mp4; codecs="hvc1.2.4.L153.B0"') ||
      probe('video/mp4; codecs="hev1.2.4.L153.B0"')
    )
  }
  return (
    probe('video/mp4; codecs="hvc1.1.6.L93.B0"') ||
    probe('video/mp4; codecs="hev1.1.6.L93.B0"')
  )
}

function videoPassthroughSupported(media: Media) {
  const vcodec = (media.codec || '').toLowerCase()
  const pixFmt = (media.pixFmt || '').toLowerCase()
  if (!vcodec) return false
  if (vcodec === 'h264') {
    if (/(10|12|14|16)(le|be)?$/.test(pixFmt) || pixFmt.includes('422') || pixFmt.includes('444'))
      return false
    return probeMseMime('video/mp4; codecs="avc1.640028"')
  }
  if (vcodec === 'hevc' || vcodec === 'h265') return browserSupportsHevc(pixFmt, true)
  if (vcodec === 'vp9') return probeMseMime('video/mp4; codecs="vp09.00.10.08"')
  if (vcodec === 'av1') return probeMseMime('video/mp4; codecs="av01.0.04M.08"')
  return false
}

function directPlayCheck(
  media: Media,
  audioIdx: number,
  selectedSub: AnySubtitle | undefined,
): { ok: boolean; reason: string } {
  const ext = '.' + (media.file.split('.').pop()?.toLowerCase() || '')
  const safari = isSafariBrowser()
  if (unsupportedContainers.has(ext)) return { ok: false, reason: 'container' }
  if (safari && (ext === '.mkv' || ext === '.ogv')) return { ok: false, reason: 'container' }

  const vcodec = (media.codec || '').toLowerCase()
  const pixFmt = (media.pixFmt || '').toLowerCase()
  if (vcodec) {
    if (vcodec === 'h264') {
      if (/(10|12|14|16)(le|be)?$/.test(pixFmt) || pixFmt.includes('422') || pixFmt.includes('444'))
        return { ok: false, reason: 'video' }
    } else if (vcodec === 'hevc' || vcodec === 'h265') {
      if (!browserSupportsHevc(pixFmt, false)) return { ok: false, reason: 'video' }
    } else if (vcodec === 'vp9') {
      if (!probeDirectMime('video/webm; codecs="vp9"')) return { ok: false, reason: 'video' }
    } else if (vcodec === 'vp8') {
      if (!probeDirectMime('video/webm; codecs="vp8"')) return { ok: false, reason: 'video' }
    } else if (vcodec === 'av1') {
      if (!probeDirectMime('video/mp4; codecs="av01.0.04M.08"')) return { ok: false, reason: 'video' }
    } else {
      return { ok: false, reason: 'video' }
    }
  }

  const audioTracks = media.audioTracks || []
  if (audioTracks.length) {
    const defaultCount = audioTracks.filter((t) => t.default).length
    const containerDefault = Math.max(
      0,
      audioTracks.findIndex((t) => t.default),
    )
    if (audioTracks.length > 1 && (audioIdx !== containerDefault || defaultCount > 1))
      return { ok: false, reason: 'audio-track' }
    const selectedAudio = audioTracks[audioIdx]
    if (selectedAudio) {
      if (!selectedAudio.directPlayable) return { ok: false, reason: 'audio-codec' }
      const acodec = selectedAudio.codec.toLowerCase()
      if (safari && !['aac', 'mp3', 'opus'].includes(acodec))
        return { ok: false, reason: 'audio-codec' }
      if (['.mp4', '.m4v', '.mov'].includes(ext) && acodec === 'vorbis')
        return { ok: false, reason: 'audio-codec' }
    }
  }

  if (selectedSub && selectedSub.bitmap) return { ok: false, reason: 'subtitle-burn' }
  return { ok: true, reason: '' }
}

function parseTimestamp(raw: string): number {
  const clean = raw.trim().replace(',', '.')
  const parts = clean.split(':')
  if (parts.length === 3)
    return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2])
  if (parts.length === 2) return Number(parts[0]) * 60 + Number(parts[1])
  return NaN
}

function parseSubtitleText(raw: string): ParsedCue[] {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const blocks = text.trim().split(/\n{2,}/)
  const cues: ParsedCue[] = []
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '')
    const timeIdx = lines.findIndex((l) => l.includes('-->'))
    if (timeIdx < 0) continue
    const [left, right] = lines[timeIdx].split('-->')
    if (!left || !right) continue
    const start = parseTimestamp(left)
    const end = parseTimestamp(right.trim().split(/\s+/)[0])
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue
    const body = lines
      .slice(timeIdx + 1)
      .join('\n')
      .replace(/\{\\[^}]*\}/g, '')
      .trim()
    if (body) cues.push({ start, end, text: body })
  }
  return cues
}

type NativeTrack = { id: number; label: string; selected: boolean }
type NativeMpvState = {
  active: boolean
  mediaId: number
  title: string
  paused: boolean
  time: number
  duration: number
  volume: number
  muted: boolean
  speed: number
  aid: number
  sid: number | 'no'
  audioTracks: NativeTrack[]
  subtitleTracks: NativeTrack[]
  ended: boolean
}
type DesktopBridge = {
  hasNativePlayer: () => Promise<boolean>
  open: (opts: {
    id: number
    title: string
    startSeconds?: number
    speed?: number
    volume?: number
  }) => Promise<NativeMpvState>
  command: (cmd: string, arg?: unknown) => Promise<boolean>
  pickSubtitle: () => Promise<boolean>
  toggleFullscreen: () => Promise<boolean>
  isFullscreen: () => Promise<boolean>
  stop: () => Promise<void>
  getState: () => Promise<NativeMpvState>
  onState: (cb: (state: NativeMpvState) => void) => () => void
  onFullscreen: (cb: (full: boolean) => void) => () => void
}
declare global {
  interface Window {
    reelroomDesktop?: DesktopBridge
  }
}

export default function Player() {
  const { key = '' } = useParams(),
    [params] = useSearchParams(),
    { prefs } = useProfile(),
    m = useMedia().find((item) => item.id === Number(key.split('-')[0]))
  const [forceBrowser, setForceBrowser] = useState(
    params.has('browser') || params.has('compatible'),
  )
  const useNative =
    typeof window !== 'undefined' &&
    Boolean(window.reelroomDesktop) &&
    (prefs.nativePlayer ?? true) &&
    !forceBrowser
  return !m ? (
    <Empty title="Media unavailable" text="Choose a video from the shared library.">
      <Link to="/library" className="btn primary">
        My Library
      </Link>
    </Empty>
  ) : useNative ? (
    <NativeCinema key={key} m={m} item={key} onFallback={() => setForceBrowser(true)} />
  ) : (
    <Cinema key={key} m={m} item={key} />
  )
}

function NativeCinema({
  m,
  item,
  onFallback,
}: {
  m: Media
  item: string
  onFallback: () => void
}) {
  const nav = useNavigate(),
    [params] = useSearchParams(),
    { progress, prefs } = useProfile(),
    { save, pref } = useStore()
  const ep = m.series
  const next = useMedia()
    .filter(
      (x) =>
        ep &&
        x.series === ep &&
        x.source === m.source &&
        (x.season > m.season || (x.season === m.season && x.episode > m.episode)),
    )
    .sort((a, b) => a.season - b.season || a.episode - b.episode)[0]

  const [mpv, setMpv] = useState<NativeMpvState | null>(null)
  const [menu, panel] = useState<'settings' | 'audio' | 'captions' | ''>('')
  const [visible, show] = useState(true)
  const [full, setFull] = useState(false)
  const [hover, peek] = useState(-1)
  const [message, tell] = useState('')
  const [err, setErr] = useState('')
  const launchedRef = useRef(false)
  const lastSavedRef = useRef(-1)
  const hideTimer = useRef(0)
  const statusTimer = useRef(0)

  function flash(t: string) {
    clearTimeout(statusTimer.current)
    tell(t)
    statusTimer.current = window.setTimeout(() => tell(''), 1400)
  }
  function wake() {
    show(true)
    clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(() => show(false), 2600)
  }
  function goBack() {
    void window.reelroomDesktop?.stop()
    if (window.history.state?.idx) nav(-1)
    else nav('/title/' + m.id, { replace: true })
  }

  useEffect(() => {
    document.documentElement.classList.add('nativeVideo')
    return () => {
      document.documentElement.classList.remove('nativeVideo')
      clearTimeout(hideTimer.current)
      clearTimeout(statusTimer.current)
    }
  }, [])

  useEffect(() => {
    const bridge = window.reelroomDesktop
    if (!bridge) {
      onFallback()
      return
    }
    let live = true
    void bridge.isFullscreen?.().then((f) => live && setFull(Boolean(f)))
    const offFull = bridge.onFullscreen?.((f) => live && setFull(Boolean(f)))
    const off = bridge.onState((st) => {
      if (!live) return
      setMpv(st)
      if (st.duration > 0 && st.time > 0) {
        const sec = Math.floor(st.time)
        if (sec !== lastSavedRef.current) {
          lastSavedRef.current = sec
          save(item, st.ended ? 1 : Math.min(0.999, st.time / st.duration))
        }
      }
      if (st.ended) {
        save(item, 1)
        if (next && prefs.next) {
          nav(urlFor(next, undefined, true), { replace: true })
          return
        }
      }
      if (launchedRef.current && !st.active) {
        if (window.history.state?.idx) nav(-1)
        else nav('/title/' + m.id, { replace: true })
      }
    })
    ;(async () => {
      try {
        const available = await bridge.hasNativePlayer()
        if (!live) return
        if (!available) {
          onFallback()
          return
        }
        const frac = params.has('restart') ? 0 : progress[item]?.fraction || 0
        const startSeconds = frac > 0 && frac < 1 && m.duration > 0 ? frac * m.duration : 0
        const initial = await bridge.open({
          id: m.id,
          title: m.series ? m.series + ' · ' + m.title : m.title,
          startSeconds,
          speed: +prefs.speed || 1,
          volume: 1,
        })
        if (!live) return
        launchedRef.current = true
        setMpv(initial)
        wake()
      } catch (e) {
        if (!live) return
        setErr((e as Error).message || 'Could not start native player.')
      }
    })()
    return () => {
      live = false
      off()
      offFull?.()
      void bridge.stop()
    }
  }, [m.id])

  // Sync ReelRoom subtitle appearance settings into mpv live
  useEffect(() => {
    if (!mpv?.active) return
    void window.reelroomDesktop?.command('set-sub-style', {
      subsize: prefs.subsize,
      subcolor: prefs.subcolor,
      subback: prefs.subback,
    })
  }, [mpv?.active, prefs.subsize, prefs.subcolor, prefs.subback])

  // Keyboard shortcuts for embedded native mpv
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (menu) panel('')
        else if (full) void window.reelroomDesktop?.toggleFullscreen()
        else goBack()
        return
      }
      if (e.key === 'Tab') wake()
      if (
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLInputElement ||
        (e.key === ' ' && e.target instanceof HTMLButtonElement)
      )
        return
      const k = e.key.toLowerCase()
      const b = window.reelroomDesktop
      if (!b) return
      if (k === ' ' || k === 'k') {
        e.preventDefault()
        void b.command('toggle-pause')
        wake()
      } else if (k === 'j' || k === 'arrowleft') {
        void b.command('seek-rel', -10)
        flash('-10 s')
        wake()
      } else if (k === 'l' || k === 'arrowright') {
        void b.command('seek-rel', 10)
        flash('+10 s')
        wake()
      } else if (k === 'm') {
        void b.command('toggle-mute')
        wake()
      } else if (k === 'f') {
        void b.toggleFullscreen()
      } else if (k === 'c' && mpv?.subtitleTracks?.length) {
        if (mpv.sid && mpv.sid !== 'no') {
          void b.command('set-sub', 'no')
          flash('Subtitles off')
        } else {
          void b.command('set-sub', mpv.subtitleTracks[0].id)
          flash('Subtitles · ' + mpv.subtitleTracks[0].label)
        }
      }
    }
    addEventListener('keydown', fn)
    return () => removeEventListener('keydown', fn)
  })

  const bridge = window.reelroomDesktop
  const dur = mpv?.duration || m.duration || 0
  const cur = mpv?.time || 0
  const pct = dur ? Math.min(100, (cur / dur) * 100) : 0
  const audioTracks = mpv?.audioTracks || []
  const subTracks = mpv?.subtitleTracks || []
  const vol = mpv?.muted ? 0 : (mpv?.volume ?? 100) / 100
  const speed = mpv?.speed || 1
  const currentAudio = audioTracks.find((t) => t.id === mpv?.aid || t.selected)
  const controls = visible || Boolean(mpv?.paused) || !!menu || !!err

  return (
    <div
      className={'cinema nativeOverlay ' + (controls ? 'awake' : '')}
      onMouseMove={wake}
      onFocus={wake}
    >
      <div
        className="touchLayer"
        onClick={() => {
          if (menu) panel('')
          else {
            void bridge?.command('toggle-pause')
            wake()
          }
        }}
        onDoubleClick={() => void bridge?.toggleFullscreen()}
      />
      {message && <div className="playerFlash">{message}</div>}
      {err ? (
        <div className="playerError">
          <h2>Native engine unavailable</h2>
          <p>{err}</p>
          <div className="actions">
            <button className="btn glass" onClick={goBack}>
              Go back
            </button>
            <button className="btn primary" onClick={onFallback}>
              Use browser player
            </button>
          </div>
        </div>
      ) : (
        <div className="hud" inert={!controls}>
          <div className="playerTop">
            <IconBtn label="Back" className="circle" onClick={goBack}>
              <ArrowLeft />
            </IconBtn>
            <div>
              <h2>{m.series ? m.series + ' · ' + m.title : m.title}</h2>
              <small>
                Native 4K Engine · Zero transcoding
                {currentAudio ? ' · ' + currentAudio.label : ''}
              </small>
            </div>
            {m.quality && <b className="resolution">{m.quality}</b>}
          </div>
          {!menu && (
            <div className="playerMiddle">
              <IconBtn label="Rewind 10 seconds" onClick={() => void bridge?.command('seek-rel', -10)}>
                <RotateCcw />
                <small>10</small>
              </IconBtn>
              <IconBtn
                label={mpv?.paused ? 'Play' : 'Pause'}
                className="mainPlay"
                onClick={() => void bridge?.command('toggle-pause')}
              >
                {!mpv ? (
                  <i className="spinner" />
                ) : mpv.paused ? (
                  <Play fill="white" />
                ) : (
                  <Pause fill="white" />
                )}
              </IconBtn>
              <IconBtn label="Forward 10 seconds" onClick={() => void bridge?.command('seek-rel', 10)}>
                <RotateCw />
                <small>10</small>
              </IconBtn>
            </div>
          )}
          <div className="playerBottom">
            {!!dur && (
              <div className="seek">
                <div>
                  <i style={{ width: '100%' }} />
                  <b style={{ width: pct + '%' }} />
                </div>
                <input
                  aria-label="Seek"
                  type="range"
                  min={0}
                  max={dur}
                  step="1"
                  value={cur}
                  onPointerMove={(e) => {
                    const b = e.currentTarget.getBoundingClientRect()
                    peek(Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)))
                  }}
                  onPointerLeave={() => peek(-1)}
                  onChange={(e) => void bridge?.command('seek', Number(e.target.value))}
                />
                {hover >= 0 && (
                  <span style={{ left: 'clamp(70px,' + hover * 100 + '%,100% - 70px)' }}>
                    {time(hover * dur)}
                  </span>
                )}
              </div>
            )}
            <div className="playerTools">
              <span>
                {time(cur)}
                {dur > 0 && ' / −' + time(Math.max(0, dur - cur))}
              </span>
              <IconBtn
                label={mpv?.muted ? 'Unmute' : 'Mute'}
                onClick={() => void bridge?.command('toggle-mute')}
              >
                {mpv?.muted || !vol ? <VolumeX /> : <Volume2 />}
              </IconBtn>
              <input
                type="range"
                aria-label="Volume"
                min="0"
                max="1.3"
                step=".01"
                value={vol}
                onChange={(e) => void bridge?.command('set-volume', Math.round(+e.target.value * 100))}
              />
              <div className="ml-auto flex items-center">
                {next && (
                  <IconBtn
                    label="Next episode"
                    onClick={() => nav(urlFor(next, undefined, true), { replace: true })}
                  >
                    <SkipForward />
                  </IconBtn>
                )}
                <IconBtn
                  className="speed"
                  label="Playback speed"
                  onClick={() => panel(menu === 'settings' ? '' : 'settings')}
                >
                  {speed}×
                </IconBtn>
                {!!audioTracks.length && (
                  <IconBtn
                    label="Audio track"
                    className={'trackBtn' + (menu === 'audio' ? ' active' : '')}
                    onClick={() => panel(menu === 'audio' ? '' : 'audio')}
                  >
                    <AudioLines />
                  </IconBtn>
                )}
                <IconBtn
                  label="Subtitles"
                  className={'cc' + ((mpv?.sid && mpv.sid !== 'no') || menu === 'captions' ? ' active' : '')}
                  onClick={() => panel(menu === 'captions' ? '' : 'captions')}
                >
                  <Captions />
                </IconBtn>
                <IconBtn
                  label="Player settings"
                  className={menu === 'settings' ? 'active' : ''}
                  onClick={() => panel(menu === 'settings' ? '' : 'settings')}
                >
                  <Settings />
                </IconBtn>
                <IconBtn
                  label="Fullscreen"
                  onClick={() => void bridge?.toggleFullscreen()}
                >
                  {full ? <Minimize /> : <Maximize />}
                </IconBtn>
              </div>
            </div>
          </div>
          {menu && (
            <div className="playerMenu">
              <div>
                <h3>
                  {menu === 'settings'
                    ? 'Playback'
                    : menu === 'audio'
                      ? 'Audio track'
                      : 'Subtitles'}
                </h3>
                <IconBtn label="Close settings" onClick={() => panel('')}>
                  <X />
                </IconBtn>
              </div>
              {menu === 'audio' && (
                <div className="trackList">
                  {audioTracks.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={'trackOption' + (mpv?.aid === t.id ? ' selected' : '')}
                      onClick={() => {
                        void bridge?.command('set-audio', t.id)
                        panel('')
                      }}
                    >
                      <span>{t.label}</span>
                      {mpv?.aid === t.id && <Check size={16} />}
                    </button>
                  ))}
                </div>
              )}
              {menu === 'captions' && (
                <>
                  <div className="trackList">
                    <button
                      type="button"
                      className={'trackOption' + (!mpv?.sid || mpv.sid === 'no' ? ' selected' : '')}
                      onClick={() => {
                        void bridge?.command('set-sub', 'no')
                        panel('')
                      }}
                    >
                      <span>Off</span>
                      {(!mpv?.sid || mpv.sid === 'no') && <Check size={16} />}
                    </button>
                    {subTracks.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        className={'trackOption' + (mpv?.sid === t.id ? ' selected' : '')}
                        onClick={() => {
                          void bridge?.command('set-sub', t.id)
                          panel('')
                        }}
                      >
                        <span>{t.label}</span>
                        {mpv?.sid === t.id && <Check size={16} />}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="trackOption uploadSub"
                      onClick={() => void bridge?.pickSubtitle()}
                    >
                      <Upload size={16} />
                      <span>Load subtitle file (.srt, .vtt, .ass)</span>
                    </button>
                  </div>
                  <label>
                    Text size
                    <select value={prefs.subsize} onChange={(e) => pref({ subsize: e.target.value })}>
                      <option>Small</option>
                      <option>Medium</option>
                      <option>Large</option>
                    </select>
                  </label>
                  <label>
                    Color
                    <select value={prefs.subcolor} onChange={(e) => pref({ subcolor: e.target.value })}>
                      <option>White</option>
                      <option>Yellow</option>
                      <option>Cyan</option>
                    </select>
                  </label>
                  <label>
                    Background
                    <input
                      className="toggle"
                      type="checkbox"
                      checked={prefs.subback}
                      onChange={(e) => pref({ subback: e.target.checked })}
                    />
                  </label>
                </>
              )}
              {menu === 'settings' && (
                <>
                  <label>
                    Speed
                    <select
                      value={speed}
                      onChange={(e) => void bridge?.command('set-speed', +e.target.value)}
                    >
                      {[0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => (
                        <option key={s} value={s}>
                          {s}×
                        </option>
                      ))}
                    </select>
                  </label>
                  {ep && (
                    <label>
                      Autoplay next
                      <input
                        className="toggle"
                        type="checkbox"
                        checked={prefs.next}
                        onChange={(e) => pref({ next: e.target.checked })}
                      />
                    </label>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function Cinema({ m, item }: { m: Media; item: string }) {
  const nav = useNavigate(),
    [params] = useSearchParams(),
    { progress, prefs } = useProfile(),
    { save, pref } = useStore()
  const surface = useRef<HTMLDivElement>(null),
    video = useRef<BrowserVideo>(null),
    glow = useRef<HTMLCanvasElement>(null),
    fileInput = useRef<HTMLInputElement>(null),
    trackRef = useRef<HTMLTrackElement>(null)

  const ep = m.series
  const next = useMedia()
    .filter(
      (x) =>
        ep &&
        x.series === ep &&
        x.source === m.source &&
        (x.season > m.season || (x.season === m.season && x.episode > m.episode)),
    )
    .sort((a, b) => a.season - b.season || a.episode - b.episode)[0]

  const [media, setMedia] = useState<Media>(m)
  const [ready, setReady] = useState(false)
  const [compatMode, setCompatMode] = useState<'auto' | 'on' | 'off'>(
    params.has('compatible') ? 'on' : 'auto',
  )
  const [quality, setQuality] = useState(0)
  const [autoFallback, setAutoFallback] = useState(false)
  const [remuxFailed, setRemuxFailed] = useState(false)
  const [remuxOffset, setRemuxOffset] = useState(0)
  const [audioIdx, setAudioIdx] = useState(0)
  const [subId, setSubId] = useState('')
  const [subLoading, setSubLoading] = useState(false)
  const [localSubs, setLocalSubs] = useState<LocalSubtitle[]>([])
  const subLoadingTimer = useRef(0)

  const position = useRef(params.has('restart') ? 0 : progress[item]?.fraction || 0)
  const resumeSeconds = useRef(-1)
  const [visible, show] = useState(true),
    [paused, setPaused] = useState(true),
    [loading, busy] = useState(true),
    [locked, lock] = useState(false),
    [error, fail] = useState(''),
    [message, tell] = useState('')
  const [now, clock] = useState(0),
    [duration, length] = useState(m.duration || 0),
    [buffer, setBuffer] = useState(0),
    [volume, level] = useState(1),
    [muted, mute] = useState(false),
    [full, fullscreen] = useState(false)
  const [menu, panel] = useState<'settings' | 'audio' | 'captions' | ''>(''),
    [speed, rate] = useState(+prefs.speed),
    [aspect, fit] = useState<'contain' | 'cover' | 'fill'>('contain'),
    [height, resolution] = useState(0)
  const [hover, peek] = useState(-1),
    [down, count] = useState(-1),
    [retry, reload] = useState(0),
    [seekable, seek] = useState(false),
    [seekCue, setSeekCue] = useState<'left' | 'right' | ''>('')
  const seekCueTimer = useRef(0)
  const [pip, enablePip] = useState(false),
    [canFull, enableFull] = useState(false),
    [vol, enableVol] = useState(false)

  const hls = useRef<import('hls.js').default | null>(null)
  const tearingDown = useRef(false)
  const localTrackRef = useRef<TextTrack | null>(null)
  const directStartRef = useRef<number | null>(null)
  const silentCheckedRef = useRef(false)
  const fallbackAttemptedRef = useRef(false)
  const autoRetryCountRef = useRef(0)
  const autoRetryTimerRef = useRef(0)
  const hide = useRef(0),
    status = useRef(0),
    holding = useRef(0),
    tap = useRef(0),
    lastTap = useRef(0),
    wasPlaying = useRef(true),
    held = useRef(false),
    lastStored = useRef(-1)

  const audioTracks = media.audioTracks || []
  const allSubtitles: AnySubtitle[] = useMemo(
    () => [...(media.subtitles || []), ...localSubs],
    [media.subtitles, localSubs],
  )
  const activeSub = allSubtitles.find((s) => s.id === subId)
  const activeLocalSub = activeSub && 'local' in activeSub ? activeSub : undefined
  const activeServerSub = activeSub && !('local' in activeSub) && !activeSub.bitmap ? activeSub : undefined
  const activeBitmapSub = activeSub && !('local' in activeSub) && activeSub.bitmap ? activeSub : undefined

  const canConvert = !!media.preview && media.duration > 0 && media.duration <= 604800
  const canPassthrough = useMemo(() => videoPassthroughSupported(media), [media])
  const directCheck = useMemo(
    () => directPlayCheck(media, audioIdx, activeSub),
    [media, audioIdx, activeSub],
  )
  const sourceHeight = Number.parseInt(media.quality, 10) || height || 0
  const qualityChoices = useMemo(() => {
    if (!canConvert) return [0]
    const tiers = [1080, 720, 480].filter((q) => !sourceHeight || sourceHeight > q)
    return [0, ...tiers]
  }, [canConvert, sourceHeight])

  const playbackMode: 'direct' | 'remux' | 'transcode' = (() => {
    if (!canConvert) return 'direct'
    if (quality > 0) return 'transcode'
    if (activeBitmapSub) return 'transcode'
    if (compatMode === 'on') return 'transcode'
    if (compatMode === 'off') {
      if (!directCheck.ok && ['audio-codec', 'audio-track'].includes(directCheck.reason) && !remuxFailed)
        return 'remux'
      return 'direct'
    }
    if (!autoFallback && directCheck.ok) return 'direct'
    if (!remuxFailed && canPassthrough && directCheck.reason !== 'video') return 'remux'
    return 'transcode'
  })()
  const useHls = playbackMode !== 'direct'
  const streamOffset = useHls ? remuxOffset : 0
  const compatReason =
    playbackMode === 'direct'
      ? ''
      : playbackMode === 'remux'
        ? directCheck.reason === 'audio-track'
          ? 'Original video · Selected audio'
          : 'Original video · Compatible audio'
        : quality > 0
          ? quality + 'p'
          : compatMode === 'on'
            ? 'Compatibility mode'
            : directCheck.reason === 'subtitle-burn'
              ? 'Burned-in subtitles'
              : 'Compatible format'

  const src = useMemo(() => {
    if (playbackMode === 'direct') return media.url
    const audioPart = audioTracks.length ? 'a' + audioIdx : 'an'
    if (playbackMode === 'remux')
      return '/remux/' + media.id + '/c/' + audioPart + '/t' + remuxOffset + '/index.m3u8'
    const subPart = activeBitmapSub ? '-s' + activeBitmapSub.streamIndex : ''
    const qualityPart = quality > 0 ? '-q' + quality : ''
    return (
      '/remux/' +
      media.id +
      '/x' +
      subPart +
      qualityPart +
      '/' +
      audioPart +
      '/t' +
      remuxOffset +
      '/index.m3u8'
    )
  }, [
    playbackMode,
    media.url,
    media.id,
    audioTracks.length,
    audioIdx,
    remuxOffset,
    activeBitmapSub,
    quality,
  ])

  const capable =
    !!window.CanvasRenderingContext2D &&
    navigator.hardwareConcurrency >= 4 &&
    !prefs.reduced &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches
  const ambient = capable && prefs.ambient
  const controls = visible || paused || !!menu || !!error

  function flash(t: string) {
    clearTimeout(status.current)
    tell(t)
    status.current = window.setTimeout(() => tell(''), 1600)
  }
  function wake() {
    show(true)
    clearTimeout(hide.current)
    hide.current = window.setTimeout(() => show(false), 2800)
  }
  function goBack() {
    if (window.history.state?.idx) nav(-1)
    else nav('/title/' + m.id, { replace: true })
  }
  function play() {
    const v = video.current
    if (!v) return
    v.play().catch((e) => {
      if (e.name === 'NotAllowedError') {
        busy(false)
        flash('Press play to start')
      }
    })
  }
  function toggle() {
    const v = video.current
    if (!v) return
    if (v.paused) {
      count(-1)
      play()
    } else v.pause()
    wake()
  }
  function seekTo(targetSec: number) {
    const v = video.current
    if (!v) return
    const total = useHls ? media.duration || duration : duration || media.duration
    const clamped = Math.max(0, Math.min(targetSec, total > 0.5 ? total - 0.5 : total))
    if (useHls) {
      const localEnd = v.seekable.length ? v.seekable.end(v.seekable.length - 1) : 0
      if (clamped >= remuxOffset && localEnd > 0 && clamped <= remuxOffset + localEnd) {
        v.currentTime = clamped - remuxOffset
      } else {
        wasPlaying.current = !v.paused
        const nextOffset = Math.floor(clamped)
        resumeSeconds.current = nextOffset
        setRemuxOffset(nextOffset)
        clock(nextOffset)
      }
      wake()
      return
    }
    if (!v.seekable.length) return
    v.currentTime = Math.max(
      v.seekable.start(0),
      Math.min(clamped, v.seekable.end(v.seekable.length - 1)),
    )
    wake()
  }
  function move(delta: number) {
    const v = video.current
    if (!v) return
    if (!useHls && !v.seekable.length) return
    seekTo(streamOffset + v.currentTime + delta)
    flash((delta > 0 ? '+' : '') + delta + ' s')
  }
  function nextEpisode() {
    if (next) nav(urlFor(next, undefined, true), { replace: true })
  }
  const isTouch =
    typeof window !== 'undefined' &&
    (matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0)

  async function lockOrientation(mode: 'landscape' | 'unlock') {
    const orient = screen.orientation as ScreenOrientation & {
      lock?: (o: string) => Promise<void>
      unlock?: () => void
    }
    try {
      if (mode === 'landscape' && orient?.lock) {
        await orient.lock('landscape')
        return true
      }
      if (mode === 'unlock' && orient?.unlock) {
        orient.unlock()
        return true
      }
    } catch {}
    return false
  }
  async function expand() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen()
        await lockOrientation('unlock')
      } else if (document.fullscreenEnabled && surface.current?.requestFullscreen) {
        await surface.current.requestFullscreen()
        if (isTouch) await lockOrientation('landscape')
      } else {
        video.current?.webkitEnterFullscreen?.()
      }
    } catch {
      flash('Fullscreen unavailable')
    }
  }
  function record(v: HTMLVideoElement, force = false) {
    const total = useHls ? media.duration : v.duration
    const current = streamOffset + v.currentTime
    if (!total || !isFinite(total) || !current) return
    const f = v.ended ? 1 : Math.min(0.999, current / total)
    position.current = f
    if (force || Math.floor(current) !== lastStored.current) {
      save(item, f)
      lastStored.current = Math.floor(current)
    }
  }
  function capturePosition(keepPlaying?: boolean) {
    const v = video.current
    if (!v) return
    const current = streamOffset + v.currentTime
    if (current > 0) {
      resumeSeconds.current = current
      setRemuxOffset(Math.floor(current))
      record(v, true)
    }
    wasPlaying.current = keepPlaying ?? !v.paused
  }
  function chooseAudio(nextIdx: number) {
    if (nextIdx === audioIdx) return
    capturePosition()
    setAudioIdx(nextIdx)
    const chosen = audioTracks[nextIdx]
    if (chosen) flash('Audio · ' + chosen.label)
  }
  function startSubLoading() {
    clearTimeout(subLoadingTimer.current)
    setSubLoading(false)
    subLoadingTimer.current = window.setTimeout(() => setSubLoading(true), 400)
  }
  function stopSubLoading() {
    clearTimeout(subLoadingTimer.current)
    setSubLoading(false)
  }
  function chooseSubtitle(nextId: string) {
    const nextTrack = allSubtitles.find((s) => s.id === nextId)
    if (nextTrack?.bitmap && !canConvert) {
      flash('Image subtitles require FFmpeg')
      return
    }
    const switchingBitmap =
      Boolean(activeBitmapSub) !== Boolean(nextTrack?.bitmap) ||
      (activeBitmapSub && nextTrack?.bitmap && activeBitmapSub.id !== nextTrack.id)
    if (switchingBitmap) capturePosition()
    setSubId(nextId)
    if (nextTrack && !('local' in nextTrack) && !nextTrack.bitmap) startSubLoading()
    else stopSubLoading()
    pref({ subtitles: nextTrack ? nextTrack.languageName || nextTrack.label : 'Off' })
    flash(nextTrack ? 'Subtitles · ' + nextTrack.label : 'Subtitles off')
  }
  async function onSubtitleFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const text = await file.text()
      const cues = parseSubtitleText(text)
      if (!cues.length) {
        flash('No subtitle cues found in file')
        return
      }
      const id = 'local:' + Date.now()
      const cleanName = file.name.replace(/\.(srt|vtt)$/i, '')
      const added: LocalSubtitle = {
        id,
        streamIndex: -1,
        codec: file.name.toLowerCase().endsWith('.vtt') ? 'vtt' : 'srt',
        language: '',
        languageName: '',
        title: cleanName,
        label: cleanName + ' (Loaded)',
        default: false,
        forced: false,
        external: true,
        bitmap: false,
        local: true,
        cues,
      }
      setLocalSubs((prev) => [...prev, added])
      setSubId(id)
      setSubLoading(false)
      flash('Loaded · ' + cleanName)
    } catch {
      flash('Could not read subtitle file')
    }
  }

  // Probe full media metadata (audio tracks, embedded & sidecar subtitles, video codec) before starting playback
  useEffect(() => {
    let live = true
    request<Media>('media/' + m.id)
      .then((info) => {
        if (!live) return
        setMedia(info)
        if (info.duration) {
          length(info.duration)
          if (position.current > 0 && position.current < 1) {
            const startAt = Math.floor(position.current * info.duration)
            if (startAt > 0) setRemuxOffset(startAt)
          }
        }
        const tracks = info.audioTracks || []
        const defIdx = tracks.findIndex((t) => t.default)
        setAudioIdx(defIdx >= 0 ? defIdx : 0)
        const subs = info.subtitles || []
        if (prefs.subtitles && prefs.subtitles !== 'Off') {
          const want = prefs.subtitles.toLowerCase()
          const matched =
            subs.find((s) => s.label.toLowerCase() === want) ||
            subs.find((s) => s.languageName && s.languageName.toLowerCase() === want)
          if (matched && (!matched.bitmap || (!!info.preview && info.duration > 0))) {
            setSubId(matched.id)
            if (!matched.bitmap) startSubLoading()
          }
        }
        setReady(true)
      })
      .catch(() => {
        if (!live) return
        setReady(true)
      })
    return () => {
      live = false
    }
  }, [m.id])

  // Main playback effect
  useEffect(() => {
    if (!ready) return
    const v = video.current!
    let active = true
    let mediaRecoveries = 0
    let networkRecoveries = 0
    let retryTimer = 0
    tearingDown.current = false
    directStartRef.current = null
    silentCheckedRef.current = false
    fail('')
    busy(true)
    resolution(0)
    const check = () => {
      const activeFull = !!document.fullscreenElement
      fullscreen(activeFull)
      if (!activeFull) void lockOrientation('unlock')
    }
    document.addEventListener('fullscreenchange', check)

    const targetStart = useHls
      ? -1
      : resumeSeconds.current >= 0
        ? resumeSeconds.current
        : position.current > 0 && position.current < 1 && media.duration > 0
          ? position.current * media.duration
          : -1

    function load() {
      if (!useHls) {
        const target =
          resumeSeconds.current >= 0
            ? resumeSeconds.current
            : position.current > 0 && position.current < 1 && Number.isFinite(v.duration)
              ? position.current * v.duration
              : 0
        if (target > 0 && Number.isFinite(v.duration) && target < v.duration) {
          if (!hls.current || Math.abs(v.currentTime - target) > 1.5) v.currentTime = target
        }
      }
      resumeSeconds.current = -1
      v.playbackRate = speed
      resolution(qualityTier(v.videoWidth, v.videoHeight))
      length(
        useHls
          ? media.duration || (Number.isFinite(v.duration) ? v.duration : 0)
          : Number.isFinite(v.duration) && v.duration > 0
            ? v.duration
            : media.duration || 0,
      )
      if (useHls && media.duration > 0) seek(true)
      enableFull(!!document.fullscreenEnabled || !!v.webkitSupportsFullscreen)
      enablePip(
        !!document.pictureInPictureEnabled && !!v.requestPictureInPicture && !v.disablePictureInPicture,
      )
      try {
        const prev = v.volume
        v.volume = 0.67
        enableVol(Math.abs(v.volume - 0.67) < 0.01)
        v.volume = prev
      } catch {
        enableVol(false)
      }
      if (wasPlaying.current) play()
      else busy(false)
    }
    v.addEventListener('loadedmetadata', load)

    async function init() {
      if (/\.m3u8($|[?#])/i.test(src) && !v.canPlayType('application/vnd.apple.mpegurl')) {
        const { default: Hls } = await import('hls.js')
        if (!active) return
        if (!Hls.isSupported()) {
          fail('This browser does not support HLS playback.')
          return
        }
        const h = (hls.current = new Hls({
          startPosition: targetStart > 0 ? targetStart : -1,
          maxBufferLength: 24,
          manifestLoadingTimeOut: 30000,
          manifestLoadingMaxRetry: 4,
          manifestLoadingRetryDelay: 500,
          levelLoadingTimeOut: 30000,
          levelLoadingMaxRetry: 4,
          levelLoadingRetryDelay: 500,
          fragLoadingTimeOut: 45000,
          fragLoadingMaxRetry: 6,
          fragLoadingRetryDelay: 500,
        }))
        h.attachMedia(v)
        h.loadSource(src)
        h.on(Hls.Events.ERROR, (_, data) => {
          if (!data.fatal || !active) return
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRecoveries < 3) {
            networkRecoveries++
            clearTimeout(retryTimer)
            retryTimer = window.setTimeout(() => {
              if (active && hls.current === h) h.startLoad()
            }, 500 * networkRecoveries)
            return
          }
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveries < 3) {
            mediaRecoveries++
            h.recoverMediaError()
            return
          }
          if (playbackMode === 'remux' && compatMode !== 'off') {
            capturePosition(true)
            setRemuxFailed(true)
            flash('Switched to compatibility mode')
            return
          }
          fail('This stream is unavailable. Check the laptop connection and try again.')
        })
      } else {
        v.src = src
        v.load()
      }
    }
    init().catch(() => fail('Unable to load this media source.'))
    return () => {
      active = false
      clearTimeout(retryTimer)
      tearingDown.current = true
      const current = streamOffset + v.currentTime
      if (current > 0 && resumeSeconds.current < 0) resumeSeconds.current = current
      record(v, true)
      document.removeEventListener('fullscreenchange', check)
      v.removeEventListener('loadedmetadata', load)
      v.pause()
      if (hls.current) {
        hls.current.destroy()
        hls.current = null
      } else {
        v.removeAttribute('src')
        v.load()
      }
    }
  }, [ready, src, retry])

  // Sync active server and local text tracks
  useEffect(() => {
    const v = video.current
    if (!v || !ready) return
    if (activeLocalSub) {
      let track = localTrackRef.current
      if (!track || !Array.from(v.textTracks).includes(track)) {
        track = v.addTextTrack('subtitles', activeLocalSub.label, activeLocalSub.language || 'en')
        localTrackRef.current = track
      }
      while (track.cues && track.cues.length) track.removeCue(track.cues[0])
      for (const cue of activeLocalSub.cues) {
        const start = cue.start - streamOffset
        const end = cue.end - streamOffset
        if (end <= 0) continue
        try {
          track.addCue(new VTTCue(Math.max(0, start), end, cue.text))
        } catch {}
      }
      track.mode = 'showing'
    } else if (localTrackRef.current) {
      localTrackRef.current.mode = 'disabled'
    }

    const syncTracks = () => {
      if (!activeServerSub) stopSubLoading()
      if (trackRef.current && trackRef.current.readyState >= 2) stopSubLoading()
      for (const t of Array.from(v.textTracks)) {
        if (t === localTrackRef.current) {
          t.mode = activeLocalSub ? 'showing' : 'disabled'
        } else if (['subtitles', 'captions'].includes(t.kind)) {
          const isActive = Boolean(activeServerSub && t.label === activeServerSub.label)
          t.mode = isActive ? 'showing' : 'disabled'
          if (isActive && t.cues && t.cues.length > 0) stopSubLoading()
        }
      }
    }
    syncTracks()
    const trackEl = trackRef.current
    const onTrackReady = () => {
      stopSubLoading()
      syncTracks()
    }
    trackEl?.addEventListener('load', onTrackReady)
    trackEl?.addEventListener('error', onTrackReady)
    v.textTracks.addEventListener('addtrack', syncTracks)
    const poll = activeServerSub ? window.setInterval(syncTracks, 250) : 0
    return () => {
      if (poll) clearInterval(poll)
      trackEl?.removeEventListener('load', onTrackReady)
      trackEl?.removeEventListener('error', onTrackReady)
      v.textTracks.removeEventListener('addtrack', syncTracks)
    }
  }, [activeServerSub, activeLocalSub, ready, src, streamOffset])

  useEffect(
    () => () => {
      ;[hide, status, tap, holding, subLoadingTimer, seekCueTimer, autoRetryTimerRef].forEach((t) =>
        clearTimeout(t.current),
      )
    },
    [],
  )
  useEffect(() => {
    if (!ambient || paused) return
    const timer = setInterval(() => {
      const c = glow.current?.getContext('2d')
      if (c && video.current?.readyState && video.current.readyState > 1)
        c.drawImage(video.current, 0, 0, 40, 24)
    }, 100)
    return () => clearInterval(timer)
  }, [ambient, paused])
  useEffect(() => {
    if (down < 0) return
    if (!down) {
      nextEpisode()
      return
    }
    const timer = setTimeout(() => count(down - 1), 1000)
    return () => clearTimeout(timer)
  }, [down])
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (menu) panel('')
        else if (locked) lock(false)
        else if (!document.fullscreenElement) goBack()
        return
      }
      if (e.key === 'Tab') wake()
      if (
        locked ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLInputElement ||
        (e.key === ' ' && e.target instanceof HTMLButtonElement)
      )
        return
      const k = e.key.toLowerCase(),
        v = video.current
      if (!v) return
      if (k === ' ' || k === 'k') {
        e.preventDefault()
        toggle()
      } else if (k === 'j' || k === 'arrowleft') move(-10)
      else if (k === 'l' || k === 'arrowright') move(10)
      else if (k === 'm') v.muted = !v.muted
      else if (k === 'f' && canFull) expand()
      else if (k === 'c' && allSubtitles.length) {
        if (subId) chooseSubtitle('')
        else chooseSubtitle(allSubtitles[0].id)
      }
    }
    addEventListener('keydown', fn)
    return () => removeEventListener('keydown', fn)
  })

  function press(e: ReactPointer) {
    if (locked) return
    held.current = false
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    holding.current = window.setTimeout(() => {
      if (video.current && !video.current.paused) {
        video.current.playbackRate = 2
        held.current = true
        flash('2× speed')
      }
    }, 500)
  }
  function release(e: ReactPointer) {
    clearTimeout(holding.current)
    if (held.current) {
      video.current!.playbackRate = speed
      held.current = false
      tell('')
      return
    }
    if (e.type === 'pointercancel') return
    if (locked) {
      wake()
      return
    }
    if (menu) {
      panel('')
      return
    }
    const now = performance.now()
    if (e.pointerType === 'touch') {
      if (now - lastTap.current < 310) {
        clearTimeout(tap.current)
        const forward = e.clientX > innerWidth / 2
        move(forward ? 10 : -10)
        setSeekCue(forward ? 'right' : 'left')
        clearTimeout(seekCueTimer.current)
        seekCueTimer.current = window.setTimeout(() => setSeekCue(''), 620)
        lastTap.current = 0
      } else {
        lastTap.current = now
        tap.current = window.setTimeout(() => (visible ? show(false) : wake()), 315)
      }
    } else toggle()
  }

  const percent = duration ? (now / duration) * 100 : 0
  const currentAudio = audioTracks[audioIdx]
  return (
    <div
      ref={surface}
      className={'cinema ' + (ambient ? 'ambient ' : '') + (controls ? 'awake' : '')}
      onMouseMove={wake}
      onFocus={wake}
    >
      <input
        ref={fileInput}
        type="file"
        accept=".srt,.vtt,text/vtt,application/x-subrip"
        className="sr-only"
        onChange={onSubtitleFile}
      />
      {ambient && <canvas width={40} height={24} ref={glow} />}
      <video
        ref={video}
        playsInline
        className={
          'screen size' + prefs.subsize + ' color' + prefs.subcolor + (prefs.subback ? ' blackBack' : '')
        }
        style={{ objectFit: aspect }}
        onCanPlay={() => busy(false)}
        onWaiting={() => busy(true)}
        onSeeking={() => busy(true)}
        onSeeked={() => busy(false)}
        onPlay={() => {
          setPaused(false)
          if (message === 'Press play to start') tell('')
          wake()
          count(-1)
        }}
        onPlaying={() => {
          busy(false)
          autoRetryCountRef.current = 0
        }}
        onPause={() => {
          setPaused(true)
          if (video.current) record(video.current, true)
        }}
        onVolumeChange={(e) => {
          mute(e.currentTarget.muted)
          level(e.currentTarget.volume)
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget as BrowserVideo
          const current = streamOffset + v.currentTime
          const total = useHls ? media.duration || duration : v.duration
          clock(current)
          record(v)
          seek(useHls ? total > 0 : !!v.seekable.length)
          if (v.buffered.length && total)
            setBuffer(Math.min(100, ((streamOffset + v.buffered.end(v.buffered.length - 1)) / total) * 100))
          const tier = qualityTier(v.videoWidth, v.videoHeight)
          if (tier !== height) resolution(tier)
          // Runtime safety net: if audio is playing but browser could not decode the video track (videoWidth === 0), fall back to compatibility transcode
          if (
            playbackMode !== 'transcode' &&
            compatMode !== 'off' &&
            canConvert &&
            media.codec &&
            !v.paused &&
            v.currentTime >= 1.0 &&
            v.videoWidth === 0
          ) {
            capturePosition(true)
            setRemuxFailed(true)
            setAutoFallback(true)
            flash('Switched to compatibility mode')
            return
          }
          // Runtime safety net: if direct play has audio tracks in metadata but browser decodes zero audio bytes, switch to compatible audio automatically
          if (
            !useHls &&
            compatMode !== 'off' &&
            canConvert &&
            !fallbackAttemptedRef.current &&
            !silentCheckedRef.current &&
            audioTracks.length > 0 &&
            !v.paused &&
            !v.muted &&
            v.volume > 0 &&
            v.readyState >= 3
          ) {
            if (directStartRef.current === null) directStartRef.current = v.currentTime
            else if (v.currentTime - directStartRef.current >= 1.2) {
              silentCheckedRef.current = true
              const noChromeAudio =
                typeof v.webkitAudioDecodedByteCount === 'number' && v.webkitAudioDecodedByteCount === 0
              const noFirefoxAudio = typeof v.mozHasAudio === 'boolean' && !v.mozHasAudio
              if (noChromeAudio || noFirefoxAudio) {
                fallbackAttemptedRef.current = true
                capturePosition()
                setAutoFallback(true)
                flash('Switched to compatible audio')
              }
            }
          }
        }}
        onError={(e) => {
          if (e.target !== e.currentTarget || tearingDown.current) return
          if (!e.currentTarget.getAttribute('src') && !hls.current) return
          if (autoRetryCountRef.current < 2) {
            autoRetryCountRef.current++
            capturePosition(true)
            busy(true)
            clearTimeout(autoRetryTimerRef.current)
            autoRetryTimerRef.current = window.setTimeout(() => {
              reload((r) => r + 1)
            }, 500 * autoRetryCountRef.current)
            return
          }
          if (playbackMode === 'remux' && compatMode !== 'off') {
            capturePosition(true)
            setRemuxFailed(true)
            flash('Switched to compatibility mode')
            return
          }
          if (!useHls && compatMode !== 'off' && canConvert && !fallbackAttemptedRef.current) {
            fallbackAttemptedRef.current = true
            capturePosition(true)
            setAutoFallback(true)
            flash('Switched to compatible audio')
            return
          }
          video.current?.pause()
          fail('Check that the laptop is still sharing and that your browser supports this video format.')
        }}
        onEnded={() => {
          save(item, 1)
          if (next && prefs.next) count(5)
        }}
      >
        {ready && activeServerSub && (
          <track
            ref={trackRef}
            key={media.id + ':' + activeServerSub.id + ':' + src}
            kind="subtitles"
            src={
              '/subtitles/' +
              media.id +
              '/' +
              activeServerSub.id +
              '.vtt' +
              (streamOffset > 0 ? '?offset=' + streamOffset : '')
            }
            label={activeServerSub.label}
            srcLang={activeServerSub.language || 'en'}
            default
            onLoad={(e) => {
              stopSubLoading()
              e.currentTarget.track.mode = 'showing'
            }}
            onError={(e) => {
              e.stopPropagation()
              stopSubLoading()
              flash('Could not load subtitle track')
            }}
          />
        )}
      </video>
      <div
        className="touchLayer"
        onPointerDown={press}
        onPointerCancel={release}
        onPointerUp={release}
        onContextMenu={(e) => e.preventDefault()}
      />
      {seekCue && (
        <div className={'seekRipple ' + seekCue}>
          {seekCue === 'left' ? '« 10s' : '10s »'}
        </div>
      )}
      {error ? (
        <div className="playerError">
          <h2>Playback unavailable</h2>
          <p>{error}</p>
          {playbackMode !== 'transcode' && canConvert && (
            <button
              className="btn primary mb-3"
              onClick={() => {
                setCompatMode('on')
                fail('')
              }}
            >
              Try compatibility mode
            </button>
          )}
          <div className="actions">
            <button className="btn glass" onClick={goBack}>
              Go back
            </button>
            <button className="btn primary" onClick={() => reload(retry + 1)}>
              Retry
            </button>
          </div>
        </div>
      ) : (
        <>
          {(message || subLoading) && (
            <div className="playerFlash">{message || 'Loading subtitles…'}</div>
          )}
          {locked ? (
            <IconBtn label="Unlock controls" className="unlock circle" onClick={() => lock(false)}>
              <Unlock />
            </IconBtn>
          ) : (
            <div className="hud" inert={!controls}>
              <div className="playerTop">
                <IconBtn label="Back" className="circle" onClick={goBack}>
                  <ArrowLeft />
                </IconBtn>
                <div>
                  <h2>{media.title}</h2>
                  <small>
                    {media.source}
                    {currentAudio && audioTracks.length > 1 ? ' · ' + currentAudio.label : ''}
                    {compatReason ? ' · ' + compatReason : ''}
                  </small>
                </div>
                {!!height && <b className="resolution">{height}p</b>}
                <IconBtn
                  label="Lock controls"
                  onClick={() => {
                    lock(true)
                    panel('')
                  }}
                >
                  <Lock />
                </IconBtn>
              </div>
              {!menu && (
                <div className="playerMiddle">
                  {seekable && (
                    <IconBtn label="Rewind 10 seconds" onClick={() => move(-10)}>
                      <RotateCcw />
                      <small>10</small>
                    </IconBtn>
                  )}
                  <IconBtn label={paused ? 'Play' : 'Pause'} className="mainPlay" onClick={toggle}>
                    {loading || !ready ? (
                      <i className="spinner" />
                    ) : paused ? (
                      <Play fill="white" />
                    ) : (
                      <Pause fill="white" />
                    )}
                  </IconBtn>
                  {seekable && (
                    <IconBtn label="Forward 10 seconds" onClick={() => move(10)}>
                      <RotateCw />
                      <small>10</small>
                    </IconBtn>
                  )}
                </div>
              )}
              <div className="playerBottom">
                {!!duration && (
                  <div className="seek">
                    <div>
                      <i style={{ width: buffer + '%' }} />
                      <b style={{ width: percent + '%' }} />
                    </div>
                    <input
                      aria-label="Seek"
                      type="range"
                      min={0}
                      max={duration}
                      step=".05"
                      value={now}
                      onPointerMove={(e) => {
                        const b = e.currentTarget.getBoundingClientRect()
                        peek(Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)))
                        wake()
                      }}
                      onPointerLeave={() => peek(-1)}
                      onChange={(e) => {
                        seekTo(Number(e.target.value))
                      }}
                    />
                    {hover >= 0 && (
                      <span style={{ left: 'clamp(70px,' + hover * 100 + '%,100% - 70px)' }}>
                        {time(hover * duration)}
                      </span>
                    )}
                  </div>
                )}
                <div className="playerTools">
                  <span>
                    {time(now)}
                    {duration > 0 && ' / −' + time(Math.max(0, duration - now))}
                  </span>
                  <IconBtn
                    label={muted ? 'Unmute' : 'Mute'}
                    onClick={() => (video.current!.muted = !muted)}
                  >
                    {muted || !volume ? <VolumeX /> : <Volume2 />}
                  </IconBtn>
                  {vol && (
                    <input
                      type="range"
                      aria-label="Volume"
                      min="0"
                      max="1"
                      step=".01"
                      value={muted ? 0 : volume}
                      onChange={(e) => {
                        video.current!.muted = false
                        video.current!.volume = +e.target.value
                      }}
                    />
                  )}
                  <div className="ml-auto flex items-center">
                    {next && (
                      <IconBtn label="Next episode" onClick={nextEpisode}>
                        <SkipForward />
                      </IconBtn>
                    )}
                    <IconBtn
                      className="speed"
                      label="Playback speed"
                      onClick={() => panel(menu === 'settings' ? '' : 'settings')}
                    >
                      {speed}×
                    </IconBtn>
                    {!!audioTracks.length && (
                      <IconBtn
                        label="Audio track"
                        className={'trackBtn' + (menu === 'audio' ? ' active' : '')}
                        onClick={() => panel(menu === 'audio' ? '' : 'audio')}
                      >
                        <AudioLines />
                      </IconBtn>
                    )}
                    <IconBtn
                      label="Subtitles"
                      className={'cc' + (subId || menu === 'captions' ? ' active' : '')}
                      onClick={() => panel(menu === 'captions' ? '' : 'captions')}
                    >
                      <Captions />
                    </IconBtn>
                    {pip && (
                      <IconBtn
                        label="Picture in picture"
                        onClick={() => {
                          ;(document.pictureInPictureElement
                            ? document.exitPictureInPicture()
                            : video.current!.requestPictureInPicture()
                          ).catch(() => flash('Picture in picture unavailable'))
                        }}
                      >
                        <PictureInPicture2 />
                      </IconBtn>
                    )}
                    <IconBtn
                      label="Player settings"
                      className={menu === 'settings' ? 'active' : ''}
                      onClick={() => panel(menu === 'settings' ? '' : 'settings')}
                    >
                      <Settings />
                    </IconBtn>
                    {canFull && (
                      <IconBtn label="Fullscreen" onClick={expand}>
                        {full ? <Minimize /> : <Maximize />}
                      </IconBtn>
                    )}
                  </div>
                </div>
              </div>
              {menu && (
                <div className="playerMenu">
                  <div>
                    <h3>
                      {menu === 'settings'
                        ? 'Playback'
                        : menu === 'audio'
                          ? 'Audio track'
                          : 'Subtitles'}
                    </h3>
                    <IconBtn label="Close settings" onClick={() => panel('')}>
                      <X />
                    </IconBtn>
                  </div>
                  {menu === 'audio' && (
                    <div className="trackList">
                      {audioTracks.length ? (
                        audioTracks.map((t) => (
                          <button
                            key={t.index}
                            type="button"
                            className={'trackOption' + (audioIdx === t.index ? ' selected' : '')}
                            disabled={t.index !== audioIdx && !canConvert && audioTracks.length > 1}
                            onClick={() => {
                              chooseAudio(t.index)
                              panel('')
                            }}
                          >
                            <span>{t.label}</span>
                            {audioIdx === t.index && <Check size={16} />}
                          </button>
                        ))
                      ) : (
                        <small className="trackNote">No audio tracks detected in this file.</small>
                      )}
                      {currentAudio && !currentAudio.directPlayable && canConvert && (
                        <small className="trackNote">
                          {playbackMode === 'remux'
                            ? `Keeping original ${media.quality || 'video'} untouched while converting ${currentAudio.codec.toUpperCase()} audio to stereo AAC.`
                            : `Converting ${currentAudio.codec.toUpperCase()} to stereo AAC automatically so sound plays in your browser.`}
                        </small>
                      )}
                      {audioTracks.length > 1 && !canConvert && (
                        <small className="trackNote">
                          Install FFmpeg on the laptop to switch embedded audio tracks.
                        </small>
                      )}
                    </div>
                  )}
                  {menu === 'captions' && (
                    <>
                      <div className="trackList">
                        <button
                          type="button"
                          className={'trackOption' + (!subId ? ' selected' : '')}
                          onClick={() => {
                            chooseSubtitle('')
                            panel('')
                          }}
                        >
                          <span>Off</span>
                          {!subId && <Check size={16} />}
                        </button>
                        {allSubtitles.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            className={'trackOption' + (subId === t.id ? ' selected' : '')}
                            disabled={t.bitmap && !canConvert}
                            onClick={() => {
                              chooseSubtitle(t.id)
                              panel('')
                            }}
                          >
                            <span>{t.label}</span>
                            {subId === t.id && <Check size={16} />}
                          </button>
                        ))}
                        {!allSubtitles.length && (
                          <small className="trackNote">
                            No embedded or folder subtitles found for this video.
                          </small>
                        )}
                        <button
                          type="button"
                          className="trackOption uploadSub"
                          onClick={() => fileInput.current?.click()}
                        >
                          <Upload size={16} />
                          <span>Load subtitle file (.srt, .vtt)</span>
                        </button>
                      </div>
                      {!activeBitmapSub && (
                        <>
                          <label>
                            Text size
                            <select
                              value={prefs.subsize}
                              onChange={(e) => pref({ subsize: e.target.value })}
                            >
                              <option>Small</option>
                              <option>Medium</option>
                              <option>Large</option>
                            </select>
                          </label>
                          <label>
                            Color
                            <select
                              value={prefs.subcolor}
                              onChange={(e) => pref({ subcolor: e.target.value })}
                            >
                              <option>White</option>
                              <option>Yellow</option>
                              <option>Cyan</option>
                            </select>
                          </label>
                          <label>
                            Background
                            <input
                              className="toggle"
                              type="checkbox"
                              checked={prefs.subback}
                              onChange={(e) => pref({ subback: e.target.checked })}
                            />
                          </label>
                        </>
                      )}
                    </>
                  )}
                  {menu === 'settings' && (
                    <>
                      <label>
                        Speed
                        <select
                          value={speed}
                          onChange={(e) => {
                            rate(+e.target.value)
                            video.current!.playbackRate = +e.target.value
                          }}
                        >
                          {[0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => (
                            <option key={s} value={s}>
                              {s}×
                            </option>
                          ))}
                        </select>
                      </label>
                      {!!audioTracks.length && (
                        <label>
                          Audio
                          <select
                            aria-label="Audio track"
                            value={audioIdx}
                            disabled={audioTracks.length > 1 && !canConvert}
                            onChange={(e) => chooseAudio(+e.target.value)}
                          >
                            {audioTracks.map((t) => (
                              <option key={t.index} value={t.index}>
                                {t.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <label>
                        Subtitles
                        <select
                          aria-label="Subtitle track"
                          value={subId}
                          onChange={(e) => chooseSubtitle(e.target.value)}
                        >
                          <option value="">Off</option>
                          {allSubtitles.map((t) => (
                            <option key={t.id} value={t.id} disabled={t.bitmap && !canConvert}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      {canConvert && qualityChoices.length > 1 && (
                        <label>
                          Quality
                          <select
                            aria-label="Video quality"
                            value={quality}
                            onChange={(e) => {
                              capturePosition()
                              const nextQ = +e.target.value
                              setQuality(nextQ)
                              flash(nextQ ? 'Quality · ' + nextQ + 'p' : 'Quality · Original')
                            }}
                          >
                            {qualityChoices.map((q) => (
                              <option key={q} value={q}>
                                {q === 0
                                  ? 'Original' + (sourceHeight ? ' (' + sourceHeight + 'p)' : '')
                                  : q + 'p'}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {canConvert && (
                        <label>
                          <span>
                            Compatibility mode
                            {playbackMode === 'transcode' && compatMode === 'auto' && !quality && (
                              <small className="autoTag">Auto</small>
                            )}
                          </span>
                          <input
                            className="toggle"
                            type="checkbox"
                            checked={playbackMode === 'transcode'}
                            onChange={(e) => {
                              capturePosition()
                              if (e.target.checked) {
                                setCompatMode('on')
                              } else {
                                setCompatMode('off')
                                setQuality(0)
                                setRemuxFailed(false)
                                setAutoFallback(false)
                                flash('Compatibility mode off')
                              }
                            }}
                          />
                        </label>
                      )}
                      <label>
                        Aspect ratio
                        <select
                          value={aspect}
                          onChange={(e) => fit(e.target.value as typeof aspect)}
                        >
                          <option value="contain">Fit</option>
                          <option value="cover">Crop</option>
                          <option value="fill">Stretch</option>
                        </select>
                      </label>
                      {capable && (
                        <label>
                          Ambient cinema
                          <input
                            className="toggle"
                            type="checkbox"
                            checked={ambient}
                            onChange={(e) => pref({ ambient: e.target.checked })}
                          />
                        </label>
                      )}
                      {ep && (
                        <label>
                          Autoplay next
                          <input
                            className="toggle"
                            type="checkbox"
                            checked={prefs.next}
                            onChange={(e) => pref({ next: e.target.checked })}
                          />
                        </label>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}
          {down >= 0 && next && (
            <div className="countdown">
              <h3>Up next · {next.title}</h3>
              <div className="actions">
                <button className="btn glass" onClick={() => count(-1)}>
                  Cancel
                </button>
                <button className="btn primary" onClick={nextEpisode}>
                  Play in {down}s
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
