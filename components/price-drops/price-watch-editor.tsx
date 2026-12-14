'use client'

import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import {
  AlertCircle,
  ExternalLink,
  Eye,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { PriceAlertRules } from '@/components/price-drops/price-alert-rules'
import { getSafeExternalUrl } from '@/lib/external-url'
import { announcePriceDataUpdated } from '@/lib/market-status'
import type {
  EligibilityReason,
  FetchOverride,
  PriceSourceStatus,
  PriceSourceView,
  PriceWatchMode,
  PriceWatchUpdate,
  PriceWatchView,
} from '@/lib/price-monitor/shared'
import { cn } from '@/lib/utils'
import {
  money,
  relativeTime,
  STATUS_LABEL,
  STATUS_TONE,
  storeLabel,
} from './price-format'
import './price-drops.css'

const MODE_OPTIONS: Array<{
  value: PriceWatchMode
  label: string
  shortLabel: string
}> = [
  { value: 'auto', label: 'Auto', shortLabel: 'Auto' },
  { value: 'on', label: 'Always monitor', shortLabel: 'Always' },
  { value: 'off', label: 'Never monitor', shortLabel: 'Never' },
]

const ELIGIBILITY_TEXT: Record<EligibilityReason, string> = {
  monitored_auto: 'Monitored automatically.',
  monitored_forced: 'Monitored: Always monitor is on, also when sold.',
  monitored_collection:
    'Checked with the rest of the collection, at most once a day. Notifies only about a super sale far below the regular price.',
  off: 'Monitoring is stopped. No store is checked automatically until you choose Auto or Always.',
  sold: 'Not monitored: the knife is marked as sold. Choose Always monitor to keep watching it.',
  no_source: 'Not monitored yet: add a product URL below.',
  out_of_scope:
    'Not monitored: this knife is outside What to monitor in Settings. Check now still works.',
}

const FETCH_LABEL: Record<FetchOverride, string> = {
  auto: 'Fetch: auto',
  browser: 'Fetch: browser',
  http: 'Fetch: HTTP',
}

const POLL_MS = 2500

function focusEvery(intervalMs: number): string {
  const hours = intervalMs / 3_600_000
  return hours === 1 ? 'hour' : `${Math.round(hours * 10) / 10} hours`
}

async function readError(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { error?: string }
    if (data.error) return data.error
  } catch {
    // Fall through to the generic message.
  }
  return `Request failed (${response.status}).`
}

type WatchResponse = { watch: PriceWatchView } | { unavailable: true }

async function fetchWatch(
  endpoint: string,
  signal?: AbortSignal,
): Promise<WatchResponse> {
  const response = await fetch(endpoint, { cache: 'no-store', signal })
  if (response.status === 501 || response.status === 404)
    return { unavailable: true }
  if (!response.ok) throw new Error(await readError(response))
  return (await response.json()) as { watch: PriceWatchView }
}

