import {
  lstat,
  readdir,
  readFile,
  writeFile,
  mkdir,
  mkdtemp,
  rm,
  rename,
  realpath,
  open,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join, dirname, parse, basename, extname, isAbsolute, relative, sep } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { MetadataStore } from './metadata.mjs'
import { GoogleDrive, parseDriveUrl } from './gdrive.mjs'
const run = promisify(execFile)
const ffmpegBin = () => process.env.REELROOM_FFMPEG || 'ffmpeg'
const ffprobeBin = () => process.env.REELROOM_FFPROBE || 'ffprobe'
export const formats = new Map(
  Object.entries({
    '.mp4': 'video/mp4',
    '.m4v': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.mkv': 'video/x-matroska',
    '.avi': 'video/x-msvideo',
    '.ogv': 'video/ogg',
    '.mpeg': 'video/mpeg',
    '.mpg': 'video/mpeg',
    '.m2ts': 'video/mp2t',
    '.wmv': 'video/x-ms-wmv',
    '.flv': 'video/x-flv',
    '.3gp': 'video/3gpp',
  }),
)
const subFormats = new Set(['.srt', '.vtt', '.ass', '.ssa'])
const directAudioCodecs = new Set(['aac', 'mp3', 'opus', 'vorbis', 'flac'])
const bitmapSubCodecs = new Set(['hdmv_pgs_subtitle', 'dvd_subtitle', 'dvb_subtitle', 'xsub', 'pgssub'])
const textSubCodecs = new Set([
  'subrip',
  'srt',
  'ass',
  'ssa',
  'mov_text',
  'webvtt',
  'text',
  'utf8',
  'sami',
  'microdvd',
  'realtext',
  'subviewer',
  'subviewer1',
  'vplayer',
  'jacosub',
  'mpl2',
  'pjs',
  'stl',
  'ttml',
  'eia_608',
  'arib_caption',
])
const ignoredLangs = new Set(['und', 'zxx', 'mul', 'mis', 'root', 'unknown', ''])
const langDisplay =
  typeof Intl !== 'undefined' && Intl.DisplayNames
    ? new Intl.DisplayNames(['en'], { type: 'language' })
    : null
