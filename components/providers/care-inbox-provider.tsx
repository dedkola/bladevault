'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { readJsonResponse } from '@/lib/api-response'
import {
  applyCareNotificationAction,
  getCareNotificationBox,
  isCareNotificationUnread,
  mergeCareNotificationChanges,
  type CareNotification,
  type CareNotificationAction,
  type CareNotificationBox,
} from '@/lib/care-notifications'
import { MAINTENANCE_UPDATED_EVENT } from '@/lib/maintenance-due'
import {
  applySystemMessageAction,
  getSystemMessageBox,
  isSystemMessageUnread,
  mergeSystemMessageChanges,
  SYSTEM_MESSAGES_REFRESH_EVENT,
  type SystemMessage,
  type SystemMessageAction,
  type SystemMessageBox,
} from '@/lib/system-messages'
import {
  applyPriceNotificationAction,
  getPriceNotificationBox,
  isPriceNotificationUnread,
  mergePriceNotificationUpdates,
  type PriceNotificationAction,
  type PriceNotificationBox,
  type PriceNotificationView,
} from '@/lib/price-monitor/notifications'
import { announcePriceDataUpdated } from '@/lib/market-status'
import { canCarry } from '@/lib/carry'
import { hasServerRuntime } from '@/lib/runtime-capabilities'
import {
  collectPopupCandidates,
  nextPopupQueue,
  selectNewPopups,
  type InboxPopupRef,
  type InboxPopupType,
} from '@/lib/inbox-popups'
import {
  normalizePopupNotificationSettings,
  SETTINGS_UPDATED_EVENT,
  type AppSettings,
  type PopupNotificationSettings,
} from '@/lib/settings-shared'
import { useCarryQuestionDay } from '@/lib/use-carry-question-day'
import type { MaintenanceEventInput } from '@/lib/data'
import type { CareTrack } from '@/lib/settings-shared'
import { useCare } from '@/components/providers/care-provider'
import { useCarry } from '@/components/providers/carry-provider'
import { useKnives } from '@/components/providers/knives-provider'
import { useAchievements } from '@/components/providers/achievements-provider'

/** A new Inbox message shown as a pop-up chip, with its current row. */
export type InboxPopup =
  | { key: string; type: 'care'; row: CareNotification }
  | { key: string; type: 'system'; row: SystemMessage }
  | { key: string; type: 'price'; row: PriceNotificationView }

type CareInboxContextValue = {
  /** False while care reminders are off; care messages hide themselves. */
  enabled: boolean
  /** True when there is anything to show: care, system or price messages. */
  visible: boolean
  /** False in the static web app, which has no price monitoring. */
  pricesAvailable: boolean
  isLoading: boolean
  notifications: readonly CareNotification[]
  /**
   * App events such as failed backups, independent of care reminders.
   * Includes achievement messages only while achievements are on.
   */
  systemMessages: readonly SystemMessage[]
  /** False while achievements are off: their messages and filter hide. */
  achievementsAvailable: boolean
  /** Price and stock changes found by price monitoring. */
  priceNotifications: readonly PriceNotificationView[]
  /** Clock used to decide which messages are snoozed; ticks every minute. */
  now: Date
  /** Unread care, system and price messages together. */
  unreadCount: number
  careUnreadCount: number
  /** Unread system messages other than achievements. */
  systemUnreadCount: number
  achievementUnreadCount: number
  priceUnreadCount: number
  counts: Record<CareNotificationBox, number>
  /** System messages other than achievements. */
  systemCounts: Record<SystemMessageBox, number>
  achievementCounts: Record<SystemMessageBox, number>
  priceCounts: Record<PriceNotificationBox, number>
  act: (action: CareNotificationAction) => Promise<void>
  actSystem: (action: SystemMessageAction) => Promise<void>
  actPrice: (action: PriceNotificationAction) => Promise<void>
  /** Mutes one store's notifications for a knife for `days` (0 unmutes). */
  muteSource: (knifeId: string, sourceId: number, days: number) => Promise<void>
  /**
   * Keeps the carry question of a day open while knives are being picked for
   * it; otherwise the first logged knife closes it.
   */
  startCarryAnswer: (day: string) => void
  /** Lets the question close, now that every knife is logged. */
  finishCarryAnswer: () => void
  /** Logs the care for today, which resolves the message on the next sync. */
  logCare: (knifeId: string, track: CareTrack) => Promise<void>
  /** New messages to pop up at the top right, newest first. */
  popups: readonly InboxPopup[]
  /** Closes one pop-up; the message stays unread in the Inbox. */
  dismissPopup: (key: string) => void
  clearPopups: () => void
}

