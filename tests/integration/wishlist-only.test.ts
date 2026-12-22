import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as knifeRoute from '@/app/api/knives/[id]/route'
import * as boughtRoute from '@/app/api/knives/[id]/bought/route'
import * as knivesRoute from '@/app/api/knives/route'
import * as wishlistRoute from '@/app/api/wishlist/route'
import { buildAchievementSnapshot } from '@/lib/achievements/snapshot'
import {
  closeLocalDb,
  getLocalDb,
  LOCAL_DB_SCHEMA_VERSION,
} from '@/lib/local-db'
import { getCareStatuses } from '@/lib/maintenance-due'
import { KnifeOwnershipError } from '@/lib/ownership'
import {
  getCollectionStats,
  searchKnives,
} from '@/lib/services/collection-service'
import { DEFAULT_MAINTENANCE_REMINDERS } from '@/lib/settings-shared'
import { LocalStorage } from '@/lib/storage/local'
import type { CreateKnifeInput } from '@/lib/storage/types'
import { buildTimelineEntries } from '@/lib/timeline'
import type { WishlistCommand } from '@/lib/wishlist'
import { getWishlist, mutateWishlist } from '@/lib/wishlist-storage'
import { validateKnifeChanges } from '@/lib/knife-fields'
import { createKnife } from '@/tests/fixtures/knife'
import { createTempVault, type TempVault } from '@/tests/helpers/temp-vault'

let vault: TempVault
let storage: LocalStorage

const input = (name: string, extra: Partial<CreateKnifeInput> = {}) =>
  ({
    name,
    brand: 'Maker',
    bladeStyle: '',
    handleMaterial: '',
    imageUrls: [],
    specs: { weight: '', overallLength: '', bladeLength: '', country: '' },
    customFields: {},
    description: '',
    sourceUrl: '',
    pinned: false,
    sold: false,
    ...extra,
  }) satisfies CreateKnifeInput

