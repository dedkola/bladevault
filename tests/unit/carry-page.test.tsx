// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CarryNavCount } from '@/components/carry/carry-nav-count'
import { CarryPage } from '@/components/carry/carry-page'
import { CarryProvider } from '@/components/providers/carry-provider'
import type { CarryEntry } from '@/lib/carry'
import type { SystemMessage } from '@/lib/system-messages'
import { createKnife } from '@/tests/fixtures/knife'

const bugout = createKnife()
const mini = createKnife({ id: 'mini', name: 'Mini', brand: 'Kizer' })
const sold = createKnife({ id: 'sold', name: 'Sold one', sold: true })

const mocks = vi.hoisted(() => ({
  showFeedback: vi.fn(),
  scheduleVaultBackup: vi.fn(),
  systemMessages: [] as unknown[],
}))
const ownedKnives = [bugout, mini, sold]
vi.mock('@/components/providers/knives-provider', () => ({
  useKnives: () => ({ ownedKnives, isLoading: false, ...mocks }),
}))
vi.mock('@/components/providers/care-inbox-provider', () => ({
  useCareInbox: () => ({ systemMessages: mocks.systemMessages }),
}))

let stored: CarryEntry[]
const log = (knifeId: string, ...days: number[]) =>
  days.map((day) => ({
    knifeId,
    day: `2026-12-${String(day).padStart(2, '0')}`,
  }))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 22, 12) })
  stored = []
  mocks.systemMessages = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/maintenance/events')
        return Response.json({ events: [] })
      if (init?.method !== 'POST') return Response.json({ entries: stored })
      return Response.json(JSON.parse(String(init.body)))
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const posted = () =>
  vi
    .mocked(fetch)
    .mock.calls.flatMap(([, init]) =>
      init?.method === 'POST' ? [JSON.parse(String(init.body))] : [],
    )

async function show() {
  const user = userEvent.setup()
  render(
    <CarryProvider>
      <CarryNavCount active={false} />
      <CarryPage />
    </CarryProvider>,
  )
  await screen.findByRole('region', { name: 'Knives of the day' })
  return user
}
const pocket = () =>
  within(screen.getByRole('list', { name: 'Carried' })).getAllByRole('listitem')

describe('Carry page', () => {
  it('replaces the pulsing placeholder instead of reusing its elements', async () => {
    render(
      <CarryProvider>
        <CarryPage />
      </CarryProvider>,
    )
    // Safari keeps a removed animation running on an element that stays.
    const pulsing = screen
      .getByRole('status', { name: 'Loading the carry log' })
      .querySelector('.animate-pulse')
    expect(pulsing).toBeInTheDocument()
    await screen.findByRole('region', { name: 'Knives of the day' })
    expect(pulsing).not.toBeInTheDocument()
  })

  it('shows every knife of the day and takes one off again', async () => {
    stored = [...log(bugout.id, 20, 21, 22), ...log('mini', 19, 22)]
    const user = await show()
    expect(
      screen.getByRole('heading', { name: 'Today, December 22' }),
    ).toBeVisible()
    expect(pocket().map((item) => item.textContent)).toEqual([
      'BugoutBenchmade · 3 days in a row',
      'MiniKizer · last carried Dec 19',
    ])
    await user.click(screen.getByRole('button', { name: 'Remove Kizer Mini' }))
    expect(pocket()).toHaveLength(1)
    await waitFor(() =>
      expect(posted()).toEqual([
        { knifeId: 'mini', day: '2026-12-22', carried: false },
      ]),
    )
    expect(
      screen.getByRole('heading', { name: 'Today, December 22' }),
    ).toHaveFocus()
  })

  it('repeats the day before in one tap, without sold knives', async () => {
    stored = [...log(bugout.id, 21), ...log('mini', 21), ...log('sold', 21)]
    const user = await show()
    await user.click(
      screen.getByRole('button', {
        name: 'Same as yesterday: Bugout and Mini',
      }),
    )
    await waitFor(() =>
      expect(posted()).toEqual([
        { knifeId: bugout.id, day: '2026-12-22', carried: true },
        { knifeId: 'mini', day: '2026-12-22', carried: true },
      ]),
    )
    expect(mocks.showFeedback).toHaveBeenCalledExactlyOnceWith(
      'Logged Benchmade Bugout and Kizer Mini as carried today',
    )
  })

  it('moves the whole page to a past day, never to a future one', async () => {
    stored = [...log(bugout.id, 22), ...log('mini', 21)]
    const user = await show()
    expect(screen.getByRole('button', { name: 'Next day' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Previous day' }))
    expect(
      screen.getByRole('heading', { name: 'Yesterday, December 21' }),
    ).toBeVisible()
    expect(pocket()[0]).toHaveTextContent('Mini')
    expect(
      screen.getByRole('button', { name: 'Monday, December 21' }),
    ).toHaveAttribute('aria-pressed', 'true')
    await user.click(
      screen.getByRole('button', { name: 'Dec 3: nothing logged' }),
    )
    expect(
      screen.getByRole('heading', { name: 'Thursday, December 3' }),
    ).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Today' }))
    expect(
      screen.getByRole('heading', { name: 'Today, December 22' }),
    ).toBeVisible()
  })

  it('singles out the days of one knife in the squares', async () => {
    stored = [...log(bugout.id, 20, 21), ...log('mini', 21)]
    const user = await show()
    const both = screen.getByRole('button', { name: 'Dec 21: Bugout and Mini' })
    const one = screen.getByRole('button', { name: 'Dec 20: Bugout' })
    await user.click(screen.getByRole('button', { name: 'Kizer Mini, 1 day' }))
    expect(both).not.toHaveAttribute('data-dim')
    expect(one).toHaveAttribute('data-dim')
    await user.click(screen.getByRole('button', { name: 'Kizer Mini, 1 day' }))
    expect(one).not.toHaveAttribute('data-dim')
  })

  it('starts empty with the knives to pick from', async () => {
    await show()
    expect(screen.getByText('Nothing in your pocket yet')).toBeVisible()
    expect(screen.getByText(/^No carries logged yet/)).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Last 6 months' })).toBeNull()
  })
})

describe('Carry in the navigation', () => {
  const question = (patch: Partial<SystemMessage> = {}) => ({
    kind: 'carry-question',
    key: '2026-12-22',
    resolvedAt: null,
    dismissedAt: null,
    ...patch,
  })

  it('counts the knives of today', async () => {
    stored = [...log(bugout.id, 22), ...log('mini', 21, 22)]
    mocks.systemMessages = [question()]
    await show()
    expect(screen.getByText('2 knives today')).toBeInTheDocument()
  })

  it('has a dot only while the question of today is open', async () => {
    mocks.systemMessages = [question()]
    await show()
    expect(screen.getByText('nothing logged today')).toBeInTheDocument()
    cleanup()
    mocks.systemMessages = [question({ dismissedAt: '2026-12-22T09:00:00Z' })]
    await show()
    expect(screen.queryByText('nothing logged today')).toBeNull()
  })
})
