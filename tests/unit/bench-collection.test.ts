import { describe, expect, it } from 'vitest'
import {
  BENCH_KNIFE_MIN_PX,
  BENCH_MARKET_MIN_PX,
  BENCH_SPLIT_DEFAULT,
  benchChange,
  benchCollectionHref,
  benchKnifeKind,
  benchLinkFilters,
  benchPriceFeed,
  benchScale,
  benchSplitRange,
  longestOverallMm,
  parseBenchSplit,
  readBenchLocation,
  sortBenchKnives,
  type BenchFeedSource,
  type BenchSort,
} from '@/lib/bench-collection'
import type { Knife } from '@/lib/data'
import type { KnifeMarketSummary } from '@/lib/market-status'

function knife(overrides: Partial<Knife> & { id: string }): Knife {
  return {
    name: 'Knife',
    brand: 'Maker',
    bladeStyle: '',
    handleMaterial: '',
    images: [],
    specs: { weight: '', overallLength: '', bladeLength: '', country: '' },
    customFields: {},
    addedAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    description: '',
    sourceUrl: '',
    pinned: false,
    sold: false,
    wishlistOnly: false,
    ...overrides,
  }
}

const specs = (values: Partial<Knife['specs']>): Knife['specs'] => ({
  weight: '',
  overallLength: '',
  bladeLength: '',
  country: '',
  ...values,
})

describe('the Collection URL', () => {
  it('keeps the open knife apart from the list filters', () => {
    const location = readBenchLocation('brand=Benchmade&knife=k1&q=s30v')
    expect(location.knifeId).toBe('k1')
    expect([...new URLSearchParams(location.filters)]).toEqual([
      ['brand', 'Benchmade'],
      ['q', 's30v'],
    ])
    expect(
      readBenchLocation(benchCollectionHref(location).split('?')[1]),
    ).toEqual(location)
  })

  it('is the plain page without filters or a knife', () => {
    expect(benchCollectionHref({ filters: '', knifeId: null })).toBe(
      '/collection',
    )
    expect(readBenchLocation('').knifeId).toBeNull()
  })
})

describe('benchLinkFilters', () => {
  const labels = (query: string, available = { care: true, market: true }) =>
    benchLinkFilters(query, available).map((chip) => chip.label)

  it('names the filters a link can bring', () => {
    expect(labels('brand=Benchmade')).toEqual(['Benchmade'])
    expect(labels('view=wishlist')).toEqual(['Wishlist'])
    expect(labels('status=sold')).toEqual(['Sold'])
    expect(labels('own=owned')).toEqual(['Owned'])
    expect(labels('market=out_of_stock')).toEqual(['Out of stock'])
    expect(labels('bladeLengthMin=80')).toEqual(['Blade length from 80 mm'])
    expect(labels('missingSpecs=1')).toEqual(['Missing specifications'])
    expect(labels('custom%3Aabc=Gift')).toEqual(['Gift'])
  })

  it('gives every value of a repeated filter its own chip', () => {
    expect(labels('brand=Benchmade&brand=Spyderco')).toEqual([
      'Benchmade',
      'Spyderco',
    ])
  })

  it('leaves out what the sidebar shows itself and what filters nothing', () => {
    expect(
      labels(
        'q=s30v&knifeType=fixed&view=pinned&view=families&all=1&focus=k1&tab=market&brand=',
      ),
    ).toEqual([])
  })

  it('leaves out care and market filters that are switched off', () => {
    const query = 'care=overdue&market=dropped&brand=Benchmade'
    expect(labels(query)).toHaveLength(3)
    expect(labels(query, { care: false, market: false })).toEqual(['Benchmade'])
  })
})

describe('sortBenchKnives', () => {
  const summary = (
    bestPriceMinor: number | null,
    outOfStock = false,
  ): KnifeMarketSummary => ({
    monitored: true,
    sources: 1,
    bestPriceMinor,
    currency: 'USD',
    paidMinor: null,
    outOfStock,
    outOfStockSince: null,
    droppedAt: null,
    dropPct: null,
    restockedAt: null,
    lastCheckedAt: null,
  })
  const knives = [
    knife({ id: 'up', name: 'Delta', addedAt: '2026-01-04T00:00:00.000Z' }),
    knife({
      id: 'down',
      name: 'Alpha',
      brand: 'Zero',
      addedAt: '2026-01-01T00:00:00.000Z',
    }),
    knife({ id: 'gone', name: 'Bravo', addedAt: '2026-01-02T00:00:00.000Z' }),
    knife({ id: 'none', name: 'Charlie', addedAt: '2026-01-03T00:00:00.000Z' }),
  ]
  const market = new Map([
    ['up', summary(9000)],
    ['down', summary(12000)],
    ['gone', summary(null, true)],
  ])
  const changes = new Map([
    ['up', 0.04],
    ['down', -0.13],
    ['gone', -0.5],
  ])
  const sorted = (sort: BenchSort, list = knives, pinnedFirst = false) =>
    sortBenchKnives(list, sort, { pinnedFirst, market, changes }).map(
      (item) => item.id,
    )

  it('puts the biggest drop first and sold-out knives last', () => {
    // 'gone' fell the most, but nobody sells it; 'none' has no prices.
    expect(sorted('drop')).toEqual(['down', 'up', 'none', 'gone'])
  })

  it('sorts by price, name, maker and date', () => {
    expect(sorted('price')).toEqual(['up', 'down', 'none', 'gone'])
    expect(sorted('model')).toEqual(['down', 'gone', 'none', 'up'])
    expect(sorted('brand')).toEqual(['gone', 'none', 'up', 'down'])
    expect(sorted('newest')).toEqual(['up', 'none', 'gone', 'down'])
  })

  it('keeps pinned knives first when the setting asks for it', () => {
    const pinned = knives.map((item) =>
      item.id === 'gone' ? { ...item, pinned: true } : item,
    )
    expect(sorted('drop', pinned, true)[0]).toBe('gone')
    expect(sorted('drop', pinned, false)[0]).toBe('down')
  })
})

