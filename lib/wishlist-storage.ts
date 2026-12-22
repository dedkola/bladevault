import type Database from 'better-sqlite3'
import { getLocalDb } from '@/lib/local-db'
import { readKnifeStores } from '@/lib/price-monitor/knife-stores'
import { parseStoredPrice } from '@/lib/price-monitor/money'
import { readPriceSightings } from '@/lib/price-monitor/price-seen'
import { getSettings } from '@/lib/settings'
import { setWishlistKnivesPlanned } from '@/lib/storage/local'
import { withVaultWriteSync } from '@/lib/vault-access'
import {
  WISHLIST_LANES,
  type WishlistBudget,
  type WishlistCommand,
  type WishlistItem,
  type PriceTrends,
  type WishlistLane,
  type WishlistResponse,
  type WishlistTrend,
} from '@/lib/wishlist'

const DAY_MS = 24 * 60 * 60 * 1000
export const WISHLIST_TREND_DAYS = 30
export const WISHLIST_LOW_DAYS = 90
const BUDGET_KEY = 'monthly_budget'

export class WishlistError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message)
  }
}

type ItemRow = {
  knife_id: string
  lane: WishlistLane
  position: number
  target_minor: number | null
  target_currency: string | null
  added_at: string
}

function readItems(db: Database.Database): WishlistItem[] {
  const rows = db
    .prepare(
      `SELECT w.knife_id, w.lane, w.position, p.target_price_minor AS target_minor,
         p.target_currency, w.added_at
       FROM wishlist_items w JOIN knives k ON k.id = w.knife_id
       LEFT JOIN price_watch p ON p.knife_id = w.knife_id
       ORDER BY w.lane, w.position, w.added_at`,
    )
    .all() as ItemRow[]
  return rows.map((row) => ({
    knifeId: row.knife_id,
    lane: row.lane,
    position: row.position,
    targetMinor: row.target_minor,
    targetCurrency: row.target_currency,
    addedAt: row.added_at,
  }))
}

function readBudget(db: Database.Database): WishlistBudget {
  const row = db
    .prepare('SELECT value FROM wishlist_meta WHERE key = ?')
    .get(BUDGET_KEY) as { value: string } | undefined
  if (!row) return { amountMinor: null, currency: null }
  try {
    const parsed = JSON.parse(row.value) as Partial<WishlistBudget>
    return {
      amountMinor:
        typeof parsed.amountMinor === 'number' ? parsed.amountMinor : null,
      currency: typeof parsed.currency === 'string' ? parsed.currency : null,
    }
  } catch {
    return { amountMinor: null, currency: null }
  }
}

type SnapshotRow = {
  knife_id: string
  source_id: number
  price_minor: number | null
  currency: string | null
  availability: string
  observed_at: string
}

/**
 * Every price the stores showed in `currency` (in stock or not) from
 * `start` to `end`, oldest first, for the price line. Each store's latest
 * price from before `start` counts at `start`; a store repeating its last
 * price adds nothing.
 */
function chartReadings(
  rows: readonly SnapshotRow[],
  currency: string,
  start: number,
  end: number,
): NonNullable<WishlistTrend['readings']> {
  const shown = (row: SnapshotRow) =>
    row.price_minor !== null && row.currency === currency
  const before = new Map<number, number>()
  const inWindow: SnapshotRow[] = []
  for (const row of rows) {
    if (!shown(row)) continue
    const at = Date.parse(row.observed_at)
    if (at < start) before.set(row.source_id, row.price_minor!)
    else if (at <= end) inWindow.push(row)
  }
  const readings: NonNullable<WishlistTrend['readings']> = []
  const last = new Map<number, number>()
  for (const [source, price] of before) {
    readings.push({ at: start, price })
    last.set(source, price)
  }
  for (const row of inWindow) {
    if (last.get(row.source_id) === row.price_minor) continue
    last.set(row.source_id, row.price_minor!)
    readings.push({ at: Date.parse(row.observed_at), price: row.price_minor! })
  }
  return readings
}

/**
 * Daily best in-stock price over the last 30 days and the 90-day low and
 * high, from price snapshots (oldest first) of one or more store links. A
 * snapshot holds its price until the next snapshot of the same store
 * replaces it. `readings` lists every price shown, in stock or not, for
 * the price line. Null when no store showed a price at all.
 *
 * Charts are built from the item's regular price, so they use its currency
 * (`regularCurrency`) whenever a store's latest in-stock reading is in it.
 *
 * A price its page no longer shows (`goneSince`, by source id) leaves the
 * daily best price from then on; the line keeps it.
 */
