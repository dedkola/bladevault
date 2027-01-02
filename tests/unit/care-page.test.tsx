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
import { CarePage } from '@/components/maintenance/care-page'
import { CareProvider } from '@/components/providers/care-provider'
import { CarryProvider } from '@/components/providers/carry-provider'
import type { FeedbackAction } from '@/components/providers/feedback-toast'
import type {
  MaintenanceEvent,
  MaintenanceEventInput,
  MaintenanceType,
} from '@/lib/data'
import { createKnife } from '@/tests/fixtures/knife'

const bugout = createKnife({ id: 'bugout' })
const mini = createKnife({ id: 'mini', name: 'Mini', brand: 'Kizer' })
const sold = createKnife({ id: 'sold', name: 'Sold one', sold: true })

const mocks = vi.hoisted(() => ({
  showFeedback:
    vi.fn<(message: string, tone?: string, action?: FeedbackAction) => void>(),
  scheduleVaultBackup: vi.fn(),
  knives: [] as unknown[],
}))
vi.mock('@/components/providers/knives-provider', () => ({
  useKnives: () => ({ ownedKnives: mocks.knives, isLoading: false, ...mocks }),
}))

/** What the vault holds, changed by the requests of the page. */
let stored: MaintenanceEvent[]
let reminders: object
let deferrals: object
let failNext: string | null
let eventsFail: boolean

function entry(
  knifeId: string,
  type: MaintenanceType,
  month: number,
  day: number,
  patch: Partial<MaintenanceEvent> = {},
): MaintenanceEvent {
  const occurredAt = new Date(2026, month - 1, day, 9).toISOString()
  return {
    id: stored.length + 1,
    knifeId,
    type,
    occurredAt,
    createdAt: occurredAt,
    notes: '',
    ...patch,
  }
}

function serve(url: string, init?: RequestInit): Response {
  const method = init?.method ?? 'GET'
  const body = init?.body ? JSON.parse(String(init.body)) : null
  if (url === '/api/maintenance/events')
    return eventsFail
      ? Response.json({ error: 'No vault' }, { status: 500 })
      : Response.json({
          events: [...stored].sort((left, right) =>
            right.occurredAt.localeCompare(left.occurredAt),
          ),
        })
  if (url === '/api/maintenance')
    return Response.json({
      latest: stored.map(({ knifeId, type, occurredAt }) => ({
        knifeId,
        type,
        lastAt: occurredAt,
      })),
    })
  if (url === '/api/settings') {
    if (method === 'POST') deferrals = body.careDeferrals
    return Response.json({
      settings: { maintenanceReminders: reminders, careDeferrals: deferrals },
    })
  }
  const [, knifeId, id] =
    /^\/api\/knives\/([^/]+)\/maintenance(?:\/(\d+))?$/.exec(url) ?? []
  if (!knifeId) return Response.json({ entries: [] })
  if (failNext) {
    const error = failNext
    failNext = null
    return Response.json({ error }, { status: 500 })
  }
  if (method === 'POST') {
    const { type, occurredAt, ...rest } = body as MaintenanceEventInput
    const event = {
      ...rest,
      id: Math.max(0, ...stored.map((item) => item.id)) + 1,
      knifeId,
      type,
      occurredAt: occurredAt ?? new Date().toISOString(),
      createdAt: new Date().toISOString(),
      notes: rest.notes ?? '',
    } as MaintenanceEvent
    stored.push(event)
    return Response.json({ event })
  }
  const old = stored.find((item) => item.id === Number(id))
  if (!old) return Response.json({ error: 'Not found' }, { status: 404 })
  if (method === 'DELETE') {
    stored = stored.filter((item) => item !== old)
    return Response.json({ ok: true })
  }
  const event = { ...old, ...body }
  stored = stored.map((item) => (item === old ? event : item))
  return Response.json({ event })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 22, 12) })
  stored = []
  reminders = {
    enabled: true,
    stropCountsAsSharpening: true,
    intervals: { sharpening: 30, cleaning: 45, lubrication: null },
  }
  deferrals = {}
  failNext = null
  eventsFail = false
  mocks.knives = [bugout, mini, sold]
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => serve(url, init)),
  )
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

