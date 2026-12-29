import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { Tabs } from 'react-native-screens'
import { StatusBar } from 'expo-status-bar'
import { fetchLibrary, fetchStatus, leaveServer } from './src/api'
import { CatalogScreen, HomeScreen, LibraryScreen } from './src/BrowseScreens'
import {
  LiquidGlassNavigation,
  type NavTab,
} from './src/components/liquid-glass/LiquidGlassNavigation'
import {
  LiquidGlassSearch,
  SearchTabScreen,
} from './src/components/liquid-glass/LiquidGlassSearch'
import { DetailsScreen } from './src/DetailsScreen'
import { useReducedMotion } from './src/hooks/useReducedMotion'
import { useScrollCompact } from './src/hooks/useScrollCompact'
import { PairScreen } from './src/PairScreen'
import { PlayerScreen } from './src/PlayerScreen'
import { SettingsScreen } from './src/SettingsScreen'
import {
  defaultGlassPrefs,
  defaultSubStyle,
  loadConnection,
  loadGlassPrefs,
  loadProgress,
  loadRecentSearches,
  loadSubStyle,
  saveConnection,
  saveGlassPrefs,
  saveProgress,
  saveRecentSearches,
  saveSubStyle,
  type GlassPrefs,
} from './src/storage'
import { colors } from './src/theme'
import type { Connection, Media, ProgressMap, ShowGroup, SubStyle } from './src/types'

type NativeTabKey = NavTab | 'search'

