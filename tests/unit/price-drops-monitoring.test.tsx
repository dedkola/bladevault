// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { MonitoredSource } from '@/lib/price-monitor/insights'
import type { PriceWatchMode } from '@/lib/price-monitor/shared'

const showFeedback = vi.fn()
vi.mock('@/components/providers/knives-provider', () => ({
  useKnives: () => ({ timeFormat: '24h', showFeedback }),
}))
// Its data and charts are covered elsewhere; here only its button matters.
vi.mock('@/components/price-drops/knife-price-panel', () => ({
  KnifePricePanel: ({
    onStopMonitoring,
  }: {
    onStopMonitoring?: () => void
  }) => (
    <button type="button" onClick={onStopMonitoring}>
      Stop from details
    </button>
  ),
}))
// The card on top repeats the knives listed; it has its own tests.
vi.mock('@/components/price-drops/price-highlights', () => ({
  PriceHighlights: () => null,
}))

const { PriceDropsView } =
  await import('@/components/price-drops/price-drops-view')

const NOW = new Date().toISOString()

function listing(knifeId: string, name: string, sourceId: number) {
  return {
    sourceId,
    storeName: 'shop.example',
    laneKey: 'shop.example',
    url: `https://shop.example/${knifeId}`,
    status: 'ok',
    result: 'same',
    priceMinor: 9450,
    currency: 'USD',
    availability: 'in_stock',
    lastCheckedAt: NOW,
    lastSuccessAt: NOW,
    nextCheckAt: null,
    queued: false,
    previousPriceMinor: null,
    deltaMinor: null,
    deltaPct: null,
    changedAt: null,
    driftPct: null,
    fluctuating: false,
    paidMinor: 13500,
    paidCurrency: 'USD',
    restockedAt: null,
    priceSeenAt: NOW,
    since: null,
    retireHint: null,
    attention: null,
    knife: { id: knifeId, brand: 'Vosteed', name, image: null, subtitle: null },
  } as unknown as MonitoredSource
}

let modes: Record<string, PriceWatchMode>
/** Store links per knife: id and whether it is on. */
let links: Record<
  string,
  Array<{ id: number; enabled: boolean; rejected?: boolean }>
>
let failSave: boolean
const saved: Array<[string, unknown]> = []

const isOn = (id: string) =>
  modes[id] !== 'off' && links[id].some((link) => link.enabled)

const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status })

beforeEach(() => {
  modes = { raccoon: 'on', mink: 'auto' }
  links = {
    raccoon: [{ id: 1, enabled: true }],
    mink: [{ id: 2, enabled: true }],
  }
  failSave = false
  saved.length = 0
  showFeedback.mockClear()
  window.history.replaceState(null, '', '/price-drops')
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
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
      const watch = /^\/api\/knives\/([^/]+)\/price-watch$/.exec(input)
      if (watch) {
        const id = watch[1]
        if (init?.method === 'PUT') {
          if (failSave) return respond({ error: 'The vault is busy.' }, 503)
          const body = JSON.parse(String(init.body)) as {
            mode: PriceWatchMode
            update?: Array<{ id: number; enabled: boolean }>
          }
          saved.push([id, body])
          modes[id] = body.mode
          for (const change of body.update ?? [])
            links[id].find((link) => link.id === change.id)!.enabled =
              change.enabled
        }
        return respond({
          watch: {
            knifeId: id,
            mode: modes[id],
            sources: links[id],
            eligibility: isOn(id)
              ? { monitored: true, reason: 'monitored_auto' }
              : { monitored: false, reason: 'off' },
          },
        })
      }
      if (input === '/api/prices/overview') {
        // As the server does: a stopped knife is not monitored.
        const all = [
          listing('raccoon', 'Raccoon', 1),
          listing('mink', 'Mink', 2),
        ]
        const monitored = all.filter((source) => isOn(source.knife.id))
        return respond({
          unmonitored: all
            .filter((source) => !isOn(source.knife.id))
            .map((source) => ({
              knife: source.knife,
              reason: modes[source.knife.id] === 'off' ? 'stopped' : 'paused',
              bestPriceMinor: 9450,
              currency: 'USD',
              outOfStock: false,
              lastCheckedAt: NOW,
            })),
          overview: {
            kpis: {
              monitoredKnives: monitored.length,
              knivesWithSources: 2,
              lastSuccessAt: NOW,
            },
            monitored,
            variantsSelling: [],
            round: { slowStores: [] },
          },
        })
      }
      return respond({}, 501)
    }),
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const stopButton = (name: string) =>
  screen.findByRole('button', { name: `Stop monitoring Vosteed ${name}` })
const knifeRow = (name: string) =>
  screen.queryByRole('button', { name: `Vosteed ${name}` })

it('stops one knife from its row, and Undo restores its own mode', async () => {
  const user = userEvent.setup()
  render(<PriceDropsView initialSection="all" />)
  await user.click(await stopButton('Raccoon'))

  expect(
    await screen.findByText(/Vosteed Raccoon is no longer monitored/),
  ).toBeInTheDocument()
  expect(saved).toEqual([['raccoon', { mode: 'off' }]])
  expect(knifeRow('Raccoon')).not.toBeInTheDocument()
  expect(knifeRow('Mink')).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Undo' }))
  // It was on Always monitor, not Auto.
  expect(saved.at(-1)).toEqual(['raccoon', { mode: 'on' }])
  await waitFor(() => expect(knifeRow('Raccoon')).toBeInTheDocument())
  expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
})

