import type Database from 'better-sqlite3'
import { getLocalDb } from '@/lib/local-db'
import { laneLabel } from '@/lib/price-monitor/knife-stores'
import { parseStoredPrice } from '@/lib/price-monitor/money'
import type { Availability } from '@/lib/price-monitor/shared'
import { withVaultWriteSync } from '@/lib/vault-access'

/**
 * What changed on the Wishlist since the last visit: each knife's best store
 * price and stock then against now, so a price that went away and came back
 * is no news. A knife's stores are one item: only the knife's own best price
 * and stock count, not every store's move.
 */

/** Opening the Wishlist after this long away starts a new visit. */
export const WISHLIST_VISIT_GAP_MS = 60 * 60_000
/** Best-price moves under this share (percent) are left out. */
export const WISHLIST_NEWS_MIN_PERCENT = 2
/** What "Last 7 days" looks back on. */
const WEEK_MS = 7 * 86_400_000
/** Looking again this soon does not write to the vault. */
const SEEN_WRITE_MS = 60_000
const VISIT_KEY = 'last_visit'

export type WishlistNewsKind = 'drop' | 'back' | 'rise' | 'out'

/** Why the best price changed; `store` names the store it is about. */
export type WishlistNewsReason =
  /** `store` has the best price now. */
  | 'best_at'
  /** `store` had the best price and sold out. */
  | 'sold_out'
  /** `store` had the best price and its page shows none now. */
  | 'no_price'
  /** `store` had the best price before the knife sold out everywhere. */
  | 'was_at'

export type WishlistNewsItem = {
  knifeId: string
  kind: WishlistNewsKind
  currency: string
  /** Best price then; null when the knife was out of stock. */
  wasMinor: number | null
  /** Best price now; null when the knife is out of stock. */
  nowMinor: number | null
  /** Change in percent, negative for a drop; null for stock news. */
  changePct: number | null
  reason: WishlistNewsReason
  store: string
}

export type WishlistNews = {
  /** The last visit before this one; null on the first. */
  since: string | null
  /** Changes since then (on the first visit, the last 7 days). */
  items: WishlistNewsItem[]
  /** Changes in the last 7 days. */
  week: WishlistNewsItem[]
}

type Visit = {
  /** When the page was last looked at. */
  seenAt: string
  /** When the visit before the current one ended; null on the first. */
  since: string | null
}

type Reading = {
  sourceId: number
  laneKey: string
  storeName: string | null
  priceMinor: number | null
  currency: string | null
  availability: Availability
}
type PricedReading = Reading & { priceMinor: number; currency: string }

function isTime(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
}

function readVisit(db: Database.Database): Visit | null {
  const row = db
    .prepare('SELECT value FROM wishlist_meta WHERE key = ?')
    .get(VISIT_KEY) as { value: string } | undefined
  if (!row) return null
  try {
    const parsed = JSON.parse(row.value) as Partial<Visit> | null
    if (!isTime(parsed?.seenAt)) return null
    return {
      seenAt: parsed.seenAt,
      since: isTime(parsed.since) ? parsed.since : null,
    }
  } catch {
    // An unreadable value only means the next visit counts as the first.
    return null
  }
}

/**
 * The visit after the page is looked at now. Looking again within an hour
 * stays in the same visit, so its news stays; after that, the news starts
 * from the last time the page was seen.
 */
export function nextWishlistVisit(previous: Visit | null, now: number): Visit {
  const seenAt = new Date(now).toISOString()
  if (!previous) return { seenAt, since: null }
  const away = now - Date.parse(previous.seenAt)
  return {
    seenAt,
    since: away > WISHLIST_VISIT_GAP_MS ? previous.seenAt : previous.since,
  }
}

