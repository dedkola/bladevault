import { describe, expect, it } from 'vitest'
import type { Knife } from '@/lib/data'
import {
  describeCollectionPurchases,
  describeCollectionValue,
  summarizeCollectionPurchases,
  summarizeCollectionTotal,
  summarizeCollectionValueUsd,
  USD_RATES,
} from '@/lib/collection-value'

function priced(price: string | undefined, sold = false) {
  return {
    sold,
    specs: {
      weight: '',
      overallLength: '',
      bladeLength: '',
      country: '',
      price,
    },
  } satisfies Pick<Knife, 'sold' | 'specs'>
}

describe('summarizeCollectionValueUsd', () => {
  it('adds USD prices and converts other known currencies', () => {
    const value = summarizeCollectionValueUsd([
      priced('$100'),
      priced('$50.50'),
      priced('€80'),
      priced('12 000 JPY'),
    ])
    expect(value.total).toBeCloseTo(
      150.5 + 80 * USD_RATES.EUR + 12000 * USD_RATES.JPY,
    )
    expect(value).toMatchObject({
      pricedCount: 4,
      convertedCount: 2,
      skippedCount: 0,
      knifeCount: 4,
    })
  })

  it('skips sold knives, unpriced knives and unknown currencies', () => {
    const value = summarizeCollectionValueUsd([
      priced('$200', true),
      priced(undefined),
      priced('70'),
      priced('300 XYZ'),
      priced('$40'),
    ])
    expect(value).toEqual({
      total: 40,
      pricedCount: 1,
      convertedCount: 0,
      skippedCount: 2,
      knifeCount: 4,
    })
    expect(describeCollectionValue(value)).toBe(
      '1 of 4 knives priced · 2 in an unknown currency',
    )
  })

  it('is zero for an empty collection', () => {
    const value = summarizeCollectionValueUsd([])
    expect(value.total).toBe(0)
    expect(describeCollectionValue(value)).toBe('No knives in the collection')
  })
})

describe('summarizeCollectionTotal', () => {
  const mixed = [
    priced('$100'),
    priced('€80'),
    priced('70'),
    priced('300 XYZ'),
    priced('A$250'),
  ]

  it('keeps the converted USD total when the collection currency is USD', () => {
    expect(summarizeCollectionTotal(mixed)).toEqual({
      ...summarizeCollectionValueUsd(mixed),
      currency: 'USD',
      otherCurrencyCount: 0,
    })
    expect(summarizeCollectionTotal(mixed, 'USD').total).toBeCloseTo(
      100 + 80 * USD_RATES.EUR + 250 * USD_RATES.AUD,
    )
  })

  it('sums AUD without converting: bare numbers and "$" count as AUD', () => {
    const value = summarizeCollectionTotal(
      [
        priced('$250'),
        priced('250'),
        priced('A$100.50'),
        priced('99 AUD'),
        priced('129.00 USD'),
        priced('€80'),
        priced('$1,000', true),
        priced(undefined),
      ],
      'AUD',
    )
    expect(value).toEqual({
      currency: 'AUD',
      total: 250 + 250 + 100.5 + 99,
      pricedCount: 4,
      convertedCount: 0,
      otherCurrencyCount: 2,
      skippedCount: 0,
      knifeCount: 7,
    })
    expect(describeCollectionValue(value)).toBe(
      '4 of 7 knives priced · 2 in other currencies',
    )
  })

  it('leaves "$" prices out of a yen total and reads "¥" as yen', () => {
    const value = summarizeCollectionTotal(
      [priced('¥25,000'), priced('18000'), priced('$200')],
      'JPY',
    )
    expect(value).toMatchObject({
      total: 43000,
      pricedCount: 2,
      otherCurrencyCount: 1,
    })
    expect(describeCollectionValue(value)).toBe(
      '2 of 3 knives priced · 1 in another currency',
    )
  })

  it('reads "¥" as yuan when the collection currency is CNY', () => {
    const value = summarizeCollectionTotal(
      [priced('¥800'), priced('CN¥200'), priced('100 JPY')],
      'CNY',
    )
    expect(value).toMatchObject({
      total: 1000,
      pricedCount: 2,
      otherCurrencyCount: 1,
    })
  })
})

describe('summarizeCollectionPurchases', () => {
  const bought = (price: string, pricePaid: string, sold = false) => {
    const knife = priced(price, sold)
    return { ...knife, specs: { ...knife.specs, pricePaid } }
  }

  it('adds up what was paid, and what was saved, for knives still owned', () => {
    const purchases = summarizeCollectionPurchases([
      bought('$79.00', '$59.25'),
      bought('$89.99', '$80.99'),
      bought('$100', '$10', true),
      priced('$500'),
    ])
    expect(purchases.count).toBe(2)
    expect(describeCollectionPurchases(purchases)).toBe(
      'Paid $140.24 for 2 knives, saved $28.75',
    )
  })

  it('says nothing without a price paid', () => {
    expect(
      describeCollectionPurchases(summarizeCollectionPurchases([priced('$5')])),
    ).toBe('')
  })

  it('converts for a USD total only, like the total value', () => {
    const knives = [bought('€100', '€80'), bought('$79', '$95')]
    expect(summarizeCollectionPurchases(knives)).toMatchObject({
      count: 2,
      total: 80 * USD_RATES.EUR + 95,
      saved: 20 * USD_RATES.EUR - 16,
    })
    expect(
      describeCollectionPurchases(summarizeCollectionPurchases(knives, 'EUR')),
    ).toBe('Paid €80.00 for 1 knife, saved €20.00')
    expect(
      describeCollectionPurchases(
        summarizeCollectionPurchases([bought('$79', '$95')]),
      ),
    ).toBe('Paid $95.00 for 1 knife, $16.00 above regular')
  })
})
