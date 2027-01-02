import type {
  KnifeRef,
  MonitoredSource,
  UnmonitoredKnife,
  UnmonitoredReason,
} from '@/lib/price-monitor/insights'

/**
 * Sections, search, sorting and grouping for the Price Drops table. Pure
 * functions, so the page stays a thin layer over them.
 */

export const SECTIONS = [
  'all',
  'drops',
  'increases',
  'oos',
  'attention',
  'recent',
  'unmonitored',
] as const
export type Section = (typeof SECTIONS)[number]

export function parseSection(value: string | null | undefined): Section | null {
  // The old Below regular price tab is part of Drops now.
  if (value === 'below_paid') return 'drops'
  // The old Changed and Restocked tabs: their rows are in Down, Up, Out of
  // stock or All now.
  if (value === 'changes' || value === 'restocked') return 'all'
  return (SECTIONS as readonly string[]).includes(value ?? '')
    ? (value as Section)
    : null
}

export const SECTION_LABEL: Record<Section, string> = {
  all: 'All',
  drops: '↓ Down',
  increases: '↑ Up',
  oos: 'Out of stock',
  attention: 'Needs attention',
  recent: 'Recently checked',
  unmonitored: 'Not monitored',
}

/** In stock, read on its last check and cheaper than the regular price. */
export function isBelowPaid(source: MonitoredSource): boolean {
  return (
    source.priceMinor !== null &&
    source.paidMinor !== null &&
    source.priceMinor < source.paidMinor &&
    source.result !== 'out_of_stock' &&
    source.result !== 'attention' &&
    source.result !== 'pending'
  )
}

/** In stock, read on its last check and dearer than the regular price. */
export function isAbovePaid(source: MonitoredSource): boolean {
  return (
    source.priceMinor !== null &&
    source.paidMinor !== null &&
    source.priceMinor > source.paidMinor &&
    source.result !== 'out_of_stock' &&
    source.result !== 'attention' &&
    source.result !== 'pending'
  )
}

/**
 * A page in trouble that needs the user. Quiet problems (a first failure, a
 * doubted price another store agrees with, a broken store of a knife other
 * stores read) and ones put off with Later only get a grey mark.
 */
export function needsAttention(source: MonitoredSource): boolean {
  return (
    source.result === 'attention' &&
    (source.attention?.class ?? 'attention') === 'attention'
  )
}

/** A page in trouble the user put off with Later. */
export function isSnoozed(source: MonitoredSource): boolean {
  return source.result === 'attention' && source.attention?.class === 'snoozed'
}

/**
 * Knives no store sells now: every listing read so far shows out of stock.
 * Listings not read yet count neither way, like the Wishlist's stock pill.
 * A knife a listing of another variant sells (`variantsSelling`) is not
 * sold out either, whatever its own stores show.
 */
export function soldOutKnives(
  sources: MonitoredSource[],
  variantsSelling: readonly string[] = [],
): Set<string> {
  const read = new Map<string, boolean>()
  for (const source of sources) {
    if (source.availability === null) continue
    const soldOut = source.availability === 'out_of_stock'
    read.set(source.knife.id, (read.get(source.knife.id) ?? true) && soldOut)
  }
  const selling = new Set(variantsSelling)
  return new Set(
    [...read]
      .filter(([knifeId, soldOut]) => soldOut && !selling.has(knifeId))
      .map(([knifeId]) => knifeId),
  )
}

/**
 * Knives some store sells now at or below their regular price. Up leaves
 * them out: a store charging more does not matter while the knife can be
 * bought for its regular price elsewhere.
 */
export function atRegularKnives(sources: MonitoredSource[]): Set<string> {
  return new Set(
    sources
      .filter(
        (source) =>
          source.priceMinor !== null &&
          source.paidMinor !== null &&
          source.priceMinor <= source.paidMinor &&
          source.result !== 'out_of_stock' &&
          source.result !== 'attention' &&
          source.result !== 'pending',
      )
      .map((source) => source.knife.id),
  )
}

/**
 * Listing-level tabs. Out of stock and Up are about the knife, so their
 * listing rule is only a first pass: see `sectionRows`.
 */
