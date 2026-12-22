import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTempVault, type TempVault } from '@/tests/helpers/temp-vault'
import { createKnife } from '@/tests/fixtures/knife'
import { LocalStorage } from '@/lib/storage/local'
import { getLocalDb } from '@/lib/local-db'
import { mutateWishlist } from '@/lib/wishlist-storage'
import type { EligibilitySettings } from '@/lib/price-monitor/eligibility'
import {
  countMonitorScopeKnives,
  readMonitorScopeKnifeIds,
  readPurchaseOnlyKnifeIds,
  withMonitorScope,
} from '@/lib/price-monitor/scope'
import { readPriceAlertContext } from '@/lib/price-monitor/notification-store'
import { readAgentNotes } from '@/lib/price-monitor/agent'
import { readAttentionRows } from '@/lib/price-monitor/attention'
import { readDigestData } from '@/lib/price-monitor/digest'
import { insertSource, readCoveredKnifeIds } from '@/lib/price-monitor/store'
import {
  DEFAULT_PRICE_MONITOR_SCOPE,
  normalizePriceMonitorScope,
  normalizePriceMonitoring,
} from '@/lib/settings-shared'

let vault: TempVault
beforeEach(async () => {
  vault = await createTempVault()
  const storage = new LocalStorage()
  for (const id of ['first', 'second', 'third'])
    await storage.migrateKnife(createKnife({ id, name: id }), [])
})
afterEach(async () => {
  await vault.cleanup()
})

