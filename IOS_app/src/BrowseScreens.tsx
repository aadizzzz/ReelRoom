import React, { useMemo, useState } from 'react'
import {
  Dimensions,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { authHeaders, formatRuntime, groupLibrary } from './api'
import { LiquidGlassButton } from './components/liquid-glass/LiquidGlassSurface'
import { colors, radius } from './theme'
import type { Connection, Media, ProgressMap, ShowGroup } from './types'

const { width: SCREEN_W } = Dimensions.get('window')

function cardArtwork(conn: Connection, m: Media) {
  const path = m.backdrop || m.preview || m.poster
  if (!path) return null
  return {
    uri: conn.serverUrl + path,
    headers: authHeaders(conn.cookie),
  }
}

function LandscapeCard({
  conn,
  group,
  progress,
  width,
  onPress,
}: {
  conn: Connection
  group: ShowGroup
  progress: ProgressMap
  width: number
  onPress: () => void
}) {
  const m = group.media
  const isShow = group.episodes.length > 0
  const displayTitle = isShow ? m.series : m.title
  const art = cardArtwork(conn, m)
  const prog = progress[m.id]?.fraction || 0
  const height = Math.round(width * 0.5625)

  return (
    <Pressable style={[styles.card, { width }]} onPress={onPress}>
      <View style={[styles.cardMedia, { width, height }]}>
        {art ? (
          <Image source={art} style={StyleSheet.absoluteFill} resizeMode="cover" />
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.placeholder]}>
            <Ionicons name="film-outline" size={28} color={colors.textMuted} />
          </View>
        )}
        <View style={styles.cardScrim} />
        <View style={styles.cardBadges}>
          {m.quality ? (
            <View style={styles.pill}>
              <Text style={styles.pillText}>{m.quality}</Text>
            </View>
          ) : null}
          {isShow ? (
            <View style={[styles.pill, styles.pillAccent]}>
              <Text style={styles.pillText}>{group.episodes.length} eps</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.cardTitleWrap}>
          <Text style={styles.cardTitle} numberOfLines={2}>
            {displayTitle}
          </Text>
          <Text style={styles.cardSub} numberOfLines={1}>
            {[
              isShow && group.seasons > 0
                ? `${group.seasons} ${group.seasons === 1 ? 'Season' : 'Seasons'}`
                : formatRuntime(m.duration),
              m.year ? String(m.year) : '',
              m.rating ? `★ ${m.rating.toFixed(1)}` : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>
        {prog > 0.01 && prog < 0.98 ? (
          <View style={styles.progTrack}>
            <View style={[styles.progFill, { width: `${Math.min(100, prog * 100)}%` }]} />
          </View>
        ) : null}
      </View>
    </Pressable>
  )
}

export function HomeScreen({
  conn,
  items,
  progress,
  refreshing,
  reducedTransparency = false,
  onScroll,
  onRefresh,
  onOpenGroup,
  onPlayMedia,
  onOpenSettings,
}: {
  conn: Connection
  items: Media[]
  progress: ProgressMap
  refreshing: boolean
  reducedTransparency?: boolean
  onScroll?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void
  onRefresh: () => void
  onOpenGroup: (group: ShowGroup) => void
  onPlayMedia: (media: Media) => void
  onOpenSettings: () => void
}) {
  const groups = useMemo(() => groupLibrary(items, progress), [items, progress])
  const continueWatching = useMemo(
    () =>
      groups.filter((g) => {
        const p = progress[g.media.id]?.fraction || 0
        return p > 0.01 && p < 0.95
      }),
    [groups, progress],
  )
  const shows = useMemo(() => groups.filter((g) => g.episodes.length > 0), [groups])
  const movies = useMemo(() => groups.filter((g) => g.episodes.length === 0), [groups])
  const hero = continueWatching[0] || groups[0]
  const cardW = Math.min(248, Math.round(SCREEN_W * 0.64))

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.homeContent}
      onScroll={onScroll}
      scrollEventThrottle={16}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />
      }
    >
      <View style={styles.topHeader}>
        <View style={styles.brandRow}>
          <View style={styles.logoSmall}>
            <Text style={styles.logoSmallText}>R</Text>
          </View>
          <Text style={styles.headerBrand}>ReelRoom</Text>
        </View>
        <View style={styles.headerRight}>
          <View style={styles.onlinePill}>
            <View style={styles.onlineDot} />
            <Text style={styles.onlineText}>{items.length} titles</Text>
          </View>
          <LiquidGlassButton
            onPress={onOpenSettings}
            reducedTransparency={reducedTransparency}
            accessibilityLabel="Settings"
            style={styles.settingsIconBtn}
          >
            <Ionicons name="settings-outline" size={18} color={colors.white} />
          </LiquidGlassButton>
        </View>
      </View>

      {hero ? (
        <Pressable style={styles.hero} onPress={() => onOpenGroup(hero)}>
          {cardArtwork(conn, hero.media) ? (
            <Image
              source={cardArtwork(conn, hero.media)!}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
            />
          ) : (
            <View style={[StyleSheet.absoluteFill, styles.placeholder]} />
          )}
          <View style={styles.heroScrim} />
          <View style={styles.heroBody}>
            <View style={styles.heroMetaRow}>
              {hero.media.quality ? (
                <View style={styles.pill}>
                  <Text style={styles.pillText}>{hero.media.quality}</Text>
                </View>
              ) : null}
              {hero.episodes.length > 0 ? (
                <View style={[styles.pill, styles.pillAccent]}>
                  <Text style={styles.pillText}>
                    {hero.seasons}S · {hero.episodes.length} eps
                  </Text>
                </View>
              ) : null}
              {hero.media.rating ? (
                <View style={styles.pill}>
                  <Text style={styles.pillText}>★ {hero.media.rating.toFixed(1)}</Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.heroTitle} numberOfLines={2}>
              {hero.episodes.length > 0 ? hero.media.series : hero.media.title}
            </Text>
            {hero.media.showOverview || hero.media.overview ? (
              <Text style={styles.heroOverview} numberOfLines={2}>
                {hero.media.showOverview || hero.media.overview}
              </Text>
            ) : null}
            <View style={styles.heroActions}>
              <Pressable style={styles.playBtn} onPress={() => onPlayMedia(hero.media)}>
                <Ionicons name="play" size={18} color={colors.black} />
                <Text style={styles.playBtnText}>
                  {(progress[hero.media.id]?.fraction || 0) > 0.02
                    ? hero.episodes.length > 0
                      ? `Resume S${hero.media.season} E${hero.media.episode}`
                      : 'Resume'
                    : 'Play'}
                </Text>
              </Pressable>
              <Pressable style={styles.infoBtn} onPress={() => onOpenGroup(hero)}>
                <Ionicons name="information-circle-outline" size={19} color={colors.white} />
                <Text style={styles.infoBtnText}>Details</Text>
              </Pressable>
            </View>
          </View>
        </Pressable>
      ) : (
        <View style={styles.emptyBox}>
          <Ionicons name="film-outline" size={40} color={colors.textMuted} />
          <Text style={styles.emptyTitle}>Your ReelRoom library is empty</Text>
          <Text style={styles.emptySub}>
            Add folders or videos on your laptop and pull down to refresh.
          </Text>
        </View>
      )}

      {continueWatching.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Continue Watching</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {continueWatching.map((g) => (
              <LandscapeCard
                key={'cw-' + g.media.id}
                conn={conn}
                group={g}
                progress={progress}
                width={cardW}
                onPress={() => onOpenGroup(g)}
              />
            ))}
          </ScrollView>
        </View>
      ) : null}

      {shows.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>TV Shows & Series</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {shows.map((g) => (
              <LandscapeCard
                key={'show-' + g.media.id}
                conn={conn}
                group={g}
                progress={progress}
                width={cardW}
                onPress={() => onOpenGroup(g)}
              />
            ))}
          </ScrollView>
        </View>
      ) : null}

      {movies.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Movies & Videos</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {movies.map((g) => (
              <LandscapeCard
                key={'mov-' + g.media.id}
                conn={conn}
                group={g}
                progress={progress}
                width={cardW}
                onPress={() => onOpenGroup(g)}
              />
            ))}
          </ScrollView>
        </View>
      ) : null}
    </ScrollView>
  )
}