describe('benchChange', () => {
  it('says which way the price went', () => {
    expect(benchChange(-0.131)).toEqual({
      direction: 'down',
      text: '▼ 13.1%',
      spoken: 'down 13.1% in 30 days',
    })
    expect(benchChange(0.046)?.text).toBe('▲ 4.6%')
  })

  it('is empty when the price did not move or is unknown', () => {
    expect(benchChange(0)).toBeNull()
    expect(benchChange(-0.0004)).toBeNull()
    expect(benchChange(null)).toBeNull()
    expect(benchChange(undefined)).toBeNull()
  })
})

describe('the size drawing', () => {
  const folder = knife({
    id: 'folder',
    specs: specs({ bladeLength: '80 mm', overallLength: '200 mm' }),
  })
  const large = knife({
    id: 'large',
    specs: specs({ bladeLength: '150 mm', overallLength: '400 mm' }),
  })

  it('draws every knife to the scale of the longest one', () => {
    const longest = longestOverallMm([folder, large])
    expect(longest).toBeCloseTo(400)
    const scale = benchScale(folder, longest)
    expect(scale?.blade).toBeCloseTo(20)
    expect(scale?.handle).toBeCloseTo(30)
  })

  it('needs a blade length and a handle or overall length', () => {
    expect(benchScale(knife({ id: 'empty' }), 400)).toBeNull()
    expect(
      benchScale(
        knife({ id: 'blade', specs: specs({ bladeLength: '80 mm' }) }),
        400,
      ),
    ).toBeNull()
  })

  it('tells a fixed blade from a folding knife by its lock', () => {
    const kind = (lockingMechanism: string) =>
      benchKnifeKind({ specs: specs({ lockingMechanism }) })
    expect(kind('Fixed')).toBe('Fixed blade')
    expect(kind('Liner lock')).toBe('Folding knife')
    expect(kind('')).toBeNull()
  })
})

describe('the divider', () => {
  it('keeps both columns at their smallest usable width', () => {
    const { min, max } = benchSplitRange(1000)
    expect((min / 100) * 1000).toBeCloseTo(BENCH_KNIFE_MIN_PX)
    expect(1000 - (max / 100) * 1000).toBeCloseTo(BENCH_MARKET_MIN_PX)
  })

  it('stays put when both columns no longer fit', () => {
    expect(benchSplitRange(500)).toEqual({
      min: BENCH_SPLIT_DEFAULT,
      max: BENCH_SPLIT_DEFAULT,
    })
  })

  it('ignores a saved width it cannot use', () => {
    expect(parseBenchSplit('38.50')).toBe('38.50')
    for (const raw of [null, '', 'wide', '3', '97'])
      expect(parseBenchSplit(raw)).toBeNull()
  })
})

describe('benchPriceFeed', () => {
  const source = (
    sourceId: string,
    knifeId: string,
    overrides: Partial<BenchFeedSource> = {},
  ) =>
    ({
      sourceId,
      knife: { id: knifeId },
      storeName: sourceId,
      result: 'drop',
      previousPriceMinor: 10000,
      priceMinor: 9000,
      currency: 'USD',
      deltaPct: -10,
      changedAt: '2026-12-01T00:00:00.000Z',
      ...overrides,
    }) as BenchFeedSource

  it('gives a knife one row with its newest change', () => {
    const feed = benchPriceFeed(
      [
        source('old', 'k1'),
        source('new', 'k1', { changedAt: '2026-12-05T00:00:00.000Z' }),
        source('other', 'k2', {
          result: 'increase',
          changedAt: '2026-12-03T00:00:00.000Z',
        }),
      ],
      10,
    )
    expect(feed.map((row) => [row.sourceId, row.moreStores])).toEqual([
      ['new', 1],
      ['other', 0],
    ])
  })

  it('skips stores without a change and stops at the limit', () => {
    const feed = benchPriceFeed(
      [
        source('same', 'k1', { result: 'same', changedAt: null }),
        source('a', 'k2'),
        source('b', 'k3'),
      ],
      1,
    )
    expect(feed.map((row) => row.sourceId)).toEqual(['a'])
  })
})
