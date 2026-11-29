// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import { useState } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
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

it('offers three choices and switches between them', async () => {
  const onChange = vi.fn()
  const user = userEvent.setup()
  render(<Harness initial={WISHLIST} onChange={onChange} />)
  expect(screen.getAllByRole('radio')).toHaveLength(3)
  expect(radio('Wishlist only')).toBeChecked()
  expect(screen.getByText('2 knives')).toBeVisible()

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
  await user.click(radio('Selected knives'))
  expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(onChange).not.toHaveBeenCalled()
  expect(radio('Wishlist only')).toBeChecked()

  await user.click(radio('Selected knives'))
  await user.type(screen.getByRole('textbox', { name: 'Search knives' }), 'spy')
  await user.click(screen.getByRole('button', { name: 'Select all shown' }))
  await user.click(screen.getByRole('button', { name: 'Apply' }))
  expect(onChange).toHaveBeenLastCalledWith({
    kind: 'selected',
    knifeIds: ['c', 'a'],
  })
  expect(radio('Selected knives')).toBeChecked()

  // The selection is kept while another choice is on.
  await user.click(radio('Wishlist only'))
  await user.click(radio('Selected knives'))
  expect(onChange).toHaveBeenLastCalledWith({
    kind: 'selected',
    knifeIds: ['c', 'a'],
  })
})
