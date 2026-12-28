import { useState, type KeyboardEvent } from 'react'
import { shiftCarryDay } from '@/lib/carry'

/** Days moved by each arrow key in a row of days. */
const ROW_STEPS = { ArrowLeft: -1, ArrowRight: 1 }

/**
 * Keyboard moves for a group of day buttons (`data-day`), of which one takes
 * the Tab key: arrows step between days, Home and End go to the ends. The
 * handler belongs on the element around the buttons.
 */
export function useDayCursor(
  start: string,
  end: string,
  initial = end,
  steps: Readonly<Record<string, number>> = ROW_STEPS,
) {
  const [cursor, setCursor] = useState(initial)
  const tabDay = cursor >= start && cursor <= end ? cursor : end

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    const next =
      event.key === 'Home'
        ? start
        : event.key === 'End'
          ? end
          : steps[event.key]
            ? shiftCarryDay(tabDay, steps[event.key])
            : null
    if (!next) return
    event.preventDefault()
    if (next < start || next > end) return
    setCursor(next)
    event.currentTarget
      .querySelector<HTMLButtonElement>(`[data-day="${next}"]`)
      ?.focus()
  }

  return { tabDay, setCursor, onKeyDown }
}
