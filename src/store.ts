import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { type Media } from './catalog'

export const defaults = {
  dynamic: true,
  ambient: false,
  next: true,
  nativePlayer: true,
  speed: '1',
  language: 'English',
  subtitles: 'Off',
  subsize: 'Medium',
  subcolor: 'White',
  subback: true,
  reduced: false,
  history: true,
  view: 'Grid',
  sort: 'Date added',
}
export type Preferences = typeof defaults
export type History = Record<string, { fraction: number; time: number }>
export type Profile = {
  name: string
  list: number[]
  progress: History
  prefs: Preferences
}
const profile = (name: string): Profile => ({
  name,
  list: [],
  progress: {},
  prefs: { ...defaults },
})
type Store = {
  current: number
  profiles: Profile[]
  set: (patch: Partial<Store>) => void
  update: (patch: Partial<Profile>) => void
  pref: (patch: Partial<Preferences>) => void
  toggle: (m: Media) => void
  save: (key: string, fraction: number) => void
  mark: (keys: string[], watched: boolean) => void
  forget: (id: number) => void
  addProfile: (name: string) => void
}
export const useStore = create<Store>()(
  persist(
    (set, get) => {
      const active = () => get().profiles[get().current]
      const update = (patch: Partial<Profile>) =>
        set((s) => ({ profiles: s.profiles.map((p, i) => (i === s.current ? { ...p, ...patch } : p)) }))
      return {
        profiles: [profile('Me')],
        current: 0,
        set,
        update,
        pref: (patch) => update({ prefs: { ...active().prefs, ...patch } }),
        addProfile: (name) =>
          set((s) => ({ profiles: [...s.profiles, profile(name)], current: s.profiles.length })),
        toggle: (m) => {
          const { list } = active(),
            has = list.includes(m.id)
          update({ list: has ? list.filter((v) => v !== m.id) : [m.id, ...list] })
          notify(has ? 'Removed from watchlist' : 'Added to watchlist')
        },
        save: (key, fraction) => {
          if (active().prefs.history)
            update({ progress: { ...active().progress, [key]: { fraction, time: Date.now() } } })
        },
        mark: (keys, watched) => {
          const progress = { ...active().progress }
          for (const k of keys) {
            if (watched) progress[k] = { fraction: 1, time: Date.now() }
            else delete progress[k]
          }
          update({ progress })
          notify(watched ? 'Marked as watched' : 'Marked as unwatched')
        },
        forget: (id) => {
          update({
            progress: Object.fromEntries(
              Object.entries(active().progress).filter(([k]) => +k.split('-')[0] !== id),
            ),
          })
          notify('Removed from history')
        },
      }
    },
    {
      name: 'reelroom-personal-v2',
    },
  ),
)
export const useProfile = () => useStore((s) => s.profiles[s.current])
export function latest(progress: History, m: Media) {
  const key = String(m.id)
  return { key, fraction: progress[key]?.fraction || 0, time: progress[key]?.time || 0 }
}
export const allKeys = (m: Media) => [String(m.id)]
export const watched = (h: History, m: Media) => h[m.id]?.fraction === 1
export type Overlay = 'options' | 'source' | 'servers' | 'profiles' | 'settings' | 'search' | null
type UI = {
  modal: Overlay
  selected?: Media
  message: string
  query: string
  open: (modal: Overlay, selected?: Media, query?: string) => void
}
export const useUI = create<UI>((set) => ({
  modal: null,
  message: '',
  query: '',
  open: (modal, selected, query = '') => set({ modal, selected, query }),
}))
let timer = 0
export function notify(message: string) {
  useUI.setState({ message })
  window.clearTimeout(timer)
  timer = window.setTimeout(() => useUI.setState({ message: '' }), 2600)
}
export const open = useUI.getState().open
