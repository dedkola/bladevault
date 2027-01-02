'use client'

import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import Link from 'next/link'
import { Popover } from '@base-ui/react/popover'
import {
  ArrowUpRight,
  ChartLine,
  Heart,
  Plus,
  RefreshCw,
  ShoppingBag,
  X,
} from 'lucide-react'
import Image from '@/components/vault-image'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { UprightKnifePhoto } from '@/components/upright-knife-photo'
import {
  KnifeStoresList,
  knifeStoresLabel,
} from '@/components/price-drops/knife-stores-list'
import {
  durationLabel,
  money,
  relativeTime,
  wholeMoney,
} from '@/components/price-drops/price-format'
import {
  regularChipLabel,
  regularGap,
} from '@/components/price-drops/price-trend'
import { RowPriceChart } from '@/components/price-drops/row-price-chart'
import {
  cachedRowChartStores,
  rowChartDirection,
  type RowChartStore,
} from '@/components/price-drops/row-price-chart-model'
import { useMinuteClock } from '@/components/price-drops/price-ui'
import { useKnives } from '@/components/providers/knives-provider'
import { useMarket } from '@/components/providers/market-provider'
import { useWishlist } from '@/components/providers/wishlist-provider'
import { MarkBoughtDialog } from '@/components/wishlist/mark-bought-dialog'
import { PlannedPurchaseHint } from '@/components/wishlist/planned-purchase-hint'
import { WishlistNewsStrip } from '@/components/wishlist/wishlist-news'
import {
  LeftOutKnives,
  OrderBar,
  StoreDot,
  StorePicker,
} from '@/components/wishlist/wishlist-store-order'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { getImageUrl, type Knife } from '@/lib/data'
import { getSafeExternalUrl } from '@/lib/external-url'
import {
  announcePriceDataUpdated,
  type KnifeMarketSummary,
} from '@/lib/market-status'
import { parseStoredPrice, toMinorUnits } from '@/lib/price-monitor/money'
import type { KnifeStoreEntry } from '@/lib/price-monitor/shared'
import { revealFocusedItem } from '@/lib/reveal-focused-item'
import {
  WISHLIST_DEAL_LABELS,
  WISHLIST_DEALS,
  isOldPrice,
  priceChange,
  rangePosition,
  wishlistDeal,
  wishlistGonePrices,
  wishlistMoves,
  wishlistStorePrices,
  wishlistDayTicks,
  wishlistTrackedDays,
  wishlistTrendDirection,
  type PriceTrends,
  type WishlistDeal,
  type WishlistItem,
  type WishlistMove,
  type WishlistStorePrice,
  type WishlistTrend,
} from '@/lib/wishlist'
import {
  leftOutReason,
  orderStores,
  storeOrder,
  storePriceFor,
} from '@/lib/wishlist-order'
import {
  knifeSpecLine,
  ownedByModel,
  ownedVersions,
  versionNovelty,
} from '@/lib/wishlist-variants'
import './wishlist.css'

type Row = {
  item: WishlistItem
  knife: Knife
  summary: KnifeMarketSummary | undefined
  trend: WishlistTrend | undefined
  /** Best store price when known, else the knife's regular price. */
  priceMinor: number | null
  currency: string | null
  live: boolean
  /** Regular price in `currency`, when comparable. */
  regularMinor: number | null
  /** Store price vs regular price: -0.2 is 20% below. */
  vsRegular: number | null
  /** Price range: 90-day store low/high, today's and regular price. */
  rangeLow: number | null
  rangeHigh: number | null
  /** Where today's price sits in that range, 0 = low, 1 = high. */
  rangePos: number | null
  deal: WishlistDeal
  /** Other versions of the model in the collection. */
  owned: Knife[]
  /** What this one would add to them: "first in S35VN". */
  novelty: string
  /** Stores selling it now in `currency`, cheapest first. */
  prices: WishlistStorePrice[]
  /** Set by `atStore`: the row shows this store's price, not the best one. */
  pick?: { price: WishlistStorePrice; best: WishlistStorePrice; base: Row }
}

const DEFAULT_CURRENCY = 'USD'

function buildRow(
  item: WishlistItem,
  knife: Knife,
  summary: KnifeMarketSummary | undefined,
  trend: WishlistTrend | undefined,
  owned: Knife[],
  stores: readonly KnifeStoreEntry[] | undefined,
): Row {
  let priceMinor: number | null = null,
    currency: string | null = null,
    regularMinor: number | null = null,
    live = false
  if (summary?.bestPriceMinor != null && summary.currency) {
    priceMinor = summary.bestPriceMinor
    currency = summary.currency
    regularMinor = summary.paidMinor
    live = true
  } else {
    const regular = parseStoredPrice(knife.specs.price)
    if (regular) {
      currency = regular.currency || DEFAULT_CURRENCY
      priceMinor = toMinorUnits(regular.amount, currency)
      regularMinor = priceMinor
    }
  }
  const vsRegular = live ? priceChange(priceMinor, regularMinor) : null
  const sameCurrency = live && trend?.currency === currency
  // The regular price widens the range, so a discount shows in it even
  // before the store history has moved.
  const bounds = live
    ? [
        priceMinor,
        regularMinor,
        sameCurrency ? trend!.lowMinor : null,
        sameCurrency ? trend!.highMinor : null,
      ].filter((value): value is number => value !== null)
    : []
  const rangeLow = bounds.length ? Math.min(...bounds) : null,
    rangeHigh = bounds.length ? Math.max(...bounds) : null
  return {
    item,
    knife,
    summary,
    trend,
    priceMinor,
    currency,
    live,
    regularMinor,
    vsRegular,
    rangeLow,
    rangeHigh,
    rangePos: rangePosition(priceMinor, rangeLow, rangeHigh),
    deal: wishlistDeal({
      live,
      outOfStock: Boolean(summary?.outOfStock),
      vsRegular,
    }),
    owned,
    novelty: versionNovelty(knife, owned),
    prices: wishlistStorePrices(stores, currency),
  }
}

/**
 * The row as an order from one store: its price, discount and deal are that
 * store's. The 90-day range stays the one of the best prices, and so does
 * the chart, which draws `pick.base`.
 */