async function show() {
  const user = userEvent.setup()
  render(
    <CareProvider>
      <CarryProvider>
        <CarePage />
      </CarryProvider>
    </CareProvider>,
  )
  await screen.findByRole('region', { name: 'Care of the day' })
  return user
}
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const tile = (name: string) =>
  within(screen.getByRole('list', { name: 'Knives to pick from' })).getByTitle(
    name,
  )
/** "mini sharpening 12-22" for everything in the vault, oldest first. */
const vault = () =>
  stored.map(({ knifeId, type, occurredAt }) => {
    const at = new Date(occurredAt)
    return `${knifeId} ${type} ${at.getMonth() + 1}-${at.getDate()}`
  })
const lastFeedback = () => mocks.showFeedback.mock.lastCall
const undo = () => act(async () => lastFeedback()?.[2]?.onSelect())

describe('Logging care for a day', () => {
  it('logs the chosen jobs with one tap on a knife and takes them off with the next', async () => {
    const user = await show()
    expect(screen.getByText('No care logged today')).toBeVisible()
    expect(tile('Kizer Mini')).toHaveTextContent('No care yet')
    await user.click(button('Clean'))
    expect(screen.getByText('sharpen + strop + clean')).toBeVisible()

    await user.click(tile('Kizer Mini'))
    expect(tile('Kizer Mini')).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() =>
      expect(vault()).toEqual([
        'mini sharpening 12-22',
        'mini stropping 12-22',
        'mini cleaning 12-22',
      ]),
    )
    expect(screen.getByText('1 knife, 3 entries')).toBeVisible()
    expect(lastFeedback()?.[0]).toBe(
      'Logged sharpening, stropping and cleaning for Mini today',
    )
    expect(mocks.scheduleVaultBackup).toHaveBeenCalledOnce()

    await user.click(tile('Kizer Mini'))
    await waitFor(() => expect(vault()).toEqual([]))
    expect(tile('Kizer Mini')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('list', { name: 'Cared for' })).toBeNull()
  })

  it('adds only what is missing and never logs a quick double tap twice', async () => {
    stored = [entry('mini', 'sharpening', 12, 22)]
    const user = await show()
    await user.click(tile('Kizer Mini'))
    await waitFor(() => expect(vault()).toHaveLength(2))
    expect(lastFeedback()?.[0]).toBe('Logged stropping for Mini today')

    const chip = button('Clean Kizer Mini')
    await user.dblClick(chip)
    await waitFor(() => expect(mocks.showFeedback).toHaveBeenCalledTimes(3))
    expect(vault()).toEqual(['mini sharpening 12-22', 'mini stropping 12-22'])
  })

  it('takes a knife off with everything done to it, and brings it back', async () => {
    stored = [
      entry('mini', 'sharpening', 12, 22, {
        notes: 'New edge',
        sharpeningDetails: { angle: '17' },
      }),
    ]
    stored.push(entry('mini', 'cleaning', 12, 22))
    const user = await show()
    await user.click(button('Remove Kizer Mini'))
    expect(
      screen.getByRole('heading', { name: 'Today, December 22' }),
    ).toHaveFocus()
    await waitFor(() => expect(vault()).toEqual([]))
    expect(lastFeedback()?.[0]).toBe('Removed today’s care from Mini')

    await undo()
    await waitFor(() => expect(stored).toHaveLength(2))
    expect(stored[0]).toMatchObject({
      type: 'sharpening',
      notes: 'New edge',
      sharpeningDetails: { angle: '17' },
    })
    expect(lastFeedback()).toEqual(['Change undone', 'success', undefined])
  })

  it('keeps a knife in the list when its last job is taken off', async () => {
    stored = [entry('mini', 'sharpening', 12, 22)]
    const user = await show()
    await user.click(button('Sharpen Kizer Mini'))
    await waitFor(() => expect(vault()).toEqual([]))
    expect(button('Sharpen Kizer Mini')).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    await user.click(button('Lube Kizer Mini'))
    await waitFor(() => expect(vault()).toEqual(['mini lubrication 12-22']))
  })

  it('logs for an earlier day, never for a later one', async () => {
    const user = await show()
    expect(button('Next day')).toBeDisabled()
    await user.click(button('Previous day'))
    expect(
      screen.getByRole('heading', { name: 'Yesterday, December 21' }),
    ).toBeVisible()
    await user.click(tile('Benchmade Bugout'))
    await waitFor(() =>
      expect(vault()).toEqual([
        'bugout sharpening 12-21',
        'bugout stropping 12-21',
      ]),
    )
    expect(lastFeedback()?.[0]).toBe(
      'Logged sharpening and stropping for Bugout on Dec 21',
    )
  })

  it('keeps an angle and a note of the day', async () => {
    stored = [entry('mini', 'sharpening', 12, 22)]
    const user = await show()
    await user.click(button('More for Kizer Mini'))
    await user.type(await screen.findByLabelText('Angle'), '17°')
    await user.type(screen.getByLabelText('Note'), 'Burr on the left')
    await user.click(button('Save details'))
    await waitFor(() =>
      expect(stored[0]).toMatchObject({
        notes: 'Burr on the left',
        sharpeningDetails: { angle: '17' },
      }),
    )
    expect(
      await screen.findByRole('button', {
        name: 'More for Kizer Mini, 17°, Burr on the left',
      }),
    ).toHaveTextContent('17°')
  })

  it('offers the combinations used before, and starts with the top one', async () => {
    for (const day of [1, 8, 15])
      for (const type of ['cleaning', 'lubrication'] as const)
        stored.push(entry('mini', type, 12, day))
    const user = await show()
    expect(screen.getByText('clean + lube')).toBeVisible()
    expect(button('Clean + Lube')).toHaveAttribute('aria-pressed', 'true')
    await user.click(tile('Benchmade Bugout'))
    await waitFor(() =>
      expect(vault().slice(-2)).toEqual([
        'bugout cleaning 12-22',
        'bugout lubrication 12-22',
      ]),
    )
  })

  it('shows what the vault refused and puts the page back', async () => {
    const user = await show()
    failNext = 'The vault is locked.'
    await user.click(tile('Kizer Mini'))
    await waitFor(() =>
      expect(lastFeedback()).toEqual([
        'The vault is locked.',
        'error',
        undefined,
      ]),
    )
    expect(tile('Kizer Mini')).toHaveAttribute('aria-pressed', 'false')
    expect(vault()).toEqual([])
  })
})

