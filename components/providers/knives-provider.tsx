'use client'

import { isScreenshotDraft } from '@/lib/webpage-screenshot-shared'
import { COMPARISONS_REFRESH_EVENT } from '@/lib/comparisons'
import {
  collectionKnives,
  ownedKnives,
  wishlistOnlyKnives,
} from '@/lib/ownership'
import { WISHLIST_REFRESH_EVENT } from '@/lib/wishlist'
import { AlertCircle, CheckCircle2 } from 'lucide-react'
import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  hydrateKnifeListItem,
  Knife,
  KnifeDraft,
  type KnifeListItem,
  KnifeUpdates,
} from '@/lib/data'
import type { BulkEditFieldKey } from '@/lib/bulk-edit'
import { clearLegacyCloudAuthState } from '@/lib/cloud-backup'
import { getApiErrorMessage, readJsonResponse } from '@/lib/api-response'
import {
  type CollectionDisplay,
  normalizeCollectionDisplay,
  type CardField,
  type CustomField,
  DEFAULT_SETTINGS,
  normalizeCardFields,
  normalizeThemeStyle,
  applyThemeStyleToElement,
  normalizeTimeFormat,
  normalizeDimensionUnit,
  normalizeCollectionCurrency,
  SETTINGS_UPDATED_EVENT,
  applyThemeModeToElement,
  type AppTheme,
  type ThemeStyle,
  type TimeFormat,
  type DimensionUnit,
  type CollectionCurrency,
} from '@/lib/settings-shared'
import {
  getCloudBackupJob,
  getCloudConnected,
  startCloudBackupArchive,
} from '@/lib/cloud-backup-client'
import {
  CLOUD_CONNECTION_EVENT,
  IDLE_CLOUD_BACKUP_JOB,
  type CloudBackupJobState,
  type CloudBackupProviderId,
  type CloudConnectionEventDetail,
} from '@/lib/cloud-backup-shared'
import {
  getVaultClientState,
  INITIAL_VAULT_CLIENT_STATE,
  subscribeVaultClientState,
  VAULT_EXTERNAL_CHANGE_EVENT,
} from '@/lib/vault-client-state'
import { MAINTENANCE_UPDATED_EVENT } from '@/lib/maintenance-due'

type KnivesContextValue = {
  collectionDisplay: CollectionDisplay
  updateCollectionDisplay: (patch: Partial<CollectionDisplay>) => Promise<void>
  /**
   * Every knife in the vault, planned purchases included: use it to look a
   * knife up by id (detail, Wishlist, Price Drops, compare, search).
   */
  knives: Knife[]
  /** Knives the collector owns: counts, Insights, care, achievements. */
  ownedKnives: Knife[]
  /**
   * Knives the Collection list shows: owned ones, plus wishlist-only ones
   * when "Show wishlist items in Collection" is on.
   */
  collectionKnives: Knife[]
  /** Planned purchases (wishlist-only knives). */
  wishlistOnlyKnives: Knife[]
  /** Moves a wishlist-only knife into the collection. */
  markKnifeBought: (
    id: string,
    input?: { purchasedAt?: string; price?: string },
  ) => Promise<Knife>
  refreshVault: () => Promise<void>
  addKnife: (draft: KnifeDraft) => Promise<Knife>
  updateKnife: (id: string, updates: KnifeUpdates) => Promise<Knife>
  /** Replaces a knife the server already saved (e.g. after a note added photos). */
  syncKnife: (knife: Knife) => void
  bulkUpdateKnives: (
    ids: string[],
    field: BulkEditFieldKey,
    value: string,
    expectedUpdatedAt?: Record<string, string>,
  ) => Promise<Knife[]>
  bulkPinKnives: (ids: string[], pinned: boolean) => Promise<Knife[]>
  deleteKnife: (id: string) => Promise<void>
  isLoading: boolean
  compareIds: string[]
  addToCompare: (id: string) => Promise<void>
  addManyToCompare: (ids: string[]) => Promise<void>
  removeFromCompare: (id: string) => Promise<void>
  clearCompare: () => Promise<void>
  isAutoBackupActive: boolean
  pinnedItemsFirst: boolean
  themeStyle: ThemeStyle
  timeFormat: TimeFormat
  dimensionUnit: DimensionUnit
  /** Currency the collection's own prices are shown in; never converted. */
  collectionCurrency: CollectionCurrency
  cardFields: CardField[]
  pinnedCardFields: CardField[]
  customFieldDefinitions: CustomField[]
  showFeedback: (message: string, tone?: FeedbackTone) => void
  scheduleVaultBackup: () => void
  cloudBackupJob: CloudBackupJobState
  // Backs up to every connected cloud, or only to `provider`.
  startVaultBackup: (provider?: CloudBackupProviderId) => Promise<void>
}

