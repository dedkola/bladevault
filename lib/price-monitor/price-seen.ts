import type Database from 'better-sqlite3'
import { OLD_PRICE_MS, type Availability } from '@/lib/price-monitor/shared'

/** How old a source's kept price is, and whether its page still shows one. */
export type PriceSighting = {
  /** When the page last showed a trusted price. */
  seenAt: string
  /**
   * The price is older than `OLD_PRICE_MS` and the page has kept loading
   * without one since this time: it is no longer an offer. Null while it is.
   */
  goneSince: string | null
}

type SightingRow = {
  source_id: number
  last_availability: Availability | null
  shown_at: string
  seen_at: string | null
}

/**
 * Pages drop their price for a while, and the first check after a break in
 * monitoring finds an old price either way. So one empty load proves
 * nothing: it takes two, the first at least this long ago.
 */
const EMPTY_LOADS = 2
const EMPTY_FOR_MS = 24 * 60 * 60 * 1000

/**
 * Sightings by source id, for the given knives or the whole vault. A source
 * keeps its last price through checks that find none, so this goes by its
 * check log instead of its status: a blocked or running check after the page
 * lost its price does not bring that price back. Sources that never showed
 * a price are left out.
 */
export function readPriceSightings(
  database: Database.Database,
  { knifeIds, now = Date.now() }: { knifeIds?: string[]; now?: number } = {},
): Map<number, PriceSighting> {
  const rows = database
    .prepare(
      `SELECT p.id AS source_id, p.last_availability,
              MAX(s.last_seen_at) AS shown_at,
              MAX(CASE WHEN s.ai_review IS NULL OR s.ai_review != 'unconfirmed'
                    THEN s.last_seen_at END) AS seen_at
       FROM price_sources p
       JOIN price_snapshots s ON s.source_id = p.id AND s.price_minor IS NOT NULL
       WHERE p.removed_at IS NULL
         ${knifeIds ? 'AND p.knife_id IN (SELECT value FROM json_each(?))' : ''}
       GROUP BY p.id`,
    )
    .all(...(knifeIds ? [JSON.stringify(knifeIds)] : [])) as SightingRow[]
  const emptyLoads = database.prepare(
    `SELECT COUNT(*) AS loads, MIN(started_at) AS since FROM price_check_log
     WHERE source_id = ? AND started_at > ? AND outcome IN ('ok', 'no_price')`,
  )
  /** The first load without the price, once enough of them agree. */
  const emptySince = (row: SightingRow) => {
    const { loads, since } = emptyLoads.get(row.source_id, row.shown_at) as {
      loads: number
      since: string | null
    }
    return loads >= EMPTY_LOADS &&
      since !== null &&
      now - Date.parse(since) >= EMPTY_FOR_MS
      ? since
      : null
  }
  const sightings = new Map<number, PriceSighting>()
  for (const row of rows) {
    if (!row.seen_at) continue
    sightings.set(row.source_id, {
      seenAt: row.seen_at,
      goneSince:
        row.last_availability !== 'out_of_stock' &&
        now - Date.parse(row.seen_at) > OLD_PRICE_MS
          ? emptySince(row)
          : null,
    })
  }
  return sightings
}
