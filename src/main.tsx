import { useEffect, useState, lazy, Suspense, Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route, Link, NavLink, useLocation } from 'react-router-dom'
import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import {
  Search,
  Settings as Cog,
  Folder,
  LibraryBig,
  Home as House,
  Bookmark,
  Wifi,
  LockKeyhole,
  FolderPlus,
  Check,
  Users,
  LogOut,
  ServerOff,
} from 'lucide-react'
import '@fontsource-variable/inter'
import './styles.css'
import './responsive.css'
import './library.css'
import './settings.css'
import './private.css'
import { LibraryContext, request, client, action, useStatus } from './service'
import { useProfile, open, useUI, useStore } from './store'
import type { Status, Media } from './catalog'
import { Logo, Dialog, IconBtn, Options, Empty } from './ui'
import { Home, Library, Details, SearchPanel } from './Library'
import { Sources, SharePanel } from './Sharing'
import { Landing } from './Landing'
const Player = lazy(() => import('./Player'))
function Settings() {
  const status = useStatus(),
    { prefs } = useProfile(),
    { pref, profiles, current } = useStore()
  return (
    <Dialog title="This device">
      <div className="items">
        {status.role === 'host' && (
          <>
            <Link to="/sources" onClick={() => open(null)}>
              <FolderPlus />
              Manage media sources
            </Link>
            <button onClick={() => open('servers')}>
              <Wifi />
              Network sharing
            </button>
          </>
        )}
        <button onClick={() => open('profiles')}>
          <Users />
          Profile · {profiles[current].name}
        </button>
      </div>
      <div className="optionsGroup">
        {typeof window !== 'undefined' && 'reelroomDesktop' in window && (
          <label className="setting">
            Native 4K engine (mpv)
            <input
              className="toggle"
              type="checkbox"
              checked={prefs.nativePlayer ?? true}
              onChange={(e) => pref({ nativePlayer: e.target.checked })}
            />
          </label>
        )}
        <label className="setting">
          Autoplay next episode
          <input
            className="toggle"
            type="checkbox"
            checked={prefs.next}
            onChange={(e) => pref({ next: e.target.checked })}
          />
        </label>
        <label className="setting">
          Remember progress
          <input
            className="toggle"
            type="checkbox"
            checked={prefs.history}
            onChange={(e) => pref({ history: e.target.checked })}
          />
        </label>
        <label className="setting">
          Reduce motion
          <input
            className="toggle"
            type="checkbox"
            checked={prefs.reduced}
            onChange={(e) => pref({ reduced: e.target.checked })}
          />
        </label>
        <label className="setting">
          Artwork colors
          <input
            className="toggle"
            type="checkbox"
            checked={prefs.dynamic}
            onChange={(e) => pref({ dynamic: e.target.checked })}
          />
        </label>
        <label className="setting">
          Playback speed
          <select value={prefs.speed} onChange={(e) => pref({ speed: e.target.value })}>
            {['0.5', '0.75', '1', '1.25', '1.5', '2'].map((v) => (
              <option value={v} key={v}>
                {v}×
              </option>
            ))}
          </select>
        </label>
      </div>
      <small className="mt-5">
        Watchlists and playback progress are saved in this browser.{' '}
        {status.role === 'host' &&
          (status.ffmpeg
            ? 'FFmpeg is available for previews and compatibility playback.'
            : 'Install FFmpeg and FFprobe for video previews and compatibility playback.')}
      </small>
      {status.role === 'viewer' && (
        <button
          className="btn glass w-full mt-4"
          onClick={async () => {
            await action('leave')
            open(null)
          }}
        >
          <LogOut />
          Disconnect
        </button>
      )}
    </Dialog>
  )
}
function Profiles() {
  const { profiles, current, set, addProfile } = useStore(),
    [name, change] = useState('')
  return (
    <Dialog title="Who’s watching?" back={() => open('settings')}>
      <div className="items">
        {profiles.map((p, i) => (
          <button
            key={i}
            onClick={() => {
              set({ current: i })
              open(null)
            }}
          >
            <span className="avatar">{p.name[0]}</span>
            {p.name}
            {current === i && <Check className="ml-auto" />}
          </button>
        ))}
      </div>
      <form
        className="flex gap-2 mt-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) {
            addProfile(name.trim())
            open(null)
          }
        }}
      >
        <input
          type="text"
          required
          maxLength={20}
          value={name}
          placeholder="Profile name"
          onChange={(e) => change(e.target.value)}
        />
        <button className="btn glass">Add</button>
      </form>
    </Dialog>
  )
}
function Header() {
  const status = useStatus(),
    host = status.role === 'host',
    [compact, set] = useState(false)
  const pending = status.devices?.filter((d) => !d.approved).length || 0
  useEffect(() => {
    const update = () => set(scrollY > 32)
    update()
    addEventListener('scroll', update)
    return () => removeEventListener('scroll', update)
  }, [])
  return (
    <>
      <header className={compact ? 'compact' : ''}>
        <Logo />
        <nav className="desktopNav">
          {[
            ['/', 'Home'],
            ['/library', 'Library'],
            ['/folders', 'Folders'],
            ['/watchlist', 'Watchlist'],
          ].map(([path, label]) => (
            <NavLink key={path} to={path}>
              {({ isActive }) => (
                <>
                  {label}
                  {isActive && <motion.span layoutId="active" />}
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="utilities">
          {host && (
            <IconBtn label="Add media" onClick={() => open('source')}>
              <FolderPlus />
            </IconBtn>
          )}
          <IconBtn label="Search" onClick={() => open('search')}>
            <Search />
          </IconBtn>
          {host && (
            <button
              className={'networkButton ' + (status.network ? 'on' : '')}
              onClick={() => open('servers')}
            >
              {status.network ? <Wifi size={17} /> : <LockKeyhole size={16} />}
              <span>Sharing</span>
              {!!pending && <i>{pending}</i>}
            </button>
          )}
          <IconBtn label="Settings" onClick={() => open('settings')}>
            <Cog />
          </IconBtn>
        </div>
      </header>
      <nav className="bottomNav">
        <NavLink to="/">
          <House />
          Home
        </NavLink>
        <NavLink to="/library">
          <LibraryBig />
          Library
        </NavLink>
        <NavLink to="/folders">
          <Folder />
          Folders
        </NavLink>
        <NavLink to="/watchlist">
          <Bookmark />
          Watchlist
        </NavLink>
        <button onClick={() => open('settings')}>
          <Cog />
          Settings
        </button>
      </nav>
      {pending > 0 && (
        <button className="pending" onClick={() => open('servers')}>
          <Wifi size={17} />
          Review {pending} device {pending === 1 ? 'request' : 'requests'}
        </button>
      )}
    </>
  )
}
function Frame() {
  const { pathname, search } = useLocation(),
    playing = pathname.startsWith('/play/'),
    status = useStatus(),
    { modal, message } = useUI(),
    { prefs } = useProfile()
  useEffect(() => {
    scrollTo(0, 0)
    open(null)
  }, [pathname, search])
  useEffect(() => {
    document.documentElement.dataset.motion = prefs.reduced ? 'Off' : 'Full'
  }, [prefs.reduced])
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (!playing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        open(modal === 'search' ? null : 'search')
      }
    }
    addEventListener('keydown', f)
    return () => removeEventListener('keydown', f)
  }, [modal, playing])
  return (
    <MotionConfig reducedMotion={prefs.reduced ? 'always' : 'user'}>
      {!playing && <Header />}
      <Suspense fallback={<Loading />}>
        <motion.main
          key={pathname + search}
          initial={{ opacity: 0.1 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.26 }}
        >
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/library" element={<Library />} />
            <Route path="/folders" element={<Library folder />} />
            <Route path="/watchlist" element={<Library saved />} />
            {status.role === 'host' && <Route path="/sources" element={<Sources />} />}
            <Route path="/title/:id" element={<Details />} />
            <Route path="/play/:key" element={<Player />} />
            <Route path="*" element={<Home />} />
          </Routes>
        </motion.main>
      </Suspense>
      {!playing && (
        <footer>
          <Logo />
          <span>
            {status.role === 'host'
              ? status.network
                ? 'Sharing with approved devices'
                : 'Only on this laptop'
              : 'Private library'}
          </span>
          {status.role === 'host' && <Link to="/sources">Media sources</Link>}
        </footer>
      )}
      {modal === 'options' ? (
        <Options />
      ) : modal === 'servers' && status.role === 'host' ? (
        <SharePanel />
      ) : modal === 'search' ? (
        <SearchPanel />
      ) : modal === 'profiles' ? (
        <Profiles />
      ) : modal === 'source' && status.role === 'host' ? (
        <Dialog title="Add media" large>
          <Sources compact />
        </Dialog>
      ) : modal === 'settings' ? (
        <Settings />
      ) : null}
      <AnimatePresence>
        {message && (
          <motion.div
            className="toast"
            role="status"
            key={message}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
          >
            <Check />
            {message}
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  )
}
function Loading() {
  return (
    <div className="splash">
      <Logo />
    </div>
  )
}
function App() {
  const { pathname } = useLocation()
  const [enteredLocal, setEnteredLocal] = useState(false)
  const state = useQuery({
    queryKey: ['status'],
    queryFn: () => request<Status>('status'),
    refetchInterval: (q) => (q.state.status === 'error' ? false : 2000),
    refetchIntervalInBackground: true,
  })
  const status = state.data,
    allowed = status?.role === 'host' || status?.role === 'viewer'
  const { data, error, refetch } = useQuery({
    queryKey: ['videos'],
    enabled: allowed,
    queryFn: () => request<Media[]>('library'),
    staleTime: Infinity,
  })
  useEffect(() => {
    if (allowed) void refetch()
    else client.removeQueries({ queryKey: ['videos'] })
  }, [status?.version, allowed, refetch])

  // Deployed static web app (no local Node backend at /api/status) → show cinematic Host/User Landing Page
  if (state.error) {
    return <Landing localAvailable={false} />
  }
  if (allowed && error)
    return (
      <div className="pairScreen">
        <div className="pairBox">
          <ServerOff size={38} />
          <h1>Library offline</h1>
          <p>Keep ReelRoom running on the laptop and check that both devices are on the same network.</p>
          <button
            className="btn glass"
            onClick={() => {
              void state.refetch()
              if (allowed) void refetch()
            }}
          >
            Try again
          </button>
        </div>
      </div>
    )
  if (!status) return <Loading />
  if (pathname === '/welcome' && !enteredLocal) {
    return (
      <Landing
        status={status}
        localAvailable
        onEnterHost={() => setEnteredLocal(true)}
      />
    )
  }
  if (!allowed) {
    return <Landing status={status} localAvailable />
  }
  if (!data) return <Loading />
  return (
    <LibraryContext.Provider value={{ status, items: data }}>
      <Frame />
    </LibraryContext.Provider>
  )
}
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <Empty title="Unable to open this view" text="Try returning to your library.">
        <a className="btn primary" href="/">
          Home
        </a>
      </Empty>
    ) : (
      this.props.children
    )
  }
}
createRoot(document.getElementById('root')!).render(
  <Boundary>
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </Boundary>,
)
