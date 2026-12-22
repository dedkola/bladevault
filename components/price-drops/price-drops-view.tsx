'use client'

import type { PriceMonitorScopeKind } from '@/lib/settings-shared'
import Link from 'next/link'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  AppWindow,
  ArrowUpRight,
  Bot,
  ChevronRight,
  EyeOff,
  Loader2,
  RefreshCw,
  Search,
  SlidersHorizontal,
  SquareArrowOutUpRight,
} from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { getSafeExternalUrl } from '@/lib/external-url'
import { announcePriceDataUpdated } from '@/lib/market-status'
import type {
  MonitoredSource,
  PriceOverview,
  SourceSummary,
  UnmonitoredKnife,
} from '@/lib/price-monitor/insights'
import type {
  PriceWatchMode,
  PriceWatchUpdate,
  PriceWatchView,
} from '@/lib/price-monitor/shared'
import { cn } from '@/lib/utils'
import { useKnives } from '@/components/providers/knives-provider'
import { getHourCycle } from '@/lib/time-format'
import type { PriceTrends, WishlistTrend } from '@/lib/wishlist'
import {
  AgentActivity,
  AgentStrip,
  hasAgentActivity,
  useAgentState,
} from './agent-panel'
import {
  AttentionButtons,
  attentionResultText,
  LaterMenu,
  postAttentionAction,
} from './attention-actions'
import { KnifePricePanel } from './knife-price-panel'
import { MonitoringStatus, ResultBadge } from './monitoring-status'
import type { AttentionActionRequest } from '@/lib/price-monitor/attention-filter'
import { PriceExportButton } from './price-export-button'
import { RetireHintNotice } from './retire-hint'
import { UndoToast } from './undo-toast'
import { UnmonitoredRow } from './unmonitored-row'
import {
  clockTime,
  money,
  nextCheckLabel,
  relativeTime,
  storeLabel,
  wholeMoney,
} from './price-format'
import {
  PriceTrend,
  regularGap,
  trendNetChange,
  type RegularGap,
} from './price-trend'
import {
  cachedRowChartStores,
  storeColor,
  type RowChartStore,
} from './row-price-chart-model'
import {
  buyableStores,
  EMPTY_TEXT,
  groupByKnife,
  hasBuyablePrice,
  latestCheckedAt,
  matchesQuery,
  parseSection,
  sectionRows,
  SECTION_LABEL,
  SECTIONS,
  sortRows,
  storeOptions,
  unmonitoredRows,
  vsPaid,
  type KnifeGroup,
  type Section,
  type Sort,
} from './price-table-model'
import {
  CurrencyMismatch,
  KnifeThumb,
  StatusDot,
  useMediaQuery,
  useMinuteClock,
  useStoredValue,
} from './price-ui'
import {
  SOLVE_UNAVAILABLE_TEXT,
  SolveInBrowserDialog,
  useSolveInBrowserAvailable,
  type SolveTarget,
} from './solve-in-browser'

type QueueLane = {
  laneKey: string
  circuit: 'closed' | 'open'
  cooldownUntil: string | null
  checking: boolean
}

type QueueRound = {
  id: number
  trigger: 'scheduled' | 'manual'
  startedAt: string
  /** Knives in the round, and how many are done. */
  knives: number
  done: number
}

type QueueSnapshot = {
  enabled: boolean
  /** Check now requests waiting. */
  waiting: number
  /** Scheduled links due now, waiting for their store's turn. */
  backlog?: number
  /** Check all now in progress, if any. */
  round: QueueRound | null
  /** The last Check all that finished, if any. */
  lastRound: { id: number } | null
  /** The supervisor's Retry with AI: items waiting, and with a time. */
  retries: { waiting: number; scheduled: number; nextAt: string | null }
  lanes: QueueLane[]
  /** What to monitor; `knives` counts the ones that come first. */
  scope?: { kind: PriceMonitorScopeKind; knives: number | null }
  /**
   * The rest of the collection, checked at most once a day; null while off.
   * `done` knives were checked in the last 24 hours.
   */
  collectionPass?: { knives: number; done: number } | null
}

const SCOPE_LABEL = {
  wishlist: 'Wishlist',
  everything: 'Wishlist first',
  selected: 'Wishlist + selected',
}

const OVERVIEW_REFRESH_MS = 60_000
const QUEUE_REFRESH_MS = 10_000
/** Faster while Check all runs, so its progress moves visibly. */
const PROGRESS_REFRESH_MS = 3_000
/** Bulk changes to this many listings or knives ask first. */
const BULK_CONFIRM_AT = 5
const NARROW_QUERY = '(max-width: 639px)'
/** How long a knife opened from outside stays centred while details load. */
const FOLLOW_MS = 10_000
/** Space above a knife whose details are taller than the screen. */
const REVEAL_GAP = 16

/** The element that scrolls `el`: an overflowing ancestor or the page. */
function scrollParent(el: HTMLElement): HTMLElement {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node)
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      node.scrollHeight > node.clientHeight
    )
      return node
  }
  return (document.scrollingElement as HTMLElement) ?? document.documentElement
}

/**
 * Scroll a knife's row and its open details to the middle of the screen. When
 * they are taller than the screen, the row goes to the top instead.
 */
function centerKnife(
  list: HTMLElement,
  knifeId: string,
  behavior: ScrollBehavior,
): boolean {
  const row = list.querySelector<HTMLElement>(
    `[data-knife-row="${CSS.escape(knifeId)}"]`,
  )
  if (!row) return false
  const detail = list.querySelector<HTMLElement>('[data-price-detail-row]')
  const container = scrollParent(row)
  const page = container === document.scrollingElement
  const viewTop = page ? 0 : container.getBoundingClientRect().top
  const viewHeight = page ? window.innerHeight : container.clientHeight
  const top = row.getBoundingClientRect().top
  const height = (detail ?? row).getBoundingClientRect().bottom - top
  const offset = height <= viewHeight ? (viewHeight - height) / 2 : REVEAL_GAP
  const delta = top - viewTop - offset
  if (Math.abs(delta) >= 2) container.scrollBy({ top: delta, behavior })
  return true
}

const STORAGE = {
  section: 'bladevault.priceDrops.section',
  statusCollapsed: 'bladevault.priceDrops.statusCollapsed',
}

const parseFlag = (raw: string | null) =>
  raw === '1' ? '1' : raw === '0' ? '0' : null

type OverviewState = {
  overview: PriceOverview | null
  /** Knives nothing checks, for the Not monitored tab. */
  unmonitored: UnmonitoredKnife[]
  error: string | null
  /** When the shown data was loaded. */
  loadedAt: number | null
}

/**
 * The overview, refreshed every minute while visible. A failed refresh
 * keeps the last data and reports the error so the page can say it is stale.
 */
function useOverview(version: number) {
  const [state, setState] = useState<OverviewState>({
    overview: null,
    unmonitored: [],
    error: null,
    loadedAt: null,
  })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const response = await fetch('/api/prices/overview', {
          cache: 'no-store',
          signal: controller.signal,
        })
        const data = (await response.json()) as {
          overview?: PriceOverview
          unmonitored?: UnmonitoredKnife[]
          error?: string
        }
        if (controller.signal.aborted) return
        if (!response.ok || !data.overview) {
          const error = data.error ?? 'Could not load price monitoring.'
          setState((previous) => ({ ...previous, error }))
        } else
          setState({
            overview: data.overview,
            unmonitored: data.unmonitored ?? [],
            error: null,
            loadedAt: Date.now(),
          })
      } catch {
        if (!controller.signal.aborted)
          setState((previous) => ({
            ...previous,
            error: 'Could not load price monitoring.',
          }))
      }
    }
    void load()
    return () => controller.abort()
  }, [version, tick])
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') setTick((value) => value + 1)
    }, OVERVIEW_REFRESH_MS)
    return () => clearInterval(timer)
  }, [])
  return { ...state, retry: () => setTick((value) => value + 1) }
}

/** The live queue; polled faster while Check all runs (or was just started). */
function useQueue(fast: boolean, version: number) {
  const [queue, setQueue] = useState<QueueSnapshot | null>(null)
  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const response = await fetch('/api/prices/queue', {
          cache: 'no-store',
        })
        if (!response.ok) return
        const data = (await response.json()) as { queue: QueueSnapshot }
        if (!cancelled) setQueue(data.queue)
      } catch {
        // The indicator is optional.
      }
    }
    void load()
    const timer = setInterval(
      () => {
        if (document.visibilityState === 'visible') void load()
      },
      fast ? PROGRESS_REFRESH_MS : QUEUE_REFRESH_MS,
    )
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [fast, version])
  return queue
}

/**
 * Row charts. Prices only move when a check finishes, so this reloads when
 * the last successful check or `version` changes, not on every poll. A
 * failed load keeps the last charts; rows without one say so.
 */
