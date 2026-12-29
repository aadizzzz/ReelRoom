import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Animated,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { authHeaders, formatRuntime, groupLibrary } from '../../api'
import { colors, radius } from '../../theme'
import type { Connection, Media, ProgressMap, ShowGroup } from '../../types'
import { LiquidGlassSurface } from './LiquidGlassSurface'
import { glassTokens } from './tokens'

export function SearchTabScreen({
  conn,
  items,
  progress,
  recentSearches,
  active,
  reducedTransparency = false,
  onSaveSearch,
  onClearRecent,
  onSelectGroup,
  onPlayMedia,
}: {
  conn: Connection
  items: Media[]
  progress: ProgressMap
  recentSearches: string[]
  active: boolean
  reducedTransparency?: boolean
  onSaveSearch: (term: string) => void
  onClearRecent: () => void
  onSelectGroup: (group: ShowGroup) => void
  onPlayMedia: (media: Media) => void
}) {
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null)

  useEffect(() => {
    const id = setTimeout(() => setDebounced(query.trim().toLowerCase()), 110)
    return () => clearTimeout(id)
  }, [query])

  useEffect(() => {
    if (active) {
      const t = setTimeout(() => inputRef.current?.focus(), 140)
      return () => clearTimeout(t)
    } else {
      Keyboard.dismiss()
    }
  }, [active])

  const groups = useMemo(() => groupLibrary(items, progress), [items, progress])

  const results = useMemo(() => {
    if (!debounced) return { groups: [] as ShowGroup[], episodes: [] as Media[] }
    const matchedGroups = groups.filter((g) => {
      const m = g.media
      const hay = [
        m.series,
        m.title,
        m.year ? String(m.year) : '',
        m.cast || '',
        ...(m.genres || []),
      ]
        .join(' ')
        .toLowerCase()
      return hay.includes(debounced)
    })
    const matchedEpisodes = items
      .filter((m) => {
        if (!m.series) return false
        const epHay = `${m.title} ${m.overview || ''} s${m.season}e${m.episode}`.toLowerCase()
        return epHay.includes(debounced)
      })
      .slice(0, 12)
    return { groups: matchedGroups.slice(0, 20), episodes: matchedEpisodes }
  }, [debounced, groups, items])

  const suggestions = useMemo(() => groups.slice(0, 8), [groups])

  const openGroup = (g: ShowGroup) => {
    if (query.trim()) onSaveSearch(query.trim())
    Keyboard.dismiss()
    onSelectGroup(g)
  }

  const openEpisode = (m: Media) => {
    if (query.trim()) onSaveSearch(query.trim())
    Keyboard.dismiss()
    onPlayMedia(m)
  }

  return (
    <View style={styles.tabScreen}>
      <Text style={styles.tabScreenTitle}>Search</Text>
      <View style={styles.tabSearchCapsule}>
        <LiquidGlassSurface
          borderRadius={glassTokens.nav.radius}
          variant="elevated"
          interactive
          reducedTransparency={reducedTransparency}
          style={StyleSheet.absoluteFill}
          contentStyle={styles.searchCapsuleInner}
        >
          <Ionicons name="search" size={20} color="rgba(255,255,255,0.78)" />
          <TextInput
            ref={inputRef}
            style={styles.input}
            placeholder="Movies, shows, episodes, genres..."
            placeholderTextColor="rgba(255,255,255,0.45)"
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
            onSubmitEditing={() => {
              if (query.trim()) onSaveSearch(query.trim())
            }}
          />
          {query.length > 0 ? (
            <Pressable
              onPress={() => setQuery('')}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              style={styles.clearIconBtn}
            >
              <Ionicons name="close-circle" size={19} color="rgba(255,255,255,0.55)" />
            </Pressable>
          ) : null}
        </LiquidGlassSurface>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.tabResultsScroll}
      >
        {!debounced ? (
          <>
            {recentSearches.length > 0 ? (
              <View style={styles.block}>
                <View style={styles.blockHeader}>
                  <Text style={styles.blockTitle}>Recent Searches</Text>
                  <Pressable onPress={onClearRecent}>
                    <Text style={styles.clearLink}>Clear</Text>
                  </Pressable>
                </View>
                <View style={styles.chipsWrap}>
                  {recentSearches.map((term) => (
                    <Pressable
                      key={term}
                      style={styles.recentChip}
                      onPress={() => setQuery(term)}
                    >
                      <Ionicons name="time-outline" size={14} color={colors.textSoft} />
                      <Text style={styles.recentChipText}>{term}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}

            {suggestions.length > 0 ? (
              <View style={styles.block}>
                <Text style={styles.blockTitle}>In Your Library</Text>
                {suggestions.map((g) => {
                  const isShow = g.episodes.length > 0
                  const artPath = g.media.backdrop || g.media.preview || g.media.poster
                  return (
                    <Pressable
                      key={'tsug-' + g.media.id}
                      style={styles.resultRow}
                      onPress={() => openGroup(g)}
                    >
                      <View style={styles.thumb}>
                        {artPath ? (
                          <Image
                            source={{
                              uri: conn.serverUrl + artPath,
                              headers: authHeaders(conn.cookie),
                            }}
                            style={StyleSheet.absoluteFill}
                            resizeMode="cover"
                          />
                        ) : (
                          <Ionicons name="film-outline" size={18} color={colors.textMuted} />
                        )}
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={styles.rowTitle} numberOfLines={1}>
                          {isShow ? g.media.series : g.media.title}
                        </Text>
                        <Text style={styles.rowSub} numberOfLines={1}>
                          {[
                            isShow ? `${g.episodes.length} episodes` : formatRuntime(g.media.duration),
                            g.media.year ? String(g.media.year) : '',
                            g.media.quality,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={17} color={colors.textMuted} />
                    </Pressable>
                  )
                })}
              </View>
            ) : null}
          </>
        ) : (
          <>
            {results.groups.length > 0 ? (
              <View style={styles.block}>
                <Text style={styles.blockTitle}>Titles ({results.groups.length})</Text>
                {results.groups.map((g) => {
                  const isShow = g.episodes.length > 0
                  const artPath = g.media.backdrop || g.media.preview || g.media.poster
                  return (
                    <Pressable
                      key={'tres-' + g.media.id}
                      style={styles.resultRow}
                      onPress={() => openGroup(g)}
                    >
                      <View style={styles.thumb}>
                        {artPath ? (
                          <Image
                            source={{
                              uri: conn.serverUrl + artPath,
                              headers: authHeaders(conn.cookie),
                            }}
                            style={StyleSheet.absoluteFill}
                            resizeMode="cover"
                          />
                        ) : (
                          <Ionicons name="film-outline" size={18} color={colors.textMuted} />
                        )}
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={styles.rowTitle} numberOfLines={1}>
                          {isShow ? g.media.series : g.media.title}
                        </Text>
                        <Text style={styles.rowSub} numberOfLines={1}>
                          {[
                            isShow ? 'TV Show' : 'Movie',
                            g.media.year ? String(g.media.year) : '',
                            (g.media.genres || []).slice(0, 2).join(', '),
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={17} color={colors.textMuted} />
                    </Pressable>
                  )
                })}
              </View>
            ) : null}

            {results.episodes.length > 0 ? (
              <View style={styles.block}>
                <Text style={styles.blockTitle}>Episodes ({results.episodes.length})</Text>
                {results.episodes.map((ep) => {
                  const artPath = ep.preview || ep.backdrop || ep.poster
                  return (
                    <Pressable
                      key={'tep-' + ep.id}
                      style={styles.resultRow}
                      onPress={() => openEpisode(ep)}
                    >
                      <View style={styles.thumb}>
                        {artPath ? (
                          <Image
                            source={{
                              uri: conn.serverUrl + artPath,
                              headers: authHeaders(conn.cookie),
                            }}
                            style={StyleSheet.absoluteFill}
                            resizeMode="cover"
                          />
                        ) : (
                          <Ionicons name="play" size={16} color={colors.textMuted} />
                        )}
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={styles.rowTitle} numberOfLines={1}>
                          {ep.series} · S{ep.season} E{ep.episode}
                        </Text>
                        <Text style={styles.rowSub} numberOfLines={1}>
                          {ep.title}
                        </Text>
                      </View>
                      <Ionicons name="play-circle-outline" size={20} color={colors.accent} />
                    </Pressable>
                  )
                })}
              </View>
            ) : null}

            {results.groups.length === 0 && results.episodes.length === 0 ? (
              <View style={styles.empty}>
                <Ionicons name="search-outline" size={30} color={colors.textMuted} />
                <Text style={styles.emptyText}>No matches for “{query.trim()}”</Text>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  )
}

export function LiquidGlassSearch({
  visible,
  conn,
  items,
  progress,
  recentSearches,
  reducedMotion = false,
  reducedTransparency = false,
  onSaveSearch,
  onClearRecent,
  onSelectGroup,
  onPlayMedia,
  onClose,
}: {
  visible: boolean
  conn: Connection
  items: Media[]
  progress: ProgressMap
  recentSearches: string[]
  reducedMotion?: boolean
  reducedTransparency?: boolean
  onSaveSearch: (term: string) => void
  onClearRecent: () => void
  onSelectGroup: (group: ShowGroup) => void
  onPlayMedia: (media: Media) => void
  onClose: () => void
}) {
  const insets = useSafeAreaInsets()
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null)
  const anim = useRef(new Animated.Value(0)).current
  const [mounted, setMounted] = useState(visible)

  useEffect(() => {
    const id = setTimeout(() => setDebounced(query.trim().toLowerCase()), 110)
    return () => clearTimeout(id)
  }, [query])

  useEffect(() => {
    if (visible) {
      setMounted(true)
      if (reducedMotion) {
        anim.setValue(1)
      } else {
        Animated.spring(anim, {
          toValue: 1,
          stiffness: 380,
          damping: 32,
          mass: 0.78,
          useNativeDriver: true,
        }).start()
      }
      const t = setTimeout(() => inputRef.current?.focus(), 60)
      return () => clearTimeout(t)
    } else {
      Keyboard.dismiss()
      if (reducedMotion) {
        anim.setValue(0)
        setMounted(false)
        setQuery('')
      } else {
        Animated.timing(anim, {
          toValue: 0,
          duration: 200,
          useNativeDriver: true,
        }).start(({ finished }) => {
          if (finished) {
            setMounted(false)
            setQuery('')
          }
        })
      }
    }
  }, [visible, anim, reducedMotion])

  const groups = useMemo(() => groupLibrary(items, progress), [items, progress])

  const results = useMemo(() => {
    if (!debounced) return { groups: [] as ShowGroup[], episodes: [] as Media[] }
    const matchedGroups = groups.filter((g) => {
      const m = g.media
      const hay = [
        m.series,
        m.title,
        m.year ? String(m.year) : '',
        m.cast || '',
        ...(m.genres || []),
      ]
        .join(' ')
        .toLowerCase()
      return hay.includes(debounced)
    })
    const matchedEpisodes = items
      .filter((m) => {
        if (!m.series) return false
        const epHay = `${m.title} ${m.overview || ''} s${m.season}e${m.episode}`.toLowerCase()
        return epHay.includes(debounced)
      })
      .slice(0, 12)
    return { groups: matchedGroups.slice(0, 20), episodes: matchedEpisodes }
  }, [debounced, groups, items])

  const suggestions = useMemo(() => groups.slice(0, 6), [groups])

  if (!mounted) return null

  const openGroup = (g: ShowGroup) => {
    if (query.trim()) onSaveSearch(query.trim())
    onClose()
    onSelectGroup(g)
  }

  const openEpisode = (m: Media) => {
    if (query.trim()) onSaveSearch(query.trim())
    onClose()
    onPlayMedia(m)
  }

  const bottomPad = Math.max(insets.bottom, 6) + glassTokens.nav.bottomOffset

  return (
    <Animated.View
      style={[
        styles.overlay,
        {
          opacity: anim,
        },
      ]}
    >
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={[styles.container, { paddingTop: insets.top + 12, paddingBottom: bottomPad }]}>
          {/* Floating Liquid Glass Results Sheet */}
          <Animated.View
            style={[
              styles.resultsShell,
              {
                transform: [
                  {
                    translateY: anim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [24, 0],
                    }),
                  },
                  {
                    scale: anim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.96, 1],
                    }),
                  },
                ],
              },
            ]}
          >
            <LiquidGlassSurface
              borderRadius={26}
              variant="elevated"
              reducedTransparency={reducedTransparency}
              style={StyleSheet.absoluteFill}
            />
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.resultsScroll}
            >
              {!debounced ? (
                <>
                  {recentSearches.length > 0 ? (
                    <View style={styles.block}>
                      <View style={styles.blockHeader}>
                        <Text style={styles.blockTitle}>Recent Searches</Text>
                        <Pressable onPress={onClearRecent}>
                          <Text style={styles.clearLink}>Clear</Text>
                        </Pressable>
                      </View>
                      <View style={styles.chipsWrap}>
                        {recentSearches.map((term) => (
                          <Pressable
                            key={term}
                            style={styles.recentChip}
                            onPress={() => setQuery(term)}
                          >
                            <Ionicons name="time-outline" size={14} color={colors.textSoft} />
                            <Text style={styles.recentChipText}>{term}</Text>
                          </Pressable>
                        ))}
                      </View>
                    </View>
                  ) : null}

                  {suggestions.length > 0 ? (
                    <View style={styles.block}>
                      <Text style={styles.blockTitle}>In Your Library</Text>
                      {suggestions.map((g) => {
                        const isShow = g.episodes.length > 0
                        const artPath = g.media.backdrop || g.media.preview || g.media.poster
                        return (
                          <Pressable
                            key={'sug-' + g.media.id}
                            style={styles.resultRow}
                            onPress={() => openGroup(g)}
                          >
                            <View style={styles.thumb}>
                              {artPath ? (
                                <Image
                                  source={{
                                    uri: conn.serverUrl + artPath,
                                    headers: authHeaders(conn.cookie),
                                  }}
                                  style={StyleSheet.absoluteFill}
                                  resizeMode="cover"
                                />
                              ) : (
                                <Ionicons name="film-outline" size={18} color={colors.textMuted} />
                              )}
                            </View>
                            <View style={{ flex: 1, gap: 2 }}>
                              <Text style={styles.rowTitle} numberOfLines={1}>
                                {isShow ? g.media.series : g.media.title}
                              </Text>
                              <Text style={styles.rowSub} numberOfLines={1}>
                                {[
                                  isShow ? `${g.episodes.length} episodes` : formatRuntime(g.media.duration),
                                  g.media.year ? String(g.media.year) : '',
                                  g.media.quality,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </Text>
                            </View>
                            <Ionicons name="chevron-forward" size={17} color={colors.textMuted} />
                          </Pressable>
                        )
                      })}
                    </View>
                  ) : null}
                </>
              ) : (
                <>
                  {results.groups.length > 0 ? (
                    <View style={styles.block}>
                      <Text style={styles.blockTitle}>Titles ({results.groups.length})</Text>
                      {results.groups.map((g) => {
                        const isShow = g.episodes.length > 0
                        const artPath = g.media.backdrop || g.media.preview || g.media.poster
                        return (
                          <Pressable
                            key={'res-' + g.media.id}
                            style={styles.resultRow}
                            onPress={() => openGroup(g)}
                          >
                            <View style={styles.thumb}>
                              {artPath ? (
                                <Image
                                  source={{
                                    uri: conn.serverUrl + artPath,
                                    headers: authHeaders(conn.cookie),
                                  }}
                                  style={StyleSheet.absoluteFill}
                                  resizeMode="cover"
                                />
                              ) : (
                                <Ionicons name="film-outline" size={18} color={colors.textMuted} />
                              )}
                            </View>
                            <View style={{ flex: 1, gap: 2 }}>
                              <Text style={styles.rowTitle} numberOfLines={1}>
                                {isShow ? g.media.series : g.media.title}
                              </Text>
                              <Text style={styles.rowSub} numberOfLines={1}>
                                {[
                                  isShow ? 'TV Show' : 'Movie',
                                  g.media.year ? String(g.media.year) : '',
                                  (g.media.genres || []).slice(0, 2).join(', '),
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </Text>
                            </View>
                            <Ionicons name="chevron-forward" size={17} color={colors.textMuted} />
                          </Pressable>
                        )
                      })}
                    </View>
                  ) : null}

                  {results.episodes.length > 0 ? (
                    <View style={styles.block}>
                      <Text style={styles.blockTitle}>Episodes ({results.episodes.length})</Text>
                      {results.episodes.map((ep) => {
                        const artPath = ep.preview || ep.backdrop || ep.poster
                        return (
                          <Pressable
                            key={'ep-' + ep.id}
                            style={styles.resultRow}
                            onPress={() => openEpisode(ep)}
                          >
                            <View style={styles.thumb}>
                              {artPath ? (
                                <Image
                                  source={{
                                    uri: conn.serverUrl + artPath,
                                    headers: authHeaders(conn.cookie),
                                  }}
                                  style={StyleSheet.absoluteFill}
                                  resizeMode="cover"
                                />
                              ) : (
                                <Ionicons name="play" size={16} color={colors.textMuted} />
                              )}
                            </View>
                            <View style={{ flex: 1, gap: 2 }}>
                              <Text style={styles.rowTitle} numberOfLines={1}>
                                {ep.series} · S{ep.season} E{ep.episode}
                              </Text>
                              <Text style={styles.rowSub} numberOfLines={1}>
                                {ep.title}
                              </Text>
                            </View>
                            <Ionicons name="play-circle-outline" size={20} color={colors.accent} />
                          </Pressable>
                        )
                      })}
                    </View>
                  ) : null}

                  {results.groups.length === 0 && results.episodes.length === 0 ? (
                    <View style={styles.empty}>
                      <Ionicons name="search-outline" size={30} color={colors.textMuted} />
                      <Text style={styles.emptyText}>No matches for “{query.trim()}”</Text>
                    </View>
                  ) : null}
                </>
              )}
            </ScrollView>
          </Animated.View>

          {/* Morphing Bottom Liquid Glass Search Capsule */}
          <Animated.View
            style={[
              styles.searchBarRow,
              {
                transform: [
                  {
                    scaleX: anim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.35, 1],
                    }),
                  },
                ],
              },
            ]}
          >
            <View style={styles.searchCapsule}>
              <LiquidGlassSurface
                borderRadius={glassTokens.nav.radius}
                variant="elevated"
                reducedTransparency={reducedTransparency}
                style={StyleSheet.absoluteFill}
                contentStyle={styles.searchCapsuleInner}
              >
                <Ionicons name="search" size={20} color="rgba(255,255,255,0.78)" />
                <TextInput
                  ref={inputRef}
                  style={styles.input}
                  placeholder="Movies, shows, episodes, genres..."
                  placeholderTextColor="rgba(255,255,255,0.45)"
                  value={query}
                  onChangeText={setQuery}
                  returnKeyType="search"
                  onSubmitEditing={() => {
                    if (query.trim()) onSaveSearch(query.trim())
                  }}
                />
                {query.length > 0 ? (
                  <Pressable
                    onPress={() => setQuery('')}
                    accessibilityRole="button"
                    accessibilityLabel="Clear search"
                    style={styles.clearIconBtn}
                  >
                    <Ionicons name="close-circle" size={19} color="rgba(255,255,255,0.55)" />
                  </Pressable>
                ) : null}
              </LiquidGlassSurface>
            </View>

            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Cancel search"
              style={styles.cancelWrap}
            >
              <LiquidGlassSurface
                borderRadius={glassTokens.nav.radius}
                variant="surface"
                reducedTransparency={reducedTransparency}
                style={StyleSheet.absoluteFill}
                contentStyle={styles.cancelInner}
              >
                <Text style={styles.cancelText}>Cancel</Text>
              </LiquidGlassSurface>
            </Pressable>
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(6, 7, 10, 0.72)',
    zIndex: 40,
  },
  container: {
    flex: 1,
    paddingHorizontal: glassTokens.nav.horizontalMargin,
    justifyContent: 'flex-end',
    gap: 12,
  },
  resultsShell: {
    flex: 1,
    maxHeight: '78%',
    borderRadius: 26,
    overflow: 'hidden',
  },
  resultsScroll: {
    padding: 16,
    gap: 18,
  },
  block: { gap: 10 },
  blockHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  blockTitle: {
    color: 'rgba(255,255,255,0.62)',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  clearLink: { color: colors.accent, fontSize: 12, fontWeight: '700' },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  recentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
  },
  recentChipText: { color: colors.text, fontSize: 13, fontWeight: '600' },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 6,
  },
  thumb: {
    width: 72,
    height: 44,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitle: { color: colors.white, fontSize: 14, fontWeight: '700' },
  rowSub: { color: colors.textSoft, fontSize: 12 },
  empty: { paddingVertical: 40, alignItems: 'center', gap: 8 },
  emptyText: { color: colors.textSoft, fontSize: 14 },
  searchBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 58,
  },
  searchCapsule: { flex: 1, height: 58 },
  searchCapsuleInner: {
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 10,
  },
  input: {
    flex: 1,
    height: 44,
    color: colors.white,
    fontSize: 16,
    fontWeight: '500',
    paddingVertical: 0,
  },
  clearIconBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelWrap: {
    height: 58,
    minWidth: 78,
  },
  cancelInner: {
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: { color: colors.white, fontSize: 14, fontWeight: '700' },
  tabScreen: {
    flex: 1,
    backgroundColor: colors.bg,
    paddingHorizontal: 16,
    paddingTop: 10,
    gap: 14,
  },
  tabScreenTitle: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  tabSearchCapsule: {
    height: 52,
    justifyContent: 'center',
  },
  tabResultsScroll: {
    paddingBottom: 120,
    gap: 18,
  },
})
