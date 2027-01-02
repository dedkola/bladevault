import { describe, expect, it } from 'vitest'
import {
  bestDeals,
  checksPerDay,
  checkStatus,
  dayIn,
  gapLabel,
  movesSummary,
  recentMoves,
  type DayChecks,
  type StatusQueue,
} from '@/components/price-drops/price-highlights-model'
import type { MonitoredSource } from '@/lib/price-monitor/insights'

const NOW = Date.parse('2027-01-02T12:00:00Z')
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const ago = (hours: number) => new Date(NOW - hours * HOUR).toISOString()

let nextId = 1
/** An in-stock listing of a knife, $100 with a $100 regular price. */
function listing(
  knife: string,
  overrides: Partial<MonitoredSource> = {},
): MonitoredSource {
  const store = overrides.storeName ?? 'smkw.com'
  return {
    sourceId: nextId++,
    knife: {
      id: knife,
      name: knife,
      brand: 'Kizer',
      image: null,
      subtitle: null,
    },
    storeName: store,
    laneKey: store,
    status: 'ok',
    priceMinor: 10000,
    currency: 'USD',
    availability: 'in_stock',
    lastCheckedAt: ago(1),
    result: 'same',
    previousPriceMinor: null,
    deltaPct: null,
    changedAt: null,
    restockedAt: null,
    paidMinor: 10000,
    attention: null,
    retireHint: null,
    ...overrides,
  } as MonitoredSource
}
const rise = (from: number, to: number, hours: number) =>
  ({
    result: 'increase',
    previousPriceMinor: from,
    priceMinor: to,
    deltaPct: ((to - from) / from) * 100,
    changedAt: ago(hours),
  }) as const
const drop = (from: number, to: number, hours: number) =>
  ({ ...rise(from, to, hours), result: 'drop' }) as const

describe('best prices', () => {
  it('lists each knife once, at its cheapest store, biggest discount first', () => {
    const deals = bestDeals([
      listing('bear', { priceMinor: 9000 }),
      listing('bear', { priceMinor: 8000, storeName: 'amazon' }),
      listing('kroc', { priceMinor: 6000 }),
      listing('full'),
      listing('dear', { priceMinor: 12000 }),
      listing('gone', { priceMinor: 5000, result: 'out_of_stock' }),
      listing('unpriced', { paidMinor: null }),
    ])
    expect(
      deals.map(({ source, pct }) => [source.knife.id, source.laneKey, pct]),
    ).toEqual([
      ['kroc', 'smkw.com', 40],
      ['bear', 'amazon', 20],
    ])
  })
})

describe('recent changes', () => {
  const since = NOW - DAY
  const shown = (sources: MonitoredSource[], from = since) =>
    recentMoves(sources, from).map(({ kind, sources }) => [
      kind,
      sources.map((source) => source.knife.id).join('+'),
    ])

  it('puts drops first, then restocks, then rises, newest first', () => {
    const sources = [
      listing('up-old', rise(5000, 8000, 9)),
      listing('up-new', rise(5000, 8000, 2)),
      listing('back', { result: 'restocked', restockedAt: ago(20) }),
      listing('down', drop(10000, 7000, 23)),
      listing('last-week', drop(10000, 7000, 30)),
    ]
    expect(shown(sources)).toEqual([
      ['down', 'down'],
      ['back', 'back'],
      ['up', 'up-new'],
      ['up', 'up-old'],
    ])
    expect(movesSummary(recentMoves(sources, since))).toBe(
      '2 up, 1 down, 1 back in stock',
    )
    expect(shown(sources, NOW - 7 * DAY)).toContainEqual(['down', 'last-week'])
  })

  it('leaves out a rise while another store still sells at the old price', () => {
    expect(
      shown([
        listing('beaver', rise(4100, 5799, 3)),
        listing('beaver', { priceMinor: 4100, storeName: 'amazon' }),
      ]),
    ).toEqual([])
    // Sold out there, or dearer than before: the old price is gone.
    expect(
      shown([
        listing('beaver', rise(4100, 5799, 3)),
        listing('beaver', {
          priceMinor: 4100,
          storeName: 'amazon',
          result: 'out_of_stock',
        }),
        listing('beaver', { priceMinor: 4500, storeName: 'bladehq.com' }),
      ]),
    ).toEqual([['up', 'beaver']])
  })

  it('leaves out a drop or a restock another store undercuts', () => {
    expect(
      shown([
        listing('bear', drop(12000, 11000, 3)),
        listing('bear', { storeName: 'amazon' }),
        listing('hare', { result: 'restocked', restockedAt: ago(3) }),
        listing('hare', { storeName: 'amazon' }),
      ]),
    ).toEqual([])
  })

  it('shows a knife once and joins versions that moved together', () => {
    const raccoon = (id: string, to: number, hours: number, store: string) => {
      const source = listing(id, {
        ...rise(5000, to, hours),
        storeName: store,
      })
      source.knife.name = 'Raccoon'
      return source
    }
    const moves = recentMoves(
      [
        raccoon('a', 17800, 3, 'bladehq.com'),
        raccoon('b', 13500, 2, 'bladehq.com'),
        raccoon('b', 13500, 5, 'smkw.com'),
        raccoon('c', 13500, 4, 'amazon'),
      ],
      since,
    )
    expect(
      moves.map((move) => move.sources.map((source) => source.knife.id)),
    ).toEqual([['b', 'a'], ['c']])
    expect(moves[0].at).toBe(ago(2))
    expect(movesSummary(moves)).toBe('3 up, none down')
  })
})