const langAliases = new Map(
  Object.entries({
    english: 'en',
    hindi: 'hi',
    japanese: 'ja',
    spanish: 'es',
    french: 'fr',
    german: 'de',
    korean: 'ko',
    chinese: 'zh',
    mandarin: 'zh',
    cantonese: 'zh',
    arabic: 'ar',
    portuguese: 'pt',
    russian: 'ru',
    italian: 'it',
    tamil: 'ta',
    telugu: 'te',
    malayalam: 'ml',
    kannada: 'kn',
    bengali: 'bn',
    marathi: 'mr',
    punjabi: 'pa',
    urdu: 'ur',
    turkish: 'tr',
    vietnamese: 'vi',
    thai: 'th',
    indonesian: 'id',
    dutch: 'nl',
    polish: 'pl',
    swedish: 'sv',
    norwegian: 'no',
    danish: 'da',
    finnish: 'fi',
    czech: 'cs',
    greek: 'el',
    hebrew: 'he',
    hungarian: 'hu',
    romanian: 'ro',
    ukrainian: 'uk',
    malay: 'ms',
    persian: 'fa',
    farsi: 'fa',
    tagalog: 'tl',
    filipino: 'fil',
  }),
)
function languageName(raw) {
  const code = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/_/g, '-')
  if (!code || ignoredLangs.has(code)) return ''
  const mapped = langAliases.get(code) || code
  if (!/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/.test(mapped)) return ''
  try {
    const name = langDisplay?.of(mapped)
    if (name && name.toLowerCase() !== mapped && name.toLowerCase() !== 'root') return name
  } catch {}
  return ''
}
function channelLabel(channels, layout) {
  if (layout && /^\d+\.\d+/.test(layout)) return layout.replace(/\(.*\)$/, '')
  if (channels === 1) return 'Mono'
  if (channels === 2) return 'Stereo'
  if (channels === 6) return '5.1'
  if (channels === 8) return '7.1'
  return channels ? channels + 'ch' : ''
}
function cleanTag(value) {
  const s = String(value || '').trim()
  if (!s || /^(soundhandler|videohandler|subtitlehandler|gpac|iso media)/i.test(s)) return ''
  return s
}
function formatAudioLabel({ title, languageName: lang, channels, layout, codec, index }) {
  const parts = []
  const cleanTitle = cleanTag(title)
  if (lang) parts.push(lang)
  if (cleanTitle && (!lang || !cleanTitle.toLowerCase().includes(lang.toLowerCase())))
    parts.push(cleanTitle)
  else if (cleanTitle && !lang) parts.push(cleanTitle)
  if (!parts.length) parts.push('Track ' + (index + 1))
  const ch = channelLabel(channels, layout)
  if (ch && !parts.join(' ').toLowerCase().includes(ch.toLowerCase())) parts.push(ch)
  const codecTag = codec ? codec.toUpperCase() : ''
  return codecTag && !parts.join(' ').toLowerCase().includes(codec.toLowerCase())
    ? parts.join(' · ') + ' (' + codecTag + ')'
    : parts.join(' · ')
}
function formatSubLabel({
  title,
  languageName: lang,
  forced,
  sdh,
  external,
  bitmap,
  codec,
  index,
}) {
  const parts = []
  const cleanTitle = cleanTag(title)
  if (lang) parts.push(lang)
  if (cleanTitle && (!lang || !cleanTitle.toLowerCase().includes(lang.toLowerCase())))
    parts.push(cleanTitle)
  if (!parts.length) parts.push('Subtitle ' + (index + 1))
  const tags = []
  const joined = parts.join(' ').toLowerCase()
  if (forced && !joined.includes('forced')) tags.push('Forced')
  if (sdh && !joined.includes('sdh') && !joined.includes('cc')) tags.push('SDH')
  if (external) tags.push('External')
  if (bitmap) tags.push(codec === 'hdmv_pgs_subtitle' ? 'PGS' : 'Image')
  return tags.length ? parts.join(' · ') + ' (' + tags.join(', ') + ')' : parts.join(' · ')
}
function decodeText(buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    return new TextDecoder('windows-1252').decode(buffer)
  }
}
export function srtToVtt(buffer) {
  const raw = decodeText(buffer)
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
  const blocks = raw.trim().split(/\n{2,}/)
  const cues = []
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '')
    if (!lines.length) continue
    const timeIdx = lines.findIndex((l) => l.includes('-->'))
    if (timeIdx < 0) continue
    const timeLine = lines[timeIdx]
      .replace(/(\d{1,2}:\d{2}:\d{2}),(\d{1,3})/g, (_, t, ms) => {
        const [h, m, s] = t.split(':')
        return h.padStart(2, '0') + ':' + m + ':' + s + '.' + ms.padEnd(3, '0')
      })
      .replace(/(\d{2}:\d{2}),(\d{1,3})/g, (_, t, ms) => t + '.' + ms.padEnd(3, '0'))
    const text = lines
      .slice(timeIdx + 1)
      .join('\n')
      .replace(/\{\\[^}]*\}/g, '')
    if (text.trim()) cues.push(timeLine + '\n' + text)
  }
  return 'WEBVTT\n\n' + cues.join('\n\n') + '\n'
}
function assTimeToVtt(t) {
  const m = /^(\d+):(\d{2}):(\d{2})[.](\d{2})$/.exec(t.trim())
  if (!m) return ''
  return m[1].padStart(2, '0') + ':' + m[2] + ':' + m[3] + '.' + m[4] + '0'
}
function assToVttFallback(buffer) {
  const raw = decodeText(buffer)
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
  const cues = []
  for (const line of raw.split('\n')) {
    if (!line.startsWith('Dialogue:')) continue
    const parts = line.slice(9).split(',')
    if (parts.length < 10) continue
    const start = assTimeToVtt(parts[1]),
      end = assTimeToVtt(parts[2])
    if (!start || !end) continue
    const text = parts
      .slice(9)
      .join(',')
      .replace(/\{[^}]*\}/g, '')
      .replace(/\\N/gi, '\n')
      .replace(/\\h/g, ' ')
      .trim()
    if (text) cues.push(start + ' --> ' + end + '\n' + text)
  }
  return 'WEBVTT\n\n' + cues.join('\n\n') + '\n'
}
function parseVttTime(s) {
  const parts = s.trim().split(':')
  if (parts.length === 3) return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2])
  if (parts.length === 2) return Number(parts[0]) * 60 + Number(parts[1])
  return NaN
}
function formatVttTime(sec) {
  const ms = Math.max(0, Math.round(sec * 1000))
  const h = Math.floor(ms / 3600000)
  const m = Math.floor((ms % 3600000) / 60000)
  const s = Math.floor((ms % 60000) / 1000)
  const rem = ms % 1000
  return (
    String(h).padStart(2, '0') +
    ':' +
    String(m).padStart(2, '0') +
    ':' +
    String(s).padStart(2, '0') +
    '.' +
    String(rem).padStart(3, '0')
  )
}
export function shiftVtt(vtt, offsetSec) {
  if (!Number.isFinite(offsetSec) || offsetSec <= 0) return vtt
  const blocks = vtt.replace(/\r\n?/g, '\n').trim().split(/\n{2,}/)
  const out = ['WEBVTT']
  for (const block of blocks) {
    if (block.startsWith('WEBVTT') || block.startsWith('NOTE')) continue
    const lines = block.split('\n')
    const timeIdx = lines.findIndex((l) => l.includes('-->'))
    if (timeIdx < 0) continue
    const [left, right] = lines[timeIdx].split('-->')
    if (!left || !right) continue
    const rightParts = right.trim().split(/\s+/)
    const start = parseVttTime(left) - offsetSec
    const end = parseVttTime(rightParts[0]) - offsetSec
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= 0) continue
    const settings = rightParts.slice(1).join(' ')
    const timeLine =
      formatVttTime(Math.max(0, start)) + ' --> ' + formatVttTime(end) + (settings ? ' ' + settings : '')
    const body = lines.slice(timeIdx + 1).join('\n')
    if (body.trim()) out.push(timeLine + '\n' + body)
  }
  return out.join('\n\n') + '\n'
}
function parseExternalSubMeta(subName, videoStem, idx) {
  const ext = extname(subName).toLowerCase()
  const stem = subName.slice(0, -ext.length)
  let tail = stem
  if (stem.toLowerCase() === videoStem.toLowerCase()) tail = ''
  else if (stem.toLowerCase().startsWith(videoStem.toLowerCase())) {
    const rest = stem.slice(videoStem.length)
    if (/^[._\-\s]/.test(rest)) tail = rest.slice(1)
  }
  const tokens = tail
    .split(/[._\-\s]+/)
    .map((t) => t.trim())
    .filter(Boolean)
  let lang = '',
    langCode = '',
    forced = false,
    sdh = false
  const extra = []
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i],
      low = tok.toLowerCase()
    if (i === 0 && /^\d+$/.test(low)) continue
    if (low === 'forced' || low === 'force') {
      forced = true
      continue
    }
    if (low === 'sdh' || low === 'cc' || low === 'hi') {
      if (low === 'hi' && !lang && tokens.length === 1) {
        lang = 'Hindi'
        langCode = 'hi'
      } else {
        sdh = true
      }
      continue
    }
    if (low === 'default' || low === 'sub' || low === 'subs' || low === 'subtitle' || low === 'subtitles')
      continue
    if (!lang) {
      const detected = languageName(low)
      if (detected) {
        lang = detected
        langCode = langAliases.get(low) || low
        continue
      }
    }
    extra.push(tok)
  }
  const title = extra.join(' ')
  return {
    codec: ext.slice(1),
    language: langCode,
    languageName: lang,
    title,
    forced,
    sdh,
    label: formatSubLabel({
      title,
      languageName: lang,
      forced,
      sdh,
      external: true,
      bitmap: false,
      codec: ext.slice(1),
      index: idx,
    }),
  }
}
const typeOf = (path) => formats.get(extname(path).toLowerCase())
export const fail = (code, message) => Object.assign(new Error(message), { status: code })
const inside = (root, path) => {
  const rel = relative(root, path)
  return rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel)
}
const same = (a, b) => relative(a, b) === ''
const hidden = (name) => name.startsWith('.') || name.startsWith('$')
const validLocal = (path) =>
  isAbsolute(path) &&
  !path.startsWith('\\\\') &&
  !path.startsWith('//') &&
  !(process.platform === 'win32' && path.slice(2).includes(':'))
