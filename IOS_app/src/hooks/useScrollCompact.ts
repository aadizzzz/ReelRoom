import { useCallback, useRef, useState } from 'react'
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native'
import { glassTokens } from '../components/liquid-glass/tokens'

export function useScrollCompact(enabled: boolean, lockedOpen = false) {
  const [compact, setCompact] = useState(false)
  const lastY = useRef(0)
  const accumDown = useRef(0)
  const accumUp = useRef(0)

  const reset = useCallback(() => {
    lastY.current = 0
    accumDown.current = 0
    accumUp.current = 0
    setCompact(false)
  }, [])

  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!enabled || lockedOpen) {
        if (compact) setCompact(false)
        return
      }
      const y = e.nativeEvent.contentOffset.y
      const contentH = e.nativeEvent.contentSize.height
      const layoutH = e.nativeEvent.layoutMeasurement.height
      // Ignore rubber-band overscroll at top or bottom
      if (y <= glassTokens.scroll.topAlwaysExpand) {
        accumDown.current = 0
        accumUp.current = 0
        if (compact) setCompact(false)
        lastY.current = Math.max(0, y)
        return
      }
      if (contentH > 0 && y + layoutH >= contentH - 8) {
        lastY.current = y
        return
      }

      const dy = y - lastY.current
      lastY.current = y
      if (Math.abs(dy) < 1.5) return

      if (dy > 0) {
        accumUp.current = 0
        accumDown.current += dy
        if (!compact && accumDown.current >= glassTokens.scroll.collapseThreshold) {
          setCompact(true)
          accumDown.current = 0
        }
      } else {
        accumDown.current = 0
        accumUp.current += -dy
        if (compact && accumUp.current >= glassTokens.scroll.expandThreshold) {
          setCompact(false)
          accumUp.current = 0
        }
      }
    },
    [enabled, lockedOpen, compact],
  )

  return { compact: enabled && !lockedOpen ? compact : false, onScroll, reset }
}