const CareInboxContext = createContext<CareInboxContextValue | null>(null)

async function requestInbox(init: RequestInit): Promise<CareNotification[]> {
  const response = await fetch('/api/care-inbox', {
    cache: 'no-store',
    ...init,
    headers: { 'Content-Type': 'application/json', ...init.headers },
  })
  const data = await readJsonResponse<{
    notifications?: CareNotification[]
    error?: string
  }>(response)
  if (!response.ok || !Array.isArray(data.notifications)) {
    throw new Error(data.error || 'Could not update the care inbox')
  }
  return data.notifications
}

async function requestSystemMessages(
  init: RequestInit = {},
  path = '/api/system-messages',
): Promise<SystemMessage[]> {
  const response = await fetch(path, {
    cache: 'no-store',
    ...init,
    headers: { 'Content-Type': 'application/json', ...init.headers },
  })
  const data = await readJsonResponse<{
    messages?: SystemMessage[]
    error?: string
  }>(response)
  if (!response.ok || !Array.isArray(data.messages)) {
    throw new Error(data.error || 'Could not update the inbox')
  }
  return data.messages
}

async function requestPriceNotifications(
  init: RequestInit = {},
): Promise<PriceNotificationView[]> {
  const response = await fetch('/api/price-notifications', {
    cache: 'no-store',
    ...init,
    headers: { 'Content-Type': 'application/json', ...init.headers },
  })
  const data = await readJsonResponse<{
    notifications?: PriceNotificationView[]
    error?: string
  }>(response)
  if (!response.ok || !Array.isArray(data.notifications)) {
    throw new Error(data.error || 'Could not update price notifications')
  }
  return data.notifications
}

/** Price checks run in the background; poll while the window is visible. */
const PRICE_POLL_MS = 5 * 60_000
/** A carry question the vault was too busy to save is tried again. */
const CARRY_QUESTION_RETRY_MS = 60_000

