import { describe, expect, it } from 'vitest'
import {
  daysSincePurchase,
  displayPrice,
  isCheaperThanPaid,
  isWithinPurchaseWatch,
  knifeCostText,
  purchaseMinorIn,
  purchasePrice,
  purchasePriceText,
  purchaseSaving,
  purchaseSavingText,
  watchedPurchase,
} from '@/lib/purchase'

const specs = (price?: string, pricePaid?: string) => ({
  specs: { price, pricePaid },
})

describe('purchaseSaving', () => {
  it('compares the price paid with the regular price', () => {
    const saving = purchaseSaving(specs('$79.00', '$59.25'))!
    expect(saving).toEqual({ minor: 1975, percent: 25, currency: 'USD' })
    expect(purchaseSavingText(saving)).toBe('$19.75 (25%)')
  })

  it('is negative when more was paid', () => {
    expect(purchaseSaving(specs('$79', '$95'))).toMatchObject({
      minor: -1600,
      percent: 20,
    })
  })

  it('reads a price without a currency as the other one', () => {
    expect(purchaseSaving(specs('$79', '59.25'))?.minor).toBe(1975)
    expect(purchaseSaving(specs('79', '€59'))).toMatchObject({
      minor: 2000,
      currency: 'EUR',
    })
    expect(purchaseSaving(specs('200', '150'), 'AUD')?.currency).toBe('AUD')
  })

  it('reads the price paid the same way for every comparison', () => {
    expect(purchasePrice(specs('$79', '59.25'))?.currency).toBe('USD')
    expect(purchasePrice(specs('€79', '59.25'))?.currency).toBe('EUR')
    expect(purchasePrice(specs(undefined, '100'), 'EUR')?.currency).toBe('EUR')
    expect(purchasePrice(specs('$200', '$150'), 'AUD')?.currency).toBe('AUD')
    expect(purchasePrice(specs(undefined, 'CA$150.00'))?.currency).toBe('CAD')
    expect(purchasePrice(specs('$79', '$0'))).toBeNull()
    expect(purchasePriceText(specs('€79', '59.25'))).toBe('€59.25')
  })

  it('compares nothing across currencies or without both prices', () => {
    expect(purchaseSaving(specs('$79', '€55'))).toBeNull()
    expect(purchaseSaving(specs('$79', ''))).toBeNull()
    expect(purchaseSaving(specs(undefined, '$55'))).toBeNull()
  })
})

describe('what a knife cost', () => {
  it('is the price paid, or the regular price without one', () => {
    expect(knifeCostText(specs('$79', '$59.25'))).toBe('$59.25')
    expect(knifeCostText(specs('$79', ' '))).toBe('$79')
    expect(knifeCostText(specs())).toBe('')
  })

  it('shows a bare number as money and other text as typed', () => {
    expect(displayPrice('59.25')).toBe('$59.25')
    expect(displayPrice('$59.25')).toBe('$59.25')
    expect(displayPrice('€55')).toBe('€55')
  })
})

describe('the 30 days after a purchase', () => {
  const boughtAt = '2026-12-09T12:00:00.000Z'
  const at = (iso: string) => Date.parse(iso)
  const knife = {
    ...specs('$79', '$59.25'),
    addedAt: boughtAt,
    sold: false,
    wishlistOnly: false,
  }

  it('ends after 30 days', () => {
    expect(isWithinPurchaseWatch(boughtAt, at('2027-01-08T11:59:00Z'))).toBe(
      true,
    )
    expect(isWithinPurchaseWatch(boughtAt, at('2027-01-08T12:00:00Z'))).toBe(
      false,
    )
    expect(isWithinPurchaseWatch('not a date', 0)).toBe(false)
    // A purchase dated a year ahead by mistake is not watched for a year.
    expect(isWithinPurchaseWatch(boughtAt, at('2025-12-09T12:00:00Z'))).toBe(
      false,
    )
  })

  it('counts calendar days', () => {
    expect(
      daysSincePurchase(boughtAt, new Date('2026-12-22T12:00:00.000Z')),
    ).toBe(13)
    expect(
      daysSincePurchase(boughtAt, new Date('2026-12-09T12:30:00.000Z')),
    ).toBe(0)
  })

  it('watches only owned knives with a price paid', () => {
    const now = at('2026-12-22T12:00:00Z')
    expect(watchedPurchase(knife, now)?.amount).toBe(59.25)
    expect(watchedPurchase({ ...knife, sold: true }, now)).toBeNull()
    expect(watchedPurchase({ ...knife, wishlistOnly: true }, now)).toBeNull()
    expect(watchedPurchase({ ...knife, ...specs('$79') }, now)).toBeNull()
    expect(watchedPurchase(knife, at('2027-02-01T00:00:00Z'))).toBeNull()
  })

  it('warns from 3% below, in the same currency only', () => {
    expect(isCheaperThanPaid(9700, 10_000)).toBe(true)
    expect(isCheaperThanPaid(9701, 10_000)).toBe(false)
    expect(purchaseMinorIn({ amount: 55, currency: 'EUR' }, 'USD')).toBeNull()
    expect(purchaseMinorIn({ amount: 55, currency: 'USD' }, 'USD')).toBe(5500)
  })
})
