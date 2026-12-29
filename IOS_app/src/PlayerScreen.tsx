import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useVideoPlayer, VideoView, type VideoContentFit, type VideoSource } from 'expo-video'
import * as ScreenOrientation from 'expo-screen-orientation'
import { Ionicons } from '@expo/vector-icons'
import { GlassContainer } from 'expo-glass-effect'
import {
  fetchMediaInfo,
  fetchSubtitleCues,
  formatTime,
  withToken,
} from './api'
import {
  LiquidGlassButton,
  LiquidGlassSurface,
  nativeLiquidGlassSupported,
} from './components/liquid-glass/LiquidGlassSurface'
import { colors, radius } from './theme'
import type { AudioTrack, Connection, Media, SubStyle, SubtitleTrack, VttCue } from './types'

type QualityOption = 'original' | '1080' | '720' | '480'
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2]

function sourceHeight(quality?: string): number {
  if (!quality) return 0
  if (quality === '4K' || quality === '2160p') return 2160
  const m = /(\d+)/.exec(quality)
  return m ? Number(m[1]) : 0
}

function isDirectContainer(file: string): boolean {
  return /\.(mp4|m4v|mov)$/i.test(file)
}

function isIosHardwareCodec(codec?: string): boolean {
  const c = (codec || '').toLowerCase()
  return !c || c === 'h264' || c === 'avc1' || c === 'hevc' || c === 'h265' || c === 'hvc1' || c === 'hev1'
}

