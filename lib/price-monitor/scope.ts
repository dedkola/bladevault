import type Database from 'better-sqlite3'
import type { EligibilitySettings } from '@/lib/price-monitor/eligibility'
import { PURCHASE_WATCH_DAYS, watchedPurchase } from '@/lib/purchase'
import {
  normalizeCollectionCurrency,
  isSuperSaleRuleOn,
  type PriceMonitorScope,
} from '@/lib/settings-shared'

/** Knives on the Wishlist right now. */
export function readWishlistKnifeIds(database: Database.Database): Set<string> {
  const rows = database
    .prepare('SELECT knife_id FROM wishlist_items')
    .all() as Array<{ knife_id: string }>
  return new Set(rows.map((row) => row.knife_id))
}

/** The collection currency, which prices typed without a mark are in. */
export function readCollectionCurrency(database: Database.Database): string {
  const row = database
    .prepare("SELECT value FROM settings WHERE key = 'collection_currency'")
    .get() as { value: string } | undefined
  return normalizeCollectionCurrency(row?.value)
}

/**
 * Owned knives bought in the last 30 days with a recorded price paid: they
 * are checked like the Wishlist, so a lower price is noticed while a return
 * or price match is still possible.
 */
export function readWatchedPurchaseIds(
  database: Database.Database,
  now = Date.now(),
): Set<string> {
  const currency = readCollectionCurrency(database)
  const since = new Date(now - PURCHASE_WATCH_DAYS * 86_400_000).toISOString()
  const rows = database
    .prepare(
      `SELECT id, added_at, specs FROM knives
       WHERE sold = 0 AND wishlist_only = 0 AND added_at >= ?`,
    )
    .all(since) as Array<{ id: string; added_at: string; specs: string }>
  return new Set(
    rows
      .filter((row) => {
        try {
          const specs = JSON.parse(row.specs) as {
            price?: string
            pricePaid?: string
          } | null
          return watchedPurchase(
            {
              specs: { price: specs?.price, pricePaid: specs?.pricePaid },
              addedAt: row.added_at,
              sold: false,
              wishlistOnly: false,
            },
            now,
            currency,
          )
        } catch {
          return false
        }
      })
      .map((row) => row.id),
  )
}

/** Knives the scope itself names: the Wishlist and any chosen knives. */
function readNamedScopeKnifeIds(
  database: Database.Database,
  scope: PriceMonitorScope,
): Set<string> {
  const ids = readWishlistKnifeIds(database)
  if (scope.kind === 'selected') for (const id of scope.knifeIds) ids.add(id)
  return ids
}

/**
 * Knives covered only because they were bought recently (Wishlist only, and
 * Wishlist + selected). They notify only when cheaper than the price paid
 * and stay out of the daily summary. With Everything they also keep the
 * collection's super-sale rule, so none are listed.
 */
export function readPurchaseOnlyKnifeIds(
  database: Database.Database,
  scope: PriceMonitorScope | undefined,
): Set<string> {
  if (!scope || scope.kind === 'everything') return new Set()
  const named = readNamedScopeKnifeIds(database, scope)
  return new Set(
    [...readWatchedPurchaseIds(database)].filter((id) => !named.has(id)),
  )
}

/**
 * The knives a monitoring scope puts first, or null without a scope (every
 * knife). Every scope includes the Wishlist: Wishlist only, Everything
 * (Wishlist first) and Wishlist + selected (plus the chosen knives). The
 * Wishlist is read live, so knives added to it later count and removed
 * ones drop out. Recent purchases count too (readWatchedPurchaseIds).
 */
export function readMonitorScopeKnifeIds(
  database: Database.Database,
  scope: PriceMonitorScope | undefined,
): Set<string> | null {
  if (!scope) return null
  const ids = readNamedScopeKnifeIds(database, scope)
  for (const id of readWatchedPurchaseIds(database)) ids.add(id)
  return ids
}

/**
 * The knives that keep the usual alert rules, or null when every knife
 * does. With Everything or Wishlist + selected that is the Wishlist; every
 * other knife notifies only about a super sale (or its target price) and
 * stays out of the daily summary.
 */
export function readUsualAlertKnifeIds(
  database: Database.Database,
  scope: PriceMonitorScope | undefined,
): Set<string> | null {
  return isSuperSaleRuleOn({ scope }) ? readWishlistKnifeIds(database) : null
}

/** Existing knives a scope covers, or null without a scope. */
export function countMonitorScopeKnives(
  database: Database.Database,
  scope: PriceMonitorScope | undefined,
): number | null {
  const ids = readMonitorScopeKnifeIds(database, scope)
  if (!ids) return null
  if (!ids.size) return 0
  return (
    database
      .prepare(
        'SELECT COUNT(*) AS n FROM knives WHERE id IN (SELECT value FROM json_each(?))',
      )
      .get(JSON.stringify([...ids])) as { n: number }
  ).n
}

/** Settings with the scope resolved once, for many eligibility checks. */
export function withMonitorScope<T extends EligibilitySettings>(
  database: Database.Database,
  settings: T,
): T {
  if (settings.scopeKnifeIds !== undefined) return settings
  return {
    ...settings,
    scopeKnifeIds: readMonitorScopeKnifeIds(database, settings.scope),
  }
}
