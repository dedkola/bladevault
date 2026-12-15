// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createPortal } from 'react-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { revealFocusedItem } from '@/lib/reveal-focused-item'

/** A 200px row at x=10, scrolled by `scrollLeft`, with one item inside it. */
function renderRow(
  scrollLeft: number,
  item: { left: number; width: number },
  keyboard = true,
) {
  render(
    <div data-testid="row" tabIndex={-1} onFocus={revealFocusedItem}>
      <button type="button">Pill</button>
    </div>,
  )
  const row = screen.getByTestId('row')
  const pill = screen.getByRole('button')
  Object.defineProperty(row, 'clientWidth', { value: 200 })
  row.scrollLeft = scrollLeft
  vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(10, 0, 200, 30),
  )
  vi.spyOn(pill, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(item.left, 0, item.width, 30),
  )
  vi.spyOn(pill, 'matches').mockReturnValue(keyboard)
  return { row, pill }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('revealFocusedItem', () => {
  it('scrolls an item cut off on the right into view, with room for its ring', () => {
    const { row, pill } = renderRow(50, { left: 170, width: 80 })
    fireEvent.focus(pill)
    expect(row.scrollLeft).toBe(50 + 48)
  })

  it('scrolls an item cut off on the left into view', () => {
    const { row, pill } = renderRow(50, { left: -20, width: 80 })
    fireEvent.focus(pill)
    expect(row.scrollLeft).toBe(50 - 38)
  })

  it('shows the start of an item wider than the row', () => {
    const { row, pill } = renderRow(50, { left: 60, width: 400 })
    fireEvent.focus(pill)
    expect(row.scrollLeft).toBe(50 + 42)
  })

  it('leaves the row alone when the item is fully visible', () => {
    const { row, pill } = renderRow(50, { left: 60, width: 80 })
    fireEvent.focus(pill)
    expect(row.scrollLeft).toBe(50)
  })

  it('does not move the row under a mouse press', () => {
    const { row, pill } = renderRow(50, { left: 170, width: 80 }, false)
    fireEvent.focus(pill)
    expect(row.scrollLeft).toBe(50)
  })

  it('keeps an item clear of a fade or pinned column', () => {
    const right = renderRow(50, { left: 120, width: 80 })
    right.row.style.scrollPaddingRight = '28px'
    fireEvent.focus(right.pill)
    expect(right.row.scrollLeft).toBe(50 + 18)
    cleanup()

    const left = renderRow(50, { left: 60, width: 80 })
    left.row.style.scrollPaddingLeft = '100px'
    fireEvent.focus(left.pill)
    expect(left.row.scrollLeft).toBe(50 - 50)
  })

  it('scrolls a snapping row to the start of the item', () => {
    const { row, pill } = renderRow(50, { left: 170, width: 80 })
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      scrollSnapType: 'x mandatory',
      scrollPaddingLeft: '16px',
      scrollPaddingRight: '16px',
    } as CSSStyleDeclaration)
    fireEvent.focus(pill)
    expect(row.scrollLeft).toBe(50 + 144)
  })

  it('leaves a snapping row alone when the item is fully visible', () => {
    const { row, pill } = renderRow(50, { left: 125, width: 80 })
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      scrollSnapType: 'x mandatory',
      scrollPaddingLeft: '0px',
      scrollPaddingRight: '0px',
    } as CSSStyleDeclaration)
    fireEvent.focus(pill)
    expect(row.scrollLeft).toBe(50)
  })

  it('ignores focus in a menu opened from the row', () => {
    render(
      <div data-testid="row" onFocus={revealFocusedItem}>
        {createPortal(<button type="button">Menu item</button>, document.body)}
      </div>,
    )
    const row = screen.getByTestId('row')
    const item = screen.getByRole('button')
    row.scrollLeft = 50
    vi.spyOn(item, 'matches').mockReturnValue(true)
    vi.spyOn(item, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(900, 0, 80, 30),
    )
    fireEvent.focus(item)
    expect(row.scrollLeft).toBe(50)
  })

  it('ignores focus on the row itself', () => {
    const { row } = renderRow(50, { left: 170, width: 80 })
    fireEvent.focus(row)
    expect(row.scrollLeft).toBe(50)
  })
})
