import { describe, expect, it } from 'vitest'
import {
  buildCarryLanes,
  carryDaysBetween,
  carryRuns,
  describeCarry,
  isCarryDay,
  parseCarryChange,
  type CarryEntry,
} from '@/lib/carry'
import { createKnife } from '@/tests/fixtures/knife'

const today = '2026-12-22'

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

describe('carry lanes', () => {
  const knives = [
    createKnife({ id: 'daily', name: 'Daily' }),
    createKnife({ id: 'second', name: 'Second' }),
    createKnife({ id: 'old', name: 'Old', sold: true }),
    createKnife({ id: 'shelf', name: 'Shelf' }),
  ]
  const log = (knifeId: string, ...days: string[]): CarryEntry[] =>
    days.map((day) => ({ knifeId, day }))
  const sentence = (entries: CarryEntry[]) =>
    describeCarry(buildCarryLanes(knives, entries), today)

  it('joins days in a row across months and keeps gaps', () => {
    expect(
      carryRuns(['2026-12-01', '2026-11-29', '2026-11-30', '2026-12-05']),
    ).toEqual([
      { start: '2026-11-29', end: '2026-12-01', days: 3 },
      { start: '2026-12-05', end: '2026-12-05', days: 1 },
    ])
  })

  it('lists the days between two days in either direction', () => {
    const days = ['2026-10-24', '2026-10-25', '2026-10-26']
    expect(carryDaysBetween(days[0], days[2])).toEqual(days)
    expect(carryDaysBetween(days[2], days[0])).toEqual(days)
    expect(carryDaysBetween(today, today)).toEqual([today])
  })

  it('orders knives by last carry and skips the ones that left', () => {
    const lanes = buildCarryLanes(knives, [
      ...log('old', '2026-06-01'),
      ...log('second', today),
      ...log('daily', '2026-12-21', today, today),
      ...log('deleted', today),
    ])
    expect(lanes.map(({ knife }) => knife.id)).toEqual([
      'daily',
      'second',
      'old',
    ])
    expect(lanes[0]).toMatchObject({
      firstDay: '2026-12-21',
      lastDay: today,
    })
    expect(lanes[0].days.size).toBe(2)
  })

  it('describes the knives in the pocket today', () => {
    expect(sentence(log('daily', today))).toBe('Daily is in your pocket today.')
    expect(
      sentence([
        ...log('daily', '2026-12-20', '2026-12-21', today),
        ...log('second', today),
      ]),
    ).toBe(
      'Daily has been in your pocket every day since Dec 20, 3 days in a row. Second joined on Dec 22.',
    )
    expect(
      sentence([
        ...log('daily', '2026-12-21', today),
        ...log('second', '2026-12-21', today),
      ]),
    ).toBe(
      'Daily and Second have been in your pocket every day since Dec 21, 2 days in a row.',
    )
  })

  it('keeps the last days in view until today is logged', () => {
    expect(sentence(log('daily', '2026-12-20', '2026-12-21'))).toBe(
      'Nothing logged for today yet. Daily was in your pocket 2 days in a row, until Dec 21.',
    )
    expect(sentence(log('daily', '2026-12-19'))).toBe(
      'Nothing logged for today yet. You last carried Daily on Dec 19.',
    )
    expect(sentence([])).toBe('')
  })
})
