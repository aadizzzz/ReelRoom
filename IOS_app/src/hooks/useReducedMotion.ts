import { useEffect, useState } from 'react'
import { AccessibilityInfo } from 'react-native'

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false)

  useEffect(() => {
    let active = true
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (active) setReduced(Boolean(v))
      })
      .catch(() => {})
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => {
      setReduced(Boolean(v))
    })
    return () => {
      active = false
      sub.remove()
    }
  }, [])

  return reduced
}