export function CatalogScreen({
  kind,
  conn,
  items,
  progress,
  refreshing,
  reducedTransparency = false,
  onScroll,
  onRefresh,
  onOpenGroup,
  onOpenSettings,
}: {
  kind: 'movies' | 'shows'
  conn: Connection
  items: Media[]
  progress: ProgressMap
  refreshing: boolean
  reducedTransparency?: boolean
  onScroll?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void
  onRefresh: () => void
  onOpenGroup: (group: ShowGroup) => void
  onOpenSettings: () => void
}) {
  const groups = useMemo(() => groupLibrary(items, progress), [items, progress])
  const filtered = useMemo(
    () =>
      groups.filter((g) => (kind === 'shows' ? g.episodes.length > 0 : g.episodes.length === 0)),
    [groups, kind],
  )
  const gridCardW = Math.floor((SCREEN_W - 16 * 2 - 12) / 2)

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.libContent}
      onScroll={onScroll}
      scrollEventThrottle={16}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />
      }
    >
      <View style={styles.pageHeaderRow}>
        <View>
          <Text style={styles.pageTitle}>{kind === 'shows' ? 'TV Shows' : 'Movies'}</Text>
          <Text style={styles.pageSub}>
            {filtered.length} {filtered.length === 1 ? 'title' : 'titles'} ready to stream
          </Text>
        </View>
        <LiquidGlassButton
          onPress={onOpenSettings}
          reducedTransparency={reducedTransparency}
          accessibilityLabel="Settings"
          style={styles.settingsIconBtn}
        >
          <Ionicons name="settings-outline" size={18} color={colors.white} />
        </LiquidGlassButton>
      </View>

      <View style={styles.grid}>
        {filtered.map((g) => (
          <LandscapeCard
            key={kind + '-' + g.media.id}
            conn={conn}
            group={g}
            progress={progress}
            width={gridCardW}
            onPress={() => onOpenGroup(g)}
          />
        ))}
      </View>
      {filtered.length === 0 ? (
        <View style={styles.emptyBox}>
          <Ionicons
            name={kind === 'shows' ? 'tv-outline' : 'film-outline'}
            size={36}
            color={colors.textMuted}
          />
          <Text style={styles.emptySub}>
            No {kind === 'shows' ? 'TV shows' : 'movies'} in your library yet.
          </Text>
        </View>
      ) : null}
    </ScrollView>
  )
}