function usePriceTrends(key: string | null) {
  const [trends, setTrends] = useState<PriceTrends | null>(null)
  useEffect(() => {
    if (key === null) return
    const controller = new AbortController()
    fetch('/api/prices/trends', {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { trends?: PriceTrends } | null) => {
        if (data?.trends) setTrends(data.trends)
      })
      .catch(() => {
        // Charts are optional; the table works without them.
      })
    return () => controller.abort()
  }, [key])
  return trends
}

/** "12 of 38 knives checked", with why the rest may wait. */
function roundText(round: QueueRound, pausedStores: number): string {
  const parts = [
    `${Math.min(round.done, round.knives)} of ${round.knives} ${round.knives === 1 ? 'knife' : 'knives'} checked`,
  ]
  if (pausedStores)
    parts.push(
      `${pausedStores} ${pausedStores === 1 ? 'store is' : 'stores are'} paused after a bot check`,
    )
  else parts.push('every store at its own pace')
  return parts.join(' · ')
}

async function requestCheck(sourceId: number) {
  const response = await fetch('/api/prices/check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scope: 'source', id: sourceId }),
  })
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as {
      error?: string
    }
    throw new Error(data.error ?? 'Could not start the check.')
  }
}

/** Reads a knife's monitoring, or changes it when `update` is given. */
async function requestWatch(
  knifeId: string,
  update?: PriceWatchUpdate,
): Promise<PriceWatchView> {
  const response = await fetch(
    `/api/knives/${encodeURIComponent(knifeId)}/price-watch`,
    update
      ? {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(update),
        }
      : { cache: 'no-store' },
  )
  const data = (await response.json().catch(() => ({}))) as {
    watch?: PriceWatchView
    error?: string
  }
  if (!response.ok || !data.watch)
    throw new Error(data.error ?? 'Could not change monitoring.')
  return data.watch
}

async function updateWatch(knifeId: string, update: PriceWatchUpdate) {
  await requestWatch(knifeId, update)
}

/** A knife's store links, without the other variants Other stores found. */
const ownSources = (watch: PriceWatchView) =>
  watch.sources.filter((source) => !source.variantTitle)

/**
 * Puts a knife back on the schedule. With every store of its own paused the
 * mode alone would check nothing, so those resume too, except links you said
 * are wrong; while one still runs, the paused ones are your choice and stay
 * paused.
 */
async function resumeWatch(knifeId: string): Promise<PriceWatchView> {
  const watch = await requestWatch(knifeId)
  const own = ownSources(watch)
  const paused = own.some((source) => source.enabled)
    ? []
    : own.filter((source) => !source.rejected)
  return requestWatch(knifeId, {
    mode: watch.mode === 'off' ? 'auto' : watch.mode,
    update: paused.map(({ id }) => ({ id, enabled: true })),
  })
}

/** What Resume did; a knife Settings leaves out is still not checked. */
function resumedText(name: string, watch: PriceWatchView): string {
  switch (watch.eligibility.reason) {
    case 'sold':
      return `${name} is on again, but Settings skips sold knives.`
    case 'out_of_scope':
      return `${name} is on again, but it is outside What to monitor in Settings.`
  }
  const own = ownSources(watch)
  if (own.some((source) => source.enabled)) return `${name} is monitored again.`
  return own.length
    ? `${name} is on again, but you marked its store links as wrong. Add another, or turn one on in Manage sources.`
    : `${name} is on again, but it has no store link to check.`
}

/** Runs tasks a few at a time; returns how many failed and the first error. */
async function runEach<T>(items: T[], task: (item: T) => Promise<void>) {
  let failed = 0
  let firstError: string | null = null
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++]
      try {
        await task(item)
      } catch (error) {
        failed += 1
        firstError ??= error instanceof Error ? error.message : String(error)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, items.length) }, worker))
  return { failed, firstError }
}

const MODE_LABEL: Record<PriceWatchMode, string> = {
  auto: 'Auto',
  on: 'Always monitor',
  off: 'Never monitor',
}

type BulkAction =
  { kind: 'check' } | { kind: 'pause' } | { kind: 'mode'; mode: PriceWatchMode }

function knifeName(source: MonitoredSource) {
  return `${source.knife.brand} ${source.knife.name}`.trim()
}

function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })
}

/** The item's regular price for a row chart, when in the chart's currency. */
function regularIn(
  source: MonitoredSource,
  trend: WishlistTrend | undefined,
): number | null {
  return trend && trend.currency === source.currency ? source.paidMinor : null
}

/**
 * The row's price for the chart chip, when it is one the price cell compares
 * with the regular price: not out of stock, not a price a failed check kept.
 */
function chipPriceIn(
  source: MonitoredSource,
  trend: WishlistTrend | undefined,
): number | null {
  return hasBuyablePrice(source) && trend?.currency === source.currency
    ? source.priceMinor
    : null
}

/**
 * The line under the price: the regular price it beats ("~~$294~~ · save
 * $73.50"), how far above it it is, or how old a price a failed check kept.
 * Out of stock says only that: a price nobody can buy is not a sale.
 */
function PriceNote({ source }: { source: MonitoredSource }) {
  if (source.result === 'out_of_stock')
    return source.priceMinor !== null ? <>out of stock</> : null
  if (source.result === 'attention' && source.priceMinor !== null)
    return (
      <>
        {source.priceSeenAt
          ? `as of ${shortDate(source.priceSeenAt)}`
          : 'last known'}
      </>
    )
  if (
    source.priceMinor !== null &&
    source.paidMinor === null &&
    source.currency &&
    source.paidCurrency &&
    source.paidCurrency !== source.currency
  )
    return (
      <CurrencyMismatch
        currency={source.currency}
        paidCurrency={source.paidCurrency}
      />
    )
  const paid = vsPaid(source)
  if (!paid) return null
  if (paid.deltaMinor === 0) return <>regular price</>
  if (paid.deltaMinor < 0)
    return (
      <>
        <s>{money(source.paidMinor, source.currency)}</s> ·{' '}
        <span data-price-save>
          save {money(-paid.deltaMinor, source.currency)}
        </span>
      </>
    )
  return (
    <>
      <span data-price-over>+{money(paid.deltaMinor, source.currency)}</span> vs
      regular
    </>
  )
}

/**
 * The price now, with the regular price under it. The latest small move is
 * left to the knife's large chart. A check that could not read the page keeps the last known price,
 * shown muted with its date so it never passes for a fresh reading.
 */
function PriceCell({ source }: { source: MonitoredSource }) {
  // A price nobody can buy now is greyed: a failed check's kept price, or
  // one of a store that is out of stock.
  const stale =
    (source.result === 'attention' || source.result === 'out_of_stock') &&
    source.priceMinor !== null
  return (
    <div data-price-cell data-stale={stale || undefined}>
      <span data-price-line>
        <b title={stale ? 'Last price read on this page' : undefined}>
          {money(source.priceMinor, source.currency)}
        </b>
      </span>
      <span data-price-note>
        <PriceNote source={source} />
      </span>
    </div>
  )
}

/** Results that are news on their own; drops and rises show as a tag. */
const STATUS_RESULTS = new Set<MonitoredSource['result']>([
  'restocked',
  'out_of_stock',
  'attention',
  'pending',
])

/** At or under the lowest price in the trend's 90 days, after a higher one. */
function atNinetyDayLow(
  source: MonitoredSource,
  trend: WishlistTrend | undefined,
): boolean {
  const price = source.priceMinor
  return Boolean(
    trend &&
    price !== null &&
    trend.currency === source.currency &&
    trend.lowMinor !== null &&
    price <= trend.lowMinor &&
    !STATUS_RESULTS.has(source.result) &&
    // A price that never moved is not news: show it only after a higher one.
    trend.daily.some((value) => value !== null && value > price),
  )
}

/**
 * A row's signals, under the knife: how far its price is from the regular
 * one, its stock or check status and a 90-day low.
 */
function RowSignals({
  source,
  trend,
  gap,
  now,
  canSolve,
  onResolve,
}: {
  source: MonitoredSource
  trend: WishlistTrend | undefined
  /** The row's price against the regular price, when comparable. */
  gap: RegularGap | null
  now: number
  canSolve: boolean | null
  onResolve: () => void
}) {
  const status = STATUS_RESULTS.has(source.result)
  const low = atNinetyDayLow(source, trend)
  const off = gap && gap.direction !== 'flat' ? gap : null
  if (!status && !low && !off) return null
  return (
    <span data-price-signals>
      {off ? (
        <span
          className="pd-badge"
          data-price-signal={off.direction === 'down' ? 'sale' : 'above'}
        >
          {off.direction === 'down'
            ? `On sale −${off.share}%`
            : `+${off.share}% above regular`}
        </span>
      ) : null}
      {status ? (
        <ResultBadge
          source={source}
          now={now}
          onResolve={canSolve ? onResolve : undefined}
          solveUnavailable={
            canSolve === false ? SOLVE_UNAVAILABLE_TEXT : undefined
          }
        />
      ) : null}
      {low ? (
        <span
          className="pd-badge"
          data-price-signal="low"
          title="The lowest price in the last 90 days"
        >
          90-day low
        </span>
      ) : null}
    </span>
  )
}