function atStore(base: Row, price: WishlistStorePrice): Row {
  const best = base.prices[0]
  const vsRegular = priceChange(price.priceMinor, base.regularMinor)
  return {
    ...base,
    pick: { price, best, base },
    // Drops and restocks are news about the best price.
    summary:
      base.summary && price.priceMinor > best.priceMinor
        ? { ...base.summary, droppedAt: null, restockedAt: null }
        : base.summary,
    priceMinor: price.priceMinor,
    live: true,
    vsRegular,
    rangePos: rangePosition(price.priceMinor, base.rangeLow, base.rangeHigh),
    deal: wishlistDeal({ live: true, outOfStock: false, vsRegular }),
  }
}

/** The knives `store` sells now, at its prices; all rows when it has none. */
function rowsAtStore(rows: Row[], store: string | null): Row[] {
  if (store === null) return rows
  const sold = rows.flatMap((row) => {
    const price = storePriceFor(row, store)
    return price ? [atStore(row, price)] : []
  })
  return sold.length ? sold : rows
}

/** Biggest discount first, then closest to the 90-day low, then newest. */
function compareDeals(a: Row, b: Row): number {
  return (
    (a.vsRegular ?? Number.POSITIVE_INFINITY) -
      (b.vsRegular ?? Number.POSITIVE_INFINITY) ||
    (a.rangePos ?? Number.POSITIVE_INFINITY) -
      (b.rangePos ?? Number.POSITIVE_INFINITY) ||
    b.item.addedAt.localeCompare(a.item.addedAt)
  )
}

