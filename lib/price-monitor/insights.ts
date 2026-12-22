import type Database from 'better-sqlite3'
import type { StorePlan } from '@/lib/price-monitor/store-plan'
import {
  getEligibility,
  isIgnoredOfficialOutOfStock,
  type EligibilitySettings,
} from '@/lib/price-monitor/eligibility'
import {
  classifyAttentionRows,
  type AttentionVerdict,
} from '@/lib/price-monitor/attention-filter'
import { parseStoredPrice, toMinorUnits } from '@/lib/price-monitor/money'
import {
  readPriceSightings,
  type PriceSighting,
} from '@/lib/price-monitor/price-seen'
import { withMonitorScope } from '@/lib/price-monitor/scope'
import {
  classifyPriceMoves,
  type PriceMoveClass,
} from '@/lib/price-monitor/price-moves'
import { isStaleOutOfStock } from '@/lib/price-monitor/schedule'
import type {
  Availability,
  PriceSourceOrigin,
  PriceSourceStatus,
  PriceWatchMode,
  RetireHint,
} from '@/lib/price-monitor/shared'

/**
 * Read models for the Price Drops page and the Market tab. Everything comes
 * from the permanent history tables; nothing here writes.
 */

export const HISTORY_RANGES = ['7d', '1m', '3m', '6m', '1y', 'all'] as const
export type HistoryRange = (typeof HISTORY_RANGES)[number]

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
const RANGE_DAYS: Record<Exclude<HistoryRange, 'all'>, number> = {
  '7d': 7,
  '1m': 30,
  '3m': 90,
  '6m': 182,
  '1y': 365,
}

export function parseHistoryRange(value: string | null): HistoryRange {
  return (HISTORY_RANGES as readonly string[]).includes(value ?? '')
    ? (value as HistoryRange)
    : '3m'
}

/** Start of a range, or null for all history. */
export function rangeStart(range: HistoryRange, now: number): number | null {
  return range === 'all' ? null : now - RANGE_DAYS[range] * DAY_MS
}

/**
 * When each out-of-stock source went out of stock: the first reading of its
 * current out-of-stock run. Readings AI did not confirm and readings without
 * a stock status do not end a run. Keyed by source id, ISO times.
 */
export function readOutOfStockSince(
  database: Database.Database,
  sourceId: number | null = null,
): Map<number, string> {
  const rows = database
    .prepare(
      `SELECT s.id AS sourceId,
              (SELECT MIN(p.observed_at) FROM price_snapshots p
               WHERE p.source_id = s.id AND p.availability = 'out_of_stock'
                 AND p.ai_review IS NOT 'unconfirmed'
                 AND p.id > COALESCE((
                   SELECT MAX(q.id) FROM price_snapshots q
                   WHERE q.source_id = s.id
                     AND q.availability NOT IN ('out_of_stock', 'unknown')
                     AND q.ai_review IS NOT 'unconfirmed'), 0)) AS since
       FROM price_sources s
       WHERE s.removed_at IS NULL AND s.last_availability = 'out_of_stock'
         AND (@sourceId IS NULL OR s.id = @sourceId)`,
    )
    .all({ sourceId }) as Array<{ sourceId: number; since: string | null }>
  return new Map(
    rows
      .filter((row) => row.since !== null)
      .map((row) => [row.sourceId, row.since!]),
  )
}

/**
 * Failing sources whose latest check found no page at all (HTTP 404 or 410):
 * the listing is probably gone. The engine pauses them after three in a row.
 */
export function readMissingPageSourceIds(
  database: Database.Database,
): Set<number> {
  const rows = database
    .prepare(
      `SELECT s.id AS sourceId,
              (SELECT l.http_status FROM price_check_log l
               WHERE l.source_id = s.id ORDER BY l.id DESC LIMIT 1) AS status
       FROM price_sources s
       WHERE s.removed_at IS NULL AND s.status = 'failed'`,
    )
    .all() as Array<{ sourceId: number; status: number | null }>
  return new Set(
    rows
      .filter((row) => row.status === 404 || row.status === 410)
      .map((row) => row.sourceId),
  )
}

/** Pure: why the UI should suggest Pause or another store, if at all. */
export function retireHintFor(input: {
  outOfStockSince: string | null
  pageGone: boolean
  now: number
}): RetireHint | null {
  if (input.pageGone) return 'page_gone'
  const since = input.outOfStockSince ? Date.parse(input.outOfStockSince) : NaN
  return isStaleOutOfStock(Number.isFinite(since) ? since : null, input.now)
    ? 'long_out_of_stock'
    : null
}

export type KnifeRef = {
  id: string
  name: string
  brand: string
  image: string | null
  /**
   * Model number, steel and handle, so knives that share a name (three
   * "Drop Bear" variants) can be told apart.
   */
  subtitle: string | null
}

export type ChangeEvent = {
  id: string
  type: 'price' | 'stock'
  /** drop | increase for price; out_of_stock | back_in_stock for stock. */
  kind: 'drop' | 'increase' | 'out_of_stock' | 'back_in_stock'
  knife: KnifeRef
  sourceId: number
  storeName: string
  sourceUrl: string
  previousPriceMinor: number | null
  priceMinor: number | null
  currency: string | null
  deltaMinor: number | null
  deltaPct: number | null
  occurredAt: string
  /**
   * A store's first reading measured against another of the knife's stores
   * (price-monitor/new-store): that store, cheaper than it (drop) or out of
   * stock (back in stock). Null for a store's own change.
   */
  previousStoreName?: string | null
}

export type SourceSummary = {
  sourceId: number
  knife: KnifeRef
  storeName: string
  laneKey: string
  url: string
  status: PriceSourceStatus
  priceMinor: number | null
  currency: string | null
  availability: Availability | null
  lastCheckedAt: string | null
  lastError: string | null
  /** When it went out of stock (out-of-stock sources only). */
  since: string | null
  /** The knife's own product link (its official store). */
  official: boolean
  /**
   * The official link is out of stock and the setting quiets its
   * out-of-stock alerts. It still counts and is checked as usual.
   */
  stockAlertsOff: boolean
}

/**
 * Where a monitored source stands after its latest check: the last price
 * change inside the window (if the price still sits there), stock, or a
 * problem reading the page.
 */
export const SOURCE_RESULTS = [
  'drop',
  'increase',
  'restocked',
  'out_of_stock',
  'same',
  'attention',
  'pending',
] as const
export type SourceResult = (typeof SOURCE_RESULTS)[number]

