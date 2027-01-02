// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FeedbackToast } from '@/components/providers/feedback-toast'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

it('closes a plain message after a few seconds', async () => {
  const onClose = vi.fn()
  render(
    <FeedbackToast
      feedback={{ id: 1, message: 'Saved', tone: 'success' }}
      onClose={onClose}
    />,
  )
  await wait(3100)
  expect(onClose).not.toHaveBeenCalled()
  await wait(200)
  expect(onClose).toHaveBeenCalledOnce()
})

it('keeps Undo on screen while it is focused or hovered', async () => {
  const onClose = vi.fn()
  const onSelect = vi.fn()
  render(
    <FeedbackToast
      feedback={{
        id: 1,
        message: 'Logged sharpening',
        tone: 'success',
        action: { label: 'Undo', onSelect },
      }}
      onClose={onClose}
    />,
  )
  const undo = screen.getByRole('button', { name: 'Undo' })
  const toast = screen.getByRole('status')

  await wait(9000)
  act(() => undo.focus())
  await wait(20_000)
  fireEvent.mouseEnter(toast)
  act(() => undo.blur())
  await wait(20_000)
  expect(onClose).not.toHaveBeenCalled()

  fireEvent.mouseLeave(toast)
  await wait(9900)
  expect(onClose).not.toHaveBeenCalled()
  await wait(200)
  expect(onClose).toHaveBeenCalledOnce()

  fireEvent.click(undo)
  expect(onSelect).toHaveBeenCalledOnce()
})
