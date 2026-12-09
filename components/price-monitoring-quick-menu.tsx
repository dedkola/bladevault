'use client'

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
} from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { Loader2, Pause, Play, RefreshCw, TrendingDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useKnives } from '@/components/providers/knives-provider'
import { useWishlist } from '@/components/providers/wishlist-provider'
import { knivesLabel } from '@/components/price-drops/monitor-scope-settings'
import { readJsonResponse } from '@/lib/api-response'
import { hasServerRuntime } from '@/lib/runtime-capabilities'
import {
  getThemeFamily,
  SETTINGS_UPDATED_EVENT,
  type AppSettings,
  type PriceMonitorScopeKind,
} from '@/lib/settings-shared'
import switcherStyles from './theme-quick-switcher.module.css'
import styles from './price-monitoring-quick-menu.module.css'

const POPUP_GAP = 8
const VIEWPORT_MARGIN = 8
const POLL_MS = 10_000

/** The parts of GET /api/prices/queue this menu reads. */
type QueueStatus = {
  enabled: boolean
  backlog?: number
  round: { knives: number; done: number } | null
  lanes: { checking: boolean }[]
  scope?: { kind: PriceMonitorScopeKind; knives: number | null }
}

const SCOPE_LABEL: Record<PriceMonitorScopeKind, string> = {
  wishlist: 'Wishlist only',
  everything: 'Everything, Wishlist first',
  selected: 'Wishlist + selected knives',
}

const SCOPE_SHORT: Record<PriceMonitorScopeKind, string> = {
  wishlist: 'Wishlist',
  everything: 'Wishlist first',
  selected: 'Wishlist + selected',
}

function statusText(queue: QueueStatus): string {
  if (!queue.enabled) return 'Automatic checks are off'
  if (queue.round)
    return `Check all: ${Math.min(queue.round.done, queue.round.knives)} of ${queue.round.knives}`
  const checking = queue.lanes.filter((lane) => lane.checking).length
  if (checking)
    return `${checking} ${checking === 1 ? 'store' : 'stores'} checking`
  if (queue.backlog) return `${queue.backlog} due`
  return 'Up to date'
}

function scopeText(scope: QueueStatus['scope']): string | null {
  if (!scope) return null
  return scope.knives
    ? `${SCOPE_SHORT[scope.kind]} · ${knivesLabel(scope.knives)}`
    : SCOPE_SHORT[scope.kind]
}

/**
 * Footer button with a small popup to pause or resume scheduled price checks,
 * choose what they cover, start Check all now and jump to Price Drops or its
 * settings. Shows nothing until the queue answers, so the static app (no
 * server) and a locked vault never get it.
 */
