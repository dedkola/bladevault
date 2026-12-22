import { describe, expect, it } from 'vitest'
import {
  leftOutReason,
  orderStores,
  storeOrder,
  storePriceFor,
  type OrderKnife,
} from '@/lib/wishlist-order'
import type { KnifeStoreEntry } from '@/lib/price-monitor/shared'
import { wishlistStorePrices } from '@/lib/wishlist'

/** A knife sold at `prices` (store key to minor units), cheapest first. */
function knife(
  id: string,
  prices: Record<string, number>,
  currency = 'USD',
): OrderKnife {
  return {
    currency,
    prices: Object.entries(prices)
      .map(([key, priceMinor]) => ({
        key,
        label: key.toUpperCase(),
        url: `https://${key}.example/${id}`,
        priceMinor,
        currency,
        seenAt: null,
        queued: false,
      }))
      .sort((a, b) => a.priceMinor - b.priceMinor),
  }
}

const KNIVES = [
  knife('best-here', { hq: 12460, amazon: 17800 }),
  knife('dearer-here', { hq: 10900, amazon: 10500 }),
  knife('same-price', { hq: 20000, amazon: 20000, smkw: 20000 }),
  knife('not-here', { smkw: 12250 }),
  knife('sold-nowhere', {}),
]

describe('storeOrder', () => {
  it('adds up what the store sells and compares it with the best prices', () => {
    expect(storeOrder(KNIVES, 'hq', 'USD')).toEqual({
      count: 3,
      totalMinor: 43360,
      bestMinor: 42960,
      extraMinor: 400,
      cheaperElsewhere: 1,
      otherCurrency: 0,
    })
  })

  it('counts only the knives it is given, such as the ticked ones', () => {
    expect(storeOrder([KNIVES[0], KNIVES[2]], 'hq', 'USD')).toMatchObject({
      count: 2,
      totalMinor: 32460,
      extraMinor: 0,
      cheaperElsewhere: 0,
    })
  })

  it('leaves knives priced in another currency out of the sums', () => {
    const knives = [...KNIVES, knife('euro', { hq: 9900 }, 'EUR')]
    expect(storeOrder(knives, 'hq', 'USD')).toMatchObject({
      count: 3,
      totalMinor: 43360,
      otherCurrency: 1,
    })
  })

  it('is empty for a store that sells none of them', () => {
    expect(storeOrder(KNIVES, 'gone', 'USD')).toMatchObject({
      count: 0,
      totalMinor: 0,
      extraMinor: 0,
    })
  })
})

describe('orderStores', () => {
  it('lists the store with the most knives first, then the smallest extra', () => {
    expect(
      orderStores(KNIVES, 'USD').map((store) => [
        store.label,
        store.count,
        store.extraMinor,
      ]),
    ).toEqual([
      ['HQ', 3, 400],
      ['AMAZON', 3, 5340],
      ['SMKW', 2, 0],
    ])
  })
})

describe('storePriceFor', () => {
  it('finds the store price, or null when the store does not sell it', () => {
    expect(storePriceFor(KNIVES[1], 'hq')?.priceMinor).toBe(10900)
    expect(storePriceFor(KNIVES[3], 'hq')).toBeNull()
  })
})

describe('leftOutReason', () => {
  function entry(
    source: Partial<NonNullable<KnifeStoreEntry['source']>> | null,
    state: KnifeStoreEntry['state'] = 'listed',
  ): KnifeStoreEntry {
    return {
      laneKey: 'hq',
      label: 'HQ',
      state,
      source: source && {
        id: 1,
        url: 'https://hq.example/1',
        status: 'ok',
        priceMinor: 12000,
        currency: 'USD',
        availability: 'in_stock',
        enabled: true,
        priceSeenAt: null,
        priceGone: false,
        queued: false,
        ...source,
      },
      variants: [],
      detail: null,
      search: null,
    }
  }

  it.each([
    ['sold_out', entry({ availability: 'out_of_stock' })],
    ['no_price', entry({ priceGone: true })],
    ['no_price', entry({ priceMinor: null })],
    ['paused', entry({ enabled: false })],
    ['other_currency', entry({ currency: 'EUR' })],
    ['variant', entry(null, 'variant')],
  ])('is %s', (reason, item) => {
    // The same knife must not also be in the order.
    expect(wishlistStorePrices([item], 'USD')).toEqual([])
    expect(leftOutReason([item], 'hq')).toBe(reason)
  })

  it('is null for a store that does not carry the knife', () => {
    expect(leftOutReason([entry(null, 'not_sold')], 'hq')).toBeNull()
    expect(leftOutReason([entry({})], 'amazon')).toBeNull()
    expect(leftOutReason(undefined, 'hq')).toBeNull()
  })
})
