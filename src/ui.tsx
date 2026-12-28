import { useEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { motion } from 'motion/react'
import {
  ArrowLeft,
  ChevronRight,
  Check,
  Plus,
  Play,
  X,
  Film,
  Ellipsis,
  Trash2,
  Info,
  RotateCcw,
  CheckCircle2,
} from 'lucide-react'
import { useStore, useProfile, latest, open, useUI, watched, allKeys } from './store'
import { type Media } from './catalog'

export const Logo = () => (
  <Link className="brand" to="/" onClick={() => open(null)}>
    <img src="/mark.svg" alt="" />
    ReelRoom
  </Link>
)
export function IconBtn({
  label,
  children,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} className={'icon ' + className} {...props}>
      {children}
    </button>
  )
}
export function Dialog({
  children,
  title,
  large = false,
  back,
  onDismiss = () => open(null),
}: {
  children: ReactNode
  title: string
  large?: boolean
  back?: () => void
  onDismiss?: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    document.body.style.overflow = 'hidden'
    return () => {
      d.close()
      document.body.style.overflow = ''
    }
  }, [])
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        onDismiss()
      }}
      onClick={(e) => {
        if (e.target === ref.current) onDismiss()
      }}
      className={large ? 'large' : ''}
    >
      <motion.div
        className="dialogContent"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.26 }}
      >
        <div className="dialogTop">
          {back && (
            <IconBtn label="Back" onClick={back}>
              <ArrowLeft />
            </IconBtn>
          )}
          <h2>{title}</h2>
          <IconBtn className="ml-auto" label="Close" onClick={onDismiss}>
            <X />
          </IconBtn>
        </div>
        {children}
      </motion.div>
    </dialog>
  )
}
export const Back = () => {
  const nav = useNavigate()
  return (
    <IconBtn
      label="Back"
      className="circle"
      onClick={() => (window.history.state?.idx ? nav(-1) : nav('/'))}
    >
      <ArrowLeft />
    </IconBtn>
  )
}
export function Artwork({
  m,
  poster = false,
  backdrop = false,
  priority = false,
}: {
  m: Media
  wide?: boolean
  poster?: boolean
  backdrop?: boolean
  priority?: boolean
}) {
  const [failed, set] = useState(false)
  const primary = backdrop
    ? m.backdrop || m.preview || m.poster
    : poster
      ? m.poster || m.preview
      : m.preview || m.backdrop || m.poster
  const fallback = backdrop ? m.preview : poster ? m.preview : ''
  const src = failed ? fallback : primary
  if (!src)
    return (
      <div className="fallback">
        <Film />
        <b>{m.series || m.title}</b>
      </div>
    )
  return (
    <img
      className={'art' + (poster && m.poster && !failed ? ' posterArt' : '')}
      key={src}
      src={src}
      alt=""
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      onError={() => set(true)}
      onLoad={(e) => e.currentTarget.classList.add('loaded')}
    />
  )
}
export function useAccent(m?: Media) {
  const { prefs } = useProfile()
  useEffect(() => {
    let live = true
    const root = document.documentElement
    const set = (s: string) => root.style.setProperty('--ambient', s)
    if (!prefs.dynamic || !m?.preview) {
      set('#ff624a')
      return
    }
    const im = new Image()
    im.onload = () => {
      if (!live) return
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 24
      const c = canvas.getContext('2d')
      if (!c) return
      c.drawImage(im, 0, 0, 24, 24)
      const d = c.getImageData(0, 0, 24, 24).data
      const bins = Array.from({ length: 64 }, () => [0, 0, 0, 0])
      for (let i = 0; i < d.length; i += 4) {
        const [r, g, b] = d.slice(i, i + 3)
        const mx = Math.max(r, g, b),
          sat = mx - Math.min(r, g, b)
        if (mx < 60 || sat < 23) continue
        const a = bins[(r >> 6) * 16 + (g >> 6) * 4 + (b >> 6)]
        a[0] += r * sat
        a[1] += g * sat
        a[2] += b * sat
        a[3] += sat
      }
      const [r, g, b, w] = bins.sort((a, b) => b[3] - a[3])[0]
      set(w ? 'rgb(' + [r, g, b].map((n) => Math.round(n / w)).join(',') + ')' : '#ff624a')
    }
    im.src = m.preview
    return () => {
      live = false
    }
  }, [m?.preview, prefs.dynamic])
}
export const urlFor = (m: Media, key?: string, restart = false) =>
  '/play/' +
  (key || latest(useStore.getState().profiles[useStore.getState().current].progress, m).key) +
  (restart ? '?restart=1' : '')
export function Save({ m, label = false }: { m: Media; label?: boolean }) {
  const has = useProfile().list.includes(m.id),
    toggle = useStore((s) => s.toggle)
  return (
    <IconBtn
      label={has ? 'Remove from watchlist' : 'Add to watchlist'}
      className={label ? 'btn glass' : 'circle glass'}
      onClick={() => toggle(m)}
    >
      {has ? <Check /> : <Plus />}
      {label && (has ? 'In watchlist' : 'Watchlist')}
    </IconBtn>
  )
}
export function Empty({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <Film size={38} />
      <h2>{title}</h2>
      <p>{text}</p>
      {children}
    </div>
  )
}
export function More({ m }: { m: Media }) {
  return (
    <IconBtn label={'More options for ' + m.title} onClick={() => open('options', m)} className="more">
      <Ellipsis />
    </IconBtn>
  )
}
export function Options() {
  const m = useUI((s) => s.selected)!,
    { progress, list } = useProfile(),
    { mark, forget, toggle } = useStore(),
    nav = useNavigate()
  const done = watched(progress, m),
    { fraction } = latest(progress, m)
  function go(path: string) {
    open(null)
    nav(path)
  }
  return (
    <Dialog title={m.title}>
      <div className="items">
        <button onClick={() => go(urlFor(m))}>
          <Play />
          {fraction > 0 && fraction < 1 ? 'Resume' : 'Play now'}
        </button>
        {!!fraction && (
          <button onClick={() => go(urlFor(m, undefined, true))}>
            <RotateCcw />
            Restart
          </button>
        )}
        <button onClick={() => go('/title/' + m.id)}>
          <Info />
          More information
          <ChevronRight className="ml-auto" />
        </button>
        <button
          onClick={() => {
            toggle(m)
            open(null)
          }}
        >
          {list.includes(m.id) ? <Check /> : <Plus />}
          {list.includes(m.id) ? 'Remove from' : 'Add to'} watchlist
        </button>
        <button
          onClick={() => {
            mark(allKeys(m), !done)
            open(null)
          }}
        >
          <CheckCircle2 />
          Mark as {done ? 'unwatched' : 'watched'}
        </button>
        {!!fraction && (
          <button
            onClick={() => {
              forget(m.id)
              open(null)
            }}
          >
            <Trash2 />
            Remove from history
          </button>
        )}
      </div>
    </Dialog>
  )
}
