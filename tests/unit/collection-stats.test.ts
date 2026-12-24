import { describe, expect, it } from 'vitest'
import {
  collapseCategories,
  createCollectionStats,
  formatStatsMeasurement,
  filterKnivesByStatsPeriod,
  parseLengthToInches,
  parseLengthToMillimeters,
  parseWeightToOunces,
} from '@/lib/collection-stats'
import { formatActivityCounts } from '@/lib/activity-format'
import { createKnife } from '@/tests/fixtures/knife'

describe('collection statistics', () => {
  it('normalizes imperial, metric, and dual-unit measurements', () => {
    expect(parseLengthToInches('3.5 in')).toBeCloseTo(3.5)
    expect(parseLengthToInches('88.9 mm')).toBeCloseTo(3.5)
    expect(parseLengthToInches('8.18" / 207.7 mm')).toBeCloseTo(8.18)
    expect(parseLengthToMillimeters('0.12 in')).toBeCloseTo(3.048)
    expect(parseLengthToMillimeters('3 mm')).toBeCloseTo(3)
    expect(parseWeightToOunces('4.50 oz / 127.5 g')).toBeCloseTo(4.5)
    expect(parseWeightToOunces('100 g')).toBeCloseTo(3.5274, 3)
    expect(parseLengthToInches('unknown')).toBeUndefined()
    expect(parseWeightToOunces('')).toBeUndefined()
  })

  it.each([
    ['.090 inches', 2.286],
    ['.090"', 2.286],
    [',090 in', 2.286],
    ['-.090 in', -2.286],
    ['.5 mm', 0.5],
    ['.25 cm', 2.5],
    ['1/8 in', 3.175],
    ['3 1/2 in', 88.9],
    ['-3 1/2 in', -88.9],
  ])('interprets the complete length in %s', (value, millimeters) => {
    expect(parseLengthToMillimeters(value)).toBeCloseTo(millimeters)
    expect(parseLengthToInches(value)).toBeCloseTo(millimeters / 25.4)
  })

  it.each([
    ['.5 oz', 0.5],
    [',5 ounces', 0.5],
    ['.1 kg', 3.527396195],
    ['.5 lb', 8],
    ['.5 grams', 0.0176369809748],
    ['1/2 oz', 0.5],
    ['1 1/2 oz', 1.5],
  ])('interprets the complete weight in %s', (value, ounces) => {
    expect(parseWeightToOunces(value)).toBeCloseTo(ounces)
  })

  it.each(['1/0 in', '1..25 in', '1e3 in', '3 inventory'])(
    'does not turn unsupported length notation %s into a different number',
    (value) => {
      expect(parseLengthToInches(value)).toBeUndefined()
      expect(parseLengthToMillimeters(value)).toBeUndefined()
    },
  )

  it('bins a retailer thickness correctly without changing the source text', () => {
    const knife = createKnife({
      specs: { ...createKnife().specs, bladeThickness: '.090 inches' },
    })
    const measurement = createCollectionStats([knife], 'all').measurements
      .bladeThickness

    expect(measurement.min).toBeCloseTo(2.286)
    expect(measurement.max).toBeCloseTo(2.286)
    expect(measurement.bins.find(({ count }) => count === 1)?.label).toBe(
      '2.25–2.5 mm',
    )
    expect(knife.specs.bladeThickness).toBe('.090 inches')
  })

  it('converts insight values and bin labels without changing drilldown membership', () => {
    const knives = ['76.2 mm', '3.25 in', '3.5 in'].map((bladeLength, index) =>
      createKnife({
        id: `units-${index}`,
        specs: { ...createKnife().specs, bladeLength },
      }),
    )
    const imperial = createCollectionStats(
      knives,
      'all',
      undefined,
      undefined,
      'in',
    )
    const metric = createCollectionStats(
      knives,
      'all',
      undefined,
      undefined,
      'mm',
    )
    const both = createCollectionStats(
      knives,
      'all',
      undefined,
      undefined,
      'both',
    )
    for (const key of [
      'bladeLength',
      'overallLength',
      'bladeThickness',
    ] as const) {
      expect(imperial.measurements[key].unit).toBe('in')
      expect(metric.measurements[key].unit).toBe('mm')
      expect(metric.measurements[key].median).toBeCloseTo(
        imperial.measurements[key].median! * 25.4,
      )
      expect(
        metric.measurements[key].bins.map(({ knifeIds }) => knifeIds),
      ).toEqual(imperial.measurements[key].bins.map(({ knifeIds }) => knifeIds))
      expect(
        both.measurements[key].bins.map(({ knifeIds }) => knifeIds),
      ).toEqual(metric.measurements[key].bins.map(({ knifeIds }) => knifeIds))
      expect(
        both.measurements[key].bins.every(
          ({ label }) =>
            label.includes('mm') &&
            label.includes(' / ') &&
            label.includes('in'),
        ),
      ).toBe(true)
    }
    expect(metric.measurements.bladeLength.bins).toContainEqual(
      expect.objectContaining({
        label: '76.2–82.55 mm',
        knifeIds: ['units-0'],
      }),
    )
    expect(
      formatStatsMeasurement(
        both.measurements.bladeLength.median,
        both.measurements.bladeLength,
      ),
    ).toBe('82.55 mm / 3.25 in')
    expect(
      formatStatsMeasurement(
        imperial.measurements.bladeThickness.median,
        imperial.measurements.bladeThickness,
      ),
    ).toBe('0.09 in')
    expect(metric.measurements.weight.unit).toBe('g')
    expect(metric.measurements.weight.median).toBeCloseTo(52.44661778125)
    expect(imperial.measurements.weight.unit).toBe('oz')
    expect(imperial.measurements.weight.median).toBe(1.85)
    expect(
      formatStatsMeasurement(undefined, metric.measurements.bladeLength),
    ).toBe('—')
  })

  it('uses the stated measurement in the selected unit when retailer pairs are rounded', () => {
    const knives = [
      createKnife({
        specs: {
          ...createKnife().specs,
          bladeLength: '3.25 in / 82.5 mm',
          bladeThickness: '0.09 in / 2.2 mm',
        },
      }),
    ]
    const imperial = createCollectionStats(
      knives,
      'all',
      undefined,
      undefined,
      'in',
    ).measurements
    const metric = createCollectionStats(
      knives,
      'all',
      undefined,
      undefined,
      'mm',
    ).measurements
    const both = createCollectionStats(
      knives,
      'all',
      undefined,
      undefined,
      'both',
    ).measurements
    expect(imperial.bladeLength.median).toBe(3.25)
    expect(metric.bladeLength.median).toBe(82.5)
    expect(both.bladeLength.median).toBe(82.5)
    expect(metric.bladeThickness.median).toBe(2.2)
    expect(imperial.bladeThickness.median).toBe(0.09)
    expect(imperial.bladeLength.bins.find(({ count }) => count)?.label).toBe(
      '3.25–3.5″',
    )
    expect(metric.bladeLength.bins.find(({ count }) => count)?.label).toBe(
      '76.2–82.55 mm',
    )
    expect(both.bladeLength.bins.find(({ count }) => count)?.label).toBe(
      '76.2–82.55 mm / 3–3.25 in',
    )
    expect(
      formatStatsMeasurement(metric.bladeLength.median, metric.bladeLength),
    ).toBe('82.5 mm')
    expect(knives[0].specs.bladeLength).toBe('3.25 in / 82.5 mm')
  })

  it('uses grams, ounces, or both for weight summaries and correctly bounded drilldowns', () => {
    const knives = [
      createKnife({
        specs: { ...createKnife().specs, weight: '3 oz / 85 g' },
      }),
    ]
    const legacy = createCollectionStats(knives, 'all').measurements.weight
    const imperial = createCollectionStats(
      knives,
      'all',
      undefined,
      undefined,
      'in',
    ).measurements.weight
    const metric = createCollectionStats(
      knives,
      'all',
      undefined,
      undefined,
      'mm',
    ).measurements.weight
    const both = createCollectionStats(
      knives,
      'all',
      undefined,
      undefined,
      'both',
    ).measurements.weight
    expect(legacy.unit).toBe('oz')
    expect(legacy.median).toBe(3)
    expect(imperial.unit).toBe('oz')
    expect(imperial.median).toBe(3)
    expect(metric.unit).toBe('g')
    expect(metric.median).toBe(85)
    expect(metric.bins.find(({ count }) => count)).toMatchObject({
      label: '70.8738–85.0486 g',
      knifeIds: [knives[0].id],
    })
    expect(imperial.bins.find(({ count }) => count)?.label).toBe('3.0–3.5 oz')
    expect(both.unit).toBe('g')
    expect(both.median).toBe(85)
    expect(both.bins.find(({ count }) => count)).toMatchObject({
      label: '70.8738–85.0486 g / 2.5–3 oz',
      knifeIds: [knives[0].id],
    })
    expect(formatStatsMeasurement(metric.median, metric)).toBe('85 g')
    expect(formatStatsMeasurement(imperial.median, imperial)).toBe('3 oz')
    expect(formatStatsMeasurement(both.median, both)).toMatch(/^85 g \/ .* oz$/)
    expect(knives[0].specs.weight).toBe('3 oz / 85 g')
  })

  it('filters entries by the selected addition period', () => {
    const knives = [
      createKnife({ id: 'old', addedAt: '2024-10-01T12:00:00.000Z' }),
      createKnife({ id: 'recent', addedAt: '2026-05-01T12:00:00.000Z' }),
    ]
    const now = new Date('2026-08-12T12:00:00.000Z')

    expect(filterKnivesByStatsPeriod(knives, 'all', now)).toHaveLength(2)
    expect(
      filterKnivesByStatsPeriod(knives, 'year', now).map(({ id }) => id),
    ).toEqual(['recent'])
    expect(
      filterKnivesByStatsPeriod(knives, 'twelve-months', now).map(
        ({ id }) => id,
      ),
    ).toEqual(['recent'])
  })

  it('aggregates categories, distributions, completeness, and activity', () => {
    // Activity is bucketed by local calendar day, so build the fixture times in
    // local time: the day keys then match in every time zone.
    const at = (month: number, day: number, hour: number) =>
      new Date(2026, month - 1, day, hour).toISOString()
    const knives = [
      createKnife({
        id: 'one',
        brand: 'Benchmade',
        addedAt: at(8, 10, 12),
        pinned: true,
      }),
      createKnife({
        id: 'two',
        brand: 'benchmade',
        bladeStyle: 'Tanto',
        handleMaterial: '',
        addedAt: at(8, 10, 18),
        specs: {
          ...createKnife().specs,
          bladeLength: '88.9 mm',
          bladeThickness: '',
          weight: '100 g',
          bladeMaterial: 'M390',
          designer: 'Mel Pardue',
        },
      }),
      createKnife({
        id: 'three',
        brand: 'Spyderco',
        addedAt: at(6, 1, 12),
        specs: {
          ...createKnife().specs,
          bladeLength: '',
          bladeMaterial: 'M390',
        },
      }),
    ]

    const stats = createCollectionStats(
      knives,
      'all',
      new Date(2026, 7, 12, 12),
      [
        {
          knifeId: 'one',
          type: 'created',
          occurredAt: at(8, 10, 12),
        },
        {
          knifeId: 'two',
          type: 'created',
          occurredAt: at(8, 10, 18),
        },
        {
          knifeId: 'three',
          type: 'created',
          occurredAt: at(6, 1, 12),
        },
        {
          knifeId: 'one',
          type: 'updated',
          occurredAt: at(8, 11, 12),
        },
        {
          knifeId: 'one',
          type: 'updated',
          occurredAt: at(8, 11, 18),
        },
        {
          knifeId: 'two',
          type: 'updated',
          occurredAt: at(8, 11, 20),
        },
        {
          knifeId: 'one',
          type: 'maintained',
          occurredAt: at(8, 12, 8),
        },
      ],
    )

    expect(stats.total).toBe(3)
    expect(stats.pinnedCount).toBe(1)
    expect(stats.categories.brand[0]).toMatchObject({
      name: 'Benchmade',
      count: 2,
      percent: 67,
    })
    expect(stats.categories.bladeMaterial[0]).toMatchObject({
      name: 'M390',
      count: 2,
    })
    expect(stats.measurements.bladeLength.knownCount).toBe(2)
    expect(stats.measurements.bladeLength.median).toBeCloseTo(3.37, 1)
    expect(stats.measurements.weight.knownCount).toBe(3)
    expect(stats.completeness).toBeLessThan(100)
    expect(stats.missingFields.map(({ label }) => label)).toEqual(
      expect.arrayContaining(['Blade thickness', 'Handle material']),
    )
    expect(stats.activeDays).toBe(4)
    expect(stats.additionsInActivityRange).toBe(3)
    expect(stats.editsInActivityRange).toBe(2)
    expect(stats.maintainedKnivesInActivityRange).toBe(1)
    expect(stats.activity).toHaveLength(51 * 7 + 3)
    expect(stats.activity.at(-1)?.dateKey).toBe('2026-08-12')
    expect(
      stats.activity.find(({ dateKey }) => dateKey === '2026-08-10'),
    ).toMatchObject({
      count: 2,
      addedCount: 2,
      editedCount: 0,
      maintainedCount: 0,
      knifeIds: ['one', 'two'],
      addedKnifeIds: ['one', 'two'],
      editedKnifeIds: [],
      maintainedKnifeIds: [],
    })
    expect(
      stats.activity.find(({ dateKey }) => dateKey === '2026-08-11'),
    ).toMatchObject({
      count: 2,
      addedCount: 0,
      editedCount: 2,
      maintainedCount: 0,
      knifeIds: ['one', 'two'],
      addedKnifeIds: [],
      editedKnifeIds: ['one', 'two'],
      maintainedKnifeIds: [],
    })
    expect(
      stats.activity.find(({ dateKey }) => dateKey === '2026-08-12'),
    ).toMatchObject({
      count: 1,
      maintainedCount: 1,
      knifeIds: ['one'],
      maintainedKnifeIds: ['one'],
    })
  })

  it('counts removed knives on the day they were deleted', () => {
    const now = new Date(2026, 7, 12, 12)
    const removal = (id: number, date: Date) => ({
      id,
      knifeId: `knife-${id}`,
      name: `Knife ${id}`,
      brand: 'REMETTE',
      occurredAt: date.toISOString(),
      activity: [
        {
          type: 'created' as const,
          occurredAt: new Date(2026, 7, 10, 9).toISOString(),
        },
      ],
    })
    const stats = createCollectionStats([], 'all', now, [], undefined, [
      removal(1, new Date(2026, 7, 11, 9)),
      removal(2, new Date(2026, 7, 11, 21)),
      removal(3, new Date(2024, 7, 11, 9)),
    ])
    expect(stats.removalsInActivityRange).toBe(2)
    expect(stats.activeDays).toBe(2)
    // What happened before a knife was deleted stays on its own day.
    expect(stats.additionsInActivityRange).toBe(3)
    expect(
      stats.activity.find(({ dateKey }) => dateKey === '2026-08-10'),
    ).toMatchObject({
      count: 3,
      addedCount: 3,
      sinceRemoved: { added: [{ id: 1 }, { id: 2 }, { id: 3 }], edited: [] },
      knifeIds: [],
    })
    expect(
      stats.activity.find(({ dateKey }) => dateKey === '2026-08-11'),
    ).toMatchObject({
      count: 2,
      removedCount: 2,
      removals: [{ id: 1 }, { id: 2 }],
      knifeIds: [],
    })
    expect(formatActivityCounts(1, 0, 0, 2)).toBe(
      '1 knife added · 2 knives removed',
    )
  })

  it('uses ten fine-grained measurement bins around common blade lengths', () => {
    const bladeLengths = [
      '2.99 in',
      '3.0 in',
      '3.12 in',
      '3.24 in',
      '3.25 in',
      '3.49 in',
      '3.5 in',
    ]
    const knives = bladeLengths.map((bladeLength, index) =>
      createKnife({
        id: `blade-${index}`,
        specs: { ...createKnife().specs, bladeLength },
      }),
    )

    const measurements = createCollectionStats(knives, 'all').measurements
    const measurement = measurements.bladeLength

    expect(Object.values(measurements).map(({ bins }) => bins.length)).toEqual([
      10, 10, 10, 10,
    ])
    expect(measurement.bins).toHaveLength(10)
    expect(measurement.bins).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: '2.75–3.0″', count: 1 }),
        expect.objectContaining({ label: '3.0–3.25″', count: 3 }),
        expect.objectContaining({ label: '3.25–3.5″', count: 2 }),
        expect.objectContaining({ label: '3.5–3.75″', count: 1 }),
      ]),
    )
  })

  it('collapses long category lists into an Other group', () => {
    const categories = ['A', 'B', 'C', 'D', 'E', 'F'].map((name, index) => ({
      name,
      count: 6 - index,
      percent: 0,
      knifeIds: [`${index}`],
    }))

    expect(collapseCategories(categories, 5).map(({ name }) => name)).toEqual([
      'A',
      'B',
      'C',
      'D',
      'Other',
    ])
    expect(collapseCategories(categories, 5).at(-1)?.knifeIds).toEqual([
      '4',
      '5',
    ])
  })

  it('keeps collapsed percentages relative to the whole collection', () => {
    const collapsed = collapseCategories(
      [
        { name: 'A', count: 4, percent: 40, knifeIds: ['1', '2', '3', '4'] },
        { name: 'B', count: 2, percent: 20, knifeIds: ['5', '6'] },
        { name: 'C', count: 1, percent: 10, knifeIds: ['7'] },
      ],
      2,
      10,
    )

    expect(collapsed[1]).toMatchObject({ name: 'Other', count: 3, percent: 30 })
  })
})
