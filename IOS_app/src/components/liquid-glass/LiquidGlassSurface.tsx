import React from 'react'
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { BlurView } from 'expo-blur'
import { GlassView, isLiquidGlassAvailable, type GlassStyle } from 'expo-glass-effect'
import { LinearGradient } from 'expo-linear-gradient'
import { glassTokens } from './tokens'

export type LiquidGlassVariant = 'surface' | 'elevated' | 'indicator' | 'lens' | 'player'

export const nativeLiquidGlassSupported = Platform.OS === 'ios' && isLiquidGlassAvailable()

type SurfaceProps = {
  children?: React.ReactNode
  style?: StyleProp<ViewStyle>
  contentStyle?: StyleProp<ViewStyle>
  borderRadius?: number
  variant?: LiquidGlassVariant
  intensity?: number
  interactive?: boolean
  reducedTransparency?: boolean
  specularX?: Animated.Value
  specularOpacity?: Animated.Value
  specularWidth?: number
  disableShadow?: boolean
}

export function LiquidGlassSurface({
  children,
  style,
  contentStyle,
  borderRadius = glassTokens.nav.radius,
  variant = 'surface',
  intensity,
  interactive = false,
  reducedTransparency = false,
  specularX,
  specularOpacity,
  specularWidth = 96,
  disableShadow = false,
}: SurfaceProps) {
  // LEVEL 3 (iOS 26+): Real Apple native Metal UIGlassEffect (Liquid Glass)
  if (nativeLiquidGlassSupported && !reducedTransparency) {
    const glassStyle: GlassStyle = variant === 'lens' ? 'clear' : 'regular'
    const tintColor =
      variant === 'elevated'
        ? 'rgba(18, 20, 28, 0.45)'
        : variant === 'player'
          ? 'rgba(16, 18, 24, 0.32)'
          : variant === 'indicator'
            ? 'rgba(255, 255, 255, 0.14)'
            : variant === 'lens'
              ? undefined
              : 'rgba(18, 20, 28, 0.18)'

    return (
      <GlassView
        glassEffectStyle={glassStyle}
        isInteractive={interactive}
        colorScheme="dark"
        tintColor={tintColor}
        style={[
          !disableShadow && styles.nativeShadow,
          { borderRadius },
          style,
        ]}
      >
        <View style={[styles.content, contentStyle]}>{children}</View>
      </GlassView>
    )
  }

  // LEVEL 2 / LEVEL 1 Fallback (older iOS, Android, or Reduced Transparency)
  const blurIntensity =
    intensity ??
    (variant === 'indicator' || variant === 'lens'
      ? glassTokens.blurIntensity.indicator
      : variant === 'elevated'
        ? glassTokens.blurIntensity.prominent
        : variant === 'player'
          ? glassTokens.blurIntensity.subtle
          : glassTokens.blurIntensity.regular)

  const tintColor = reducedTransparency
    ? variant === 'indicator' || variant === 'lens'
      ? glassTokens.tint.indicatorOpaque
      : glassTokens.tint.surfaceOpaque
    : variant === 'indicator' || variant === 'lens'
      ? glassTokens.tint.indicator
      : variant === 'elevated'
        ? glassTokens.tint.surfaceElevated
        : variant === 'player'
          ? glassTokens.tint.playerControl
          : glassTokens.tint.surface

  const borderColor =
    variant === 'indicator' || variant === 'lens'
      ? glassTokens.rim.indicatorBorder
      : glassTokens.rim.outerBorder

  return (
    <View style={[!disableShadow && styles.shadowWrap, { borderRadius }, style]}>
      <View style={[styles.clip, { borderRadius, borderColor }]}>
        {!reducedTransparency ? (
          <BlurView
            intensity={blurIntensity}
            tint={Platform.OS === 'ios' ? 'systemUltraThinMaterialDark' : 'dark'}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: tintColor }]}
        />

        {!reducedTransparency ? (
          <LinearGradient
            pointerEvents="none"
            colors={[
              variant === 'indicator' || variant === 'lens'
                ? glassTokens.rim.indicatorInnerTop
                : 'rgba(255, 255, 255, 0.22)',
              'rgba(255, 255, 255, 0.03)',
              'rgba(0, 0, 0, 0.0)',
              'rgba(0, 0, 0, 0.16)',
            ]}
            locations={[0, 0.26, 0.72, 1]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        ) : null}

        <LinearGradient
          pointerEvents="none"
          colors={[
            glassTokens.rim.topLeftHighlight,
            glassTokens.rim.midSheen,
            'rgba(255, 255, 255, 0.0)',
            glassTokens.rim.bottomRightShade,
          ]}
          locations={[0, 0.28, 0.65, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[StyleSheet.absoluteFill, { opacity: reducedTransparency ? 0.35 : 0.75 }]}
        />

        {specularX && specularOpacity && !reducedTransparency ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.specularWrap,
              {
                width: specularWidth,
                opacity: specularOpacity,
                transform: [{ translateX: Animated.subtract(specularX, specularWidth / 2) }],
              },
            ]}
          >
            <LinearGradient
              colors={[
                glassTokens.specular.edge,
                glassTokens.specular.mid,
                glassTokens.specular.peak,
                glassTokens.specular.mid,
                glassTokens.specular.edge,
              ]}
              locations={[0, 0.24, 0.5, 0.76, 1]}
              start={{ x: 0, y: 0.2 }}
              end={{ x: 1, y: 0.8 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        ) : null}

        <View
          pointerEvents="none"
          style={[
            styles.innerRim,
            {
              borderRadius: Math.max(0, borderRadius - 1),
              borderTopColor:
                variant === 'indicator' || variant === 'lens'
                  ? 'rgba(255,255,255,0.42)'
                  : 'rgba(255,255,255,0.24)',
              borderBottomColor: 'rgba(255,255,255,0.05)',
            },
          ]}
        />

        <View style={[styles.content, contentStyle]}>{children}</View>
      </View>
    </View>
  )
}

