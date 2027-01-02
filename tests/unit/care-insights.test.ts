import { describe, expect, it } from 'vitest'
import { buildCareTimeline } from '@/lib/care-insights'
import type { MaintenanceEvent, MaintenanceType } from '@/lib/data'

const now = new Date(2026, 10, 17, 12)
const daysAgo = (days: number) => {
  const date = new Date(now)
  date.setDate(date.getDate() - days)
  return date.toISOString()
}
let nextId = 1
function event(
  knifeId: string,
  type: MaintenanceType,
  days: number,
  extra: Partial<MaintenanceEvent> = {},
): MaintenanceEvent {
  return {
    id: nextId++,
    knifeId,
    type,
    occurredAt: daysAgo(days),
    notes: '',
    createdAt: daysAgo(days),
    ...extra,
  }
}

const events = [
  // Bone: sharpened 49 days past a 30-day interval.
  event('bone', 'sharpening', 79),
  // Porcupine: stropped recently, cleaned long ago, oiled 11 days ago.
  event('porcupine', 'sharpening', 20),
  event('porcupine', 'stropping', 14, { notes: 'change angle to 17' }),
  event('porcupine', 'sharpening', 14, {
    sharpeningDetails: { angle: '17' },
  }),
  event('porcupine', 'cleaning', 74),
  event('porcupine', 'lubrication', 11),
  event('porcupine', 'lubrication', 41),
  event('porcupine', 'lubrication', 71),
  event('porcupine', 'lubrication', 101),
  event('porcupine', 'disassembly', 74),
  // Begleiter: sharpened 14 days ago, the same day as Porcupine.
  event('begleiter', 'sharpening', 14),
]
describe('care insights', () => {
  it('groups entries into sessions per knife on a timeline', () => {
    const timeline = buildCareTimeline(events, now, 6)
    // The first entry is 101 days back (Aug 8), so the window opens on Aug 1.
    expect(timeline.startDay).toBe('2026-08-01')
    expect(timeline.months.map((month) => month.day)).toEqual([
      '2026-08-01',
      '2026-09-01',
      '2026-10-01',
      '2026-11-01',
    ])
    expect(timeline.months[0].position).toBe(0)

    // Most recently cared for first; Porcupine wins the tie on session count.
    expect(timeline.rows.map((row) => row.knifeId)).toEqual([
      'porcupine',
      'begleiter',
      'bone',
    ])
    const porcupine = timeline.rows[0]
    expect(porcupine.daysSince).toBe(11)
    // Sharpen + strop on one day is one session, with its note and angle.
    const sharpened = porcupine.sessions.find(
      (session) => session.day === timeline.rows[1].lastDay,
    )
    expect(sharpened).toMatchObject({
      kinds: ['sharpening'],
      types: ['sharpening', 'stropping'],
      notes: ['change angle to 17'],
      details: ['17°'],
    })
    expect(sharpened?.entries.map((entry) => entry.type).sort()).toEqual([
      'sharpening',
      'stropping',
    ])
    // Disassembly and cleaning on one day share a session.
    expect(
      porcupine.sessions.find(
        (session) =>
          session.types.length === 2 && session.kinds.includes('service'),
      ),
    ).toMatchObject({ kinds: ['cleaning', 'service'] })
    expect(porcupine.sessions).toHaveLength(7)
    expect(timeline.kindCounts).toEqual({
      sharpening: 4,
      cleaning: 1,
      lubrication: 4,
      service: 1,
      other: 0,
    })
  })

  it('keeps the timeline to the last few months but dates rows by their latest care', () => {
    const timeline = buildCareTimeline(
      [event('smolt', 'sharpening', 400), event('smolt', 'cleaning', 30)],
      now,
      6,
    )
    expect(timeline.startDay).toBe('2026-06-01')
    expect(timeline.rows).toHaveLength(1)
    expect(timeline.rows[0].sessions).toHaveLength(1)
    expect(timeline.rows[0].daysSince).toBe(30)
    expect(
      buildCareTimeline([event('old', 'sharpening', 400)], now, 6).rows,
    ).toEqual([])
  })
})