const iconButton = cn(
  buttonVariants({ variant: 'outline', size: 'icon-sm' }),
  'text-muted-foreground hover:text-foreground',
)

/** Answers and Solve for a listing in trouble, without selecting the row. */
function RowAttention({
  source,
  canSolve,
  attentionBusy,
  onResolve,
  onAttention,
}: {
  source: MonitoredSource
  canSolve: boolean | null
  attentionBusy: boolean
  onResolve: () => void
  onAttention: (request: AttentionActionRequest) => void
}) {
  if (source.result !== 'attention') return null
  const name = knifeName(source)
  const store = storeLabel(source.storeName)
  return (
    <>
      <AttentionButtons
        compact
        sourceId={source.sourceId}
        status={source.status}
        verdict={source.attention}
        label={`${name} at ${store}`}
        busy={attentionBusy}
        onAction={onAttention}
      />
      {canSolve ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`Solve ${store} for ${name} in a browser`}
          title="Solve in browser"
          onClick={(event) => {
            event.stopPropagation()
            onResolve()
          }}
        >
          <AppWindow className="size-3.5" />
        </Button>
      ) : null}
    </>
  )
}

/** Check now, store page and Market tab, without selecting the row. */
function RowActions({
  source,
  checking,
  onCheckNow,
  storePage,
  market,
  stopping,
  onStopMonitoring,
}: {
  source: MonitoredSource
  checking: boolean
  onCheckNow: () => void
  storePage?: boolean
  market?: boolean
  stopping?: boolean
  /** Stops the whole knife, so only its own row offers it. */
  onStopMonitoring?: () => void
}) {
  const name = knifeName(source)
  const store = storeLabel(source.storeName)
  const safeUrl = storePage ? getSafeExternalUrl(source.url) : null
  const stop = (event: React.SyntheticEvent) => event.stopPropagation()
  return (
    <div data-price-row-actions>
      <button
        type="button"
        className={iconButton}
        aria-label={`Check ${name} at ${store} now`}
        title="Check now"
        disabled={checking}
        onClick={(event) => {
          stop(event)
          onCheckNow()
        }}
      >
        {checking ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <RefreshCw className="size-3.5" />
        )}
      </button>
      {onStopMonitoring ? (
        <button
          type="button"
          className={iconButton}
          aria-label={`Stop monitoring ${name}`}
          title="Stop monitoring"
          disabled={stopping}
          onClick={(event) => {
            stop(event)
            onStopMonitoring()
          }}
        >
          {stopping ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <EyeOff className="size-3.5" />
          )}
        </button>
      ) : null}
      {safeUrl ? (
        <a
          href={safeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={iconButton}
          aria-label={`Open the ${store} page for ${name}`}
          title="Store page"
          onClick={stop}
        >
          <ArrowUpRight className="size-3.5" />
        </a>
      ) : null}
      {market ? (
        <Link
          href={`/collection/${encodeURIComponent(source.knife.id)}?tab=market`}
          className={iconButton}
          aria-label={`Open ${name}`}
          title="Open knife"
          onClick={stop}
        >
          <SquareArrowOutUpRight className="size-3.5" />
        </Link>
      ) : null}
    </div>
  )
}

/** How many of the cheapest stores a row lists. */
const BEST_STORES = 3

type RowGroup = {
  sources: MonitoredSource[]
  expanded: boolean
  onToggle: () => void
}

/** "5 of 8 stores": opens the knife's store rows; "+5 more" does the same. */
function StoresToggle({
  name,
  group,
  label,
}: {
  name: string
  group: RowGroup
  label: string
}) {
  return (
    <button
      type="button"
      data-price-stores
      aria-expanded={group.expanded}
      aria-label={`${label}: ${group.expanded ? 'hide' : 'show'} ${group.sources.length} stores for ${name}`}
      onClick={(event) => {
        event.stopPropagation()
        group.onToggle()
      }}
    >
      {label}
      <ChevronRight aria-hidden="true" />
    </button>
  )
}

/**
 * The cheapest stores selling the knife now, each linking to its store
 * page, with the gap to the cheapest; "+N more" opens every store row.
 */
function BestStores({
  lead,
  group,
}: {
  lead: MonitoredSource
  group: RowGroup
}) {
  const name = knifeName(lead)
  const stores = buyableStores(group.sources, lead)
  if (!stores.length)
    return (
      <span data-price-note>
        {lead.result === 'out_of_stock'
          ? 'No store has it in stock'
          : lead.priceMinor !== null
            ? 'No current store price'
            : 'No store price yet'}
      </span>
    )
  const best = stores[0].priceMinor!
  const shown = stores.slice(0, BEST_STORES)
  const more = group.sources.length - shown.length
  return (
    <div data-price-best-stores>
      <ul aria-label={`Cheapest stores for ${name}`}>
        {shown.map((source) => {
          const url = getSafeExternalUrl(source.url)
          const diff = source.priceMinor! - best
          const label = storeLabel(source.storeName)
          const content = (
            <>
              <span data-price-store-name>
                <StoreDot source={source} />
                <span className="truncate">{label}</span>
                {url ? (
                  <ArrowUpRight aria-hidden className="size-3 shrink-0" />
                ) : null}
              </span>
              <b>{money(source.priceMinor, source.currency)}</b>
              <span data-price-store-diff>
                {diff ? `+${money(diff, source.currency)}` : 'best'}
              </span>
            </>
          )
          return (
            <li key={source.sourceId} data-best={!diff || undefined}>
              {url ? (
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={`Open ${label}`}
                  onClick={(event) => event.stopPropagation()}
                >
                  {content}
                </a>
              ) : (
                <span>{content}</span>
              )}
            </li>
          )
        })}
      </ul>
      {more > 0 ? (
        <StoresToggle name={name} group={group} label={`+${more} more`} />
      ) : null}
    </div>
  )
}

/** The store's colour, as its dots on the chart. */
function StoreDot({ source }: { source: MonitoredSource }) {
  return (
    <i
      data-price-store-dot
      aria-hidden
      style={
        {
          '--store-light': storeColor(source.laneKey),
          '--store-dark': storeColor(source.laneKey, true),
        } as CSSProperties
      }
    />
  )
}

/** "90-day $98–$202": the range the price moved in, with the regular price. */
function RangeNote({
  source,
  trend,
}: {
  source: MonitoredSource
  trend: WishlistTrend | undefined
}) {
  if (!trend || !hasBuyablePrice(source) || trend.currency !== source.currency)
    return null
  const bounds = [
    source.priceMinor,
    source.paidMinor,
    trend.lowMinor,
    trend.highMinor,
  ].filter((value): value is number => value !== null)
  const low = Math.min(...bounds)
  const high = Math.max(...bounds)
  if (high <= low) return null
  return (
    <span
      data-price-note
      title="Lowest and highest store price in the last 90 days, with the regular price"
    >
      90-day {wholeMoney(low, source.currency)}–
      {wholeMoney(high, source.currency)}
    </span>
  )
}

/** When a listing was checked, or is checked next on Needs attention. */
function CheckedNote({
  source,
  section,
  paused,
  checkedAt,
  now,
}: {
  source: MonitoredSource
  section: Section
  paused: string | null
  checkedAt: string | null
  now: number
}) {
  if (paused)
    return (
      <span className="inline-flex items-center gap-1.5">
        <StatusDot tone="bad" />
        {paused}
      </span>
    )
  if (section === 'attention')
    return source.nextCheckAt ? (
      <>next check {nextCheckLabel(source.nextCheckAt, now)}</>
    ) : (
      <>no next check</>
    )
  return checkedAt ? (
    <>checked {relativeTime(checkedAt, now)}</>
  ) : (
    <>not checked yet</>
  )
}

type SourceRowProps = {
  source: MonitoredSource
  section: Section
  lanes: Map<string, QueueLane>
  now: number
  checkingNow: boolean
  hourCycle: 'h12' | 'h23'
  canSolve: boolean | null
  onSelect: () => void
  onToggleChecked: () => void
  onResolve: () => void
  onCheckNow: () => void
  attentionBusy: boolean
  onAttention: (request: AttentionActionRequest) => void
}

