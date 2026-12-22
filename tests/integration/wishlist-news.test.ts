import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTempVault, type TempVault } from '@/tests/helpers/temp-vault'
import { createKnife } from '@/tests/fixtures/knife'
import * as route from '@/app/api/wishlist/news/route'
import { getLocalDb } from '@/lib/local-db'
import { insertSource } from '@/lib/price-monitor/store'
import { LocalStorage } from '@/lib/storage/local'
import {
  buildWishlistNews,
  getWishlistNews,
  recordWishlistVisit,
} from '@/lib/wishlist-news'
import { mutateWishlist } from '@/lib/wishlist-storage'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const NOW = Date.parse('2026-06-20T12:00:00.000Z')
/** The last visit in most tests. */
const SINCE = NOW - 2 * DAY

let vault: TempVault
let storage: LocalStorage
beforeEach(async () => {
  vault = await createTempVault()
  storage = new LocalStorage()
})
afterEach(async () => {
  await vault.cleanup()
})

const iso = (at: number) => new Date(at).toISOString()

async function wish(id: string, addedAt = NOW - 30 * DAY) {
  await storage.migrateKnife(createKnife({ id, name: id }), [])
  mutateWishlist({ action: 'add', knifeIds: [id], lane: 'saving' })
  getLocalDb()
    .prepare('UPDATE wishlist_items SET added_at = ? WHERE knife_id = ?')
    .run(iso(addedAt), id)
}

type Reading = [
  at: number,
  priceMinor: number | null,
  availability?: string,
  aiReview?: string,
]

/** A store link with its readings, oldest first. */
function store(knifeId: string, host: string, readings: Reading[]): number {
  const db = getLocalDb()
  const url = `https://${host}/p/${knifeId}`
  insertSource(db, knifeId, url, 'manual', undefined, iso(NOW - 30 * DAY))
  const { id } = db
    .prepare('SELECT id FROM price_sources WHERE knife_id = ? AND url = ?')
    .get(knifeId, url) as { id: number }
  for (const [
    at,
    price,
    availability = 'in_stock',
    aiReview = null,
  ] of readings)
    db.prepare(
      `INSERT INTO price_snapshots
         (knife_id, source_id, price_minor, currency, availability,
          extraction_status, extraction_method, observed_at, last_seen_at,
          ai_review)
       VALUES (?, ?, ?, ?, ?, 'ok', 'jsonld', ?, ?, ?)`,
    ).run(
      knifeId,
      id,
      price,
      price === null ? null : 'USD',
      availability,
      iso(at),
      iso(at),
      aiReview,
    )
  return id
}

const before = NOW - 5 * DAY
const after = NOW - DAY
const news = (since = SINCE) => buildWishlistNews(getLocalDb(), iso(since), NOW)