it('closes the details of a knife stopped there', async () => {
  const user = userEvent.setup()
  render(<PriceDropsView initialKnife="raccoon" />)
  await user.click(
    await screen.findByRole('button', { name: 'Stop from details' }),
  )
  await waitFor(() => expect(knifeRow('Raccoon')).not.toBeInTheDocument())
  expect(
    screen.queryByRole('button', { name: 'Stop from details' }),
  ).not.toBeInTheDocument()
  expect(window.location.search).not.toContain('knife=')
})

it('keeps the knife listed and says why when stopping fails', async () => {
  failSave = true
  const user = userEvent.setup()
  render(<PriceDropsView initialSection="all" />)
  await user.click(await stopButton('Raccoon'))
  await waitFor(() =>
    expect(showFeedback).toHaveBeenCalledWith('The vault is busy.', 'error'),
  )
  expect(knifeRow('Raccoon')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
})

it('keeps the keyboard on Undo after a keyboard Stop', async () => {
  const user = userEvent.setup()
  render(<PriceDropsView initialSection="all" />)
  const button = await stopButton('Raccoon')
  button.focus()
  await user.keyboard('{Enter}')
  expect(await screen.findByRole('button', { name: 'Undo' })).toHaveFocus()
})

it('lists a stopped knife under Not monitored and resumes it there', async () => {
  modes.raccoon = 'off'
  links.raccoon = [
    { id: 1, enabled: false },
    { id: 3, enabled: false },
  ]
  const user = userEvent.setup()
  render(<PriceDropsView initialSection="all" />)
  await waitFor(() => expect(knifeRow('Mink')).toBeInTheDocument())
  expect(knifeRow('Raccoon')).not.toBeInTheDocument()

  await user.click(screen.getByRole('tab', { name: /^Not monitored/ }))
  expect(knifeRow('Raccoon')).toBeInTheDocument()
  expect(knifeRow('Mink')).not.toBeInTheDocument()
  expect(screen.getByText(/^Stopped · last checked/)).toBeInTheDocument()

  await user.click(
    screen.getByRole('button', { name: 'Resume monitoring Vosteed Raccoon' }),
  )
  // Every store was paused, so Auto alone would check nothing.
  expect(saved).toEqual([
    [
      'raccoon',
      {
        mode: 'auto',
        update: [
          { id: 1, enabled: true },
          { id: 3, enabled: true },
        ],
      },
    ],
  ])
  expect(showFeedback).toHaveBeenCalledWith(
    'Vosteed Raccoon is monitored again.',
  )
  expect(
    await screen.findByText('Every knife is monitored.'),
  ).toBeInTheDocument()
})

it('leaves single paused stores paused when it resumes a knife', async () => {
  modes.raccoon = 'off'
  links.raccoon = [
    { id: 1, enabled: true },
    { id: 3, enabled: false },
  ]
  const user = userEvent.setup()
  render(<PriceDropsView initialSection="unmonitored" />)
  await user.click(
    await screen.findByRole('button', {
      name: 'Resume monitoring Vosteed Raccoon',
    }),
  )
  expect(saved).toEqual([['raccoon', { mode: 'auto', update: [] }]])
})

it('leaves a link you marked as wrong paused when it resumes a knife', async () => {
  modes.raccoon = 'off'
  links.raccoon = [
    { id: 1, enabled: false },
    { id: 3, enabled: false, rejected: true },
  ]
  const user = userEvent.setup()
  render(<PriceDropsView initialSection="unmonitored" />)
  await user.click(
    await screen.findByRole('button', {
      name: 'Resume monitoring Vosteed Raccoon',
    }),
  )
  expect(saved).toEqual([
    ['raccoon', { mode: 'auto', update: [{ id: 1, enabled: true }] }],
  ])
})

it('says so when every link of a resumed knife is marked as wrong', async () => {
  modes.raccoon = 'off'
  links.raccoon = [{ id: 1, enabled: false, rejected: true }]
  const user = userEvent.setup()
  render(<PriceDropsView initialSection="unmonitored" />)
  await user.click(
    await screen.findByRole('button', {
      name: 'Resume monitoring Vosteed Raccoon',
    }),
  )
  expect(saved).toEqual([['raccoon', { mode: 'auto', update: [] }]])
  expect(showFeedback).toHaveBeenCalledWith(
    expect.stringContaining('you marked its store links as wrong'),
  )
})

it('keeps a mode chosen after the Stop when Undo is pressed', async () => {
  const user = userEvent.setup()
  render(<PriceDropsView initialSection="all" />)
  await user.click(await stopButton('Raccoon'))
  const undo = await screen.findByRole('button', { name: 'Undo' })
  modes.raccoon = 'auto'
  saved.length = 0
  await user.click(undo)
  await waitFor(() => expect(undo).not.toBeInTheDocument())
  expect(saved).toEqual([])
})