/** A source back in stock within this many days reads as Restocked. */
export const RESTOCK_DAYS = 7

/** One monitored store listing, as the status timeline and table show it. */
export type MonitoredSource = SourceSummary & {
  result: SourceResult
  /** Price before the latest change in the window, when there was one. */
  previousPriceMinor: number | null
  deltaMinor: number | null
  deltaPct: number | null
  changedAt: string | null
  /**
   * No change only: how far the price moved in the window, in percent, when
   * it stayed under the Minimum change (shown as a muted hint).
   */
  driftPct: number | null
  /** The price moved and came back to an earlier level in the window. */
  fluctuating: boolean
  /** Regular price in this source's currency, when comparable. */
  paidMinor: number | null
  /** Currency of the stored regular price, when it names one. */
  paidCurrency: string | null
  /**
   * When the next check is expected: for a link already due, when its
   * store's queue reaches it at the store's pace.
   */
  nextCheckAt: string | null
  /** Due now and waiting for its store's turn. */
  queued: boolean
  /** When it came back in stock, while that is the latest stock change. */
  restockedAt: string | null
  /**
   * When the page last showed a trusted price. A failed or blocked check
   * keeps the last price, so this says how old it is.
   */
  priceSeenAt: string | null
  /** The listing may be gone for good: suggest Pause or another store. */
  retireHint: RetireHint | null
  /**
   * For a page in trouble (result 'attention'): whether it needs the user,
   * is quiet (grey mark only) or was put off (price-monitor/attention-filter).
   */
  attention: AttentionVerdict | null
}

/**
 * What the Price Drops page polls every minute: KPIs, every monitored
 * listing and the round. Kept small on purpose; per-knife
 * history comes from /api/prices/history.
 */
export type PriceOverview = {
  windowDays: number
  kpis: {
    monitoredKnives: number
    /** Knives with at least one store URL, monitored or not. */
    knivesWithSources: number
    sources: number
    stores: number
    drops: number
    increases: number
    outOfStock: number
    lastSuccessAt: string | null
  }
  /** Every enabled source of a monitored knife. */
  monitored: MonitoredSource[]
  /**
   * Monitored knives an enabled listing of another variant (Other stores)
   * sells now. They are not in `monitored`, but a knife one of them sells
   * is not out of stock.
   */
  variantsSelling: string[]
  round: {
    /** How often each source is checked, or null when unknown. */
    intervalHours: number | null
    /** Checks in the last 24 hours that could not read a price. */
    failed24h: number
    /** The longest-ago latest check among monitored sources. */
    oldestCheckAt: string | null
    /**
     * Stores that cannot check all their links within the interval at their
     * pace: how many links, and how many hours one pass over them takes.
     */
    slowStores: Array<{ laneKey: string; links: number; cycleHours: number }>
  }
}

type KnifeRow = {
  id: string
  name: string
  brand: string
  images: string
  specs: string
  handle_material: string | null
  sold: number
  mode: PriceWatchMode
}

function firstImage(images: string): string | null {
  try {
    const list = JSON.parse(images) as unknown
    return Array.isArray(list) && typeof list[0] === 'string' ? list[0] : null
  } catch {
    return null
  }
}

/** Model number, steel and handle, without repeats; null when none is set. */
function knifeSubtitle(row: KnifeRow): string | null {
  let specs: { modelNumber?: unknown; bladeMaterial?: unknown } = {}
  try {
    specs = (JSON.parse(row.specs) as typeof specs | null) ?? {}
  } catch {
    // Unreadable specs only lose the subtitle.
  }
  const parts = [specs.modelNumber, specs.bladeMaterial, row.handle_material]
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter(Boolean)
  const unique = [...new Set(parts)]
  return unique.length ? unique.join(' · ') : null
}

function storedPrice(specs: string): string | undefined {
  try {
    return (JSON.parse(specs) as { price?: string }).price
  } catch {
    return undefined
  }
}

/**
 * Knives with store URLs, plus (unless `activeOnly`) knives that only have
 * past price or stock events left; with `everyKnife`, the whole vault.
 */
function readKnives(
  database: Database.Database,
  options: { activeOnly?: boolean; everyKnife?: boolean } = {},
): Map<string, KnifeRow> {
  const history = options.activeOnly
    ? ''
    : `OR k.id IN (SELECT knife_id FROM price_change_events)
          OR k.id IN (SELECT knife_id FROM stock_events)`
  const rows = database
    .prepare(
      `SELECT k.id, k.name, k.brand, k.images, k.specs, k.handle_material,
              k.sold, COALESCE(w.mode, 'auto') AS mode
       FROM knives k LEFT JOIN price_watch w ON w.knife_id = k.id
       WHERE ${options.everyKnife ? 1 : 0}
          OR k.id IN (SELECT knife_id FROM price_sources
                      WHERE removed_at IS NULL AND variant_search IS NULL)
          ${history}`,
    )
    .all() as KnifeRow[]
  return new Map(rows.map((row) => [row.id, row]))
}

const knifeRef = (row: KnifeRow | undefined, id: string): KnifeRef => ({
  id,
  name: row?.name ?? 'Deleted knife',
  brand: row?.brand ?? '',
  image: row ? firstImage(row.images) : null,
  subtitle: row ? knifeSubtitle(row) : null,
})

type EventRow = {
  id: number
  type: 'price' | 'stock'
  kind: ChangeEvent['kind']
  knife_id: string
  source_id: number
  store_name: string
  source_url: string
  previous_price_minor: number | null
  price_minor: number | null
  currency: string | null
  delta_minor: number | null
  delta_pct: number | null
  occurred_at: string
  previous_store_name: string | null
}

/** Changes of the knives' own stores, not of other-variant listings. */
const OWN_SOURCE = `source_id NOT IN
  (SELECT id FROM price_sources WHERE variant_search IS NOT NULL)`

const EVENTS_SQL = `
  SELECT id, 'price' AS type, direction AS kind, knife_id, source_id,
         store_name, source_url, previous_price_minor, price_minor, currency,
         delta_minor, delta_pct, occurred_at,
         (SELECT store_name FROM price_sources
          WHERE id = previous_source_id) AS previous_store_name
  FROM price_change_events WHERE ${OWN_SOURCE}
  UNION ALL
  SELECT id, 'stock' AS type, kind, knife_id, source_id, store_name,
         source_url, NULL, price_minor, currency, NULL, NULL, occurred_at,
         (SELECT store_name FROM price_sources
          WHERE id = previous_source_id) AS previous_store_name
  FROM stock_events WHERE ${OWN_SOURCE}`

