import { readFile, writeFile, mkdir, rename, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const allowedPosterHosts = new Set([
  'static.tvmaze.com',
  'm.media-amazon.com',
  'upload.wikimedia.org',
])
const stripHtml = (s) =>
  String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()

export function parseQuery(raw) {
  let s = String(raw || '')
    .replace(/[._]+/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .trim()
  let year = 0
  const yearMatch = s.match(/(?:^|[\s(])((?:19|20)\d{2})(?:[\s)]|$)/)
  if (yearMatch) {
    year = Number(yearMatch[1])
    s = s.slice(0, yearMatch.index).trim() || s.replace(yearMatch[0], ' ').trim()
  }
  s = s
    .replace(
      /\s*(?:\b(?:2160p|4k|uhd|1080p|720p|480p|hdr10?|dv|dolby|atmos|ddp?5\.?1|aac|ac3|eac3|dts|truehd|x26[45]|h\.?26[45]|hevc|av1|10bit|bluray|bdrip|brrip|web-?dl|webrip|hdtv|remux|proper|repack|extended|unrated|directors\.?cut|dual\.?audio|multi|nf|amzn)\b.*)$/i,
      '',
    )
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[-–—:|]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return { query: s || String(raw || '').trim(), year }
}

async function fetchJson(url, timeoutMs = 4500) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'ReelRoom/1.0 (Local Private Media Player)' },
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) return null
  return res.json()
}

async function lookupSeries(rawName) {
  const { query } = parseQuery(rawName)
  if (!query || query.length < 2) return null
  const show = await fetchJson(
    'https://api.tvmaze.com/singlesearch/shows?q=' + encodeURIComponent(query) + '&embed=episodes',
  )
  if (!show?.name) return null
  let backdropUrl = ''
  try {
    const imgs = await fetchJson('https://api.tvmaze.com/shows/' + show.id + '/images', 3500)
    const bg = Array.isArray(imgs)
      ? imgs.find((i) => i.type === 'background' && i.resolutions?.original?.url) ||
        imgs.find((i) => i.type === 'banner' && i.resolutions?.original?.url)
      : null
    backdropUrl = bg?.resolutions?.original?.url || ''
  } catch {}
  const episodes = {}
  for (const ep of show._embedded?.episodes || []) {
    if (!ep.season || !ep.number) continue
    episodes['S' + ep.season + 'E' + ep.number] = {
      title: ep.name || '',
      overview: stripHtml(ep.summary || ''),
      airdate: ep.airdate || '',
      runtime: Number(ep.runtime) || 0,
      rating: Number(ep.rating?.average) || 0,
    }
  }
  return {
    type: 'series',
    officialTitle: show.name,
    year: show.premiered ? Number(show.premiered.slice(0, 4)) : 0,
    rating: Number(show.rating?.average) || 0,
    genres: Array.isArray(show.genres) ? show.genres.slice(0, 4) : [],
    overview: stripHtml(show.summary || ''),
    status: show.status || '',
    network: show.network?.name || show.webChannel?.name || '',
    cast: '',
    posterUrl: show.image?.original || show.image?.medium || '',
    backdropUrl,
    episodes,
  }
}

async function lookupMovie(rawTitle) {
  const { query, year } = parseQuery(rawTitle)
  if (!query || query.length < 2) return null
  let officialTitle = ''
  let foundYear = year
  let cast = ''
  let posterUrl = ''
  let overview = ''

  const slug = query.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
  if (slug) {
    const imdb = await fetchJson(
      'https://v3.sg.media-imdb.com/suggestion/x/' + encodeURIComponent(slug) + '.json',
    ).catch(() => null)
    const list = (imdb?.d || []).filter((item) => item?.l && ['movie', 'feature', 'tvMovie'].includes(item.qid || item.q))
    const best =
      (year && list.find((item) => Number(item.y) === year)) ||
      list.find((item) => item.l.toLowerCase() === query.toLowerCase()) ||
      list[0]
    if (best) {
      officialTitle = best.l
      foundYear = Number(best.y) || foundYear
      cast = best.s || ''
      posterUrl = best.i?.imageUrl || ''
    }
  }

  const wikiQuery = [officialTitle || query, foundYear || '', 'film'].filter(Boolean).join(' ')
  const search = await fetchJson(
    'https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=' +
      encodeURIComponent(wikiQuery) +
      '&format=json&srlimit=3',
  ).catch(() => null)
  const hit = search?.query?.search?.[0]?.title
  if (hit) {
    const summary = await fetchJson(
      'https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(hit.replace(/ /g, '_')),
    ).catch(() => null)
    if (summary?.extract) {
      overview = String(summary.extract).trim()
      if (!officialTitle) officialTitle = String(summary.title || '').replace(/\s*\([^)]*film[^)]*\)$/i, '')
      if (!posterUrl && summary.thumbnail?.source) posterUrl = summary.thumbnail.source
    }
  }

  if (!officialTitle && !overview) return null
  return {
    type: 'movie',
    officialTitle: officialTitle || query,
    year: foundYear || 0,
    rating: 0,
    genres: [],
    overview,
    status: '',
    network: '',
    cast,
    posterUrl,
    episodes: {},
  }
}