describe('Knives in care', () => {
  const group = (name: string) => screen.getByRole('list', { name })

  it('ticks a job as done today, and back, without moving the row', async () => {
    stored = [
      entry('mini', 'stropping', 11, 1),
      entry('bugout', 'cleaning', 12, 20),
    ]
    const user = await show()
    expect(group('Overdue')).toHaveTextContent('Mini')
    expect(
      button('Sharpening of Kizer Mini: 21d overdue, last Nov 1'),
    ).toBeVisible()

    const circle = () => button('Sharpening of Kizer Mini, done today')
    await user.click(circle())
    await waitFor(() => expect(vault()).toContain('mini sharpening 12-22'))
    expect(circle()).toHaveAttribute('aria-pressed', 'true')
    expect(group('Overdue')).toHaveTextContent('Done today')

    await user.click(circle())
    await waitFor(() => expect(vault()).toHaveLength(2))
    expect(lastFeedback()?.[0]).toBe('Removed today’s sharpening from Mini')
  })

  it('logs a job for another day from its date', async () => {
    stored = [entry('mini', 'sharpening', 11, 1)]
    const user = await show()
    await user.click(button(/^Cleaning of Kizer Mini: /))
    await user.click(await screen.findByRole('button', { name: 'Log' }))
    await waitFor(() => expect(vault()).toContain('mini cleaning 12-21'))
  })

  it('moves a reminder to a later date without logging care', async () => {
    stored = [entry('mini', 'sharpening', 11, 1)]
    const user = await show()
    await user.click(button(/^Sharpening of Kizer Mini: /))
    await user.click(await screen.findByRole('button', { name: 'Next week' }))
    await screen.findByRole('button', {
      name: 'Sharpening of Kizer Mini: In 7d, moved to Dec 29',
    })
    expect(deferrals).toMatchObject({
      mini: { sharpening: { until: '2026-12-29' } },
    })
    expect(vault()).toEqual(['mini sharpening 11-1'])

    await undo()
    await screen.findByRole('button', {
      name: 'Sharpening of Kizer Mini: 21d overdue, last Nov 1',
    })
    expect(deferrals).toEqual({})
  })

  it('keeps knives that need nothing folded while others are due', async () => {
    stored = [
      entry('mini', 'sharpening', 11, 1),
      entry('bugout', 'sharpening', 12, 20),
    ]
    const user = await show()
    expect(screen.queryByRole('list', { name: 'Up to date' })).toBeNull()
    await user.click(button(/^Up to date/))
    expect(group('Up to date')).toHaveTextContent('Bugout')
  })

  it('still logs care while reminders are off', async () => {
    reminders = { ...reminders, enabled: false }
    stored = [entry('mini', 'sharpening', 11, 1)]
    const user = await show()
    expect(screen.getByText(/^Care reminders are off/)).toBeVisible()
    await user.click(tile('Kizer Mini'))
    await waitFor(() => expect(vault()).toHaveLength(3))
  })
})

