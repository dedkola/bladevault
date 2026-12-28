// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CarriedDetail, CarryActions } from '@/components/carry/carry-actions'
import { CarryLog } from '@/components/carry/carry-log'
import { CarryProvider } from '@/components/providers/carry-provider'
import { StudioSpotlight } from '@/components/studio-spotlight'
import type { CarryEntry } from '@/lib/carry'
import type { MaintenanceEvent, MaintenanceType } from '@/lib/data'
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
let maintenance: MaintenanceEvent[]
let failSaves: boolean

const care = (
  knifeId: string,
  type: MaintenanceType,
  day: string,
): MaintenanceEvent => {
  const occurredAt = new Date(`${day}T12:00:00`).toISOString()
  return { id: 1, knifeId, type, occurredAt, notes: '', createdAt: occurredAt }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 22, 12) })
  stored = []
  maintenance = []
  failSaves = false
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/maintenance/events')
        return Response.json({ events: maintenance })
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

function Log() {
  const [day, setDay] = useState('2026-12-22')
  return (
    <>
      <output aria-label="Open day">{day}</output>
      <CarryLog day={day} onSelectDay={setDay} />
    </>
  )
}

describe('Carry log', () => {
  beforeEach(() => {
    // Test events have no real pointer behind them, so capturing one throws.
    vi.spyOn(Element.prototype, 'setPointerCapture').mockImplementation(
      () => {},
    )
  })

  const show = () =>
    render(
      <CarryProvider>
        <Log />
      </CarryProvider>,
    )

  it('explains how to start while nothing is logged', async () => {
    show()
    expect(await screen.findByText(/No carries logged yet/)).toBeVisible()
  })

  const allLanes = () =>
    within(screen.getByRole('list', { name: 'Knives' })).getAllByRole(
      'listitem',
    )
  const lane = (name: RegExp) => screen.findByRole('group', { name })
  const day = async (knife: string, date: string) =>
    within(await lane(new RegExp(`^${knife}`))).getByRole('button', {
      name: new RegExp(`${date}[:,]`),
    })

  it('shows a lane per knife with its care and no prices', async () => {
    stored = [
      { knifeId: 'mini', day: '2026-12-10' },
      ...['18', '19', '20', '21', '22'].map((date) => ({
        knifeId: bugout.id,
        day: `2026-12-${date}`,
      })),
    ]
    maintenance = [care(bugout.id, 'sharpening', '2026-12-18')]
    show()
    expect(
      await screen.findByText(/^Bugout has been in your pocket every day/),
    ).toBeVisible()
    const lanes = allLanes()
    expect(lanes).toHaveLength(2)
    expect(lanes[0]).toHaveTextContent('5 days')
    await waitFor(() =>
      expect(lanes[0]).toHaveTextContent('4 carries since sharpening'),
    )
    expect(lanes[1]).toHaveTextContent('Sharpening not logged')
    expect(await day('Benchmade Bugout', 'Dec 18')).toHaveAccessibleName(
      'Bugout, Fri, Dec 18, 5 days in a row: carried. Sharpened',
    )
    expect(document.body).not.toHaveTextContent('$')
  })

  it('logs a day with a click and takes it back with Undo', async () => {
    const user = userEvent.setup()
    stored = [{ knifeId: bugout.id, day: '2026-12-20' }]
    show()
    await user.click(await day('Benchmade Bugout', 'Dec 18'))
    await user.click(
      await screen.findByRole('button', { name: 'Undo adding Dec 18' }),
    )
    await waitFor(() =>
      expect(posted()).toEqual([
        { knifeId: bugout.id, day: '2026-12-18', carried: true },
        { knifeId: bugout.id, day: '2026-12-18', carried: false },
      ]),
    )
    expect(await day('Benchmade Bugout', 'Dec 18')).toHaveAttribute(
      'aria-pressed',
      'false',
    )
  })

  it('logs every day of a drag and skips the ones already there', async () => {
    stored = [{ knifeId: bugout.id, day: '2026-12-16' }]
    show()
    const first = await day('Benchmade Bugout', 'Dec 14')
    const track = await lane(/^Benchmade Bugout/)
    // 35 days of 10px each, ending today, December 22.
    track.getBoundingClientRect = () => new DOMRect(0, 0, 350, 40)
    fireEvent.pointerDown(first, { button: 0 })
    fireEvent.pointerMove(track, { clientX: 295 })
    expect(await day('Benchmade Bugout', 'Dec 17')).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByText('Add Dec 14 – Dec 17')).toBeInTheDocument()
    expect(posted()).toEqual([])
    fireEvent.pointerUp(track)
    await waitFor(() =>
      expect(posted().map((change) => change.day)).toEqual([
        '2026-12-14',
        '2026-12-15',
        '2026-12-17',
      ]),
    )
    await waitFor(() =>
      expect(mocks.showFeedback).toHaveBeenCalledExactlyOnceWith(
        'Logged Benchmade Bugout as carried on 3 days',
      ),
    )
  })

  it('drops a drag on Escape', async () => {
    stored = [{ knifeId: bugout.id, day: '2026-12-16' }]
    show()
    const first = await day('Benchmade Bugout', 'Dec 14')
    fireEvent.pointerDown(first, { button: 0 })
    expect(first).toHaveAttribute('aria-pressed', 'true')
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.pointerUp(first)
    fireEvent.click(first)
    expect(first).toHaveAttribute('aria-pressed', 'false')
    expect(posted()).toEqual([])
  })

  it('moves between days and logs one from the keyboard', async () => {
    const user = userEvent.setup()
    stored = [{ knifeId: bugout.id, day: '2026-12-22' }]
    show()
    const last = await day('Benchmade Bugout', 'Dec 22')
    act(() => last.focus())
    await user.keyboard('{ArrowRight}{ArrowLeft}')
    expect(await day('Benchmade Bugout', 'Dec 21')).toHaveFocus()
    await user.keyboard('{Enter}')
    await waitFor(() =>
      expect(posted()).toEqual([
        { knifeId: bugout.id, day: '2026-12-21', carried: true },
      ]),
    )
  })

  it('keeps a sold knife readable but not editable', async () => {
    stored = [{ knifeId: 'sold', day: '2026-12-20' }]
    show()
    expect(
      within(await lane(/Sold one, carried on 1 day/)).queryByRole('button'),
    ).toBeNull()
  })

  it('reaches older days by period and by page', async () => {
    const user = userEvent.setup()
    stored = [
      { knifeId: 'mini', day: '2026-09-01' },
      { knifeId: bugout.id, day: '2026-12-22' },
    ]
    maintenance = [care(bugout.id, 'sharpening', '2026-12-18')]
    show()
    await lane(/^Benchmade Bugout/)
    expect(allLanes()).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Previous 5 weeks' }))
    expect(screen.getByText(/^Nothing logged from Oct 14/)).toBeVisible()
    await user.click(screen.getByRole('button', { name: '6 months' }))
    expect(allLanes()).toHaveLength(2)
    // Without day buttons, the care marks carry their own text.
    expect(await lane(/^Benchmade Bugout/)).toHaveTextContent(
      'Sharpened, Dec 18',
    )
    expect(
      screen.queryByRole('button', { name: /Previous/ }),
    ).not.toBeInTheDocument()
  })

  it('opens a day from its date and follows the open day', async () => {
    const user = userEvent.setup()
    stored = [{ knifeId: bugout.id, day: '2026-12-22' }]
    show()
    await lane(/^Benchmade Bugout/)
    const dates = screen.getByRole('group', { name: 'Open a day' })
    const date = within(dates).getByRole('button', {
      name: 'Friday, December 18',
    })
    await user.click(date)
    expect(date).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('Open day')).toHaveTextContent('2026-12-18')
    await user.keyboard('{ArrowLeft}{Enter}')
    expect(screen.getByLabelText('Open day')).toHaveTextContent('2026-12-17')
    // Changing the period keeps the open day on screen.
    await user.click(screen.getByRole('button', { name: 'Year' }))
    expect(screen.queryByRole('group', { name: 'Open a day' })).toBeNull()
    expect(screen.getByText(/Switch to 5 weeks to change days\./)).toBeVisible()
  })

  it('is a short overview without controls on Insights', async () => {
    stored = ['bugout-1', 'mini', bugout.id, 'sold'].map((knifeId) => ({
      knifeId,
      day: '2026-12-21',
    }))
    render(
      <CarryProvider>
        <CarryLog summary />
      </CarryProvider>,
    )
    await lane(/^Benchmade Bugout/)
    expect(allLanes()).toHaveLength(3)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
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