function trendFromSnapshots(
  rows: readonly SnapshotRow[],
  now: number,
  regularCurrency: string | null,
  goneSince: ReadonlyMap<number, string>,
): WishlistTrend | null {
  const listed = rows.filter((row) => row.price_minor !== null && row.currency)
  if (!listed.length) return null
  const priced = listed.filter((row) => row.availability !== 'out_of_stock')
  // The currency the stores price it in now: each store's latest in-stock
  // reading counts once. The regular price's currency wins when a store
  // shows it, so the chart stays comparable to the regular price; otherwise
  // the most common one, and a tie goes to the newest. Counting every old
  // snapshot let a store that once showed another currency keep the chart
  // in it after it switched.
  // Only out-of-stock prices so far: the currency they are shown in.
  const latest = new Map<number, SnapshotRow>()
  for (const row of priced.length ? priced : listed)
    latest.set(row.source_id, row)
  const counts = new Map<string, { count: number; at: string }>()
  for (const row of latest.values()) {
    const seen = counts.get(row.currency!)
    counts.set(row.currency!, {
      count: (seen?.count ?? 0) + 1,
      at: seen && seen.at > row.observed_at ? seen.at : row.observed_at,
    })
  }
  const currency =
    regularCurrency && counts.has(regularCurrency)
      ? regularCurrency
      : [...counts].sort(
          ([, a], [, b]) => b.count - a.count || b.at.localeCompare(a.at),
        )[0][0]
  const inCurrency = (row: SnapshotRow) =>
    row.price_minor !== null &&
    row.currency === currency &&
    row.availability !== 'out_of_stock'

  const bySource = new Map<number, SnapshotRow[]>()
  for (const row of rows) {
    const list = bySource.get(row.source_id) ?? []
    list.push(row)
    bySource.set(row.source_id, list)
  }
  /** Best in-stock price across the stores as of `end` (an ISO time). */
  const bestAt = (end: string, gone?: ReadonlyMap<number, string>) => {
    let best: number | null = null
    for (const [source, list] of bySource) {
      const since = gone?.get(source)
      if (since && end >= since) continue
      let latest: SnapshotRow | undefined
      for (const row of list) {
        if (row.observed_at > end) break
        latest = row
      }
      if (latest && inCurrency(latest))
        best =
          best === null
            ? latest.price_minor!
            : Math.min(best, latest.price_minor!)
    }
    return best
  }
  const daily: Array<number | null> = []
  for (let day = WISHLIST_TREND_DAYS - 1; day >= 0; day--)
    daily.push(bestAt(new Date(now - day * DAY_MS).toISOString(), goneSince))

  // The chart starts when tracking began, or 30 days ago if earlier, and
  // steps at every snapshot after that where the best price changed.
  const windowStart = now - WISHLIST_TREND_DAYS * DAY_MS
  const first = Date.parse(rows[0].observed_at)
  const chartStart = Math.max(first, windowStart)
  const steps: WishlistTrend['steps'] = []
  const times = new Set([chartStart])
  for (const row of rows) {
    const at = Date.parse(row.observed_at)
    if (at > chartStart && at <= now) times.add(at)
  }
  for (const at of [...times].sort((a, b) => a - b)) {
    const price = bestAt(new Date(at).toISOString())
    if (!steps.length || steps[steps.length - 1].price !== price)
      steps.push({ at, price })
  }
  const prices = priced.filter(inCurrency).map((row) => row.price_minor!)
  return {
    currency,
    daily,
    steps,
    since: chartStart,
    until: now,
    readings: chartReadings(rows, currency, chartStart, now),
    lowMinor: prices.length ? Math.min(...prices) : null,
    highMinor: prices.length ? Math.max(...prices) : null,
  }
}

const SNAPSHOT_COLUMNS =
  's.knife_id, s.source_id, s.price_minor, s.currency, s.availability, s.observed_at'

/** Since when each page no longer shows its price, by source id. */
function readGonePrices(
  db: Database.Database,
  options: { knifeIds?: string[]; now: number },
): Map<number, string> {
  const gone = new Map<number, string>()
  for (const [sourceId, sighting] of readPriceSightings(db, options))
    if (sighting.goneSince) gone.set(sourceId, sighting.goneSince)
  return gone
}

/** Currency of each knife's stored regular price, when it has one. */
function readRegularCurrencies(
  db: Database.Database,
  knifeIds: Iterable<string>,
): Map<string, string> {
  const statement = db.prepare('SELECT specs FROM knives WHERE id = ?')
  const currencies = new Map<string, string>()
  for (const knifeId of knifeIds) {
    const row = statement.get(knifeId) as { specs: string } | undefined
    if (!row) continue
    let price: string | undefined
    try {
      price = (JSON.parse(row.specs) as { price?: string }).price
    } catch {
      continue
    }
    const currency = parseStoredPrice(price)?.currency
    if (currency) currencies.set(knifeId, currency)
  }
  return currencies
}

