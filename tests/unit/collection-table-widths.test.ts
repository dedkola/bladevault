import { describe, expect, it } from 'vitest'
import {
  KNIFE_COLUMN,
  collectionTableTracks,
  savedColumnWidth,
} from '@/lib/collection-table-widths'
import { getCollectionColumns } from '@/lib/collection-columns'

const status = { key: 'status', width: 'minmax(72px, 96px)' }
const weight = { key: 'weight', width: '88px' }
const columns = [KNIFE_COLUMN, status, weight]

/** Shown width of a stretched column: its share of the row, at least its own. */
function shownWidth(track: string, rowWidth: number) {
  const [, width, reserved, share] = track
    .match(/max\((.+?)px, \(100% - (.+?)px\) \* (.+?)\)/)!
    .map(Number)
  return Math.max(width, (rowWidth - reserved) * share)
}

describe('collectionTableTracks', () => {
  it('keeps the default widths while the knife column is flexible', () => {
    expect(collectionTableTracks(columns, {})).toBe(
      '28px minmax(140px, 2.5fr) minmax(72px, 96px) 88px',
    )
    expect(collectionTableTracks(columns, { status: 120 })).toBe(
      '28px minmax(140px, 2.5fr) 120px 88px',
    )
  })

  it('lets any single flexible column fill the free space', () => {
    for (const { width } of [KNIFE_COLUMN, ...getCollectionColumns([])]) {
      const flex = width.match(/([\d.]+)fr/)?.[1]
      if (flex) expect(Number(flex)).toBeGreaterThanOrEqual(1)
    }
  })

  it('shares the free space in proportion once every column is fixed', () => {
    const tracks = collectionTableTracks(columns, { knife: 400, status: 112 })

    expect(tracks).toBe(
      '28px max(400px, (100% - 52px) * 0.66667)' +
        ' max(112px, (100% - 52px) * 0.18667)' +
        ' max(88px, (100% - 52px) * 0.14667)',
    )
  })

  it('lets an unsaved column still shrink to its minimum', () => {
    expect(collectionTableTracks(columns, { knife: 400 })).toContain(
      'minmax(72px, max(96px, (100% - 52px) * 0.16438))',
    )
  })
})

describe('savedColumnWidth', () => {
  it('saves the shown width while the knife column is flexible', () => {
    expect(savedColumnWidth('status', 150, 2000, columns, {})).toBe(150)
  })

  it('saves the shown width when the columns fill the row', () => {
    const widths = { knife: 400, status: 112 }
    expect(savedColumnWidth('status', 500, 900, columns, widths)).toBe(500)
  })

  it('saves a width that shows the column where it was dragged', () => {
    const widths = { knife: 400, status: 112 }
    const saved = savedColumnWidth('status', 500, 2052, columns, widths)
    const track = collectionTableTracks([status, KNIFE_COLUMN, weight], {
      ...widths,
      status: saved,
    }).slice('28px '.length)

    expect(saved).toBeLessThan(500)
    expect(shownWidth(track, 2052)).toBeCloseTo(500, 0)
  })
})