function mostCommonCurrency(rows: Row[]): string {
  const counts = new Map<string, number>()
  for (const row of rows)
    if (row.currency)
      counts.set(row.currency, (counts.get(row.currency) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? DEFAULT_CURRENCY
}

/** "−20%", "+5%", "±0%". */
function pct(value: number): string {
  const rounded = Math.round(value * 100)
  if (!rounded) return '±0%'
  return `${rounded < 0 ? '−' : '+'}${Math.abs(rounded)}%`
}

function knifeTitle(knife: Knife) {
  return [knife.brand, knife.name].filter(Boolean).join(' ')
}

/** "Benchmade Bugout, 535 · S30V", which names one version. */
function orderTitle(knife: Knife) {
  return [knifeTitle(knife), knifeSpecLine(knife)].filter(Boolean).join(', ')
}

/** "A4502 · 154CM · Titanium · Stonewash", which tells versions apart. */
function SpecLine({ knife }: { knife: Knife }) {
  const line = knifeSpecLine(knife)
  return line ? <span data-wishlist-specs>{line}</span> : null
}

function storesLabel(sources: number) {
  return `${sources} ${sources === 1 ? 'store' : 'stores'}`
}

/**
 * "3 of 6 stores" (or `label`, e.g. "+2 more"): opens where the knife is
 * sold, store by store (its store links, and what Other stores found at
 * each searched store).
 */
function StoresButton({ row, label }: { row: Row; label?: string }) {
  const { stores } = useWishlist()
  const now = useMinuteClock()
  const entries = stores[row.knife.id]
  if (!entries)
    return label ? null : (
      <>
        {row.summary?.sources
          ? storesLabel(row.summary.sources)
          : 'No store links'}
      </>
    )
  const storesText = knifeStoresLabel(entries)
  return (
    <RowPopover
      trigger={label ?? storesText}
      triggerLabel={
        label
          ? `${label} stores for ${knifeTitle(row.knife)}: show each store`
          : `${storesText} for ${knifeTitle(row.knife)}: show each store`
      }
      title={`Stores for ${row.knife.name}`}
    >
      <KnifeStoresList entries={entries} now={now} />
    </RowPopover>
  )
}

/** A dotted text button in a row that opens a small list. */
function RowPopover({
  trigger,
  triggerLabel,
  title,
  children,
}: {
  trigger: string
  triggerLabel: string
  title: string
  children: ReactNode
}) {
  return (
    <Popover.Root>
      <Popover.Trigger
        type="button"
        data-wishlist-stores
        aria-label={triggerLabel}
      >
        {trigger}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          side="bottom"
          align="start"
          sideOffset={6}
          className="z-50"
        >
          <Popover.Popup
            data-wishlist-stores-popup
            className="max-h-[min(28rem,calc(100vh-2rem))] w-80 max-w-[calc(100vw-2rem)] overflow-auto rounded-xl border border-[var(--bladevault-line)] bg-popover p-3 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
          >
            <Popover.Title className="mb-2 text-sm font-semibold">
              {title}
            </Popover.Title>
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

/**
 * "You own 3, first in S35VN": the versions of this model already in the
 * collection, with their photos, and what this one would add.
 */
function OwnedVersions({ row }: { row: Row }) {
  const { owned, novelty, knife } = row
  if (!owned.length) return null
  return (
    <>
      {' · '}
      <RowPopover
        trigger={`You own ${owned.length}`}
        triggerLabel={`You own ${owned.length} of ${knifeTitle(knife)}: show ${owned.length === 1 ? 'it' : 'them'}`}
        title={`${knifeTitle(knife)} you own`}
      >
        <ul data-wishlist-owned>
          {owned.map((other) => (
            <li key={other.id}>
              <Link href={`/collection/${encodeURIComponent(other.id)}`}>
                <Thumb knife={other} size="xs" />
                <span>
                  {knifeSpecLine(other, { finish: false }) || other.name}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </RowPopover>
      {novelty && `, ${novelty}`}
    </>
  )
}

/* ---------- small pieces ---------- */

function Thumb({ knife, size }: { knife: Knife; size: 'xs' | 'sm' | 'lg' }) {
  const image = knife.images[0]
  return (
    <span data-wishlist-thumb={size} data-photo-stage>
      {image ? (
        <Image
          src={getImageUrl(image)}
          alt=""
          width={size === 'lg' ? 320 : 160}
          height={size === 'lg' ? 200 : 100}
        />
      ) : (
        <Heart aria-hidden className="size-5 opacity-30" />
      )}
    </span>
  )
}

/** The knife standing upright; the photo as it is when it cannot be turned. */
function RowPhoto({ knife }: { knife: Knife }) {
  return (
    <UprightKnifePhoto image={knife.images[0]}>
      <Thumb knife={knife} size="sm" />
    </UprightKnifePhoto>
  )
}

function isAtLow(row: Row): boolean {
  const low = row.trend?.lowMinor
  return Boolean(
    row.live &&
    low != null &&
    row.trend?.currency === row.currency &&
    row.priceMinor !== null &&
    row.priceMinor <= low &&
    // A price that never moved is not news: show it only after a higher one.
    row.trend?.daily.some((value) => value !== null && value > row.priceMinor!),
  )
}

/** Sale, 90-day low, recent drop and stock badges for one knife. */
function DealPills({ row }: { row: Row }) {
  const now = useMinuteClock()
  const { summary, deal, vsRegular } = row
  if (deal === 'out')
    return <span data-wishlist-signal="out">Out of stock</span>
  return (
    <>
      {deal === 'sale' && vsRegular !== null && (
        <span data-wishlist-signal="sale">On sale {pct(vsRegular)}</span>
      )}
      {deal === 'above' && vsRegular !== null && (
        <span data-wishlist-signal="above">{pct(vsRegular)} above regular</span>
      )}
      {isAtLow(row) && <span data-wishlist-signal="low">90-day low</span>}
      {summary?.droppedAt ? (
        <span
          data-wishlist-signal="drop"
          title={`Price dropped ${relativeTime(summary.droppedAt, now)}`}
        >
          ↓{' '}
          {summary.dropPct !== null
            ? `${Math.round(Math.abs(summary.dropPct))}% `
            : ''}
          {relativeTime(summary.droppedAt, now, 'short')}
        </span>
      ) : summary?.restockedAt ? (
        <span data-wishlist-signal="restock">Back in stock</span>
      ) : null}
    </>
  )
}

/** "21 Nov" for the snapshot that introduced a move. */
function moveDate(at: number): string {
  return new Date(at).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
  })
}

/** "↓ $40.50 · 21 Nov". */
function moveLabel(move: WishlistMove, currency: string | null): string {
  return `${move.delta < 0 ? '↓' : '↑'} ${money(Math.abs(move.delta), currency)} · ${moveDate(move.at)}`
}

/** "▼ 20%" for the net change over the chart window; "<1%" for tiny moves. */
function chipLabel(net: number, base: number): string {
  if (!net) return '0%'
  const share = Math.round((Math.abs(net) / base) * 100)
  return `${net < 0 ? '▼' : '▲'} ${share ? `${share}%` : '<1%'}`
}

/**
 * Each store link's own 30-day history, by source id: the row charts'
 * dots. Loaded once per wishlist load; the charts work without it.
 */
const SourceTrendsContext = createContext<PriceTrends | null>(null)

function useSourceTrends(reloadKey: unknown): PriceTrends | null {
  const [trends, setTrends] = useState<PriceTrends | null>(null)
  useEffect(() => {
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
        // Dots are optional; the chart draws the best price without them.
      })
    return () => controller.abort()
  }, [reloadKey])
  return trends
}

const NO_STORES: RowChartStore[] = []

/**
 * Best store price while the knife has been tracked, as on Price Drops
 * (see `rowChartOption`): a filled area coloured by its latest move, a dot
 * in the store's colour for every store reading (the store list beside it
 * uses the same colours). Hovering lists every store's price at that
 * moment. Above the chart: how far the price is from the regular price and
 * the last move; under it, a mark per day, so a two-day chart does not read
 * like a month. The chart takes the rest of the row's width.
 */
function Sparkline({ row }: { row: Row }) {
  const { stores } = useWishlist()
  const sourceTrends = useContext(SourceTrendsContext)
  const trend = row.trend
  if (!trend) return <span data-wishlist-spark-empty>Not tracked yet</span>
  const priced = trend.steps.filter(
    (step): step is { at: number; price: number } => step.price !== null,
  )
  // Tracked, but no store has shown a price inside the window. Prices shown
  // while out of stock still chart: the chart is price history.
  if (!priced.length && !trend.readings?.length)
    return <span data-wishlist-spark-empty>No price yet</span>

  const regular =
    row.regularMinor !== null && row.currency === trend.currency
      ? row.regularMinor
      : null
  const entries = stores[row.knife.id] ?? []
  const chartStores = sourceTrends
    ? cachedRowChartStores(
        sourceTrends,
        entries.map((entry) => entry.source?.id ?? '').join(','),
        () =>
          entries.flatMap((entry) => {
            const own = entry.source && sourceTrends.sources[entry.source.id]
            return own
              ? [{ key: entry.laneKey, label: entry.label, trend: own }]
              : []
          }),
      )
    : NO_STORES

  const days = wishlistTrackedDays(trend)
  const dayText = `${days} ${days === 1 ? 'day' : 'days'}`
  const moves = wishlistMoves(trend)
  const change = moves.at(-1)
  const current = trend.steps[trend.steps.length - 1].price
  const stockNote =
    current !== null
      ? ''
      : row.summary?.outOfStock
        ? ', out of stock now'
        : ', no price now'
  const net = priced.length
    ? priced[priced.length - 1].price - priced[0].price
    : 0
  // The chip reads against the regular price, when there is one.
  const gap = regularGap(
    row.live && !row.summary?.outOfStock ? row.priceMinor : null,
    regular,
  )
  const ticks = wishlistDayTicks(trend)
  const summary = moves.length
    ? `net ${net < 0 ? 'down' : 'up'} ${money(Math.abs(net), trend.currency)}, last change ${change!.delta < 0 ? 'down' : 'up'} ${money(Math.abs(change!.delta), trend.currency)} on ${moveDate(change!.at)}`
    : 'no price change'

  return (
    <div data-wishlist-spark-cell>
      <div data-wishlist-spark-head>
        {gap ? (
          <span>
            <span
              data-wishlist-spark-chip={gap.direction}
              data-wishlist-savings={gap.direction === 'down' || undefined}
              title={
                gap.direction === 'flat'
                  ? `At the regular price ${money(regular, trend.currency)}`
                  : `${money(Math.abs(gap.delta), trend.currency)} (${gap.share}%) ${gap.direction === 'down' ? 'below' : 'above'} the regular price ${money(regular, trend.currency)}`
              }
            >
              {regularChipLabel(gap, trend.currency)}
            </span>
            {gap.direction !== 'flat' && (
              <span data-wishlist-spark-note>
                {' '}
                {gap.direction === 'down' ? 'below' : 'above'} your price
              </span>
            )}
          </span>
        ) : (
          <span
            data-wishlist-spark-chip={wishlistTrendDirection(moves)}
            title={
              net
                ? `${net < 0 ? 'Down' : 'Up'} ${money(Math.abs(net), trend.currency)} over ${dayText}`
                : `No price change over ${dayText}`
            }
          >
            {chipLabel(net, priced[0]?.price ?? 0)}
          </span>
        )}
        {change ? (
          <span data-wishlist-spark-note>
            Last move{' '}
            <span data-wishlist-change={change.delta < 0 ? 'down' : 'up'}>
              {moveLabel(change, trend.currency)}
            </span>
          </span>
        ) : (
          <span data-wishlist-spark-note>No price change</span>
        )}
      </div>
      <div
        data-wishlist-spark-box
        data-wishlist-spark={rowChartDirection(trend)}
      >
        <div data-wishlist-spark-grid aria-hidden>
          {ticks.map((tick) => (
            <span key={tick.at} style={{ left: `${tick.left}%` }} />
          ))}
        </div>
        <RowPriceChart
          trend={trend}
          stores={chartStores}
          regularMinor={regular}
          ariaLabel={`Best store price over ${dayText}: ${summary}${stockNote}`}
        />
      </div>
      <div data-wishlist-spark-ticks aria-hidden>
        {ticks.map((tick) => (
          <span
            key={tick.at}
            style={{
              left: `${tick.left}%`,
              transform: `translateX(-${tick.left}%)`,
            }}
          >
            {tick.label}
          </span>
        ))}
      </div>
    </div>
  )
}

/** "4 d", "37 h", "12 min", or "now" in the first minute. */
function ageLabel(seenAt: string, now: number): string {
  const age = now - Date.parse(seenAt)
  return age < 60_000 ? 'now' : durationLabel(age)
}

/** "4 d ago", or "just now" in the first minute. */
function agoLabel(seenAt: string, now: number): string {
  const label = ageLabel(seenAt, now)
  return label === 'now' ? 'just now' : `${label} ago`
}

/** How long ago the store showed its price; brown once that is old. */
function StoreAge({ price, now }: { price: WishlistStorePrice; now: number }) {
  if (!price.seenAt) return <span data-wishlist-store-age />
  return (
    <span
      data-wishlist-store-age
      data-old={isOldPrice(price.seenAt, now) || undefined}
      title={`Price seen ${relativeTime(price.seenAt, now)}`}
    >
      <span aria-hidden>{ageLabel(price.seenAt, now)}</span>
      <span className="sr-only">
        price seen {relativeTime(price.seenAt, now)}
        {price.queued && ', waiting for a new check'}
      </span>
    </span>
  )
}

/**
 * Checks every store of the knife now. Stores are asked at their own pace,
 * so the count goes down and the prices update as each one answers.
 */
function CheckNowButton({ row }: { row: Row }) {
  const { stores, refresh } = useWishlist()
  const { showFeedback } = useKnives()
  const [starting, setStarting] = useState(false)
  const title = knifeTitle(row.knife)
  const sources = (stores[row.knife.id] ?? []).flatMap((entry) =>
    entry.source ? [entry.source] : [],
  )
  if (!sources.length) return null
  const queued = sources.filter((source) => source.queued).length
  const busy = starting || queued > 0
  const count = queued || sources.length
  const check = async () => {
    if (busy) return
    setStarting(true)
    try {
      const response = await fetch('/api/prices/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'knife', id: row.knife.id }),
      })
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as {
          error?: string
        }
        throw new Error(data.error ?? 'Could not start the check.')
      }
      // The stores now read as queued, which starts `useQueuedChecks`.
      await refresh()
    } catch (error) {
      showFeedback(
        error instanceof Error ? error.message : 'Could not start the check.',
        'error',
      )
    } finally {
      setStarting(false)
    }
  }
  const checking = `Checking ${count} ${count === 1 ? 'store' : 'stores'}…`
  return (
    <button
      type="button"
      data-wishlist-check
      aria-disabled={busy || undefined}
      aria-label={
        busy ? `${checking} ${title}` : `Check now: every store of ${title}`
      }
      title={
        busy
          ? 'Each store is checked at its own pace'
          : 'Check every store of this knife now'
      }
      onClick={() => void check()}
    >
      <RefreshCw
        aria-hidden
        className={
          busy ? 'size-3 animate-spin motion-reduce:animate-none' : 'size-3'
        }
      />
      {busy ? checking : 'Check now'}
    </button>
  )
}

/** How many of the cheapest stores a row lists. */
const BEST_STORES = 3

/**
 * The cheapest stores selling the knife now, each linking to its store
 * page, with the gap to the cheapest and how old the price is. Stores that
 * no longer show their price follow, crossed out; "+N more" opens every
 * store.
 */
function BestStores({ row }: { row: Row }) {
  const { stores } = useWishlist()
  const now = useMinuteClock()
  const entries = stores[row.knife.id]
  const { prices } = row
  const gone = wishlistGonePrices(entries, row.live ? row.currency : null)
  const best = prices[0]?.priceMinor
  const shown = prices.slice(0, BEST_STORES)
  // The store being ordered from takes the last line when it is not cheap.
  const picked = prices.find((price) => price.key === row.pick?.price.key)
  if (picked && !shown.includes(picked)) shown[BEST_STORES - 1] = picked
  const listed = shown.length + gone.length
  const more = (entries?.length ?? listed) - listed
  const storeLine = (price: WishlistStorePrice, isGone: boolean) => {
    const url = getSafeExternalUrl(price.url)
    const diff = isGone ? 0 : price.priceMinor - best
    const amount = money(price.priceMinor, price.currency)
    const content = (
      <>
        <span data-wishlist-store-name>
          <StoreDot storeKey={price.key} />
          <span>{price.label}</span>
          <ArrowUpRight aria-hidden className="size-3 shrink-0" />
        </span>
        {isGone ? <s>{amount}</s> : <b>{amount}</b>}
        <span data-wishlist-store-diff>
          {isGone
            ? 'no price'
            : diff
              ? `+${money(diff, row.currency)}`
              : 'best'}
        </span>
        <StoreAge price={price} now={now} />
      </>
    )
    return (
      <li
        key={price.key}
        data-best={(!isGone && !diff) || undefined}
        data-gone={isGone || undefined}
        data-picked={price.key === picked?.key || undefined}
      >
        {url ? (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            title={
              isGone
                ? `${price.label} no longer shows a price`
                : `Open ${price.label}`
            }
          >
            {content}
          </a>
        ) : (
          <span>{content}</span>
        )}
      </li>
    )
  }
  return (
    <div data-wishlist-best-stores>
      <div data-wishlist-stores-head>
        <span>
          {prices.length
            ? 'Cheapest stores'
            : row.summary?.outOfStock
              ? 'No store has it in stock'
              : entries?.length || row.summary?.sources
                ? 'No store shows a price now'
                : 'Add a store link to compare'}
        </span>
        <CheckNowButton row={row} />
      </div>
      {listed > 0 && (
        <ul
          aria-label={`${prices.length ? 'Cheapest stores' : 'Stores without a price now'} for ${knifeTitle(row.knife)}`}
        >
          {shown.map((price) => storeLine(price, false))}
          {gone.map((price) => storeLine(price, true))}
        </ul>
      )}
      {listed > 0 && more > 0 && (
        <StoresButton row={row} label={`+${more} more`} />
      )}
    </div>
  )
}

/** "90-day $122–$215": the range the price moved in, with the regular price. */
function RangeNote({ row }: { row: Row }) {
  const { rangeLow: low, rangeHigh: high, currency } = row
  if (low === null || high === null || high <= low) return null
  return (
    <span
      data-wishlist-sub
      title="Lowest and highest store price in the last 90 days, with the regular price"
    >
      90-day {wholeMoney(low, currency)}–{wholeMoney(high, currency)}
    </span>
  )
}

/** "~~$229~~ · save $45", "regular $135" when above it, "regular price", … */
function PriceNote({ row }: { row: Row }) {
  if (!row.live)
    return <>{row.priceMinor !== null ? 'regular price' : 'no price yet'}</>
  if (row.regularMinor === null) return <>best store price</>
  if (row.deal === 'sale')
    return (
      <>
        <s>{money(row.regularMinor, row.currency)}</s> · save{' '}
        <span data-wishlist-savings>
          {money(row.regularMinor - row.priceMinor!, row.currency)}
        </span>
      </>
    )
  if (row.deal === 'above')
    return <>regular {money(row.regularMinor, row.currency)}</>
  return <>regular price</>
}

/** Under the price while ordering from one store: "+$4.00 over Amazon". */
function BestPriceGap({ row }: { row: Row }) {
  if (!row.pick) return null
  const { price, best } = row.pick
  const extra = price.priceMinor - best.priceMinor
  return (
    <span data-wishlist-order-extra data-extra={extra > 0 || undefined}>
      {extra > 0
        ? `+${money(extra, row.currency)} over ${best.label}`
        : 'best price'}
    </span>
  )
}

function PriceDetailsLink({ row }: { row: Row }) {
  const label = `See ${knifeTitle(row.knife)} on Price Drops`
  return (
    <Link
      href={`/price-drops?knife=${encodeURIComponent(row.knife.id)}`}
      data-wishlist-details
      aria-label={label}
      title="Price details on Price Drops"
    >
      <ChartLine className="size-3.5" />
    </Link>
  )
}

/** Moves a planned purchase into the collection. */
function BoughtButton({ row }: { row: Row }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        data-wishlist-bought
        aria-label={`Mark ${knifeTitle(row.knife)} as bought`}
        title="Bought it: move into your collection"
        onClick={() => setOpen(true)}
      >
        <ShoppingBag className="size-3.5" />
      </button>
      {open && (
        <MarkBoughtDialog
          knife={row.knife}
          open={open}
          onOpenChange={setOpen}
        />
      )}
    </>
  )
}

