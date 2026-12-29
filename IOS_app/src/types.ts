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

export type ServerStatus = {
  role: 'guest' | 'pending' | 'viewer' | 'host'
  code?: string
  version?: number
  ffmpeg?: boolean
  total?: number
}

export type ShowGroup = {
  media: Media
  episodes: Media[]
  seasons: number
}

export type ProgressEntry = {
  fraction: number
  time: number
}

export type ProgressMap = Record<string, ProgressEntry>

export type SubStyle = {
  size: 'Small' | 'Medium' | 'Large'
  color: 'White' | 'Yellow' | 'Cyan'
  background: boolean
}

export type VttCue = {
  start: number
  end: number
  text: string
}

export type Connection = {
  serverUrl: string
  cookie: string
  deviceName: string
}