/** A knife: photo, name and signals, price, cheapest stores and its chart. */
function KnifeRow({
  source,
  section,
  lanes,
  now,
  checkingNow,
  hourCycle,
  canSolve,
  selected,
  checked,
  trend,
  chartStores,
  checkedAt,
  group,
  onSelect,
  onToggleChecked,
  onResolve,
  onCheckNow,
  stopping,
  onStopMonitoring,
  attentionBusy,
  onAttention,
}: SourceRowProps & {
  selected: boolean
  stopping: boolean
  onStopMonitoring: () => void
  /** Ticked for bulk actions: true, false or 'some' for a part group. */
  checked: boolean | 'some'
  /** The knife's best price across all its stores: its signals and chart. */
  trend: WishlistTrend | undefined
  /** Each of the knife's stores' own history, for the chart's dots. */
  chartStores?: readonly RowChartStore[]
  /** The Checked time: the knife's newest check on Recently checked. */
  checkedAt: string | null
  group: RowGroup
}) {
  const name = knifeName(source)
  const store = storeLabel(source.storeName)
  const count = group.sources.length
  const buyable = buyableStores(group.sources, source).length
  const currentMinor = chipPriceIn(source, trend)
  const regularMinor = regularIn(source, trend)
  return (
    <div
      data-price-row={source.result}
      data-knife-row={source.knife.id}
      data-selected={selected || undefined}
      onClick={onSelect}
    >
      <Checkbox
        aria-label={
          count > 1 ? `Select ${name}, ${count} stores` : `Select ${name}`
        }
        checked={checked === true}
        indeterminate={checked === 'some'}
        onClick={(event) => event.stopPropagation()}
        onCheckedChange={onToggleChecked}
      />
      <KnifeThumb
        knife={source.knife}
        className="h-11 w-[60px] rounded-[10px]"
        photoStage
      />
      <div data-price-info>
        <div data-price-title-line>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation()
              onSelect()
            }}
            aria-pressed={selected}
            data-price-name
          >
            {name}
          </button>
          <RowActions
            source={source}
            checking={checkingNow}
            onCheckNow={onCheckNow}
            // The store list links to every store that sells it.
            storePage={!buyable}
            market
            stopping={stopping}
            onStopMonitoring={onStopMonitoring}
          />
        </div>
        {source.knife.subtitle ? (
          <span
            data-price-subtitle
            className="block truncate text-xs text-muted-foreground"
          >
            {source.knife.subtitle}
          </span>
        ) : null}
        <span className="block text-xs text-muted-foreground">
          {count > 1 ? (
            <StoresToggle
              name={name}
              group={group}
              label={`${buyable} of ${count} stores`}
            />
          ) : (
            store
          )}
          {' · '}
          <CheckedNote
            source={source}
            section={section}
            paused={laneNote(lanes, source, hourCycle, now)}
            checkedAt={checkedAt}
            now={now}
          />
        </span>
        <div data-price-pills>
          <RowSignals
            source={source}
            trend={trend}
            gap={regularGap(currentMinor, regularMinor)}
            now={now}
            canSolve={canSolve}
            onResolve={onResolve}
          />
          <RowAttention
            source={source}
            canSolve={canSolve}
            attentionBusy={attentionBusy}
            onResolve={onResolve}
            onAttention={onAttention}
          />
        </div>
      </div>
      <div data-price-price>
        <PriceCell source={source} />
        <RangeNote source={source} trend={trend} />
      </div>
      <div data-price-row-stores>
        <BestStores lead={source} group={group} />
      </div>
      <div data-price-trend>
        <PriceTrend
          trend={trend}
          stores={chartStores}
          currentMinor={currentMinor}
          regularMinor={regularMinor}
        />
      </div>
    </div>
  )
}

/** One store of an expanded knife. */
function StoreRow({
  source,
  section,
  lanes,
  now,
  checkingNow,
  hourCycle,
  canSolve,
  checked,
  bestMinor,
  onSelect,
  onToggleChecked,
  onResolve,
  onCheckNow,
  attentionBusy,
  onAttention,
}: SourceRowProps & {
  checked: boolean
  /** The knife's best price, to say how far above it this store is. */
  bestMinor: number | null
}) {
  const name = knifeName(source)
  const store = storeLabel(source.storeName)
  const aboveBest =
    bestMinor !== null &&
    hasBuyablePrice(source) &&
    source.priceMinor! > bestMinor
      ? source.priceMinor! - bestMinor
      : null
  return (
    <div data-price-store-row={source.result} onClick={onSelect}>
      <Checkbox
        aria-label={`Select ${name} at ${store}`}
        checked={checked}
        onClick={(event) => event.stopPropagation()}
        onCheckedChange={onToggleChecked}
      />
      <button
        type="button"
        data-price-store-name
        onClick={(event) => {
          event.stopPropagation()
          onSelect()
        }}
        aria-label={`${store}: show ${name}`}
      >
        <StoreDot source={source} />
        <span className="truncate">{store}</span>
      </button>
      <PriceCell source={source} />
      <span data-price-note>
        {aboveBest !== null
          ? `+${money(aboveBest, source.currency)} vs best`
          : null}
      </span>
      <div data-price-pills>
        <RowSignals
          source={source}
          trend={undefined}
          gap={null}
          now={now}
          canSolve={canSolve}
          onResolve={onResolve}
        />
        <RowAttention
          source={source}
          canSolve={canSolve}
          attentionBusy={attentionBusy}
          onResolve={onResolve}
          onAttention={onAttention}
        />
      </div>
      <span data-price-note>
        <CheckedNote
          source={source}
          section={section}
          paused={laneNote(lanes, source, hourCycle, now)}
          checkedAt={source.lastCheckedAt}
          now={now}
        />
      </span>
      <RowActions
        source={source}
        checking={checkingNow}
        onCheckNow={onCheckNow}
        storePage
      />
    </div>
  )
}

/** The Pause suggestion under a listing that may be gone for good. */
function RetireRow({
  source,
  selected,
  now,
  onPaused,
}: {
  source: MonitoredSource
  selected: boolean
  now: number
  onPaused: () => void
}) {
  if (!source.retireHint) return null
  return (
    <div data-price-retire-row data-selected={selected || undefined}>
      <RetireHintNotice
        hint={source.retireHint}
        knifeId={source.knife.id}
        sourceId={source.sourceId}
        storeName={source.storeName}
        outOfStockSince={source.since}
        now={now}
        onPaused={onPaused}
        className="max-w-md"
      />
    </div>
  )
}

function laneNote(
  lanes: Map<string, QueueLane>,
  source: SourceSummary,
  hourCycle: 'h12' | 'h23',
  now: number,
) {
  const lane = lanes.get(source.laneKey)
  if (lane?.circuit === 'open' && lane.cooldownUntil)
    return `Store paused until ${clockTime(lane.cooldownUntil, hourCycle, now)}`
  return null
}

function RoundProgress({
  round,
  pausedStores,
}: {
  round: QueueRound
  pausedStores: number
}) {
  const done = Math.min(round.done, round.knives)
  return (
    <div data-price-round={round.trigger} className="mb-4 space-y-1.5">
      <p
        role="status"
        aria-live="polite"
        className="text-sm text-muted-foreground"
      >
        Check all: {roundText(round, pausedStores)}
      </p>
      <div
        role="progressbar"
        aria-label="Check all progress"
        aria-valuemin={0}
        aria-valuemax={round.knives}
        aria-valuenow={done}
        className="h-1.5 max-w-md overflow-hidden rounded-full bg-[var(--bladevault-surface-soft)]"
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-500"
          style={{
            width: `${round.knives ? (done / round.knives) * 100 : 0}%`,
          }}
        />
      </div>
    </div>
  )
}

/** Every order of the list; the default one depends on the tab. */
const SORTS: Array<{ value: string; label: string; sort: Sort }> = [
  { value: 'default', label: 'Default', sort: null },
  {
    value: 'price-asc',
    label: 'Price, low first',
    sort: { key: 'price', dir: 'asc' },
  },
  {
    value: 'price-desc',
    label: 'Price, high first',
    sort: { key: 'price', dir: 'desc' },
  },
  {
    value: 'change-asc',
    label: 'Biggest 30-day drop',
    sort: { key: 'change', dir: 'asc' },
  },
  {
    value: 'change-desc',
    label: 'Biggest 30-day rise',
    sort: { key: 'change', dir: 'desc' },
  },
  {
    value: 'paid-asc',
    label: 'Furthest below regular price',
    sort: { key: 'paid', dir: 'asc' },
  },
  {
    value: 'paid-desc',
    label: 'Furthest above regular price',
    sort: { key: 'paid', dir: 'desc' },
  },
  {
    value: 'checked-desc',
    label: 'Recently checked',
    sort: { key: 'checked', dir: 'desc' },
  },
  {
    value: 'checked-asc',
    label: 'Oldest check first',
    sort: { key: 'checked', dir: 'asc' },
  },
]

/** What the default order is on each tab. */
function sortLabel(
  option: { value: string; label: string } | undefined,
  section: Section,
) {
  if (option && option.value !== 'default') return option.label
  return section === 'drops'
    ? 'Biggest saving'
    : section === 'recent'
      ? 'Newest check'
      : 'By result'
}

function sortValueOf(sort: Sort) {
  return sort ? `${sort.key}-${sort.dir}` : 'default'
}

/**
 * Price Drops: a monitoring status timeline with checks per hour, then every
 * monitored store listing in tabs beside the selected knife's chart and
 * sources. The tab and selected knife live in the URL (`?section=`,
 * `?knife=`).
 */
