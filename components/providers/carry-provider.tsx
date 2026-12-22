'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { useKnives } from '@/components/providers/knives-provider'
import { readJsonResponse } from '@/lib/api-response'
import { canCarry, type CarryChange, type CarryEntry } from '@/lib/carry'
import type { Knife } from '@/lib/data'
import { spotlightDateKey } from '@/lib/spotlight'
import { useVaultExternalChangeKey } from '@/lib/use-vault-external-change'

type CarryContextValue = {
  /** False outside a CarryProvider; every carry surface then stays hidden. */
  available: boolean
  status: 'loading' | 'ready' | 'error'
  entries: readonly CarryEntry[]
  /** The collector's local day, YYYY-MM-DD; null while rendering on a server. */
  today: string | null
  /** Logs or removes a day and reports the result to the user. */
  setCarried: (change: CarryChange, knifeName: string) => Promise<void>
}

const CarryContext = createContext<CarryContextValue>({
  available: false,
  status: 'loading',
  entries: [],
  today: null,
  setCarried: async () => {
    throw new Error('The carry log is unavailable here.')
  },
})

// Roll over to the next day when the app stays open past midnight.
function subscribeDay(listener: () => void) {
  const timer = window.setInterval(listener, 30_000)
  window.addEventListener('focus', listener)
  document.addEventListener('visibilitychange', listener)
  return () => {
    window.clearInterval(timer)
    window.removeEventListener('focus', listener)
    document.removeEventListener('visibilitychange', listener)
  }
}

const currentDay = () => spotlightDateKey()
const serverDay = () => null

function applyChange(
  entries: readonly CarryEntry[],
  { knifeId, day, carried }: CarryChange,
): CarryEntry[] {
  const rest = entries.filter(
    (entry) => entry.knifeId !== knifeId || entry.day !== day,
  )
  return carried ? [...rest, { knifeId, day }] : rest
}

function formatDay(day: string): string {
  return new Date(`${day}T00:00:00`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  })
}

export function CarryProvider({ children }: { children: React.ReactNode }) {
  const { showFeedback, scheduleVaultBackup } = useKnives()
  const [entries, setEntries] = useState<readonly CarryEntry[]>([])
  const [status, setStatus] = useState<CarryContextValue['status']>('loading')
  const today = useSyncExternalStore(subscribeDay, currentDay, serverDay)
  const externalChange = useVaultExternalChangeKey()
  // Counts saved changes, so a load that started before one is not applied.
  const savedRef = useRef(0)
  // Changes are sent one at a time, so quick taps are saved in their order.
  const queueRef = useRef<Promise<void>>(Promise.resolve())

  useEffect(() => {
    let cancelled = false
    async function load() {
      const savedBefore = savedRef.current
      try {
        const response = await fetch('/api/carry', { cache: 'no-store' })
        const data = await readJsonResponse<{ entries?: CarryEntry[] }>(
          response,
        )
        if (cancelled) return
        if (!response.ok || !Array.isArray(data.entries))
          throw new Error('The carry log could not be loaded.')
        if (savedRef.current !== savedBefore) return void load()
        setEntries(data.entries)
        setStatus('ready')
      } catch {
        // A failed refresh keeps the log that is already on screen.
        if (!cancelled)
          setStatus((current) => (current === 'ready' ? current : 'error'))
      }
    }
    // Another device can log a carry too, so catch up when this window returns.
    function onReturn() {
      if (document.visibilityState === 'visible') void load()
    }
    void load()
    window.addEventListener('focus', onReturn)
    document.addEventListener('visibilitychange', onReturn)
    return () => {
      cancelled = true
      window.removeEventListener('focus', onReturn)
      document.removeEventListener('visibilitychange', onReturn)
    }
  }, [externalChange])

  const saveChange = useCallback(
    async (change: CarryChange, knifeName: string) => {
      try {
        const response = await fetch('/api/carry', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(change),
        })
        const data = await readJsonResponse<{ error?: string }>(response)
        if (!response.ok)
          throw new Error(data.error || 'The carry log could not be saved.')
        savedRef.current += 1
        setEntries((current) => applyChange(current, change))
        scheduleVaultBackup()
        const when =
          change.day === currentDay() ? 'today' : `on ${formatDay(change.day)}`
        showFeedback(
          change.carried
            ? `Logged ${knifeName} as carried ${when}`
            : `Removed ${knifeName} from the carry log ${when === 'today' ? 'for today' : when}`,
        )
      } catch (error) {
        showFeedback(
          error instanceof Error
            ? error.message
            : 'The carry log could not be saved.',
          'error',
        )
      }
    },
    [scheduleVaultBackup, showFeedback],
  )
  const setCarried = useCallback(
    (change: CarryChange, knifeName: string) => {
      queueRef.current = queueRef.current.then(() =>
        saveChange(change, knifeName),
      )
      return queueRef.current
    },
    [saveChange],
  )

  const value = useMemo<CarryContextValue>(
    () => ({ available: true, status, entries, today, setCarried }),
    [status, entries, today, setCarried],
  )
  return <CarryContext.Provider value={value}>{children}</CarryContext.Provider>
}

export function useCarry(): CarryContextValue {
  return useContext(CarryContext)
}

/** State and action behind every one-tap "Carry today" button. */
export function useCarryToday(
  knife: Pick<Knife, 'id' | 'name' | 'brand' | 'sold' | 'wishlistOnly'>,
) {
  const { available, status, entries, today, setCarried } = useCarry()
  const [pending, setPending] = useState(0)
  // The latest choice per day while saves are queued, so a quick second tap
  // undoes the first instead of repeating it.
  const queuedRef = useRef({ saves: 0, days: new Map<string, boolean>() })
  const days = useMemo(
    () =>
      new Set(
        entries
          .filter((entry) => entry.knifeId === knife.id)
          .map((entry) => entry.day),
      ),
    [entries, knife.id],
  )
  const saving = pending > 0
  const carrying = today !== null && days.has(today)

  async function setDay(day: string, carried: boolean) {
    const queued = queuedRef.current
    queued.saves += 1
    queued.days.set(day, carried)
    setPending((count) => count + 1)
    try {
      await setCarried(
        { knifeId: knife.id, day, carried },
        `${knife.brand} ${knife.name}`.trim(),
      )
    } finally {
      queued.saves -= 1
      if (queued.saves === 0) queued.days.clear()
      setPending((count) => count - 1)
    }
  }

  async function toggleDay(day: string) {
    await setDay(day, !(queuedRef.current.days.get(day) ?? days.has(day)))
  }

  return {
    available: available && canCarry(knife),
    /** Days this knife was carried, YYYY-MM-DD. */
    days,
    today,
    carrying,
    saving,
    // Stays enabled while saving: changes are queued, and a button that turns
    // off under the keyboard loses focus.
    disabled: status !== 'ready' || today === null,
    toggleDay,
    // The day on screen, so a tap just after midnight changes what it shows.
    toggle: async () => {
      if (today) await toggleDay(today)
    },
  }
}
