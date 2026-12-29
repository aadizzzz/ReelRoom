import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Animated,
  Dimensions,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { GlassContainer, GlassView } from 'expo-glass-effect'
import * as Haptics from 'expo-haptics'
import { LinearGradient } from 'expo-linear-gradient'
import { colors } from '../../theme'
import { LiquidGlassSurface, nativeLiquidGlassSupported } from './LiquidGlassSurface'
import { glassTokens } from './tokens'

export type NavTab = 'home' | 'movies' | 'shows' | 'library'

type NavItemDef = {
  key: NavTab
  label: string
  icon: keyof typeof Ionicons.glyphMap
  activeIcon: keyof typeof Ionicons.glyphMap
}

const NAV_ITEMS: NavItemDef[] = [
  { key: 'home', label: 'Home', icon: 'home-outline', activeIcon: 'home' },
  { key: 'movies', label: 'Movies', icon: 'film-outline', activeIcon: 'film' },
  { key: 'shows', label: 'TV Shows', icon: 'tv-outline', activeIcon: 'tv' },
  { key: 'library', label: 'Library', icon: 'albums-outline', activeIcon: 'albums' },
]

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v))
}

function rubberBand(value: number, min: number, max: number) {
  if (value < min) return min - (min - value) * 0.24
  if (value > max) return max + (value - max) * 0.24
  return value
}

