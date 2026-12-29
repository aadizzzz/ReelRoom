export const glassTokens = {
  // Layer 1: Background optical blur + adaptive dark tint
  blurIntensity: {
    subtle: 36,
    regular: 54,
    prominent: 72,
    indicator: 62,
  },
  tint: {
    surface: 'rgba(22, 24, 32, 0.42)',
    surfaceElevated: 'rgba(30, 33, 44, 0.50)',
    surfaceOpaque: 'rgba(22, 24, 30, 0.94)',
    indicator: 'rgba(255, 255, 255, 0.16)',
    indicatorActiveDrag: 'rgba(255, 255, 255, 0.23)',
    indicatorOpaque: 'rgba(255, 255, 255, 0.20)',
    playerControl: 'rgba(18, 20, 26, 0.48)',
  },
  // Layer 3: Directional upper-left to lower-right edge reflections
  rim: {
    outerBorder: 'rgba(255, 255, 255, 0.15)',
    topLeftHighlight: 'rgba(255, 255, 255, 0.28)',
    midSheen: 'rgba(255, 255, 255, 0.04)',
    bottomRightShade: 'rgba(0, 0, 0, 0.24)',
    indicatorBorder: 'rgba(255, 255, 255, 0.30)',
    indicatorInnerTop: 'rgba(255, 255, 255, 0.36)',
  },
  // Layer 4: Specular lighting
  specular: {
    peak: 'rgba(255, 255, 255, 0.28)',
    mid: 'rgba(255, 255, 255, 0.09)',
    edge: 'rgba(255, 255, 255, 0.0)',
  },
  // Layer 5: Floating environmental shadow
  shadow: {
    color: '#000000',
    offset: { width: 0, height: 10 },
    opacity: 0.34,
    radius: 24,
    elevation: 14,
  },
  // Navigation dimensions (iOS 26 mobile spec)
  nav: {
    heightExpanded: 68,
    heightCompact: 52,
    searchSizeExpanded: 68,
    searchSizeCompact: 52,
    horizontalMargin: 14,
    gap: 10,
    bottomOffset: 12,
    innerPadding: 5,
    radius: 9999,
    minTarget: 44,
    iconSize: 22,
    labelSize: 10.5,
  },
  // Spring physics (iOS 26 Liquid Glass indicator)
  spring: {
    stiffness: 420,
    damping: 32,
    mass: 0.75,
  },
  // Scroll minimize-on-scroll hysteresis
  scroll: {
    collapseThreshold: 72,
    expandThreshold: 20,
    topAlwaysExpand: 24,
  },
} as const