function SourceRow({
  source,
  queued,
  busy,
  onChange,
  onRemove,
  onCheck,
}: {
  source: PriceSourceView
  queued: boolean
  busy: boolean
  onChange: (change: NonNullable<PriceWatchUpdate['update']>[number]) => void
  onRemove: () => void
  onCheck: () => void
}) {
  const safeUrl = getSafeExternalUrl(source.url)
  const waiting = queued && source.status !== 'checking'
  const status: PriceSourceStatus = waiting ? 'checking' : source.status
  const statusLabel = waiting ? 'Queued' : STATUS_LABEL[status]
  const price =
    source.lastPriceMinor !== null && source.lastCurrency
      ? money(source.lastPriceMinor, source.lastCurrency)
      : null

  return (
    <li
      data-price-source
      className={cn(
        'space-y-2 rounded-lg border border-[var(--bladevault-line)] p-3',
        !source.enabled && 'opacity-70',
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-foreground">
              {storeLabel(source.storeName)}
            </span>
            {source.origin === 'auto' ? (
              <span className="rounded-full border border-[var(--bladevault-line)] px-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                Product link
              </span>
            ) : null}
            {source.foundByAi ? (
              <span className="rounded-full border border-[var(--bladevault-line)] px-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                Found by AI
              </span>
            ) : null}
            {source.variantTitle ? (
              <span className="rounded-full border border-[var(--bladevault-line)] px-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                Variant
              </span>
            ) : null}
            {!source.enabled ? (
              <span className="rounded-full border border-[var(--bladevault-line)] px-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                Paused
              </span>
            ) : null}
          </div>
          {source.variantTitle ? (
            <p className="text-xs text-foreground">{source.variantTitle}</p>
          ) : null}
          {safeUrl ? (
            <a
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
              <span className="truncate">{source.url}</span>
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
          ) : (
            <span className="block truncate text-xs text-muted-foreground">
              {source.url}
            </span>
          )}
        </div>
        <span
          data-price-chip={STATUS_TONE[status]}
          className="inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs"
          role="status"
        >
          {status === 'checking' ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : null}
          {statusLabel}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {price ? (
          <span className="font-medium text-foreground">{price}</span>
        ) : null}
        {source.lastCheckedAt ? (
          <span>Checked {relativeTime(source.lastCheckedAt)}</span>
        ) : null}
      </div>

      {source.lastError &&
      (source.status === 'failed' ||
        source.status === 'blocked' ||
        source.status === 'price_unavailable' ||
        source.status === 'needs_review') ? (
        <p className="flex items-start gap-1.5 text-xs text-destructive">
          <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
          {source.lastError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={onCheck}
          disabled={busy || queued}
        >
          <RefreshCw className="h-3 w-3" />
          Check now
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => onChange({ id: source.id, enabled: !source.enabled })}
          disabled={busy}
        >
          {source.enabled ? (
            <Pause className="h-3 w-3" />
          ) : (
            <Play className="h-3 w-3" />
          )}
          {source.enabled ? 'Pause' : 'Resume'}
        </Button>
        {source.origin === 'manual' ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={onRemove}
            disabled={busy}
          >
            <Trash2 className="h-3 w-3" />
            Remove
          </Button>
        ) : null}
        <Select
          value={source.fetchOverride}
          onValueChange={(value) =>
            onChange({
              id: source.id,
              fetchOverride: (value ?? 'auto') as FetchOverride,
            })
          }
          disabled={busy}
        >
          <SelectTrigger
            size="sm"
            className="ml-auto h-6 text-xs"
            aria-label="How to load this page"
          >
            <SelectValue>{FETCH_LABEL[source.fetchOverride]}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="auto">Auto (learned per store)</SelectItem>
            <SelectItem value="browser">Always browser</SelectItem>
            <SelectItem value="http">Always plain HTTP</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </li>
  )
}

/**
 * Price monitoring controls: Auto / Always / Never, and up to 10 product
 * URLs. Used in edit mode and under Manage sources on the Market tab. Changes save immediately, separately from the knife form. Hides
 * itself where the server feature is unavailable (static web app: 501).
 */
export function PriceWatchEditor({
  knifeId,
  onUnavailable,
  onChanged,
  compact = false,
}: {
  knifeId: string
  onUnavailable?: () => void
  /** After a saved change or a started check (the Market tab reloads). */
  onChanged?: () => void
  /**
   * A summary for narrow columns: the mode switch, the status line and one
   * row per store. The same instance switches to the full editor when this
   * turns false, so nothing is fetched again.
   */
  compact?: boolean
}) {
  const inputId = useId()
  const [watch, setWatch] = useState<PriceWatchView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [newUrl, setNewUrl] = useState('')
  const endpoint = `/api/knives/${encodeURIComponent(knifeId)}/price-watch`

  const applyResponse = useEffectEvent((result: WatchResponse) => {
    if ('unavailable' in result) onUnavailable?.()
    else setWatch(result.watch)
  })

  const refresh = async () => {
    const result = await fetchWatch(endpoint)
    if ('unavailable' in result) onUnavailable?.()
    else setWatch(result.watch)
  }

  useEffect(() => {
    const controller = new AbortController()
    async function loadInitial() {
      try {
        const result = await fetchWatch(endpoint, controller.signal)
        if (!controller.signal.aborted) applyResponse(result)
      } catch (err) {
        if (!controller.signal.aborted)
          setError(
            err instanceof Error ? err.message : 'Could not load sources.',
          )
      }
    }
    void loadInitial()
    return () => controller.abort()
  }, [endpoint])

  const pending = Boolean(
    watch &&
    (watch.queuedSourceIds.length > 0 ||
      watch.sources.some((source) => source.status === 'checking')),
  )
  // Finished checks change the collection's market prices.
  const wasPending = useRef(false)
  useEffect(() => {
    if (wasPending.current && !pending) announcePriceDataUpdated()
    wasPending.current = pending
  }, [pending])
  useEffect(() => {
    if (!pending) return
    const timer = setInterval(() => {
      fetchWatch(endpoint)
        .then(applyResponse)
        .catch(() => {})
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [pending, endpoint])

  const update = async (body: PriceWatchUpdate): Promise<boolean> => {
    setBusy(true)
    setError(null)
    try {
      const response = await fetch(endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!response.ok) throw new Error(await readError(response))
      const data = (await response.json()) as { watch: PriceWatchView }
      setWatch(data.watch)
      announcePriceDataUpdated()
      onChanged?.()
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.')
      return false
    } finally {
      setBusy(false)
    }
  }

  const check = async (scope: 'knife' | 'source', id: string | number) => {
    setError(null)
    try {
      const response = await fetch('/api/prices/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope, id }),
      })
      if (!response.ok) throw new Error(await readError(response))
      await refresh()
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start check.')
    }
  }

  const addSource = async () => {
    const url = newUrl.trim()
    if (!url) return
    if (await update({ add: [{ url }] })) setNewUrl('')
  }

  if (!watch) {
    return error ? (
      <p className="text-xs text-destructive">{error}</p>
    ) : (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        Loading price monitoring
      </div>
    )
  }

  const queued = new Set(watch.queuedSourceIds)
  // Listings of other variants are kept apart and outside the limit.
  const own = watch.sources.filter((source) => !source.variantTitle)
  const variants = watch.sources.filter((source) => source.variantTitle)
  const full = own.length >= watch.maxSources
  const sourceRow = (source: PriceSourceView) => (
    <SourceRow
      key={source.id}
      source={source}
      queued={queued.has(source.id)}
      busy={busy}
      onChange={(change) => void update({ update: [change] })}
      onRemove={() => void update({ remove: [source.id] })}
      onCheck={() => void check('source', source.id)}
    />
  )

  if (compact) {
    return (
      <div data-price-watch-editor data-compact className="space-y-2.5">
        <div
          role="group"
          aria-label="Price monitoring mode"
          className="grid grid-cols-3 gap-1 rounded-lg border border-[var(--bladevault-line)] p-0.5"
        >
          {MODE_OPTIONS.map((option) => (
            <Button
              key={option.value}
              type="button"
              size="sm"
              variant={watch.mode === option.value ? 'secondary' : 'ghost'}
              title={option.label}
              aria-pressed={watch.mode === option.value}
              onClick={() => {
                if (watch.mode !== option.value)
                  void update({ mode: option.value })
              }}
              disabled={busy}
              className="w-full"
            >
              {option.shortLabel}
            </Button>
          ))}
        </div>
        <p
          className={cn(
            'text-xs',
            watch.eligibility.monitored
              ? 'text-foreground'
              : 'text-muted-foreground',
          )}
        >
          {ELIGIBILITY_TEXT[watch.eligibility.reason]}
        </p>
        {own.length ? (
          <ul className="divide-y divide-[var(--bladevault-line)] rounded-lg border border-[var(--bladevault-line)] text-sm">
            {own.map((source) => {
              const status: PriceSourceStatus =
                queued.has(source.id) && source.status !== 'checking'
                  ? 'checking'
                  : source.status
              const price =
                source.lastPriceMinor !== null && source.lastCurrency
                  ? money(source.lastPriceMinor, source.lastCurrency)
                  : null
              const problem =
                STATUS_TONE[status] === 'bad' || STATUS_TONE[status] === 'warn'
              return (
                <li
                  key={source.id}
                  data-price-source
                  className={cn(
                    'flex min-w-0 items-center gap-2 px-2.5 py-2',
                    !source.enabled && 'opacity-70',
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">
                    {storeLabel(source.storeName)}
                  </span>
                  {price ? (
                    <span className="font-medium tabular-nums">{price}</span>
                  ) : null}
                  <span
                    className={cn(
                      'shrink-0 text-xs',
                      problem ? 'text-destructive' : 'text-muted-foreground',
                    )}
                  >
                    {status === 'checking' ? (
                      <Loader2
                        className="h-3 w-3 animate-spin"
                        aria-label="Checking"
                      />
                    ) : problem || !source.lastCheckedAt ? (
                      STATUS_LABEL[status]
                    ) : (
                      relativeTime(source.lastCheckedAt, undefined, 'short')
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">No product URLs yet.</p>
        )}
        {error ? (
          <p className="flex items-start gap-1.5 text-xs text-destructive">
            <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
            {error}
          </p>
        ) : null}
      </div>
    )
  }

  return (
    <div data-price-watch-editor className="space-y-4">
      <div className="space-y-2">
        <div
          role="group"
          aria-label="Price monitoring mode"
          className="inline-flex flex-wrap gap-1 rounded-lg border border-[var(--bladevault-line)] p-0.5"
        >
          {MODE_OPTIONS.map((option) => (
            <Button
              key={option.value}
              type="button"
              size="sm"
              variant={watch.mode === option.value ? 'secondary' : 'ghost'}
              aria-pressed={watch.mode === option.value}
              onClick={() => {
                if (watch.mode !== option.value)
                  void update({ mode: option.value })
              }}
              disabled={busy}
            >
              {option.label}
            </Button>
          ))}
        </div>
        <p
          className={cn(
            'text-xs xl:text-sm',
            watch.eligibility.monitored
              ? 'text-foreground'
              : 'text-muted-foreground',
          )}
        >
          {ELIGIBILITY_TEXT[watch.eligibility.reason]}
        </p>
        {watch.focus ? (
          <div
            data-price-focus
            className="flex flex-wrap items-start gap-2 rounded-lg border border-[var(--bladevault-line)] p-2 text-xs"
          >
            <Eye className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <p className="min-w-0 flex-1 text-foreground">
              The AI supervisor is watching this knife closely: checks about
              every {focusEvery(watch.focus.intervalMs)} until{' '}
              {new Date(watch.focus.until).toLocaleString(undefined, {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
              .
              {watch.focus.reason ? (
                <span className="block text-muted-foreground">
                  {watch.focus.reason}
                </span>
              ) : null}
            </p>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => void update({ stopWatching: true })}
              disabled={busy}
            >
              Stop
            </Button>
          </div>
        ) : null}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] xl:text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
            Sources {own.length} / {watch.maxSources}
          </span>
          {watch.sources.length > 1 ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => void check('knife', knifeId)}
              disabled={busy || pending}
            >
              <RefreshCw className="h-3 w-3" />
              Check all
            </Button>
          ) : null}
        </div>
        {own.length ? (
          <ul className="space-y-2">{own.map(sourceRow)}</ul>
        ) : (
          <p className="text-xs text-muted-foreground">
            No product URLs yet. The knife’s product link is added automatically
            when it has one.
          </p>
        )}
      </div>

      {variants.length ? (
        <div data-price-variants className="space-y-2">
          <span className="text-[10px] xl:text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
            Other variants {variants.length}
          </span>
          <p className="text-xs text-muted-foreground">
            The same model with another handle, steel or colour, found by Other
            stores. Checked with their history, but not part of this knife’s
            price or alerts. Removing one keeps it out.
          </p>
          <ul className="space-y-2">{variants.map(sourceRow)}</ul>
        </div>
      ) : null}

      <div className="space-y-2">
        <label
          htmlFor={inputId}
          className="text-[10px] xl:text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground"
        >
          Add store URL
        </label>
        <div className="flex gap-2">
          <Input
            id={inputId}
            type="url"
            inputMode="url"
            value={newUrl}
            onChange={(event) => setNewUrl(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void addSource()
              }
            }}
            placeholder="https://store.example/products/knife"
            disabled={busy || full}
            className="bg-background/80"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void addSource()}
            disabled={busy || full || !newUrl.trim()}
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </Button>
        </div>
        {full ? (
          <p className="text-xs text-muted-foreground">
            The limit is {watch.maxSources} sources per knife.
          </p>
        ) : null}
      </div>

      <PriceAlertRules
        watch={watch}
        busy={busy}
        onChange={(alerts) => void update({ alerts })}
        onUnmuteSource={(id) => void update({ update: [{ id, muteDays: 0 }] })}
        className="border-t border-[var(--bladevault-line)] pt-3"
      />

      {error ? (
        <p className="flex items-start gap-1.5 text-xs text-destructive">
          <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
          {error}
        </p>
      ) : null}
    </div>
  )
}