export function LiquidGlassNavigation({
  activeTab,
  onSelectTab,
  onOpenSearch,
  compact = false,
  hidden = false,
  searchOpen = false,
  reducedMotion = false,
  reducedTransparency = false,
}: {
  activeTab: NavTab
  onSelectTab: (tab: NavTab) => void
  onOpenSearch: () => void
  compact?: boolean
  hidden?: boolean
  searchOpen?: boolean
  reducedMotion?: boolean
  reducedTransparency?: boolean
}) {
  const insets = useSafeAreaInsets()
  const [capsuleWidth, setCapsuleWidth] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null)

  const activeIndex = useMemo(
    () => Math.max(0, NAV_ITEMS.findIndex((i) => i.key === activeTab)),
    [activeTab],
  )

  const innerPad = glassTokens.nav.innerPadding
  const trackWidth = Math.max(0, capsuleWidth - innerPad * 2)
  const itemWidth = trackWidth > 0 ? trackWidth / NAV_ITEMS.length : 0

  // Persistent animated values for the liquid active indicator & floating refractive lens
  const indicatorX = useRef(new Animated.Value(0)).current
  const indicatorScaleX = useRef(new Animated.Value(1)).current
  const indicatorScaleY = useRef(new Animated.Value(1)).current
  const lensOpacity = useRef(new Animated.Value(0)).current
  const specularX = useRef(new Animated.Value(0)).current
  const specularOpacity = useRef(new Animated.Value(0)).current

  // Compact-on-scroll & visibility animations
  const compactAnim = useRef(new Animated.Value(compact ? 1 : 0)).current
  const visibilityAnim = useRef(new Animated.Value(hidden || searchOpen ? 0 : 1)).current
  const searchBtnScale = useRef(new Animated.Value(1)).current

  const lastIndexRef = useRef(activeIndex)
  const dragActiveRef = useRef(false)
  const dragHoverRef = useRef(activeIndex)
  const dragStartXRef = useRef(0)
  const suppressNextTapRef = useRef(false)

  const triggerHaptic = useCallback(() => {
    if (Platform.OS === 'ios') {
      Haptics.selectionAsync().catch(() => {})
    }
  }, [])

  // Animate indicator smoothly to target tab with stretch-and-settle physics
  const animateToIndex = useCallback(
    (idx: number, velocity = 0, showTransientLens = false) => {
      if (itemWidth <= 0) return
      const targetX = idx * itemWidth
      const dist = Math.abs(idx - lastIndexRef.current)
      lastIndexRef.current = idx

      if (reducedMotion) {
        indicatorX.setValue(targetX)
        indicatorScaleX.setValue(1)
        indicatorScaleY.setValue(1)
        lensOpacity.setValue(0)
        return
      }

      const stretch = dist > 0 ? Math.min(1.14, 1.08 + dist * 0.025) : 1.0
      const squishY = dist > 0 ? 0.94 : 1.0

      const animations: Animated.CompositeAnimation[] = [
        Animated.spring(indicatorX, {
          toValue: targetX,
          stiffness: glassTokens.spring.stiffness,
          damping: glassTokens.spring.damping,
          mass: glassTokens.spring.mass,
          velocity,
          useNativeDriver: true,
        }),
        Animated.sequence([
          Animated.timing(indicatorScaleX, {
            toValue: stretch,
            duration: 90,
            useNativeDriver: true,
          }),
          Animated.spring(indicatorScaleX, {
            toValue: 1,
            stiffness: 380,
            damping: 26,
            mass: 0.7,
            useNativeDriver: true,
          }),
        ]),
        Animated.sequence([
          Animated.timing(indicatorScaleY, {
            toValue: squishY,
            duration: 90,
            useNativeDriver: true,
          }),
          Animated.spring(indicatorScaleY, {
            toValue: 1,
            stiffness: 380,
            damping: 26,
            mass: 0.7,
            useNativeDriver: true,
          }),
        ]),
      ]

      // Briefly flash the real iOS 26 clear refractive lens while gliding between tabs
      if (showTransientLens && dist > 0 && nativeLiquidGlassSupported && !reducedTransparency) {
        animations.push(
          Animated.sequence([
            Animated.timing(lensOpacity, {
              toValue: 1,
              duration: 75,
              useNativeDriver: true,
            }),
            Animated.timing(lensOpacity, {
              toValue: 0,
              duration: 210,
              useNativeDriver: true,
            }),
          ]),
        )
      } else {
        animations.push(
          Animated.timing(lensOpacity, {
            toValue: 0,
            duration: 180,
            useNativeDriver: true,
          }),
        )
      }

      Animated.parallel(animations).start()
    },
    [
      itemWidth,
      indicatorX,
      indicatorScaleX,
      indicatorScaleY,
      lensOpacity,
      reducedMotion,
      reducedTransparency,
    ],
  )

  useEffect(() => {
    if (itemWidth > 0 && !dragActiveRef.current) {
      animateToIndex(activeIndex, 0, false)
    }
  }, [activeIndex, itemWidth, animateToIndex])

  useEffect(() => {
    if (reducedMotion) {
      compactAnim.setValue(compact ? 1 : 0)
      return
    }
    Animated.spring(compactAnim, {
      toValue: compact ? 1 : 0,
      stiffness: 320,
      damping: 30,
      mass: 0.8,
      useNativeDriver: false,
    }).start()
  }, [compact, compactAnim, reducedMotion])

  useEffect(() => {
    const toValue = hidden || searchOpen ? 0 : 1
    if (reducedMotion) {
      visibilityAnim.setValue(toValue)
      return
    }
    Animated.spring(visibilityAnim, {
      toValue,
      stiffness: 380,
      damping: 32,
      mass: 0.75,
      useNativeDriver: true,
    }).start()
  }, [hidden, searchOpen, visibilityAnim, reducedMotion])

  const fadeOutSpecular = useCallback(() => {
    Animated.timing(specularOpacity, {
      toValue: 0,
      duration: 220,
      useNativeDriver: true,
    }).start()
  }, [specularOpacity])

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, g) => {
          return Math.abs(g.dx) > 6 && Math.abs(g.dx) > Math.abs(g.dy) * 1.2
        },
        onPanResponderGrant: (e) => {
          if (itemWidth <= 0) return
          dragActiveRef.current = true
          suppressNextTapRef.current = true
          setDragging(true)
          dragStartXRef.current = activeIndex * itemWidth
          dragHoverRef.current = activeIndex
          setHoveredIndex(activeIndex)

          specularX.setValue(clamp(e.nativeEvent.locationX, 0, capsuleWidth))
          Animated.parallel([
            Animated.timing(specularOpacity, {
              toValue: 1,
              duration: 100,
              useNativeDriver: true,
            }),
            // Lift and swell the real iOS 26 clear refractive glass lens ABOVE the tabs!
            Animated.timing(lensOpacity, {
              toValue: 1,
              duration: 110,
              useNativeDriver: true,
            }),
            Animated.spring(indicatorScaleX, {
              toValue: 1.12,
              stiffness: 420,
              damping: 26,
              useNativeDriver: true,
            }),
            Animated.spring(indicatorScaleY, {
              toValue: 1.22,
              stiffness: 420,
              damping: 26,
              useNativeDriver: true,
            }),
          ]).start()
        },
        onPanResponderMove: (_, g) => {
          if (!dragActiveRef.current || itemWidth <= 0) return
          const maxLeft = (NAV_ITEMS.length - 1) * itemWidth
          const rawLeft = dragStartXRef.current + g.dx
          const resisted = rubberBand(rawLeft, 0, maxLeft)
          indicatorX.setValue(resisted)

          const centerInCapsule = clamp(resisted + itemWidth / 2 + innerPad, 0, capsuleWidth)
          specularX.setValue(centerInCapsule)

          const velStretch = clamp(1.12 + Math.abs(g.vx) * 0.05, 1.10, 1.20)
          indicatorScaleX.setValue(velStretch)
          indicatorScaleY.setValue(clamp(1.22 - Math.abs(g.vx) * 0.03, 1.14, 1.24))

          const nearest = clamp(Math.round(resisted / itemWidth), 0, NAV_ITEMS.length - 1)
          if (nearest !== dragHoverRef.current) {
            dragHoverRef.current = nearest
            setHoveredIndex(nearest)
            triggerHaptic()
          }
        },
        onPanResponderRelease: (_, g) => {
          if (!dragActiveRef.current) return
          dragActiveRef.current = false
          setDragging(false)
          const targetIdx = dragHoverRef.current
          setHoveredIndex(null)
          fadeOutSpecular()
          animateToIndex(targetIdx, g.vx, false)
          const targetTab = NAV_ITEMS[targetIdx]?.key
          if (targetTab && targetTab !== activeTab) {
            onSelectTab(targetTab)
          }
          setTimeout(() => {
            suppressNextTapRef.current = false
          }, 80)
        },
        onPanResponderTerminate: () => {
          if (!dragActiveRef.current) return
          dragActiveRef.current = false
          setDragging(false)
          setHoveredIndex(null)
          fadeOutSpecular()
          animateToIndex(activeIndex, 0, false)
          suppressNextTapRef.current = false
        },
      }),
    [
      activeIndex,
      activeTab,
      animateToIndex,
      capsuleWidth,
      fadeOutSpecular,
      indicatorScaleX,
      indicatorScaleY,
      indicatorX,
      innerPad,
      itemWidth,
      lensOpacity,
      onSelectTab,
      specularOpacity,
      specularX,
      triggerHaptic,
    ],
  )

  const handleTap = (idx: number, key: NavTab) => {
    if (suppressNextTapRef.current) return
    if (itemWidth > 0) {
      specularX.setValue(innerPad + idx * itemWidth + itemWidth / 2)
      Animated.sequence([
        Animated.timing(specularOpacity, {
          toValue: 0.9,
          duration: 90,
          useNativeDriver: true,
        }),
        Animated.timing(specularOpacity, {
          toValue: 0,
          duration: 280,
          useNativeDriver: true,
        }),
      ]).start()
    }
    triggerHaptic()
    animateToIndex(idx, 0, true)
    if (key !== activeTab) onSelectTab(key)
  }

  const handleSearchPress = () => {
    triggerHaptic()
    Animated.sequence([
      Animated.timing(searchBtnScale, {
        toValue: 0.88,
        duration: 80,
        useNativeDriver: true,
      }),
      Animated.spring(searchBtnScale, {
        toValue: 1,
        stiffness: 420,
        damping: 28,
        useNativeDriver: true,
      }),
    ]).start()
    onOpenSearch()
  }

  const navHeight = compactAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [glassTokens.nav.heightExpanded, glassTokens.nav.heightCompact],
  })
  const searchSize = compactAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [glassTokens.nav.searchSizeExpanded, glassTokens.nav.searchSizeCompact],
  })
  const labelOpacity = compactAnim.interpolate({
    inputRange: [0, 0.55, 1],
    outputRange: [1, 0, 0],
  })
  const labelMaxH = compactAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [15, 0],
  })

  const screenW = Dimensions.get('window').width
  const isCompactPhone = screenW < 370
  const bottomPad = Math.max(insets.bottom, 6) + glassTokens.nav.bottomOffset
  const useNativeGlass = nativeLiquidGlassSupported && !reducedTransparency

  const dockContent = (
    <>
      {/* Main Floating Liquid Glass Navigation Capsule */}
      <Animated.View
        style={[styles.mainCapsuleWrap, { height: navHeight }]}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width
          if (w > 0 && Math.abs(w - capsuleWidth) > 0.5) {
            setCapsuleWidth(w)
            const tw = Math.max(0, w - innerPad * 2)
            const iw = tw / NAV_ITEMS.length
            indicatorX.setValue(activeIndex * iw)
          }
        }}
        {...panResponder.panHandlers}
      >
        <LiquidGlassSurface
          borderRadius={glassTokens.nav.radius}
          variant="surface"
          interactive
          reducedTransparency={reducedTransparency}
          specularX={specularX}
          specularOpacity={specularOpacity}
          style={StyleSheet.absoluteFill}
        />

        {/* Resting Active Tab Pill (centered directly behind active tab, zero double-padding) */}
        {itemWidth > 0 ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.restingIndicator,
              {
                left: innerPad,
                top: innerPad,
                bottom: innerPad,
                width: itemWidth,
                opacity: lensOpacity.interpolate({
                  inputRange: [0, 1],
                  outputRange: [1, 0],
                }),
                transform: [
                  { translateX: indicatorX },
                  { scaleX: indicatorScaleX },
                  { scaleY: indicatorScaleY },
                ],
              },
            ]}
          />
        ) : null}

        {/* Tab Destinations */}
        <View style={[styles.track, { paddingHorizontal: innerPad }]}>
          {NAV_ITEMS.map((item, idx) => {
            const isSelected = dragging ? hoveredIndex === idx : activeIndex === idx
            return (
              <Pressable
                key={item.key}
                style={styles.tabBtn}
                onPress={() => handleTap(idx, item.key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: activeIndex === idx }}
                accessibilityLabel={item.label}
              >
                <View
                  style={{
                    transform: [{ scale: isSelected ? (dragging ? 1.1 : 1.06) : 1 }],
                  }}
                >
                  <Ionicons
                    name={isSelected ? item.activeIcon : item.icon}
                    size={isCompactPhone ? 20 : glassTokens.nav.iconSize}
                    color={isSelected ? colors.white : 'rgba(245,246,250,0.72)'}
                  />
                </View>
                <Animated.View
                  style={{
                    opacity: labelOpacity,
                    maxHeight: labelMaxH,
                    overflow: 'hidden',
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.tabLabel,
                      isCompactPhone && { fontSize: 9.5 },
                      isSelected && styles.tabLabelActive,
                    ]}
                  >
                    {item.label}
                  </Text>
                </Animated.View>
              </Pressable>
            )
          })}
        </View>

        {/* Real iOS 26 Clear Refractive Optical Lens — floats ABOVE icons while dragging/gliding! */}
        {itemWidth > 0 && useNativeGlass ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.floatingLens,
              {
                left: innerPad,
                top: innerPad,
                bottom: innerPad,
                width: itemWidth,
                opacity: lensOpacity,
                transform: [
                  { translateX: indicatorX },
                  { scaleX: indicatorScaleX },
                  { scaleY: indicatorScaleY },
                ],
              },
            ]}
          >
            <GlassView
              glassEffectStyle="clear"
              isInteractive
              colorScheme="dark"
              style={[StyleSheet.absoluteFill, { borderRadius: glassTokens.nav.radius }]}
            />
          </Animated.View>
        ) : null}
      </Animated.View>

      {/* Physically Separated Circular Liquid Glass Search Button */}
      <Pressable
        onPress={handleSearchPress}
        accessibilityRole="button"
        accessibilityLabel="Search library"
      >
        <Animated.View
          style={[
            {
              width: searchSize,
              height: searchSize,
              transform: [{ scale: searchBtnScale }],
            },
          ]}
        >
          <LiquidGlassSurface
            borderRadius={glassTokens.nav.radius}
            variant="surface"
            interactive
            reducedTransparency={reducedTransparency}
            style={StyleSheet.absoluteFill}
            contentStyle={styles.searchBtnInner}
          >
            <Ionicons name="search" size={23} color={colors.white} />
          </LiquidGlassSurface>
        </Animated.View>
      </Pressable>
    </>
  )

  return (
    <View
      pointerEvents={hidden || searchOpen ? 'none' : 'box-none'}
      style={[styles.portalWrap, { paddingBottom: bottomPad }]}
    >
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(8,9,11,0)', 'rgba(8,9,11,0.48)']}
        style={[styles.bottomFade, { height: bottomPad + 76 }]}
      />

      <Animated.View
        style={[
          styles.dockOuter,
          {
            opacity: visibilityAnim,
            transform: [
              {
                translateY: visibilityAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [28, 0],
                }),
              },
              {
                scale: visibilityAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.94, 1],
                }),
              },
            ],
          },
        ]}
      >
        {useNativeGlass ? (
          <GlassContainer spacing={12} style={styles.dockRow}>
            {dockContent}
          </GlassContainer>
        ) : (
          <View style={styles.dockRow}>{dockContent}</View>
        )}
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  portalWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    paddingHorizontal: glassTokens.nav.horizontalMargin,
  },
  bottomFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  dockOuter: {
    width: '100%',
    maxWidth: 460,
  },
  dockRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: glassTokens.nav.gap,
  },
  mainCapsuleWrap: {
    flex: 1,
    minWidth: 0,
    overflow: 'visible',
  },
  track: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  restingIndicator: {
    position: 'absolute',
    borderRadius: glassTokens.nav.radius,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  floatingLens: {
    position: 'absolute',
    borderRadius: glassTokens.nav.radius,
    zIndex: 20,
  },
  tabBtn: {
    flex: 1,
    height: '100%',
    minWidth: glassTokens.nav.minTarget,
    minHeight: glassTokens.nav.minTarget,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  tabLabel: {
    color: 'rgba(245,246,250,0.72)',
    fontSize: glassTokens.nav.labelSize,
    fontWeight: '500',
    letterSpacing: 0.1,
  },
  tabLabelActive: {
    color: colors.white,
    fontWeight: '700',
  },
  searchBtnInner: {
    alignItems: 'center',
    justifyContent: 'center',
  },
})
