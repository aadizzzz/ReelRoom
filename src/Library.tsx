import { useEffect, useState, useRef } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  Check,
  ChevronRight,
  Folder,
  FolderPlus,
  Grid2X2,
  List,
  Play,
  Search,
  RotateCcw,
  LockKeyhole,
  Plus,
} from 'lucide-react'
import { useMedia, useStatus } from './service'
import { useStore, useProfile, latest, open, watched } from './store'
import { parts, info, matches, runtime, type Media } from './catalog'
import { Artwork, More, IconBtn, Dialog, Save, urlFor, Back, Empty, useAccent } from './ui'
type ShowGroup = {
  media: Media
  episodes: Media[]
  seasons: number
}

function groupLibrary(items: Media[], progress: Record<string, { fraction: number; time: number }>): ShowGroup[] {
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
    // Pick the most recently watched unfinished episode (so clicking Play/Resume continues seamlessly), else first unwatched, else Episode 1
    const inProgress = eps
      .filter((e) => progress[e.id]?.fraction > 0 && progress[e.id].fraction < 1)
      .sort((a, b) => progress[b.id].time - progress[a.id].time)[0]
    const firstUnwatched = eps.find((e) => progress[e.id]?.fraction !== 1)
    const representative = inProgress || firstUnwatched || eps[0]
    return { media: representative, episodes: eps, seasons }
  })
}