export function LiquidGlassButton({
  children,
  onPress,
  style,
  contentStyle,
  borderRadius = 9999,
  variant = 'surface',
  reducedTransparency = false,
  accessibilityLabel,
  active = false,
}: {
  children: React.ReactNode
  onPress: () => void
  style?: StyleProp<ViewStyle>
  contentStyle?: StyleProp<ViewStyle>
  borderRadius?: number
  variant?: LiquidGlassVariant
  reducedTransparency?: boolean
  accessibilityLabel?: string
  active?: boolean
}) {
  const scale = React.useRef(new Animated.Value(1)).current

  const animateTo = (toValue: number) => {
    Animated.spring(scale, {
      toValue,
      stiffness: 460,
      damping: 30,
      mass: 0.7,
      useNativeDriver: true,
    }).start()
  }

  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => animateTo(0.92)}
      onPressOut={() => animateTo(1)}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={{ minWidth: glassTokens.nav.minTarget, minHeight: glassTokens.nav.minTarget }}
    >
      <Animated.View style={[{ transform: [{ scale }] }, style]}>
        <LiquidGlassSurface
          borderRadius={borderRadius}
          variant={active ? 'indicator' : variant}
          interactive
          reducedTransparency={reducedTransparency}
          style={StyleSheet.absoluteFill}
        />
        <View style={[styles.btnInner, contentStyle]}>{children}</View>
      </Animated.View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  nativeShadow: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28,
    shadowRadius: 20,
  },
  shadowWrap: {
    shadowColor: glassTokens.shadow.color,
    shadowOffset: glassTokens.shadow.offset,
    shadowOpacity: glassTokens.shadow.opacity,
    shadowRadius: glassTokens.shadow.radius,
    elevation: glassTokens.shadow.elevation,
  },
  clip: {
    flex: 1,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  specularWrap: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
  },
  innerRim: {
    position: 'absolute',
    top: 0.5,
    right: 0.5,
    bottom: 0.5,
    left: 0.5,
    borderWidth: StyleSheet.hairlineWidth,
    borderLeftColor: 'rgba(255,255,255,0.12)',
    borderRightColor: 'rgba(255,255,255,0.06)',
  },
  content: {
    flex: 1,
  },
  btnInner: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