describe('Care history', () => {
  it('opens what was done on a day', async () => {
    stored = [
      entry('mini', 'sharpening', 11, 1, {
        notes: 'Chipped tip',
        sharpeningDetails: { angle: '20' },
      }),
    ]
    const user = await show()
    await user.hover(button('Kizer Mini sharpened, Nov 1'))
    const card = screen.getByRole('tooltip')
    expect(card).toHaveTextContent('Angle20°')
    expect(card).toHaveTextContent('Chipped tip')
    expect(button('1 entry')).toHaveAttribute('href', '/maintenance/log')
  })

  it('opens the nearest day by touch and steps to the days around it', async () => {
    stored = [
      entry('mini', 'cleaning', 11, 1, { id: 1 }),
      entry('mini', 'sharpening', 11, 2, { id: 2, notes: 'Chipped tip' }),
      entry('mini', 'lubrication', 12, 20, { id: 3 }),
    ]
    const user = await show()
    const mark = button('Kizer Mini cleaned, Nov 1')
    const lane = mark.parentElement!
    vi.spyOn(lane, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 300, 44),
    )
    // Left of every mark, so the first day is the nearest.
    await user.pointer({
      keys: '[TouchA]',
      target: lane,
      coords: { clientX: 2, clientY: 20 },
    })
    const day = screen.getByRole('group', { name: 'Care of Kizer Mini' })
    expect(day).toHaveTextContent('1 of 3')
    expect(day).toHaveTextContent('Cleaning')
    expect(screen.queryByRole('tooltip')).toBeNull()

    const earlier = within(day).getByRole('button', { name: 'Earlier care' })
    const later = within(day).getByRole('button', { name: 'Later care' })
    expect(earlier).toHaveAttribute('aria-disabled', 'true')
    await user.click(later)
    expect(day).toHaveTextContent('Chipped tip')
    await user.click(later)
    expect(day).toHaveTextContent('3 of 3')
    expect(later).toHaveAttribute('aria-disabled', 'true')
    expect(earlier).not.toHaveAttribute('aria-disabled', 'true')

    await user.click(within(day).getByRole('button', { name: 'Close' }))
    expect(day).not.toBeInTheDocument()
    // The focus stays in the lane, and the keyboard still opens the card.
    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(lane.parentElement).toContainElement(
      document.activeElement as HTMLElement,
    )
    await user.tab()
    expect(mark).toHaveFocus()
    expect(screen.getByRole('tooltip')).toHaveTextContent('Cleaning')
  })

  it('does not open a day under the lane with a mouse', async () => {
    stored = [entry('mini', 'cleaning', 11, 1)]
    const user = await show()
    await user.click(button('Kizer Mini cleaned, Nov 1'))
    expect(screen.getByRole('tooltip')).toHaveTextContent('Cleaning')
    expect(
      screen.queryByRole('group', { name: 'Care of Kizer Mini' }),
    ).toBeNull()
  })
})

describe('Without a care log', () => {
  it('says so when the log cannot be read', async () => {
    eventsFail = true
    render(
      <CarryProvider>
        <CarePage />
      </CarryProvider>,
    )
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The care log could not be loaded.',
    )
  })

  it('leads to the first knife of an empty vault', async () => {
    mocks.knives = []
    render(
      <CarryProvider>
        <CarePage />
      </CarryProvider>,
    )
    expect(
      await screen.findByRole('button', { name: 'Add knife' }),
    ).toHaveAttribute('href', '/add')
  })
})
