import { describe, expect, it } from 'vitest'
import {
  applySavedCare,
  careShelf,
  careStatusesOf,
  logCare,
  previewCare,
  readCareDetails,
  removeCare,
  saveCareDetails,
  undoCare,
  usualCareSets,
} from '@/lib/care-day'
import type { MaintenanceEvent, MaintenanceType } from '@/lib/data'
import { DEFAULT_MAINTENANCE_REMINDERS } from '@/lib/settings-shared'
import { createKnife } from '@/tests/fixtures/knife'

const now = new Date(2027, 0, 2, 15, 30)
const today = '2027-01-02'
let nextId = 1
function entry(
  knifeId: string,
  type: MaintenanceType,
  day: string,
  extra: Partial<MaintenanceEvent> = {},
): MaintenanceEvent {
  const occurredAt = new Date(`${day}T12:00:00`).toISOString()
  return {
    id: nextId++,
    knifeId,
    type,
    occurredAt,
    notes: '',
    createdAt: occurredAt,
    ...extra,
  }
}

describe('logging care for a day', () => {
  it('logs only what the day does not have yet', () => {
    const events = [
      entry('mini', 'sharpening', today),
      entry('mini', 'stropping', '2027-01-01'),
      entry('other', 'stropping', today),
    ]
    const { add, remove, update } = logCare(
      'mini',
      today,
      ['sharpening', 'stropping'],
      now,
    )(events)
    expect(add).toEqual([
      {
        knifeId: 'mini',
        type: 'stropping',
        occurredAt: now.toISOString(),
        notes: '',
      },
    ])
    expect([...remove, ...update]).toEqual([])
  })

  it('logs another day at its local midnight', () => {
    const { add } = logCare('mini', '2026-12-30', ['cleaning'], now)([])
    expect(add[0].occurredAt).toBe(new Date(2026, 11, 30).toISOString())
  })

  it('logs once when the same tap waits twice', () => {
    const tap = logCare('mini', today, ['sharpening', 'cleaning'], now)
    const shown = previewCare([], [tap, tap])
    expect(shown.map(({ type }) => type).sort()).toEqual([
      'cleaning',
      'sharpening',
    ])
    // A second tap takes back care that has not been saved yet.
    expect(
      previewCare([], [tap, removeCare('mini', today, ['cleaning'])]).map(
        ({ type }) => type,
      ),
    ).toEqual(['sharpening'])
  })

  it('removes one kind or the whole day, of that knife only', () => {
    const events = [
      entry('mini', 'sharpening', today),
      entry('mini', 'cleaning', today),
      entry('mini', 'cleaning', '2027-01-01'),
      entry('other', 'cleaning', today),
    ]
    const ids = (types?: MaintenanceType[]) =>
      removeCare('mini', today, types)(events).remove.map(({ id }) => id)
    expect(ids(['cleaning'])).toEqual([events[1].id])
    expect(ids()).toEqual([events[0].id, events[1].id])
  })

  it('undoes a change with everything the entries had', () => {
    const noted = entry('mini', 'sharpening', today, {
      notes: 'reprofiled',
      sharpeningDetails: { angle: '17', grit: '600' },
    })
    const edited = entry('mini', 'cleaning', today, { notes: 'after' })
    const added = entry('mini', 'stropping', today)
    const before = { ...edited, notes: 'before' }
    const undo = undoCare({
      added: [added],
      removed: [noted],
      updated: [{ before, after: edited }],
    })([added, edited])
    expect(undo.remove).toEqual([added])
    expect(undo.update).toEqual([before])
    expect(undo.add).toEqual([
      {
        knifeId: 'mini',
        type: 'sharpening',
        occurredAt: noted.occurredAt,
        notes: 'reprofiled',
        sharpeningDetails: { angle: '17', grit: '600' },
      },
    ])
  })

  it('puts saved changes into the log, newest first', () => {
    const old = entry('mini', 'cleaning', '2026-12-01')
    const gone = entry('mini', 'cleaning', '2026-12-20')
    const added = entry('mini', 'stropping', today)
    const noted = { ...old, notes: 'dry' }
    expect(
      applySavedCare([gone, old], {
        added: [added],
        removed: [gone],
        updated: [{ before: old, after: noted }],
      }),
    ).toEqual([added, noted])
  })
})