export function PlayerScreen({
  conn,
  media: initialMedia,
  nextEpisode,
  initialTime,
  subStyle,
  reducedTransparency = false,
  onSubStyleChange,
  onProgress,
  onSelectMedia,
  onClose,
}: {
  conn: Connection
  media: Media
  nextEpisode?: Media
  initialTime: number
  subStyle: SubStyle
  reducedTransparency?: boolean
  onSubStyleChange: (style: SubStyle) => void
  onProgress: (id: number, time: number, duration: number) => void
  onSelectMedia: (media: Media) => void
  onClose: () => void
}) {
  const [media, setMedia] = useState<Media>(initialMedia)
  const [probing, setProbing] = useState(true)
  const [audioIndex, setAudioIndex] = useState(0)
  const [subId, setSubId] = useState<string>('off')
  const [quality, setQuality] = useState<QualityOption>('original')
  const [speed, setSpeed] = useState(1)
  const [contentFit, setContentFit] = useState<VideoContentFit>('contain')
  const [streamOffset, setStreamOffset] = useState(() => (initialTime > 5 ? Math.floor(initialTime) : 0))

  const [hudVisible, setHudVisible] = useState(true)
  const [locked, setLocked] = useState(false)
  const [landscape, setLandscape] = useState(false)
  const [sheet, setSheet] = useState<'none' | 'audio' | 'subtitles' | 'settings'>('none')

  const [isPlaying, setIsPlaying] = useState(false)
  const [buffering, setBuffering] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [localTime, setLocalTime] = useState(0)
  const [localDuration, setLocalDuration] = useState(0)
  const [retryNonce, setRetryNonce] = useState(0)
  const [forceCompat, setForceCompat] = useState(false)

  const [cues, setCues] = useState<VttCue[]>([])
  const [subLoading, setSubLoading] = useState(false)
  const [barWidth, setBarWidth] = useState(1)

  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const seekDebounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingDirectSeek = useRef<number | null>(null)
  const loadSeqRef = useRef(0)
  const mountedRef = useRef(true)
  const [seekPreviewTime, setSeekPreviewTime] = useState<number | null>(null)

  const audioTracks: AudioTrack[] = media.audioTracks || []
  const subtitles: SubtitleTrack[] = media.subtitles || []
  const selectedAudio = audioTracks.find((t) => t.index === audioIndex) || audioTracks[0]
  const selectedSub = subtitles.find((s) => s.id === subId)

  // Reset state when switching to next episode
  useEffect(() => {
    setMedia(initialMedia)
    setProbing(true)
    setErrorMsg('')
    setSubId('off')
    setCues([])
    setQuality('original')
    setStreamOffset(initialTime > 5 ? Math.floor(initialTime) : 0)
    setLocalTime(0)
    setLocalDuration(0)
    setForceCompat(false)
  }, [initialMedia.id])

  // Cleanup timers, orientation, and safely pause player on unmount
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (hideTimer.current) clearTimeout(hideTimer.current)
      if (seekDebounceTimer.current) clearTimeout(seekDebounceTimer.current)
      ScreenOrientation.unlockAsync().catch(() => {})
    }
  }, [])

  // Probe full tracks & metadata from ReelRoom laptop server
  useEffect(() => {
    let active = true
    setProbing(true)
    fetchMediaInfo(conn.serverUrl, conn.cookie, initialMedia.id)
      .then((full) => {
        if (!active) return
        setMedia(full)
        const defAudio = full.audioTracks?.find((t) => t.default) || full.audioTracks?.[0]
        if (defAudio) setAudioIndex(defAudio.index)
        setProbing(false)
      })
      .catch(() => {
        if (active) setProbing(false)
      })
    return () => {
      active = false
    }
  }, [conn.serverUrl, conn.cookie, initialMedia.id])

  // Decide direct MP4 vs 4K HLS passthrough vs transcoded HLS
  const streamPlan = useMemo(() => {
    const needsBitmapBurn = Boolean(selectedSub?.bitmap)
    const needsDownscale = quality !== 'original'
    const needsAudioTranscode =
      audioTracks.length > 1 || (selectedAudio ? !selectedAudio.directPlayable : false)
    const canDirect =
      isDirectContainer(media.file) &&
      !needsBitmapBurn &&
      !needsDownscale &&
      !needsAudioTranscode &&
      isIosHardwareCodec(media.codec)

    if (canDirect) {
      return {
        isHls: false,
        url: withToken(conn.serverUrl + '/stream/' + media.id, conn.cookie),
        badge: media.quality || 'Direct',
        detail: 'Direct Play',
      }
    }

    const useTranscodeVideo =
      forceCompat || needsBitmapBurn || needsDownscale || !isIosHardwareCodec(media.codec)
    const mode = useTranscodeVideo
      ? 'x' +
        (needsBitmapBurn && selectedSub ? `-s${selectedSub.streamIndex}` : '') +
        (needsDownscale ? `-q${quality}` : '')
      : 'c'

    const offsetParam = Math.max(0, Math.floor(streamOffset))
    const url = withToken(
      `${conn.serverUrl}/remux/${media.id}/${mode}/a${audioIndex}/t${offsetParam}/index.m3u8`,
      conn.cookie,
    )
    return {
      isHls: true,
      isCopy: !useTranscodeVideo,
      url,
      badge: needsDownscale ? `${quality}p` : media.quality || 'Original',
      detail: useTranscodeVideo ? 'Compatible Stream' : 'Original Video · AAC Audio',
    }
  }, [
    conn.serverUrl,
    conn.cookie,
    media.id,
    media.file,
    media.codec,
    media.quality,
    audioTracks.length,
    selectedAudio,
    selectedSub,
    quality,
    audioIndex,
    streamOffset,
    retryNonce,
    forceCompat,
  ])

  const player = useVideoPlayer(null, (p) => {
    p.timeUpdateEventInterval = 0.35
    p.keepScreenOnWhilePlaying = true
    p.preservesPitch = true
  })

  // Load / reload source whenever streamPlan changes (serialized with sequence guard)
  useEffect(() => {
    if (probing) return
    const seq = ++loadSeqRef.current
    setErrorMsg('')
    setBuffering(true)
    const source: VideoSource = {
      uri: streamPlan.url,
      contentType: streamPlan.isHls ? 'hls' : 'progressive',
    }
    if (!streamPlan.isHls && streamOffset > 2) {
      pendingDirectSeek.current = streamOffset
    } else {
      pendingDirectSeek.current = null
    }
    try {
      player.pause()
    } catch {}
    player
      .replaceAsync(source)
      .then(() => {
        if (!mountedRef.current || seq !== loadSeqRef.current) return
        try {
          player.playbackRate = speed
          player.play()
        } catch {}
      })
      .catch((e: unknown) => {
        if (mountedRef.current && seq === loadSeqRef.current) {
          setBuffering(false)
          setErrorMsg(e instanceof Error ? e.message : 'Unable to start playback.')
        }
      })
  }, [probing, streamPlan.url, streamPlan.isHls, player])

  // Apply playback speed
  useEffect(() => {
    try {
      player.playbackRate = speed
    } catch {}
  }, [player, speed])

  // Player event listeners
  useEffect(() => {
    const subStatus = player.addListener('statusChange', ({ status, error }) => {
      if (status === 'loading') {
        setBuffering(true)
      } else if (status === 'readyToPlay') {
        setBuffering(false)
        setErrorMsg('')
        if (pendingDirectSeek.current !== null) {
          const t = pendingDirectSeek.current
          pendingDirectSeek.current = null
          try {
            player.currentTime = t
          } catch {}
        }
      } else if (status === 'error') {
        if (streamPlan.isHls && 'isCopy' in streamPlan && streamPlan.isCopy && !forceCompat) {
          setForceCompat(true)
          return
        }
        setBuffering(false)
        setErrorMsg(error?.message || 'Playback error. Tap Retry to reconnect.')
      }
    })
    const subPlaying = player.addListener('playingChange', ({ isPlaying: playing }) => {
      setIsPlaying(playing)
      if (playing) setBuffering(false)
    })
    const subTime = player.addListener('timeUpdate', ({ currentTime }) => {
      setLocalTime(currentTime)
      if (player.duration > 0) setLocalDuration(player.duration)
    })
    const subEnd = player.addListener('playToEnd', () => {
      if (nextEpisode) {
        onSelectMedia(nextEpisode)
      } else {
        setHudVisible(true)
      }
    })
    return () => {
      subStatus.remove()
      subPlaying.remove()
      subTime.remove()
      subEnd.remove()
    }
  }, [player, nextEpisode, onSelectMedia, streamPlan.isHls, forceCompat])

  // Fetch WebVTT text subtitles
  useEffect(() => {
    if (!selectedSub || selectedSub.bitmap) {
      setCues([])
      setSubLoading(false)
      return
    }
    let active = true
    setSubLoading(true)
    fetchSubtitleCues(conn.serverUrl, conn.cookie, media.id, selectedSub.id, 0)
      .then((list) => {
        if (active) {
          setCues(list)
          setSubLoading(false)
        }
      })
      .catch(() => {
        if (active) {
          setCues([])
          setSubLoading(false)
        }
      })
    return () => {
      active = false
    }
  }, [conn.serverUrl, conn.cookie, media.id, selectedSub?.id, selectedSub?.bitmap])

  const totalDuration = media.duration || localDuration || 0
  const actualTime = streamPlan.isHls ? streamOffset + localTime : localTime
  const displayedTime = seekPreviewTime !== null ? seekPreviewTime : actualTime
  const clampedTime = totalDuration > 0 ? Math.min(totalDuration, Math.max(0, displayedTime)) : displayedTime

  // Save watch progress every ~3 seconds
  const lastSavedRef = useRef(0)
  useEffect(() => {
    if (totalDuration <= 0 || clampedTime <= 0) return
    if (Math.abs(clampedTime - lastSavedRef.current) >= 3) {
      lastSavedRef.current = clampedTime
      onProgress(media.id, clampedTime, totalDuration)
    }
  }, [clampedTime, totalDuration, media.id, onProgress])

  // Auto-hide HUD while playing
  const bumpHud = useCallback(() => {
    setHudVisible(true)
    if (hideTimer.current) clearTimeout(hideTimer.current)
    if (isPlaying && sheet === 'none' && !locked) {
      hideTimer.current = setTimeout(() => setHudVisible(false), 3800)
    }
  }, [isPlaying, sheet, locked])

  useEffect(() => {
    if (isPlaying && hudVisible && sheet === 'none' && !locked) {
      if (hideTimer.current) clearTimeout(hideTimer.current)
      hideTimer.current = setTimeout(() => setHudVisible(false), 3800)
    }
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current)
    }
  }, [isPlaying, hudVisible, sheet, locked])

  const togglePlay = () => {
    try {
      if (isPlaying) player.pause()
      else player.play()
    } catch {}
    bumpHud()
  }

  const seekToGlobal = (targetSec: number) => {
    const clamped = Math.max(0, totalDuration > 0 ? Math.min(totalDuration - 1, targetSec) : targetSec)
    bumpHud()
    if (!streamPlan.isHls) {
      try {
        player.currentTime = clamped
      } catch {}
      setLocalTime(clamped)
      setSeekPreviewTime(null)
      return
    }
    // If target is already inside the active HLS session window, seek natively without restarting FFmpeg
    const localTarget = clamped - streamOffset
    if (localTarget >= 0 && localDuration > 0 && localTarget < localDuration - 1) {
      if (seekDebounceTimer.current) clearTimeout(seekDebounceTimer.current)
      setSeekPreviewTime(null)
      try {
        player.currentTime = localTarget
      } catch {}
      setLocalTime(localTarget)
    } else {
      // Debounce rapid -10s/+10s taps so FFmpeg & AVPlayer never race or freeze
      setSeekPreviewTime(clamped)
      if (seekDebounceTimer.current) clearTimeout(seekDebounceTimer.current)
      seekDebounceTimer.current = setTimeout(() => {
        if (!mountedRef.current) return
        setSeekPreviewTime(null)
        setLocalTime(0)
        setStreamOffset(Math.floor(clamped))
      }, 240)
    }
  }

  const toggleLandscape = async () => {
    try {
      if (landscape) {
        await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP)
        setLandscape(false)
      } else {
        await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE)
        setLandscape(true)
      }
    } catch {}
    bumpHud()
  }

  const handleAudioSelect = (idx: number) => {
    setSheet('none')
    if (idx === audioIndex) return
    const pos = Math.floor(clampedTime)
    setLocalTime(0)
    setStreamOffset(pos)
    setAudioIndex(idx)
  }

  const handleQualitySelect = (q: QualityOption) => {
    setSheet('none')
    if (q === quality) return
    const pos = Math.floor(clampedTime)
    setLocalTime(0)
    setStreamOffset(pos)
    setQuality(q)
  }

  const handleSubSelect = (id: string) => {
    setSheet('none')
    const prevBitmap = selectedSub?.bitmap
    const nextTrack = subtitles.find((s) => s.id === id)
    if (prevBitmap || nextTrack?.bitmap) {
      const pos = Math.floor(clampedTime)
      setLocalTime(0)
      setStreamOffset(pos)
    }
    setSubId(id)
  }

  const activeCueText = useMemo(() => {
    if (!cues.length || !selectedSub || selectedSub.bitmap) return ''
    const active = cues.filter((c) => clampedTime >= c.start && clampedTime <= c.end)
    return active.map((c) => c.text).join('\n')
  }, [cues, clampedTime, selectedSub])

  const qualityOptions = useMemo(() => {
    const h = sourceHeight(media.quality)
    const opts: Array<{ value: QualityOption; label: string }> = [
      { value: 'original', label: `Original (${media.quality || 'Source'})` },
    ]
    if (!h || h > 1080) opts.push({ value: '1080', label: '1080p HD' })
    if (!h || h > 720) opts.push({ value: '720', label: '720p' })
    if (!h || h > 480) opts.push({ value: '480', label: '480p Data Saver' })
    return opts
  }, [media.quality])

  const subFontSize = subStyle.size === 'Small' ? 14 : subStyle.size === 'Large' ? 22 : 17
  const subColor =
    subStyle.color === 'Yellow' ? '#fde047' : subStyle.color === 'Cyan' ? '#67e8f9' : '#ffffff'
  const progressPct = totalDuration > 0 ? Math.min(100, (clampedTime / totalDuration) * 100) : 0

  return (
    <View style={styles.root}>
      <StatusBar hidden />

      <VideoView
        style={StyleSheet.absoluteFill}
        player={player}
        nativeControls={false}
        contentFit={contentFit}
        allowsPictureInPicture
      />

      {/* Tap surface to show/hide HUD */}
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={() => {
          if (hudVisible) setHudVisible(false)
          else bumpHud()
        }}
      />

      {/* Live WebVTT Subtitle Overlay */}
      {activeCueText ? (
        <View
          pointerEvents="none"
          style={[styles.subWrap, { bottom: hudVisible && !locked ? 112 : 28 }]}
        >
          <View style={[styles.subPill, !subStyle.background && { backgroundColor: 'transparent' }]}>
            <Text style={[styles.subText, { fontSize: subFontSize, color: subColor }]}>
              {activeCueText}
            </Text>
          </View>
        </View>
      ) : null}

      {/* Buffering / Probing Indicator */}
      {(probing || buffering) && !errorMsg ? (
        <View pointerEvents="none" style={styles.centerStatus}>
          <ActivityIndicator size="large" color={colors.accent} />
          <Text style={styles.statusText}>
            {probing ? 'Reading tracks…' : 'Buffering stream…'}
          </Text>
        </View>
      ) : null}

      {/* Error Overlay */}
      {errorMsg ? (
        <View style={styles.errorOverlay}>
          <Ionicons name="warning-outline" size={34} color={colors.accent} />
          <Text style={styles.errorTitle}>Playback interrupted</Text>
          <Text style={styles.errorSub}>{errorMsg}</Text>
          <View style={styles.errorBtns}>
            <Pressable style={styles.errorBtnSecondary} onPress={onClose}>
              <Text style={styles.errorBtnSecondaryText}>Go back</Text>
            </Pressable>
            <Pressable
              style={styles.errorBtnPrimary}
              onPress={() => {
                setErrorMsg('')
                setStreamOffset(Math.floor(clampedTime))
                setRetryNonce((n) => n + 1)
              }}
            >
              <Text style={styles.errorBtnPrimaryText}>Retry</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Locked State Glass Pill */}
      {hudVisible && locked ? (
        <SafeAreaView style={styles.lockedWrap} pointerEvents="box-none">
          <LiquidGlassButton
            onPress={() => setLocked(false)}
            variant="player"
            reducedTransparency={reducedTransparency}
            accessibilityLabel="Unlock screen"
            style={{ height: 46 }}
            contentStyle={styles.unlockGlassInner}
          >
            <Ionicons name="lock-closed" size={18} color={colors.white} />
            <Text style={styles.unlockText}>Screen locked · Tap to unlock</Text>
          </LiquidGlassButton>
        </SafeAreaView>
      ) : null}

      {/* Full Custom ReelRoom Liquid Glass HUD */}
      {hudVisible && !locked ? (
        <SafeAreaView style={styles.hud} pointerEvents="box-none">
          {/* Top Bar */}
          <View style={styles.topBar}>
            <LiquidGlassButton
              variant="player"
              reducedTransparency={reducedTransparency}
              accessibilityLabel="Back"
              style={styles.iconCircle}
              onPress={() => {
                if (totalDuration > 0) onProgress(media.id, clampedTime, totalDuration)
                onClose()
              }}
            >
              <Ionicons name="chevron-back" size={24} color={colors.white} />
            </LiquidGlassButton>
            <View style={{ flex: 1 }}>
              <Text style={styles.hudTitle} numberOfLines={1}>
                {media.title}
              </Text>
              <Text style={styles.hudSub} numberOfLines={1}>
                {[
                  streamPlan.detail,
                  selectedAudio?.label,
                  subLoading ? 'Loading subtitles…' : selectedSub ? `CC: ${selectedSub.label}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>
            <Pressable onPress={() => setSheet('settings')}>
              <LiquidGlassSurface
                borderRadius={999}
                variant="player"
                interactive
                reducedTransparency={reducedTransparency}
                disableShadow
                style={styles.qualityGlass}
                contentStyle={styles.qualityGlassInner}
              >
                <Text style={styles.qualityTagText}>{streamPlan.badge}</Text>
              </LiquidGlassSurface>
            </Pressable>
            <LiquidGlassButton
              variant="player"
              reducedTransparency={reducedTransparency}
              accessibilityLabel="Lock controls"
              style={styles.iconCircle}
              onPress={() => setLocked(true)}
            >
              <Ionicons name="lock-open-outline" size={19} color={colors.white} />
            </LiquidGlassButton>
          </View>

          {/* Center Transport in Native iOS 26 GlassContainer */}
          {nativeLiquidGlassSupported && !reducedTransparency ? (
            <GlassContainer spacing={16} style={styles.centerControls}>
              <LiquidGlassButton
                variant="player"
                reducedTransparency={reducedTransparency}
                accessibilityLabel="Rewind 10 seconds"
                style={styles.skipBtn}
                onPress={() => seekToGlobal(clampedTime - 10)}
              >
                <Ionicons name="play-back" size={22} color={colors.white} />
                <Text style={styles.skipLabel}>10</Text>
              </LiquidGlassButton>
              <LiquidGlassButton
                variant="indicator"
                reducedTransparency={reducedTransparency}
                accessibilityLabel={isPlaying ? 'Pause' : 'Play'}
                style={styles.playMainBtn}
                onPress={togglePlay}
              >
                <Ionicons
                  name={isPlaying ? 'pause' : 'play'}
                  size={34}
                  color={colors.white}
                  style={!isPlaying ? { marginLeft: 3 } : undefined}
                />
              </LiquidGlassButton>
              <LiquidGlassButton
                variant="player"
                reducedTransparency={reducedTransparency}
                accessibilityLabel="Forward 10 seconds"
                style={styles.skipBtn}
                onPress={() => seekToGlobal(clampedTime + 10)}
              >
                <Ionicons name="play-forward" size={22} color={colors.white} />
                <Text style={styles.skipLabel}>10</Text>
              </LiquidGlassButton>
            </GlassContainer>
          ) : (
            <View style={styles.centerControls}>
              <LiquidGlassButton
                variant="player"
                reducedTransparency={reducedTransparency}
                accessibilityLabel="Rewind 10 seconds"
                style={styles.skipBtn}
                onPress={() => seekToGlobal(clampedTime - 10)}
              >
                <Ionicons name="play-back" size={22} color={colors.white} />
                <Text style={styles.skipLabel}>10</Text>
              </LiquidGlassButton>
              <LiquidGlassButton
                variant="indicator"
                reducedTransparency={reducedTransparency}
                accessibilityLabel={isPlaying ? 'Pause' : 'Play'}
                style={styles.playMainBtn}
                onPress={togglePlay}
              >
                <Ionicons
                  name={isPlaying ? 'pause' : 'play'}
                  size={34}
                  color={colors.white}
                  style={!isPlaying ? { marginLeft: 3 } : undefined}
                />
              </LiquidGlassButton>
              <LiquidGlassButton
                variant="player"
                reducedTransparency={reducedTransparency}
                accessibilityLabel="Forward 10 seconds"
                style={styles.skipBtn}
                onPress={() => seekToGlobal(clampedTime + 10)}
              >
                <Ionicons name="play-forward" size={22} color={colors.white} />
                <Text style={styles.skipLabel}>10</Text>
              </LiquidGlassButton>
            </View>
          )}

          {/* Bottom Floating Liquid Glass Timeline + iOS 26 Action Dock */}
          <View style={styles.bottomStack}>
            {/* Seekbar Glass Pill */}
            <LiquidGlassSurface
              borderRadius={20}
              variant="player"
              reducedTransparency={reducedTransparency}
              style={styles.timelineGlass}
              contentStyle={styles.timelineInner}
            >
              <View style={styles.timeRow}>
                <Text style={styles.timeText}>{formatTime(clampedTime)}</Text>
                <Text style={styles.timeText}>
                  {totalDuration > 0
                    ? `-${formatTime(Math.max(0, totalDuration - clampedTime))}`
                    : '--:--'}
                </Text>
              </View>

              <Pressable
                style={styles.seekTouch}
                onLayout={(e) => setBarWidth(Math.max(1, e.nativeEvent.layout.width))}
                onPress={(e) => {
                  if (totalDuration <= 0) return
                  const ratio = Math.max(0, Math.min(1, e.nativeEvent.locationX / barWidth))
                  seekToGlobal(ratio * totalDuration)
                }}
              >
                <View style={styles.seekTrack}>
                  <View style={[styles.seekFill, { width: `${progressPct}%` }]} />
                  <View style={[styles.seekThumb, { left: `${progressPct}%` }]} />
                </View>
              </Pressable>
            </LiquidGlassSurface>

            {/* iOS 26 Floating Liquid Glass Player Controls Dock + Detached Landscape Button */}
            {nativeLiquidGlassSupported && !reducedTransparency ? (
              <GlassContainer spacing={10} style={styles.playerDockRow}>
                <LiquidGlassSurface
                  borderRadius={999}
                  variant="player"
                  interactive
                  reducedTransparency={reducedTransparency}
                  style={styles.playerMainDock}
                  contentStyle={styles.actionsRow}
                >
                  <Pressable style={styles.actionBtn} onPress={() => setSheet('audio')}>
                    <Ionicons name="musical-notes-outline" size={19} color={colors.white} />
                    <Text style={styles.actionText}>Audio</Text>
                  </Pressable>

                  <Pressable
                    style={[styles.actionBtn, subId !== 'off' && styles.actionBtnActive]}
                    onPress={() => setSheet('subtitles')}
                  >
                    <Ionicons
                      name="chatbox-ellipses-outline"
                      size={19}
                      color={subId !== 'off' ? colors.accent : colors.white}
                    />
                    <Text style={[styles.actionText, subId !== 'off' && { color: colors.accent }]}>
                      Subtitles
                    </Text>
                  </Pressable>

                  <Pressable style={styles.actionBtn} onPress={() => setSheet('settings')}>
                    <Ionicons name="options-outline" size={19} color={colors.white} />
                    <Text style={styles.actionText}>
                      {speed !== 1 ? `${speed}×` : 'Options'}
                    </Text>
                  </Pressable>

                  {nextEpisode ? (
                    <Pressable style={styles.actionBtn} onPress={() => onSelectMedia(nextEpisode)}>
                      <Ionicons name="play-skip-forward-outline" size={19} color={colors.white} />
                      <Text style={styles.actionText}>Next</Text>
                    </Pressable>
                  ) : null}
                </LiquidGlassSurface>

                <LiquidGlassButton
                  variant={landscape ? 'indicator' : 'player'}
                  reducedTransparency={reducedTransparency}
                  accessibilityLabel={landscape ? 'Switch to Portrait' : 'Switch to Landscape'}
                  style={styles.landscapeCircleBtn}
                  onPress={toggleLandscape}
                >
                  <Ionicons
                    name={landscape ? 'phone-portrait-outline' : 'phone-landscape-outline'}
                    size={22}
                    color={landscape ? colors.accent : colors.white}
                  />
                </LiquidGlassButton>
              </GlassContainer>
            ) : (
              <View style={styles.playerDockRow}>
                <LiquidGlassSurface
                  borderRadius={999}
                  variant="player"
                  reducedTransparency={reducedTransparency}
                  style={styles.playerMainDock}
                  contentStyle={styles.actionsRow}
                >
                  <Pressable style={styles.actionBtn} onPress={() => setSheet('audio')}>
                    <Ionicons name="musical-notes-outline" size={19} color={colors.white} />
                    <Text style={styles.actionText}>Audio</Text>
                  </Pressable>

                  <Pressable
                    style={[styles.actionBtn, subId !== 'off' && styles.actionBtnActive]}
                    onPress={() => setSheet('subtitles')}
                  >
                    <Ionicons
                      name="chatbox-ellipses-outline"
                      size={19}
                      color={subId !== 'off' ? colors.accent : colors.white}
                    />
                    <Text style={[styles.actionText, subId !== 'off' && { color: colors.accent }]}>
                      Subtitles
                    </Text>
                  </Pressable>

                  <Pressable style={styles.actionBtn} onPress={() => setSheet('settings')}>
                    <Ionicons name="options-outline" size={19} color={colors.white} />
                    <Text style={styles.actionText}>
                      {speed !== 1 ? `${speed}×` : 'Options'}
                    </Text>
                  </Pressable>

                  {nextEpisode ? (
                    <Pressable style={styles.actionBtn} onPress={() => onSelectMedia(nextEpisode)}>
                      <Ionicons name="play-skip-forward-outline" size={19} color={colors.white} />
                      <Text style={styles.actionText}>Next</Text>
                    </Pressable>
                  ) : null}
                </LiquidGlassSurface>

                <LiquidGlassButton
                  variant={landscape ? 'indicator' : 'player'}
                  reducedTransparency={reducedTransparency}
                  accessibilityLabel={landscape ? 'Switch to Portrait' : 'Switch to Landscape'}
                  style={styles.landscapeCircleBtn}
                  onPress={toggleLandscape}
                >
                  <Ionicons
                    name={landscape ? 'phone-portrait-outline' : 'phone-landscape-outline'}
                    size={22}
                    color={landscape ? colors.accent : colors.white}
                  />
                </LiquidGlassButton>
              </View>
            )}
          </View>
        </SafeAreaView>
      ) : null}

      {/* Bottom Sheet Modal for Audio / Subtitles / Settings */}
      <Modal
        visible={sheet !== 'none'}
        transparent
        animationType="slide"
        supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']}
        onRequestClose={() => setSheet('none')}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setSheet('none')}>
          <Pressable style={styles.sheetCard} onPress={() => {}}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>
                {sheet === 'audio'
                  ? 'Audio Track'
                  : sheet === 'subtitles'
                    ? 'Subtitles'
                    : 'Playback Settings'}
              </Text>
              <Pressable onPress={() => setSheet('none')}>
                <Ionicons name="close" size={22} color={colors.textSoft} />
              </Pressable>
            </View>

            <ScrollView style={{ maxHeight: 320 }} contentContainerStyle={{ gap: 8 }}>
              {sheet === 'audio' ? (
                audioTracks.length ? (
                  audioTracks.map((t) => (
                    <Pressable
                      key={t.index}
                      style={[styles.optionRow, t.index === audioIndex && styles.optionRowActive]}
                      onPress={() => handleAudioSelect(t.index)}
                    >
                      <Text style={styles.optionText}>{t.label}</Text>
                      {t.index === audioIndex ? (
                        <Ionicons name="checkmark" size={20} color={colors.accent} />
                      ) : null}
                    </Pressable>
                  ))
                ) : (
                  <Text style={styles.emptySheetText}>Default audio track</Text>
                )
              ) : null}

              {sheet === 'subtitles' ? (
                <>
                  <Pressable
                    style={[styles.optionRow, subId === 'off' && styles.optionRowActive]}
                    onPress={() => handleSubSelect('off')}
                  >
                    <Text style={styles.optionText}>Off</Text>
                    {subId === 'off' ? (
                      <Ionicons name="checkmark" size={20} color={colors.accent} />
                    ) : null}
                  </Pressable>
                  {subtitles.map((s) => (
                    <Pressable
                      key={s.id}
                      style={[styles.optionRow, subId === s.id && styles.optionRowActive]}
                      onPress={() => handleSubSelect(s.id)}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={styles.optionText}>{s.label}</Text>
                        {s.bitmap ? (
                          <Text style={styles.optionSub}>Bitmap track · burned in on laptop</Text>
                        ) : null}
                      </View>
                      {subId === s.id ? (
                        <Ionicons name="checkmark" size={20} color={colors.accent} />
                      ) : null}
                    </Pressable>
                  ))}

                  <Text style={styles.groupLabel}>Caption Style</Text>
                  <View style={styles.pillRow}>
                    {(['Small', 'Medium', 'Large'] as const).map((sz) => (
                      <Pressable
                        key={sz}
                        style={[styles.miniPill, subStyle.size === sz && styles.miniPillActive]}
                        onPress={() => onSubStyleChange({ ...subStyle, size: sz })}
                      >
                        <Text style={styles.miniPillText}>{sz}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <View style={styles.pillRow}>
                    {(['White', 'Yellow', 'Cyan'] as const).map((c) => (
                      <Pressable
                        key={c}
                        style={[styles.miniPill, subStyle.color === c && styles.miniPillActive]}
                        onPress={() => onSubStyleChange({ ...subStyle, color: c })}
                      >
                        <Text style={styles.miniPillText}>{c}</Text>
                      </Pressable>
                    ))}
                    <Pressable
                      style={[styles.miniPill, subStyle.background && styles.miniPillActive]}
                      onPress={() =>
                        onSubStyleChange({ ...subStyle, background: !subStyle.background })
                      }
                    >
                      <Text style={styles.miniPillText}>Box</Text>
                    </Pressable>
                  </View>
                </>
              ) : null}

              {sheet === 'settings' ? (
                <>
                  <Text style={styles.groupLabel}>Video Quality</Text>
                  {qualityOptions.map((q) => (
                    <Pressable
                      key={q.value}
                      style={[styles.optionRow, quality === q.value && styles.optionRowActive]}
                      onPress={() => handleQualitySelect(q.value)}
                    >
                      <Text style={styles.optionText}>{q.label}</Text>
                      {quality === q.value ? (
                        <Ionicons name="checkmark" size={20} color={colors.accent} />
                      ) : null}
                    </Pressable>
                  ))}

                  <Text style={styles.groupLabel}>Playback Speed</Text>
                  <View style={styles.pillRow}>
                    {SPEEDS.map((sp) => (
                      <Pressable
                        key={sp}
                        style={[styles.miniPill, speed === sp && styles.miniPillActive]}
                        onPress={() => setSpeed(sp)}
                      >
                        <Text style={styles.miniPillText}>{sp}×</Text>
                      </Pressable>
                    ))}
                  </View>

                  <Text style={styles.groupLabel}>Aspect Ratio</Text>
                  <View style={styles.pillRow}>
                    {([
                      ['contain', 'Fit'],
                      ['cover', 'Zoom Fill'],
                      ['fill', 'Stretch'],
                    ] as const).map(([fit, label]) => (
                      <Pressable
                        key={fit}
                        style={[styles.miniPill, contentFit === fit && styles.miniPillActive]}
                        onPress={() => setContentFit(fit)}
                      >
                        <Text style={styles.miniPillText}>{label}</Text>
                      </Pressable>
                    ))}
                  </View>
                </>
              ) : null}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.black },
  hud: {
    position: 'absolute', top: 0, right: 0, bottom: 0, left: 0,
    justifyContent: 'space-between',
    backgroundColor: 'rgba(0,0,0,0.34)',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconCircle: {
    width: 44,
    height: 44,
  },
  hudTitle: { color: colors.white, fontSize: 16, fontWeight: '800' },
  hudSub: { color: '#d0d5e2', fontSize: 12, marginTop: 1 },
  qualityGlass: {
    height: 32,
  },
  qualityGlassInner: {
    height: 32,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qualityTagText: { color: colors.white, fontSize: 11, fontWeight: '800' },
  centerControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 34,
  },
  skipBtn: {
    width: 56,
    height: 56,
  },
  skipLabel: { color: colors.white, fontSize: 10, fontWeight: '800', marginTop: -2 },
  playMainBtn: {
    width: 74,
    height: 74,
  },
  bottomStack: {
    gap: 10,
    paddingBottom: 6,
  },
  timelineGlass: {
    width: '100%',
    height: 62,
  },
  timelineInner: {
    height: 62,
    justifyContent: 'center',
    paddingHorizontal: 14,
    gap: 2,
  },
  playerDockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  playerMainDock: {
    flex: 1,
    height: 58,
  },
  landscapeCircleBtn: {
    width: 58,
    height: 58,
  },
  unlockGlassInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
  },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between' },
  timeText: { color: colors.white, fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  seekTouch: { paddingVertical: 10 },
  seekTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.28)',
    justifyContent: 'center',
  },
  seekFill: { height: 4, borderRadius: 2, backgroundColor: colors.accent },
  seekThumb: {
    position: 'absolute',
    marginLeft: -7,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.white,
  },
  actionsRow: {
    height: 58,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 6,
  },
  actionBtn: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderRadius: radius.pill,
  },
  actionBtnActive: { backgroundColor: 'rgba(255,92,70,0.18)' },
  actionText: { color: colors.white, fontSize: 10.5, fontWeight: '700' },
  centerStatus: {
    position: 'absolute', top: 0, right: 0, bottom: 0, left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  statusText: { color: colors.white, fontSize: 13, fontWeight: '600' },
  subWrap: {
    position: 'absolute',
    left: 20,
    right: 20,
    alignItems: 'center',
  },
  subPill: {
    backgroundColor: 'rgba(0,0,0,0.72)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
  },
  subText: {
    textAlign: 'center',
    fontWeight: '700',
    textShadowColor: 'rgba(0,0,0,0.9)',
    textShadowRadius: 4,
  },
  lockedWrap: {
    position: 'absolute', top: 0, right: 0, bottom: 0, left: 0,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 28,
  },
  unlockBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(0,0,0,0.75)',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: radius.pill,
  },
  unlockText: { color: colors.white, fontSize: 13, fontWeight: '700' },
  errorOverlay: {
    position: 'absolute', top: 0, right: 0, bottom: 0, left: 0,
    backgroundColor: 'rgba(8,9,11,0.88)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 10,
  },
  errorTitle: { color: colors.white, fontSize: 19, fontWeight: '800' },
  errorSub: { color: colors.textSoft, fontSize: 13, textAlign: 'center', maxWidth: 320 },
  errorBtns: { flexDirection: 'row', gap: 12, marginTop: 8 },
  errorBtnPrimary: {
    backgroundColor: colors.white,
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: radius.md,
  },
  errorBtnPrimaryText: { color: colors.black, fontWeight: '800', fontSize: 14 },
  errorBtnSecondary: {
    backgroundColor: colors.surfaceElevated,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: radius.md,
  },
  errorBtnSecondaryText: { color: colors.white, fontWeight: '700', fontSize: 14 },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.62)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: 18,
    paddingBottom: 30,
    borderTopWidth: 1,
    borderColor: colors.borderStrong,
    gap: 12,
  },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.bgRaised,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  optionRowActive: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  optionText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  optionSub: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
  emptySheetText: { color: colors.textSoft, fontSize: 14, paddingVertical: 12 },
  groupLabel: { color: colors.textSoft, fontSize: 12, fontWeight: '700', marginTop: 8 },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  miniPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.bgRaised,
    borderWidth: 1,
    borderColor: colors.border,
  },
  miniPillActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  miniPillText: { color: colors.white, fontSize: 12, fontWeight: '700' },
})
