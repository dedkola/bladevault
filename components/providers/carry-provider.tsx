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
import {
  canCarry,
  formatCarryDay,
  joinNames,
  type CarryChange,
  type CarryEntry,
} from '@/lib/carry'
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
  /**
   * Logs or removes days of one knife, reports the result to the user once and
   * returns the days that were saved.
   */
  setCarriedDays: (
    change: CarryDaysChange,
    knifeName: string,
  ) => Promise<string[]>
  /** Logs or removes several knives on one day, reported as one change. */
  setCarriedKnives: (
    day: string,
    knives: readonly CarriedKnife[],
    carried: boolean,
  ) => Promise<void>
}

type CarriedKnife = Pick<Knife, 'id' | 'name' | 'brand'>
type CarryDaysChange = Omit<CarryChange, 'day'> & { days: readonly string[] }

const CarryContext = createContext<CarryContextValue>({
  available: false,
  status: 'loading',
  entries: [],
  today: null,
  setCarriedDays: async () => {
    throw new Error('The carry log is unavailable here.')
  },
  setCarriedKnives: async () => {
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

function describeSaved(
  knifeName: string,
  days: readonly string[],
  carried: boolean,
): string {
  if (days.length > 1)
    return carried
      ? `Logged ${knifeName} as carried on ${days.length} days`
      : `Removed ${days.length} days of ${knifeName} from the carry log`
  const isToday = days[0] === currentDay()
  return carried
    ? `Logged ${knifeName} as carried ${isToday ? 'today' : `on ${formatCarryDay(days[0])}`}`
    : `Removed ${knifeName} from the carry log ${isToday ? 'for today' : `on ${formatCarryDay(days[0])}`}`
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
  const queueRef = useRef<Promise<unknown>>(Promise.resolve())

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

  const saveChanges = useCallback(
    async (
      changes: readonly CarryChange[],
      describe: (saved: readonly CarryChange[]) => string,
    ): Promise<CarryChange[]> => {
      const saved: CarryChange[] = []
      try {
        for (const change of changes) {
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
          saved.push(change)
        }
        if (saved.length) showFeedback(describe(saved))
      } catch (error) {
        const reason =
          error instanceof Error
            ? error.message
            : 'The carry log could not be saved.'
        const unit = changes[0].day === changes.at(-1)?.day ? 'knives' : 'days'
        showFeedback(
          saved.length
            ? `${reason} Only ${saved.length} of ${changes.length} ${unit} were saved.`
            : reason,
          'error',
        )
      }
      if (saved.length) scheduleVaultBackup()
      return saved
    },
    [scheduleVaultBackup, showFeedback],
  )
  const enqueue = useCallback(
    (...args: Parameters<typeof saveChanges>) => {
      const result = queueRef.current.then(() => saveChanges(...args))
      queueRef.current = result
      return result
    },
    [saveChanges],
  )
  const setCarriedDays = useCallback(
    async (
      { knifeId, days, carried }: CarryDaysChange,
      knifeName: string,
    ): Promise<string[]> => {
      const saved = await enqueue(
        days.map((day) => ({ knifeId, day, carried })),
        (changes) =>
          describeSaved(
            knifeName,
            changes.map(({ day }) => day),
            carried,
          ),
      )
      return saved.map(({ day }) => day)
    },
    [enqueue],
  )
  const setCarriedKnives = useCallback(
    async (day: string, knives: readonly CarriedKnife[], carried: boolean) => {
      await enqueue(
        knives.map(({ id }) => ({ knifeId: id, day, carried })),
        () =>
          describeSaved(
            joinNames(
              knives.map(
                ({ brand, name }) =>
                  `${brand} ${name}`.trim() || 'Untitled knife',
              ),
            ),
            [day],
            carried,
          ),
      )
    },
    [enqueue],
  )

  const value = useMemo<CarryContextValue>(
    () => ({
      available: true,
      status,
      entries,
      today,
      setCarriedDays,
      setCarriedKnives,
    }),
    [status, entries, today, setCarriedDays, setCarriedKnives],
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
  const { available, status, entries, today, setCarriedDays } = useCarry()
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
      await setCarriedDays(
        { knifeId: knife.id, days: [day], carried },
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

/**
 * One day of the log for a knife picker. A tap shows at once, while the
 * changes are still being saved in their order.
 */
export function useCarryDay(day: string) {
  const { status, entries, setCarriedKnives } = useCarry()
  const [pending, setPending] = useState<
    readonly { ids: readonly string[]; carried: boolean }[]
  >([])
  const carried = useMemo(() => {
    const ids = new Set(
      entries
        .filter((entry) => entry.day === day)
        .map(({ knifeId }) => knifeId),
    )
    for (const change of pending)
      for (const id of change.ids)
        if (change.carried) ids.add(id)
        else ids.delete(id)
    return ids
  }, [entries, day, pending])

  async function setKnives(knives: readonly CarriedKnife[], add: boolean) {
    const changed = knives.filter(({ id }) => carried.has(id) !== add)
    if (!changed.length) return
    const change = { ids: changed.map(({ id }) => id), carried: add }
    setPending((list) => [...list, change])
    try {
      await setCarriedKnives(day, changed, add)
    } finally {
      setPending((list) => list.filter((item) => item !== change))
    }
  }

  return {
    /** Ids of the knives carried on this day. */
    carried: carried as ReadonlySet<string>,
    disabled: status !== 'ready',
    setKnives,
  }
}