describe('details of a day', () => {
  const details = { angle: '17°', grit: '600', note: ' burr gone ' }

  it('keeps the angle and grit on the sharpening, and its other fields', () => {
    const cleaning = entry('mini', 'cleaning', today)
    const sharpening = entry('mini', 'sharpening', today, {
      sharpeningDetails: { system: 'KME', grit: '400' },
    })
    const change = saveCareDetails('mini', today, details, now)
    const { update, add } = change([cleaning, sharpening])
    expect(add).toEqual([])
    expect(update).toEqual([
      {
        ...sharpening,
        notes: 'burr gone',
        sharpeningDetails: { system: 'KME', angle: '17', grit: '600' },
      },
    ])
    expect(readCareDetails([cleaning, ...update])).toEqual({
      hasEdge: true,
      angle: '17',
      grit: '600',
      note: 'burr gone',
    })
    // Saving the same again changes nothing.
    expect(change([cleaning, ...update]).update).toEqual([])
  })

  it('changes a note where it is, and keeps a note without care', () => {
    const sharpening = entry('mini', 'sharpening', today)
    const cleaning = entry('mini', 'cleaning', today, { notes: 'sand' })
    const note = { angle: '', grit: '', note: 'sand in the pivot' }
    expect(
      saveCareDetails('mini', today, note, now)([sharpening, cleaning]).update,
    ).toEqual([{ ...cleaning, notes: 'sand in the pivot' }])
    expect(saveCareDetails('mini', today, note, now)([]).add).toEqual([
      {
        knifeId: 'mini',
        type: 'other',
        occurredAt: now.toISOString(),
        notes: 'sand in the pivot',
      },
    ])
  })
})

describe('what the picker offers', () => {
  it('finds the combinations of jobs done most', () => {
    const day = (knifeId: string, date: string, ...types: MaintenanceType[]) =>
      types.map((type) => entry(knifeId, type, date))
    const events = [
      ...day('a', '2026-12-01', 'stropping', 'sharpening'),
      ...day('b', '2026-12-01', 'sharpening', 'stropping', 'cleaning'),
      ...day('a', '2026-12-08', 'sharpening', 'stropping', 'cleaning'),
      ...day('a', '2026-12-15', 'sharpening', 'stropping', 'cleaning'),
      ...day('b', '2026-12-15', 'sharpening', 'stropping'),
      // Once is not usual, one job is no combination, and a part is not a job.
      ...day('c', '2026-12-15', 'cleaning', 'lubrication'),
      ...day('d', '2026-12-15', 'cleaning'),
      ...day('d', '2026-12-16', 'cleaning'),
      ...day('e', '2026-12-15', 'sharpening', 'stropping', 'part_replacement'),
    ]
    expect(usualCareSets(events)).toEqual([
      ['sharpening', 'stropping', 'cleaning'],
      ['sharpening', 'stropping'],
    ])
    expect(usualCareSets(events, 1)).toHaveLength(1)
  })

  it('offers carried knives first, then the ones due soonest', () => {
    const knives = ['idle', 'due', 'late', 'carried', 'daily', 'old'].map(
      (id) => createKnife({ id, name: id }),
    )
    knives.push(createKnife({ id: 'sold', sold: true }))
    const events = [
      entry('late', 'sharpening', '2026-08-01'),
      entry('due', 'sharpening', '2026-12-01'),
      entry('sold', 'sharpening', '2026-08-01'),
    ]
    const carry = (knifeId: string, ...days: string[]) =>
      days.map((day) => ({ knifeId, day }))
    const shelf = careShelf(knives, {
      carries: [
        ...carry('carried', '2026-12-20'),
        ...carry('daily', '2026-12-30', '2026-12-31'),
        ...carry('old', '2026-10-01'),
        ...carry('sold', '2026-12-31'),
      ],
      statuses: careStatusesOf(
        knives,
        events,
        {
          reminders: DEFAULT_MAINTENANCE_REMINDERS,
          overrides: {},
          deferrals: {},
        },
        today,
      ),
      events,
      day: today,
      limit: 5,
    })
    expect(shelf.map(({ id }) => id)).toEqual([
      'daily',
      'carried',
      'late',
      'due',
      'idle',
    ])
  })

  it('counts care logged later today as done', () => {
    const knife = createKnife({ id: 'mini' })
    const statuses = careStatusesOf(
      [knife],
      [
        entry('mini', 'sharpening', today, {
          occurredAt: new Date(2027, 0, 2, 23, 50).toISOString(),
        }),
      ],
      {
        reminders: DEFAULT_MAINTENANCE_REMINDERS,
        overrides: {},
        deferrals: {},
      },
      today,
    )
    expect(statuses.get('mini')).toMatchObject({
      level: 'ok',
      worst: { track: 'sharpening', daysSince: 0 },
    })
  })
})