/** Best-price trends of each knife across its active store links. */
export function buildWishlistTrends(
  db: Database.Database,
  knifeIds: readonly string[],
  now = Date.now(),
): Record<string, WishlistTrend> {
  const trends: Record<string, WishlistTrend> = {}
  if (!knifeIds.length) return trends
  const since = new Date(now - WISHLIST_LOW_DAYS * DAY_MS).toISOString()
  const statement = db.prepare(
    `SELECT ${SNAPSHOT_COLUMNS}
     FROM price_snapshots s JOIN price_sources p ON p.id = s.source_id
     WHERE s.knife_id = ? AND p.removed_at IS NULL AND s.last_seen_at >= ?
       AND p.variant_search IS NULL
     ORDER BY s.observed_at, s.id`,
  )
  const regular = readRegularCurrencies(db, knifeIds)
  const gone = readGonePrices(db, { knifeIds: [...knifeIds], now })
  for (const knifeId of knifeIds) {
    const trend = trendFromSnapshots(
      statement.all(knifeId, since) as SnapshotRow[],
      now,
      regular.get(knifeId) ?? null,
      gone,
    )
    if (trend) trends[knifeId] = trend
  }
  return trends
}

/**
 * Trends for the Price Drops table, from one read of the last 90 days of
 * snapshots: each knife's best price across its enabled store links (paused
 * ones are not in the table either), and each enabled link on its own.
 */
export function buildPriceTrends(
  db: Database.Database,
  now = Date.now(),
): PriceTrends {
  const since = new Date(now - WISHLIST_LOW_DAYS * DAY_MS).toISOString()
  const rows = db
    .prepare(
      `SELECT ${SNAPSHOT_COLUMNS}
       FROM price_snapshots s JOIN price_sources p ON p.id = s.source_id
       WHERE p.removed_at IS NULL AND p.enabled = 1 AND s.last_seen_at >= ?
         AND p.variant_search IS NULL
       ORDER BY s.observed_at, s.id`,
    )
    .all(since) as SnapshotRow[]
  const byKnife = new Map<string, SnapshotRow[]>()
  const bySource = new Map<number, SnapshotRow[]>()
  const add = <K>(groups: Map<K, SnapshotRow[]>, key: K, row: SnapshotRow) => {
    const list = groups.get(key)
    if (list) list.push(row)
    else groups.set(key, [row])
  }
  for (const row of rows) {
    add(byKnife, row.knife_id, row)
    add(bySource, row.source_id, row)
  }
  const regular = readRegularCurrencies(db, byKnife.keys())
  const gone = readGonePrices(db, { now })
  const build = <K>(groups: Map<K, SnapshotRow[]>) => {
    const trends: Record<string, WishlistTrend> = {}
    for (const [key, list] of groups) {
      const trend = trendFromSnapshots(
        list,
        now,
        regular.get(list[0].knife_id) ?? null,
        gone,
      )
      if (trend) trends[String(key)] = trend
    }
    return trends
  }
  return { knives: build(byKnife), sources: build(bySource) }
}

export function getWishlist(now = Date.now()): WishlistResponse {
  const db = getLocalDb()
  const items = readItems(db)
  const knifeIds = items.map((item) => item.knifeId)
  return {
    items,
    trends: buildWishlistTrends(db, knifeIds, now),
    budget: readBudget(db),
    stores: Object.fromEntries(
      readKnifeStores(db, knifeIds, getSettings().priceMonitoring),
    ),
  }
}

/** Renumbers a lane 0..n in the given order. */
function writeLaneOrder(
  db: Database.Database,
  lane: WishlistLane,
  knifeIds: readonly string[],
  now: string,
) {
  const update = db.prepare(
    'UPDATE wishlist_items SET lane = ?, position = ?, updated_at = ? WHERE knife_id = ?',
  )
  knifeIds.forEach((id, index) => update.run(lane, index, now, id))
}

function laneIds(db: Database.Database, lane: WishlistLane): string[] {
  return (
    db
      .prepare(
        'SELECT knife_id FROM wishlist_items WHERE lane = ? ORDER BY position, added_at',
      )
      .all(lane) as Array<{ knife_id: string }>
  ).map((row) => row.knife_id)
}