describe('wishlist news', () => {
  it('reports the best price once for a knife with changes at several stores', async () => {
    await wish('knife')
    store('knife', 'smkw.com', [
      [before, 13500],
      [after, 9450],
    ])
    store('knife', 'www.bladehq.com', [
      [before, 13500],
      [after, 12000],
    ])
    expect(news()).toEqual([
      {
        knifeId: 'knife',
        kind: 'drop',
        currency: 'USD',
        wasMinor: 13500,
        nowMinor: 9450,
        changePct: -30,
        reason: 'best_at',
        store: 'SMKW',
      },
    ])
  })

  it('names the store that sold out when the best price went up', async () => {
    await wish('knife')
    store('knife', 'www.bladehq.com', [
      [before, 9035],
      [after, 9035, 'out_of_stock'],
    ])
    store('knife', 'smkw.com', [[before, 13900]])
    expect(news()).toMatchObject([
      {
        kind: 'rise',
        wasMinor: 9035,
        nowMinor: 13900,
        reason: 'sold_out',
        store: 'Blade HQ',
      },
    ])
  })

  it('tells a price that vanished from the page from a sold-out store', async () => {
    await wish('knife')
    store('knife', 'www.amazon.com', [
      [before, 12275],
      [after, null, 'limited'],
    ])
    store('knife', 'smkw.com', [[before, 16125]])
    expect(news()).toMatchObject([
      { kind: 'rise', reason: 'no_price', store: 'Amazon' },
    ])
  })

  it('reports a store raising its own price', async () => {
    await wish('knife')
    store('knife', 'smkw.com', [
      [before, 10000],
      [after, 12000],
    ])
    expect(news()).toMatchObject([
      { kind: 'rise', reason: 'best_at', store: 'SMKW' },
    ])
  })

  it('reports stock for the knife, not for one store', async () => {
    await wish('back')
    store('back', 'smkw.com', [[before, 5900, 'out_of_stock']])
    store('back', 'www.bladehq.com', [[after, 5900]])
    await wish('out')
    store('out', 'www.amazon.com', [
      [before, 5499],
      [after, null, 'out_of_stock'],
    ])
    await wish('still-sold')
    store('still-sold', 'smkw.com', [
      [before, 7000],
      [after, 7000, 'out_of_stock'],
    ])
    store('still-sold', 'www.bladehq.com', [[before, 7000]])
    expect(news()).toMatchObject([
      { knifeId: 'back', kind: 'back', nowMinor: 5900, store: 'Blade HQ' },
      {
        knifeId: 'out',
        kind: 'out',
        wasMinor: 5499,
        nowMinor: null,
        reason: 'was_at',
        store: 'Amazon',
      },
    ])
  })

  it('leaves out small moves, round trips and unreadable prices', async () => {
    await wish('small')
    store('small', 'smkw.com', [
      [before, 10000],
      [after, 10199],
    ])
    await wish('at-minimum')
    store('at-minimum', 'smkw.com', [
      [before, 10000],
      [after, 9800],
    ])
    await wish('round-trip')
    store('round-trip', 'smkw.com', [
      [before, 10000],
      [after, 7000],
      [after + HOUR, 10000],
    ])
    await wish('unreadable')
    store('unreadable', 'smkw.com', [
      [before, 10000],
      [after, null, 'unknown'],
    ])
    await wish('readable-again')
    store('readable-again', 'smkw.com', [
      [before, null, 'unknown'],
      [after, 10000],
    ])
    await wish('doubtful')
    store('doubtful', 'smkw.com', [
      [before, 10000],
      [after, 5000, 'in_stock', 'unconfirmed'],
    ])
    expect(news().map((item) => item.knifeId)).toEqual(['at-minimum'])
  })

  it('ignores other variants, paused and removed links, and other knives', async () => {
    const drop: Reading[] = [
      [before, 10000],
      [after, 5000],
    ]
    const db = getLocalDb()
    for (const [id, column, value] of [
      ['variant', 'variant_search', 'smkw'],
      ['paused', 'enabled', 0],
      ['removed', 'removed_at', iso(NOW)],
    ] as const) {
      await wish(id)
      const source = store(id, 'smkw.com', drop)
      db.prepare(`UPDATE price_sources SET ${column} = ? WHERE id = ?`).run(
        value,
        source,
      )
    }
    await storage.migrateKnife(createKnife({ id: 'owned', name: 'owned' }), [])
    store('owned', 'smkw.com', drop)
    expect(news()).toEqual([])
  })

  it('starts from when a knife joined the wishlist', async () => {
    await wish('new', NOW - HOUR)
    store('new', 'smkw.com', [
      [before, 10000],
      [after, 5000],
    ])
    expect(news()).toEqual([])
  })
})

describe('wishlist visits', () => {
  const visit = (at: number) => {
    recordWishlistVisit(at)
    return getWishlistNews(at).since
  }

  it('keeps the news within a visit and starts over after an hour away', () => {
    expect(getWishlistNews(NOW).since).toBeNull()
    expect(visit(NOW)).toBeNull()
    expect(visit(NOW + 50 * 60_000)).toBeNull()
    const lastSeen = NOW + 50 * 60_000
    expect(visit(lastSeen + 2 * HOUR)).toBe(iso(lastSeen))
    // Coming back within the hour shows the same news.
    expect(visit(lastSeen + 2.5 * HOUR)).toBe(iso(lastSeen))
    expect(visit(lastSeen + 4 * HOUR)).toBe(iso(lastSeen + 2.5 * HOUR))
  })

  it('shows the last 7 days on the first visit', async () => {
    await wish('knife')
    store('knife', 'smkw.com', [
      [NOW - 20 * DAY, 10000],
      [after, 8000],
    ])
    recordWishlistVisit(NOW)
    const first = getWishlistNews(NOW)
    expect(first.items).toHaveLength(1)
    recordWishlistVisit(NOW + 2 * HOUR)
    const second = getWishlistNews(NOW + 2 * HOUR)
    expect(second).toMatchObject({ since: iso(NOW), items: [] })
    expect(second.week).toHaveLength(1)
  })

  it('treats an unreadable stored visit as the first one', () => {
    getLocalDb()
      .prepare(
        "INSERT INTO wishlist_meta (key, value) VALUES ('last_visit', ?)",
      )
      .run('{broken')
    expect(visit(NOW)).toBeNull()
  })

  it('records a visit on POST only', async () => {
    const url = 'http://localhost/api/wishlist/news'
    const stored = () =>
      getLocalDb()
        .prepare("SELECT value FROM wishlist_meta WHERE key = 'last_visit'")
        .get()
    const read = await route.GET(new Request(url))
    expect(read.status).toBe(200)
    expect(await read.json()).toEqual({ since: null, items: [], week: [] })
    expect(stored()).toBeUndefined()
    const visited = await route.POST(new Request(url, { method: 'POST' }))
    expect(visited.status).toBe(200)
    expect(stored()).toBeDefined()
  })
})