export const SECTION_FILTER: Record<
  Exclude<Section, 'oos'>,
  (source: MonitoredSource) => boolean
> = {
  all: () => true,
  // What a buyer counts as a drop: the knife can be bought below its regular
  // price now, even at a store just added, or a store cut its price. A cut
  // that still leaves the price above the regular one is no bargain.
  drops: (source) =>
    isBelowPaid(source) || (source.result === 'drop' && !isAbovePaid(source)),
  // The mirror of Down: a store raised its price, or sells above the
  // regular price now, even one just added or restocked. `sectionRows` then
  // drops knives another store sells at or below the regular price.
  increases: (source) => source.result === 'increase' || isAbovePaid(source),
  attention: (source) => needsAttention(source) || source.retireHint !== null,
  recent: (source) => Boolean(source.lastCheckedAt),
  // Lists knives, not monitored listings: see `unmonitoredRows`.
  unmonitored: () => false,
}

/**
 * Rows a tab shows. Out of stock lists every listing of a knife that no
 * store sells, other variants' listings (`variantsSelling`) included; Up
 * skips knives some store sells at or below the regular price. Both judge
 * the knife on all of its stores (`all`), not only the ones a search or
 * store filter leaves in `rows`.
 */
export function sectionRows(
  section: Section,
  rows: MonitoredSource[],
  all: MonitoredSource[],
  variantsSelling: readonly string[] = [],
): MonitoredSource[] {
  if (section === 'oos') {
    const soldOut = soldOutKnives(all, variantsSelling)
    return rows.filter((source) => soldOut.has(source.knife.id))
  }
  const listed = rows.filter(SECTION_FILTER[section])
  if (section !== 'increases') return listed
  const atRegular = atRegularKnives(all)
  return listed.filter((source) => !atRegular.has(source.knife.id))
}

export const EMPTY_TEXT: Record<Section, string> = {
  all: 'Nothing is monitored yet.',
  drops:
    'Nothing is cheaper than its regular price or dropped in the last 30 days.',
  increases:
    'Nothing is dearer than its regular price or went up in the last 30 days.',
  oos: 'Nothing is out of stock.',
  attention: 'Every store page was read on its last check.',
  recent: 'Nothing has been checked yet.',
  unmonitored: 'Every knife is monitored.',
}

const RESULT_ORDER: Record<MonitoredSource['result'], number> = {
  drop: 0,
  increase: 1,
  restocked: 2,
  out_of_stock: 3,
  attention: 4,
  pending: 5,
  same: 6,
}

/** Price against the regular price, in money and percent. */
export function vsPaid(
  source: Pick<MonitoredSource, 'priceMinor' | 'paidMinor'>,
): { deltaMinor: number; pct: number } | null {
  if (source.priceMinor === null || !source.paidMinor) return null
  const deltaMinor = source.priceMinor - source.paidMinor
  return { deltaMinor, pct: (deltaMinor / source.paidMinor) * 100 }
}

/**
 * Whether a row's price is one to compare with the regular price: not out
 * of stock and not a price a failed check kept. The row chart's chip and the
 * regular-price sort both use it, so they agree.
 */
export function hasBuyablePrice(
  source: Pick<MonitoredSource, 'priceMinor' | 'result'>,
): boolean {
  return (
    source.priceMinor !== null &&
    source.result !== 'out_of_stock' &&
    source.result !== 'attention'
  )
}

/** What you can resume here comes first, then what needs a link or Settings. */
const UNMONITORED_ORDER: Record<UnmonitoredReason, number> = {
  stopped: 0,
  paused: 1,
  no_link: 2,
  sold: 3,
  out_of_scope: 4,
}

/** Knives of the Not monitored tab that match the search, in its order. */
export function unmonitoredRows(
  knives: readonly UnmonitoredKnife[],
  query: string,
): UnmonitoredKnife[] {
  return knives
    .filter((item) => matchesQuery(item, query))
    .sort(
      (a, b) =>
        UNMONITORED_ORDER[a.reason] - UNMONITORED_ORDER[b.reason] ||
        byName(a, b),
    )
}