export function CareInboxProvider({ children }: { children: React.ReactNode }) {
  const { reminders, statusById, isLoading: careLoading } = useCare()
  const enabled = reminders.enabled
  const [notifications, setNotifications] = useState<CareNotification[]>([])
  const [hasSynced, setHasSynced] = useState(false)
  const [now, setNow] = useState(() => new Date())
  const notificationsRef = useRef(notifications)
  const { cloudBackupJob, ownedKnives } = useKnives()
  const [systemMessages, setSystemMessages] = useState<SystemMessage[]>([])
  const systemMessagesRef = useRef(systemMessages)
  // Counts finished changes to system messages. A list requested before one
  // finished may miss it, so it is requested again.
  const systemWritesRef = useRef(0)
  const [pricesAvailable] = useState(hasServerRuntime)
  // The browser version has no system messages, so no Achievements tab.
  const achievementsAvailable =
    useAchievements().settings.enabled && pricesAvailable
  const [priceNotifications, setPriceNotifications] = useState<
    PriceNotificationView[]
  >([])
  const priceNotificationsRef = useRef(priceNotifications)
  // Pop-ups: settings, the types loaded at least once, and the queue.
  const [popupSettings, setPopupSettings] =
    useState<PopupNotificationSettings | null>(null)
  const [carryQuestion, setCarryQuestion] = useState<boolean | null>(null)
  // The day whose carry question is being answered right now.
  const [answeringDay, setAnsweringDay] = useState<string | null>(null)
  const [loadedTypes, setLoadedTypes] = useState<ReadonlySet<InboxPopupType>>(
    () => new Set(),
  )
  const [popupQueue, setPopupQueue] = useState<InboxPopupRef[]>([])
  const seenPopupsRef = useRef<ReadonlySet<string>>(new Set())
  const primedTypesRef = useRef<Set<InboxPopupType>>(new Set())
  const markLoaded = useCallback((type: InboxPopupType) => {
    setLoadedTypes((current) =>
      current.has(type) ? current : new Set(current).add(type),
    )
  }, [])

  useEffect(() => {
    notificationsRef.current = notifications
  }, [notifications])

  useEffect(() => {
    systemMessagesRef.current = systemMessages
  }, [systemMessages])

  useEffect(() => {
    priceNotificationsRef.current = priceNotifications
  }, [priceNotifications])

  // Price notifications come from background checks: reload on start, when
  // the window regains focus and every few minutes while it is visible.
  useEffect(() => {
    if (!pricesAvailable) return
    let cancelled = false
    const load = async () => {
      try {
        const next = await requestPriceNotifications()
        if (!cancelled) {
          setPriceNotifications(next)
          markLoaded('price')
        }
      } catch {
        // Keep the last list; the next focus or poll retries.
      }
    }
    void load()
    const onFocus = () => void load()
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load()
    }, PRICE_POLL_MS)
    window.addEventListener('focus', onFocus)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [pricesAvailable, markLoaded])

  // System messages come from the server's background work (backups), so
  // reload them on start, when a backup ends and when the window regains focus.
  const backupSettled = cloudBackupJob.status !== 'running'
  useEffect(() => {
    if (!backupSettled) return
    let cancelled = false
    const load = async () => {
      const writesBefore = systemWritesRef.current
      try {
        const next = await requestSystemMessages()
        if (cancelled) return
        if (systemWritesRef.current !== writesBefore) void load()
        else {
          setSystemMessages(next)
          markLoaded('system')
        }
      } catch {
        // Keep the last messages; the next focus or backup retries.
      }
    }
    void load()
    const onFocus = () => void load()
    window.addEventListener('focus', onFocus)
    window.addEventListener(SYSTEM_MESSAGES_REFRESH_EVENT, onFocus)
    return () => {
      cancelled = true
      window.removeEventListener('focus', onFocus)
      window.removeEventListener(SYSTEM_MESSAGES_REFRESH_EVENT, onFocus)
    }
  }, [backupSettled, cloudBackupJob.id, markLoaded])

  // Care status changes on load, after maintenance edits, settings changes and
  // at midnight; each change syncs the stored inbox on the server.
  useEffect(() => {
    if (careLoading || !enabled) return
    let cancelled = false
    const timer = window.setTimeout(async () => {
      try {
        const next = await requestInbox({ method: 'POST' })
        if (cancelled) return
        setNotifications(next)
        setNow(new Date())
        markLoaded('care')
      } catch {
        // Keep the last inbox; the next status change retries.
      } finally {
        if (!cancelled) setHasSynced(true)
      }
    }, 300)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [careLoading, enabled, statusById, markLoaded])

  // Pop-up and carry question settings come from the server once, then from
  // Settings saves.
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const response = await fetch('/api/settings', { cache: 'no-store' })
        const data = await readJsonResponse<{
          settings?: Partial<AppSettings>
        }>(response)
        if (!cancelled && response.ok) {
          setPopupSettings(
            normalizePopupNotificationSettings(
              data.settings?.popupNotifications,
            ),
          )
          setCarryQuestion(data.settings?.carryQuestion !== false)
        }
      } catch {
        // No pop-ups until a settings change or reload retries.
      }
    }
    const onSettings = (event: Event) => {
      const detail = (event as CustomEvent<Partial<AppSettings>>).detail
      if (detail?.popupNotifications) {
        setPopupSettings(
          normalizePopupNotificationSettings(detail.popupNotifications),
        )
      }
      if (typeof detail?.carryQuestion === 'boolean')
        setCarryQuestion(detail.carryQuestion)
    }
    void load()
    window.addEventListener(SETTINGS_UPDATED_EVENT, onSettings)
    return () => {
      cancelled = true
      window.removeEventListener(SETTINGS_UPDATED_EVENT, onSettings)
    }
  }, [])

  // New unread messages pop up. The first load of each type only marks what
  // is already there as seen, so the backlog never pops up on start; so do
  // arrivals while the window is hidden (desktop notifications cover those).
  useEffect(() => {
    if (!popupSettings) return
    const candidates = collectPopupCandidates({
      care: notifications,
      careEnabled: enabled,
      system: systemMessages,
      price: priceNotifications,
      now,
      answeringDay,
    })
    const hidden = document.visibilityState !== 'visible'
    const quiet = new Set<InboxPopupType>()
    for (const type of ['care', 'system', 'price'] as const) {
      if (hidden || !primedTypesRef.current.has(type)) quiet.add(type)
    }
    const { fresh, seen } = selectNewPopups(seenPopupsRef.current, candidates, {
      settings: popupSettings,
      quiet,
    })
    seenPopupsRef.current = seen
    for (const type of loadedTypes) primedTypesRef.current.add(type)
    setPopupQueue((queue) => {
      const next = nextPopupQueue(queue, fresh, candidates, popupSettings)
      // Keep the same array when nothing changed, so consumers don't re-render.
      return next.length === queue.length &&
        next.every((popup, index) => popup === queue[index])
        ? queue
        : next
    })
  }, [
    popupSettings,
    loadedTypes,
    enabled,
    notifications,
    systemMessages,
    priceNotifications,
    now,
    answeringDay,
  ])

  // The daily carry question. The server creates, closes and removes it, but
  // only this window knows the collector's day. It waits for the first load of
  // system messages: that load never pops up, and today's question should.
  // It also waits while the question is being answered, because the server
  // closes it once any knife is logged.
  const questionDay = useCarryQuestionDay()
  const carry = useCarry()
  const carriesKnives = ownedKnives.some(canCarry)
  const questionAnswered = carry.entries.some(({ day }) => day === questionDay)
  const [questionRetry, setQuestionRetry] = useState(0)
  const questionReady =
    pricesAvailable &&
    (answeringDay === null || answeringDay !== questionDay) &&
    carry.status === 'ready' &&
    popupSettings !== null &&
    // Switched off, the sync still removes an open question.
    (carryQuestion === false || (carryQuestion && carriesKnives)) &&
    loadedTypes.has('system')
  useEffect(() => {
    if (!questionReady || !questionDay) return
    let cancelled = false
    let retry: number | undefined
    const sync = async () => {
      const writesBefore = systemWritesRef.current
      try {
        let next = await requestSystemMessages(
          { method: 'POST', body: JSON.stringify({ day: questionDay }) },
          '/api/carry/question',
        )
        const overlapped = systemWritesRef.current !== writesBefore
        systemWritesRef.current += 1
        if (overlapped) next = await requestSystemMessages()
        if (!cancelled) setSystemMessages(next)
      } catch {
        if (cancelled) return
        retry = window.setTimeout(
          () => setQuestionRetry((count) => count + 1),
          CARRY_QUESTION_RETRY_MS,
        )
      }
    }
    void sync()
    return () => {
      cancelled = true
      window.clearTimeout(retry)
    }
  }, [
    questionReady,
    questionDay,
    questionAnswered,
    carryQuestion,
    questionRetry,
  ])

  const finishCarryAnswer = useCallback(() => setAnsweringDay(null), [])

  const dismissPopup = useCallback((key: string) => {
    setPopupQueue((queue) => queue.filter((popup) => popup.key !== key))
  }, [])

  const clearPopups = useCallback(() => setPopupQueue([]), [])

  // Snoozed messages come back on their own; a minute tick is precise enough.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const act = useCallback(async (action: CareNotificationAction) => {
    const at = new Date()
    const previous = notificationsRef.current
    setNotifications(
      mergeCareNotificationChanges(
        previous,
        {
          create: [],
          update: applyCareNotificationAction(previous, action, at),
          deleteIds: [],
        },
        new Set(previous.map((row) => row.knifeId)),
      ),
    )
    setNow(at)
    try {
      setNotifications(
        await requestInbox({ method: 'PATCH', body: JSON.stringify(action) }),
      )
    } catch (error) {
      setNotifications(previous)
      throw error
    }
  }, [])

  const actSystem = useCallback(async (action: SystemMessageAction) => {
    const previous = systemMessagesRef.current
    const writesBefore = systemWritesRef.current
    setSystemMessages(
      mergeSystemMessageChanges(previous, {
        create: [],
        update: applySystemMessageAction(previous, action, new Date()),
        deleteIds: [],
      }),
    )
    try {
      const next = await requestSystemMessages({
        method: 'PATCH',
        body: JSON.stringify(action),
      })
      const overlapped = systemWritesRef.current !== writesBefore
      systemWritesRef.current += 1
      setSystemMessages(overlapped ? await requestSystemMessages() : next)
      // An answered AI question may have set a target or started a watch.
      if (action.action === 'answer') announcePriceDataUpdated()
    } catch (error) {
      setSystemMessages(previous)
      // A question that no longer applies is closed on the server, and the
      // list from before may miss a change that finished meanwhile.
      if (
        action.action === 'answer' ||
        systemWritesRef.current !== writesBefore
      )
        requestSystemMessages()
          .then(setSystemMessages)
          .catch(() => {})
      throw error
    }
  }, [])

  const actPrice = useCallback(async (action: PriceNotificationAction) => {
    const previous = priceNotificationsRef.current
    const at = new Date()
    setPriceNotifications(
      mergePriceNotificationUpdates(
        previous,
        applyPriceNotificationAction(previous, action, at),
      ),
    )
    setNow(at)
    try {
      setPriceNotifications(
        await requestPriceNotifications({
          method: 'PATCH',
          body: JSON.stringify(action),
        }),
      )
    } catch (error) {
      setPriceNotifications(previous)
      throw error
    }
  }, [])

  const muteSource = useCallback(
    async (knifeId: string, sourceId: number, days: number) => {
      const response = await fetch(
        `/api/knives/${encodeURIComponent(knifeId)}/price-watch`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ update: [{ id: sourceId, muteDays: days }] }),
        },
      )
      if (!response.ok) {
        const data = await readJsonResponse<{ error?: string }>(response)
        throw new Error(data.error || 'Could not mute the store')
      }
      // The rows show the mute; reload them with their new context.
      setPriceNotifications(await requestPriceNotifications())
    },
    [],
  )

  const logCare = useCallback(async (knifeId: string, track: CareTrack) => {
    const input: MaintenanceEventInput = {
      type: track,
      occurredAt: new Date().toISOString(),
      notes: '',
    }
    const response = await fetch(
      `/api/knives/${encodeURIComponent(knifeId)}/maintenance`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
    )
    if (!response.ok) {
      const data = await readJsonResponse<{ error?: string }>(response)
      throw new Error(data.error || 'Could not log the care')
    }
    // Care status refreshes, which syncs the inbox and resolves the message.
    window.dispatchEvent(new Event(MAINTENANCE_UPDATED_EVENT))
  }, [])

  const value = useMemo<CareInboxContextValue>(() => {
    const counts: Record<CareNotificationBox, number> = {
      open: 0,
      snoozed: 0,
      done: 0,
    }
    let careUnreadCount = 0
    for (const row of notifications) {
      counts[getCareNotificationBox(row, now)] += 1
      if (isCareNotificationUnread(row, now)) careUnreadCount += 1
    }
    const shownSystemMessages = achievementsAvailable
      ? systemMessages
      : systemMessages.filter((row) => row.kind !== 'achievement')
    const systemCounts: Record<SystemMessageBox, number> = { open: 0, done: 0 }
    const achievementCounts: Record<SystemMessageBox, number> = {
      open: 0,
      done: 0,
    }
    let systemUnreadCount = 0
    let achievementUnreadCount = 0
    for (const row of shownSystemMessages) {
      const achievement = row.kind === 'achievement'
      ;(achievement ? achievementCounts : systemCounts)[
        getSystemMessageBox(row)
      ] += 1
      if (isSystemMessageUnread(row)) {
        if (achievement) achievementUnreadCount += 1
        else systemUnreadCount += 1
      }
    }
    const priceCounts: Record<PriceNotificationBox, number> = {
      open: 0,
      snoozed: 0,
      done: 0,
    }
    let priceUnreadCount = 0
    for (const row of priceNotifications) {
      priceCounts[getPriceNotificationBox(row, now)] += 1
      if (isPriceNotificationUnread(row, now)) priceUnreadCount += 1
    }
    if (!enabled) careUnreadCount = 0
    const careById = new Map(notifications.map((row) => [row.id, row]))
    const systemById = new Map(shownSystemMessages.map((row) => [row.id, row]))
    const priceById = new Map(priceNotifications.map((row) => [row.id, row]))
    const popups = popupQueue.flatMap<InboxPopup>((popup) => {
      if (popup.type === 'care') {
        const row = careById.get(popup.id)
        return row ? [{ key: popup.key, type: 'care', row }] : []
      }
      if (popup.type === 'system') {
        const row = systemById.get(popup.id)
        return row ? [{ key: popup.key, type: 'system', row }] : []
      }
      const row = priceById.get(popup.id)
      return row ? [{ key: popup.key, type: 'price', row }] : []
    })
    return {
      enabled,
      visible:
        enabled ||
        shownSystemMessages.length > 0 ||
        priceNotifications.length > 0,
      pricesAvailable,
      isLoading: enabled && !hasSynced,
      notifications,
      systemMessages: shownSystemMessages,
      achievementsAvailable,
      priceNotifications,
      now,
      unreadCount:
        careUnreadCount +
        systemUnreadCount +
        achievementUnreadCount +
        priceUnreadCount,
      careUnreadCount,
      systemUnreadCount,
      achievementUnreadCount,
      priceUnreadCount,
      counts,
      systemCounts,
      achievementCounts,
      priceCounts,
      act,
      actSystem,
      actPrice,
      muteSource,
      startCarryAnswer: setAnsweringDay,
      finishCarryAnswer,
      logCare,
      popups,
      dismissPopup,
      clearPopups,
    }
  }, [
    enabled,
    hasSynced,
    notifications,
    systemMessages,
    achievementsAvailable,
    priceNotifications,
    pricesAvailable,
    now,
    act,
    actSystem,
    actPrice,
    muteSource,
    finishCarryAnswer,
    logCare,
    popupQueue,
    dismissPopup,
    clearPopups,
  ])

  return (
    <CareInboxContext.Provider value={value}>
      {children}
    </CareInboxContext.Provider>
  )
}