function toEvent(row: EventRow, knives: Map<string, KnifeRow>): ChangeEvent {
  return {
    id: `${row.type}-${row.id}`,
    type: row.type,
    kind: row.kind,
    knife: knifeRef(knives.get(row.knife_id), row.knife_id),
    sourceId: row.source_id,
    storeName: row.store_name,
    sourceUrl: row.source_url,
    previousPriceMinor: row.previous_price_minor,
    priceMinor: row.price_minor,
    currency: row.currency,
    deltaMinor: row.delta_minor,
    deltaPct: row.delta_pct,
    occurredAt: row.occurred_at,
    previousStoreName: row.previous_store_name ?? null,
  }
}

/**
 * The stored events behind Inbox notifications, keyed like `ChangeEvent.id`
 * (`price-<id>` or `stock-<id>`).
 */
export function readChangeEventsById(
  database: Database.Database,
  ids: { price: readonly number[]; stock: readonly number[] },
): Map<string, ChangeEvent> {
  if (!ids.price.length && !ids.stock.length) return new Map()
  const rows = database
    .prepare(
      `SELECT * FROM (${EVENTS_SQL})
       WHERE (type = 'price' AND id IN (SELECT value FROM json_each(?)))
          OR (type = 'stock' AND id IN (SELECT value FROM json_each(?)))`,
    )
    .all(JSON.stringify(ids.price), JSON.stringify(ids.stock)) as EventRow[]
  const knives = readKnives(database)
  return new Map(
    rows.map((row) => {
      const event = toEvent(row, knives)
      return [event.id, event]
    }),
  )
}

/** Price and stock events since a moment, newest first (MCP price tools). */
export function listChangeEvents(
  database: Database.Database,
  options: { since: string; limit?: number },
): ChangeEvent[] {
  const rows = database
    .prepare(
      `SELECT * FROM (${EVENTS_SQL}) WHERE occurred_at >= ?
       ORDER BY occurred_at DESC, id DESC LIMIT ?`,
    )
    .all(options.since, options.limit ?? 100) as EventRow[]
  const knives = readKnives(database)
  return rows.map((row) => toEvent(row, knives))
}

type SourceRow = {
  id: number
  knife_id: string
  store_name: string
  lane_key: string
  url: string
  origin: PriceSourceOrigin
  enabled: number
  status: PriceSourceStatus
  last_price_minor: number | null
  last_currency: string | null
  last_availability: Availability | null
  last_checked_at: string | null
  last_success_at: string | null
  last_error: string | null
  next_check_at: string | null
  consecutive_failures: number
  attention_since: string | null
  attention_snoozed_until: string | null
}

function toSourceSummary(
  row: SourceRow,
  knives: Map<string, KnifeRow>,
  since: string | null = null,
  stockAlertsOff = false,
): SourceSummary {
  return {
    sourceId: row.id,
    knife: knifeRef(knives.get(row.knife_id), row.knife_id),
    storeName: row.store_name,
    laneKey: row.lane_key,
    url: row.url,
    status: row.status,
    priceMinor: row.last_price_minor,
    currency: row.last_currency,
    availability: row.last_availability,
    lastCheckedAt: row.last_checked_at,
    lastError: row.last_error,
    since,
    official: row.origin === 'auto',
    stockAlertsOff,
  }
}

/**
 * Out of stock always counts. The official-site setting only quiets the
 * out-of-stock alerts of the knife's own link (`alertsOff`).
 */
function stockRules(
  settings: Pick<EligibilitySettings, 'ignoreOfficialOutOfStock'>,
) {
  const alertsOff = (source: SourceRow) =>
    isIgnoredOfficialOutOfStock(
      { origin: source.origin, availability: source.last_availability },
      settings,
    )
  const soldOut = (source: SourceRow) =>
    source.last_availability === 'out_of_stock'
  return { alertsOff, soldOut }
}

/** Knives scheduled monitoring covers: eligible, with an enabled source. */
function monitoredKnifeIds(
  database: Database.Database,
  sources: readonly SourceRow[],
  knives: Map<string, KnifeRow>,
  settings: EligibilitySettings,
): Set<string> {
  const scoped = withMonitorScope(database, settings)
  const enabledByKnife = new Map<string, number>()
  for (const source of sources)
    if (source.enabled === 1)
      enabledByKnife.set(
        source.knife_id,
        (enabledByKnife.get(source.knife_id) ?? 0) + 1,
      )
  const monitored = new Set<string>()
  for (const [knifeId, count] of enabledByKnife) {
    const knife = knives.get(knifeId)
    if (
      knife &&
      getEligibility(
        {
          id: knifeId,
          sold: knife.sold === 1,
          specs: { price: storedPrice(knife.specs) },
        },
        knife.mode,
        count,
        scoped,
      ).monitored
    )
      monitored.add(knifeId)
  }
  return monitored
}

const SOURCE_SQL = `SELECT id, knife_id, store_name, lane_key, url, origin, enabled, status,
         last_price_minor, last_currency, last_availability,
         last_checked_at, last_success_at, last_error, next_check_at,
         consecutive_failures, attention_since, attention_snoozed_until
  FROM price_sources WHERE removed_at IS NULL AND variant_search IS NULL`

/** One knife's market at a glance, for the MCP price tools. */
export type KnifeSummary = {
  knife: KnifeRef
  monitored: boolean
  sources: number
  /** Lowest in-stock price; the most common currency among the sources. */
  bestPriceMinor: number | null
  currency: string | null
  /** Regular price in the same currency, when comparable. */
  paidMinor: number | null
  outOfStock: boolean
  lastChange: ChangeEvent | null
  lastCheckedAt: string | null
}

function mostCommon(values: string[]): string | null {
  const counts = new Map<string, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  let best: string | null = null
  for (const [value, count] of counts)
    if (best === null || count > (counts.get(best) ?? 0)) best = value
  return best
}

