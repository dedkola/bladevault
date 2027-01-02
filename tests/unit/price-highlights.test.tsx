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
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { MonitoredSource } from '@/lib/price-monitor/insights'
import { SETTINGS_UPDATED_EVENT } from '@/lib/settings-shared'

const showFeedback = vi.fn()
vi.mock('@/components/providers/knives-provider', () => ({
  useKnives: () => ({ knives: [], showFeedback }),
}))

const { PriceHighlights } =
  await import('@/components/price-drops/price-highlights')

const NOW = Date.now()
const HOUR = 60 * 60 * 1000
const ago = (hours: number) => new Date(NOW - hours * HOUR).toISOString()

/** An in-stock listing at $100, its regular price. */
function listing(
  id: string,
  overrides: Partial<MonitoredSource> = {},
): MonitoredSource {
  return {
    sourceId: Number(id.replace(/\D/g, '')),
    knife: { id, brand: 'Kizer', name: id, image: null, subtitle: null },
    storeName: 'smkw.com',
    laneKey: 'smkw.com',
    status: 'ok',
    priceMinor: 10000,
    currency: 'USD',
    availability: 'in_stock',
    lastCheckedAt: ago(1),
    result: 'same',
    previousPriceMinor: null,
    deltaPct: null,
    changedAt: null,
    restockedAt: null,
    paidMinor: 10000,
    attention: null,
    retireHint: null,
    ...overrides,
  } as MonitoredSource
}
const rise = (hours: number, overrides: Partial<MonitoredSource> = {}) => ({
  result: 'increase' as const,
  previousPriceMinor: 8000,
  priceMinor: 10000,
  deltaPct: 25,
  changedAt: ago(hours),
  ...overrides,
})

type Props = ComponentProps<typeof PriceHighlights>
const queue: NonNullable<Props['queue']> = {
  enabled: true,
  backlog: 0,
  round: null,
  lanes: [{ laneKey: 'smkw.com', checking: false, last24h: { checks: 12 } }],
  scope: { kind: 'wishlist' },
}
const spies = {
  onOpenKnife: vi.fn(),
  onOpenModel: vi.fn(),
  onShowDeals: vi.fn(),
  onShowAttention: vi.fn(),
  onOpenLog: vi.fn(),
}
const show = (sources: MonitoredSource[], props: Partial<Props> = {}) =>
  render(
    <PriceHighlights
      sources={sources}
      queue={queue}
      lastPriceAt={ago(1)}
      slowStores={[]}
      agent={null}
      now={NOW}
      dealCount={sources.length}
      {...spies}
      {...props}
    />,
  )

let saved: unknown[]
let failSave: boolean
beforeEach(() => {
  saved = []
  failSave = false
  localStorage.clear()
  vi.clearAllMocks()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  )
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      if (input === '/api/settings' && init?.method === 'POST') {
        saved.push(JSON.parse(String(init.body)))
        return failSave
          ? new Response(JSON.stringify({ error: 'The vault is busy.' }), {
              status: 503,
            })
          : new Response(JSON.stringify({ settings: {} }))
      }
      return new Response(JSON.stringify({ daily: [] }))
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('lists the five biggest discounts and opens the knife', async () => {
  const user = userEvent.setup()
  show(
    [10, 40, 20, 60, 30, 50].map((off) =>
      listing(`knife${off}`, { priceMinor: 10000 - off * 100 }),
    ),
  )
  const rows = within(screen.getAllByRole('list')[0]).getAllByRole('button')
  expect(rows.map((row) => /−\d+%/.exec(row.textContent ?? '')?.[0])).toEqual([
    '−60%',
    '−50%',
    '−40%',
    '−30%',
    '−20%',
  ])
  await user.click(rows[0])
  expect(spies.onOpenKnife).toHaveBeenCalledWith('knife60')
  await user.click(screen.getByRole('button', { name: 'All 6' }))
  expect(spies.onShowDeals).toHaveBeenCalledOnce()
})

it('switches the changes between a day and a week and remembers it', async () => {
  const user = userEvent.setup()
  const sources = [listing('knife1', rise(3)), listing('knife2', rise(72))]
  const { unmount } = show(sources)
  expect(screen.getByRole('button', { name: /knife1/ })).toBeVisible()
  expect(screen.queryByRole('button', { name: /knife2/ })).toBeNull()

  await user.click(screen.getByRole('button', { name: '7 days' }))
  expect(screen.getByRole('heading', { name: /Last 7 days/ })).toBeVisible()
  expect(screen.getByRole('button', { name: /knife2/ })).toBeVisible()

  unmount()
  show(sources)
  expect(screen.getByRole('button', { name: '7 days' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  expect(localStorage.getItem('bladevault.priceDrops.changes')).toBe('week')
  // The choice outlives the test: the page keeps it in memory too.
  await user.click(screen.getByRole('button', { name: '24 h' }))
})

it('joins versions of a model that moved together and lists them all', async () => {
  const user = userEvent.setup()
  const version = (id: string, priceMinor: number) =>
    listing(id, {
      ...rise(2, { priceMinor }),
      knife: {
        id,
        brand: 'Vosteed',
        name: 'Raccoon',
        image: null,
        subtitle: null,
      },
    })
  show([version('knife1', 13500), version('knife2', 17800)])
  const row = screen.getByRole('button', { name: /Vosteed Raccoon/ })
  expect(row).toHaveTextContent('×2')
  expect(row).toHaveTextContent('from $135.00')
  await user.click(row)
  expect(spies.onOpenModel).toHaveBeenCalledWith('Vosteed Raccoon')
  expect(spies.onOpenKnife).not.toHaveBeenCalled()
})

it('says so when there is no discount and nothing changed', () => {
  show([listing('knife1')], { dealCount: 0 })
  expect(
    screen.getByText('No knife is below its regular price now.'),
  ).toBeVisible()
  expect(
    screen.getByText('No best price changed since yesterday.'),
  ).toBeVisible()
  expect(screen.queryByRole('button', { name: /^All/ })).toBeNull()
})

it('pauses the checks from the status line and shares the new settings', async () => {
  const user = userEvent.setup()
  const updated = vi.fn()
  window.addEventListener(SETTINGS_UPDATED_EVENT, updated)
  show([listing('knife1')])
  await user.click(
    screen.getByRole('button', { name: /Price checks are running/ }),
  )
  await user.click(await screen.findByRole('button', { name: 'Pause' }))
  await waitFor(() => expect(updated).toHaveBeenCalledOnce())
  expect(saved).toEqual([{ priceMonitoring: { enabled: false } }])
  window.removeEventListener(SETTINGS_UPDATED_EVENT, updated)
})

it('turns the checks on, says so and keeps keyboard focus', async () => {
  const user = userEvent.setup()
  show([listing('knife1')], { queue: { ...queue, enabled: false } })
  await user.click(screen.getByRole('button', { name: 'Turn on' }))
  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent(
      'Price checks are on.',
    ),
  )
  expect(screen.getByRole('button', { name: /Price checks are/ })).toHaveFocus()
})

it('offers to turn the checks on and reports a failed save', async () => {
  const user = userEvent.setup()
  failSave = true
  show([listing('knife1')], { queue: { ...queue, enabled: false } })
  expect(
    screen.getByRole('button', { name: /Price checks are off/ }),
  ).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Turn on' }))
  await waitFor(() =>
    expect(showFeedback).toHaveBeenCalledWith('The vault is busy.', 'error'),
  )
  expect(saved).toEqual([{ priceMonitoring: { enabled: true } }])
})