/** Records that the Wishlist is being looked at. */
export function recordWishlistVisit(now = Date.now()): void {
  withVaultWriteSync(() => {
    const db = getLocalDb()
    const previous = readVisit(db)
    if (previous) {
      const away = now - Date.parse(previous.seenAt)
      if (away >= 0 && away < SEEN_WRITE_MS) return
    }
    db.prepare(
      `INSERT INTO wishlist_meta (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    ).run(VISIT_KEY, JSON.stringify(nextWishlistVisit(previous, now)))
  })
}

/**
 * Each enabled store link's trusted reading in force at a moment. Other
 * variants' listings and removed links are left out, as in the best price.
 */
const READINGS_SQL = `
  SELECT s.id AS sourceId, s.lane_key AS laneKey, s.store_name AS storeName,
         p.price_minor AS priceMinor, p.currency, p.availability
  FROM price_sources s
  JOIN price_snapshots p ON p.id = (
    SELECT id FROM price_snapshots
    WHERE source_id = s.id AND observed_at <= ?
      AND (ai_review IS NULL OR ai_review <> 'unconfirmed')
    ORDER BY observed_at DESC, id DESC LIMIT 1)
  WHERE s.knife_id = ? AND s.enabled = 1 AND s.removed_at IS NULL
    AND s.variant_search IS NULL
  ORDER BY s.id`

/** Priced and not out of stock, cheapest first. */
function selling(readings: readonly Reading[]): PricedReading[] {
  return readings
    .filter(
      (reading): reading is PricedReading =>
        reading.priceMinor !== null &&
        reading.currency !== null &&
        reading.availability !== 'out_of_stock',
    )
    .sort((a, b) => a.priceMinor - b.priceMinor || a.sourceId - b.sourceId)
}

function soldOut(readings: readonly Reading[]): boolean {
  return (
    readings.length > 0 &&
    readings.every((reading) => reading.availability === 'out_of_stock')
  )
}

/** The regular price's currency when a store sells in it, else the usual one. */
function pickCurrency(
  priced: readonly PricedReading[],
  regular: string | null,
): string | null {
  if (regular && priced.some((reading) => reading.currency === regular))
    return regular
  const counts = new Map<string, number>()
  for (const { currency } of priced)
    counts.set(currency, (counts.get(currency) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

const label = (reading: Reading) =>
  laneLabel(reading.laneKey, reading.storeName)

/**
 * One knife's news between two moments, from its stores' readings at each.
 * Null when nothing changed, the best price moved less than the minimum, or
 * there is nothing to compare (not tracked yet, or no price could be read,
 * which is not the same as sold out).
 */
export function compareWishlistReadings(
  before: readonly Reading[],
  after: readonly Reading[],
  regularCurrency: string | null = null,
): Omit<WishlistNewsItem, 'knifeId'> | null {
  const sellingBefore = selling(before),
    sellingAfter = selling(after)
  const currency = pickCurrency(
    sellingAfter.length ? sellingAfter : sellingBefore,
    regularCurrency,
  )
  if (!currency) return null
  const was = sellingBefore.find((reading) => reading.currency === currency)
  const now = sellingAfter.find((reading) => reading.currency === currency)

  if (!was) {
    if (!now || !soldOut(before)) return null
    return {
      kind: 'back',
      currency,
      wasMinor: null,
      nowMinor: now.priceMinor,
      changePct: null,
      reason: 'best_at',
      store: label(now),
    }
  }
  if (!now) {
    if (!soldOut(after)) return null
    return {
      kind: 'out',
      currency,
      wasMinor: was.priceMinor,
      nowMinor: null,
      changePct: null,
      reason: 'was_at',
      store: label(was),
    }
  }
  if (was.priceMinor <= 0) return null
  const changePct = ((now.priceMinor - was.priceMinor) * 100) / was.priceMinor
  if (Math.abs(changePct) < WISHLIST_NEWS_MIN_PERCENT) return null
  const change = {
    currency,
    wasMinor: was.priceMinor,
    nowMinor: now.priceMinor,
    changePct,
  }
  if (changePct < 0)
    return { ...change, kind: 'drop', reason: 'best_at', store: label(now) }

  // A higher best price often means the cheapest store stopped selling it.
  const previousBest = after.find(
    (reading) => reading.sourceId === was.sourceId,
  )
  if (previousBest?.availability === 'out_of_stock')
    return { ...change, kind: 'rise', reason: 'sold_out', store: label(was) }
  if (previousBest?.priceMinor === null)
    return { ...change, kind: 'rise', reason: 'no_price', store: label(was) }
  return { ...change, kind: 'rise', reason: 'best_at', store: label(now) }
}

const KIND_ORDER: Record<WishlistNewsKind, number> = {
  drop: 0,
  back: 1,
  rise: 2,
  out: 3,
}

function regularCurrency(specs: string): string | null {
  try {
    const { price } = JSON.parse(specs) as { price?: string }
    return parseStoredPrice(price)?.currency || null
  } catch {
    // Unreadable specs only lose the currency preference.
    return null
  }
}

/** Every Wishlist knife's news since a moment, good news first. */
export function buildWishlistNews(
  db: Database.Database,
  since: string,
  now = Date.now(),
): WishlistNewsItem[] {
  const until = new Date(now).toISOString()
  const readings = db.prepare(READINGS_SQL)
  const knives = db
    .prepare(
      `SELECT w.knife_id AS id, w.added_at AS addedAt, k.specs
       FROM wishlist_items w JOIN knives k ON k.id = w.knife_id
       ORDER BY w.added_at, w.knife_id`,
    )
    .all() as Array<{ id: string; addedAt: string; specs: string }>
  return knives
    .flatMap((knife) => {
      // A knife just added is news only from when it joined the Wishlist.
      const from = knife.addedAt > since ? knife.addedAt : since
      const item = compareWishlistReadings(
        readings.all(from, knife.id) as Reading[],
        readings.all(until, knife.id) as Reading[],
        regularCurrency(knife.specs),
      )
      return item ? [{ knifeId: knife.id, ...item }] : []
    })
    .sort(
      (a, b) =>
        KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
        Math.abs(b.changePct ?? 0) - Math.abs(a.changePct ?? 0),
    )
}

export function getWishlistNews(now = Date.now()): WishlistNews {
  const db = getLocalDb()
  const since = readVisit(db)?.since ?? null
  const week = buildWishlistNews(db, new Date(now - WEEK_MS).toISOString(), now)
  return {
    since,
    items: since ? buildWishlistNews(db, since, now) : week,
    week,
  }
}