describe('monitoring scope', () => {
  it('defaults to the Wishlist; no scope covers everything', () => {
    const db = getLocalDb()
    expect(DEFAULT_PRICE_MONITOR_SCOPE.kind).toBe('wishlist')
    expect(readMonitorScopeKnifeIds(db, DEFAULT_PRICE_MONITOR_SCOPE)).toEqual(
      new Set(),
    )
    expect(readMonitorScopeKnifeIds(db, undefined)).toBeNull()
  })

  it('uses the Wishlist plus the selected knives', () => {
    const db = getLocalDb()
    const scope = { kind: 'selected' as const, knifeIds: ['first'] }
    expect(readMonitorScopeKnifeIds(db, scope)).toEqual(new Set(['first']))
    expect(readMonitorScopeKnifeIds(db, { ...scope, knifeIds: [] })).toEqual(
      new Set(),
    )
    // The Wishlist is read live: a knife added later is covered too.
    mutateWishlist({ action: 'add', knifeIds: ['second'], lane: 'next' })
    expect(readMonitorScopeKnifeIds(db, scope)).toEqual(
      new Set(['first', 'second']),
    )
    expect(countMonitorScopeKnives(db, scope)).toBe(2)
  })

  it('lets only chosen knives off the Wishlist follow the super-sale rule', () => {
    const db = getLocalDb()
    const now = new Date().toISOString()
    const addSource = (knifeId: string, url: string) => {
      insertSource(db, knifeId, url, 'manual', undefined, now)
      return (
        db
          .prepare('SELECT id FROM price_sources WHERE knife_id = ?')
          .get(knifeId) as { id: number }
      ).id
    }
    const first = addSource('first', 'https://kizer.example/a')
    const second = addSource('second', 'https://sog.example/b')
    mutateWishlist({ action: 'add', knifeIds: ['second'], lane: 'next' })
    const tier = (
      knifeId: string,
      sourceId: number,
      settings: Parameters<typeof readPriceAlertContext>[1]['settings'],
    ) =>
      readPriceAlertContext(db, {
        knifeId,
        sourceId,
        currency: 'USD',
        settings,
      }).tier
    const selected = {
      scope: { kind: 'selected' as const, knifeIds: ['first'] },
    }
    expect(tier('first', first, selected)).toBe('collection')
    expect(tier('second', second, selected)).toBe('scope')
    const wishlistOnly = {
      scope: { kind: 'wishlist' as const, knifeIds: ['first'] },
    }
    expect(tier('first', first, wishlistOnly)).toBe('scope')
    const everything = {
      scope: { kind: 'everything' as const, knifeIds: [] },
    }
    expect(tier('first', first, everything)).toBe('collection')
    expect(tier('second', second, everything)).toBe('scope')
  })

  it('follows the Wishlist live', () => {
    const db = getLocalDb()
    const scope = { kind: 'wishlist' as const, knifeIds: ['ignored'] }
    expect(readMonitorScopeKnifeIds(db, scope)).toEqual(new Set())
    mutateWishlist({
      action: 'add',
      knifeIds: ['first', 'second'],
      lane: 'next',
    })
    expect(readMonitorScopeKnifeIds(db, scope)).toEqual(
      new Set(['first', 'second']),
    )
    // Adding made them planned purchases, which can't just leave the
    // Wishlist; an entry that counts as owned can.
    db.prepare("UPDATE knives SET wishlist_only = 0 WHERE id = 'first'").run()
    mutateWishlist({ action: 'remove', knifeIds: ['first'] })
    mutateWishlist({ action: 'add', knifeIds: ['third'], lane: 'someday' })
    expect(readMonitorScopeKnifeIds(db, scope)).toEqual(
      new Set(['second', 'third']),
    )
  })

  it('covers a knife for 30 days after it was bought', async () => {
    const db = getLocalDb()
    const wishlist = { kind: 'wishlist' as const, knifeIds: [] }
    const buy = (id: string, daysAgo: number, pricePaid: string) =>
      db
        .prepare(
          `UPDATE knives SET added_at = ?,
             specs = json_set(specs, '$.pricePaid', ?) WHERE id = ?`,
        )
        .run(
          new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
          pricePaid,
          id,
        )
    buy('first', 13, '$59.25')
    buy('second', 31, '$59.25')
    buy('third', 13, '')
    expect(readMonitorScopeKnifeIds(db, wishlist)).toEqual(new Set(['first']))
    expect(readPurchaseOnlyKnifeIds(db, wishlist)).toEqual(new Set(['first']))
    // Chosen, or with everything monitored, its usual alerts stay.
    const chosen = { kind: 'selected' as const, knifeIds: ['first'] }
    expect(readPurchaseOnlyKnifeIds(db, chosen)).toEqual(new Set())
    const everything = { kind: 'everything' as const, knifeIds: [] }
    expect(readMonitorScopeKnifeIds(db, everything)).toEqual(new Set(['first']))
    expect(readPurchaseOnlyKnifeIds(db, everything)).toEqual(new Set())

    db.prepare("UPDATE knives SET sold = 1 WHERE id = 'first'").run()
    expect(readMonitorScopeKnifeIds(db, wishlist)).toEqual(new Set())
  })

  it('resolves once and keeps an already resolved scope', () => {
    const db = getLocalDb()
    const settings: EligibilitySettings = {
      skipSoldKnives: true,
      scope: { kind: 'selected', knifeIds: ['second'] },
    }
    const resolved = withMonitorScope(db, settings)
    expect(resolved.scopeKnifeIds).toEqual(new Set(['second']))
    expect(withMonitorScope(db, resolved)).toBe(resolved)
  })
})

