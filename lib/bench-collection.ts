import { prioritizePinnedKnives, type Knife } from '@/lib/data'
import { LUMEN_STATUS_PARAM } from '@/lib/lumen-collection'
import {
  collectionQuery,
  OWNERSHIP_PARAM,
  rangeDefinitions,
} from '@/lib/smart-collections'
import {
  builtInFilterDefinitions,
  NOT_SET_FILTER_VALUE,
} from '@/lib/collection-filters'
import {
  CARE_KIND_PARAM,
  CARE_STATUS_LABELS,
  careKindChip,
  isCareStatusLevel,
} from '@/lib/maintenance-due'
import {
  isMarketFilterValue,
  MARKET_FILTER_LABELS,
  MARKET_PARAM,
  type MarketSummaryMap,
} from '@/lib/market-status'
import { parseLengthToMillimeters } from '@/lib/measurement-parser'
import type { MonitoredSource } from '@/lib/price-monitor/insights'

/**
 * Helpers for the Bench style, where the knife list lives in the shell's
 * sidebar on every page and the open knife is part of the Collection's URL.
 */

/** URL key on /collection for the knife open beside its market. */
export const BENCH_KNIFE_PARAM = 'knife'

export type BenchLocation = {
  /** The list filters as a query string, without the open knife. */
  filters: string
  knifeId: string | null
}

/** Splits a Collection query string into the list filters and the open knife. */
export function readBenchLocation(search: string): BenchLocation {
  const params = new URLSearchParams(search)
  const knifeId = params.get(BENCH_KNIFE_PARAM) || null
  params.delete(BENCH_KNIFE_PARAM)
  params.delete('smart')
  return { filters: params.toString(), knifeId }
}

/** The Collection URL for these filters and open knife. */
export function benchCollectionHref({
  filters,
  knifeId,
}: BenchLocation): string {
  const params = new URLSearchParams(filters)
  if (knifeId) params.set(BENCH_KNIFE_PARAM, knifeId)
  const query = params.toString()
  return query ? `/collection?${query}` : '/collection'
}

/** Filters the sidebar shows itself: the search field and the type chips. */
const SIDEBAR_KEYS = new Set(['q', 'knifeType'])

/** Filters by knife status, which the shared Collection query leaves out. */
const STATUS_LABELS: Record<string, Record<string, string>> = {
  view: { wishlist: 'Wishlist' },
  [OWNERSHIP_PARAM]: { owned: 'Owned', wishlist: 'Wishlist' },
  [LUMEN_STATUS_PARAM]: { owned: 'Owned', sold: 'Sold', wishlist: 'Wishlist' },
}

export type BenchFilterChip = { key: string; value: string; label: string }

/**
 * Filters that came with a link (a brand from Insights, a range, a market
 * condition), so the sidebar can name them and take them off again. Keys that
 * do not narrow the list, such as another style's display options, get none;
 * nor do care and market filters where reminders or price data are off.
 */
export function benchLinkFilters(
  filters: string,
  available: { care: boolean; market: boolean },
): BenchFilterChip[] {
  const params = new URLSearchParams(filters)
  if (!available.care) {
    params.delete('care')
    params.delete(CARE_KIND_PARAM)
  }
  if (!available.market) params.delete(MARKET_PARAM)
  const status = [...params].flatMap(([key, value]) => {
    const label = STATUS_LABELS[key]?.[value]
    return label ? [{ key, value, label }] : []
  })
  const shared = [...new URLSearchParams(collectionQuery(params))]
    .filter(([key]) => !SIDEBAR_KEYS.has(key))
    .map(([key, value]) => ({ key, value, label: filterLabel(key, value) }))
  return [...status, ...shared]
}

function filterLabel(key: string, value: string): string {
  if (key === 'missingSpecs') return 'Missing specifications'
  if (key === MARKET_PARAM && isMarketFilterValue(value))
    return MARKET_FILTER_LABELS[value]
  if (key === 'care' && isCareStatusLevel(value))
    return `Care: ${CARE_STATUS_LABELS[value].toLowerCase()}`
  if (key === CARE_KIND_PARAM) return careKindChip(value)?.label ?? value
  const range = rangeDefinitions.find(
    (field) => key === `${field.key}Min` || key === `${field.key}Max`,
  )
  if (range)
    return `${range.label} ${key.endsWith('Min') ? 'from' : 'under'} ${value} ${range.unit}`
  if (value === NOT_SET_FILTER_VALUE) {
    const field = builtInFilterDefinitions.find((item) => item.key === key)
    return `${field?.label ?? 'Custom field'} not set`
  }
  return value
}

export const BENCH_SORTS = [
  'drop',
  'newest',
  'price',
  'model',
  'brand',
] as const
export type BenchSort = (typeof BENCH_SORTS)[number]

export const BENCH_SORT_LABELS: Record<BenchSort, string> = {
  drop: 'Biggest drop',
  newest: 'Newest added',
  price: 'Lowest price',
  model: 'Name',
  brand: 'Brand',
}

/** Sorts that need store prices; the static app leaves them out. */
export const BENCH_MARKET_SORTS: readonly BenchSort[] = ['drop', 'price']

function compareNumbers(left: number | null, right: number | null): number {
  if (left === right) return 0
  if (left === null) return 1
  if (right === null) return -1
  return left - right
}

/**
 * Sorts the sidebar list. Knives without the value a sort needs stay last,
 * in the order they were added.
 */
