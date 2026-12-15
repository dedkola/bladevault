import type { FocusEvent } from 'react'

/** Space kept beside the item, for its focus ring and a hint of the next one. */
const EDGE_GAP = 8

/**
 * `onFocus` for a row that scrolls sideways. Browsers leave an item that is
 * already partly visible where it is, so Tab can land on one that is cut off.
 * Keyboard focus only: moving the row under a mouse press would lose the click.
 *
 * Give the row `scroll-padding` where a fade or a pinned column covers its
 * edge; the item then stops clear of it.
 */
export function revealFocusedItem({
  currentTarget: row,
  target: item,
}: FocusEvent<HTMLElement>) {
  // Focus in a menu opened from the row bubbles up here through its portal.
  if (item === row || !row.contains(item)) return
  if (!item.matches(':focus-visible')) return

  const style = getComputedStyle(row)
  const snaps = (style.scrollSnapType || 'none') !== 'none'
  // A snapping row jumps a whole item, so it moves only for one that is cut.
  const gap = snaps ? 0 : EDGE_GAP
  const paddingLeft = parseFloat(style.scrollPaddingLeft) || 0
  const paddingRight = parseFloat(style.scrollPaddingRight) || 0
  const left = row.getBoundingClientRect().left + row.clientLeft
  const box = item.getBoundingClientRect()
  const before = box.left - left - Math.max(gap, paddingLeft)
  const after =
    box.right - (left + row.clientWidth - Math.max(gap, paddingRight))
  if (before >= 0 && after <= 0) return

  if (snaps) {
    // It settles with a child at its start and would undo any other position.
    const child = Array.from(row.children).find((el) => el.contains(item))
    if (child)
      row.scrollLeft += child.getBoundingClientRect().left - left - paddingLeft
    return
  }
  // An item wider than the row shows its start.
  row.scrollLeft += before < 0 ? before : Math.min(after, before)
}
