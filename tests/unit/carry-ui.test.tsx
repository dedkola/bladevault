// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CarriedDetail, CarryActions } from '@/components/carry/carry-actions'
import { CarryLog } from '@/components/carry/carry-log'
import { CarryProvider } from '@/components/providers/carry-provider'
import { StudioSpotlight } from '@/components/studio-spotlight'
import type { CarryEntry } from '@/lib/carry'
import { createKnife } from '@/tests/fixtures/knife'

const bugout = createKnife()
const mini = createKnife({ id: 'mini', name: 'Mini', brand: 'Kizer' })
const sold = createKnife({ id: 'sold', name: 'Sold one', sold: true })
const planned = createKnife({ id: 'plan', name: 'Plan', wishlistOnly: true })

const mocks = vi.hoisted(() => ({
  showFeedback: vi.fn(),
  scheduleVaultBackup: vi.fn(),
}))
const ownedKnives = [bugout, mini, sold]
vi.mock('@/components/providers/knives-provider', () => ({
  useKnives: () => ({ ownedKnives, collectionCurrency: 'USD', ...mocks }),
}))

let stored: CarryEntry[]
let failSaves: boolean

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 22, 12) })
  stored = []
  failSaves = false
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== 'POST') return Response.json({ entries: stored })
      if (failSaves)
        return Response.json({ error: 'Vault is busy' }, { status: 409 })
      return Response.json(JSON.parse(String(init.body)))
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  window.localStorage.clear()
})

function posted() {
  return vi
    .mocked(fetch)
    .mock.calls.flatMap(([, init]) =>
      init?.method === 'POST' ? [JSON.parse(String(init.body))] : [],
    )
}

async function carryButton(name = 'Carry today') {
  const button = await screen.findByRole('button', { name })
  await waitFor(() => expect(button).toBeEnabled())
  return button
}

describe('Carry today on the knife page', () => {
  it('logs today with one tap and undoes it with the next', async () => {
    const user = userEvent.setup()
    render(
      <CarryProvider>
        <CarryActions knife={bugout} />
        <CarriedDetail knife={bugout}>
          {(value) => <p data-testid="carried">{value}</p>}
        </CarriedDetail>
      </CarryProvider>,
    )
    await user.click(await carryButton())
    const active = await carryButton('Carrying today')
    expect(active).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('carried')).toHaveTextContent('1× · today')
    expect(mocks.scheduleVaultBackup).toHaveBeenCalledTimes(1)

    await user.click(active)
    await carryButton()
    expect(posted()).toEqual([
      { knifeId: bugout.id, day: '2026-12-22', carried: true },
      { knifeId: bugout.id, day: '2026-12-22', carried: false },
    ])
  })

  it('adds and removes past days from the calendar, but no future day', async () => {
    const user = userEvent.setup()
    stored = [{ knifeId: bugout.id, day: '2026-12-20' }]
    render(
      <CarryProvider>
        <CarryActions knife={bugout} />
      </CarryProvider>,
    )
    await carryButton()
    await user.click(screen.getByRole('button', { name: 'Choose another day' }))
    const dialog = await screen.findByRole('dialog', { name: 'Carry days' })
    const day = (name: RegExp) => within(dialog).getByRole('button', { name })
    expect(day(/December 23/)).toBeDisabled()
    // Two quick picks are both saved, in order.
    await user.click(day(/December 18/))
    await user.click(day(/December 20/))
    await waitFor(() =>
      expect(posted()).toEqual([
        { knifeId: bugout.id, day: '2026-12-18', carried: true },
        { knifeId: bugout.id, day: '2026-12-20', carried: false },
      ]),
    )
    // A quick second tap on the same day undoes the first.
    act(() => {
      day(/December 15/).click()
      day(/December 15/).click()
    })
    await waitFor(() =>
      expect(posted().slice(2)).toEqual([
        { knifeId: bugout.id, day: '2026-12-15', carried: true },
        { knifeId: bugout.id, day: '2026-12-15', carried: false },
      ]),
    )
  })

  it('shows a carry logged on another device when the window returns', async () => {
    render(
      <CarryProvider>
        <CarryActions knife={bugout} />
      </CarryProvider>,
    )
    await carryButton()
    stored = [{ knifeId: bugout.id, day: '2026-12-22' }]
    act(() => {
      window.dispatchEvent(new Event('focus'))
    })
    await carryButton('Carrying today')
  })

  it('keeps the old state and says why when saving fails', async () => {
    const user = userEvent.setup()
    failSaves = true
    render(
      <CarryProvider>
        <CarryActions knife={bugout} />
      </CarryProvider>,
    )
    await user.click(await carryButton())
    await waitFor(() =>
      expect(mocks.showFeedback).toHaveBeenCalledWith('Vault is busy', 'error'),
    )
    expect(await carryButton()).toHaveAttribute('aria-pressed', 'false')
    expect(mocks.scheduleVaultBackup).not.toHaveBeenCalled()
  })

  it('is not offered for sold or planned knives', async () => {
    render(
      <CarryProvider>
        <CarryActions knife={sold} />
        <CarryActions knife={planned} />
        <CarryActions knife={bugout} />
      </CarryProvider>,
    )
    await carryButton()
    expect(screen.getAllByRole('group', { name: 'Carry log' })).toHaveLength(1)
  })
})

describe('Carry today in Studio', () => {
  it('logs the knife of the day', async () => {
    const user = userEvent.setup()
    render(
      <CarryProvider>
        <StudioSpotlight knives={[mini]} onQuickLook={vi.fn()} />
      </CarryProvider>,
    )
    await user.click(await carryButton())
    await carryButton('Carrying today')
    expect(posted()).toEqual([
      { knifeId: 'mini', day: '2026-12-22', carried: true },
    ])
  })
})

describe('Carry log on Insights', () => {
  const show = () =>
    render(
      <CarryProvider>
        <CarryLog />
      </CarryProvider>,
    )

  it('explains how to start while nothing is logged', async () => {
    show()
    expect(await screen.findByText(/No carries logged yet/)).toBeVisible()
  })

  it('shows who was carried on a day and switches rankings', async () => {
    const user = userEvent.setup()
    stored = [
      { knifeId: 'mini', day: '2026-09-01' },
      { knifeId: bugout.id, day: '2026-12-20' },
      { knifeId: bugout.id, day: '2026-12-21' },
      { knifeId: 'sold', day: '2026-12-21' },
    ]
    show()
    await user.click(
      await screen.findByRole('button', { name: /December 21: Benchmade/ }),
    )
    expect(screen.getByRole('link', { name: 'Benchmade Bugout' })).toBeVisible()
    await user.keyboard('{ArrowLeft}')
    const previous = screen.getByRole('button', { name: /December 20/ })
    await waitFor(() => expect(previous).toHaveFocus())
    expect(previous).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'Cost per carry' }))
    const costs = within(screen.getByRole('list')).getAllByRole('listitem')
    expect(costs[0]).toHaveTextContent('Bugout')
    expect(costs[0]).toHaveTextContent('$90.00')
    expect(costs[0]).toHaveTextContent('$180.00 ÷ 2')

    await user.click(screen.getByRole('button', { name: 'Resting' }))
    expect(screen.getByRole('list')).toHaveTextContent('112 days')
  })

  it('reports a log that could not be loaded', async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json({ error: 'No' }, { status: 500 }),
    )
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not be loaded',
    )
  })
})