type FeedbackTone = 'success' | 'error'

const KnivesContext = createContext<KnivesContextValue | null>(null)
const AUTO_BACKUP_DEBOUNCE_MS = 30_000
const FEEDBACK_DURATION_MS = 3200
const VAULT_CHANGE_CHECK_INTERVAL_MS = 5_000

function toImageUrls(draft: KnifeDraft): string[] {
  return draft.images.filter(
    (src): src is string =>
      typeof src === 'string' &&
      (src.startsWith('http') ||
        src.startsWith('data:image') ||
        isScreenshotDraft(src)),
  )
}

export function KnivesProvider({
  children,
  initialThemeStyle = DEFAULT_SETTINGS.themeStyle,
}: {
  children: React.ReactNode
  initialThemeStyle?: ThemeStyle
}) {
  const { readOnly: isVaultReadOnly } = useSyncExternalStore(
    subscribeVaultClientState,
    getVaultClientState,
    () => INITIAL_VAULT_CLIENT_STATE,
  )
  const [knives, setKnives] = useState<Knife[]>([])
  const [compareIds, setCompareIds] = useState<string[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [cloudBackupJob, setCloudBackupJob] = useState(IDLE_CLOUD_BACKUP_JOB)
  const [feedback, setFeedback] = useState<{
    id: number
    message: string
    tone: FeedbackTone
  } | null>(null)
  const [isCloudConnected, setIsCloudConnected] = useState(false)
  const [isDriveAutoBackupEnabled, setIsDriveAutoBackupEnabled] = useState(
    DEFAULT_SETTINGS.driveAutoBackupEnabled,
  )
  const isAutoBackupConfigured = isCloudConnected && isDriveAutoBackupEnabled
  const [pinnedItemsFirst, setPinnedItemsFirst] = useState(
    DEFAULT_SETTINGS.pinnedItemsFirst,
  )
  const [collectionDisplay, setCollectionDisplay] = useState(
    DEFAULT_SETTINGS.collectionDisplay,
  )
  const collectionDisplayRef = useRef(collectionDisplay)
  const displaySaveRef = useRef<Promise<void>>(Promise.resolve())
  const [themeStyle, setThemeStyle] = useState<ThemeStyle>(initialThemeStyle)
  const [timeFormat, setTimeFormat] = useState<TimeFormat>(
    DEFAULT_SETTINGS.timeFormat,
  )
  const [dimensionUnit, setDimensionUnit] = useState<DimensionUnit>(
    DEFAULT_SETTINGS.dimensionUnit,
  )
  const [collectionCurrency, setCollectionCurrency] =
    useState<CollectionCurrency>(DEFAULT_SETTINGS.collectionCurrency)
  const [cardFields, setCardFields] = useState<CardField[]>(
    DEFAULT_SETTINGS.cardFields,
  )
  const [pinnedCardFields, setPinnedCardFields] = useState<CardField[]>(
    DEFAULT_SETTINGS.pinnedCardFields,
  )
  const [customFieldDefinitions, setCustomFieldDefinitions] = useState<
    CustomField[]
  >(DEFAULT_SETTINGS.customFields)
  const backupInFlightRef = useRef(false)
  const cloudBackupJobRef = useRef(IDLE_CLOUD_BACKUP_JOB)
  const pendingBackupRef = useRef(false)
  const scheduledBackupTimerRef = useRef<number | null>(null)
  const scheduledBackupIdleRef = useRef<number | null>(null)
  const autoBackupAllowedRef = useRef(false)
  const scheduleAutoBackupRef = useRef<() => void>(() => {})
  const refreshCloudConnectionRef = useRef<() => void>(() => {})

  useEffect(() => {
    let cancelled = false

    const syncCollectionSettings = async () => {
      try {
        const response = await fetch('/api/settings', { cache: 'no-store' })
        const data = await readJsonResponse<{
          error?: string
          settings?: {
            collectionDisplay?: CollectionDisplay
            theme?: AppTheme
            themeStyle?: ThemeStyle
            driveAutoBackupEnabled?: boolean
            pinnedItemsFirst?: boolean
            timeFormat?: TimeFormat
            dimensionUnit?: DimensionUnit
            collectionCurrency?: CollectionCurrency
            cardFields?: CardField[]
            pinnedCardFields?: CardField[]
            customFields?: CustomField[]
          }
        }>(response)
        if (!response.ok) {
          throw new Error(getApiErrorMessage(data, 'Failed to load settings'))
        }

        if (!cancelled) {
          applyThemeModeToElement(
            document.documentElement,
            data.settings?.theme === 'dark' ? 'dark' : 'light',
          )
          const nextThemeStyle = normalizeThemeStyle(data.settings?.themeStyle)
          applyThemeStyleToElement(document.documentElement, nextThemeStyle)
          setThemeStyle(nextThemeStyle)
          const display = normalizeCollectionDisplay(
            data.settings?.collectionDisplay,
          )
          collectionDisplayRef.current = display
          setCollectionDisplay(display)
          setIsDriveAutoBackupEnabled(
            Boolean(data.settings?.driveAutoBackupEnabled),
          )
          setPinnedItemsFirst(Boolean(data.settings?.pinnedItemsFirst))
          setTimeFormat(normalizeTimeFormat(data.settings?.timeFormat))
          setDimensionUnit(normalizeDimensionUnit(data.settings?.dimensionUnit))
          setCollectionCurrency(
            normalizeCollectionCurrency(data.settings?.collectionCurrency),
          )
          setCardFields(normalizeCardFields(data.settings?.cardFields))
          setPinnedCardFields(
            normalizeCardFields(
              data.settings?.pinnedCardFields,
              DEFAULT_SETTINGS.pinnedCardFields,
            ),
          )
          setCustomFieldDefinitions(
            Array.isArray(data.settings?.customFields)
              ? data.settings.customFields
              : DEFAULT_SETTINGS.customFields,
          )
        }
      } catch {
        if (!cancelled) {
          setIsDriveAutoBackupEnabled(DEFAULT_SETTINGS.driveAutoBackupEnabled)
          setPinnedItemsFirst(DEFAULT_SETTINGS.pinnedItemsFirst)
          setTimeFormat(DEFAULT_SETTINGS.timeFormat)
          setDimensionUnit(DEFAULT_SETTINGS.dimensionUnit)
          setCollectionCurrency(DEFAULT_SETTINGS.collectionCurrency)
          setCardFields(DEFAULT_SETTINGS.cardFields)
          setPinnedCardFields(DEFAULT_SETTINGS.pinnedCardFields)
          setCustomFieldDefinitions(DEFAULT_SETTINGS.customFields)
        }
      }
    }

    const onSettingsUpdated = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          theme?: AppTheme
          themeStyle?: ThemeStyle
          driveAutoBackupEnabled?: boolean
          pinnedItemsFirst?: boolean
          timeFormat?: TimeFormat
          dimensionUnit?: DimensionUnit
          collectionCurrency?: CollectionCurrency
          cardFields?: CardField[]
          pinnedCardFields?: CardField[]
          customFields?: CustomField[]
        }>
      ).detail
      let didUpdate = false

      if (detail?.theme) {
        applyThemeModeToElement(document.documentElement, detail.theme)
        didUpdate = true
      }

      if (detail?.themeStyle) {
        const nextThemeStyle = normalizeThemeStyle(detail.themeStyle)
        applyThemeStyleToElement(document.documentElement, nextThemeStyle)
        setThemeStyle(nextThemeStyle)
        didUpdate = true
      }

      if (typeof detail?.driveAutoBackupEnabled === 'boolean') {
        setIsDriveAutoBackupEnabled(detail.driveAutoBackupEnabled)
        didUpdate = true
      }

      if (typeof detail?.pinnedItemsFirst === 'boolean') {
        setPinnedItemsFirst(detail.pinnedItemsFirst)
        didUpdate = true
      }

      if (detail?.timeFormat !== undefined) {
        setTimeFormat(normalizeTimeFormat(detail.timeFormat))
        didUpdate = true
      }

      if (detail?.dimensionUnit !== undefined) {
        setDimensionUnit(normalizeDimensionUnit(detail.dimensionUnit))
        didUpdate = true
      }

      if (detail?.collectionCurrency !== undefined) {
        setCollectionCurrency(
          normalizeCollectionCurrency(detail.collectionCurrency),
        )
        didUpdate = true
      }

      if (Array.isArray(detail?.cardFields)) {
        setCardFields(normalizeCardFields(detail.cardFields))
        didUpdate = true
      }

      if (Array.isArray(detail?.pinnedCardFields)) {
        setPinnedCardFields(
          normalizeCardFields(
            detail.pinnedCardFields,
            DEFAULT_SETTINGS.pinnedCardFields,
          ),
        )
        didUpdate = true
      }

      if (Array.isArray(detail?.customFields)) {
        setCustomFieldDefinitions(detail.customFields)
        didUpdate = true
      }

      if (!didUpdate) void syncCollectionSettings()
    }

    void syncCollectionSettings()
    window.addEventListener(
      SETTINGS_UPDATED_EVENT,
      onSettingsUpdated as EventListener,
    )

    return () => {
      cancelled = true
      window.removeEventListener(
        SETTINGS_UPDATED_EVENT,
        onSettingsUpdated as EventListener,
      )
    }
  }, [])

  useEffect(() => {
    clearLegacyCloudAuthState()
  }, [])

  // The cloud sign-in (Google Drive or Dropbox) lives on the local server.
  // Settings announces connects and disconnects; a failed backup re-reads the
  // connection because the provider may have revoked access.
  useEffect(() => {
    let cancelled = false
    let requestVersion = 0
    const refreshCloudConnection = () => {
      const version = ++requestVersion
      getCloudConnected()
        .then((connected) => {
          if (!cancelled && version === requestVersion)
            setIsCloudConnected(connected)
        })
        .catch(() => {
          // Keep the last known connection; the next check retries.
        })
    }
    const onCloudConnection = (event: Event) => {
      const detail = (event as CustomEvent<CloudConnectionEventDetail>).detail
      if (typeof detail?.connected !== 'boolean') return
      // Disconnecting one cloud can leave the other connected, so ask the
      // server rather than trusting the event.
      if (!detail.connected) {
        refreshCloudConnection()
        return
      }
      requestVersion += 1
      setIsCloudConnected(true)
    }

    refreshCloudConnectionRef.current = refreshCloudConnection
    refreshCloudConnection()
    window.addEventListener(CLOUD_CONNECTION_EVENT, onCloudConnection)
    return () => {
      cancelled = true
      refreshCloudConnectionRef.current = () => {}
      window.removeEventListener(CLOUD_CONNECTION_EVENT, onCloudConnection)
    }
  }, [])

  const showFeedback = useCallback(
    (message: string, tone: FeedbackTone = 'success') => {
      startTransition(() => {
        setFeedback({
          id: Date.now(),
          message,
          tone,
        })
      })
    },
    [],
  )

  const backupRequestRef = useRef(false)
  const backupRequestVersionRef = useRef(0)

  const clearScheduledBackup = useCallback(() => {
    if (scheduledBackupTimerRef.current !== null) {
      window.clearTimeout(scheduledBackupTimerRef.current)
      scheduledBackupTimerRef.current = null
    }
    if (scheduledBackupIdleRef.current !== null) {
      window.cancelIdleCallback(scheduledBackupIdleRef.current)
      scheduledBackupIdleRef.current = null
    }
  }, [])

  const applyBackupJob = useCallback((job: CloudBackupJobState) => {
    const previous = cloudBackupJobRef.current
    cloudBackupJobRef.current = job
    backupInFlightRef.current = job.status === 'running'
    startTransition(() => {
      setCloudBackupJob((current) =>
        current.id === job.id &&
        current.status === job.status &&
        current.phase === job.phase &&
        current.message === job.message &&
        current.provider === job.provider &&
        current.results.length === job.results.length
          ? current
          : job,
      )
    })

    if (previous.status === 'running' && job.status !== 'running') {
      if (job.status === 'error') {
        refreshCloudConnectionRef.current()
      }
      if (
        pendingBackupRef.current &&
        autoBackupAllowedRef.current &&
        !getVaultClientState().readOnly
      ) {
        pendingBackupRef.current = false
        scheduleAutoBackupRef.current()
      }
    }
  }, [])

  const startVaultBackup = useCallback(
    async (provider?: CloudBackupProviderId) => {
      if (getVaultClientState().readOnly) return
      if (backupInFlightRef.current || backupRequestRef.current) return

      // A backup to one cloud leaves a scheduled backup to every cloud in
      // place, so the other cloud still gets the latest edits.
      if (!provider) {
        clearScheduledBackup()
        pendingBackupRef.current = false
      }
      backupRequestRef.current = true
      backupRequestVersionRef.current += 1
      applyBackupJob({
        ...IDLE_CLOUD_BACKUP_JOB,
        status: 'running',
        phase: 'preparing',
        provider: provider ?? null,
        providers: provider ? [provider] : [],
      })

      try {
        const { job, started } = await startCloudBackupArchive(provider)
        // Another window may already be archiving an older snapshot. Preserve a
        // follow-up so the edits that prompted this request are also backed up.
        if (!started && autoBackupAllowedRef.current) {
          pendingBackupRef.current = true
        }
        applyBackupJob(job)
      } catch (error) {
        applyBackupJob({
          ...IDLE_CLOUD_BACKUP_JOB,
          status: 'error',
          provider: provider ?? null,
          providers: provider ? [provider] : [],
          message:
            error instanceof Error ? error.message : 'Could not start backup.',
        })
      } finally {
        backupRequestRef.current = false
      }
    },
    [applyBackupJob, clearScheduledBackup],
  )

  const runAutoBackup = useCallback(() => {
    if (getVaultClientState().readOnly) return
    if (!autoBackupAllowedRef.current) return
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      pendingBackupRef.current = true
      return
    }
    if (backupInFlightRef.current || backupRequestRef.current) {
      pendingBackupRef.current = true
      return
    }
    void startVaultBackup()
  }, [startVaultBackup])

  const scheduleAutoBackup = useCallback(() => {
    clearScheduledBackup()
    if (getVaultClientState().readOnly) {
      pendingBackupRef.current = false
      return
    }
    scheduledBackupTimerRef.current = window.setTimeout(() => {
      scheduledBackupTimerRef.current = null
      // Wait for a browser idle slot before starting non-urgent automatic work.
      if (typeof window.requestIdleCallback === 'function') {
        scheduledBackupIdleRef.current = window.requestIdleCallback(
          () => {
            scheduledBackupIdleRef.current = null
            runAutoBackup()
          },
          { timeout: 10_000 },
        )
      } else {
        runAutoBackup()
      }
    }, AUTO_BACKUP_DEBOUNCE_MS)
  }, [clearScheduledBackup, runAutoBackup])

  useEffect(() => {
    scheduleAutoBackupRef.current = scheduleAutoBackup
  }, [scheduleAutoBackup])

  useEffect(() => {
    autoBackupAllowedRef.current = isAutoBackupConfigured && !isVaultReadOnly
    if (autoBackupAllowedRef.current) return
    clearScheduledBackup()
    pendingBackupRef.current = false
  }, [clearScheduledBackup, isAutoBackupConfigured, isVaultReadOnly])

  useEffect(() => clearScheduledBackup, [clearScheduledBackup])

  useEffect(() => {
    const onOnline = () => {
      if (autoBackupAllowedRef.current && pendingBackupRef.current) {
        scheduleAutoBackupRef.current()
      }
    }
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [])

  useEffect(() => {
    if (!isCloudConnected && cloudBackupJob.status !== 'running') return
    let cancelled = false
    let timer: number | undefined

    const refreshBackupJob = async () => {
      if (backupRequestRef.current) return
      const requestVersion = backupRequestVersionRef.current
      try {
        const job = await getCloudBackupJob()
        if (!cancelled && requestVersion === backupRequestVersionRef.current) {
          applyBackupJob(job)
        }
      } catch {
        // A temporary connection failure does not cancel the server's upload.
      }
    }
    const poll = async () => {
      await refreshBackupJob()
      if (!cancelled && cloudBackupJobRef.current.status === 'running') {
        timer = window.setTimeout(() => void poll(), 5_000)
      }
    }
    const onFocus = () => void refreshBackupJob()

    void poll()
    window.addEventListener('focus', onFocus)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [applyBackupJob, cloudBackupJob.status, isCloudConnected])

  const scheduleVaultBackup = useCallback(() => {
    if (isAutoBackupConfigured) {
      scheduleAutoBackup()
    }
  }, [isAutoBackupConfigured, scheduleAutoBackup])

  useEffect(() => {
    let cancelled = false

    async function load() {
      try {
        const [knivesResponse, compareResponse] = await Promise.all([
          fetch('/api/knives'),
          fetch('/api/compare'),
        ])
        const knivesData = (await knivesResponse.json()) as {
          knives?: KnifeListItem[]
        }
        const compareData = await compareResponse.json()
        if (!cancelled) {
          if (Array.isArray(knivesData.knives)) {
            setKnives(knivesData.knives.map(hydrateKnifeListItem))
          }
          if (Array.isArray(compareData.compareIds)) {
            setCompareIds(compareData.compareIds)
          }
        }
      } catch {
        // keep empty state on error
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    load()
    return () => {
      cancelled = true
    }
  }, [])

  const refreshVault = useCallback(async () => {
    const [knivesResponse, compareResponse] = await Promise.all([
      fetch('/api/knives', { cache: 'no-store' }),
      fetch('/api/compare', { cache: 'no-store' }),
    ])
    const knivesData = (await knivesResponse.json()) as {
      knives?: KnifeListItem[]
      error?: string
    }
    const compareData = await compareResponse.json()

    if (!knivesResponse.ok) {
      throw new Error(knivesData.error ?? 'Failed to refresh knives')
    }
    if (!compareResponse.ok) {
      throw new Error(compareData.error ?? 'Failed to refresh compare list')
    }

    window.dispatchEvent(new Event(COMPARISONS_REFRESH_EVENT))
    setKnives(
      Array.isArray(knivesData.knives)
        ? knivesData.knives.map(hydrateKnifeListItem)
        : [],
    )
    setCompareIds(
      Array.isArray(compareData.compareIds) ? compareData.compareIds : [],
    )
  }, [])

  // MCP clients and the CLI write the vault without going through this
  // window. Check a cheap change token while the window is visible and reload
  // everything this window shows when it moves.
  useEffect(() => {
    let cancelled = false
    let inFlight = false
    let lastToken: string | null = null

    const check = async () => {
      if (cancelled || inFlight || document.visibilityState !== 'visible')
        return
      inFlight = true
      try {
        const response = await fetch('/api/vault/changes', {
          cache: 'no-store',
        })
        if (!response.ok) return
        const { token } = (await response.json()) as { token?: string }
        if (cancelled || typeof token !== 'string') return
        const previous = lastToken
        lastToken = token
        if (previous === null || previous === token) return
        await refreshVault().catch(() => {
          // The next change check or focus reload retries.
        })
        if (cancelled) return
        window.dispatchEvent(new Event(MAINTENANCE_UPDATED_EVENT))
        window.dispatchEvent(new Event(VAULT_EXTERNAL_CHANGE_EVENT))
      } catch {
        // Offline or the vault is switching; try again on the next check.
      } finally {
        inFlight = false
      }
    }

    void check()
    const timer = window.setInterval(
      () => void check(),
      VAULT_CHANGE_CHECK_INTERVAL_MS,
    )
    const onVisible = () => void check()
    window.addEventListener('focus', onVisible)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      window.removeEventListener('focus', onVisible)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refreshVault])

  useEffect(() => {
    if (!feedback) return

    const timeout = window.setTimeout(() => {
      startTransition(() => {
        setFeedback((current) => (current?.id === feedback.id ? null : current))
      })
    }, FEEDBACK_DURATION_MS)

    return () => {
      window.clearTimeout(timeout)
    }
  }, [feedback])

  const addKnife = useCallback(
    async (draft: KnifeDraft): Promise<Knife> => {
      const response = await fetch('/api/knives', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: draft.name,
          brand: draft.brand,
          bladeStyle: draft.bladeStyle,
          handleMaterial: draft.handleMaterial,
          description: draft.description,
          specs: draft.specs,
          customFields: draft.customFields,
          imageUrls: toImageUrls(draft),
          sourceUrl: draft.sourceUrl,
          pinned: draft.pinned,
          sold: draft.sold,
          wishlistOnly: draft.wishlistOnly,
        }),
      })

      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.error ?? 'Failed to save knife')
      }

      const data = await response.json()
      const knife = data.knife as Knife
      setKnives((prev) => [knife, ...prev])
      if (knife.wishlistOnly)
        window.dispatchEvent(new Event(WISHLIST_REFRESH_EVENT))
      if (isAutoBackupConfigured) {
        scheduleAutoBackup()
      }
      const skipped =
        typeof data.skippedImages === 'number' ? data.skippedImages : 0
      if (skipped > 0) {
        showFeedback(
          `${knife.name} was saved, but ${skipped} ${
            skipped === 1 ? 'photo' : 'photos'
          } could not be downloaded.`,
          'error',
        )
      }
      return knife
    },
    [isAutoBackupConfigured, scheduleAutoBackup, showFeedback],
  )

  const updateKnife = useCallback(
    async (id: string, updates: KnifeUpdates): Promise<Knife> => {
      const response = await fetch(`/api/knives/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      })

      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.error ?? 'Failed to update knife')
      }

      const data = await response.json()
      const knife = data.knife as Knife
      setKnives((prev) => prev.map((k) => (k.id === id ? knife : k)))
      // A knife marked wishlist-only joins the Wishlist on the server.
      if ('wishlistOnly' in updates)
        window.dispatchEvent(new Event(WISHLIST_REFRESH_EVENT))
      const hasBackupWorthyUpdate = Object.keys(updates).some(
        (field) => field !== 'pinned',
      )
      if (hasBackupWorthyUpdate && isAutoBackupConfigured) {
        scheduleAutoBackup()
      }
      return knife
    },
    [isAutoBackupConfigured, scheduleAutoBackup],
  )

  const markKnifeBought = useCallback(
    async (
      id: string,
      input: { purchasedAt?: string; price?: string } = {},
    ): Promise<Knife> => {
      const response = await fetch(`/api/knives/${id}/bought`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      })
      const data = await readJsonResponse<{ knife?: Knife; error?: string }>(
        response,
      )
      if (!response.ok || !data.knife)
        throw new Error(getApiErrorMessage(data, 'Could not mark as bought'))
      const knife = data.knife
      setKnives((prev) => prev.map((k) => (k.id === id ? knife : k)))
      window.dispatchEvent(new Event(WISHLIST_REFRESH_EVENT))
      if (isAutoBackupConfigured) scheduleAutoBackup()
      return knife
    },
    [isAutoBackupConfigured, scheduleAutoBackup],
  )

  const syncKnife = useCallback((knife: Knife) => {
    setKnives((prev) => prev.map((k) => (k.id === knife.id ? knife : k)))
  }, [])

  const bulkUpdateKnives = useCallback(
    async (
      ids: string[],
      field: BulkEditFieldKey,
      value: string,
      expectedUpdatedAt?: Record<string, string>,
    ): Promise<Knife[]> => {
      const response = await fetch('/api/knives/bulk', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, field, value, expectedUpdatedAt }),
      })

      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.error ?? 'Failed to update selected knives')
      }

      const data = await response.json()
      const updatedKnives = data.knives as Knife[]
      const updatedById = new Map(
        updatedKnives.map((knife) => [knife.id, knife]),
      )
      setKnives((prev) =>
        prev.map((knife) => updatedById.get(knife.id) ?? knife),
      )
      if (isAutoBackupConfigured) {
        scheduleAutoBackup()
      }
      return updatedKnives
    },
    [isAutoBackupConfigured, scheduleAutoBackup],
  )

  const bulkPinKnives = useCallback(
    async (ids: string[], pinned: boolean): Promise<Knife[]> => {
      const response = await fetch('/api/knives/bulk/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, pinned }),
      })

      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.error ?? 'Failed to update pins')
      }

      const data = await response.json()
      const updatedKnives = data.knives as Knife[]
      const updatedById = new Map(updatedKnives.map((k) => [k.id, k]))
      setKnives((prev) =>
        prev.map((knife) => updatedById.get(knife.id) ?? knife),
      )
      return updatedKnives
    },
    [],
  )

  const deleteKnife = useCallback(
    async (id: string): Promise<void> => {
      const response = await fetch(`/api/knives/${id}`, {
        method: 'DELETE',
      })

      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.error ?? 'Failed to delete knife')
      }

      window.dispatchEvent(new Event(COMPARISONS_REFRESH_EVENT))
      setKnives((prev) => prev.filter((k) => k.id !== id))
      setCompareIds((prev) => prev.filter((cid) => cid !== id))
      if (isAutoBackupConfigured) {
        scheduleAutoBackup()
      }
    },
    [isAutoBackupConfigured, scheduleAutoBackup],
  )

  // Legacy comparison calls remain local and intentionally never trigger backup.
  const addToCompare = useCallback(async (id: string): Promise<void> => {
    const response = await fetch('/api/compare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    })

    if (!response.ok) {
      const data = await response.json()
      throw new Error(data.error ?? 'Failed to add to compare')
    }

    const data = await response.json()
    if (Array.isArray(data.compareIds)) {
      setCompareIds(data.compareIds)
      window.dispatchEvent(new Event(COMPARISONS_REFRESH_EVENT))
    }
  }, [])

  const addManyToCompare = useCallback(async (ids: string[]): Promise<void> => {
    const response = await fetch('/api/compare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
    })

    if (!response.ok) {
      const data = await response.json()
      throw new Error(data.error ?? 'Failed to add knives to compare')
    }

    const data = await response.json()
    if (Array.isArray(data.compareIds)) {
      setCompareIds(data.compareIds)
      window.dispatchEvent(new Event(COMPARISONS_REFRESH_EVENT))
    }
  }, [])

  const removeFromCompare = useCallback(async (id: string): Promise<void> => {
    const response = await fetch('/api/compare', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    })

    if (!response.ok) {
      const data = await response.json()
      throw new Error(data.error ?? 'Failed to remove from compare')
    }

    const data = await response.json()
    if (Array.isArray(data.compareIds)) {
      setCompareIds(data.compareIds)
      window.dispatchEvent(new Event(COMPARISONS_REFRESH_EVENT))
    }
  }, [])

  const clearCompare = useCallback(async (): Promise<void> => {
    const response = await fetch('/api/compare', {
      method: 'DELETE',
    })

    if (!response.ok) {
      const data = await response.json()
      throw new Error(data.error ?? 'Failed to clear compare list')
    }

    const data = await response.json()
    if (Array.isArray(data.compareIds)) {
      setCompareIds(data.compareIds)
      window.dispatchEvent(new Event(COMPARISONS_REFRESH_EVENT))
    }
  }, [])

  const updateCollectionDisplay = useCallback(
    (patch: Partial<CollectionDisplay>) => {
      const next = normalizeCollectionDisplay({
        ...collectionDisplayRef.current,
        ...patch,
      })
      collectionDisplayRef.current = next
      setCollectionDisplay(next)
      const save = displaySaveRef.current
        .catch(() => {})
        .then(async () => {
          const response = await fetch('/api/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ collectionDisplay: next }),
          })
          const data = await readJsonResponse<{ error?: string }>(response)
          if (!response.ok)
            throw new Error(
              getApiErrorMessage(
                data,
                'Could not save collection display settings',
              ),
            )
        })
      displaySaveRef.current = save
      return save
    },
    [],
  )

  const owned = useMemo(() => ownedKnives(knives), [knives])
  const planned = useMemo(() => wishlistOnlyKnives(knives), [knives])
  const listed = useMemo(
    () => collectionKnives(knives, collectionDisplay.showWishlistItems),
    [knives, collectionDisplay.showWishlistItems],
  )

  const contextValue = useMemo(
    () => ({
      collectionDisplay,
      updateCollectionDisplay,
      knives,
      ownedKnives: owned,
      collectionKnives: listed,
      wishlistOnlyKnives: planned,
      markKnifeBought,
      refreshVault,
      addKnife,
      updateKnife,
      syncKnife,
      bulkUpdateKnives,
      bulkPinKnives,
      deleteKnife,
      isLoading,
      compareIds,
      addToCompare,
      addManyToCompare,
      removeFromCompare,
      clearCompare,
      isAutoBackupActive: isAutoBackupConfigured && !isVaultReadOnly,
      pinnedItemsFirst,
      themeStyle,
      timeFormat,
      dimensionUnit,
      collectionCurrency,
      cardFields,
      pinnedCardFields,
      customFieldDefinitions,
      showFeedback,
      scheduleVaultBackup,
      cloudBackupJob,
      startVaultBackup,
    }),
    [
      collectionDisplay,
      updateCollectionDisplay,
      knives,
      owned,
      listed,
      planned,
      markKnifeBought,
      refreshVault,
      addKnife,
      updateKnife,
      syncKnife,
      bulkUpdateKnives,
      bulkPinKnives,
      deleteKnife,
      isLoading,
      compareIds,
      addToCompare,
      addManyToCompare,
      removeFromCompare,
      clearCompare,
      isAutoBackupConfigured,
      isVaultReadOnly,
      pinnedItemsFirst,
      themeStyle,
      timeFormat,
      dimensionUnit,
      collectionCurrency,
      cardFields,
      pinnedCardFields,
      customFieldDefinitions,
      showFeedback,
      scheduleVaultBackup,
      cloudBackupJob,
      startVaultBackup,
    ],
  )

  return (
    <KnivesContext.Provider value={contextValue}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed bottom-4 right-4 z-50 flex max-w-sm flex-col gap-3"
      >
        {feedback && (
          <div
            role={feedback.tone === 'error' ? 'alert' : 'status'}
            className={
              feedback.tone === 'error'
                ? 'flex items-center gap-3 rounded-xl border border-destructive/40 bg-background/95 px-3 py-2.5 text-sm text-destructive shadow-md backdrop-blur'
                : 'flex items-center gap-3 rounded-xl border border-[var(--bladevault-line)] bg-background/95 px-3 py-2.5 text-sm text-foreground shadow-md backdrop-blur'
            }
          >
            <div
              className={
                feedback.tone === 'error'
                  ? 'flex h-8 w-8 items-center justify-center rounded-lg bg-destructive/10 text-destructive'
                  : 'flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--bladevault-surface-soft)] text-[var(--bladevault-local)] dark:text-[var(--bladevault-gold)]'
              }
            >
              {feedback.tone === 'error' ? (
                <AlertCircle className="h-4 w-4" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
            </div>
            <span className="font-medium">{feedback.message}</span>
          </div>
        )}
      </div>
    </KnivesContext.Provider>
  )
}

export function useKnives(): KnivesContextValue {
  const context = useContext(KnivesContext)
  if (!context) {
    throw new Error('useKnives must be used within a KnivesProvider')
  }
  return context
}