/** Case-insensitive match on brand, name, model/steel subtitle and store. */
export function matchesQuery(
  source: { knife: KnifeRef; storeName?: string },
  query: string,
): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const haystack = [
    source.knife.brand,
    source.knife.name,
    source.knife.subtitle ?? '',
    source.storeName ?? '',
  ]
    .join(' ')
    .toLowerCase()
  return words.every((word) => haystack.includes(word))
}

export type StoreOption = { laneKey: string; label: string; count: number }

/** Stores with their number of listings, most listings first. */
export function storeOptions(sources: MonitoredSource[]): StoreOption[] {
  const byLane = new Map<string, StoreOption>()
  for (const source of sources) {
    const option = byLane.get(source.laneKey) ?? {
      laneKey: source.laneKey,
      label: source.laneKey === 'amazon' ? 'Amazon' : source.storeName,
      count: 0,
    }
    option.count += 1
    byLane.set(source.laneKey, option)
  }
  return [...byLane.values()].sort(
    (a, b) => b.count - a.count || a.label.localeCompare(b.label),
  )
}

export const SORT_KEYS = ['price', 'change', 'paid', 'checked'] as const
export type SortKey = (typeof SORT_KEYS)[number]
export type Sort = { key: SortKey; dir: 'asc' | 'desc' } | null

/** A row's 30-day trend in percent (-20 is 20% down), when known. */
export type TrendPct = (source: MonitoredSource) => number | null

function sortValue(
  source: MonitoredSource,
  key: SortKey,
  trendPct?: TrendPct,
): number | null {
  switch (key) {
    case 'price':
      return source.priceMinor
    case 'change':
      // The Trend column: the net move over the chart window, else the
      // latest change while trends are loading or missing.
      return trendPct?.(source) ?? source.deltaPct
    case 'paid':
      return hasBuyablePrice(source) ? (vsPaid(source)?.pct ?? null) : null
    case 'checked':
      return source.lastCheckedAt ? Date.parse(source.lastCheckedAt) : null
  }
}

const byName = (a: { knife: KnifeRef }, b: { knife: KnifeRef }) =>
  `${a.knife.brand} ${a.knife.name}`.localeCompare(
    `${b.knife.brand} ${b.knife.name}`,
  )

/**
 * How much cheaper a row is, in percent: against the regular price, or the
 * store's own cut when no regular price is known.
 */
function savingPct(source: MonitoredSource): number {
  const regular = vsPaid(source)
  if (regular) return Math.max(0, -regular.pct)
  return source.result === 'drop' ? Math.abs(source.deltaPct ?? 0) : 0
}

/** When a row last changed: its price or stock, or when it sold out. */
function changeTime(section: Section, source: MonitoredSource): string {
  return (
    (section === 'oos'
      ? source.since
      : (source.changedAt ?? source.restockedAt)) ?? ''
  )
}

/** How many knives Recently checked lists. */
export const RECENT_KNIVES = 30

const newestCheckFirst = (a: MonitoredSource, b: MonitoredSource) =>
  (b.lastCheckedAt ?? '').localeCompare(a.lastCheckedAt ?? '')

/** A knife's newest check across its listings, null when none ran yet. */
export function latestCheckedAt(
  sources: readonly MonitoredSource[],
): string | null {
  return sources.reduce<string | null>(
    (latest, source) =>
      source.lastCheckedAt && (!latest || source.lastCheckedAt > latest)
        ? source.lastCheckedAt
        : latest,
    null,
  )
}

/**
 * Every listing of the knives checked last, so a tab grouped by knife shows
 * `RECENT_KNIVES` knives rather than as many listings.
 */
function newestKnives(list: MonitoredSource[]): MonitoredSource[] {
  const knives = new Set<string>()
  for (const source of [...list].sort(newestCheckFirst)) {
    if (knives.size === RECENT_KNIVES) break
    knives.add(source.knife.id)
  }
  return list.filter((source) => knives.has(source.knife.id))
}

/**
 * Rows for a section: the latest change first unless a column is sorted;
 * Drops puts the biggest saving first. `trendPct` feeds the Trend sort.
 * Missing values always sort last. Recently checked keeps every listing of
 * the newest `RECENT_KNIVES` knives, newest check first.
 */