/** Best in-stock price, stock and latest check across a knife's stores. */
function readMarket(
  list: readonly SourceRow[],
  soldOut: (source: SourceRow) => boolean,
  sightings: ReadonlyMap<number, PriceSighting>,
) {
  const priced = list.filter(
    (source) =>
      source.last_price_minor !== null &&
      source.last_currency &&
      source.last_availability !== 'out_of_stock' &&
      !sightings.get(source.id)?.goneSince,
  )
  const currency = mostCommon(priced.map((s) => s.last_currency!))
  const inCurrency = priced.filter((s) => s.last_currency === currency)
  const checked = list
    .map((source) => source.last_checked_at)
    .filter((value): value is string => Boolean(value))
    .sort()
  return {
    bestPriceMinor: inCurrency.length
      ? Math.min(...inCurrency.map((s) => s.last_price_minor!))
      : null,
    currency,
    outOfStock: list.length > 0 && list.every(soldOut),
    lastCheckedAt: checked.at(-1) ?? null,
  }
}

function groupSourcesByKnife(sources: readonly SourceRow[]) {
  const byKnife = new Map<string, SourceRow[]>()
  for (const source of sources) {
    const list = byKnife.get(source.knife_id) ?? []
    list.push(source)
    byKnife.set(source.knife_id, list)
  }
  return byKnife
}

/**
 * Why a knife is not on the schedule:
 * - stopped: set to Never monitor;
 * - paused: every store link of its own is paused;
 * - no_link: it has no store link;
 * - sold: sold, and Skip sold knives is on;
 * - out_of_scope: outside What to monitor.
 */
export type UnmonitoredReason =
  'stopped' | 'paused' | 'no_link' | 'sold' | 'out_of_scope'

/** A knife scheduled checks leave out, for the Not monitored tab. */
export type UnmonitoredKnife = {
  knife: KnifeRef
  reason: UnmonitoredReason
  /** Its last known best in-stock price. */
  bestPriceMinor: number | null
  currency: string | null
  outOfStock: boolean
  lastCheckedAt: string | null
}

/** Every knife in the vault that Price Drops does not list, and why. */
export function buildUnmonitoredKnives(
  database: Database.Database,
  settings: EligibilitySettings,
): UnmonitoredKnife[] {
  const scoped = withMonitorScope(database, settings)
  const { soldOut } = stockRules(settings)
  const sourcesByKnife = groupSourcesByKnife(
    database.prepare(SOURCE_SQL).all() as SourceRow[],
  )
  const sightings = readPriceSightings(database)
  const result: UnmonitoredKnife[] = []
  for (const [knifeId, knife] of readKnives(database, { everyKnife: true })) {
    const sources = sourcesByKnife.get(knifeId) ?? []
    const { monitored, reason } = getEligibility(
      {
        id: knifeId,
        sold: knife.sold === 1,
        specs: { price: storedPrice(knife.specs) },
      },
      knife.mode,
      sources.filter((source) => source.enabled === 1).length,
      scoped,
    )
    if (monitored) continue
    result.push({
      knife: knifeRef(knife, knifeId),
      reason:
        reason === 'off'
          ? 'stopped'
          : reason === 'sold' || reason === 'out_of_scope'
            ? reason
            : sources.length
              ? 'paused'
              : 'no_link',
      ...readMarket(sources, soldOut, sightings),
    })
  }
  return result
}

/**
 * Every knife with a store URL: best price, stock and its latest change.
 * Read on demand (MCP), not by the Price Drops page.
 */
export function buildKnifeSummaries(
  database: Database.Database,
  settings: EligibilitySettings,
): KnifeSummary[] {
  const knives = readKnives(database)
  const sources = database.prepare(SOURCE_SQL).all() as SourceRow[]
  const monitored = monitoredKnifeIds(database, sources, knives, settings)
  const { soldOut } = stockRules(settings)
  const sightings = readPriceSightings(database)
  const lastChangeByKnife = new Map(
    (
      database
        .prepare(
          `SELECT * FROM (
             SELECT e.*, ROW_NUMBER() OVER (
               PARTITION BY knife_id ORDER BY occurred_at DESC, id DESC
             ) AS rank
             FROM (${EVENTS_SQL}) e
           ) WHERE rank = 1`,
        )
        .all() as EventRow[]
    ).map((row) => [row.knife_id, toEvent(row, knives)]),
  )
  return [...groupSourcesByKnife(sources)]
    .map(([knifeId, list]): KnifeSummary => {
      const knife = knives.get(knifeId)
      const market = readMarket(list, soldOut, sightings)
      return {
        knife: knifeRef(knife, knifeId),
        monitored: monitored.has(knifeId),
        sources: list.length,
        ...market,
        paidMinor: paidIn(knife, market.currency),
        lastChange: lastChangeByKnife.get(knifeId) ?? null,
      }
    })
    .sort(
      (a, b) =>
        (b.lastChange?.occurredAt ?? '').localeCompare(
          a.lastChange?.occurredAt ?? '',
        ) || a.knife.name.localeCompare(b.knife.name),
    )
}

/** Every source currently out of stock, with when it went out of stock. */
export function readOutOfStockSources(
  database: Database.Database,
  settings: Pick<EligibilitySettings, 'ignoreOfficialOutOfStock'> = {},
): SourceSummary[] {
  const knives = readKnives(database, { activeOnly: true })
  const since = readOutOfStockSince(database)
  const { soldOut } = stockRules(settings)
  return (database.prepare(SOURCE_SQL).all() as SourceRow[])
    .filter(soldOut)
    .map((source) =>
      toSourceSummary(source, knives, since.get(source.id) ?? null),
    )
}

/**
 * Eligibility plus the notification Minimum change, which also decides which
 * price moves count as a change on the page (0 or missing: every move).
 */
export type OverviewSettings = EligibilitySettings & {
  thresholds?: { minPercent: number }
}

