import { describe, expect, it } from 'vitest'
import type { Knife } from '@/lib/data'
import {
  countAddedByMonth,
  countAddedThisMonth,
  countFacet,
  filterLumenKnives,
  formatCollectionPrice,
  formatMoney,
  formatMoneyTotal,
  matchesLumenSearch,
  parsePrice,
  sortLumenKnives,
  summarizeCollectionValue,
} from '@/lib/lumen-collection'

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

describe('parsePrice', () => {
  it('reads common price formats', () => {
    expect(parsePrice('$189')).toEqual({ amount: 189, currency: 'USD' })
    expect(parsePrice('$1,299.99')).toEqual({
      amount: 1299.99,
      currency: 'USD',
    })
    expect(parsePrice('1.299,00 €')).toEqual({ amount: 1299, currency: 'EUR' })
    expect(parsePrice('189,95 EUR')).toEqual({
      amount: 189.95,
      currency: 'EUR',
    })
    expect(parsePrice('£2.500')).toEqual({ amount: 2500, currency: 'GBP' })
    expect(parsePrice('240')).toEqual({ amount: 240, currency: '' })
  })

  it('reads prefixed dollar and yuan marks in any collection currency', () => {
    expect(parsePrice('A$250')).toEqual({ amount: 250, currency: 'AUD' })
    expect(parsePrice('AU$250')).toEqual({ amount: 250, currency: 'AUD' })
    expect(parsePrice('CA$90')).toEqual({ amount: 90, currency: 'CAD' })
    expect(parsePrice('NZ$1,200', 'JPY')).toEqual({
      amount: 1200,
      currency: 'NZD',
    })
    expect(parsePrice('US$40', 'AUD')).toEqual({ amount: 40, currency: 'USD' })
    expect(parsePrice('R$500')).toEqual({ amount: 500, currency: 'BRL' })
    expect(parsePrice('CN¥800')).toEqual({ amount: 800, currency: 'CNY' })
    expect(parsePrice('₩250,000')).toEqual({ amount: 250000, currency: 'KRW' })
  })

  it('reads "$" and unmarked prices in a non-USD collection currency', () => {
    expect(parsePrice('$250', 'USD')).toEqual({ amount: 250, currency: 'USD' })
    expect(parsePrice('250', 'USD')).toEqual({ amount: 250, currency: '' })
    expect(parsePrice('$250', 'AUD')).toEqual({ amount: 250, currency: 'AUD' })
    expect(parsePrice('250', 'AUD')).toEqual({ amount: 250, currency: 'AUD' })
    expect(parsePrice('129.00 USD', 'AUD')).toEqual({
      amount: 129,
      currency: 'USD',
    })
    expect(parsePrice('$250', 'EUR')).toEqual({ amount: 250, currency: 'USD' })
    expect(parsePrice('250', 'EUR')).toEqual({ amount: 250, currency: 'EUR' })
    expect(parsePrice('¥800', 'CNY')).toEqual({ amount: 800, currency: 'CNY' })
    expect(parsePrice('¥800', 'AUD')).toEqual({ amount: 800, currency: 'JPY' })
  })

  it('returns null without an amount', () => {
    expect(parsePrice('')).toBeNull()
    expect(parsePrice(undefined)).toBeNull()
    expect(parsePrice('gift')).toBeNull()
  })
})

describe('summarizeCollectionValue', () => {
  it('sums the most common currency and skips the rest', () => {
    const value = summarizeCollectionValue([
      knife({ id: 'a', specs: { ...knife({ id: 'x' }).specs, price: '$100' } }),
      knife({
        id: 'b',
        specs: { ...knife({ id: 'x' }).specs, price: '$50.50' },
      }),
      knife({ id: 'c', specs: { ...knife({ id: 'x' }).specs, price: '€80' } }),
      knife({ id: 'd', specs: { ...knife({ id: 'x' }).specs, price: '70' } }),
    ])
    expect(value).toEqual({ total: 150.5, currency: 'USD', pricedCount: 2 })
    expect(formatMoney(150.5, 'USD')).toBe('$151')
  })

  it('returns null when nothing is priced', () => {
    expect(summarizeCollectionValue([knife({ id: 'a' })])).toBeNull()
  })

  it('sums the collection currency instead of the most common one', () => {
    const priced = (id: string, price: string) =>
      knife({ id, specs: { ...knife({ id }).specs, price } })
    const knives = [
      priced('a', '129.00 USD'),
      priced('b', '89.00 USD'),
      priced('c', '$250'),
      priced('d', '100'),
    ]
    expect(summarizeCollectionValue(knives, 'AUD')).toEqual({
      total: 350,
      currency: 'AUD',
      pricedCount: 2,
    })
    expect(summarizeCollectionValue(knives, 'JPY')).toEqual({
      total: 100,
      currency: 'JPY',
      pricedCount: 1,
    })
    expect(summarizeCollectionValue(knives, 'USD')).toEqual(
      summarizeCollectionValue(knives),
    )
  })
})

