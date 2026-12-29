import type { Media, ProgressMap, ServerStatus, ShowGroup, VttCue } from './types'

export function normalizeServerUrl(raw: string): string {
  let s = raw.trim().replace(/\/+$/, '')
  if (!s) return ''
  if (!/^https?:\/\//i.test(s)) s = 'http://' + s
  try {
    const u = new URL(s)
    if (!u.port) u.port = '4747'
    return u.origin
  } catch {
    return ''
  }
}

export function deviceTokenFromCookie(cookie: string): string {
  if (!cookie) return ''
  return cookie.startsWith('rr_device=') ? cookie.slice(10) : cookie
}

export function withToken(url: string, cookie: string): string {
  const token = deviceTokenFromCookie(cookie)
  if (!token) return url
  return url + (url.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(token)
}

export function authHeaders(cookie: string, serverUrl?: string): Record<string, string> {
  const h: Record<string, string> = {}
  const token = deviceTokenFromCookie(cookie)
  if (token) {
    h.Cookie = 'rr_device=' + token
    h['X-ReelRoom-Device'] = token
  }
  if (serverUrl) h.Origin = serverUrl
  return h
}

export async function requestAccess(
  serverUrl: string,
  deviceName: string,
): Promise<{ code: string; cookie: string }> {
  const res = await fetch(serverUrl + '/api/request', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: serverUrl,
    },
    body: JSON.stringify({ name: deviceName.trim() || 'iPhone' }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Error(data.error || 'Could not request access.')
  const rawCookie = res.headers.get('set-cookie') || ''
  const match = /rr_device=[^;]+/.exec(rawCookie)
  const cookie = data.token ? 'rr_device=' + String(data.token) : match ? match[0] : ''
  return { code: String(data.code || ''), cookie }
}

export async function leaveServer(serverUrl: string, cookie: string): Promise<void> {
  await fetch(serverUrl + '/api/leave', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: serverUrl,
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: '{}',
  }).catch(() => {})
}

export async function fetchStatus(serverUrl: string, cookie: string): Promise<ServerStatus> {
  const res = await fetch(serverUrl + '/api/status', {
    headers: authHeaders(cookie),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Error(data.error || 'Could not reach ReelRoom on your laptop.')
  return data
}

export async function fetchLibrary(serverUrl: string, cookie: string): Promise<Media[]> {
  const res = await fetch(serverUrl + '/api/library', {
    headers: authHeaders(cookie),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Error(data.error || 'Could not load library.')
  return Array.isArray(data) ? data : []
}

export async function fetchMediaInfo(
  serverUrl: string,
  cookie: string,
  id: number,
): Promise<Media> {
  const res = await fetch(serverUrl + '/api/media/' + id, {
    headers: authHeaders(cookie),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Error(data.error || 'Could not load track details.')
  return data
}

function parseVttTime(s: string): number {
  const clean = s.trim().replace(',', '.')
  const parts = clean.split(':')
  if (parts.length === 3)
    return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2])
  if (parts.length === 2) return Number(parts[0]) * 60 + Number(parts[1])
  return NaN
}

export function parseVtt(raw: string): VttCue[] {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const blocks = text.trim().split(/\n{2,}/)
  const cues: VttCue[] = []
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '')
    const timeIdx = lines.findIndex((l) => l.includes('-->'))
    if (timeIdx < 0) continue
    const [left, right] = lines[timeIdx].split('-->')
    if (!left || !right) continue
    const start = parseVttTime(left)
    const end = parseVttTime(right.trim().split(/\s+/)[0])
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue
    const body = lines
      .slice(timeIdx + 1)
      .join('\n')
      .replace(/<[^>]+>/g, '')
      .replace(/\{\\[^}]*\}/g, '')
      .trim()
    if (body) cues.push({ start, end, text: body })
  }
  return cues
}

export async function fetchSubtitleCues(
  serverUrl: string,
  cookie: string,
  id: number,
  subId: string,
  offsetSec = 0,
): Promise<VttCue[]> {
  const url =
    serverUrl +
    '/subtitles/' +
    id +
    '/' +
    subId +
    '.vtt' +
    (offsetSec > 0 ? '?offset=' + Math.floor(offsetSec) : '')
  const res = await fetch(url, { headers: authHeaders(cookie) })
  if (!res.ok) throw Error('Subtitle unavailable')
  return parseVtt(await res.text())
}

export function groupLibrary(items: Media[], progress: ProgressMap): ShowGroup[] {
  const bySeries = new Map<string, Media[]>()
  const order: Array<{ key: string; media: Media; isSeries: boolean }> = []
  for (const m of items) {
    if (m.series) {
      const k = m.series.trim().toLowerCase()
      if (!bySeries.has(k)) {
        bySeries.set(k, [])
        order.push({ key: k, media: m, isSeries: true })
      }
      bySeries.get(k)!.push(m)
    } else {
      order.push({ key: 'm:' + m.id, media: m, isSeries: false })
    }
  }
  return order.map((entry) => {
    if (!entry.isSeries) return { media: entry.media, episodes: [], seasons: 0 }
    const eps = [...bySeries.get(entry.key)!].sort(
      (a, b) => a.season - b.season || a.episode - b.episode,
    )
    const seasons = new Set(eps.map((e) => e.season)).size
    const inProgress = eps
      .filter((e) => progress[e.id]?.fraction > 0 && progress[e.id].fraction < 1)
      .sort((a, b) => progress[b.id].time - progress[a.id].time)[0]
    const firstUnwatched = eps.find((e) => progress[e.id]?.fraction !== 1)
    return { media: inProgress || firstUnwatched || eps[0], episodes: eps, seasons }
  })
}

export function formatTime(v: number): string {
  const s = Math.max(0, Math.floor(v))
  const parts = [...(s >= 3600 ? [Math.floor(s / 3600)] : []), Math.floor(s / 60) % 60, s % 60]
  return parts.map((x) => String(x).padStart(2, '0')).join(':')
}

export function formatRuntime(s: number): string {
  if (!s) return ''
  return s < 60
    ? Math.ceil(s) + ' sec'
    : (s >= 3600 ? Math.floor(s / 3600) + 'h ' : '') + Math.floor((s % 3600) / 60) + ' min'
}

export function formatSize(n: number): string {
  return n >= 1073741824
    ? (n / 1073741824).toFixed(2) + ' GB'
    : n >= 1048576
      ? (n / 1048576).toFixed(1) + ' MB'
      : Math.ceil(n / 1024) + ' KB'
}

export function infoLine(m: Media): string {
  const ext = m.file.split('.').pop()?.toUpperCase() || ''
  return [formatRuntime(m.duration), m.quality, ext, formatSize(m.size)].filter(Boolean).join(' · ')
}