export function buildPriceOverview(
  database: Database.Database,
  settings: OverviewSettings,
  options: {
    now?: number
    windowDays?: number
    /** Check frequency from the schedule, shown with the status timeline. */
    frequencyMs?: number
    /** The store queues' plan (store-plan.ts): expected times, slow stores. */
    plan?: Pick<StorePlan, 'projected' | 'slow'>
  } = {},
): PriceOverview {
  const now = options.now ?? Date.now()
  const windowDays = options.windowDays ?? 30
  const since = new Date(now - windowDays * DAY_MS).toISOString()
  const knives = readKnives(database, { activeOnly: true })

  const sources = database.prepare(SOURCE_SQL).all() as SourceRow[]
  const { alertsOff, soldOut } = stockRules(settings)

  const monitored = monitoredKnifeIds(database, sources, knives, settings)

  const windowRows = database
    .prepare(
      `SELECT * FROM (${EVENTS_SQL}) WHERE type = 'price' AND occurred_at >= ?
       ORDER BY occurred_at DESC, id DESC`,
    )
    .all(since) as EventRow[]
  const moves = classifyWindowMoves(
    sources,
    windowRows,
    settings.thresholds?.minPercent ?? 0,
  )
  const significant = new Set(
    [...moves.values()].flatMap((move) => move.significantIds),
  )

  const enabledSources = sources.filter(
    (source) => source.enabled === 1 && monitored.has(source.knife_id),
  )
  const monitoredSources = buildMonitoredSources(
    enabledSources,
    knives,
    moves,
    {
      attention: classifyAttentionRows(
        enabledSources.map((source) => ({
          id: source.id,
          knifeId: source.knife_id,
          status: source.status,
          consecutiveFailures: source.consecutive_failures,
          attentionSince: source.attention_since,
          snoozedUntil: source.attention_snoozed_until,
          priceMinor: source.last_price_minor,
          currency: source.last_currency,
        })),
        (knifeId, currency) => {
          const knife = knives.get(knifeId)
          const inCurrency = paidCurrency(knife) || currency
          const minor = paidIn(knife, inCurrency)
          return minor !== null && inCurrency
            ? { minor, currency: inCurrency }
            : null
        },
        now,
      ),
      outOfStockSince: readOutOfStockSince(database),
      missingPages: readMissingPageSourceIds(database),
      latestStock: readLatestStockEvents(database),
      priceSeen: readPriceSeen(database),
      now,
      alertsOff,
      projected: options.plan?.projected,
    },
  )
  const dayAgo = new Date(now - DAY_MS).toISOString()
  const oldestCheckAt =
    monitoredSources
      .map((source) => source.lastCheckedAt)
      .filter((value): value is string => Boolean(value))
      .sort()[0] ?? null

  const lastSuccess = sources
    .map((source) => source.last_success_at)
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1)

  return {
    windowDays,
    kpis: {
      monitoredKnives: monitored.size,
      knivesWithSources: new Set(sources.map((source) => source.knife_id)).size,
      sources: sources.filter((s) => monitored.has(s.knife_id)).length,
      stores: new Set(
        sources
          .filter((s) => monitored.has(s.knife_id))
          .map((source) => source.lane_key),
      ).size,
      // Moves under the Minimum change are noise: they stay in history, but
      // not in the drop and increase counts.
      drops: windowRows.filter(
        (row) => row.kind === 'drop' && significant.has(row.id),
      ).length,
      increases: windowRows.filter(
        (row) => row.kind === 'increase' && significant.has(row.id),
      ).length,
      outOfStock: sources.filter(soldOut).length,
      lastSuccessAt: lastSuccess ?? null,
    },
    monitored: monitoredSources,
    variantsSelling: (
      database
        .prepare(
          `SELECT DISTINCT knife_id FROM price_sources
           WHERE removed_at IS NULL AND enabled = 1
             AND variant_search IS NOT NULL
             AND last_availability IS NOT NULL
             AND last_availability <> 'out_of_stock'`,
        )
        .all() as { knife_id: string }[]
    )
      .map((row) => row.knife_id)
      .filter((knifeId) => monitored.has(knifeId)),
    round: {
      intervalHours: options.frequencyMs
        ? Math.round((options.frequencyMs / HOUR_MS) * 10) / 10
        : null,
      failed24h: (
        database
          .prepare(
            `SELECT COUNT(*) AS n FROM price_check_log
             WHERE started_at >= ? AND outcome IN ('failed', 'blocked')`,
          )
          .get(dayAgo) as { n: number }
      ).n,
      oldestCheckAt,
      slowStores: (options.plan?.slow ?? []).map((store) => ({
        laneKey: store.laneKey,
        links: store.links,
        cycleHours: Math.round((store.cycleMs / HOUR_MS) * 10) / 10,
      })),
    },
  }
}

function paidCurrency(knife: KnifeRow | undefined) {
  if (!knife) return null
  return parseStoredPrice(storedPrice(knife.specs))?.currency || null
}

function paidIn(knife: KnifeRow | undefined, currency: string | null) {
  if (!knife || !currency) return null
  const paid = parseStoredPrice(storedPrice(knife.specs))
  return paid && (paid.currency === currency || !paid.currency)
    ? toMinorUnits(paid.amount, currency)
    : null
}

/** The latest stock change per source. */
function readLatestStockEvents(database: Database.Database) {
  // SQLite takes the bare columns from the row holding the MAX.
  const rows = database
    .prepare(
      `SELECT source_id, kind, MAX(occurred_at) AS at
       FROM stock_events GROUP BY source_id`,
    )
    .all() as Array<{
    source_id: number
    kind: 'out_of_stock' | 'back_in_stock'
    at: string
  }>
  return new Map(rows.map((row) => [row.source_id, row]))
}

/** When each source last showed a trusted price. */
function readPriceSeen(database: Database.Database) {
  const rows = database
    .prepare(
      `SELECT source_id, MAX(last_seen_at) AS at FROM price_snapshots
       WHERE price_minor IS NOT NULL
         AND (ai_review IS NULL OR ai_review != 'unconfirmed')
       GROUP BY source_id`,
    )
    .all() as Array<{ source_id: number; at: string }>
  return new Map(rows.map((row) => [row.source_id, row.at]))
}

/** Classifies each source's price events in the window (newest first in). */
function classifyWindowMoves(
  sources: SourceRow[],
  windowPriceEvents: EventRow[],
  minPercent: number,
): Map<number, PriceMoveClass> {
  const bySource = new Map<number, EventRow[]>()
  for (const row of windowPriceEvents) {
    const list = bySource.get(row.source_id) ?? []
    list.push(row)
    bySource.set(row.source_id, list)
  }
  const current = new Map(sources.map((source) => [source.id, source]))
  const moves = new Map<number, PriceMoveClass>()
  for (const [sourceId, rows] of bySource) {
    const source = current.get(sourceId)
    moves.set(
      sourceId,
      classifyPriceMoves(
        rows
          .filter(
            (row) =>
              row.previous_price_minor !== null && row.price_minor !== null,
          )
          .reverse()
          .map((row) => ({
            id: row.id,
            previousPriceMinor: row.previous_price_minor!,
            priceMinor: row.price_minor!,
            currency: row.currency,
            occurredAt: row.occurred_at,
          })),
        {
          priceMinor: source?.last_price_minor ?? null,
          currency: source?.last_currency ?? null,
        },
        minPercent,
      ),
    )
  }
  return moves
}