const digest = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12)
const identity = (stat) => [stat.dev, stat.ino, stat.size, stat.mtimeMs].join(':')
const options = { windowsHide: true, timeout: 15000, maxBuffer: 2 * 1024 * 1024 }
const mediaArgs = [
  '-nostdin',
  '-v',
  'error',
  '-protocol_whitelist',
  'file',
  '-format_whitelist',
  'mov,matroska,webm,avi,ogg,mpeg,mpegts,asf,flv',
]
const subArgs = [
  '-nostdin',
  '-v',
  'error',
  '-protocol_whitelist',
  'file',
  '-format_whitelist',
  'srt,ass,webvtt',
]
export async function toolsAvailable() {
  const test = async (bin) => {
    try {
      await run(bin, ['-version'], options)
      return true
    } catch {
      return false
    }
  }
  return (await test(ffmpegBin())) && (await test(ffprobeBin()))
}
export async function choose(mode) {
  if (process.platform !== 'win32') throw fail(400, 'Use the local path option on this operating system.')
  const ps = await readFile(new URL('./choose.ps1', import.meta.url), 'utf8')
  try {
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-STA', '-Command', ps], {
      ...options,
      timeout: 300000,
      env: { ...process.env, REELROOM_PICK: mode },
    })
    return stdout.trim() ? JSON.parse(stdout.trim()) : []
  } catch {
    throw fail(400, 'The Windows chooser could not open. Paste a local path instead.')
  }
}
export class Library {
  constructor(folder, { online = true } = {}) {
    this.folder = folder
    this.roots = []
    this.files = new Map()
    this.version = 0
    this.busy = false
    this.thumbs = new Map()
    this.probes = new Map()
    this.probeJobs = new Map()
    this.subCache = new Map()
    this.extSubs = new Map()
    this.remuxes = new Map()
    this.metadata = new MetadataStore(folder, { enabled: online })
    this.gdrive = new GoogleDrive(folder)
    this.jobs = []
    this.running = 0
    this.reaper = setInterval(() => {
      const cutoff = Date.now() - 120000
      for (const [k, s] of this.remuxes) if (s.lastAccess < cutoff) this.destroyRemux(k)
    }, 15000)
    this.reaper.unref()
  }
  destroyRemux(key) {
    const s = this.remuxes.get(key)
    if (!s) return
    this.remuxes.delete(key)
    try {
      s.proc?.kill()
    } catch {}
    if (s.dir) void rm(s.dir, { recursive: true, force: true, maxRetries: 4 }).catch(() => {})
  }
  dropRemux(predicate) {
    for (const [k, s] of this.remuxes) if (predicate(s)) this.destroyRemux(k)
  }
  close() {
    clearInterval(this.reaper)
    for (const k of [...this.remuxes.keys()]) this.destroyRemux(k)
  }
  async start() {
    this.ffmpeg = await toolsAvailable()
    await mkdir(this.folder, { recursive: true })
    await this.metadata.start()
    await this.gdrive.start()
    try {
      this.roots = JSON.parse(await readFile(join(this.folder, 'library.json'), 'utf8'))
    } catch (err) {
      if (err.code !== 'ENOENT') throw err
    }
    await this.scan(this.roots, false)
  }
  async rootsFor(paths, category) {
    if (!Array.isArray(paths) || !paths.length || paths.length > 1000)
      throw fail(400, 'Choose up to 1,000 files at a time.')
    const roots = [...this.roots]
    for (const raw of paths) {
      if (typeof raw !== 'string' || !validLocal(raw))
        throw fail(400, 'Choose an absolute path on this laptop.')
      const path = resolve(raw)
      if (same(path, parse(path).root))
        throw fail(400, 'Choose a specific media folder instead of a whole drive.')
      const info = await lstat(path).catch(() => null)
      if (!info || info.isSymbolicLink() || !same(path, await realpath(path)))
        throw fail(400, 'Choose an existing local file or folder without shortcuts or links.')
      const directory = info.isDirectory()
      if (!directory && (!info.isFile() || !typeOf(path)))
        throw fail(400, 'Select a supported video file or folder.')
      if (!roots.some((r) => same(r.path, path)))
        roots.push({
          id: randomUUID(),
          path,
          directory,
          category: ['Movies', 'TV Shows', 'Anime'].includes(category) ? category : 'Auto',
        })
    }
    return roots
  }
  async driveRootFor({ driveId, url, name, category }) {
    let targetId = String(driveId || '').trim()
    if (!targetId && url) {
      const parsed = parseDriveUrl(url)
      if (!parsed) throw fail(400, 'Paste a valid Google Drive file or folder link.')
      targetId = parsed.id
    }
    if (!targetId) throw fail(400, 'Choose a Google Drive folder or paste a Drive link.')
    const meta = await this.gdrive.getMeta(targetId)
    const directory = meta.mimeType === 'application/vnd.google-apps.folder'
    if (!directory && !typeOf(meta.name || ''))
      throw fail(400, 'Choose a supported video file or folder in Google Drive.')
    const roots = [...this.roots]
    const drivePath = 'gdrive://' + meta.id
    if (!roots.some((r) => r.path === drivePath)) {
      roots.push({
        id: randomUUID(),
        path: drivePath,
        label: name || meta.name || 'Google Drive',
        provider: 'gdrive',
        driveId: meta.id,
        directory,
        category: ['Movies', 'TV Shows', 'Anime'].includes(category) ? category : 'Auto',
      })
    }
    return roots
  }
  async scan(roots = this.roots, persist = true) {
    const next = new Map(),
      nextRoots = []
    let skipped = 0
    for (const source of roots) {
      const root = { ...source, count: 0, missing: false }
      nextRoots.push(root)
      if (root.provider === 'gdrive') {
        try {
          const entries = root.directory
            ? await this.gdrive.listVideosRecursive(root.driveId)
            : [{ ...(await this.gdrive.getMeta(root.driveId)), segments: [] }]
          for (const entry of entries) {
            if (next.size >= 50000) {
              skipped++
              break
            }
            const file = entry.name || ''
            if (!typeOf(file)) continue
            const drivePath = 'gdrive://' + entry.id
            const id = Number.parseInt(digest(drivePath), 16)
            if (next.has(id)) continue
            const segments = entry.segments || []
            const srcLabel = root.label || 'Google Drive'
            const base = file.slice(0, -extname(file).length).replace(/[._]+/g, ' ').trim()
            const ep =
              base.match(/\bS(\d{1,3})\s?E(\d{1,4})\b/i) ||
              base.match(/\b(\d{1,2})x(\d{1,4})\b/i) ||
              base.match(/\bSeason\s*(\d{1,2})\s*Episode\s*(\d{1,4})\b/i)
            const series = ep
              ? base.slice(0, ep.index).replace(/[- ]+$/, '') ||
                segments.filter((s) => !/^season /i.test(s)).at(-1) ||
                srcLabel
              : ''
            const title =
              base
                .replace(/\s*(?:\b(?:2160p|1080p|720p|480p|x26[45]|BluRay|WEB-DL|WEBRip|HEVC)\b.*)$/i, '')
                .trim() || base
            const sig = [entry.id, entry.size || 0, entry.modifiedTime || ''].join(':')
            const data = {
              id,
              file,
              title,
              source: srcLabel,
              segments,
              kind: root.category === 'Auto' ? (ep ? 'TV Shows' : 'Movies') : root.category,
              series,
              season: ep ? +ep[1] : 0,
              episode: ep ? +ep[2] : 0,
              added: Date.parse(entry.modifiedTime || '') || Date.now(),
              size: Number(entry.size) || 0,
              url: '/stream/' + id,
              preview: this.ffmpeg ? '/preview/' + id : '',
              duration: 0,
              quality: '',
              codec: '',
              pixFmt: '',
              audioTracks: [],
              subtitles: [],
              probed: false,
              year: 0,
              rating: 0,
              genres: [],
              overview: '',
              showOverview: '',
              cast: '',
              network: '',
              airdate: '',
              poster: '',
              backdrop: '',
            }
            const key = id + ':' + sig
            if (this.probes.has(key)) Object.assign(data, this.probes.get(key))
            const cachedMeta = this.metadata.getCached(data)
            if (cachedMeta) this.metadata.apply(data, cachedMeta)
            next.set(id, {
              data,
              path: drivePath,
              driveId: entry.id,
              root,
              sig,
              key,
              mime: typeOf(file),
            })
            root.count++
          }
        } catch {
          root.missing = true
          skipped++
        }
        continue
      }
      const add = async (path, depth) => {
        if (depth > 70 || next.size >= 50000) {
          skipped++
          return
        }
        try {
          const stat = await lstat(path)
          if (
            stat.isSymbolicLink() ||
            (!depth && root.directory !== stat.isDirectory()) ||
            !same(path, await realpath(path))
          ) {
            skipped++
            return
          }
          if (stat.isDirectory()) {
            const entries = await readdir(path, { withFileTypes: true })
            for (const e of entries) {
              if (hidden(e.name) || e.isSymbolicLink() || (!e.isDirectory() && !typeOf(e.name))) continue
              await add(join(path, e.name), depth + 1)
            }
          } else if (stat.isFile() && typeOf(path)) {
            const id = Number.parseInt(digest(path), 16)
            if (next.has(id)) return
            const file = basename(path),
              segments = root.directory ? relative(root.path, path).split(sep).slice(0, -1) : []
            const source = root.directory ? basename(root.path) : 'Selected files'
            const base = file.slice(0, -extname(file).length).replace(/[._]+/g, ' ').trim()
            const ep =
              base.match(/\bS(\d{1,3})\s?E(\d{1,4})\b/i) ||
              base.match(/\b(\d{1,2})x(\d{1,4})\b/i) ||
              base.match(/\bSeason\s*(\d{1,2})\s*Episode\s*(\d{1,4})\b/i)
            const series = ep
              ? base.slice(0, ep.index).replace(/[- ]+$/, '') ||
                segments.filter((s) => !/^season /i.test(s)).at(-1) ||
                source
              : ''
            const title =
              base
                .replace(/\s*(?:\b(?:2160p|1080p|720p|480p|x26[45]|BluRay|WEB-DL|WEBRip|HEVC)\b.*)$/i, '')
                .trim() || base
            const sig = identity(stat)
            const data = {
              id,
              file,
              title,
              source,
              segments,
              kind: root.category === 'Auto' ? (ep ? 'TV Shows' : 'Movies') : root.category,
              series,
              season: ep ? +ep[1] : 0,
              episode: ep ? +ep[2] : 0,
              added: stat.mtimeMs,
              size: stat.size,
              url: '/stream/' + id,
              preview: this.ffmpeg ? '/preview/' + id : '',
              duration: 0,
              quality: '',
              codec: '',
              pixFmt: '',
              audioTracks: [],
              subtitles: [],
              probed: false,
              year: 0,
              rating: 0,
              genres: [],
              overview: '',
              showOverview: '',
              cast: '',
              network: '',
              airdate: '',
              poster: '',
              backdrop: '',
            }
            const key = id + ':' + sig
            if (this.probes.has(key)) Object.assign(data, this.probes.get(key))
            const cachedMeta = this.metadata.getCached(data)
            if (cachedMeta) this.metadata.apply(data, cachedMeta)
            next.set(id, { data, path, root, sig, key, mime: typeOf(path) })
            root.count++
          }
        } catch {
          if (!depth) root.missing = true
          skipped++
        }
      }
      await add(root.path, 0)
    }
    if (persist) {
      const temp = join(this.folder, 'library.next')
      await writeFile(
        temp,
        JSON.stringify(
          nextRoots.map(({ id, path, directory, category, provider, driveId, label }) => ({
            id,
            path,
            directory,
            category,
            ...(provider ? { provider, driveId, label } : {}),
          })),
          null,
          2,
        ),
        { mode: 0o600 },
      )
      await rename(temp, join(this.folder, 'library.json'))
    }
    this.roots = nextRoots
    this.files = next
    this.skipped = skipped
    this.scanned = Date.now()
    this.version++
    for (const [key] of this.thumbs) if (!next.has(Number(key.split(':')[0]))) this.thumbs.delete(key)
    for (const [key] of this.subCache) if (!next.has(Number(key.split(':')[0]))) this.subCache.delete(key)
    for (const [key] of this.extSubs) if (!next.has(Number(key.split(':')[0]))) this.extSubs.delete(key)
    this.dropRemux((s) => next.get(s.id)?.key !== s.fileKey)
    if (this.ffmpeg)
      for (const f of next.values()) if (!this.probes.has(f.key)) this.enqueue(() => this.ensureProbe(f))
    if (this.metadata.enabled) {
      const queued = new Set()
      for (const f of next.values()) {
        const metaKey = this.metadata.keyFor(f.data)
        if (queued.has(metaKey) || this.metadata.getCached(f.data)) continue
        queued.add(metaKey)
        this.enqueue(() => this.enrichGroup(metaKey, f.data))
      }
    }
  }
  async enrichGroup(metaKey, sampleData) {
    const meta = await this.metadata.fetchFor(sampleData)
    if (!meta) return
    let updated = false
    for (const f of this.files.values()) {
      if (this.metadata.keyFor(f.data) === metaKey) {
        if (this.metadata.apply(f.data, meta)) updated = true
      }
    }
    if (updated) this.version++
  }
  async poster(f) {
    await this.check(f)
    const img = await this.metadata.readPoster(f.data.id)
    if (!img?.length) throw fail(404, 'Poster unavailable.')
    return img
  }
  async backdrop(f) {
    await this.check(f)
    const img = await this.metadata.readBackdrop(f.data.id)
    if (!img?.length) throw fail(404, 'Backdrop unavailable.')
    return img
  }
  enqueue(job, high = false) {
    return new Promise((resolve) => {
      const entry = () => job().then(resolve, () => resolve(null))
      if (high) this.jobs.unshift(entry)
      else this.jobs.push(entry)
      this.drain()
    })
  }
  drain() {
    while (this.running < 2 && this.jobs.length) {
      this.running++
      const job = this.jobs.shift()
      job().finally(() => {
        this.running--
        this.drain()
      })
    }
  }
  async check(f) {
    if (!f || this.files.get(f.data.id)?.key !== f.key) throw fail(404, 'This video is no longer shared.')
    if (f.driveId) return
    const actual = await realpath(f.path).catch(() => null)
    if (!actual || !same(f.path, actual) || !inside(f.root.path, actual))
      throw fail(404, 'The file has moved. Rescan the library.')
    const st = await lstat(actual)
    if (!st.isFile() || st.isSymbolicLink() || identity(st) !== f.sig)
      throw fail(404, 'This file has changed. Rescan the library.')
  }
  async ffmpegInput(f) {
    if (!f.driveId) return { args: mediaArgs, input: f.path }
    const { url, ffmpegHeader } = await this.gdrive.mediaInput(f.driveId)
    return {
      args: [
        '-nostdin',
        '-v',
        'error',
        '-protocol_whitelist',
        'file,http,https,tcp,tls,crypto',
        '-headers',
        ffmpegHeader,
      ],
      input: url,
    }
  }
  async file(f) {
    await this.check(f)
    const handle = await open(f.path, 'r')
    if (identity(await handle.stat()) !== f.sig) {
      await handle.close()
      throw fail(404, 'File changed. Rescan the library.')
    }
    return handle
  }
  async findExternalSubtitles(f) {
    if (!f.root.directory || f.driveId) return []
    const dir = dirname(f.path)
    const videoStem = basename(f.path, extname(f.path))
    const lowerStem = videoStem.toLowerCase()
    const matchesStem = (name) => {
      const stem = basename(name, extname(name)).toLowerCase()
      if (stem === lowerStem) return true
      if (!stem.startsWith(lowerStem)) return false
      return /^[._\-\s]/.test(stem.slice(lowerStem.length))
    }
    const candidates = []
    const collectFrom = async (folderPath, requireStemMatch) => {
      try {
        const realFolder = await realpath(folderPath)
        if (!same(folderPath, realFolder) || !inside(f.root.path, realFolder)) return
        const entries = await readdir(folderPath, { withFileTypes: true })
        for (const e of entries) {
          if (hidden(e.name) || e.isSymbolicLink() || !e.isFile()) continue
          const ext = extname(e.name).toLowerCase()
          if (!subFormats.has(ext)) continue
          if (requireStemMatch && !matchesStem(e.name)) continue
          const full = join(folderPath, e.name)
          const actual = await realpath(full).catch(() => null)
          if (!actual || !same(full, actual) || !inside(f.root.path, actual)) continue
          const st = await lstat(actual).catch(() => null)
          if (!st || !st.isFile() || st.isSymbolicLink() || st.size > 20 * 1024 * 1024) continue
          candidates.push({ path: full, name: e.name, ext, sig: identity(st) })
        }
      } catch {}
    }
    let singleVideo = false
    try {
      const entries = await readdir(dir, { withFileTypes: true })
      const videoCount = entries.filter(
        (e) => !hidden(e.name) && !e.isSymbolicLink() && e.isFile() && !!typeOf(e.name),
      ).length
      singleVideo = videoCount === 1
      await collectFrom(dir, !singleVideo)
      for (const e of entries) {
        if (hidden(e.name) || e.isSymbolicLink() || !e.isDirectory()) continue
        if (/^(subs|subtitles)$/i.test(e.name)) {
          const subDir = join(dir, e.name)
          await collectFrom(subDir, !singleVideo)
          const nested = await readdir(subDir, { withFileTypes: true }).catch(() => [])
          for (const child of nested) {
            if (hidden(child.name) || child.isSymbolicLink() || !child.isDirectory()) continue
            if (child.name.toLowerCase() === lowerStem) await collectFrom(join(subDir, child.name), false)
          }
        }
      }
    } catch {}
    const seen = new Set()
    const unique = candidates
      .filter((c) => {
        const k = c.path.toLowerCase()
        if (seen.has(k)) return false
        seen.add(k)
        return true
      })
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    for (const [k] of this.extSubs) if (k.startsWith(f.key + ':')) this.extSubs.delete(k)
    return unique.map((c, idx) => {
      const id = 'x' + idx
      this.extSubs.set(f.key + ':' + id, c)
      const meta = parseExternalSubMeta(c.name, videoStem, idx)
      return {
        id,
        streamIndex: -1,
        codec: meta.codec,
        language: meta.language,
        languageName: meta.languageName,
        title: meta.title,
        label: meta.label,
        default: false,
        forced: meta.forced,
        external: true,
        bitmap: false,
      }
    })
  }
  async ensureProbe(f) {
    await this.check(f)
    if (!this.probes.has(f.key)) {
      let job = this.probeJobs.get(f.key)
      if (!job) {
        job = this.probe(f)
          .catch(async () => {
            const extSubs = await this.findExternalSubtitles(f)
            const fallback = {
              duration: f.data.duration || 0,
              quality: f.data.quality || '',
              codec: f.data.codec || '',
              pixFmt: f.data.pixFmt || '',
              audioTracks: [],
              subtitles: extSubs,
              probed: true,
            }
            if (this.files.get(f.data.id)?.key === f.key)
              Object.assign(this.files.get(f.data.id).data, fallback)
          })
          .finally(() => {
            this.probeJobs.delete(f.key)
          })
        this.probeJobs.set(f.key, job)
      }
      await job
    } else {
      const extSubs = await this.findExternalSubtitles(f)
      const embedded = (this.probes.get(f.key).subtitles || []).filter((s) => !s.external)
      const merged = [...embedded, ...extSubs]
      if (this.files.get(f.data.id)?.key === f.key) this.files.get(f.data.id).data.subtitles = merged
    }
    return this.files.get(f.data.id)?.data || f.data
  }
  async probe(f) {
    await this.check(f)
    let duration = 0,
      quality = '',
      codec = '',
      pixFmt = ''
    const audioTracks = [],
      embeddedSubs = []
    if (this.ffmpeg) {
      const ff = await this.ffmpegInput(f)
      const { stdout } = await run(
        ffprobeBin(),
        [
          ...ff.args.slice(1),
          '-show_entries',
          'format=duration:stream=index,codec_type,codec_name,width,height,channels,channel_layout,profile,pix_fmt:stream_tags=language,title,handler_name:stream_disposition=default,forced,hearing_impaired,comment,attached_pic',
          '-of',
          'json',
          ff.input,
        ],
        options,
      )
      const p = JSON.parse(stdout)
      const streams = Array.isArray(p.streams) ? p.streams : []
      const v =
        streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic) ||
        streams.find((s) => s.codec_type === 'video')
      duration = Number(p.format?.duration) || 0
      const vw = Number(v?.width) || 0,
        vh = Number(v?.height) || 0
      quality =
        vw >= 3800 || vh >= 2000
          ? '2160p'
          : vw >= 2500 || vh >= 1400
            ? '1440p'
            : vw >= 1800 || vh >= 1000
              ? '1080p'
              : vw >= 1200 || vh >= 700
                ? '720p'
                : vw >= 800 || vh >= 460
                  ? '480p'
                  : vh
                    ? vh + 'p'
                    : ''
      codec = String(v?.codec_name || '').toLowerCase()
      pixFmt = String(v?.pix_fmt || '').toLowerCase()
      let audioIdx = 0
      let subIdx = 0
      for (const s of streams) {
        if (s.codec_type === 'audio') {
          const acodec = String(s.codec_name || '').toLowerCase()
          const langCode = String(s.tags?.language || '').trim().toLowerCase()
          const lang = languageName(langCode)
          const title = cleanTag(s.tags?.title || s.tags?.handler_name)
          const channels = Number(s.channels) || 0
          const layout = String(s.channel_layout || '')
          const track = {
            index: audioIdx,
            codec: acodec,
            channels,
            language: ignoredLangs.has(langCode) ? '' : langCode,
            languageName: lang,
            title,
            label: formatAudioLabel({
              title,
              languageName: lang,
              channels,
              layout,
              codec: acodec,
              index: audioIdx,
            }),
            default: Boolean(s.disposition?.default),
            directPlayable: directAudioCodecs.has(acodec),
          }
          audioTracks.push(track)
          audioIdx++
        } else if (s.codec_type === 'subtitle') {
          const scodec = String(s.codec_name || '').toLowerCase()
          const bitmap = bitmapSubCodecs.has(scodec)
          const text = textSubCodecs.has(scodec)
          if (text || bitmap) {
            const langCode = String(s.tags?.language || '').trim().toLowerCase()
            const lang = languageName(langCode)
            const title = cleanTag(s.tags?.title || s.tags?.handler_name)
            const forced = Boolean(s.disposition?.forced)
            const sdh = Boolean(s.disposition?.hearing_impaired)
            embeddedSubs.push({
              id: 'e' + subIdx,
              streamIndex: subIdx,
              codec: scodec,
              language: ignoredLangs.has(langCode) ? '' : langCode,
              languageName: lang,
              title,
              label: formatSubLabel({
                title,
                languageName: lang,
                forced,
                sdh,
                external: false,
                bitmap,
                codec: scodec,
                index: subIdx,
              }),
              default: Boolean(s.disposition?.default),
              forced,
              external: false,
              bitmap,
            })
          }
          subIdx++
        }
      }
    }
    const extSubs = await this.findExternalSubtitles(f)
    const values = {
      duration,
      quality,
      codec,
      pixFmt,
      audioTracks,
      subtitles: [...embeddedSubs, ...extSubs],
      probed: true,
    }
    this.probes.set(f.key, values)
    if (this.files.get(f.data.id)?.key === f.key) {
      Object.assign(this.files.get(f.data.id).data, values)
      this.version++
    }
  }
  async subtitle(f, subId) {
    await this.check(f)
    const data = await this.ensureProbe(f)
    const sub = data.subtitles?.find((s) => s.id === subId)
    if (!sub || sub.bitmap) throw fail(404, 'Subtitle track unavailable.')
    const extKey = f.key + ':' + subId
    const extInfo = sub.external ? this.extSubs.get(extKey) : null
    if (sub.external && !extInfo) throw fail(404, 'Subtitle file unavailable.')
    const cacheKey = sub.external ? extKey + ':' + extInfo.sig : extKey
    if (!this.subCache.has(cacheKey)) {
      const work = (async () => {
        if (sub.external) {
          const actual = await realpath(extInfo.path).catch(() => null)
          if (!actual || !same(extInfo.path, actual) || !inside(f.root.path, actual))
            throw fail(404, 'Subtitle file moved.')
          const st = await lstat(actual)
          if (!st.isFile() || st.isSymbolicLink() || identity(st) !== extInfo.sig)
            throw fail(404, 'Subtitle file changed.')
          const raw = await readFile(actual)
          if (extInfo.ext === '.vtt') {
            const text = decodeText(raw).replace(/^\uFEFF/, '')
            return text.trimStart().startsWith('WEBVTT') ? text : 'WEBVTT\n\n' + text
          }
          if (extInfo.ext === '.srt') return srtToVtt(raw)
          if (this.ffmpeg) {
            try {
              const { stdout } = await run(
                ffmpegBin(),
                [...subArgs, '-i', actual, '-c:s', 'webvtt', '-f', 'webvtt', 'pipe:1'],
                { windowsHide: true, timeout: 30000, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' },
              )
              if (stdout?.trim()) return stdout
            } catch {}
          }
          return assToVttFallback(raw)
        }
        if (!this.ffmpeg) throw fail(404, 'Subtitle extraction requires FFmpeg.')
        const ff = await this.ffmpegInput(f)
        const { stdout } = await run(
          ffmpegBin(),
          [
            ...ff.args,
            '-i',
            ff.input,
            '-map',
            '0:s:' + sub.streamIndex,
            '-vn',
            '-an',
            '-dn',
            '-c:s',
            'webvtt',
            '-f',
            'webvtt',
            'pipe:1',
          ],
          { windowsHide: true, timeout: 120000, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' },
        )
        return stdout.trimStart().startsWith('WEBVTT') ? stdout : 'WEBVTT\n\n' + stdout
      })().catch((err) => {
        this.subCache.delete(cacheKey)
        throw err
      })
      this.subCache.set(cacheKey, work)
      if (this.subCache.size > 60) this.subCache.delete(this.subCache.keys().next().value)
    }
    return this.subCache.get(cacheKey)
  }
  async streamAsset(
    f,
    audioIndex,
    startSec,
    asset,
    { transcode = false, burnSubIndex = -1, maxHeight = 0, clientId = 'host' } = {},
  ) {
    await this.check(f)
    if (!this.ffmpeg) throw fail(404, 'Conversion unavailable.')
    const modeTag = transcode ? `x-s${burnSubIndex}-q${maxHeight}` : 'c'
    const key = `${clientId}:${f.key}:${modeTag}:a${audioIndex}:t${startSec}`
    let session = this.remuxes.get(key)
    if (session?.failed) {
      this.destroyRemux(key)
      session = null
    }
    if (!session) {
      // Only stop older sessions for the SAME client and file so seeking doesn't kill another device's stream
      for (const [k, s] of this.remuxes) {
        if (s.clientId === clientId && s.fileKey === f.key && k !== key) this.destroyRemux(k)
      }
      if (this.remuxes.size >= 8) {
        const oldest = [...this.remuxes.entries()].sort((a, b) => a[1].lastAccess - b[1].lastAccess)[0]
        if (oldest) this.destroyRemux(oldest[0])
      }
      const dir = await mkdtemp(join(tmpdir(), 'rr-remux-'))
      const hasAudio = Number.isInteger(audioIndex) && audioIndex >= 0
      const burnSub = transcode && Number.isInteger(burnSubIndex) && burnSubIndex >= 0
      const isHevc = f.data.codec === 'hevc' || f.data.codec === 'h265'
      let videoArgs
      if (!transcode) {
        videoArgs = ['-map', '0:V:0', '-c:v', 'copy', ...(isHevc ? ['-tag:v', 'hvc1'] : [])]
      } else {
        const scaleExpr =
          Number.isInteger(maxHeight) && maxHeight > 0
            ? `scale=w=-2:h=min(${maxHeight}\\,ih):force_divisible_by=2`
            : 'scale=w=trunc(iw/2)*2:h=trunc(ih/2)*2'
        videoArgs = [
          ...(burnSub
            ? [
                '-filter_complex',
                `[0:V:0]${scaleExpr}[v0];[0:s:${burnSubIndex}][v0]scale2ref[s0][v1];[v1][s0]overlay=eof_action=pass,format=yuv420p[v]`,
                '-map',
                '[v]',
              ]
            : ['-map', '0:V:0', '-vf', `${scaleExpr},format=yuv420p`]),
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-tune',
          'zerolatency',
          '-crf',
          '23',
          '-g',
          '48',
          '-keyint_min',
          '48',
          '-sc_threshold',
          '0',
          '-threads',
          '0',
        ]
      }
      const ff = await this.ffmpegInput(f)
      const proc = spawn(
        ffmpegBin(),
        [
          ...ff.args,
          ...(transcode ? ['-hwaccel', 'auto'] : []),
          ...(startSec > 0 ? ['-ss', String(startSec)] : []),
          '-i',
          ff.input,
          ...videoArgs,
          ...(hasAudio
            ? ['-map', `0:a:${audioIndex}?`, '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '48000']
            : ['-an']),
          '-f',
          'hls',
          '-hls_time',
          '4',
          '-hls_list_size',
          '0',
          '-hls_playlist_type',
          'event',
          '-hls_segment_type',
          'fmp4',
          '-hls_flags',
          'independent_segments+temp_file',
          '-hls_fmp4_init_filename',
          'init.mp4',
          '-hls_segment_filename',
          'seg%d.m4s',
          'index.m3u8',
        ],
        { cwd: dir, stdio: ['ignore', 'ignore', 'ignore'], windowsHide: true },
      )
      session = {
        id: f.data.id,
        fileKey: f.key,
        clientId,
        dir,
        proc,
        done: false,
        failed: false,
        lastAccess: Date.now(),
      }
      proc.once('error', () => {
        session.done = true
        session.failed = true
      })
      proc.once('close', (code) => {
        session.done = true
        if (code && code !== 0) session.failed = true
      })
      this.remuxes.set(key, session)
    }
    session.lastAccess = Date.now()
    const targetPath = join(session.dir, asset)
    const tryRead = async () => {
      if (asset === 'index.m3u8') {
        const text = await readFile(targetPath, 'utf8')
        if (text.trimStart().startsWith('#EXTM3U') && text.includes('.m4s')) {
          const st = await lstat(join(session.dir, 'init.mp4'))
          if (st.size > 0) return { data: text, mime: 'application/vnd.apple.mpegurl' }
        }
        return null
      }
      const buf = await readFile(targetPath)
      if (buf.length > 0)
        return {
          data: buf,
          mime: asset === 'init.mp4' ? 'video/mp4' : 'video/iso.segment',
        }
      return null
    }
    const deadline = Date.now() + 30000
    while (Date.now() < deadline) {
      if (this.remuxes.get(key) !== session) throw fail(404, 'Stream closed.')
      try {
        const out = await tryRead()
        if (out) return out
      } catch {}
      if (session.done) {
        try {
          const out = await tryRead()
          if (out) return out
        } catch {}
        break
      }
      await new Promise((r) => setTimeout(r, 45))
    }
    if (session.failed) this.destroyRemux(key)
    throw fail(404, 'Stream unavailable.')
  }
  async remuxAsset(f, audioIndex, startSec, asset) {
    return this.streamAsset(f, audioIndex, startSec, asset, { transcode: false })
  }
  async thumb(f) {
    await this.check(f)
    if (!this.ffmpeg) throw fail(404, 'Preview unavailable.')
    if (!this.thumbs.has(f.key)) {
      const image = this.enqueue(async () => {
        await this.check(f)
        const ff = await this.ffmpegInput(f)
        const { stdout } = await run(
          ffmpegBin(),
          [
            ...ff.args,
            '-ss',
            String(Math.min(100, (f.data.duration || 4) * 0.16)),
            '-i',
            ff.input,
            '-map',
            '0:V:0',
            '-frames:v',
            '1',
            '-vf',
            'scale=720:-2',
            '-threads',
            '1',
            '-q:v',
            '4',
            '-f',
            'image2pipe',
            '-vcodec',
            'mjpeg',
            'pipe:1',
          ],
          { ...options, encoding: 'buffer' },
        )
        return stdout
      }, true)
      this.thumbs.set(f.key, image)
      if (this.thumbs.size > 140) this.thumbs.delete(this.thumbs.keys().next().value)
    }
    const data = await this.thumbs.get(f.key)
    if (!data?.length) throw fail(404, 'Preview unavailable.')
    return data
  }
}
export function convert(path, index, audioIndex = 0, burnSubIndex = -1, maxHeight = 0) {
  // Each VOD segment can be requested independently, including after a seek.
  const hasAudio = Number.isInteger(audioIndex) && audioIndex >= 0
  const burnSub = Number.isInteger(burnSubIndex) && burnSubIndex >= 0
  const scaleExpr =
    Number.isInteger(maxHeight) && maxHeight > 0
      ? `scale=w=-2:h=min(${maxHeight}\\,ih):force_divisible_by=2`
      : 'scale=w=trunc(iw/2)*2:h=trunc(ih/2)*2'
  const videoArgs = burnSub
    ? [
        '-filter_complex',
        `[0:V:0]${scaleExpr}[v0];[0:s:${burnSubIndex}][v0]scale2ref[s0][v1];[v1][s0]overlay=eof_action=pass,format=yuv420p[v]`,
        '-map',
        '[v]',
      ]
    : ['-map', '0:V:0', '-vf', `${scaleExpr},format=yuv420p`]
  const audioArgs = hasAudio
    ? ['-map', `0:a:${audioIndex}?`, '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '48000']
    : ['-an']
  return spawn(
    ffmpegBin(),
    [
      ...mediaArgs,
      '-hwaccel',
      'auto',
      '-ss',
      String(index * 6),
      '-i',
      path,
      '-t',
      '6',
      ...videoArgs,
      ...audioArgs,
      '-c:v',
      'libx264',
      '-bf',
      '0',
      '-preset',
      maxHeight === 0 ? 'ultrafast' : 'veryfast',
      '-crf',
      '23',
      '-threads',
      '0',
      '-output_ts_offset',
      String(index * 6 + 1),
      '-muxdelay',
      '0',
      '-f',
      'mpegts',
      'pipe:1',
    ],
    { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true },
  )
}
export function playlist(f) {
  const lines = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    '#EXT-X-PLAYLIST-TYPE:VOD',
    '#EXT-X-TARGETDURATION:6',
    '#EXT-X-MEDIA-SEQUENCE:0',
  ]
  for (let i = 0; i < Math.ceil(f.data.duration / 6); i++) {
    lines.push('#EXTINF:' + Math.min(6, f.data.duration - i * 6).toFixed(3) + ',', i + '.ts')
  }
  return lines.join('\n') + '\n#EXT-X-ENDLIST\n'
}
