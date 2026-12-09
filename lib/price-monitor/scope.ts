import type Database from 'better-sqlite3'
import type { EligibilitySettings } from '@/lib/price-monitor/eligibility'
import {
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

/**
 * The knives a monitoring scope puts first, or null without a scope (every
 * knife). Every scope includes the Wishlist: Wishlist only, Everything
 * (Wishlist first) and Wishlist + selected (plus the chosen knives). The
 * Wishlist is read live, so knives added to it later count and removed
 * ones drop out.
 */
export function readMonitorScopeKnifeIds(
  database: Database.Database,
  scope: PriceMonitorScope | undefined,
): Set<string> | null {
  if (!scope) return null
  const ids = readWishlistKnifeIds(database)
  if (scope.kind === 'selected') for (const id of scope.knifeIds) ids.add(id)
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