describe('formatMoneyTotal', () => {
  it('keeps a sign with the amount', () => {
    expect(formatMoneyTotal(27055, 'USD')).toEqual({ value: '$27,055' })
    expect(formatMoneyTotal(2281, 'AUD')).toEqual({ value: 'A$2,281' })
    expect(formatMoneyTotal(25000, 'JPY')).toEqual({ value: '¥25,000' })
  })

  it('moves a currency written as its code out of the amount', () => {
    expect(formatMoneyTotal(12500, 'CHF')).toEqual({
      value: '12,500',
      code: 'CHF',
    })
    expect(formatMoneyTotal(15_000_000, 'HUF')).toEqual({
      value: '15,000,000',
      code: 'HUF',
    })
  })
})

describe('formatCollectionPrice', () => {
  it('leaves the typed text alone in USD', () => {
    for (const text of ['$250', '250', '129.00 USD', 'A$90', 'gift']) {
      expect(formatCollectionPrice(text)).toBe(text)
      expect(formatCollectionPrice(text, 'USD')).toBe(text)
    }
  })

  it('shows prices in the collection currency with its sign', () => {
    expect(formatCollectionPrice('250', 'AUD')).toBe('A$250')
    expect(formatCollectionPrice('$249.95', 'AUD')).toBe('A$249.95')
    expect(formatCollectionPrice('25000', 'JPY')).toBe('¥25,000')
    expect(formatCollectionPrice('1.299,00 €', 'EUR')).toBe('€1,299')
    expect(formatCollectionPrice('1200', 'CHF')).toMatch(/^CHF\s1,200$/)
  })

  it('keeps prices in another currency as typed', () => {
    expect(formatCollectionPrice('129.00 USD', 'AUD')).toBe('129.00 USD')
    expect(formatCollectionPrice('$200', 'JPY')).toBe('$200')
    expect(formatCollectionPrice('gift', 'AUD')).toBe('gift')
  })
})

describe('filterLumenKnives', () => {
  const knives = [
    knife({ id: 'a', brand: 'Spyderco', pinned: true }),
    knife({ id: 'b', brand: 'Benchmade', sold: true }),
    knife({ id: 'c', brand: 'Spyderco' }),
  ]
  const ids = (query: string) =>
    filterLumenKnives(knives, new URLSearchParams(query)).map((k) => k.id)

  it('applies shared filters, the pinned view and the sold status', () => {
    expect(ids('brand=Spyderco')).toEqual(['a', 'c'])
    expect(ids('view=pinned')).toEqual(['a'])
    expect(ids('status=sold')).toEqual(['b'])
    expect(ids('status=owned&brand=Spyderco')).toEqual(['a', 'c'])
    expect(ids('smart=abc')).toEqual(['a', 'b', 'c'])
    expect(ids('q=bench')).toEqual(['b'])
  })
})

describe('matchesLumenSearch', () => {
  it('matches every word across name, brand, steel and lock', () => {
    const item = knife({
      id: 'a',
      name: 'Para 3',
      brand: 'Spyderco',
      specs: { ...knife({ id: 'x' }).specs, bladeMaterial: 'CPM S45VN' },
    })
    expect(matchesLumenSearch(item, 'spyderco s45vn')).toBe(true)
    expect(matchesLumenSearch(item, '  ')).toBe(true)
    expect(matchesLumenSearch(item, 'spyderco magnacut')).toBe(false)
  })

  it('limits field:value words to that field', () => {
    const item = knife({
      id: 'a',
      name: 'Bugout',
      brand: 'Benchmade',
      specs: {
        ...knife({ id: 'x' }).specs,
        bladeMaterial: 'CPM S30V',
        lockingMechanism: 'AXIS',
      },
    })
    expect(matchesLumenSearch(item, 'steel:s30v lock:axis')).toBe(true)
    expect(matchesLumenSearch(item, 'brand:bugout')).toBe(false)
    expect(matchesLumenSearch(item, 'steel:')).toBe(true)
    expect(matchesLumenSearch(item, 'note:axis')).toBe(false)
  })
})

describe('sortLumenKnives', () => {
  it('sorts newest first and can lift pinned knives', () => {
    const knives = [
      knife({ id: 'old', addedAt: '2026-01-01T00:00:00Z', pinned: true }),
      knife({ id: 'new', addedAt: '2026-03-01T00:00:00Z' }),
    ]
    expect(sortLumenKnives(knives, 'newest', false).map((k) => k.id)).toEqual([
      'new',
      'old',
    ])
    expect(sortLumenKnives(knives, 'newest', true).map((k) => k.id)).toEqual([
      'old',
      'new',
    ])
  })
})

describe('counts', () => {
  it('counts facets and monthly additions', () => {
    const knives = [
      knife({
        id: 'a',
        bladeStyle: 'Drop point',
        addedAt: '2026-11-02T10:00:00',
      }),
      knife({
        id: 'b',
        bladeStyle: 'Drop point',
        addedAt: '2026-10-02T10:00:00',
      }),
      knife({ id: 'c', bladeStyle: 'Tanto', addedAt: '2026-11-05T10:00:00' }),
      knife({ id: 'd', bladeStyle: ' ', addedAt: '2025-11-05T10:00:00' }),
    ]
    expect(countFacet(knives, (k) => k.bladeStyle)).toEqual([
      { value: 'Drop point', count: 2 },
      { value: 'Tanto', count: 1 },
    ])
    const now = new Date('2026-11-12T12:00:00')
    expect(countAddedThisMonth(knives, now)).toBe(2)
    expect(countAddedByMonth(knives, 2, now)).toEqual([
      { label: 'Oct', count: 1 },
      { label: 'Nov', count: 2 },
    ])
  })
})