function RootApp() {
  const [booting, setBooting] = useState(true)
  const [conn, setConn] = useState<Connection | null>(null)
  const [pending, setPending] = useState<{
    serverUrl: string
    cookie: string
    code: string
    deviceName: string
  } | null>(null)

  const [items, setItems] = useState<Media[]>([])
  const [progress, setProgress] = useState<ProgressMap>({})
  const [subStyle, setSubStyle] = useState<SubStyle>(defaultSubStyle)
  const [glassPrefs, setGlassPrefs] = useState<GlassPrefs>(defaultGlassPrefs)
  const [recentSearches, setRecentSearches] = useState<string[]>([])
  const [refreshing, setRefreshing] = useState(false)

  const [tab, setTab] = useState<NavTab>('home')
  const [nativeTab, setNativeTab] = useState<NativeTabKey>('home')
  const [navProvenance, setNavProvenance] = useState(0)
  const [searchOpen, setSearchOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [selectedGroup, setSelectedGroup] = useState<ShowGroup | null>(null)
  const [playingMedia, setPlayingMedia] = useState<Media | null>(null)

  const reducedMotion = useReducedMotion()
  const navHidden = Boolean(playingMedia || selectedGroup || settingsOpen)
  const { compact, onScroll, reset: resetCompact } = useScrollCompact(
    glassPrefs.compactOnScroll,
    searchOpen || navHidden,
  )

  const versionRef = useRef<number>(-1)

  useEffect(() => {
    Promise.all([
      loadConnection(),
      loadProgress(),
      loadSubStyle(),
      loadRecentSearches(),
      loadGlassPrefs(),
    ]).then(([savedConn, savedProg, savedSub, savedRecent, savedGlass]) => {
      if (savedConn) setConn(savedConn)
      setProgress(savedProg)
      setSubStyle(savedSub)
      setRecentSearches(savedRecent)
      setGlassPrefs(savedGlass)
      setBooting(false)
    })
  }, [])

  const syncLibrary = useCallback(
    async (silent = false) => {
      if (!conn) return
      if (!silent) setRefreshing(true)
      try {
        const st = await fetchStatus(conn.serverUrl, conn.cookie)
        if (st.role === 'guest') {
          setConn(null)
          await saveConnection(null)
          return
        }
        if (st.role === 'pending') {
          setPending({
            serverUrl: conn.serverUrl,
            cookie: conn.cookie,
            code: st.code || '',
            deviceName: conn.deviceName,
          })
          setConn(null)
          return
        }
        if (!silent || st.version !== versionRef.current || items.length === 0) {
          const list = await fetchLibrary(conn.serverUrl, conn.cookie)
          setItems(list)
          versionRef.current = st.version ?? 0
        }
      } catch {
        // Keep current cached items if laptop temporarily sleeps
      } finally {
        if (!silent) setRefreshing(false)
      }
    },
    [conn, items.length],
  )

  useEffect(() => {
    if (!conn) return
    versionRef.current = -1
    void syncLibrary(false)
    const id = setInterval(() => void syncLibrary(true), 8000)
    return () => clearInterval(id)
  }, [conn, syncLibrary])

  const handleApproved = useCallback(async (next: Connection) => {
    setPending(null)
    setConn(next)
    await saveConnection(next)
  }, [])

  const handleDisconnect = useCallback(async () => {
    if (conn) await leaveServer(conn.serverUrl, conn.cookie)
    setConn(null)
    setItems([])
    setSelectedGroup(null)
    setPlayingMedia(null)
    setSettingsOpen(false)
    setSearchOpen(false)
    await saveConnection(null)
  }, [conn])

  const handleProgress = useCallback((id: number, time: number, duration: number) => {
    if (duration <= 0) return
    const fraction = Math.min(1, Math.max(0, time / duration))
    setProgress((prev) => {
      const next: ProgressMap = {
        ...prev,
        [String(id)]: {
          fraction: fraction > 0.94 ? 1 : fraction,
          time: fraction > 0.94 ? 0 : time,
        },
      }
      void saveProgress(next)
      return next
    })
  }, [])

  const handleSubStyleChange = useCallback((next: SubStyle) => {
    setSubStyle(next)
    void saveSubStyle(next)
  }, [])

  const handleGlassPrefsChange = useCallback((next: GlassPrefs) => {
    setGlassPrefs(next)
    void saveGlassPrefs(next)
  }, [])

  const handleSaveSearch = useCallback((term: string) => {
    const clean = term.trim()
    if (!clean) return
    setRecentSearches((prev) => {
      const next = [clean, ...prev.filter((t) => t.toLowerCase() !== clean.toLowerCase())].slice(0, 8)
      void saveRecentSearches(next)
      return next
    })
  }, [])

  const handleClearRecent = useCallback(() => {
    setRecentSearches([])
    void saveRecentSearches([])
  }, [])

  const handleClearHistory = useCallback(() => {
    setProgress({})
    void saveProgress({})
  }, [])

  const handleSelectTab = useCallback(
    (next: NavTab) => {
      setTab(next)
      resetCompact()
    },
    [resetCompact],
  )

  const nextEpisode = useMemo(() => {
    if (!playingMedia || !playingMedia.series) return undefined
    const eps = items
      .filter((m) => m.series && m.series.toLowerCase() === playingMedia.series.toLowerCase())
      .sort((a, b) => a.season - b.season || a.episode - b.episode)
    const idx = eps.findIndex((e) => e.id === playingMedia.id)
    return idx >= 0 ? eps[idx + 1] : undefined
  }, [playingMedia, items])

  if (booting) {
    return (
      <View style={styles.boot}>
        <StatusBar style="light" />
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
    )
  }

  if (!conn) {
    return (
      <>
        <StatusBar style="light" />
        <PairScreen
          pendingConnection={pending}
          onPending={setPending}
          onApproved={handleApproved}
        />
      </>
    )
  }

  // On iOS: keep Apple's REAL native UITabBarController mounted at all times (hidden when
  // viewing Details/Settings/Player) so native provenance, scroll positions, and Liquid Glass
  // state never glitch or reset!
  if (Platform.OS === 'ios') {
    const overlayActive = Boolean(playingMedia || selectedGroup || settingsOpen)
    return (
      <View style={styles.root}>
        <StatusBar style="light" />
        <Tabs.Host
          colorScheme="dark"
          tabBarHidden={overlayActive}
          nativeContainerStyle={{ backgroundColor: colors.bg }}
          navStateRequest={{
            selectedScreenKey: nativeTab,
            baseProvenance: navProvenance,
          }}
          ios={{
            tabBarTintColor: colors.white,
            tabBarMinimizeBehavior: glassPrefs.compactOnScroll ? 'onScrollDown' : 'never',
            tabBarHiddenAnimationEnabled: true,
          }}
          onTabSelected={(e) => {
            const key = e.nativeEvent.selectedScreenKey as NativeTabKey
            setNativeTab(key)
            setNavProvenance(e.nativeEvent.provenance)
          }}
        >
          <Tabs.Screen
            screenKey="home"
            title="Home"
            style={{ backgroundColor: colors.bg }}
            ios={{
              icon: { type: 'sfSymbol', name: 'house' },
              selectedIcon: { type: 'sfSymbol', name: 'house.fill' },
            }}
          >
            <SafeAreaView style={styles.root} edges={['top']}>
              <HomeScreen
                conn={conn}
                items={items}
                progress={progress}
                refreshing={refreshing}
                reducedTransparency={glassPrefs.reducedTransparency}
                onRefresh={() => void syncLibrary(false)}
                onOpenGroup={(g) => setSelectedGroup(g)}
                onPlayMedia={(m) => setPlayingMedia(m)}
                onOpenSettings={() => setSettingsOpen(true)}
              />
            </SafeAreaView>
          </Tabs.Screen>

          <Tabs.Screen
            screenKey="movies"
            title="Movies"
            style={{ backgroundColor: colors.bg }}
            ios={{
              icon: { type: 'sfSymbol', name: 'film' },
              selectedIcon: { type: 'sfSymbol', name: 'film.fill' },
            }}
          >
            <SafeAreaView style={styles.root} edges={['top']}>
              <CatalogScreen
                kind="movies"
                conn={conn}
                items={items}
                progress={progress}
                refreshing={refreshing}
                reducedTransparency={glassPrefs.reducedTransparency}
                onRefresh={() => void syncLibrary(false)}
                onOpenGroup={(g) => setSelectedGroup(g)}
                onOpenSettings={() => setSettingsOpen(true)}
              />
            </SafeAreaView>
          </Tabs.Screen>

          <Tabs.Screen
            screenKey="shows"
            title="TV Shows"
            style={{ backgroundColor: colors.bg }}
            ios={{
              icon: { type: 'sfSymbol', name: 'tv' },
              selectedIcon: { type: 'sfSymbol', name: 'tv.fill' },
            }}
          >
            <SafeAreaView style={styles.root} edges={['top']}>
              <CatalogScreen
                kind="shows"
                conn={conn}
                items={items}
                progress={progress}
                refreshing={refreshing}
                reducedTransparency={glassPrefs.reducedTransparency}
                onRefresh={() => void syncLibrary(false)}
                onOpenGroup={(g) => setSelectedGroup(g)}
                onOpenSettings={() => setSettingsOpen(true)}
              />
            </SafeAreaView>
          </Tabs.Screen>

          <Tabs.Screen
            screenKey="library"
            title="Library"
            style={{ backgroundColor: colors.bg }}
            ios={{
              icon: { type: 'sfSymbol', name: 'rectangle.stack' },
              selectedIcon: { type: 'sfSymbol', name: 'rectangle.stack.fill' },
            }}
          >
            <SafeAreaView style={styles.root} edges={['top']}>
              <LibraryScreen
                conn={conn}
                items={items}
                progress={progress}
                refreshing={refreshing}
                reducedTransparency={glassPrefs.reducedTransparency}
                onRefresh={() => void syncLibrary(false)}
                onOpenGroup={(g) => setSelectedGroup(g)}
                onOpenSettings={() => setSettingsOpen(true)}
              />
            </SafeAreaView>
          </Tabs.Screen>

          <Tabs.Screen
            screenKey="search"
            title="Search"
            style={{ backgroundColor: colors.bg }}
            ios={{
              systemItem: 'search',
              role: 'search',
            }}
          >
            <SafeAreaView style={styles.root} edges={['top']}>
              <SearchTabScreen
                conn={conn}
                items={items}
                progress={progress}
                recentSearches={recentSearches}
                active={nativeTab === 'search' && !overlayActive}
                reducedTransparency={glassPrefs.reducedTransparency}
                onSaveSearch={handleSaveSearch}
                onClearRecent={handleClearRecent}
                onSelectGroup={(g) => setSelectedGroup(g)}
                onPlayMedia={(m) => setPlayingMedia(m)}
              />
            </SafeAreaView>
          </Tabs.Screen>
        </Tabs.Host>

        {selectedGroup && !playingMedia && !settingsOpen ? (
          <View style={[StyleSheet.absoluteFill, styles.overlayLayer]}>
            <DetailsScreen
              conn={conn}
              group={selectedGroup}
              progress={progress}
              onBack={() => setSelectedGroup(null)}
              onPlay={(m) => setPlayingMedia(m)}
            />
          </View>
        ) : null}

        {settingsOpen && !playingMedia ? (
          <View style={[StyleSheet.absoluteFill, styles.overlayLayer]}>
            <SettingsScreen
              conn={conn}
              totalTitles={items.length}
              glassPrefs={glassPrefs}
              onGlassPrefsChange={handleGlassPrefsChange}
              onRefresh={() => void syncLibrary(false)}
              onClearHistory={handleClearHistory}
              onDisconnect={() => void handleDisconnect()}
              onBack={() => setSettingsOpen(false)}
            />
          </View>
        ) : null}

        {playingMedia ? (
          <View style={[StyleSheet.absoluteFill, styles.overlayLayer]}>
            <PlayerScreen
              conn={conn}
              media={playingMedia}
              nextEpisode={nextEpisode}
              initialTime={progress[String(playingMedia.id)]?.time || 0}
              subStyle={subStyle}
              reducedTransparency={glassPrefs.reducedTransparency}
              onSubStyleChange={handleSubStyleChange}
              onProgress={handleProgress}
              onSelectMedia={(next) => setPlayingMedia(next)}
              onClose={() => setPlayingMedia(null)}
            />
          </View>
        ) : null}
      </View>
    )
  }

  // Android / Web fallback: custom floating Liquid Glass navigation
  if (playingMedia) {
    return (
      <PlayerScreen
        conn={conn}
        media={playingMedia}
        nextEpisode={nextEpisode}
        initialTime={progress[String(playingMedia.id)]?.time || 0}
        subStyle={subStyle}
        reducedTransparency={glassPrefs.reducedTransparency}
        onSubStyleChange={handleSubStyleChange}
        onProgress={handleProgress}
        onSelectMedia={(next) => setPlayingMedia(next)}
        onClose={() => setPlayingMedia(null)}
      />
    )
  }

  if (settingsOpen) {
    return (
      <>
        <StatusBar style="light" />
        <SettingsScreen
          conn={conn}
          totalTitles={items.length}
          glassPrefs={glassPrefs}
          onGlassPrefsChange={handleGlassPrefsChange}
          onRefresh={() => void syncLibrary(false)}
          onClearHistory={handleClearHistory}
          onDisconnect={() => void handleDisconnect()}
          onBack={() => setSettingsOpen(false)}
        />
      </>
    )
  }

  if (selectedGroup) {
    return (
      <>
        <StatusBar style="light" />
        <DetailsScreen
          conn={conn}
          group={selectedGroup}
          progress={progress}
          onBack={() => setSelectedGroup(null)}
          onPlay={(m) => setPlayingMedia(m)}
        />
      </>
    )
  }

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <StatusBar style="light" />
      <View style={{ flex: 1 }}>
        {tab === 'home' ? (
          <HomeScreen
            conn={conn}
            items={items}
            progress={progress}
            refreshing={refreshing}
            reducedTransparency={glassPrefs.reducedTransparency}
            onScroll={onScroll}
            onRefresh={() => void syncLibrary(false)}
            onOpenGroup={(g) => setSelectedGroup(g)}
            onPlayMedia={(m) => setPlayingMedia(m)}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        ) : tab === 'movies' || tab === 'shows' ? (
          <CatalogScreen
            kind={tab}
            conn={conn}
            items={items}
            progress={progress}
            refreshing={refreshing}
            reducedTransparency={glassPrefs.reducedTransparency}
            onScroll={onScroll}
            onRefresh={() => void syncLibrary(false)}
            onOpenGroup={(g) => setSelectedGroup(g)}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        ) : (
          <LibraryScreen
            conn={conn}
            items={items}
            progress={progress}
            refreshing={refreshing}
            reducedTransparency={glassPrefs.reducedTransparency}
            onScroll={onScroll}
            onRefresh={() => void syncLibrary(false)}
            onOpenGroup={(g) => setSelectedGroup(g)}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        )}
      </View>

      <LiquidGlassNavigation
        activeTab={tab}
        onSelectTab={handleSelectTab}
        onOpenSearch={() => setSearchOpen(true)}
        compact={compact}
        hidden={navHidden}
        searchOpen={searchOpen}
        reducedMotion={reducedMotion}
        reducedTransparency={glassPrefs.reducedTransparency}
      />

      <LiquidGlassSearch
        visible={searchOpen}
        conn={conn}
        items={items}
        progress={progress}
        recentSearches={recentSearches}
        reducedMotion={reducedMotion}
        reducedTransparency={glassPrefs.reducedTransparency}
        onSaveSearch={handleSaveSearch}
        onClearRecent={handleClearRecent}
        onSelectGroup={(g) => setSelectedGroup(g)}
        onPlayMedia={(m) => setPlayingMedia(m)}
        onClose={() => setSearchOpen(false)}
      />
    </SafeAreaView>
  )
}

export default function App() {
  return (
    <SafeAreaProvider>
      <RootApp />
    </SafeAreaProvider>
  )
}

const styles = StyleSheet.create({
  boot: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  root: { flex: 1, backgroundColor: colors.bg },
  overlayLayer: { backgroundColor: colors.bg, zIndex: 100 },
})
