'use client'

import { useEffect, useState } from 'react'
import { spotlightDateKey } from '@/lib/spotlight'

/** A page left open and untouched all night asks at this local hour. */
const FALLBACK_HOUR = 10
const TICK_MS = 30_000
/** Ticks this far apart mean the computer slept in between. */
const SLEEP_GAP_MS = 5 * 60_000

/**
 * The local day to ask the carry question for, null until it may be asked.
 * It moves to a new day when the collector opens BladeVault or comes back to
 * it. The server may run for months and the page may stay open, so neither
 * has to restart; a page nobody returns to moves on at 10:00, not midnight.
 */
export function useCarryQuestionDay(): string | null {
  const [day, setDay] = useState<string | null>(null)
  useEffect(() => {
    const ask = () => {
      if (document.visibilityState === 'visible') setDay(spotlightDateKey())
    }
    let lastTick = Date.now()
    const tick = () => {
      const now = new Date()
      const slept = now.getTime() - lastTick > SLEEP_GAP_MS
      lastTick = now.getTime()
      if (slept || now.getHours() >= FALLBACK_HOUR) ask()
    }
    ask()
    const timer = window.setInterval(tick, TICK_MS)
    window.addEventListener('focus', ask)
    document.addEventListener('visibilitychange', ask)
    // Using a page that stayed in front all night counts as coming back.
    window.addEventListener('pointerdown', ask)
    window.addEventListener('keydown', ask)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', ask)
      document.removeEventListener('visibilitychange', ask)
      window.removeEventListener('pointerdown', ask)
      window.removeEventListener('keydown', ask)
    }
  }, [])
  return day
}