describe('knives outside the scope on Price Drops', () => {
  it('hides their notes, bot checks and digest lines, and keeps the data', () => {
    const db = getLocalDb()
    const now = new Date().toISOString()
    const later = new Date(Date.now() + 7 * 86_400_000).toISOString()
    for (const [knifeId, store] of [
      ['first', 'https://kizer.example/first'],
      ['second', 'https://sog.example/second'],
    ])
      insertSource(db, knifeId, store, 'manual', undefined, now)
    db.prepare(
      `UPDATE price_sources SET enabled = 1, status = 'blocked',
         last_price_minor = 10000, last_currency = 'USD',
         consecutive_failures = 3`,
    ).run()
    const note = db.prepare(
      `INSERT INTO price_agent_notes (knife_id, note, created_at, expires_at)
       VALUES (?, ?, ?, ?)`,
    )
    note.run('first', 'Watching first.', now, later)
    note.run('second', 'Watching second.', now, later)
    note.run(null, 'A general note.', now, later)

    mutateWishlist({ action: 'add', knifeIds: ['first'], lane: 'next' })
    const settings: EligibilitySettings = {
      skipSoldKnives: true,
      scope: { kind: 'wishlist', knifeIds: [] },
    }
    const covered = readCoveredKnifeIds(db, settings)
    expect(covered).toEqual(new Set(['first']))
    expect(
      readAgentNotes(db, Date.now(), covered).map((row) => row.note),
    ).toEqual(['Watching first.', 'A general note.'])
    expect(readAttentionRows(db, settings).map((row) => row.storeName)).toEqual(
      ['kizer.example'],
    )
    const digest = readDigestData(db, Date.now(), settings)
    expect(digest.monitoredSources).toBe(1)
    expect(digest.needAttention.map((row) => row.knife)).toEqual([
      'Benchmade first',
    ])

    // A chosen knife off the Wishlist notifies only about a super sale, so
    // it stays out of the daily summary although it is checked.
    const chosen: EligibilitySettings = {
      skipSoldKnives: true,
      scope: { kind: 'selected', knifeIds: ['second'] },
    }
    expect(readCoveredKnifeIds(db, chosen)).toEqual(
      new Set(['first', 'second']),
    )
    expect(readDigestData(db, Date.now(), chosen).monitoredSources).toBe(1)

    // Nothing is deleted: back in scope, everything shows again.
    expect(readAgentNotes(db, Date.now())).toHaveLength(3)
    expect(
      readAttentionRows(db, { ...settings, scope: undefined })
        .map((row) => row.storeName)
        .sort(),
    ).toEqual(['kizer.example', 'sog.example'])
  })
})

describe('normalizePriceMonitorScope', () => {
  it('puts settings without a scope on the Wishlist', () => {
    expect(normalizePriceMonitoring({}).scope).toEqual({
      kind: 'wishlist',
      knifeIds: [],
    })
  })

  it('cleans kinds and ids', () => {
    expect(
      normalizePriceMonitorScope({
        kind: 'nonsense',
        knifeIds: [' a ', 'a', 3, '', 'b'],
      }),
    ).toEqual({ kind: 'wishlist', knifeIds: ['a', 'b'] })
    // Compare lists were dropped as a scope; such settings fall back.
    expect(
      normalizePriceMonitorScope({ kind: 'compare', comparisonIds: ['x'] }),
    ).toEqual({ kind: 'wishlist', knifeIds: [] })
  })

  it('moves settings saved up to 2.6.4 to the three choices', () => {
    const migrate = (kind: string, knifeIds: string[], enabled: boolean) => {
      const next = normalizePriceMonitoring({
        scope: { kind, knifeIds },
        collectionPass: { enabled, superSalePercent: 40 },
      })
      // Reading the migrated settings again changes nothing.
      expect(normalizePriceMonitoring(next)).toEqual(next)
      expect(next.collectionPass).toEqual({ superSalePercent: 40 })
      return [next.scope.kind, next.enabled]
    }
    expect(migrate('wishlist', [], false)).toEqual(['wishlist', true])
    expect(migrate('wishlist', [], true)).toEqual(['everything', true])
    expect(migrate('all', [], false)).toEqual(['everything', true])
    expect(migrate('selected', ['a'], true)).toEqual(['selected', true])
    // Stop monitoring all: checks stay off, with or without the pass.
    expect(migrate('selected', [], false)).toEqual(['wishlist', false])
    expect(migrate('selected', [], true)).toEqual(['wishlist', false])
  })

  it('leaves Everything when Wishlist only is chosen', () => {
    const current = normalizePriceMonitoring({
      scope: { kind: 'wishlist' },
      collectionPass: { enabled: true },
    })
    expect(
      normalizePriceMonitoring(
        { ...current, scope: { kind: 'wishlist', knifeIds: [] } },
        current,
      ).scope.kind,
    ).toBe('wishlist')
  })

  it('merges a partial update over the current settings', () => {
    const current = normalizePriceMonitoring({
      scope: { kind: 'selected', knifeIds: ['x'] },
    })
    expect(current.scope).toEqual({ kind: 'selected', knifeIds: ['x'] })
    const next = normalizePriceMonitoring(
      { scope: { kind: 'wishlist' } },
      current,
    )
    expect(next.scope).toEqual({ kind: 'wishlist', knifeIds: ['x'] })
    expect(next.enabled).toBe(current.enabled)
  })
})