function Tile({
  m,
  list = false,
  grouped,
}: {
  m: Media
  list?: boolean
  grouped?: ShowGroup
}) {
  const { progress } = useProfile(),
    { fraction } = latest(progress, m)
  const timer = useRef(0)
  const cancel = () => clearTimeout(timer.current)
  useEffect(() => cancel, [])
  const isShowCard = Boolean(grouped && grouped.episodes.length > 0)
  const isCard = !list
  const displayTitle = isShowCard
    ? m.series
    : m.series && !m.title.toLowerCase().includes(m.series.toLowerCase())
      ? m.series + ' · ' + m.title
      : m.title
  const showMeta = isShowCard
    ? [
        m.year ? String(m.year) : '',
        m.rating ? '★ ' + m.rating.toFixed(1) : '',
        grouped!.seasons > 1 ? grouped!.seasons + ' seasons' : '',
        grouped!.episodes.length + (grouped!.episodes.length === 1 ? ' ep' : ' eps'),
      ]
        .filter(Boolean)
        .join(' · ')
    : (m.episode > 0 ? 'S' + m.season + ' E' + m.episode + ' · ' : m.year ? m.year + ' · ' : '') +
      (fraction > 0 && fraction < 1 && m.duration
        ? runtime(m.duration * (1 - fraction)) + ' left'
        : info(m))
  return (
    <article
      className={'mediaTile ' + (list ? 'lineTile' : 'nfCard')}
      onContextMenu={(e) => {
        e.preventDefault()
        open('options', m)
      }}
      onPointerDown={(e) => {
        if (e.pointerType === 'touch') timer.current = window.setTimeout(() => open('options', m), 650)
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onPointerMove={cancel}
    >
      <div className="still">
        <Link to={'/title/' + m.id} aria-label={displayTitle}>
          <Artwork m={m} backdrop={isCard} />
        </Link>
        {isCard && (
          <Link to={'/title/' + m.id} className="nfOverlay" aria-hidden="true" tabIndex={-1}>
            <strong className="nfTitle">{displayTitle}</strong>
            {showMeta && <span className="nfMeta">{showMeta}</span>}
          </Link>
        )}
        <Link
          className="icon circle"
          aria-label={'Play ' + displayTitle}
          to={isShowCard ? '/title/' + m.id : urlFor(m)}
        >
          <Play fill="currentColor" />
        </Link>
        {isShowCard && (
          <span className="epBadge">
            {grouped!.episodes.length} {grouped!.episodes.length === 1 ? 'ep' : 'eps'}
          </span>
        )}
        {!isCard && fraction > 0 && (
          <div className="progress">
            <div style={{ width: fraction * 100 + '%' }} />
          </div>
        )}
        {isCard && fraction > 0 && (
          <div className="progress nfProgress">
            <div style={{ width: fraction * 100 + '%' }} />
          </div>
        )}
        {fraction === 1 && !isShowCard && (
          <span className="seen">
            <Check size={16} />
          </span>
        )}
      </div>
      {list && (
        <>
          <div className="tileName">
            <Link to={'/title/' + m.id}>{displayTitle}</Link>
            <small>{showMeta}</small>
          </div>
          <More m={m} />
        </>
      )}
    </article>
  )
}
export function Home() {
  const items = useMedia(),
    status = useStatus(),
    { progress } = useProfile()
  const playedAll = items
    .filter((m) => progress[m.id]?.fraction > 0 && progress[m.id].fraction < 1)
    .sort((a, b) => progress[b.id].time - progress[a.id].time)
  // Deduplicate Continue Watching so each series only appears once (at its most recently played episode)
  const seenSeries = new Set<string>()
  const played = playedAll.filter((m) => {
    if (!m.series) return true
    const k = m.series.trim().toLowerCase()
    if (seenSeries.has(k)) return false
    seenSeries.add(k)
    return true
  })
  const sorted = [...items].sort((a, b) => b.added - a.added)
  const groupedLibrary = groupLibrary(sorted, progress)
  const featured = played[0] || groupedLibrary[0]?.media || sorted[0]
  useAccent(featured)
  const host = status.role === 'host'
  if (!featured)
    return (
      <section className="personalHero noMedia">
        <div className="heroText">
          <div className="eyebrow">
            <span />
            Private library
          </div>
          <h1>
            Your collection.
            <br />
            Your cinema.
          </h1>
          <p>
            {host
              ? 'Choose movies, shows or folders on this laptop. Share them with your own devices on your home network.'
              : 'Your library is empty. Add videos from the laptop to begin.'}
          </p>
          {host && (
            <div className="actions">
              <Link className="btn primary" to="/sources">
                <Plus />
                Add media
              </Link>
              <button className="btn glass" onClick={() => open('servers')}>
                <LockKeyhole />
                Sharing
              </button>
            </div>
          )}
        </div>
      </section>
    )
  return (
    <>
      <section className="personalHero featured">
        {(featured.preview || featured.poster) && (
          <div className="personalBackdrop">
            <Artwork m={featured} priority />
          </div>
        )}
        <div className="heroText">
          <div className="eyebrow">
            <span />
            {played.length ? 'Continue watching' : 'Recently added'}
          </div>
          <h1>{featured.series || featured.title}</h1>
          <p>
            {featured.series && featured.episode > 0
              ? 'S' + featured.season + ' E' + featured.episode + ' · ' + featured.title + ' · ' + info(featured)
              : (featured.year ? featured.year + ' · ' : '') + info(featured)}
          </p>
          <div className="actions">
            <Link to={urlFor(featured)} className="btn primary">
              <Play fill="currentColor" />
              {played.length ? 'Resume' : 'Play'}
            </Link>
            <Link to={'/title/' + featured.id} className="btn glass">
              {featured.series ? 'Episodes & Details' : 'Details'}
            </Link>
            <Save m={featured} />
          </div>
        </div>
      </section>
      <div className="homeRows">
        {played.length > 0 && (
          <>
            <h2>Continue Watching</h2>
            <div className="nfRow">
              {played.slice(0, 10).map((m) => (
                <Tile m={m} key={m.id} />
              ))}
            </div>
          </>
        )}
        {groupedLibrary.some((g) => g.episodes.length > 0) && (
          <>
            <h2>TV Shows &amp; Series</h2>
            <div className="nfRow">
              {groupedLibrary
                .filter((g) => g.episodes.length > 0)
                .slice(0, 16)
                .map((g) => (
                  <Tile m={g.media} grouped={g} key={g.media.id} />
                ))}
            </div>
          </>
        )}
        {groupedLibrary.some((g) => g.episodes.length === 0) && (
          <>
            <h2>Movies</h2>
            <div className="nfRow">
              {groupedLibrary
                .filter((g) => g.episodes.length === 0)
                .slice(0, 16)
                .map((g) => (
                  <Tile m={g.media} grouped={g} key={g.media.id} />
                ))}
            </div>
          </>
        )}
        <div className="sourceTop">
          <h2>Your library</h2>
          <Link className="item" to="/library">
            See all {groupedLibrary.length}
            <ChevronRight />
          </Link>
        </div>
        <div className="privateGrid">
          {groupedLibrary.slice(0, 12).map((g) => (
            <Tile m={g.media} grouped={g} key={g.media.id} />
          ))}
        </div>
      </div>
    </>
  )
}
export function Library({ folder = false, saved = false }: { folder?: boolean; saved?: boolean }) {
  const items = useMedia(),
    { list, prefs, progress } = useProfile(),
    pref = useStore((s) => s.pref),
    host = useStatus().role === 'host'
  const [params, change] = useSearchParams(),
    crumbs = params.getAll('folder')
  const [query, find] = useState(params.get('q') || ''),
    [type, filter] = useState('All videos'),
    [count, show] = useState(60)
  const listView = prefs.view === 'List'
  const sorted = items.filter(
    (m) =>
      (!saved || list.includes(m.id)) &&
      matches(m, query) &&
      (type === 'All videos' ||
        type === m.kind ||
        (type === 'Unwatched' && !watched(progress, m)) ||
        (type === 'Watched' && watched(progress, m))) &&
      (!folder || crumbs.every((p, i) => parts(m)[i] === p)),
  )
  sorted.sort((a, b) =>
    folder && a.series && a.series === b.series && prefs.sort === 'Date added'
      ? a.season - b.season || a.episode - b.episode
      : prefs.sort === 'Name'
        ? a.title.localeCompare(b.title, undefined, { numeric: true })
        : prefs.sort === 'File size'
          ? b.size - a.size
          : prefs.sort === 'Duration'
            ? b.duration - a.duration
            : b.added - a.added,
  )
  const dirs = new Map<string, Media[]>()
  const shown = sorted.filter((m) => {
    const d = parts(m)[crumbs.length]
    if (!folder || !d) return true
    if (!dirs.has(d)) dirs.set(d, [])
    dirs.get(d)!.push(m)
    return false
  })
  const groupedShown = !folder && !saved ? groupLibrary(shown, progress) : null
  const displayCount = groupedShown ? groupedShown.length : sorted.length
  function drill(path: string[]) {
    change({ folder: path })
    show(60)
  }
  return (
    <section className="page">
      <div className="pageHead">
        <div>
          <h1>{folder ? 'Folders' : saved ? 'Watchlist' : 'Library'}</h1>
          <small>
            {displayCount} {displayCount === 1 ? (groupedShown ? 'title' : 'video') : groupedShown ? 'titles' : 'videos'}
          </small>
        </div>
        {host && (
          <Link className="btn glass" to="/sources">
            <FolderPlus />
            Add media
          </Link>
        )}
      </div>
      <div className="toolbar">
        <div className="searchbar">
          <Search />
          <input
            type="search"
            placeholder="Search your videos"
            value={query}
            onChange={(e) => find(e.target.value)}
            aria-label="Search your videos"
          />
        </div>
        <select value={type} aria-label="Filter" onChange={(e) => filter(e.target.value)}>
          {['All videos', 'Movies', 'TV Shows', 'Anime', 'Watched', 'Unwatched'].map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
        <select value={prefs.sort} aria-label="Sort by" onChange={(e) => pref({ sort: e.target.value })}>
          {['Date added', 'Name', 'File size', 'Duration'].map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
        <div className="switcher">
          <IconBtn
            label="Grid view"
            className={!listView ? 'active' : ''}
            onClick={() => pref({ view: 'Grid' })}
          >
            <Grid2X2 />
          </IconBtn>
          <IconBtn
            label="List view"
            className={listView ? 'active' : ''}
            onClick={() => pref({ view: 'List' })}
          >
            <List />
          </IconBtn>
        </div>
      </div>
      {folder && (
        <div className="crumbs">
          <button onClick={() => drill([])}>All folders</button>
          {crumbs.map((c, i) => (
            <button key={i} onClick={() => drill(crumbs.slice(0, i + 1))}>
              <ChevronRight />
              {c}
            </button>
          ))}
        </div>
      )}
      {dirs.size > 0 && (
        <div className={listView ? 'dirList' : 'dirGrid'}>
          {[...dirs.entries()]
            .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
            .map(([name, group]) => (
              <button key={name} onClick={() => drill([...crumbs, name])}>
                <Folder />
                <span>
                  <b>{name}</b>
                  <small>{group.length} videos</small>
                </span>
                <ChevronRight />
              </button>
            ))}
        </div>
      )}
      {!sorted.length ? (
        <Empty
          title={saved ? 'Nothing saved here' : 'No videos found'}
          text={
            saved
              ? 'Use the plus button on a video to save it.'
              : items.length
                ? 'Try a different filter, search or folder.'
                : 'The laptop has no selected videos yet.'
          }
        />
      ) : (
        <div className={listView ? 'lines' : 'privateGrid'}>
          {groupedShown
            ? groupedShown.slice(0, count).map((g) => (
                <Tile list={listView} key={g.media.id} m={g.media} grouped={g} />
              ))
            : shown.slice(0, count).map((m) => <Tile list={listView} key={m.id} m={m} />)}
        </div>
      )}
      {count < (groupedShown ? groupedShown.length : shown.length) && (
        <button className="btn glass mt-6" onClick={() => show(count + 60)}>
          Show more
        </button>
      )}
    </section>
  )
}
export function Details() {
  const items = useMedia(),
    { id } = useParams(),
    m = items.find((v) => v.id === Number(id)),
    profile = useProfile(),
    mark = useStore((s) => s.mark)
  const [selectedSeason, setSelectedSeason] = useState(m?.season || 1)
  useEffect(() => {
    if (m?.season) setSelectedSeason(m.season)
  }, [m?.id, m?.season])
  useAccent(m)
  if (!m)
    return (
      <Empty title="Video unavailable" text="Choose another video from the library.">
        <Link className="btn primary" to="/library">
          Library
        </Link>
      </Empty>
    )
  const { fraction } = latest(profile.progress, m)
  const related = items
    .filter((a) =>
      m.series
        ? a.series.toLowerCase() === m.series.toLowerCase()
        : a.id !== m.id && parts(m).join('/') === parts(a).join('/'),
    )
    .sort((a, b) => a.season - b.season || a.episode - b.episode)
  const seasons = m.series
    ? [...new Set(related.map((ep) => ep.season))].sort((a, b) => a - b)
    : []
  const activeSeason = seasons.includes(selectedSeason) ? selectedSeason : seasons[0]
  const seasonEpisodes = m.series
    ? related.filter((ep) => ep.season === activeSeason)
    : related.slice(0, 8)
  const done = fraction === 1
  const metaLine = [
    m.year ? String(m.year) : '',
    m.rating ? '★ ' + m.rating.toFixed(1) : '',
    m.genres?.length ? m.genres.join(' · ') : '',
    m.network || '',
    m.airdate ? 'Aired ' + m.airdate : '',
  ]
    .filter(Boolean)
    .join('  ·  ')
  return (
    <>
      <section className="personalHero featured detailsHero">
        <div className="personalBackdrop">
          <Artwork m={m} priority />
        </div>
        <div className="heroText">
          <Back />
          <div className="detailsRow mt-8">
            {m.poster && <img className="detailsPoster" src={m.poster} alt={m.series || m.title} />}
            <div className="detailsInfo">
              <div className="eyebrow">
                <span />
                {m.series
                  ? m.series + (m.episode > 0 ? ' · S' + m.season + ' E' + m.episode : '')
                  : m.kind}
              </div>
              <h1>{m.title}</h1>
              {metaLine && <p className="metaChips">{metaLine}</p>}
              <p>
                {info(m)}
                {m.codec && ' · ' + m.codec.toUpperCase()}
                {!!m.audioTracks?.length &&
                  ' · ' + m.audioTracks.length + (m.audioTracks.length === 1 ? ' audio' : ' audio tracks')}
                {!!m.subtitles?.length &&
                  ' · ' + m.subtitles.length + (m.subtitles.length === 1 ? ' subtitle' : ' subtitles')}
              </p>
              {(m.overview || m.showOverview) && (
                <p className="overviewText">{m.overview || m.showOverview}</p>
              )}
              {m.overview && m.showOverview && m.showOverview !== m.overview && (
                <p className="overviewSub">{m.showOverview}</p>
              )}
              {m.cast && <small className="castLine">Cast · {m.cast}</small>}
              <div className="actions">
                <Link className="btn primary" to={urlFor(m)}>
                  <Play fill="currentColor" />
                  {fraction > 0 && !done ? 'Resume' : 'Play'}
                </Link>
                {!!fraction && (
                  <Link className="icon circle" aria-label="Restart" to={urlFor(m, undefined, true)}>
                    <RotateCcw />
                  </Link>
                )}
                <Save m={m} />
                <IconBtn
                  className={'circle ' + (done ? 'done' : '')}
                  label={done ? 'Mark unwatched' : 'Mark watched'}
                  onClick={() => mark([String(m.id)], !done)}
                >
                  <Check />
                </IconBtn>
              </div>
              <small className="fileInfo">{[...parts(m), m.file].join(' / ')}</small>
              {!!m.duration && m.duration <= 604800 && m.preview && (
                <Link to={urlFor(m) + '?compatible=1'} className="compat">
                  Play in compatibility mode <ChevronRight size={16} />
                </Link>
              )}
            </div>
          </div>
        </div>
      </section>
      {!!related.length && (
        <div className="homeRows">
          <div className="sourceTop">
            <h2>{m.series ? 'Episodes' : 'In the same folder'}</h2>
            {seasons.length > 1 && (
              <div className="seasonTabs" role="tablist" aria-label="Seasons">
                {seasons.map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="tab"
                    aria-selected={s === activeSeason}
                    className={'seasonTab' + (s === activeSeason ? ' active' : '')}
                    onClick={() => setSelectedSeason(s)}
                  >
                    Season {s}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className={m.series ? 'lines' : 'privateGrid'}>
            {seasonEpisodes.map((v) => (
              <Tile key={v.id} m={v} list={!!m.series} />
            ))}
          </div>
        </div>
      )}
    </>
  )
}
export function SearchPanel() {
  const [q, set] = useState(''),
    items = useMedia(),
    input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    input.current?.focus()
  }, [])
  const match = items.filter((m) => matches(m, q))
  return (
    <Dialog title="Search your library" large>
      <div className="searchbar">
        <Search />
        <input
          ref={input}
          value={q}
          onChange={(e) => set(e.target.value)}
          placeholder="Title, folder, filename or format"
          type="search"
        />
      </div>
      <div className="subhead">{match.length} results</div>
      <div className="lines">
        {match.slice(0, 12).map((m) => (
          <Tile key={m.id} m={m} list />
        ))}
      </div>
      {match.length > 12 && (
        <Link
          className="btn glass mt-4"
          to={'/library?q=' + encodeURIComponent(q)}
          onClick={() => open(null)}
        >
          See all results
        </Link>
      )}
    </Dialog>
  )
}