function RemoveButton({ row }: { row: Row }) {
  const { mutate, busy } = useWishlist()
  const { showFeedback } = useKnives()
  const [askOpen, setAskOpen] = useState(false)
  // A planned purchase stays until it is bought or deleted.
  if (row.knife.wishlistOnly)
    return (
      <>
        <button
          type="button"
          data-wishlist-remove
          aria-label={`Remove ${knifeTitle(row.knife)} from the wishlist`}
          title="Remove from wishlist"
          onClick={() => setAskOpen(true)}
        >
          <X className="size-3.5" />
        </button>
        {askOpen && (
          <MarkBoughtDialog
            knife={row.knife}
            open={askOpen}
            onOpenChange={setAskOpen}
            offerDelete
          />
        )}
      </>
    )
  return (
    <button
      type="button"
      data-wishlist-remove
      aria-label={`Remove ${knifeTitle(row.knife)} from the wishlist`}
      title="Remove from wishlist"
      disabled={busy}
      onClick={() =>
        void mutate(
          { action: 'remove', knifeIds: [row.knife.id] },
          `Removed ${row.knife.name} from the wishlist`,
        ).catch((error) =>
          showFeedback(
            error instanceof Error ? error.message : 'Could not remove.',
            'error',
          ),
        )
      }
    >
      <X className="size-3.5" />
    </button>
  )
}

