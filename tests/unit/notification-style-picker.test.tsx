// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { NotificationStylePicker } from '@/components/notification-style-picker'

afterEach(cleanup)

it('shows the current choice and turns pop-ups off', async () => {
  const onChange = vi.fn()
  render(<NotificationStylePicker popupsEnabled onChange={onChange} />)
  const popup = screen.getByRole('radio', { name: /Inbox \+ pop-up/ })
  expect(popup).toBeChecked()
  await userEvent.click(popup)
  expect(onChange).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('radio', { name: /Inbox only/ }))
  expect(onChange).toHaveBeenCalledExactlyOnceWith(false)
})

it('switches with the arrow keys and moves focus along', async () => {
  const onChange = vi.fn()
  render(<NotificationStylePicker popupsEnabled={false} onChange={onChange} />)
  await userEvent.tab()
  expect(screen.getByRole('radio', { name: /Inbox only/ })).toHaveFocus()
  await userEvent.keyboard('{ArrowRight}')
  expect(onChange).toHaveBeenCalledExactlyOnceWith(true)
  expect(screen.getByRole('radio', { name: /Inbox \+ pop-up/ })).toHaveFocus()
})