export function LibraryScreen({
  conn,
  items,
  progress,
  refreshing,
  reducedTransparency = false,
  onScroll,
  onRefresh,
  onOpenGroup,
  onOpenSettings,
}: {
  conn: Connection
  items: Media[]
  progress: ProgressMap
  refreshing: boolean
  reducedTransparency?: boolean
  onScroll?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void
  onRefresh: () => void
  onOpenGroup: (group: ShowGroup) => void
  onOpenSettings: () => void
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'shows' | 'movies'>('all')
  const groups = useMemo(() => groupLibrary(items, progress), [items, progress])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return groups.filter((g) => {
      const isShow = g.episodes.length > 0
      if (filter === 'shows' && !isShow) return false
      if (filter === 'movies' && isShow) return false
      if (!q) return true
      const hay = `${g.media.series} ${g.media.title} ${(g.media.genres || []).join(' ')}`.toLowerCase()
      return hay.includes(q)
    })
  }, [groups, query, filter])

  const gridCardW = Math.floor((SCREEN_W - 16 * 2 - 12) / 2)

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.libContent}
      onScroll={onScroll}
      scrollEventThrottle={16}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />
      }
    >
      <View style={styles.pageHeaderRow}>
        <Text style={styles.pageTitle}>My Library</Text>
        <LiquidGlassButton
          onPress={onOpenSettings}
          reducedTransparency={reducedTransparency}
          accessibilityLabel="Settings"
          style={styles.settingsIconBtn}
        >
          <Ionicons name="settings-outline" size={18} color={colors.white} />
        </LiquidGlassButton>
      </View>
      <View style={styles.searchWrap}>
        <Ionicons name="search" size={18} color={colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search shows, movies, genres..."
          placeholderTextColor={colors.textMuted}
          value={query}
          onChangeText={setQuery}
        />
        {query ? (
          <Pressable onPress={() => setQuery('')}>
            <Ionicons name="close-circle" size={18} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </View>

      <View style={styles.chipsRow}>
        {([
          ['all', 'All'],
          ['shows', 'TV Shows'],
          ['movies', 'Movies'],
        ] as const).map(([key, label]) => (
          <Pressable
            key={key}
            style={[styles.chip, filter === key && styles.chipActive]}
            onPress={() => setFilter(key)}
          >
            <Text style={[styles.chipText, filter === key && styles.chipTextActive]}>{label}</Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.grid}>
        {filtered.map((g) => (
          <LandscapeCard
            key={'lib-' + g.media.id}
            conn={conn}
            group={g}
            progress={progress}
            width={gridCardW}
            onPress={() => onOpenGroup(g)}
          />
        ))}
      </View>
      {filtered.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptySub}>No matching titles found.</Text>
        </View>
      ) : null}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  homeContent: { paddingBottom: 124, gap: 22 },
  libContent: { padding: 16, paddingBottom: 124, gap: 14 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  settingsIconBtn: { width: 40, height: 40 },
  pageHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pageSub: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logoSmall: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoSmallText: { color: colors.white, fontWeight: '900', fontSize: 17 },
  headerBrand: { color: colors.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.4 },
  onlinePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  onlineDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.success },
  onlineText: { color: colors.textSoft, fontSize: 12, fontWeight: '600' },
  hero: {
    marginHorizontal: 16,
    height: Math.round(SCREEN_W * 0.62),
    borderRadius: radius.xl,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'flex-end',
  },
  heroScrim: {
    position: 'absolute', top: 0, right: 0, bottom: 0, left: 0,
    backgroundColor: 'rgba(8,9,11,0.52)',
  },
  heroBody: { padding: 18, gap: 8 },
  heroMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  heroTitle: {
    color: colors.white,
    fontSize: 24,
    fontWeight: '900',
    letterSpacing: -0.4,
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowRadius: 8,
  },
  heroOverview: { color: '#d7dce8', fontSize: 13, lineHeight: 18 },
  heroActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  playBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.white,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  playBtnText: { color: colors.black, fontSize: 14, fontWeight: '800' },
  infoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  infoBtnText: { color: colors.white, fontSize: 14, fontWeight: '700' },
  section: { gap: 10 },
  sectionTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
    paddingHorizontal: 16,
    letterSpacing: -0.2,
  },
  row: { paddingHorizontal: 16, gap: 12 },
  card: { borderRadius: radius.md, overflow: 'hidden' },
  cardMedia: {
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'space-between',
  },
  placeholder: {
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardScrim: {
    position: 'absolute', top: 0, right: 0, bottom: 0, left: 0,
    backgroundColor: 'rgba(8,9,11,0.38)',
  },
  cardBadges: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 8,
    gap: 6,
  },
  pill: {
    backgroundColor: 'rgba(0,0,0,0.68)',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  pillAccent: { backgroundColor: colors.accent },
  pillText: { color: colors.white, fontSize: 10, fontWeight: '800', letterSpacing: 0.3 },
  cardTitleWrap: { padding: 10, paddingTop: 18, backgroundColor: 'rgba(8,9,11,0.52)' },
  cardTitle: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  cardSub: { color: '#c4cad9', fontSize: 11, marginTop: 2 },
  progTrack: { height: 3, backgroundColor: 'rgba(255,255,255,0.22)', width: '100%' },
  progFill: { height: 3, backgroundColor: colors.accent },
  pageTitle: { color: colors.text, fontSize: 26, fontWeight: '800', letterSpacing: -0.4 },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  searchInput: { flex: 1, color: colors.text, fontSize: 15 },
  chipsRow: { flexDirection: 'row', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.textSoft, fontSize: 13, fontWeight: '600' },
  chipTextActive: { color: colors.white },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  emptyBox: { padding: 36, alignItems: 'center', gap: 8 },
  emptyTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  emptySub: { color: colors.textSoft, fontSize: 13, textAlign: 'center' },
})