const DISABLED_INBOX: CareInboxContextValue = {
  enabled: false,
  visible: false,
  pricesAvailable: false,
  isLoading: false,
  notifications: [],
  systemMessages: [],
  achievementsAvailable: false,
  priceNotifications: [],
  now: new Date(0),
  unreadCount: 0,
  careUnreadCount: 0,
  systemUnreadCount: 0,
  achievementUnreadCount: 0,
  priceUnreadCount: 0,
  counts: { open: 0, snoozed: 0, done: 0 },
  systemCounts: { open: 0, done: 0 },
  achievementCounts: { open: 0, done: 0 },
  priceCounts: { open: 0, snoozed: 0, done: 0 },
  act: async () => {
    throw new Error('The care inbox is unavailable here.')
  },
  actSystem: async () => {
    throw new Error('The inbox is unavailable here.')
  },
  actPrice: async () => {
    throw new Error('The inbox is unavailable here.')
  },
  muteSource: async () => {
    throw new Error('The inbox is unavailable here.')
  },
  logCare: async () => {
    throw new Error('The care inbox is unavailable here.')
  },
  startCarryAnswer: () => {},
  finishCarryAnswer: () => {},
  popups: [],
  dismissPopup: () => {},
  clearPopups: () => {},
}

export function useCareInbox(): CareInboxContextValue {
  return useContext(CareInboxContext) ?? DISABLED_INBOX
}