function sourceResult(
  source: SourceRow,
  move: PriceMoveClass | undefined,
  restockedAt: string | null,
  now: number,
): SourceResult {
  if (!source.last_checked_at) return 'pending'
  // A problem comes before stock, so every source the Inbox reports as
  // needing attention is listed under Needs attention, even when its last
  // stock reading was out of stock.
  if (
    source.status === 'failed' ||
    source.status === 'blocked' ||
    source.status === 'price_unavailable' ||
    source.status === 'needs_review'
  )
    return 'attention'
  if (source.last_availability === 'out_of_stock') return 'out_of_stock'
  // Only a counted change that still stands; noise and bounces are no change.
  if (move && move.result !== 'same') return move.result
  if (restockedAt && Date.parse(restockedAt) >= now - RESTOCK_DAYS * DAY_MS)
    return 'restocked'
  return 'same'
}

function buildMonitoredSources(
  sources: SourceRow[],
  knives: Map<string, KnifeRow>,
  moves: Map<number, PriceMoveClass>,
  context: {
    outOfStockSince: ReadonlyMap<number, string>
    missingPages: ReadonlySet<number>
    latestStock: ReturnType<typeof readLatestStockEvents>
    priceSeen: ReadonlyMap<number, string>
    now: number
    alertsOff: (row: SourceRow) => boolean
    attention: ReadonlyMap<number, AttentionVerdict>
    /** Due links: when their store's queue reaches them. */
    projected?: StorePlan['projected']
  },
): MonitoredSource[] {
  return sources.map((source) => {
    const move = moves.get(source.id)
    const alertsOff = context.alertsOff(source)
    const latestStock = context.latestStock.get(source.id)
    const restockedAt =
      source.last_availability !== 'out_of_stock' &&
      latestStock?.kind === 'back_in_stock'
        ? latestStock.at
        : null
    const result = sourceResult(source, move, restockedAt, context.now)
    const changed = result === 'drop' || result === 'increase'
    const outOfStockSince =
      source.last_availability === 'out_of_stock'
        ? (context.outOfStockSince.get(source.id) ?? null)
        : null
    const knife = knives.get(source.knife_id)
    const planned = context.projected?.get(source.id)
    return {
      ...toSourceSummary(source, knives, outOfStockSince, alertsOff),
      result,
      previousPriceMinor: changed ? (move?.previousPriceMinor ?? null) : null,
      deltaMinor: changed ? (move?.deltaMinor ?? null) : null,
      deltaPct: changed ? (move?.deltaPct ?? null) : null,
      changedAt: changed ? (move?.changedAt ?? null) : null,
      driftPct: result === 'same' ? (move?.driftPct ?? null) : null,
      fluctuating: (changed || result === 'same') && Boolean(move?.fluctuating),
      paidMinor: paidIn(knife, source.last_currency),
      paidCurrency: paidCurrency(knife),
      nextCheckAt: planned
        ? new Date(planned.at).toISOString()
        : source.next_check_at,
      queued: planned !== undefined,
      restockedAt: result === 'restocked' ? restockedAt : null,
      priceSeenAt: context.priceSeen.get(source.id) ?? null,
      retireHint: retireHintFor({
        outOfStockSince,
        pageGone: context.missingPages.has(source.id),
        now: context.now,
      }),
      attention:
        result === 'attention'
          ? (context.attention.get(source.id) ?? { class: 'attention' })
          : null,
    }
  })
}

export type HistoryPoint = {
  /** Start of this state (clamped to the range start). */
  from: string
  /** Last time the state was confirmed. */
  to: string
  priceMinor: number | null
  currency: string | null
  availability: Availability
}

export type SourceHistory = {
  sourceId: number
  storeName: string
  url: string
  /** Removed sources keep their history and are labelled in the chart. */
  removed: boolean
  /**
   * A listing of another variant of the model (Other stores), drawn apart:
   * its title as the store lists it.
   */
  variantTitle?: string
  /** Readings the line is drawn from: AI-unconfirmed ones are left out. */
  points: HistoryPoint[]
  /**
   * Readings AI could not confirm (`ai_review = 'unconfirmed'`) in the
   * range. They never became the source's price, so they are marked apart.
   */
  unconfirmed: HistoryPoint[]
}

/** The lowest or highest price ever seen in one currency, in stock. */
export type PriceExtreme = {
  priceMinor: number
  /** When the store first showed it. */
  at: string
  /** The last time it was still seen. */
  until: string
  sourceId: number
  storeName: string
}

/**
 * Figures over the knife's whole history, whatever the chart range: the
 * stats row, the all-time low marker and the best current offer.
 */
export type KnifeHistoryStats = {
  /** Currency of the figures: the one most current offers use. */
  currency: string | null
  lowest: PriceExtreme | null
  highest: PriceExtreme | null
  /** First recorded reading of any source, removed ones included. */
  trackingSince: string | null
  /**
   * Lowest current in-stock price among active sources. A price its page no
   * longer shows does not count (price-monitor/price-seen).
   */
  bestNow: {
    priceMinor: number
    sourceId: number
    storeName: string
    url: string
    availability: Availability | null
  } | null
  /** Regular price in `currency`, when comparable. */
  paidMinor: number | null
  /** Best price now minus the regular price, and that as a percentage. */
  gapMinor: number | null
  gapPct: number | null
}

export type KnifeHistory = {
  knife: KnifeRef
  paid: { amount: number; currency: string } | null
  range: HistoryRange
  rangeStart: string | null
  /**
   * Where the chart's time axis starts: the range start, or the first
   * reading when the range reaches back before tracking began.
   */
  chartStart: string | null
  sources: SourceHistory[]
  events: ChangeEvent[]
  stats: KnifeHistoryStats
}

const TRUSTED_SNAPSHOT = "(ai_review IS NULL OR ai_review <> 'unconfirmed')"

type SnapshotPointRow = {
  observed_at: string
  last_seen_at: string
  price_minor: number | null
  currency: string | null
  availability: Availability
}

