import { describe, expect, it } from 'vitest'
import {
  isCarryDay,
  parseCarryChange,
  summarizeCarry,
  type CarryEntry,
} from '@/lib/carry'
import { createKnife } from '@/tests/fixtures/knife'

const today = '2026-12-22'

function knife(id: string, price: string, extra = {}) {
  const base = createKnife()
  return createKnife({
    id,
    name: id,
    specs: { ...base.specs, price },
    ...extra,
  })
}

describe('carry changes', () => {
  it('accepts real calendar days only', () => {
    expect(isCarryDay('2028-02-29')).toBe(true)
    expect(isCarryDay('2026-02-29')).toBe(false)
    expect(isCarryDay('2026-12-22T10:00:00Z')).toBe(false)
    expect(isCarryDay(undefined)).toBe(false)
  })

  it('allows the day of a browser ahead of UTC, but no later day', () => {
    const now = new Date('2026-12-22T20:00:00Z')
    const change = { knifeId: 'a', carried: true }
    expect(parseCarryChange({ ...change, day: '2026-12-23' }, now).day).toBe(
      '2026-12-23',
    )
    expect(() =>
      parseCarryChange({ ...change, day: '2026-12-24' }, now),
    ).toThrow('future day')
    expect(() => parseCarryChange({ knifeId: 'a', day: today }, now)).toThrow(
      'carried must be',
    )
    expect(() => parseCarryChange(null, now)).toThrow('Choose a knife')
  })
})

describe('summarizeCarry', () => {
  const knives = [
    knife('daily', '90 USD'),
    knife('cheap', '$30'),
    knife('euro', '10 EUR'),
    knife('unpriced', ''),
    knife('rested', '50 USD'),
    knife('gone', '50 USD', { sold: true }),
    knife('shelf', '50 USD'),
    knife('sold-shelf', '50 USD', { sold: true }),
  ]
  const entries: CarryEntry[] = [
    { knifeId: 'gone', day: '2026-06-01' },
    { knifeId: 'rested', day: '2026-09-23' },
    { knifeId: 'daily', day: '2026-12-20' },
    { knifeId: 'daily', day: '2026-12-21' },
    { knifeId: 'cheap', day: '2026-12-21' },
    { knifeId: 'euro', day: '2026-12-21' },
    { knifeId: 'daily', day: today },
    { knifeId: 'unpriced', day: today },
    { knifeId: 'deleted', day: today },
  ]
  const summary = summarizeCarry(knives, entries, today)
  const ids = (items: { knife: { id: string } }[]) =>
    items.map((item) => item.knife.id)

  it('counts carries and days without knives that left the vault', () => {
    expect(summary.carries).toBe(8)
    expect(summary.days).toBe(5)
    expect(summary.byDay.get('2026-12-21')).toEqual(['daily', 'cheap', 'euro'])
    expect(summary.byDay.get(today)).toEqual(['daily', 'unpriced'])
    expect(summary.mostCarried[0]).toMatchObject({
      count: 3,
      lastDay: today,
      daysSince: 0,
    })
  })

  it('ranks cost per carry across currencies and skips missing prices', () => {
    expect(ids(summary.lowestCost)).toEqual([
      'euro',
      'cheap',
      'daily',
      'gone',
      'rested',
    ])
    expect(summary.lowestCost[0].cost).toMatchObject({
      perCarry: 10,
      currency: 'EUR',
    })
    expect(
      summary.lowestCost.find((item) => item.knife.id === 'daily')?.cost
        ?.perCarry,
    ).toBe(30)
  })

  it('uses the price paid and falls back to the regular price', () => {
    const priced = (id: string, price: string, pricePaid: string) => {
      const base = knife(id, price)
      return { ...base, specs: { ...base.specs, pricePaid } }
    }
    const { lowestCost } = summarizeCarry(
      [
        priced('discount', '$100', '$60'),
        priced('bare', '100 EUR', '80'),
        priced('blank', '$100', ' '),
        priced('unreadable', '$100', 'gift'),
        priced('paid-only', '', '$40'),
      ],
      ['discount', 'bare', 'blank', 'unreadable', 'paid-only'].flatMap(
        (knifeId) => [
          { knifeId, day: '2026-12-21' },
          { knifeId, day: today },
        ],
      ),
      today,
    )
    expect(
      Object.fromEntries(lowestCost.map((item) => [item.knife.id, item.cost])),
    ).toEqual({
      'paid-only': { price: 40, perCarry: 20, currency: 'USD' },
      discount: { price: 60, perCarry: 30, currency: 'USD' },
      bare: { price: 80, perCarry: 40, currency: 'EUR' },
      blank: { price: 100, perCarry: 50, currency: 'USD' },
      unreadable: { price: 100, perCarry: 50, currency: 'USD' },
    })
    expect(lowestCost[0].knife.id).toBe('paid-only')
  })

  it('rests a knife from day 90 and keeps never-carried knives apart', () => {
    expect(ids(summary.resting)).toEqual(['rested'])
    expect(summary.resting[0].daysSince).toBe(90)
    expect(summarizeCarry(knives, entries, '2026-12-21').resting).toEqual([])
    expect(summary.neverCarried.map((item) => item.id)).toEqual(['shelf'])
  })
})