export function sortBenchKnives(
  knives: readonly Knife[],
  sort: BenchSort,
  {
    pinnedFirst,
    market,
    changes,
  }: {
    pinnedFirst: boolean
    market: MarketSummaryMap
    /** Net best-price change over 30 days, as a share (-0.1 is 10% down). */
    changes: ReadonlyMap<string, number>
  },
): Knife[] {
  const newest = (left: Knife, right: Knife) =>
    Date.parse(right.addedAt) - Date.parse(left.addedAt)
  const byName = (left: Knife, right: Knife) =>
    left.name.localeCompare(right.name)
  // A drop nobody sells at any more is not a drop to act on.
  const change = (knife: Knife) =>
    market.get(knife.id)?.outOfStock ? null : (changes.get(knife.id) ?? null)
  const compare: Record<BenchSort, (left: Knife, right: Knife) => number> = {
    drop: (left, right) => compareNumbers(change(left), change(right)),
    price: (left, right) =>
      compareNumbers(
        market.get(left.id)?.bestPriceMinor ?? null,
        market.get(right.id)?.bestPriceMinor ?? null,
      ),
    newest,
    model: byName,
    brand: (left, right) =>
      left.brand.localeCompare(right.brand) || byName(left, right),
  }
  return prioritizePinnedKnives(
    [...knives].sort(
      (left, right) => compare[sort](left, right) || newest(left, right),
    ),
    pinnedFirst,
  )
}

/** "▼ 13.1%", "▲ 4.6%", or null when the price did not move. */
export function benchChange(
  change: number | null | undefined,
): { direction: 'down' | 'up'; text: string; spoken: string } | null {
  if (change === null || change === undefined) return null
  const percent = Math.abs(change * 100)
  if (percent < 0.05) return null
  const direction = change < 0 ? 'down' : 'up'
  const value = `${percent.toFixed(1)}%`
  return {
    direction,
    text: `${direction === 'down' ? '▼' : '▲'} ${value}`,
    spoken: `${direction} ${value} in 30 days`,
  }
}

/** The knife's kind for its subtitle: a lock of "Fixed" means a fixed blade. */
export function benchKnifeKind(knife: Pick<Knife, 'specs'>): string | null {
  const lock = knife.specs.lockingMechanism?.trim()
  if (!lock) return null
  return /\bfix(?:ed)?\b/i.test(lock) ? 'Fixed blade' : 'Folding knife'
}

export type BenchScale = {
  /** Shares of the full bar (the longest knife in the vault), in percent. */
  blade: number
  handle: number
}

/**
 * Blade and handle drawn to the same scale for every knife: the full bar is
 * the vault's longest knife. Without a handle length it is what the overall
 * length leaves. Null when the lengths do not add up to a drawing.
 */
export function benchScale(
  knife: Pick<Knife, 'specs'>,
  longestMm: number,
): BenchScale | null {
  const read = (value: string | undefined) =>
    (value && parseLengthToMillimeters(value)) || null
  const blade = read(knife.specs.bladeLength)
  const overall = read(knife.specs.overallLength)
  const handle =
    read(knife.specs.handleLength) ??
    (blade && overall && overall > blade ? overall - blade : null)
  if (!blade || !handle) return null
  const full = Math.max(longestMm, blade + handle)
  return { blade: (blade / full) * 100, handle: (handle / full) * 100 }
}

/** The longest overall length among the knives, in millimetres (0 if none). */
export function longestOverallMm(knives: readonly Pick<Knife, 'specs'>[]) {
  return knives.reduce((longest, knife) => {
    const overall =
      knife.specs.overallLength &&
      parseLengthToMillimeters(knife.specs.overallLength)
    return overall && overall > longest ? overall : longest
  }, 0)
}

/** Knife column share of the two right-hand columns, in percent. */
export const BENCH_SPLIT_DEFAULT = 46
/** Narrowest each column may get while dragging, in pixels. */
export const BENCH_KNIFE_MIN_PX = 300
export const BENCH_MARKET_MIN_PX = 360

/** The shares the divider may move between for a given width. */
export function benchSplitRange(width: number): { min: number; max: number } {
  if (width < BENCH_KNIFE_MIN_PX + BENCH_MARKET_MIN_PX)
    return { min: BENCH_SPLIT_DEFAULT, max: BENCH_SPLIT_DEFAULT }
  return {
    min: (BENCH_KNIFE_MIN_PX / width) * 100,
    max: 100 - (BENCH_MARKET_MIN_PX / width) * 100,
  }
}

/** A saved share, or null when the stored text is not a usable one. */
export function parseBenchSplit(raw: string | null): string | null {
  const value = raw === null || raw.trim() === '' ? NaN : Number(raw)
  return Number.isFinite(value) && value >= 10 && value <= 90 ? raw : null
}

/** What the price feed needs from a monitored store link. */
export type BenchFeedSource = Pick<
  MonitoredSource,
  | 'sourceId'
  | 'knife'
  | 'storeName'
  | 'result'
  | 'previousPriceMinor'
  | 'priceMinor'
  | 'currency'
  | 'deltaPct'
  | 'changedAt'
>
export type BenchFeedRow = BenchFeedSource & {
  changedAt: string
  /** Other stores that changed this knife's price in the same window. */
  moreStores: number
}

/**
 * The latest price change of every knife, newest first. A knife several
 * stores moved gets one row: its stores are sources of one knife.
 */
export function benchPriceFeed(
  sources: readonly BenchFeedSource[],
  limit: number,
): BenchFeedRow[] {
  const rows = new Map<string, BenchFeedRow>()
  const changed = sources
    .filter(
      (source): source is BenchFeedSource & { changedAt: string } =>
        source.changedAt !== null &&
        (source.result === 'drop' || source.result === 'increase'),
    )
    .sort(
      (left, right) => Date.parse(right.changedAt) - Date.parse(left.changedAt),
    )
  for (const source of changed) {
    const row = rows.get(source.knife.id)
    if (row) row.moreStores += 1
    else rows.set(source.knife.id, { ...source, moreStores: 0 })
  }
  return [...rows.values()].slice(0, limit)
}