/* ---------- groups ---------- */

type RowGroup = { key: string; title: string; hint: string; rows: Row[] }

function dealGroups(rows: Row[]): RowGroup[] {
  return WISHLIST_DEALS.map((deal) => ({
    key: deal,
    ...WISHLIST_DEAL_LABELS[deal],
    rows: rows.filter((row) => row.deal === deal),
  }))
}

/** For an order from one store: which knives are worth buying there. */
function orderGroups(rows: Row[], storeLabel: string): RowGroup[] {
  const dearer = (row: Row) =>
    row.pick !== undefined &&
    row.pick.price.priceMinor > row.pick.best.priceMinor
  return [
    {
      key: 'here',
      title: 'Best price here',
      hint: `No store is cheaper than ${storeLabel}`,
      rows: rows.filter((row) => !dearer(row)),
    },
    {
      key: 'elsewhere',
      title: 'Cheaper elsewhere',
      hint: 'Another store has a lower price',
      rows: rows.filter(dearer),
    },
  ]
}

/**
 * The rows in their groups; empty groups are left out and `tools` (the store
 * picker and brand tabs) ride on the first one. With `onTick`, each row has
 * a checkbox that adds it to the order.
 */
function RowGroups({
  groups,
  tools,
  ticked,
  onTick,
}: {
  groups: RowGroup[]
  tools?: ReactNode
  ticked: ReadonlySet<string>
  onTick?: (knifeId: string, ticked: boolean) => void
}) {
  const filled = groups.filter((group) => group.rows.length)
  return (
    <div data-wishlist-groups data-ticks={onTick ? true : undefined}>
      {filled.map(({ key, title, hint, rows }, index) => {
        const groupRows = [...rows].sort(compareDeals)
        return (
          // Keyed by place: the tools in the first header keep their focus
          // when a filter changes which group comes first.
          <section
            key={index}
            data-wishlist-group={key}
            aria-labelledby={`wishlist-group-${key}`}
          >
            <header>
              <h2 id={`wishlist-group-${key}`}>{title}</h2>
              <span data-wishlist-sub>
                {hint} · {groupRows.length}
              </span>
              {index === 0 && tools}
            </header>
            <ul data-wishlist-list>
              {groupRows.map((row) => (
                <li
                  key={row.knife.id}
                  data-wishlist-row
                  data-ticked={ticked.has(row.knife.id) || undefined}
                >
                  {onTick ? (
                    <div data-wishlist-lead>
                      <Checkbox
                        data-wishlist-tick
                        checked={ticked.has(row.knife.id)}
                        onCheckedChange={(checked) =>
                          onTick(row.knife.id, checked)
                        }
                        aria-label={`Order ${orderTitle(row.knife)}`}
                      />
                      <RowPhoto knife={row.knife} />
                    </div>
                  ) : (
                    <RowPhoto knife={row.knife} />
                  )}
                  <div data-wishlist-row-info className="min-w-0">
                    <div data-wishlist-title-line>
                      <Link
                        href={`/collection/${encodeURIComponent(row.knife.id)}?tab=market`}
                        data-wishlist-name
                      >
                        {row.knife.name}
                      </Link>
                      <PriceDetailsLink row={row} />
                      {row.knife.wishlistOnly && <BoughtButton row={row} />}
                      <RemoveButton row={row} />
                    </div>
                    <SpecLine knife={row.knife} />
                    <span data-wishlist-sub className="block">
                      {row.knife.brand ? `${row.knife.brand} · ` : ''}
                      <StoresButton row={row} />
                      <OwnedVersions row={row} />
                    </span>
                    <div data-wishlist-pills>
                      <DealPills row={row} />
                    </div>
                  </div>
                  <div data-wishlist-row-price>
                    <b>{money(row.priceMinor, row.currency)}</b>
                    <BestPriceGap row={row} />
                    <span data-wishlist-sub>
                      <PriceNote row={row} />
                    </span>
                    <RangeNote row={row} />
                  </div>
                  <div data-wishlist-row-stores>
                    <BestStores row={row} />
                  </div>
                  <div data-wishlist-row-trend>
                    <Sparkline row={row.pick?.base ?? row} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

/* ---------- brand tabs ---------- */

/** Tab key for knives saved without a brand. */
const NO_BRAND = '\u0000none'

type BrandTab = { key: string; label: string; count: number }

function brandKey(knife: Knife): string {
  return knife.brand?.trim() || NO_BRAND
}

/** Brands of the wishlist with their knives among `shown`, most first. */
function wishlistBrands(rows: Row[], shown: Row[]): BrandTab[] {
  const counts = new Map(rows.map((row) => [brandKey(row.knife), 0]))
  for (const row of shown) {
    const key = brandKey(row.knife)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return [...counts]
    .map(([key, count]) => ({
      key,
      label: key === NO_BRAND ? 'Other' : key,
      count,
    }))
    .sort(
      (a, b) =>
        b.count - a.count ||
        Number(a.key === NO_BRAND) - Number(b.key === NO_BRAND) ||
        a.label.localeCompare(b.label),
    )
}

function BrandTabs({
  brands,
  total,
  active,
  onChange,
}: {
  brands: BrandTab[]
  total: number
  active: string | null
  onChange: (brand: string | null) => void
}) {
  if (brands.length < 2) return null
  const tabs = [
    { key: null, label: 'All', count: total },
    // The chosen store may have none of a brand.
    ...brands.filter((tab) => tab.count > 0 || tab.key === active),
  ]
  return (
    <div
      role="tablist"
      aria-label="Filter wishlist by brand"
      data-wishlist-brand-tabs
      onFocus={revealFocusedItem}
    >
      {tabs.map((tab) => (
        <button
          key={tab.key ?? 'all'}
          type="button"
          role="tab"
          aria-selected={tab.key === active}
          data-wishlist-brand-tab
          onClick={() => onChange(tab.key)}
        >
          {tab.label}
          <span data-wishlist-sub>{tab.count}</span>
        </button>
      ))}
    </div>
  )
}

/* ---------- summary ---------- */

function Summary({ rows, currency }: { rows: Row[]; currency: string }) {
  const inCurrency = rows.filter(
    (row) => row.currency === currency && row.priceMinor !== null,
  )
  const today = inCurrency.reduce((sum, row) => sum + row.priceMinor!, 0)
  const onSale = inCurrency.filter(
    (row) => row.deal === 'sale' && row.regularMinor !== null,
  )
  const savings = onSale.reduce(
    (sum, row) => sum + (row.regularMinor! - row.priceMinor!),
    0,
  )
  const other = rows.length - inCurrency.length
  const outOfStock = rows.filter((row) => row.deal === 'out').length
  const watched = rows.filter((row) => row.summary?.monitored)
  const pages = watched.reduce(
    (sum, row) => sum + (row.summary?.sources ?? 0),
    0,
  )
  return (
    <div data-wishlist-summary>
      <div data-wishlist-stat>
        <div data-wishlist-stat-label>All of it today</div>
        <div data-wishlist-stat-value>{money(today, currency)}</div>
        <div data-wishlist-stat-label>
          {inCurrency.length} {inCurrency.length === 1 ? 'knife' : 'knives'}
          {other ? ` · ${other} without a ${currency} price` : ''}
          {outOfStock ? ` · ${outOfStock} out of stock` : ''}
        </div>
      </div>
      <div data-wishlist-stat>
        <div data-wishlist-stat-label>On sale now</div>
        <div data-wishlist-stat-value data-good={savings > 0 || undefined}>
          {savings > 0 ? `${money(savings, currency)} off` : 'Nothing yet'}
        </div>
        <div data-wishlist-stat-label>
          {onSale.length
            ? `${onSale.length} of ${rows.length} ${rows.length === 1 ? 'knife' : 'knives'} below regular price`
            : 'No knife is below its regular price'}
        </div>
      </div>
      <div data-wishlist-stat data-wishlist-watch>
        <div data-wishlist-stat-label>Price Drops watches</div>
        <div data-wishlist-stat-value>
          {watched.length} / {rows.length}
        </div>
        <div data-wishlist-stat-label>
          {pages} store {pages === 1 ? 'page' : 'pages'} ·{' '}
          <Link href="/price-drops">Open Price Drops</Link>
        </div>
      </div>
    </div>
  )
}

/** How many deal cards the page leads with. */
const BEST_DEALS = 3
const DEAL_EYEBROWS = ['Best deal right now', '2nd best deal', '3rd best deal']

/** The biggest discounts as compact cards; each opens the knife's prices. */
function BestDeals({ rows }: { rows: Row[] }) {
  const now = useMinuteClock()
  const best = rows
    .filter((row) => row.deal === 'sale' && row.regularMinor !== null)
    .sort(compareDeals)
    .slice(0, BEST_DEALS)
  if (!best.length) return null
  return (
    <section data-wishlist-deals aria-label="Best deals">
      {best.map((row, index) => {
        const title = knifeTitle(row.knife)
        const price = money(row.priceMinor, row.currency)
        const specs = knifeSpecLine(row.knife)
        const store = row.pick?.price ?? row.prices[0]
        const seen = store?.seenAt
          ? ` at ${store.label}, seen ${relativeTime(store.seenAt, now)}${store.queued ? ', checking now' : ''}`
          : ''
        const owned = row.owned.length
          ? [`You own ${row.owned.length}`, row.novelty].filter(Boolean)
          : []
        return (
          <Link
            key={row.knife.id}
            href={`/price-drops?knife=${encodeURIComponent(row.knife.id)}`}
            data-wishlist-deal
            aria-label={`${DEAL_EYEBROWS[index]}: ${[title, specs, price].filter(Boolean).join(', ')}${seen}. ${owned.length ? `${owned.join(', ')}. ` : ''}See store prices`}
          >
            <Thumb knife={row.knife} size="lg" />
            <div className="min-w-0">
              <div data-wishlist-eyebrow>{DEAL_EYEBROWS[index]}</div>
              <h2>{title}</h2>
              <SpecLine knife={row.knife} />
              <div data-wishlist-deal-price>
                <span data-wishlist-big>{price}</span>
                <s data-wishlist-sub>{money(row.regularMinor, row.currency)}</s>
              </div>
              <div data-wishlist-pills>
                <DealPills row={row} />
              </div>
              <div data-wishlist-sub>
                <span data-wishlist-savings>
                  {money(row.regularMinor! - row.priceMinor!, row.currency)}
                </span>{' '}
                below regular price
              </div>
              {store?.seenAt && (
                <div
                  data-wishlist-sub
                  data-old={isOldPrice(store.seenAt, now) || undefined}
                >
                  {store.label} · {agoLabel(store.seenAt, now)}
                  {store.queued && ' · checking…'}
                </div>
              )}
              {owned.length > 0 && (
                <div data-wishlist-sub>{owned.join(' · ')}</div>
              )}
            </div>
          </Link>
        )
      })}
    </section>
  )
}

/* ---------- add dialog ---------- */

function AddKnivesDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { knives } = useKnives()
  const { has, mutate, busy } = useWishlist()
  const { showFeedback } = useKnives()
  const [query, setQuery] = useState('')
  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    return knives
      .filter((knife) =>
        [
          knife.name,
          knife.brand,
          knife.specs.modelNumber,
          knife.specs.bladeMaterial,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q),
      )
      .slice(0, 60)
  }, [knives, query])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add knives to the wishlist</DialogTitle>
          <DialogDescription>
            Pick knives from your vault, or add a knife you plan to buy. Planned
            purchases stay out of your collection until you buy them.
          </DialogDescription>
          <Button
            variant="outline"
            className="w-fit"
            render={<Link href="/add?for=wishlist" />}
            nativeButton={false}
          >
            <Plus className="size-4" />
            New knife you plan to buy
          </Button>
        </DialogHeader>
        <div className="flex gap-2">
          <Input
            aria-label="Search knives to add"
            placeholder="Search name, brand, steel, model…"
            value={query}
            autoFocus
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="max-h-80 overflow-y-auto">
          {results.map((knife) => {
            const added = has(knife.id)
            return (
              <div
                key={knife.id}
                className="flex items-center gap-3 border-b py-2.5"
              >
                <Thumb knife={knife} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{knife.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[knife.brand, knife.specs.modelNumber]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || added}
                  aria-label={`Add ${knifeTitle(knife)} to the wishlist`}
                  onClick={() =>
                    void mutate(
                      { action: 'add', knifeIds: [knife.id], lane: 'saving' },
                      `Added ${knife.name} to the wishlist as a planned purchase`,
                    ).catch((error) =>
                      showFeedback(
                        error instanceof Error
                          ? error.message
                          : 'Could not add.',
                        'error',
                      ),
                    )
                  }
                >
                  {added ? 'Added' : 'Add'}
                </Button>
              </div>
            )
          })}
          {!results.length && (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No knives match.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/* ---------- page ---------- */

/** How often to look whether a store finished a Check now. */
const CHECK_POLL_MS = 4000

/**
 * While Check now requests wait for their stores, reloads the prices each
 * time one is done. Slow stores can take many minutes, so this asks the
 * light queue endpoint and reloads the wishlist only when it moved.
 */
function useQueuedChecks() {
  const { stores, refresh } = useWishlist()
  const waiting = useMemo(
    () =>
      Object.values(stores).some((entries) =>
        entries.some((entry) => entry.source?.queued),
      ),
    [stores],
  )
  const reload = useEffectEvent(() => {
    announcePriceDataUpdated()
    void refresh()
  })
  useEffect(() => {
    if (!waiting) return
    const controller = new AbortController()
    let timer = 0
    let seen = ''
    const poll = async () => {
      try {
        const response =
          document.visibilityState === 'visible'
            ? await fetch('/api/prices/queue', {
                cache: 'no-store',
                signal: controller.signal,
              })
            : null
        if (response?.ok) {
          const { queue } = (await response.json()) as {
            queue: { lanes: Array<{ laneKey: string; manual: number }> }
          }
          const left = queue.lanes
            .filter((lane) => lane.manual)
            .map((lane) => `${lane.laneKey} ${lane.manual}`)
            .join()
          // Nothing left while a row still reads as queued: reload it too.
          if (!controller.signal.aborted && (left !== seen || !left)) reload()
          seen = left
        }
      } catch {
        // The next poll retries.
      }
      if (!controller.signal.aborted)
        timer = window.setTimeout(poll, CHECK_POLL_MS)
    }
    timer = window.setTimeout(poll, CHECK_POLL_MS)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [waiting])
}

export function WishlistView() {
  const { knives, isLoading: knivesLoading } = useKnives()
  const { byId } = useMarket()
  const { available, items, trends, stores, loading, error } = useWishlist()
  // Reloads with the wishlist's own trends (after a check or an edit).
  const sourceTrends = useSourceTrends(available ? trends : null)
  useQueuedChecks()
  const [adding, setAdding] = useState(false)

  const rows = useMemo(() => {
    const knivesById = new Map(knives.map((knife) => [knife.id, knife]))
    const owned = ownedByModel(knives)
    return items.flatMap((item) => {
      const knife = knivesById.get(item.knifeId)
      return knife
        ? [
            buildRow(
              item,
              knife,
              byId.get(knife.id),
              trends[knife.id],
              ownedVersions(knife, owned),
              stores[knife.id],
            ),
          ]
        : []
    })
  }, [items, knives, byId, trends, stores])
  const currency = useMemo(() => mostCommonCurrency(rows), [rows])
  const [brand, setBrand] = useState<string | null>(null)
  const [store, setStore] = useState<string | null>(null)
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const allStores = useMemo(() => orderStores(rows, currency), [rows, currency])
  // A store that sells none of the knives any more falls back to any store.
  const picked = allStores.find(({ key }) => key === store) ?? null
  const storeRows = useMemo(() => rowsAtStore(rows, store), [rows, store])
  const brands = useMemo(
    () => wishlistBrands(rows, storeRows),
    [rows, storeRows],
  )
  // A brand whose last knife left the wishlist falls back to All.
  const activeBrand =
    brand !== null && brands.length > 1 && brands.some((b) => b.key === brand)
      ? brand
      : null
  const inBrand = (row: Row) =>
    activeBrand === null || brandKey(row.knife) === activeBrand
  const visibleRows = storeRows.filter(inBrand)
  const tickedRows = visibleRows.filter((row) => ticked.has(row.knife.id))
  // Nothing ticked orders everything the store has.
  const ordered = tickedRows.length ? tickedRows : visibleRows
  const tick = (knifeId: string, checked: boolean) =>
    setTicked((current) => {
      const next = new Set(current)
      if (checked) next.add(knifeId)
      else next.delete(knifeId)
      return next
    })

  const tools = (
    <div data-wishlist-tools>
      <StorePicker
        stores={orderStores(rows.filter(inBrand), currency)}
        active={
          picked && {
            ...picked,
            ...storeOrder(visibleRows, picked.key, currency),
          }
        }
        currency={currency}
        onChange={(key) => {
          setStore(key)
          setTicked(new Set())
        }}
      />
      <BrandTabs
        brands={brands}
        total={storeRows.length}
        active={activeBrand}
        onChange={setBrand}
      />
    </div>
  )

  const header = (
    <PageHeader
      title="Wishlist"
      actions={
        available ? (
          <Button onClick={() => setAdding(true)}>
            <Plus className="size-4" />
            Add to wishlist
          </Button>
        ) : undefined
      }
    />
  )

  if (!available)
    return (
      <div data-wishlist>
        {header}
        <EmptyState
          title="Wishlist needs the BladeVault app"
          description="The wishlist and price watching are not available in this preview."
        />
      </div>
    )

  if (loading || knivesLoading)
    return (
      <div data-wishlist>
        {header}
        <div role="status" className="text-sm text-muted-foreground">
          Loading wishlist…
        </div>
      </div>
    )

  return (
    <SourceTrendsContext.Provider value={sourceTrends}>
      <div data-wishlist>
        {header}
        {error && (
          <p role="alert" className="mb-4 text-sm text-destructive">
            {error}
          </p>
        )}
        <PlannedPurchaseHint knives={rows.map((row) => row.knife)} />
        {!rows.length ? (
          <EmptyState
            icon={<Heart className="size-8" />}
            title="Your wishlist is empty"
            description="Add knives you plan to buy. The wishlist shows store prices against the regular price, so you can see what’s on sale."
            action={
              <Button onClick={() => setAdding(true)}>
                <Plus className="size-4" />
                Add knives
              </Button>
            }
          />
        ) : (
          <>
            <BestDeals rows={visibleRows} />
            <Summary rows={visibleRows} currency={currency} />
            <WishlistNewsStrip knives={visibleRows.map((row) => row.knife)} />
            {visibleRows.length ? (
              <RowGroups
                groups={
                  picked
                    ? orderGroups(visibleRows, picked.label)
                    : dealGroups(visibleRows)
                }
                tools={tools}
                ticked={ticked}
                onTick={picked ? tick : undefined}
              />
            ) : (
              <div data-wishlist-none>
                <p>{picked?.label} sells none of these knives now.</p>
                {tools}
              </div>
            )}
            {picked && (
              <LeftOutKnives
                knives={rows.filter(inBrand).flatMap((row) => {
                  if (storePriceFor(row, picked.key)) return []
                  const { knife } = row
                  const reason = leftOutReason(stores[knife.id], picked.key)
                  return reason
                    ? [{ id: knife.id, title: orderTitle(knife), reason }]
                    : []
                })}
              />
            )}
            {picked && visibleRows.length > 0 && (
              <OrderBar
                store={picked}
                order={storeOrder(ordered, picked.key, currency)}
                prices={ordered.flatMap((row) =>
                  row.pick && row.currency === currency ? [row.pick.price] : [],
                )}
                currency={currency}
                listed={visibleRows.length}
                ticked={tickedRows.length}
                onClear={() => setTicked(new Set())}
              />
            )}
          </>
        )}
        <AddKnivesDialog open={adding} onOpenChange={setAdding} />
      </div>
    </SourceTrendsContext.Provider>
  )
}