function readExtreme(
  database: Database.Database,
  knifeId: string,
  currency: string,
  order: 'ASC' | 'DESC',
): PriceExtreme | null {
  const row = database
    .prepare(
      `SELECT s.price_minor, s.observed_at, s.last_seen_at, s.source_id,
              p.store_name
       FROM price_snapshots s JOIN price_sources p ON p.id = s.source_id
       WHERE s.knife_id = ? AND s.currency = ? AND s.price_minor IS NOT NULL
         AND p.variant_search IS NULL
         AND s.availability <> 'out_of_stock'
         AND (s.ai_review IS NULL OR s.ai_review <> 'unconfirmed')
       ORDER BY s.price_minor ${order}, s.id DESC LIMIT 1`,
    )
    .get(knifeId, currency) as
    | {
        price_minor: number
        observed_at: string
        last_seen_at: string
        source_id: number
        store_name: string
      }
    | undefined
  return row
    ? {
        priceMinor: row.price_minor,
        at: row.observed_at,
        until: row.last_seen_at,
        sourceId: row.source_id,
        storeName: row.store_name,
      }
    : null
}

function buildHistoryStats(
  database: Database.Database,
  knife: KnifeRow,
  now: number,
): KnifeHistoryStats {
  const sightings = readPriceSightings(database, { knifeIds: [knife.id], now })
  const offers = database
    .prepare(
      `SELECT id, store_name, url, last_price_minor, last_currency,
              last_availability
       FROM price_sources
       WHERE knife_id = ? AND removed_at IS NULL AND variant_search IS NULL
         AND last_price_minor IS NOT NULL AND last_currency IS NOT NULL
         AND (last_availability IS NULL OR last_availability <> 'out_of_stock')
       ORDER BY last_price_minor, id`,
    )
    .all(knife.id) as Array<{
    id: number
    store_name: string
    url: string
    last_price_minor: number
    last_currency: string
    last_availability: Availability | null
  }>
  const current = offers.filter(
    (source) => !sightings.get(source.id)?.goneSince,
  )
  const currency =
    mostCommon(current.map((source) => source.last_currency)) ??
    mostCommon(
      (
        database
          .prepare(
            `SELECT currency FROM price_snapshots
             WHERE knife_id = ? AND currency IS NOT NULL
               AND price_minor IS NOT NULL AND ${TRUSTED_SNAPSHOT}`,
          )
          .all(knife.id) as Array<{ currency: string }>
      ).map((row) => row.currency),
    )
  const best = current.find((source) => source.last_currency === currency)
  const trackingSince =
    (
      database
        .prepare(
          'SELECT MIN(observed_at) AS since FROM price_snapshots WHERE knife_id = ?',
        )
        .get(knife.id) as { since: string | null }
    ).since ?? null
  const paidMinor = paidIn(knife, currency)
  const gapMinor =
    best && paidMinor !== null && paidMinor > 0
      ? best.last_price_minor - paidMinor
      : null
  return {
    currency,
    lowest: currency ? readExtreme(database, knife.id, currency, 'ASC') : null,
    highest: currency
      ? readExtreme(database, knife.id, currency, 'DESC')
      : null,
    trackingSince,
    bestNow: best
      ? {
          priceMinor: best.last_price_minor,
          sourceId: best.id,
          storeName: best.store_name,
          url: best.url,
          availability: best.last_availability,
        }
      : null,
    paidMinor,
    gapMinor,
    gapPct:
      gapMinor !== null && paidMinor
        ? Math.round((gapMinor / paidMinor) * 1000) / 10
        : null,
  }
}

/**
 * Step-line history per source for one knife. Includes the snapshot that
 * was current when the range started, so every line begins at the left edge.
 */
export function buildKnifeHistory(
  database: Database.Database,
  knifeId: string,
  range: HistoryRange,
  now = Date.now(),
): KnifeHistory | null {
  const knives = readKnives(database)
  const knife = database
    .prepare(
      `SELECT k.id, k.name, k.brand, k.images, k.specs, k.handle_material,
              k.sold, COALESCE(w.mode, 'auto') AS mode
       FROM knives k LEFT JOIN price_watch w ON w.knife_id = k.id
       WHERE k.id = ?`,
    )
    .get(knifeId) as KnifeRow | undefined
  if (!knife) return null
  knives.set(knife.id, knife)

  const start = rangeStart(range, now)
  const startIso = start === null ? null : new Date(start).toISOString()
  const sources = database
    .prepare(
      `SELECT id, store_name, url, removed_at, variant_search, variant_title
       FROM price_sources
       WHERE knife_id = ? AND (removed_at IS NULL OR id IN
         (SELECT source_id FROM price_snapshots WHERE knife_id = ?))
       ORDER BY removed_at IS NOT NULL, id`,
    )
    .all(knifeId, knifeId) as Array<{
    id: number
    store_name: string
    url: string
    removed_at: string | null
    variant_search: string | null
    variant_title: string | null
  }>

  const pointsFor = database.prepare(
    `SELECT observed_at, last_seen_at, price_minor, currency, availability
     FROM price_snapshots
     WHERE source_id = ? AND ${TRUSTED_SNAPSHOT}
       AND (? IS NULL OR last_seen_at >= ? OR id = (
         SELECT id FROM price_snapshots
         WHERE source_id = ? AND observed_at < ? AND ${TRUSTED_SNAPSHOT}
         ORDER BY id DESC LIMIT 1))
     ORDER BY id`,
  )
  const unconfirmedFor = database.prepare(
    `SELECT observed_at, last_seen_at, price_minor, currency, availability
     FROM price_snapshots
     WHERE source_id = ? AND ai_review = 'unconfirmed'
       AND (? IS NULL OR last_seen_at >= ?)
     ORDER BY id`,
  )
  const toPoint = (row: SnapshotPointRow): HistoryPoint => ({
    from: startIso && row.observed_at < startIso ? startIso : row.observed_at,
    to: row.last_seen_at,
    priceMinor: row.price_minor,
    currency: row.currency,
    availability: row.availability,
  })
  const history: SourceHistory[] = sources
    .map((source) => ({
      sourceId: source.id,
      storeName: source.store_name,
      url: source.url,
      removed: source.removed_at !== null,
      ...(source.variant_search !== null
        ? { variantTitle: source.variant_title || source.store_name }
        : {}),
      points: (
        pointsFor.all(
          source.id,
          startIso,
          startIso,
          source.id,
          startIso,
        ) as SnapshotPointRow[]
      ).map(toPoint),
      unconfirmed: (
        unconfirmedFor.all(source.id, startIso, startIso) as SnapshotPointRow[]
      ).map(toPoint),
    }))
    .filter(
      (source) =>
        source.points.length || source.unconfirmed.length || !source.removed,
    )

  const events = (
    database
      .prepare(
        `SELECT * FROM (${EVENTS_SQL})
         WHERE knife_id = ? AND (? IS NULL OR occurred_at >= ?)
         ORDER BY occurred_at DESC, id DESC LIMIT 100`,
      )
      .all(knifeId, startIso, startIso) as EventRow[]
  ).map((row) => toEvent(row, knives))

  const stats = buildHistoryStats(database, knife, now)
  const since = stats.trackingSince
  const paid = parseStoredPrice(storedPrice(knife.specs))
  return {
    knife: knifeRef(knife, knife.id),
    paid: paid && paid.currency ? paid : null,
    range,
    rangeStart: startIso,
    chartStart: since && (!startIso || since > startIso) ? since : startIso,
    sources: history,
    events,
    stats,
  }
}

