export type AudioTrack = {
  index: number
  codec: string
  channels: number
  language: string
  languageName: string
  title: string
  label: string
  default: boolean
  directPlayable: boolean
}
export type SubtitleTrack = {
  id: string
  streamIndex: number
  codec: string
  language: string
  languageName: string
  title: string
  label: string
  default: boolean
  forced: boolean
  external: boolean
  bitmap: boolean
}
export type Media = {
  id: number
  file: string
  title: string
  source: string
  segments: string[]
  kind: string
  series: string
  season: number
  episode: number
  added: number
  size: number
  url: string
  preview: string
  duration: number
  quality: string
  codec: string
  pixFmt?: string
  audioTracks?: AudioTrack[]
  subtitles?: SubtitleTrack[]
  probed?: boolean
  year?: number
  rating?: number
  genres?: string[]
  overview?: string
  showOverview?: string
  cast?: string
  network?: string
  airdate?: string
  poster?: string
  backdrop?: string
}
export type Device = {
  name: string
  approved: boolean
  ip: string
  code: string
  id: string
  last: number
  streams: number
}
export type Root = {
  id: string
  path: string
  label?: string
  provider?: 'gdrive'
  driveId?: string
  directory: boolean
  missing: boolean
  category: string
  count: number
}
export type DriveStatus = {
  connected: boolean
  email: string
  hasClient: boolean
  clientId: string
}
export type Status = {
  role: 'host' | 'guest' | 'pending' | 'viewer'
  adminKey?: string
  code?: string
  network?: string
  devices?: Device[]
  roots?: Root[]
  interfaces?: { address: string; name: string }[]
  ffmpeg?: boolean
  gdrive?: DriveStatus
  total?: number
  version?: number
  scanned?: number
  skipped?: number
}
export function size(n: number) {
  return n >= 1073741824
    ? (n / 1073741824).toFixed(2) + ' GB'
    : n >= 1048576
      ? (n / 1048576).toFixed(1) + ' MB'
      : Math.ceil(n / 1024) + ' KB'
}
export function runtime(s: number) {
  return s < 60
    ? Math.ceil(s) + ' sec'
    : (s >= 3600 ? Math.floor(s / 3600) + 'h ' : '') + Math.floor((s % 3600) / 60) + ' min'
}
export const format = (m: Media) => m.file.split('.').pop()!.toUpperCase()
export const info = (m: Media) =>
  [m.duration ? runtime(m.duration) : '', m.quality, format(m), size(m.size)]
    .filter(Boolean)
    .join('  ·  ')
export const parts = (m: Media) => [m.source, ...m.segments]
export const matches = (m: Media, q: string) =>
  [
    m.title,
    m.file,
    m.series,
    m.kind,
    m.quality,
    m.year ? String(m.year) : '',
    m.cast || '',
    ...(m.genres || []),
    format(m),
    ...parts(m),
  ]
    .join(' ')
    .toLowerCase()
    .includes(q.trim().toLowerCase())