describe('checks per day', () => {
  const count = 5
  it('marks whole days without a check, but not today or before the start', () => {
    const days = checksPerDay(
      [
        { day: '2026-12-30', checks: 4 },
        { day: '2026-12-30', checks: 6 },
      ],
      { today: '2027-01-02', firstDay: null, count },
    )
    expect(days).toEqual([
      { day: '2026-12-29', checks: 0, gap: false },
      { day: '2026-12-30', checks: 10, gap: false },
      { day: '2026-12-31', checks: 0, gap: true },
      { day: '2027-01-01', checks: 0, gap: true },
      { day: '2027-01-02', checks: 0, gap: false },
    ])
    expect(gapLabel(days)).toMatch(/Dec 31.+Jan 1/)
    expect(gapLabel(days.slice(0, 2))).toBeNull()
  })

  it('counts a long break since an older check', () => {
    const days = checksPerDay([{ day: '2027-01-02', checks: 3 }], {
      today: '2027-01-02',
      firstDay: '2026-12-10',
      count,
    })
    expect(days.map((day) => day.gap)).toEqual([true, true, true, true, false])
  })

  it('takes the day where the checks run', () => {
    expect(dayIn(Date.parse('2027-01-02T03:00:00Z'), 'America/New_York')).toBe(
      '2027-01-01',
    )
  })
})

describe('check status', () => {
  const queue = (overrides: Partial<StatusQueue> = {}): StatusQueue => ({
    enabled: true,
    backlog: 40,
    round: null,
    lanes: [],
    ...overrides,
  })
  const days = (...gaps: boolean[]): DayChecks[] =>
    gaps.map((gap, index) => ({ day: `d${index}`, checks: gap ? 0 : 5, gap }))
  const status = (overrides: Partial<Parameters<typeof checkStatus>[0]> = {}) =>
    checkStatus({
      sources: [
        listing('a'),
        listing('a', { lastCheckedAt: ago(70) }),
        listing('b', { lastCheckedAt: ago(70) }),
      ],
      queue: queue(),
      days: days(false, false, false, false),
      attention: 0,
      now: NOW,
      ...overrides,
    })

  it('counts knives with a store checked in the last day', () => {
    expect(status()).toEqual({ kind: 'running', done: 1, knives: 2 })
    expect(status({ queue: null }).kind).toBe('unknown')
  })

  it('says when checks are off, empty or all running', () => {
    expect(status({ queue: queue({ enabled: false }) }).kind).toBe('off')
    expect(
      status({
        sources: [],
        queue: queue({ scope: { kind: 'wishlist' } }),
      }),
    ).toMatchObject({ kind: 'nothing', scope: 'wishlist' })
    expect(
      status({ queue: queue({ round: { knives: 189, done: 12 } }) }),
    ).toEqual({ kind: 'all', done: 12, knives: 189 })
  })

  it('waits only when links are due and no store was asked for hours', () => {
    const sources = [listing('a', { lastCheckedAt: ago(9) })]
    const lane = { laneKey: 'smkw.com', last24h: { checks: 0 } }
    expect(status({ sources }).kind).toBe('waiting')
    expect(status({ sources, queue: queue({ backlog: 0 }) }).kind).toBe(
      'running',
    )
    expect(
      status({
        sources,
        queue: queue({ lanes: [{ ...lane, checking: true }] }),
      }).kind,
    ).toBe('running')
  })

  it('reports pages that need the user', () => {
    expect(status({ attention: 2 })).toMatchObject({
      kind: 'attention',
      pages: 2,
    })
  })

  it('catches up after days off until most knives are checked', () => {
    const afterGap = days(false, true, true, false)
    expect(status({ days: afterGap })).toMatchObject({
      kind: 'catching-up',
      daysOff: 2,
    })
    expect(status({ days: afterGap, sources: [listing('a')] }).kind).toBe(
      'running',
    )
    // An old gap no longer explains what is missing.
    expect(
      status({ days: days(true, true, false, false, false, false) }).kind,
    ).toBe('running')
  })
})
