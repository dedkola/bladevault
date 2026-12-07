import { describe, expect, it } from 'vitest'
import type { Knife } from '@/lib/data'
import {
  describeCollectionValue,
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