function jsonRequest(url: string, method: string, body: unknown): Request {
  return new Request(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const wishlistIds = () => getWishlist().items.map((item) => item.knifeId)

beforeEach(async () => {
  vault = await createTempVault()
  storage = new LocalStorage()
})
afterEach(async () => {
  await vault.cleanup()
})

describe('wishlist-only migration', () => {
  it('adds the column once to an older vault and keeps existing knives owned', async () => {
    await storage.migrateKnife(createKnife({ id: 'old', name: 'Old' }), [])
    const db = getLocalDb()
    db.exec('ALTER TABLE knives DROP COLUMN wishlist_only')
    db.pragma('user_version = 20')
    closeLocalDb()

    const knife = await storage.getKnifeById('old')
    expect(knife?.wishlistOnly).toBe(false)
    expect(knife?.name).toBe('Old')
    expect(getLocalDb().pragma('user_version', { simple: true })).toBe(
      LOCAL_DB_SCHEMA_VERSION,
    )

    // Repeat-safe: running the migration again changes nothing.
    getLocalDb().pragma('user_version = 20')
    closeLocalDb()
    expect((await storage.getAllKnives()).map((k) => k.id)).toEqual(['old'])
  })
})

describe('wishlist-only knives in storage', () => {
  it('puts a new wishlist-only knife on the Wishlist and keeps it in getAllKnives', async () => {
    const knife = await storage.createKnife(
      input('Planned', { wishlistOnly: true }),
    )
    expect(knife.wishlistOnly).toBe(true)
    expect(getWishlist().items).toEqual([
      expect.objectContaining({ knifeId: knife.id, lane: 'someday' }),
    ])
    // Snapshot restore and backups rely on every knife coming back here.
    expect((await storage.getAllKnives()).map((k) => k.id)).toContain(knife.id)
  })

  it('keeps an existing Wishlist lane when an owned knife becomes wishlist-only', async () => {
    const knife = await storage.createKnife(input('Later'))
    mutateWishlist({ action: 'add', knifeIds: [knife.id], lane: 'next' })
    await storage.updateKnife(knife.id, { wishlistOnly: true })
    expect(getWishlist().items).toEqual([
      expect.objectContaining({ knifeId: knife.id, lane: 'next' }),
    ])
  })

  it('makes knives added to the Wishlist planned purchases, and Undo owns them again', async () => {
    const owned = await storage.createKnife(input('Owned'))
    const sold = await storage.createKnife(input('Sold', { sold: true }))

    const added = mutateWishlist({
      action: 'add',
      knifeIds: [owned.id, sold.id],
      lane: 'saving',
    })
    expect(added.knivesChanged).toBe(true)
    const planned = await storage.getKnifeById(owned.id)
    expect(planned?.wishlistOnly).toBe(true)
    expect(planned!.updatedAt > owned.updatedAt).toBe(true)
    // A sold knife can't be a planned purchase: it just goes on the list.
    expect((await storage.getKnifeById(sold.id))?.wishlistOnly).toBe(false)
    expect(added.undo).toEqual({
      action: 'remove',
      knifeIds: [owned.id, sold.id],
      owned: [{ knifeId: owned.id, updatedAt: planned!.updatedAt }],
    })
    const audit = getLocalDb()
      .prepare(
        "SELECT source, summary FROM audit_log WHERE knife_id = ? AND event_type = 'updated'",
      )
      .all(owned.id)
    expect(audit).toEqual([
      {
        source: 'Wishlist',
        summary: 'Added to the Wishlist as a planned purchase.',
      },
    ])

    const undone = mutateWishlist(added.undo!)
    expect(undone.knivesChanged).toBe(true)
    expect(wishlistIds()).toEqual([])
    expect((await storage.getKnifeById(owned.id))?.wishlistOnly).toBe(false)

    // Re-adding a knife already on the Wishlist changes nothing.
    mutateWishlist({ action: 'add', knifeIds: [sold.id], lane: 'saving' })
    const again = mutateWishlist({
      action: 'add',
      knifeIds: [sold.id],
      lane: 'next',
    })
    expect(again.undo).toBeUndefined()
    expect(again.knivesChanged).toBeUndefined()
  })

  it('only owns again the knives that Undo also takes off the Wishlist', async () => {
    const planned = await storage.createKnife(
      input('Planned', { wishlistOnly: true }),
    )
    const other = await storage.createKnife(input('Other'))
    mutateWishlist({ action: 'add', knifeIds: [other.id], lane: 'saving' })
    getLocalDb()
      .prepare('UPDATE knives SET wishlist_only = 0 WHERE id = ?')
      .run(other.id)
    // `owned` naming a knife it doesn't remove changes nothing.
    const result = mutateWishlist({
      action: 'remove',
      knifeIds: [other.id],
      owned: [{ knifeId: planned.id, updatedAt: planned.updatedAt }],
    })
    expect(result.knivesChanged).toBeUndefined()
    expect((await storage.getKnifeById(planned.id))?.wishlistOnly).toBe(true)
    expect(wishlistIds()).toEqual([planned.id])
  })

  it('leaves a knife planned when it changed after the add Undo reverses', async () => {
    const knife = await storage.createKnife(input('Edited'))
    const added = mutateWishlist({
      action: 'add',
      knifeIds: [knife.id],
      lane: 'saving',
    })
    await storage.updateKnife(knife.id, { description: 'Still planning' })
    // A stale Undo can't own it again, and a planned purchase stays listed.
    expect(() => mutateWishlist(added.undo!)).toThrow(
      /Mark it as bought, or delete it/,
    )
    expect((await storage.getKnifeById(knife.id))?.wishlistOnly).toBe(true)
    expect(wishlistIds()).toEqual([knife.id])
  })

  it('rolls back an Undo that also names a planned knife it may not remove', async () => {
    const owned = await storage.createKnife(input('Owned'))
    const planned = await storage.createKnife(
      input('Planned', { wishlistOnly: true }),
    )
    const added = mutateWishlist({
      action: 'add',
      knifeIds: [owned.id],
      lane: 'saving',
    })
    const undo = added.undo as Extract<WishlistCommand, { action: 'remove' }>
    expect(() =>
      mutateWishlist({ ...undo, knifeIds: [owned.id, planned.id] }),
    ).toThrow(/not in your collection yet/)
    // The refusal undoes the ownership flip made in the same transaction.
    expect((await storage.getKnifeById(owned.id))?.wishlistOnly).toBe(true)
    expect(wishlistIds().sort()).toEqual([owned.id, planned.id].sort())
  })

  it('adds wishlist-only knives from bulk edits to the Wishlist', async () => {
    const knife = await storage.createKnife(input('Bulk'))
    await storage.bulkUpdateKnives([knife.id], { wishlistOnly: true })
    expect(wishlistIds()).toEqual([knife.id])
  })

  it('refuses a knife that is both sold and wishlist-only', async () => {
    await expect(
      storage.createKnife(input('Both', { sold: true, wishlistOnly: true })),
    ).rejects.toBeInstanceOf(KnifeOwnershipError)

    const sold = await storage.createKnife(input('Sold', { sold: true }))
    await expect(
      storage.updateKnife(sold.id, { wishlistOnly: true }),
    ).rejects.toBeInstanceOf(KnifeOwnershipError)
    await expect(
      storage.bulkUpdateKnives([sold.id], { wishlistOnly: true }),
    ).rejects.toBeInstanceOf(KnifeOwnershipError)
    expect((await storage.getKnifeById(sold.id))?.wishlistOnly).toBe(false)
    expect(wishlistIds()).toEqual([])
  })

  it('will not take a wishlist-only knife off the Wishlist', async () => {
    const planned = await storage.createKnife(
      input('Planned', { wishlistOnly: true }),
    )
    expect(() =>
      mutateWishlist({ action: 'remove', knifeIds: [planned.id] }),
    ).toThrow(/Mark it as bought, or delete it/)
    expect(wishlistIds()).toEqual([planned.id])
  })

  it('moves a knife into the collection when it is bought', async () => {
    const planned = await storage.createKnife(
      input('Planned', { wishlistOnly: true }),
    )
    await storage.updateKnife(planned.id, { specs: { price: '$160' } })
    const bought = await storage.markKnifeBought(planned.id, {
      purchasedAt: '2026-11-20',
      price: ' $129 ',
    })
    expect(bought.wishlistOnly).toBe(false)
    expect(bought.addedAt).toBe('2026-11-20T12:00:00.000Z')
    // The price paid has its own field; the regular price stays.
    expect(bought.specs).toMatchObject({ price: '$160', pricePaid: '$129' })
    expect((await storage.getKnifeById(planned.id))?.specs).toEqual(
      bought.specs,
    )
    expect(wishlistIds()).toEqual([])

    const created = getLocalDb()
      .prepare(
        "SELECT occurred_at FROM knife_activity WHERE knife_id = ? AND event_type = 'created'",
      )
      .get(planned.id) as { occurred_at: string }
    expect(created.occurred_at).toBe('2026-11-20T12:00:00.000Z')

    // Already owned: nothing changes.
    const again = await storage.markKnifeBought(planned.id)
    expect(again.updatedAt).toBe(bought.updatedAt)
  })

  it('keeps a saved price paid on a planned knife but takes no new one', async () => {
    const knife = await storage.createKnife(input('Planned'))
    await storage.updateKnife(knife.id, { specs: { pricePaid: '$90' } })
    await storage.updateKnife(knife.id, { wishlistOnly: true })
    await expect(
      storage.updateKnife(knife.id, { specs: { pricePaid: '$80' } }),
    ).rejects.toBeInstanceOf(KnifeOwnershipError)
    // Owned all along: back as it was.
    const owned = await storage.updateKnife(knife.id, { wishlistOnly: false })
    expect(owned.specs.pricePaid).toBe('$90')

    const created = await knivesRoute.POST(
      jsonRequest('http://localhost/api/knives', 'POST', {
        name: 'Another',
        wishlistOnly: true,
        specs: { pricePaid: '$90' },
      }),
    )
    expect(created.status).toBe(400)
  })

  it('records no price paid when none was given', async () => {
    const planned = await storage.createKnife(input('Planned'))
    // A price paid left from an earlier purchase is not this one's.
    await storage.updateKnife(planned.id, {
      specs: { price: '$160', pricePaid: '$90' },
    })
    await storage.updateKnife(planned.id, { wishlistOnly: true })
    const bought = await storage.markKnifeBought(planned.id, { price: ' ' })
    expect(bought.specs.price).toBe('$160')
    expect(bought.specs).not.toHaveProperty('pricePaid')
  })
})

describe('wishlist-only knives through the API', () => {
  it('creates, refuses sold conflicts, and marks knives bought', async () => {
    const created = await knivesRoute.POST(
      jsonRequest('http://localhost/api/knives', 'POST', {
        name: 'Planned',
        wishlistOnly: true,
      }),
    )
    const { knife } = (await created.json()) as {
      knife: { id: string; wishlistOnly: boolean }
    }
    expect(knife.wishlistOnly).toBe(true)

    const conflict = await knifeRoute.PATCH(
      jsonRequest(`http://localhost/api/knives/${knife.id}`, 'PATCH', {
        sold: true,
      }),
      { params: Promise.resolve({ id: knife.id }) },
    )
    expect(conflict.status).toBe(400)

    const removal = await wishlistRoute.POST(
      jsonRequest('http://localhost/api/wishlist', 'POST', {
        action: 'remove',
        knifeIds: [knife.id],
      }),
    )
    expect(removal.status).toBe(409)

    const badDate = await boughtRoute.POST(
      jsonRequest(`http://localhost/api/knives/${knife.id}/bought`, 'POST', {
        purchasedAt: 'someday',
      }),
      { params: Promise.resolve({ id: knife.id }) },
    )
    expect(badDate.status).toBe(400)

    const bought = await boughtRoute.POST(
      jsonRequest(`http://localhost/api/knives/${knife.id}/bought`, 'POST', {
        price: '$80',
      }),
      { params: Promise.resolve({ id: knife.id }) },
    )
    expect(bought.status).toBe(200)
    const payload = (await bought.json()) as {
      knife: { wishlistOnly: boolean; specs: { pricePaid?: string } }
    }
    expect(payload.knife.wishlistOnly).toBe(false)
    expect(payload.knife.specs.pricePaid).toBe('$80')

    const missing = await boughtRoute.POST(
      jsonRequest('http://localhost/api/knives/missing/bought', 'POST', {}),
      { params: Promise.resolve({ id: 'missing' }) },
    )
    expect(missing.status).toBe(404)
  })
})

describe('what counts as owned', () => {
  async function seed() {
    const owned = await storage.createKnife(input('Owned'))
    const planned = await storage.createKnife(
      input('Planned', { brand: 'Dream', wishlistOnly: true }),
    )
    return { owned, planned }
  }

  it('keeps planned purchases out of collection stats but finds them in search', async () => {
    const { owned, planned } = await seed()
    const stats = await getCollectionStats()
    expect(stats.total).toBe(1)
    expect(stats.wishlistOnlyCount).toBe(1)
    expect(stats.recent.map((knife) => knife.id)).toEqual([owned.id])

    const all = await searchKnives({})
    expect(all.knives.map((knife) => knife.id).sort()).toEqual(
      [owned.id, planned.id].sort(),
    )
    expect(all.knives.find((k) => k.id === planned.id)?.wishlistOnly).toBe(true)
    const onlyOwned = await searchKnives({
      filters: [{ field: 'wishlistOnly', value: false }],
    })
    expect(onlyOwned.knives.map((knife) => knife.id)).toEqual([owned.id])
  })

  it('leaves planned purchases out of achievements, the timeline and care', async () => {
    const { owned, planned } = await seed()
    const knives = await storage.getAllKnives()

    const snapshot = buildAchievementSnapshot({
      knives,
      activity: await storage.getKnifeActivity(),
      now: new Date(),
    })
    expect(snapshot.ownedCount).toBe(1)

    const added = buildTimelineEntries(knives)
      .filter((entry) => entry.type === 'added')
      .map((entry) => entry.knife?.id)
    expect(added).toEqual([owned.id])

    const care = getCareStatuses(
      knives,
      new Map(),
      { ...DEFAULT_MAINTENANCE_REMINDERS, enabled: true },
      {},
      new Date(),
    )
    expect(care.has(owned.id)).toBe(true)
    expect(care.has(planned.id)).toBe(false)
  })
})

describe('wishlist-only knives in snapshots and previews', () => {
  it('puts restored planned purchases back on the Wishlist', async () => {
    await storage.replaceAllWithSnapshot(
      [
        createKnife({ id: 'owned', name: 'Owned' }),
        createKnife({ id: 'planned', name: 'Planned', wishlistOnly: true }),
      ],
      [],
    )
    expect(wishlistIds()).toEqual(['planned'])
    expect((await storage.getKnifeById('planned'))?.wishlistOnly).toBe(true)
  })

  it('rejects a sold + wishlist-only change in the preview', () => {
    expect(() =>
      validateKnifeChanges({
        knife: createKnife({ sold: true }),
        changes: [{ field: 'wishlistOnly', value: true }],
        customFields: [],
      }),
    ).toThrow(KnifeOwnershipError)
  })
})
