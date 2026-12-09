// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import { useState } from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import type { PriceMonitorScope } from '@/lib/settings-shared'

const knives = [
  { id: 'a', brand: 'Spyderco', name: 'Shaman', sold: false, specs: {} },
  { id: 'b', brand: 'Benchmade', name: 'Bugout', sold: false, specs: {} },
  { id: 'c', brand: 'Spyderco', name: 'Para 3', sold: true, specs: {} },
]
const wishlist = [{ knifeId: 'b' }, { knifeId: 'c' }, { knifeId: 'gone' }]

vi.mock('@/components/providers/knives-provider', () => ({
  useKnives: () => ({ knives }),
}))
vi.mock('@/components/providers/wishlist-provider', () => ({
  useWishlist: () => ({ items: wishlist }),
}))

const { MonitorScopeSettings } =
  await import('@/components/price-drops/monitor-scope-settings')

function Harness({
  initial,
  onChange,
}: {
  initial: PriceMonitorScope
  onChange: (scope: PriceMonitorScope) => void
}) {
  const [scope, setScope] = useState(initial)
  return (
    <MonitorScopeSettings
      scope={scope}
      onChange={(next) => {
        onChange(next)
        setScope(next)
      }}
    />
  )
}

afterEach(cleanup)

const WISHLIST: PriceMonitorScope = { kind: 'wishlist', knifeIds: [] }
const radio = (name: string) => screen.getByRole('radio', { name })
/** The knife count shown next to one choice. */
const countOf = (name: string) =>
  within(radio(name).parentElement as HTMLElement).getByText(/^\d+ knives?$/)

it('offers three choices and switches between them', async () => {
  const onChange = vi.fn()
  const user = userEvent.setup()
  render(<Harness initial={WISHLIST} onChange={onChange} />)
  expect(screen.getAllByRole('radio')).toHaveLength(3)
  expect(radio('Wishlist only')).toBeChecked()
  expect(countOf('Wishlist only')).toHaveTextContent('2 knives')
  // With nothing chosen yet, Wishlist + selected covers the Wishlist.
  expect(countOf('Wishlist + selected knives')).toHaveTextContent('2 knives')

  await user.click(radio('Everything, Wishlist first'))
  expect(onChange).toHaveBeenLastCalledWith({
    kind: 'everything',
    knifeIds: [],
  })
  expect(radio('Everything, Wishlist first')).toBeChecked()
})

it('asks for knives before it switches to an empty selection', async () => {
  const onChange = vi.fn()
  const user = userEvent.setup()
  render(<Harness initial={WISHLIST} onChange={onChange} />)
  await user.click(radio('Wishlist + selected knives'))
  expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(onChange).not.toHaveBeenCalled()
  expect(radio('Wishlist only')).toBeChecked()

  await user.click(radio('Wishlist + selected knives'))
  await user.type(screen.getByRole('textbox', { name: 'Search knives' }), 'spy')
  await user.click(screen.getByRole('button', { name: 'Select all shown' }))
  await user.click(screen.getByRole('button', { name: 'Apply' }))
  // Para 3 is on the Wishlist: always included, never stored.
  expect(onChange).toHaveBeenLastCalledWith({
    kind: 'selected',
    knifeIds: ['a'],
  })
  expect(radio('Wishlist + selected knives')).toBeChecked()

  // The selection is kept while another choice is on.
  await user.click(radio('Wishlist only'))
  await user.click(radio('Wishlist + selected knives'))
  expect(onChange).toHaveBeenLastCalledWith({
    kind: 'selected',
    knifeIds: ['a'],
  })
})

it('counts the Wishlist with the chosen knives and locks Wishlist rows', async () => {
  const onChange = vi.fn()
  const user = userEvent.setup()
  render(
    <Harness
      initial={{ kind: 'selected', knifeIds: ['a', 'b'] }}
      onChange={onChange}
    />,
  )
  // Wishlist b and c, plus a; b is not counted twice.
  expect(countOf('Wishlist + selected knives')).toHaveTextContent('3 knives')
  await user.click(screen.getByRole('button', { name: /Choose/ }))
  const dialog = screen.getByRole('dialog')
  const boxes = dialog.querySelectorAll('[data-on-wishlist] [role="checkbox"]')
  expect(boxes).toHaveLength(2)
  for (const box of boxes) {
    expect(box).toHaveAttribute('aria-disabled', 'true')
    expect(box).toBeChecked()
  }
  expect(screen.getByText('1 selected · 2 on Wishlist')).toBeVisible()

  // Bugout was chosen before it went on the Wishlist: it stays chosen, so
  // it is still monitored once bought.
  await user.click(screen.getByRole('button', { name: 'Apply' }))
  expect(onChange).toHaveBeenLastCalledWith({
    kind: 'selected',
    knifeIds: ['a', 'b'],
  })
})