export function sortRows(
  section: Section,
  list: MonitoredSource[],
  sort: Sort,
  trendPct?: TrendPct,
): MonitoredSource[] {
  const sorted = section === 'recent' ? newestKnives(list) : [...list]
  if (sort) {
    const factor = sort.dir === 'asc' ? 1 : -1
    sorted.sort((a, b) => {
      const left = sortValue(a, sort.key, trendPct)
      const right = sortValue(b, sort.key, trendPct)
      if (left === null || right === null)
        return left === right ? byName(a, b) : left === null ? 1 : -1
      return (left - right) * factor || byName(a, b)
    })
  } else if (section === 'drops')
    sorted.sort(
      (a, b) =>
        savingPct(b) - savingPct(a) ||
        (b.changedAt ?? '').localeCompare(a.changedAt ?? '') ||
        byName(a, b),
    )
  else if (section === 'recent') sorted.sort(newestCheckFirst)
  else
    sorted.sort(
      (a, b) =>
        changeTime(section, b).localeCompare(changeTime(section, a)) ||
        RESULT_ORDER[a.result] - RESULT_ORDER[b.result] ||
        byName(a, b),
    )
  return sorted
}

export type KnifeGroup = {
  knifeId: string
  /** The row that stands for the knife: its best in-stock price. */
  lead: MonitoredSource
  sources: MonitoredSource[]
}

/** Knives in a list of listings: a knife's stores are one item. */
export function countKnives(sources: readonly MonitoredSource[]): number {
  return new Set(sources.map((source) => source.knife.id)).size
}

/** The cheapest in-stock listing, else the most notable result. */
function leadSource(sources: MonitoredSource[]): MonitoredSource {
  const priced = sources.filter(
    (source) =>
      source.priceMinor !== null &&
      source.result !== 'out_of_stock' &&
      source.result !== 'attention' &&
      source.result !== 'pending',
  )
  if (priced.length) {
    const currencies = new Map<string, number>()
    for (const source of priced)
      currencies.set(
        source.currency ?? '',
        (currencies.get(source.currency ?? '') ?? 0) + 1,
      )
    const currency = [...currencies].sort((a, b) => b[1] - a[1])[0][0]
    return priced
      .filter((source) => (source.currency ?? '') === currency)
      .reduce((best, source) =>
        source.priceMinor! < best.priceMinor! ? source : best,
      )
  }
  return [...sources].sort(
    (a, b) => RESULT_ORDER[a.result] - RESULT_ORDER[b.result],
  )[0]
}

/**
 * One group per knife, in the order its first row appears in `rows`, so
 * groups follow the current sort. A tab only picks which knives are listed:
 * each group holds all the knife's listings in `pool` (the search and store
 * filter), so the row leads with the knife's best in-stock price even when
 * only another store matched the tab (an Out of stock tab listing a knife
 * that one store sold out of). The tab's own rows come first.
 */
export function groupByKnife(
  rows: MonitoredSource[],
  pool: MonitoredSource[] = rows,
): KnifeGroup[] {
  const groups = new Map<string, MonitoredSource[]>()
  for (const source of rows) {
    const list = groups.get(source.knife.id) ?? []
    list.push(source)
    groups.set(source.knife.id, list)
  }
  for (const source of pool) {
    const list = groups.get(source.knife.id)
    if (list && !list.some((row) => row.sourceId === source.sourceId))
      list.push(source)
  }
  return [...groups].map(([knifeId, sources]) => ({
    knifeId,
    lead: leadSource(sources),
    sources,
  }))
}

/**
 * The knife's stores that sell it now in the row's currency, cheapest
 * first; the row's own listing leads among equal prices.
 */
export function buyableStores(
  sources: readonly MonitoredSource[],
  lead: MonitoredSource,
): MonitoredSource[] {
  return sources
    .filter(
      (source) =>
        hasBuyablePrice(source) &&
        source.result !== 'pending' &&
        source.currency === lead.currency,
    )
    .sort(
      (a, b) =>
        a.priceMinor! - b.priceMinor! ||
        Number(b === lead) - Number(a === lead) ||
        a.storeName.localeCompare(b.storeName),
    )
}
