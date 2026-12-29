import AsyncStorage from '@react-native-async-storage/async-storage'
import type { Connection, ProgressMap, SubStyle } from './types'

const CONN_KEY = 'reelroom:connection:v1'
const PROG_KEY = 'reelroom:progress:v1'
const SUB_KEY = 'reelroom:substyle:v1'
const RECENT_SEARCH_KEY = 'reelroom:recent-searches:v1'
const GLASS_PREFS_KEY = 'reelroom:glass-prefs:v1'

export type GlassPrefs = {
  compactOnScroll: boolean
  reducedTransparency: boolean
}

export const defaultGlassPrefs: GlassPrefs = {
  compactOnScroll: true,
  reducedTransparency: false,
}

export const defaultSubStyle: SubStyle = {
  size: 'Medium',
  color: 'White',
  background: true,
}

export async function loadConnection(): Promise<Connection | null> {
  try {
    const raw = await AsyncStorage.getItem(CONN_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export async function saveConnection(conn: Connection | null): Promise<void> {
  try {
    if (!conn) await AsyncStorage.removeItem(CONN_KEY)
    else await AsyncStorage.setItem(CONN_KEY, JSON.stringify(conn))
  } catch {}
}

export async function loadProgress(): Promise<ProgressMap> {
  try {
    const raw = await AsyncStorage.getItem(PROG_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

export async function saveProgress(map: ProgressMap): Promise<void> {
  try {
    await AsyncStorage.setItem(PROG_KEY, JSON.stringify(map))
  } catch {}
}

export async function loadSubStyle(): Promise<SubStyle> {
  try {
    const raw = await AsyncStorage.getItem(SUB_KEY)
    return raw ? { ...defaultSubStyle, ...JSON.parse(raw) } : defaultSubStyle
  } catch {
    return defaultSubStyle
  }
}

export async function saveSubStyle(style: SubStyle): Promise<void> {
  try {
    await AsyncStorage.setItem(SUB_KEY, JSON.stringify(style))
  } catch {}
}

export async function loadRecentSearches(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(RECENT_SEARCH_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.slice(0, 8) : []
  } catch {
    return []
  }
}

export async function saveRecentSearches(list: string[]): Promise<void> {
  try {
    await AsyncStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(list.slice(0, 8)))
  } catch {}
}

export async function loadGlassPrefs(): Promise<GlassPrefs> {
  try {
    const raw = await AsyncStorage.getItem(GLASS_PREFS_KEY)
    return raw ? { ...defaultGlassPrefs, ...JSON.parse(raw) } : defaultGlassPrefs
  } catch {
    return defaultGlassPrefs
  }
}

export async function saveGlassPrefs(prefs: GlassPrefs): Promise<void> {
  try {
    await AsyncStorage.setItem(GLASS_PREFS_KEY, JSON.stringify(prefs))
  } catch {}
}
