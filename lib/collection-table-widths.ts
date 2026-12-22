/**
 * Column widths for the collection table. Saved widths are plain pixels, often
 * set on a smaller screen, so when every column has a fixed width the table
 * shares any leftover space between them in proportion.
 */

type TableColumn = { key: string; width: string }

/** Matches the row's grid in globals.css (`[data-modern-collection-table] tr`). */
const CHECKBOX_WIDTH = 28
const COLUMN_GAP = 8

/**
 * Flexible widths, here and in collection-columns.ts, stay at 1fr or more: a
 * lone 0.6fr column would fill only 60% of the free space.
 */
export const KNIFE_COLUMN: TableColumn = {
  key: 'knife',
  width: 'minmax(140px, 2.5fr)',
}

/** Row space taken by the checkbox column and the gaps between columns. */
function reservedWidth(columnCount: number) {
  return CHECKBOX_WIDTH + COLUMN_GAP * columnCount
}

/** A column's fixed width, or null when it already takes the leftover space. */
function fixedWidth(column: TableColumn, widths: Record<string, number>) {
  const saved = widths[column.key]
  if (saved) return saved
  if (column.width.includes('fr')) return null
  // '88px' or the upper bound of 'minmax(72px, 96px)'.
  return Number(column.width.match(/([\d.]+)px\)?$/)?.[1])
}

export function collectionTableTracks(
  columns: readonly TableColumn[],
  widths: Record<string, number>,
) {
  const fixed = columns.map((column) => fixedWidth(column, widths))
  const total = fixed.reduce<number>((sum, width) => sum + (width ?? 0), 0)
  const stretches = !fixed.includes(null)

  const tracks = columns.map((column, index) => {
    const width = fixed[index]
    const saved = widths[column.key]
    if (!stretches || width === null) return saved ? `${saved}px` : column.width
    const share = `max(${width}px, (100% - ${reservedWidth(columns.length)}px) * ${(width / total).toFixed(5)})`
    const minimum = saved ? null : column.width.match(/^minmax\(([^,]+),/)?.[1]
    return minimum ? `minmax(${minimum}, ${share})` : share
  })
  return [`${CHECKBOX_WIDTH}px`, ...tracks].join(' ')
}

/**
 * The width to save so a column shows at `displayed` pixels in a row
 * `rowWidth` wide. They differ only while the table stretches its columns.
 */
export function savedColumnWidth(
  key: string,
  displayed: number,
  rowWidth: number,
  columns: readonly TableColumn[],
  widths: Record<string, number>,
) {
  let others = 0
  for (const column of columns) {
    if (column.key === key) continue
    const width = fixedWidth(column, widths)
    if (width === null) return displayed
    others += width
  }
  const available = rowWidth - reservedWidth(columns.length)
  if (others === 0 || displayed + others >= available) return displayed
  return (displayed * others) / (available - displayed)
}