export class MetadataStore {
  constructor(folder, { enabled = true } = {}) {
    this.folder = folder
    this.cachePath = join(folder, 'metadata.json')
    this.postersDir = join(folder, 'posters')
    this.enabled = enabled && process.env.RR_OFFLINE !== '1'
    this.cache = new Map()
    this.inflight = new Map()
    this.posterFiles = new Map()
    this.backdropFiles = new Map()
    this.saveTimer = null
  }
  async start() {
    await mkdir(this.postersDir, { recursive: true })
    try {
      const parsed = JSON.parse(await readFile(this.cachePath, 'utf8'))
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (v && typeof v === 'object') this.cache.set(k, v)
        }
      }
    } catch (err) {
      if (err.code !== 'ENOENT') throw err
    }
  }
  scheduleSave() {
    if (this.saveTimer) return
    this.saveTimer = setTimeout(async () => {
      this.saveTimer = null
      try {
        const temp = this.cachePath + '.next'
        await writeFile(temp, JSON.stringify(Object.fromEntries(this.cache), null, 2), { mode: 0o600 })
        await rename(temp, this.cachePath)
      } catch {}
    }, 800)
    this.saveTimer.unref()
  }
  keyFor(data) {
    const isSeries = Boolean(data.series || data.season > 0 || data.episode > 0)
    const raw = isSeries ? data.series || data.title : data.title
    const { query, year } = parseQuery(raw)
    return (isSeries ? 'series:' : 'movie:') + query.toLowerCase() + (isSeries || !year ? '' : ':' + year)
  }
  getCached(data) {
    return this.cache.get(this.keyFor(data)) || null
  }
  async ensurePoster(url) {
    if (!url) return ''
    let parsed
    try {
      parsed = new URL(url)
    } catch {
      return ''
    }
    if (parsed.protocol !== 'https:' || !allowedPosterHosts.has(parsed.hostname)) return ''
    const hash = createHash('sha256').update(url).digest('hex').slice(0, 16)
    const file = join(this.postersDir, hash + '.img')
    try {
      const st = await stat(file)
      if (st.isFile() && st.size > 0) return file
    } catch {}
    if (!this.enabled) return ''
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'ReelRoom/1.0' },
        signal: AbortSignal.timeout(5000),
      })
      if (!res.ok) return ''
      const ct = (res.headers.get('content-type') || '').toLowerCase()
      if (!ct.startsWith('image/')) return ''
      const buf = Buffer.from(await res.arrayBuffer())
      if (!buf.length || buf.length > 5 * 1024 * 1024) return ''
      await writeFile(file, buf)
      return file
    } catch {
      return ''
    }
  }
  async fetchFor(data) {
    const key = this.keyFor(data)
    if (this.cache.has(key)) return this.cache.get(key)
    if (!this.enabled) return null
    if (!this.inflight.has(key)) {
      const isSeries = Boolean(data.series || data.season > 0 || data.episode > 0)
      const raw = isSeries ? data.series || data.title : data.title
      const job = (async () => {
        try {
          const result = isSeries ? await lookupSeries(raw) : await lookupMovie(raw)
          if (!result) return null
          if (result.posterUrl) {
            const localPoster = await this.ensurePoster(result.posterUrl)
            if (localPoster) result.posterFile = localPoster
          }
          if (result.backdropUrl) {
            const localBackdrop = await this.ensurePoster(result.backdropUrl)
            if (localBackdrop) result.backdropFile = localBackdrop
          }
          this.cache.set(key, result)
          this.scheduleSave()
          return result
        } catch {
          // Offline or timeout — do not cache failure so it retries when internet returns
          return null
        } finally {
          this.inflight.delete(key)
        }
      })()
      this.inflight.set(key, job)
    }
    return this.inflight.get(key)
  }
  apply(data, meta) {
    if (!meta) return false
    let changed = false
    const set = (k, v) => {
      if (v !== undefined && v !== '' && v !== 0 && JSON.stringify(data[k]) !== JSON.stringify(v)) {
        data[k] = v
        changed = true
      }
    }
    if (meta.type === 'series') {
      set('series', meta.officialTitle)
      set('showOverview', meta.overview)
      set('year', meta.year)
      set('rating', meta.rating)
      if (meta.genres?.length) set('genres', meta.genres)
      set('network', meta.network)
      const ep = meta.episodes?.['S' + data.season + 'E' + data.episode]
      if (ep) {
        set('title', ep.title)
        set('overview', ep.overview)
        set('airdate', ep.airdate)
      }
    } else {
      set('title', meta.officialTitle)
      set('overview', meta.overview)
      set('year', meta.year)
      set('cast', meta.cast)
      if (meta.genres?.length) set('genres', meta.genres)
    }
    if (meta.posterFile) {
      this.posterFiles.set(data.id, meta.posterFile)
      set('poster', '/poster/' + data.id)
    }
    if (meta.backdropFile) {
      this.backdropFiles.set(data.id, meta.backdropFile)
      set('backdrop', '/backdrop/' + data.id)
    }
    return changed
  }
  async readPoster(id) {
    const file = this.posterFiles.get(id)
    if (!file) return null
    try {
      return await readFile(file)
    } catch {
      return null
    }
  }
  async readBackdrop(id) {
    const file = this.backdropFiles.get(id)
    if (!file) return null
    try {
      return await readFile(file)
    } catch {
      return null
    }
  }
}
