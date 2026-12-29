import React, { useMemo, useState } from 'react'
import {
  Dimensions,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { authHeaders, formatRuntime, infoLine } from './api'
import { colors, radius } from './theme'
import type { Connection, Media, ProgressMap, ShowGroup } from './types'

const { width: SCREEN_W } = Dimensions.get('window')

export function DetailsScreen({
  conn,
  group,
  progress,
  onBack,
  onPlay,
}: {
  conn: Connection
  group: ShowGroup
  progress: ProgressMap
  onBack: () => void
  onPlay: (media: Media) => void
}) {
  const m = group.media
  const isShow = group.episodes.length > 0
  const seasons = useMemo(() => {
    const s = Array.from(new Set(group.episodes.map((e) => e.season || 1))).sort((a, b) => a - b)
    return s.length ? s : [1]
  }, [group.episodes])
  const [selectedSeason, setSelectedSeason] = useState(m.season || seasons[0])

  const seasonEpisodes = useMemo(
    () => group.episodes.filter((e) => (e.season || 1) === selectedSeason),
    [group.episodes, selectedSeason],
  )

  const backdropPath = m.backdrop || m.preview || m.poster
  const posterPath = m.poster || m.backdrop || m.preview
  const prog = progress[m.id]?.fraction || 0

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.heroWrap}>
          {backdropPath ? (
            <Image
              source={{ uri: conn.serverUrl + backdropPath, headers: authHeaders(conn.cookie) }}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
            />
          ) : (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.surface }]} />
          )}
          <View style={styles.heroScrim} />
          <Pressable style={styles.backBtn} onPress={onBack}>
            <Ionicons name="chevron-back" size={24} color={colors.white} />
          </Pressable>
        </View>

        <View style={styles.body}>
          <View style={styles.headerRow}>
            {posterPath ? (
              <Image
                source={{ uri: conn.serverUrl + posterPath, headers: authHeaders(conn.cookie) }}
                style={styles.poster}
                resizeMode="cover"
              />
            ) : null}
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={styles.title}>{isShow ? m.series : m.title}</Text>
              <Text style={styles.meta}>
                {[
                  m.year ? String(m.year) : '',
                  m.rating ? `★ ${m.rating.toFixed(1)}` : '',
                  m.quality,
                  isShow ? `${group.episodes.length} episodes` : formatRuntime(m.duration),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
              {m.genres?.length ? (
                <Text style={styles.genres} numberOfLines={2}>
                  {m.genres.join(' · ')}
                </Text>
              ) : null}
              {m.network ? <Text style={styles.network}>{m.network}</Text> : null}
            </View>
          </View>

          <Pressable style={styles.playCta} onPress={() => onPlay(m)}>
            <Ionicons name="play" size={20} color={colors.white} />
            <Text style={styles.playCtaText}>
              {prog > 0.02
                ? isShow
                  ? `Resume S${m.season} E${m.episode}`
                  : 'Resume Playback'
                : isShow
                  ? `Play S${m.season} E${m.episode}`
                  : 'Play Now'}
            </Text>
          </Pressable>

          {m.showOverview || m.overview ? (
            <Text style={styles.overview}>{m.showOverview || m.overview}</Text>
          ) : null}
          {m.cast ? (
            <Text style={styles.cast}>
              <Text style={{ color: colors.text, fontWeight: '700' }}>Cast: </Text>
              {m.cast}
            </Text>
          ) : null}
          {!isShow ? <Text style={styles.fileInfo}>{infoLine(m)}</Text> : null}

          {isShow ? (
            <View style={styles.epSection}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.seasonTabs}
              >
                {seasons.map((s) => (
                  <Pressable
                    key={s}
                    style={[styles.seasonTab, selectedSeason === s && styles.seasonTabActive]}
                    onPress={() => setSelectedSeason(s)}
                  >
                    <Text
                      style={[
                        styles.seasonTabText,
                        selectedSeason === s && styles.seasonTabTextActive,
                      ]}
                    >
                      Season {s}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>

              <View style={styles.epList}>
                {seasonEpisodes.map((ep) => {
                  const epProg = progress[ep.id]?.fraction || 0
                  const thumb = ep.preview || ep.backdrop || ep.poster
                  return (
                    <Pressable key={ep.id} style={styles.epRow} onPress={() => onPlay(ep)}>
                      <View style={styles.epThumbWrap}>
                        {thumb ? (
                          <Image
                            source={{ uri: conn.serverUrl + thumb, headers: authHeaders(conn.cookie) }}
                            style={StyleSheet.absoluteFill}
                            resizeMode="cover"
                          />
                        ) : (
                          <View style={[StyleSheet.absoluteFill, styles.epPlaceholder]}>
                            <Ionicons name="play" size={18} color={colors.textSoft} />
                          </View>
                        )}
                        <View style={styles.epPlayBadge}>
                          <Ionicons name="play" size={12} color={colors.white} />
                        </View>
                        {epProg > 0.01 ? (
                          <View style={styles.epProgTrack}>
                            <View
                              style={[styles.epProgFill, { width: `${Math.min(100, epProg * 100)}%` }]}
                            />
                          </View>
                        ) : null}
                      </View>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={styles.epTitle} numberOfLines={2}>
                          E{ep.episode} · {ep.title.replace(/^.+?·\s*/, '')}
                        </Text>
                        <Text style={styles.epMeta} numberOfLines={1}>
                          {infoLine(ep)}
                        </Text>
                        {ep.overview ? (
                          <Text style={styles.epOverview} numberOfLines={2}>
                            {ep.overview}
                          </Text>
                        ) : null}
                      </View>
                    </Pressable>
                  )
                })}
              </View>
            </View>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { paddingBottom: 40 },
  heroWrap: { width: SCREEN_W, height: Math.round(SCREEN_W * 0.56), justifyContent: 'flex-start' },
  heroScrim: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(8,9,11,0.42)' },
  backBtn: {
    margin: 14,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.62)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { padding: 16, gap: 14, marginTop: -24 },
  headerRow: { flexDirection: 'row', gap: 14, alignItems: 'flex-end' },
  poster: {
    width: 88,
    height: 126,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  title: { color: colors.text, fontSize: 22, fontWeight: '900', letterSpacing: -0.3 },
  meta: { color: colors.textSoft, fontSize: 13, fontWeight: '600' },
  genres: { color: colors.textMuted, fontSize: 12 },
  network: { color: colors.accent, fontSize: 12, fontWeight: '700' },
  playCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.accent,
    paddingVertical: 14,
    borderRadius: radius.md,
  },
  playCtaText: { color: colors.white, fontSize: 16, fontWeight: '800' },
  overview: { color: '#d0d5e2', fontSize: 14, lineHeight: 21 },
  cast: { color: colors.textSoft, fontSize: 13, lineHeight: 19 },
  fileInfo: { color: colors.textMuted, fontSize: 12 },
  epSection: { marginTop: 6, gap: 12 },
  seasonTabs: { gap: 8 },
  seasonTab: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  seasonTabActive: { backgroundColor: colors.white, borderColor: colors.white },
  seasonTabText: { color: colors.textSoft, fontSize: 13, fontWeight: '700' },
  seasonTabTextActive: { color: colors.black },
  epList: { gap: 12 },
  epRow: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  epThumbWrap: {
    width: 128,
    height: 74,
    borderRadius: radius.sm,
    overflow: 'hidden',
    backgroundColor: colors.surfaceElevated,
    justifyContent: 'flex-end',
  },
  epPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  epPlayBadge: {
    position: 'absolute',
    right: 6,
    bottom: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  epProgTrack: { height: 3, width: '100%', backgroundColor: 'rgba(255,255,255,0.22)' },
  epProgFill: { height: 3, backgroundColor: colors.accent },
  epTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  epMeta: { color: colors.textMuted, fontSize: 11 },
  epOverview: { color: colors.textSoft, fontSize: 12, lineHeight: 16 },
})