export function mutateWishlist(command: WishlistCommand): WishlistResponse {
  return withVaultWriteSync(() => {
    const db = getLocalDb()
    let knivesChanged = false
    const undo = db.transaction((): WishlistCommand | undefined => {
      const now = new Date().toISOString()
      const before = readItems(db)
      const byId = new Map(before.map((item) => [item.knifeId, item]))
      switch (command.action) {
        case 'add': {
          const known = new Set(
            (
              db
                .prepare(
                  `SELECT id FROM knives WHERE id IN (${command.knifeIds.map(() => '?').join(',')})`,
                )
                .all(...command.knifeIds) as Array<{ id: string }>
            ).map((row) => row.id),
          )
          const fresh = [...new Set(command.knifeIds)].filter(
            (id) => known.has(id) && !byId.has(id),
          )
          if (!known.size)
            throw new WishlistError(
              'This knife is no longer in your vault.',
              404,
            )
          const start = laneIds(db, command.lane).length
          const insert = db.prepare(
            `INSERT INTO wishlist_items (knife_id, lane, position, added_at, updated_at)
             VALUES (?, ?, ?, ?, ?)`,
          )
          fresh.forEach((id, index) =>
            insert.run(id, command.lane, start + index, now, now),
          )
          // A knife added to the Wishlist is one you plan to buy: it leaves
          // the collection until it is marked as bought.
          const planned = setWishlistKnivesPlanned(db, fresh, true)
          if (planned.length) knivesChanged = true
          return fresh.length
            ? {
                action: 'remove',
                knifeIds: fresh,
                ...(planned.length ? { owned: planned } : {}),
              }
            : undefined
        }
        case 'remove': {
          const removed = command.knifeIds
            .map((id) => byId.get(id))
            .filter((item): item is WishlistItem => Boolean(item))
          if (command.owned?.length) {
            const listed = new Set(removed.map((item) => item.knifeId))
            const expected = new Map(
              command.owned
                .filter((entry) => listed.has(entry.knifeId))
                .map((entry) => [entry.knifeId, entry.updatedAt]),
            )
            // Only knives this Undo's add planned and nothing changed since.
            const owned = setWishlistKnivesPlanned(
              db,
              [...expected.keys()],
              false,
              expected,
            )
            if (owned.length) knivesChanged = true
          }
          // A planned purchase lives on the Wishlist until it is bought or
          // deleted, so it can always be found.
          const planned = removed.length
            ? (
                db
                  .prepare(
                    `SELECT id FROM knives WHERE wishlist_only = 1 AND id IN (${removed.map(() => '?').join(',')})`,
                  )
                  .all(...removed.map((item) => item.knifeId)) as Array<{
                  id: string
                }>
              ).length
            : 0
          if (planned)
            throw new WishlistError(
              planned === 1 && removed.length === 1
                ? 'This knife is not in your collection yet. Mark it as bought, or delete it.'
                : 'Some of these knives are not in your collection yet. Mark them as bought, or delete them.',
              409,
            )
          const remove = db.prepare(
            'DELETE FROM wishlist_items WHERE knife_id = ?',
          )
          for (const item of removed) remove.run(item.knifeId)
          return removed.length
            ? { action: 'restore', items: removed }
            : undefined
        }
        case 'move': {
          const item = byId.get(command.knifeId)
          if (!item)
            throw new WishlistError('This knife is not on your wishlist.', 404)
          const from = laneIds(db, item.lane).filter(
            (id) => id !== command.knifeId,
          )
          if (item.lane !== command.lane)
            writeLaneOrder(db, item.lane, from, now)
          const target =
            item.lane === command.lane
              ? from
              : laneIds(db, command.lane).filter((id) => id !== command.knifeId)
          const at =
            command.beforeKnifeId && target.includes(command.beforeKnifeId)
              ? target.indexOf(command.beforeKnifeId)
              : target.length
          target.splice(at, 0, command.knifeId)
          writeLaneOrder(db, command.lane, target, now)
          return undefined
        }
        case 'budget': {
          if (!command.amountMinor)
            db.prepare('DELETE FROM wishlist_meta WHERE key = ?').run(
              BUDGET_KEY,
            )
          else
            db.prepare(
              `INSERT INTO wishlist_meta (key, value) VALUES (?, ?)
               ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
            ).run(
              BUDGET_KEY,
              JSON.stringify({
                amountMinor: command.amountMinor,
                currency: command.currency,
              }),
            )
          return undefined
        }
        case 'restore': {
          const insert = db.prepare(
            `INSERT OR REPLACE INTO wishlist_items
               (knife_id, lane, position, added_at, updated_at)
             SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM knives WHERE id = ?)`,
          )
          const lanes = new Set<WishlistLane>()
          for (const item of command.items) {
            insert.run(
              item.knifeId,
              item.lane,
              item.position,
              item.addedAt,
              now,
              item.knifeId,
            )
            lanes.add(item.lane)
          }
          // Keep restored knives at their old places among the rest.
          for (const lane of WISHLIST_LANES)
            if (lanes.has(lane))
              writeLaneOrder(db, lane, laneIds(db, lane), now)
          return undefined
        }
      }
    })()
    return {
      ...getWishlist(),
      ...(undo ? { undo } : {}),
      ...(knivesChanged ? { knivesChanged } : {}),
    }
  })
}