export function PriceDropsView({
  initialSection,
  initialKnife,
  initialSourceId,
}: {
  initialSection?: string
  initialKnife?: string
  /** The store link a deep link is about (Inbox), asked first. */
  initialSourceId?: number
} = {}) {
  const [version, setVersion] = useState(0)
  const { overview, unmonitored, error, loadedAt, retry } = useOverview(version)
  const trends = usePriceTrends(
    overview ? `${version}|${overview.kpis.lastSuccessAt ?? ''}` : null,
  )
  // The round Check all started, so its end can be announced.
  const [started, setStarted] = useState<number | null>(null)
  const [queueVersion, setQueueVersion] = useState(0)
  const [roundSeen, setRoundSeen] = useState<number | null>(null)
  const queue = useQueue(started !== null || roundSeen !== null, queueVersion)
  const agent = useAgentState(version)
  const now = useMinuteClock()
  const { timeFormat, showFeedback } = useKnives()
  const hourCycle = getHourCycle(timeFormat)
  const canSolve = useSolveInBrowserAvailable()
  const narrow = useMediaQuery(NARROW_QUERY)
  const [storedSection, storeSection] = useStoredValue<Section>(
    STORAGE.section,
    'all',
    parseSection,
  )
  // The URL wins; a deep link to a knife opens All so the knife is listed.
  const [sectionChoice, setSectionChoice] = useState<Section | null>(
    () => parseSection(initialSection) ?? (initialKnife ? 'all' : null),
  )
  const section = sectionChoice ?? storedSection
  // The Supervisor tab sits beside the sections but is not a table filter.
  const [supervisorChoice, setSupervisorChoice] = useState(
    initialSection === 'supervisor',
  )
  const showSupervisor = supervisorChoice && hasAgentActivity(agent.state)
  const [statusCollapsed, setStatusCollapsed] = useStoredValue(
    STORAGE.statusCollapsed,
    '0',
    parseFlag,
  )
  const [query, setQuery] = useState('')
  const [store, setStore] = useState<string>('all')
  const [sort, setSort] = useState<Sort>(null)
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [checked, setChecked] = useState<Set<number>>(() => new Set())
  const [checkingIds, setCheckingIds] = useState<Set<number>>(() => new Set())
  const [solveTarget, setSolveTarget] = useState<SolveTarget | null>(null)
  const [selected, setSelected] = useState<string | null>(initialKnife ?? null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [checking, setChecking] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [attentionBusy, setAttentionBusy] = useState(false)
  const [confirm, setConfirm] = useState<BulkAction | null>(null)
  // Several knives can be stopping or resuming at once.
  const [changing, setChanging] = useState<ReadonlySet<string>>(new Set())
  const markChanging = (knifeId: string, busy: boolean) =>
    setChanging((current) => {
      const next = new Set(current)
      if (busy) next.add(knifeId)
      else next.delete(knifeId)
      return next
    })
  // Knives stopped here and when: hidden until a newer overview leaves them
  // out, so a row never lingers after its Stop monitoring.
  const [stoppedAt, setStoppedAt] = useState<Record<string, number>>({})
  const [undoStop, setUndoStop] = useState<{
    knifeId: string
    name: string
    mode: PriceWatchMode
    keyboard: boolean
  } | null>(null)
  const [undoing, setUndoing] = useState(false)
  // A deep link lands on the knife; a pick on this page scrolls smoothly.
  const scrollTarget = useRef<{ knifeId: string; smooth: boolean } | null>(
    initialKnife ? { knifeId: initialKnife, smooth: false } : null,
  )
  const listRef = useRef<HTMLDivElement>(null)

  const lanes = new Map(
    (queue?.lanes ?? []).map((lane) => [lane.laneKey, lane]),
  )
  const checkingStores =
    queue?.lanes.filter((lane) => lane.checking).length ?? 0
  const pausedStores =
    queue?.lanes.filter((lane) => lane.circuit === 'open').length ?? 0
  const round = queue?.round ?? null
  const retryCount = queue ? queue.retries.waiting + queue.retries.scheduled : 0
  // A round seen running that is gone from the queue has finished, and so
  // has the one Check all started once it is the last round (it may end
  // between two polls). The table then reloads, and Check all says so.
  // Derived from the polled queue, so it is applied while rendering (React's
  // pattern for state that follows other state).
  const startedDone =
    started !== null && !round && queue?.lastRound?.id === started
  if (queue && ((round?.id ?? null) !== roundSeen || startedDone)) {
    if (startedDone) {
      setStarted(null)
      setNotice('Check all finished.')
    }
    if (roundSeen !== null || startedDone) setVersion((value) => value + 1)
    setRoundSeen(round?.id ?? null)
  }

  const monitored = (overview?.monitored ?? []).filter(
    (source) => (stoppedAt[source.knife.id] ?? 0) <= (loadedAt ?? 0),
  )
  const variantsSelling = overview?.variantsSelling ?? []
  const filtered = monitored.filter(
    (source) =>
      (store === 'all' || source.laneKey === store) &&
      matchesQuery(source, query),
  )
  // A row's signals and chart are the knife's, across all its stores.
  const knifeTrendOf = (source: MonitoredSource) =>
    trends?.knives[source.knife.id]
  // Every monitored store of a knife, whatever the tab or search shows, so
  // the chart's dots match its best-price line.
  const knifeSources = new Map<string, MonitoredSource[]>()
  for (const source of monitored) {
    const list = knifeSources.get(source.knife.id) ?? []
    list.push(source)
    knifeSources.set(source.knife.id, list)
  }
  // The chart's dots: each of the knife's stores' own history.
  const chartStoresOf = (sources: MonitoredSource[]) =>
    trends
      ? cachedRowChartStores(
          trends,
          sources.map((source) => source.sourceId).join(','),
          () =>
            sources.flatMap((source) => {
              const trend = trends.sources[String(source.sourceId)]
              return trend
                ? [
                    {
                      key: source.laneKey,
                      label: storeLabel(source.storeName),
                      trend,
                    },
                  ]
                : []
            }),
        )
      : undefined
  const rows = sortRows(
    section,
    sectionRows(section, filtered, monitored, variantsSelling),
    sort,
    (source) => {
      const net = trendNetChange(knifeTrendOf(source))
      return net === null ? null : net * 100
    },
  )
  const showUnmonitored = !showSupervisor && section === 'unmonitored'
  const unmonitoredListed = unmonitoredRows(unmonitored, query)
  const visibleKnives = new Set(
    (section === 'unmonitored' ? unmonitoredListed : rows).map(
      (item) => item.knife.id,
    ),
  )
  const monitoredKnives = new Set(monitored.map((source) => source.knife.id))
  // Details open only for a chosen knife. A selection the current tab hides
  // closes; a knife that is not monitored stays open above the table.
  const selectedKnife =
    selected && (visibleKnives.has(selected) || !monitoredKnives.has(selected))
      ? selected
      : null
  const selectedUnlisted =
    selectedKnife !== null && !visibleKnives.has(selectedKnife)

  // Keep the tab and an explicit selection in the URL without new history.
  useEffect(() => {
    const url = new URL(window.location.href)
    if (supervisorChoice) url.searchParams.set('section', 'supervisor')
    else if (section === 'all') url.searchParams.delete('section')
    else url.searchParams.set('section', section)
    if (selected) url.searchParams.set('knife', selected)
    else url.searchParams.delete('knife')
    if (url.href !== window.location.href)
      window.history.replaceState(null, '', url)
  }, [section, selected, supervisorChoice])

  // Bring a knife chosen outside the table (Inbox link, pin, AI note) to the
  // middle of the screen. Its details, chart and row photos load after the
  // table, so keep it centred while the layout settles, until the user scrolls.
  // The target is cleared only when following ends, so a re-run of this effect
  // (Strict Mode, a refreshed overview) picks it up again.
  useEffect(() => {
    const target = scrollTarget.current
    const list = listRef.current
    if (!target || target.knifeId !== selectedKnife || !overview || !list)
      return
    const knifeId = target.knifeId
    if (!centerKnife(list, knifeId, target.smooth ? 'smooth' : 'instant')) {
      scrollTarget.current = null
      return
    }
    const root = list.closest<HTMLElement>('[data-price-drops]') ?? list
    const timer = setTimeout(finish, FOLLOW_MS)
    // The observer reports once on start; skip it so a smooth scroll runs.
    let started = false
    const observer = new ResizeObserver(() => {
      if (!started) {
        started = true
        return
      }
      centerKnife(list, knifeId, 'instant')
    })
    observer.observe(root)
    const table = list.querySelector('[data-price-list]')
    if (table) observer.observe(table)
    const userEvents = ['wheel', 'touchstart', 'keydown', 'pointerdown']
    for (const type of userEvents)
      window.addEventListener(type, finish, { passive: true, capture: true })
    function detach() {
      clearTimeout(timer)
      observer.disconnect()
      for (const type of userEvents)
        window.removeEventListener(type, finish, { capture: true })
    }
    function finish() {
      if (scrollTarget.current === target) scrollTarget.current = null
      detach()
    }
    return detach
  }, [selectedKnife, overview])

  const changeSection = (value: Section) => {
    setSupervisorChoice(false)
    setSectionChoice(value)
    storeSection(value)
  }

  const selectRow = (knifeId: string) => {
    if (narrow) {
      setSelected(knifeId)
      setSheetOpen(true)
      return
    }
    // A click on the open knife closes its details.
    setSelected(knifeId === selectedKnife ? null : knifeId)
  }

  /** A timeline pin or AI note: clear filters that would hide the knife. */
  const selectFromOutside = (knifeId: string) => {
    if (!visibleKnives.has(knifeId) && monitoredKnives.has(knifeId)) {
      changeSection('all')
      setQuery('')
      setStore('all')
    }
    scrollTarget.current = { knifeId, smooth: true }
    setSelected(knifeId)
    if (narrow) setSheetOpen(true)
  }

  const checkAll = async () => {
    setChecking(true)
    setNotice(null)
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
      if (data.round.knives) setStarted(data.round.id)
      else setNotice('Nothing to check yet.')
      setQueueVersion((value) => value + 1)
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not start checks.')
    } finally {
      setChecking(false)
    }
  }

  const checkOne = async (source: MonitoredSource) => {
    setCheckingIds((ids) => new Set(ids).add(source.sourceId))
    try {
      await requestCheck(source.sourceId)
      setNotice(
        `${knifeName(source)} at ${storeLabel(source.storeName)} is queued. Its store is checked at its own pace.`,
      )
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : 'Could not start the check.',
      )
    } finally {
      setCheckingIds((ids) => {
        const next = new Set(ids)
        next.delete(source.sourceId)
        return next
      })
    }
  }

  const runAttention = async (request: AttentionActionRequest) => {
    setAttentionBusy(true)
    setNotice(null)
    try {
      const { result } = await postAttentionAction(request)
      setNotice(attentionResultText(request, result))
      if (request.sourceIds.length > 1) setChecked(new Set())
      setVersion((value) => value + 1)
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : 'The action did not go through.',
      )
    } finally {
      setAttentionBusy(false)
    }
  }

  const stopMonitoring = async (knifeId: string) => {
    const sources = monitored.filter((source) => source.knife.id === knifeId)
    const keyboard = document.activeElement?.matches(':focus-visible') ?? false
    markChanging(knifeId, true)
    try {
      const { mode } = await requestWatch(knifeId)
      await updateWatch(knifeId, { mode: 'off' })
      setStoppedAt((current) => ({ ...current, [knifeId]: Date.now() }))
      setUndoStop({
        knifeId,
        name: sources.length ? knifeName(sources[0]) : 'This knife',
        // Already stopped elsewhere: Undo still turns monitoring on.
        mode: mode === 'off' ? 'auto' : mode,
        keyboard,
      })
      setChecked((current) => {
        const next = new Set(current)
        for (const source of sources) next.delete(source.sourceId)
        return next
      })
      setSelected((current) => (current === knifeId ? null : current))
      setSheetOpen(false)
      setVersion((value) => value + 1)
      announcePriceDataUpdated()
    } catch (err) {
      showFeedback(
        err instanceof Error ? err.message : 'Could not stop monitoring.',
        'error',
      )
    } finally {
      markChanging(knifeId, false)
    }
  }

  const undoStopMonitoring = async () => {
    if (!undoStop) return
    const { knifeId, mode } = undoStop
    setUndoing(true)
    try {
      // A mode chosen since the Stop is newer than what Undo remembers.
      if ((await requestWatch(knifeId)).mode === 'off')
        await updateWatch(knifeId, { mode })
      // Another knife may have been stopped meanwhile: keep its Undo.
      setUndoStop((current) => (current === undoStop ? null : current))
      setStoppedAt((current) => ({ ...current, [knifeId]: 0 }))
      setVersion((value) => value + 1)
      announcePriceDataUpdated()
    } catch (err) {
      showFeedback(
        err instanceof Error ? err.message : 'Could not undo.',
        'error',
      )
    } finally {
      setUndoing(false)
    }
  }

  const resumeMonitoring = async ({ knife }: UnmonitoredKnife) => {
    markChanging(knife.id, true)
    try {
      const watch = await resumeWatch(knife.id)
      showFeedback(resumedText(`${knife.brand} ${knife.name}`.trim(), watch))
      setUndoStop((current) => (current?.knifeId === knife.id ? null : current))
      setVersion((value) => value + 1)
      announcePriceDataUpdated()
    } catch (err) {
      showFeedback(
        err instanceof Error ? err.message : 'Could not resume monitoring.',
        'error',
      )
    } finally {
      markChanging(knife.id, false)
    }
  }

  const checkedSources = monitored.filter((source) =>
    checked.has(source.sourceId),
  )
  const checkedTrouble = checkedSources.filter(
    (source) => source.result === 'attention',
  )
  const checkedReview = checkedTrouble.filter(
    (source) => source.status === 'needs_review',
  )
  const checkedKnives = [
    ...new Set(checkedSources.map((source) => source.knife.id)),
  ]

  const toggleChecked = (ids: number[]) =>
    setChecked((current) => {
      const next = new Set(current)
      const all = ids.every((id) => next.has(id))
      for (const id of ids) {
        if (all) next.delete(id)
        else next.add(id)
      }
      return next
    })

  const bulkSize = (action: BulkAction) =>
    action.kind === 'mode' ? checkedKnives.length : checkedSources.length

  const runBulk = async (action: BulkAction) => {
    setConfirm(null)
    setBulkBusy(true)
    setNotice(null)
    try {
      let done: { failed: number; firstError: string | null }
      let summary: string
      if (action.kind === 'check') {
        done = await runEach(checkedSources, (source) =>
          requestCheck(source.sourceId),
        )
        summary = `${checkedSources.length - done.failed} ${checkedSources.length === 1 ? 'listing is' : 'listings are'} queued. Each store is checked at its own pace.`
      } else if (action.kind === 'pause') {
        done = await runEach(checkedKnives, (knifeId) =>
          updateWatch(knifeId, {
            update: checkedSources
              .filter((source) => source.knife.id === knifeId)
              .map((source) => ({ id: source.sourceId, enabled: false })),
          }),
        )
        summary = `Paused ${checkedSources.length} ${checkedSources.length === 1 ? 'listing' : 'listings'}. Resume them in each knife's edit mode.`
      } else {
        done = await runEach(checkedKnives, (knifeId) =>
          updateWatch(knifeId, { mode: action.mode }),
        )
        summary = `${checkedKnives.length - done.failed} ${checkedKnives.length === 1 ? 'knife is' : 'knives are'} set to ${MODE_LABEL[action.mode]}.`
      }
      setNotice(
        done.failed
          ? `${summary} ${done.failed} failed: ${done.firstError}`
          : summary,
      )
      if (action.kind !== 'check') setChecked(new Set())
      setVersion((value) => value + 1)
    } finally {
      setBulkBusy(false)
    }
  }

  const startBulk = (action: BulkAction) => {
    if (bulkSize(action) >= BULK_CONFIRM_AT) setConfirm(action)
    else void runBulk(action)
  }

  const header = (
    <PageHeader
      title="Price Drops"
      description="Market prices for knives in your collection, checked gently store by store."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {queue ? (
            <span
              data-price-queue
              className="inline-flex items-center gap-2 rounded-full border border-[var(--bladevault-line)] px-2.5 py-1 text-xs text-muted-foreground"
            >
              <StatusDot tone={checkingStores || round ? 'run' : 'idle'} />
              {!queue.enabled
                ? 'Automatic checks are off'
                : round
                  ? `Check all: ${Math.min(round.done, round.knives)} of ${round.knives} ${round.knives === 1 ? 'knife' : 'knives'}`
                  : checkingStores
                    ? `${checkingStores} ${checkingStores === 1 ? 'store' : 'stores'} checking`
                    : queue.backlog
                      ? 'Waiting for the stores'
                      : 'Up to date'}
              {queue.enabled && queue.backlog ? ` · ${queue.backlog} due` : ''}
              {queue.enabled && retryCount
                ? ` · retry with AI ${retryCount}`
                : ''}
              {overview?.kpis.lastSuccessAt
                ? ` · last check ${relativeTime(overview.kpis.lastSuccessAt, now)}`
                : ''}
            </span>
          ) : null}
          {queue?.scope ? (
            <Link
              href="/settings?tab=prices"
              data-price-scope={queue.scope.kind}
              title="What to monitor: change it in Settings"
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--bladevault-line)] px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground"
            >
              {queue.scope.knives
                ? `${SCOPE_LABEL[queue.scope.kind]} · ${queue.scope.knives} ${queue.scope.knives === 1 ? 'knife' : 'knives'}`
                : queue.scope.kind === 'everything'
                  ? 'Wishlist is empty'
                  : queue.scope.kind === 'wishlist'
                    ? 'Wishlist is empty: nothing is monitored'
                    : 'Wishlist is empty and no knife is chosen: nothing is monitored'}
              <span className="underline">Change</span>
            </Link>
          ) : null}
          {queue?.enabled && queue.collectionPass?.knives ? (
            <span
              data-price-collection-pass
              title="The rest of the collection is checked about once a day, after What to monitor at each store, and notifies only about a super sale."
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--bladevault-line)] px-2.5 py-1 text-xs text-muted-foreground"
            >
              {`Collection: ${Math.min(queue.collectionPass.done, queue.collectionPass.knives)} of ${queue.collectionPass.knives} checked today`}
            </span>
          ) : null}
          <Button
            size="sm"
            onClick={() => void checkAll()}
            disabled={
              checking ||
              round !== null ||
              !overview?.kpis.monitoredKnives ||
              queue?.enabled === false
            }
            aria-describedby={
              queue?.enabled === false ? 'price-checks-off' : undefined
            }
            title={
              queue?.enabled === false
                ? 'Turn on automatic checks in Settings to check every knife.'
                : round
                  ? 'Check all is running: every knife is due at its stores.'
                  : undefined
            }
          >
            {checking || round ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <RefreshCw className="size-3.5" />
            )}
            Check all now
          </Button>
          <PriceExportButton label="Export all" />
        </div>
      }
    />
  )

  if (error && !overview)
    return (
      <div data-price-drops className="w-full">
        {header}
        <p className="text-sm text-destructive">{error}</p>
        <Button size="sm" variant="outline" className="mt-2" onClick={retry}>
          Try again
        </Button>
      </div>
    )
  if (!overview)
    return (
      <div data-price-drops className="w-full">
        {header}
        <div className="grid h-40 place-items-center">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      </div>
    )

  const { kpis } = overview
  const empty = kpis.monitoredKnives === 0 && kpis.knivesWithSources === 0
  const stores = storeOptions(monitored)
  // Not monitored has no store filter, so one left on does not count there.
  const filtering = query.trim() !== '' || (store !== 'all' && !showUnmonitored)
  // A knife's stores are one item: one row per knife, its stores inside.
  const groups = groupByKnife(rows, filtered)
  const visibleIds = rows.map((source) => source.sourceId)
  const allChecked =
    visibleIds.length > 0 && visibleIds.every((id) => checked.has(id))
  const someChecked = !allChecked && visibleIds.some((id) => checked.has(id))

  const selectAll = (
    <label className="inline-flex items-center gap-2.5">
      <Checkbox
        aria-label="Select every listing shown"
        checked={allChecked}
        indeterminate={someChecked}
        onCheckedChange={() =>
          setChecked((current) => {
            const next = new Set(current)
            for (const id of visibleIds) {
              if (allChecked) next.delete(id)
              else next.add(id)
            }
            return next
          })
        }
      />
      {checkedSources.length ? null : 'Select all shown'}
    </label>
  )

  const rowProps = (source: MonitoredSource) => ({
    source,
    section,
    lanes,
    now,
    checkingNow: checkingIds.has(source.sourceId),
    hourCycle,
    canSolve,
    onSelect: () => selectRow(source.knife.id),
    onCheckNow: () => void checkOne(source),
    attentionBusy,
    onAttention: (request: AttentionActionRequest) =>
      void runAttention(request),
    onResolve: () => {
      setSelected(source.knife.id)
      setSolveTarget({
        sourceId: source.sourceId,
        url: source.url,
        storeName: source.storeName,
        status: source.status,
      })
    },
  })

  const renderKnife = (group: KnifeGroup) => {
    const { lead } = group
    const ids = group.sources.map((source) => source.sourceId)
    const ticked = ids.filter((id) => checked.has(id)).length
    return (
      <KnifeRow
        {...rowProps(lead)}
        selected={selectedKnife === group.knifeId}
        checked={ticked === ids.length ? true : ticked ? 'some' : false}
        trend={knifeTrendOf(lead)}
        chartStores={chartStoresOf(knifeSources.get(group.knifeId) ?? [lead])}
        // The knife was checked when any store was.
        checkedAt={
          section === 'recent'
            ? latestCheckedAt(group.sources)
            : lead.lastCheckedAt
        }
        group={{
          sources: group.sources,
          expanded: expanded.has(group.knifeId),
          onToggle: () =>
            setExpanded((current) => {
              const next = new Set(current)
              if (next.has(group.knifeId)) next.delete(group.knifeId)
              else next.add(group.knifeId)
              return next
            }),
        }}
        onToggleChecked={() => toggleChecked(ids)}
        stopping={changing.has(group.knifeId)}
        onStopMonitoring={() => void stopMonitoring(group.knifeId)}
      />
    )
  }

  // On a phone the knife opens in a sheet with its own close button.
  const panel = selectedKnife ? (
    <KnifePricePanel
      key={selectedKnife}
      knifeId={selectedKnife}
      focusSourceId={
        selectedKnife === initialKnife ? initialSourceId : undefined
      }
      // A knife without a table row keeps its own header.
      variant={narrow || selectedUnlisted ? 'page' : 'inline'}
      onClose={narrow ? undefined : () => setSelected(null)}
      onChanged={() => setVersion((value) => value + 1)}
      onAnswered={setNotice}
      stopping={changing.has(selectedKnife)}
      onStopMonitoring={() => void stopMonitoring(selectedKnife)}
    />
  ) : null
  const details = (knifeId: string) =>
    !narrow && panel && knifeId === selectedKnife ? (
      <div role="region" aria-label="Knife prices" data-price-detail-row>
        {panel}
      </div>
    ) : null

  return (
    <div data-price-drops className="w-full">
      {header}
      {error ? (
        <div
          role="status"
          data-price-stale
          className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-[var(--bladevault-line)] bg-[var(--bladevault-surface-soft)] px-3 py-2 text-sm"
        >
          <span>
            Could not refresh prices: {error} Showing data from{' '}
            {loadedAt
              ? relativeTime(new Date(loadedAt).toISOString(), now)
              : 'earlier'}
            .
          </span>
          <Button size="xs" variant="outline" onClick={retry}>
            Retry
          </Button>
        </div>
      ) : null}
      {round ? (
        <RoundProgress round={round} pausedStores={pausedStores} />
      ) : notice ? (
        <p role="status" className="mb-4 text-sm text-muted-foreground">
          {notice}
        </p>
      ) : null}
      {queue && !queue.enabled ? (
        <p
          id="price-checks-off"
          className="mb-4 rounded-lg border border-[var(--bladevault-line)] bg-[var(--bladevault-surface-soft)] px-3 py-2 text-sm"
        >
          Automatic checks are off, so Check all now is unavailable. Check now
          still works per knife and per store.{' '}
          <Link href="/settings?tab=prices" className="underline">
            Turn them on in Settings
          </Link>
          .
        </p>
      ) : null}

      {empty ? (
        <Card>
          <CardContent className="space-y-2 py-6 text-sm">
            <p className="font-medium">No knives are monitored yet.</p>
            <p className="text-muted-foreground">
              Knives with a stored regular price and a product link are checked
              automatically. Add a price to a knife, or open it in edit mode and
              choose Always monitor; you can add up to 10 store URLs per knife.
            </p>
            <Link
              href="/collection"
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              Open the collection
            </Link>
          </CardContent>
        </Card>
      ) : (
        <>
          <AgentStrip controls={agent} now={now} />
          <MonitoringStatus
            overview={overview}
            now={now}
            collapsed={statusCollapsed === '1'}
            onCollapsedChange={(value) => setStatusCollapsed(value ? '1' : '0')}
            onSelect={selectFromOutside}
          />

          <div data-price-toolbar>
            <div role="tablist" aria-label="Price sections" data-price-tabs>
              {SECTIONS.map((value) => {
                const count =
                  value === 'recent'
                    ? null
                    : value === 'unmonitored'
                      ? unmonitoredListed.length
                      : sectionRows(value, filtered, monitored, variantsSelling)
                          .length
                return (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    aria-selected={!showSupervisor && section === value}
                    onClick={() => changeSection(value)}
                    data-price-tab
                  >
                    {SECTION_LABEL[value]}
                    {count ? <span data-price-tab-count>{count}</span> : null}
                  </button>
                )
              })}
              {hasAgentActivity(agent.state) ? (
                <button
                  type="button"
                  role="tab"
                  aria-selected={showSupervisor}
                  onClick={() => setSupervisorChoice(true)}
                  data-price-tab
                >
                  <Bot className="size-3.5" aria-hidden="true" />
                  Supervisor
                </button>
              ) : null}
            </div>
            <div data-price-controls>
              <div data-price-tools className={cn(showSupervisor && 'hidden')}>
                <div className="relative min-w-[12rem] flex-1 sm:w-60 sm:flex-none">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search brand, name, model or store"
                    aria-label="Search monitored knives"
                    className="pl-8"
                  />
                </div>
                {showUnmonitored ? null : (
                  <>
                    <Select
                      value={store}
                      onValueChange={(value) => setStore(value ?? 'all')}
                    >
                      <SelectTrigger
                        aria-label="Filter by store"
                        className="max-w-[14rem]"
                      >
                        <SelectValue>
                          {store === 'all'
                            ? 'All stores'
                            : (stores.find((option) => option.laneKey === store)
                                ?.label ?? 'All stores')}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All stores</SelectItem>
                        {stores.map((option) => (
                          <SelectItem
                            key={option.laneKey}
                            value={option.laneKey}
                          >
                            {option.label} · {option.count}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select
                      value={sortValueOf(sort)}
                      onValueChange={(value) =>
                        setSort(
                          SORTS.find((option) => option.value === value)
                            ?.sort ?? null,
                        )
                      }
                    >
                      <SelectTrigger aria-label="Sort listings">
                        <SelectValue>
                          {sortLabel(
                            SORTS.find(
                              (option) => option.value === sortValueOf(sort),
                            ),
                            section,
                          )}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {SORTS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {sortLabel(option, section)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </>
                )}
                {filtering ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setQuery('')
                      setStore('all')
                    }}
                  >
                    Clear filters
                  </Button>
                ) : null}
              </div>
              <Link
                href="/settings?tab=prices"
                className={cn(
                  buttonVariants({ variant: 'outline', size: 'icon' }),
                  'text-muted-foreground',
                )}
                aria-label="Monitoring settings"
                title="Monitoring settings"
              >
                <SlidersHorizontal className="size-4" />
              </Link>
            </div>
          </div>
          <Card data-price-table className="gap-0 overflow-hidden py-0">
            {checkedSources.length && !showSupervisor && !showUnmonitored ? (
              <div
                data-price-bulk
                role="toolbar"
                aria-label="Bulk actions"
                data-price-select
              >
                {selectAll}
                <span className="font-medium">
                  {checkedSources.length}{' '}
                  {checkedSources.length === 1 ? 'listing' : 'listings'}{' '}
                  selected
                </span>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={bulkBusy}
                  onClick={() => startBulk({ kind: 'check' })}
                >
                  Check now
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={bulkBusy}
                  onClick={() => startBulk({ kind: 'pause' })}
                >
                  Pause
                </Button>
                {checkedTrouble.length ? (
                  <>
                    <LaterMenu
                      disabled={bulkBusy || attentionBusy}
                      label="Check the selected pages again later"
                      onLater={(days) =>
                        void runAttention({
                          action: 'snooze',
                          days,
                          sourceIds: checkedTrouble.map(
                            (source) => source.sourceId,
                          ),
                        })
                      }
                    />
                    {checkedReview.length ? (
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={bulkBusy || attentionBusy}
                        title="Confirm the prices AI doubts on the selected pages"
                        onClick={() =>
                          void runAttention({
                            action: 'accept',
                            sourceIds: checkedReview.map(
                              (source) => source.sourceId,
                            ),
                          })
                        }
                      >
                        Price is right ({checkedReview.length})
                      </Button>
                    ) : null}
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={bulkBusy || attentionBusy}
                      title="Remove the selected store pages; the knife's own product link is paused instead"
                      onClick={() =>
                        void runAttention({
                          action: 'remove',
                          sourceIds: checkedTrouble.map(
                            (source) => source.sourceId,
                          ),
                        })
                      }
                    >
                      Remove
                    </Button>
                  </>
                ) : null}
                <Select
                  value={null}
                  onValueChange={(value) => {
                    if (value)
                      startBulk({
                        kind: 'mode',
                        mode: value as PriceWatchMode,
                      })
                  }}
                  disabled={bulkBusy}
                >
                  <SelectTrigger size="sm" aria-label="Set monitoring mode">
                    <SelectValue placeholder="Set mode…" />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(MODE_LABEL) as PriceWatchMode[]).map(
                      (mode) => (
                        <SelectItem key={mode} value={mode}>
                          {MODE_LABEL[mode]}
                        </SelectItem>
                      ),
                    )}
                  </SelectContent>
                </Select>
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={bulkBusy}
                  onClick={() => setChecked(new Set())}
                >
                  Clear selection
                </Button>
                {bulkBusy ? (
                  <Loader2
                    className="size-3.5 animate-spin text-muted-foreground"
                    aria-label="Working"
                  />
                ) : null}
              </div>
            ) : rows.length && !showSupervisor ? (
              <div data-price-select>{selectAll}</div>
            ) : null}
            {showSupervisor ? (
              <div role="tabpanel" aria-label="Supervisor">
                <AgentActivity
                  controls={agent}
                  onSelect={(knifeId) => {
                    setSupervisorChoice(false)
                    selectFromOutside(knifeId)
                  }}
                />
              </div>
            ) : (
              <div>
                {!narrow && selectedUnlisted && panel ? (
                  <section
                    aria-label="Knife prices"
                    data-price-detail-unlisted
                    className="mx-3 mb-3 rounded-lg border border-[var(--bladevault-line)] bg-[var(--bladevault-surface-soft)] p-4"
                  >
                    {panel}
                  </section>
                ) : null}
                <div
                  ref={listRef}
                  role="tabpanel"
                  aria-label={SECTION_LABEL[section]}
                  className="min-w-0"
                >
                  {showUnmonitored && unmonitoredListed.length ? (
                    <ul data-price-list>
                      {unmonitoredListed.map((item) => (
                        <li key={item.knife.id}>
                          <UnmonitoredRow
                            item={item}
                            now={now}
                            selected={selectedKnife === item.knife.id}
                            resuming={changing.has(item.knife.id)}
                            onSelect={() => selectRow(item.knife.id)}
                            onResume={() => void resumeMonitoring(item)}
                          />
                          {details(item.knife.id)}
                        </li>
                      ))}
                    </ul>
                  ) : rows.length ? (
                    <ul data-price-list>
                      {groups.map((group) => (
                        <li key={group.knifeId}>
                          {renderKnife(group)}
                          {expanded.has(group.knifeId) &&
                          group.sources.length > 1 ? (
                            <div data-price-store-rows>
                              {group.sources.map((source) => (
                                <StoreRow
                                  key={source.sourceId}
                                  {...rowProps(source)}
                                  checked={checked.has(source.sourceId)}
                                  bestMinor={
                                    hasBuyablePrice(group.lead) &&
                                    group.lead.currency === source.currency
                                      ? group.lead.priceMinor
                                      : null
                                  }
                                  onToggleChecked={() =>
                                    toggleChecked([source.sourceId])
                                  }
                                />
                              ))}
                            </div>
                          ) : null}
                          {/* Needs attention keeps the Pause suggestion of
                              each store that may be gone for good. */}
                          {section === 'attention'
                            ? group.sources.map((source) => (
                                <RetireRow
                                  key={`${source.sourceId}-retire`}
                                  source={source}
                                  selected={selectedKnife === source.knife.id}
                                  now={now}
                                  onPaused={() =>
                                    setVersion((value) => value + 1)
                                  }
                                />
                              ))
                            : null}
                          {details(group.knifeId)}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="px-4 py-6 text-sm text-muted-foreground">
                      {filtering
                        ? 'Nothing here matches the search or store filter.'
                        : EMPTY_TEXT[section]}
                    </p>
                  )}
                </div>
              </div>
            )}
          </Card>
        </>
      )}
      <Dialog
        open={narrow && sheetOpen && Boolean(panel)}
        onOpenChange={(open) => {
          if (!open) setSheetOpen(false)
        }}
      >
        <DialogContent
          data-price-sheet
          className="top-auto bottom-0 max-h-[88dvh] grid-cols-[minmax(0,1fr)] max-w-full translate-y-0 overflow-y-auto rounded-b-none pt-10 sm:max-w-full"
        >
          <DialogTitle className="sr-only">Knife prices</DialogTitle>
          {panel}
        </DialogContent>
      </Dialog>
      <Dialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {confirm?.kind === 'check'
                ? `Check ${checkedSources.length} listings now?`
                : confirm?.kind === 'pause'
                  ? `Pause ${checkedSources.length} listings?`
                  : confirm?.kind === 'mode'
                    ? `Set ${checkedKnives.length} knives to ${MODE_LABEL[confirm.mode]}?`
                    : ''}
            </DialogTitle>
            <DialogDescription>
              {confirm?.kind === 'check'
                ? 'They join each store’s queue and are checked one at a time per store, so this can take a while.'
                : confirm?.kind === 'pause'
                  ? 'Paused listings are not checked and leave this list. Resume them in each knife’s edit mode.'
                  : confirm?.kind === 'mode' && confirm.mode === 'off'
                    ? 'These knives stop being monitored and leave this list. Their price history is kept.'
                    : 'This changes how each knife is monitored. You can change it back in edit mode.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (confirm) void runBulk(confirm)
              }}
            >
              {confirm?.kind === 'check'
                ? 'Check now'
                : confirm?.kind === 'pause'
                  ? 'Pause'
                  : 'Change mode'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <SolveInBrowserDialog
        target={solveTarget}
        onClose={() => setSolveTarget(null)}
        onSolved={() => setVersion((value) => value + 1)}
      />
      {undoStop ? (
        <UndoToast
          key={undoStop.knifeId}
          message={`${undoStop.name} is no longer monitored. Its price history is kept.`}
          busy={undoing}
          takeFocus={undoStop.keyboard}
          onUndo={() => void undoStopMonitoring()}
          onExpire={() => setUndoStop(null)}
        />
      ) : null}
    </div>
  )
}