export type CheckOutcome = 'ok' | 'no_price' | 'failed' | 'blocked'

export type SourceCheckStep = { action: string; detail: string; result: string }

/** One finished check of a source, as the check history shows it. */
export type SourceCheck = {
  id: number
  startedAt: string
  /** scheduled | manual | retry | probe */
  trigger: string
  outcome: CheckOutcome
  /** http | browser | headed | ai | solver, or null when nothing loaded. */
  method: string | null
  attempt: number
  httpStatus: number | null
  errorCode: string | null
  errorMessage: string | null
  durationMs: number
  /** What the AI problem solver did on the page. */
  solverSteps: SourceCheckStep[]
  /** The reading the check stored or confirmed, when it read one. */
  reading: {
    priceMinor: number | null
    currency: string | null
    availability: Availability
    aiReview: 'confirmed' | 'unconfirmed' | null
  } | null
}

export type SourceCheckHistory = {
  source: {
    id: number
    knifeId: string
    storeName: string
    url: string
    removed: boolean
  }
  checks: SourceCheck[]
}

const clip = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.slice(0, max) : ''

function parseSolverSteps(value: string | null): SourceCheckStep[] {
  if (!value) return []
  try {
    const list = JSON.parse(value) as unknown
    if (!Array.isArray(list)) return []
    return list
      .filter(
        (step): step is Record<string, unknown> =>
          Boolean(step) && typeof step === 'object',
      )
      .slice(0, 12)
      .map((step) => ({
        action: clip(step.action, 40),
        detail: clip(step.detail, 200),
        result: clip(step.result, 200),
      }))
      .filter((step) => step.action)
  } catch {
    return []
  }
}

type CheckRow = {
  id: number
  started_at: string
  trigger: string
  outcome: CheckOutcome
  method: string | null
  attempt: number
  http_status: number | null
  error_code: string | null
  error_message: string | null
  duration_ms: number
  solver_steps: string | null
}

type ReadingRow = {
  id: number
  check_log_id: number | null
  observed_at: string
  last_seen_at: string
  price_minor: number | null
  currency: string | null
  availability: Availability
  ai_review: string | null
}

/**
 * The latest checks of one source (newest first) with the reading each one
 * stored or confirmed. A check that only confirmed the previous reading
 * extended that snapshot instead of linking one, so it is matched by time;
 * an `ai_unconfirmed` check prefers the unconfirmed reading it repeated.
 * No page content or keys are stored in the log, so none can leave here.
 */
export function readSourceChecks(
  database: Database.Database,
  sourceId: number,
  limit = 30,
): SourceCheckHistory | null {
  const source = database
    .prepare(
      'SELECT id, knife_id, store_name, url, removed_at FROM price_sources WHERE id = ?',
    )
    .get(sourceId) as
    | {
        id: number
        knife_id: string
        store_name: string
        url: string
        removed_at: string | null
      }
    | undefined
  if (!source) return null
  const rows = database
    .prepare(
      `SELECT id, started_at, trigger, outcome, method, attempt, http_status,
              error_code, error_message, duration_ms, solver_steps
       FROM price_check_log WHERE source_id = ?
       ORDER BY started_at DESC, id DESC LIMIT ?`,
    )
    .all(sourceId, limit) as CheckRow[]
  const oldest = rows.at(-1)?.started_at
  const readings = oldest
    ? (database
        .prepare(
          `SELECT id, check_log_id, observed_at, last_seen_at, price_minor,
                  currency, availability, ai_review
           FROM price_snapshots
           WHERE source_id = ? AND last_seen_at >= ?
           ORDER BY id DESC`,
        )
        .all(sourceId, oldest) as ReadingRow[])
    : []
  const linked = new Map(
    readings
      .filter((row) => row.check_log_id !== null)
      .map((row) => [row.check_log_id!, row]),
  )
  const readingFor = (row: CheckRow): ReadingRow | null => {
    const own = linked.get(row.id)
    if (own) return own
    if (row.outcome !== 'ok' && row.outcome !== 'no_price') return null
    const end = new Date(
      Date.parse(row.started_at) + row.duration_ms,
    ).toISOString()
    const candidates = readings.filter(
      (reading) =>
        reading.observed_at <= end && reading.last_seen_at >= row.started_at,
    )
    const wantUnconfirmed = row.error_code === 'ai_unconfirmed'
    return (
      candidates.find(
        (reading) => (reading.ai_review === 'unconfirmed') === wantUnconfirmed,
      ) ??
      candidates[0] ??
      null
    )
  }
  return {
    source: {
      id: source.id,
      knifeId: source.knife_id,
      storeName: source.store_name,
      url: source.url,
      removed: source.removed_at !== null,
    },
    checks: rows.map((row) => {
      const reading = readingFor(row)
      return {
        id: row.id,
        startedAt: row.started_at,
        trigger: row.trigger,
        outcome: row.outcome,
        method: row.method,
        attempt: row.attempt,
        httpStatus: row.http_status,
        errorCode: row.error_code,
        errorMessage: row.error_message
          ? row.error_message.slice(0, 500)
          : null,
        durationMs: row.duration_ms,
        solverSteps: parseSolverSteps(row.solver_steps),
        reading: reading
          ? {
              priceMinor: reading.price_minor,
              currency: reading.currency,
              availability: reading.availability,
              aiReview:
                reading.ai_review === 'confirmed' ||
                reading.ai_review === 'unconfirmed'
                  ? reading.ai_review
                  : null,
            }
          : null,
      }
    }),
  }
}