export function PriceMonitoringQuickMenu() {
  const { knives, showFeedback, themeStyle } = useKnives()
  const { items: wishlistItems } = useWishlist()
  const [queue, setQueue] = useState<QueueStatus | null>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [checking, setChecking] = useState(false)
  // Wishlist + selected is offered only while it is the scope the menu opened on.
  const [showSelected, setShowSelected] = useState(false)
  const [position, setPosition] = useState<CSSProperties>({})
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popupRef = useRef<HTMLDivElement>(null)
  const pendingScopeRef = useRef<PriceMonitorScopeKind | null>(null)
  const savingScopeRef = useRef(false)
  const popupId = useId()
  const scopeName = useId()

  const loadQueue = useCallback(async () => {
    if (!hasServerRuntime()) return
    try {
      const response = await fetch('/api/prices/queue', { cache: 'no-store' })
      // Locked vault (401) or no server (501): keep the last state, or none.
      if (!response.ok) return
      const data = (await response.json()) as { queue?: QueueStatus }
      if (data.queue) setQueue(data.queue)
    } catch {
      // Status is optional; the button stays as it was.
    }
  }, [])

  // Load once, then again whenever the window comes back (e.g. after an
  // App Lock unlock), so the button appears without a remount.
  useEffect(() => {
    let cancelled = false
    const load = () => {
      if (!cancelled && document.visibilityState === 'visible') void loadQueue()
    }
    load()
    document.addEventListener('visibilitychange', load)
    window.addEventListener('focus', load)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', load)
      window.removeEventListener('focus', load)
    }
  }, [loadQueue])

  // Changes made in Settings (or here) arrive with the whole settings object.
  useEffect(() => {
    const onSettings = (event: Event) => {
      const monitoring = (event as CustomEvent<Partial<AppSettings>>).detail
        ?.priceMonitoring
      if (!monitoring) return
      setQueue((current) =>
        current
          ? {
              ...current,
              enabled: monitoring.enabled,
              // A newer choice is still on its way: keep showing it.
              scope:
                current.scope && !pendingScopeRef.current
                  ? { ...current.scope, kind: monitoring.scope.kind }
                  : current.scope,
            }
          : current,
      )
      void loadQueue()
    }
    window.addEventListener(SETTINGS_UPDATED_EVENT, onSettings)
    return () => window.removeEventListener(SETTINGS_UPDATED_EVENT, onSettings)
  }, [loadQueue])

  // Live status while the popup is open.
  useEffect(() => {
    if (!isOpen) return
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void loadQueue()
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [isOpen, loadQueue])

  const open = () => {
    setShowSelected(queue?.scope?.kind === 'selected')
    setIsOpen(true)
    void loadQueue()
  }

  const close = useCallback((restoreFocus: boolean) => {
    setIsOpen(false)
    if (restoreFocus) triggerRef.current?.focus()
  }, [])

  // Anchor the popup above the trigger, right-aligned and kept on screen.
  useLayoutEffect(() => {
    if (!isOpen) return
    const place = () => {
      const rect = triggerRef.current?.getBoundingClientRect()
      if (!rect) return
      // On narrow screens the trigger sits mid-footer: keep the left edge on
      // screen too, using the popup's rendered width.
      const width = popupRef.current?.offsetWidth ?? 0
      const maxRight = Math.max(
        VIEWPORT_MARGIN,
        window.innerWidth - width - VIEWPORT_MARGIN,
      )
      setPosition({
        bottom: window.innerHeight - rect.top + POPUP_GAP,
        right: Math.min(
          Math.max(VIEWPORT_MARGIN, window.innerWidth - rect.right),
          maxRight,
        ),
      })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    popupRef.current?.querySelector<HTMLElement>('button, input')?.focus()

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (
        popupRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return
      }
      close(false)
    }
    // On the document, so Escape works wherever focus is while it is open.
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      close(true)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [isOpen, close])

  // Tabbing out of the popup closes it; moving between its controls does not.
  const onPopupBlur = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as Node | null
    if (!next) return
    if (popupRef.current?.contains(next) || triggerRef.current?.contains(next))
      return
    close(false)
  }

  /** POSTs a partial monitoring patch and shares the saved settings. */
  const postMonitoring = async (
    patch: { enabled: boolean } | { scope: { kind: PriceMonitorScopeKind } },
    failure: string,
  ) => {
    const response = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ priceMonitoring: patch }),
    })
    const data = await readJsonResponse<{
      error?: string
      settings?: AppSettings
    }>(response)
    if (!response.ok || !data.settings) throw new Error(data.error || failure)
    window.dispatchEvent(
      new CustomEvent<Partial<AppSettings>>(SETTINGS_UPDATED_EVENT, {
        detail: data.settings,
      }),
    )
  }

  const toggleEnabled = async () => {
    if (!queue || saving) return
    const enabled = !queue.enabled
    const failure = enabled
      ? 'Could not resume price monitoring.'
      : 'Could not pause price monitoring.'
    setQueue((current) => (current ? { ...current, enabled } : current))
    setSaving(true)
    try {
      await postMonitoring({ enabled }, failure)
    } catch (error) {
      setQueue((current) =>
        current ? { ...current, enabled: !enabled } : current,
      )
      showFeedback(error instanceof Error ? error.message : failure, 'error')
    } finally {
      setSaving(false)
    }
  }

  // Arrow keys check each radio in turn: save them one after another, and
  // always end on the last choice.
  const saveScopes = async () => {
    if (savingScopeRef.current) return
    savingScopeRef.current = true
    const failure = 'Could not change what is monitored.'
    try {
      while (pendingScopeRef.current) {
        const kind = pendingScopeRef.current
        pendingScopeRef.current = null
        await postMonitoring({ scope: { kind } }, failure)
      }
    } catch (error) {
      pendingScopeRef.current = null
      showFeedback(error instanceof Error ? error.message : failure, 'error')
      void loadQueue()
    } finally {
      savingScopeRef.current = false
    }
  }

  const chooseScope = (kind: PriceMonitorScopeKind) => {
    if (!queue?.scope || queue.scope.kind === kind) return
    // The knife count comes back with the next queue load.
    setQueue((current) =>
      current ? { ...current, scope: { kind, knives: null } } : current,
    )
    pendingScopeRef.current = kind
    void saveScopes()
  }

  const checkAll = async () => {
    if (checkAllBlocked) return
    setChecking(true)
    try {
      const response = await fetch('/api/prices/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'all' }),
      })
      const data = (await response.json().catch(() => ({}))) as {
        round?: { id: number; knives: number }
        error?: string
      }
      if (!response.ok || !data.round)
        throw new Error(data.error ?? 'Could not start checks.')
      showFeedback(
        data.round.knives
          ? `Checking ${knivesLabel(data.round.knives)} at each store's own pace.`
          : 'Nothing to check yet.',
      )
      void loadQueue()
    } catch (error) {
      showFeedback(
        error instanceof Error ? error.message : 'Could not start checks.',
        'error',
      )
    } finally {
      setChecking(false)
    }
  }

  if (!queue) return null

  const existing = new Set(knives.map((knife) => knife.id))
  const counts: Partial<Record<PriceMonitorScopeKind, number>> = {
    wishlist: wishlistItems.filter((item) => existing.has(item.knifeId)).length,
    everything: knives.length,
  }
  const scopeKinds: PriceMonitorScopeKind[] = showSelected
    ? ['wishlist', 'everything', 'selected']
    : ['wishlist', 'everything']
  const scopeSummary = scopeText(queue.scope)
  const checkAllBlocked =
    saving || checking || !queue.enabled || queue.round !== null
  const label = `Price monitoring: ${queue.enabled ? 'on' : 'paused'}${scopeSummary ? `. ${scopeSummary}` : ''}`

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-footer-action
        data-price-monitoring={queue.enabled ? 'on' : 'off'}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls={isOpen ? popupId : undefined}
        aria-label={label}
        title={label}
        onClick={() => (isOpen ? close(false) : open())}
      >
        <TrendingDown
          style={
            // Classic mutes footer icons; on shows in the Cloud backup gold.
            queue.enabled && getThemeFamily(themeStyle) === 'classic'
              ? { stroke: 'url(#classic-footer-cloud-gradient)' }
              : undefined
          }
        />
        {queue.enabled ? null : (
          <span data-price-monitoring-badge aria-hidden="true" />
        )}
      </button>
      {isOpen &&
        createPortal(
          <div
            ref={popupRef}
            id={popupId}
            role="dialog"
            aria-label="Price monitoring"
            className={`${switcherStyles.popup} ${styles.popup}`}
            style={position}
            onBlur={onPopupBlur}
          >
            <div className={styles.header}>
              <div className={styles.heading}>
                <span className={styles.title}>Price monitoring</span>
                <span
                  className={styles.status}
                  data-state={queue.enabled ? 'on' : 'off'}
                >
                  {statusText(queue)}
                  {queue.enabled && scopeSummary ? ` · ${scopeSummary}` : ''}
                </span>
              </div>
              {/* Busy buttons stay focusable, so keyboard focus is never
                  dropped to the page while a save or check is in flight. */}
              <Button
                size="sm"
                variant={queue.enabled ? 'outline' : 'default'}
                className={styles.busyAware}
                disabled={saving}
                focusableWhenDisabled
                onClick={() => void toggleEnabled()}
              >
                {queue.enabled ? <Pause /> : <Play />}
                {queue.enabled ? 'Pause' : 'Resume'}
              </Button>
            </div>

            <div
              role="radiogroup"
              aria-labelledby={`${scopeName}-label`}
              className={styles.scope}
            >
              <span id={`${scopeName}-label`} className={styles.legend}>
                What to monitor
              </span>
              {scopeKinds.map((kind) => {
                const id = `${scopeName}-${kind}`
                const count =
                  kind === 'selected'
                    ? (queue.scope?.knives ?? null)
                    : (counts[kind] ?? null)
                return (
                  <label key={kind} htmlFor={id} className={styles.option}>
                    <input
                      type="radio"
                      id={id}
                      name={scopeName}
                      checked={queue.scope?.kind === kind}
                      onChange={() => chooseScope(kind)}
                    />
                    <span className={styles.optionLabel}>
                      {SCOPE_LABEL[kind]}
                    </span>
                    {count !== null ? (
                      <span className={styles.count}>{knivesLabel(count)}</span>
                    ) : null}
                  </label>
                )
              })}
            </div>

            <Button
              size="sm"
              variant="outline"
              className={`${styles.busyAware} w-full`}
              disabled={checkAllBlocked}
              focusableWhenDisabled
              title={
                !queue.enabled
                  ? 'Resume monitoring to check every knife.'
                  : queue.round
                    ? 'Check all is running.'
                    : undefined
              }
              onClick={() => void checkAll()}
            >
              {checking || queue.round ? (
                <Loader2 className="animate-spin" />
              ) : (
                <RefreshCw />
              )}
              Check all now
            </Button>

            <div className={switcherStyles.footer}>
              <Link
                href="/price-drops"
                className={switcherStyles.settingsLink}
                onClick={() => close(false)}
              >
                Price Drops
              </Link>
              <Link
                href="/settings?tab=prices"
                className={switcherStyles.settingsLink}
                onClick={() => close(false)}
              >
                All settings
              </Link>
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
