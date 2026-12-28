// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CarryAnswer, CarryQuestion } from '@/components/carry/carry-question'
import { CarryProvider } from '@/components/providers/carry-provider'
import {
  carrySets,
  carryShelf,
  recentCarryLanes,
  type CarryEntry,
} from '@/lib/carry'
import {
  applySystemMessageAction,
  mergeSystemMessageChanges,
  planCarryQuestion,
  type SystemMessage,
} from '@/lib/system-messages'
import { useCarryQuestionDay } from '@/lib/use-carry-question-day'
import { createKnife } from '@/tests/fixtures/knife'

const today = '2026-12-22'
const bugout = createKnife()
const mini = createKnife({ id: 'mini', name: 'Mini', brand: 'Kizer' })
const spare = createKnife({ id: 'spare', name: 'Spare', brand: 'Kizer' })
const sold = createKnife({ id: 'sold', name: 'Sold one', sold: true })

const mocks = vi.hoisted(() => ({
  showFeedback: vi.fn(),
  scheduleVaultBackup: vi.fn(),
}))
const ownedKnives = [bugout, mini, spare, sold]
vi.mock('@/components/providers/knives-provider', () => ({
  useKnives: () => ({ ownedKnives, ...mocks }),
}))

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('recentCarryLanes', () => {
  it('offers the last 30 days, yesterday first, without sold knives', () => {
    const lanes = recentCarryLanes(
      ownedKnives,
      [
        { knifeId: 'mini', day: '2026-12-21' },
        { knifeId: bugout.id, day: '2026-11-22' },
        { knifeId: bugout.id, day: '2026-12-10' },
        { knifeId: 'spare', day: '2026-11-21' },
        { knifeId: 'sold', day: '2026-12-20' },
      ],
      today,
    )
    expect(lanes.map(({ knife }) => knife.id)).toEqual(['mini', bugout.id])
  })
})

describe('carrySets', () => {
  const on = (day: string, ...ids: string[]) =>
    ids.map((knifeId) => ({ knifeId, day }))

  it('lists knives carried together on two or more days, most days first', () => {
    const sets = carrySets(
      ownedKnives,
      [
        ...on('2026-12-10', 'mini', bugout.id),
        ...on('2026-12-11', bugout.id, 'mini'),
        ...on('2026-12-12', bugout.id, 'mini'),
        ...on('2026-12-13', bugout.id, 'spare'),
        ...on('2026-12-14', bugout.id, 'spare'),
        ...on('2026-12-15', 'mini', 'spare'),
        ...on('2026-12-16', bugout.id),
      ],
      today,
    )
    expect(
      sets.map(({ knives, days }) => [knives.map(({ id }) => id), days]),
    ).toEqual([
      [[bugout.id, 'mini'], 3],
      [[bugout.id, 'spare'], 2],
    ])
  })

  it('leaves out the day itself, old days and sets with a sold knife', () => {
    expect(
      carrySets(
        ownedKnives,
        [
          ...on('2026-08-01', bugout.id, 'mini'),
          ...on('2026-12-21', bugout.id, 'mini'),
          ...on(today, bugout.id, 'mini'),
          ...on('2026-12-18', bugout.id, 'sold'),
          ...on('2026-12-19', bugout.id, 'sold'),
        ],
        today,
      ),
    ).toEqual([])
  })
})

describe('carryShelf', () => {
  const ids = (entries: CarryEntry[], atLeast: number) =>
    carryShelf(
      [...ownedKnives, createKnife({ id: 'pin', name: 'Pin', pinned: true })],
      entries,
      today,
      atLeast,
    ).map(({ id }) => id)

  it('fills up with older carries, then pinned knives', () => {
    const entries = [
      { knifeId: 'mini', day: '2026-12-21' },
      { knifeId: 'spare', day: '2026-06-01' },
    ]
    expect(ids(entries, 1)).toEqual(['mini'])
    expect(ids(entries, 2)).toEqual(['mini', 'spare'])
    expect(ids(entries, 6)).toEqual(['mini', 'spare', 'pin'])
  })

  it('keeps its order when a knife is logged, and adds one found by name', () => {
    const recent = [
      { knifeId: 'mini', day: '2026-12-21' },
      { knifeId: 'spare', day: '2026-12-20' },
    ]
    expect(ids([...recent, { knifeId: 'spare', day: today }], 2)).toEqual([
      'mini',
      'spare',
    ])
    expect(ids([...recent, { knifeId: bugout.id, day: today }], 2)).toEqual([
      'mini',
      'spare',
      bugout.id,
    ])
  })
})

describe('planCarryQuestion', () => {
  const now = new Date('2026-12-22T09:00:00Z')
  const sync = (
    list: SystemMessage[],
    day: string,
    { enabled = true, carried = false } = {},
  ) =>
    mergeSystemMessageChanges(
      list,
      planCarryQuestion(list, { day, enabled, carried }, now),
    )

  it('asks once a day and replaces the day before', () => {
    const first = sync([], '2026-12-21')
    expect(first).toMatchObject([{ kind: 'carry-question', key: '2026-12-21' }])
    expect(sync(first, '2026-12-21')).toEqual(first)
    expect(sync(first, today).map((row) => row.key)).toEqual([today])
  })

  it('does not ask on a logged day, and closes when a knife is logged', () => {
    expect(sync([], today, { carried: true })).toEqual([])
    const closed = sync(sync([], today), today, { carried: true })
    expect(closed[0].resolvedAt).toBe(now.toISOString())
    // Removing the carry later does not ask again.
    expect(sync(closed, today)).toEqual(closed)
  })

  it('stays closed for the day after “Not carrying today”', () => {
    const asked = sync([], today)
    const [skipped] = applySystemMessageAction(
      asked,
      { action: 'dismiss', ids: [asked[0].id] },
      now,
    )
    expect(sync([skipped], today)).toEqual([skipped])
  })

  it('ignores a device that is still on the previous day', () => {
    const asked = sync([], today)
    expect(sync(asked, '2026-12-21')).toEqual(asked)
  })

  it('removes an open question when it is switched off, not an answer', () => {
    const asked = sync([], today)
    expect(sync(asked, today, { enabled: false })).toEqual([])
    const answered = sync(asked, today, { carried: true })
    expect(sync(answered, today, { enabled: false })).toEqual(answered)
  })
})

describe('useCarryQuestionDay', () => {
  let visibility: DocumentVisibilityState
  beforeEach(() => {
    visibility = 'visible'
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(
      () => visibility,
    )
    vi.useFakeTimers({ now: new Date(2026, 11, 21, 23, 0) })
  })

  it('waits until 10:00 on a page that stays open and untouched', () => {
    const { result } = renderHook(() => useCarryQuestionDay())
    expect(result.current).toBe('2026-12-21')
    act(() => vi.advanceTimersByTime(10 * 3_600_000))
    expect(result.current).toBe('2026-12-21')
    act(() => vi.advanceTimersByTime(3_600_000 + 30_000))
    expect(result.current).toBe(today)
  })

  it('asks as soon as the collector comes back in the morning', () => {
    const { result } = renderHook(() => useCarryQuestionDay())
    visibility = 'hidden'
    vi.setSystemTime(new Date(2026, 11, 22, 7, 30))
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    expect(result.current).toBe('2026-12-21')
    visibility = 'visible'
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    expect(result.current).toBe(today)
  })

  it('asks on the first click or key press of a new day', () => {
    const { result } = renderHook(() => useCarryQuestionDay())
    act(() => vi.advanceTimersByTime(2 * 3_600_000))
    expect(result.current).toBe('2026-12-21')
    act(() => void window.dispatchEvent(new Event('pointerdown')))
    expect(result.current).toBe(today)
  })

  it('asks after the computer slept, even without a focus event', () => {
    const { result } = renderHook(() => useCarryQuestionDay())
    vi.setSystemTime(new Date(2026, 11, 22, 7, 30))
    act(() => vi.advanceTimersByTime(30_000))
    expect(result.current).toBe(today)
  })
})

describe('CarryQuestion', () => {
  let stored: CarryEntry[]
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 22, 12) })
    stored = [{ knifeId: 'mini', day: '2026-12-21' }]
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) =>
        init?.method === 'POST'
          ? Response.json(JSON.parse(String(init.body)))
          : Response.json({ entries: stored }),
      ),
    )
  })
  const posted = () =>
    vi
      .mocked(fetch)
      .mock.calls.flatMap(([, init]) =>
        init?.method === 'POST' ? [JSON.parse(String(init.body))] : [],
      )

  function renderQuestion() {
    const onStart = vi.fn()
    const onDone = vi.fn()
    const onSkip = vi.fn()
    const onCard = vi.fn()
    const { unmount } = render(
      <CarryProvider>
        <div onClick={onCard}>
          <CarryQuestion
            day={today}
            onStart={onStart}
            onDone={onDone}
            onSkip={onSkip}
          />
        </div>
        <p data-testid="answer">
          <CarryAnswer day={today} skipped={false} />
        </p>
      </CarryProvider>,
    )
    return { onStart, onDone, onSkip, onCard, unmount }
  }

  const tile = async (name: string) => {
    const button = await screen.findByRole('button', { name })
    await waitFor(() => expect(button).toBeEnabled())
    return button
  }

  it('logs several knives, one tap each, and closes with Done', async () => {
    stored.push({ knifeId: 'spare', day: '2026-12-20' })
    const { onStart, onDone, unmount } = renderQuestion()
    await userEvent.click(await tile('Mini'))
    expect(onStart).toHaveBeenCalledOnce()
    await userEvent.click(await tile('Spare'))
    await waitFor(() =>
      expect(posted()).toEqual([
        { knifeId: 'mini', day: today, carried: true },
        { knifeId: 'spare', day: today, carried: true },
      ]),
    )
    expect(
      await screen.findByText('Carrying Kizer Mini and Kizer Spare'),
    ).toBeInTheDocument()
    expect(onStart).toHaveBeenCalledOnce()
    expect(onDone).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'Done' }))
    unmount()
    expect(onDone).toHaveBeenCalledOnce()
  })

  it('takes a knife off again with a second tap', async () => {
    renderQuestion()
    await userEvent.click(await tile('Mini'))
    expect(await tile('Mini')).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(await tile('Mini'))
    expect(await tile('Mini')).toHaveAttribute('aria-pressed', 'false')
    await waitFor(() =>
      expect(posted().map(({ carried }) => carried)).toEqual([true, false]),
    )
    expect(
      screen.getByRole('button', { name: 'Not carrying today' }),
    ).toBeInTheDocument()
  })

  it('logs a usual pair with one tap', async () => {
    stored = ['2026-12-20', '2026-12-21'].flatMap((day) => [
      { knifeId: 'mini', day },
      { knifeId: 'spare', day },
    ])
    renderQuestion()
    await userEvent.click(
      await screen.findByRole('button', { name: /Mini \+ Spare/ }),
    )
    await waitFor(() =>
      expect(posted()).toEqual([
        { knifeId: 'mini', day: today, carried: true },
        { knifeId: 'spare', day: today, carried: true },
      ]),
    )
    expect(mocks.showFeedback).toHaveBeenCalledWith(
      'Logged Kizer Mini and Kizer Spare as carried today',
    )
    expect(await tile('Mini')).toHaveAttribute('aria-pressed', 'true')
  })

  it('counts leaving with a knife logged as done, and without one as nothing', async () => {
    const first = renderQuestion()
    await userEvent.click(await tile('Mini'))
    first.unmount()
    expect(first.onDone).toHaveBeenCalledOnce()

    const second = renderQuestion()
    second.unmount()
    expect(second.onDone).not.toHaveBeenCalled()
  })

  it('finds any other owned knife, and never opens the card around it', async () => {
    const { onCard } = renderQuestion()
    const field = await screen.findByRole('combobox', {
      name: 'Choose another knife',
    })
    await waitFor(() => expect(field).toBeEnabled())
    await userEvent.click(field)
    expect(await screen.findAllByRole('option')).toHaveLength(3)
    await userEvent.type(field, 'spare')
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1))
    await userEvent.click(screen.getByRole('option', { name: /Spare/ }))
    await waitFor(() =>
      expect(posted()).toEqual([
        { knifeId: 'spare', day: today, carried: true },
      ]),
    )
    expect(onCard).not.toHaveBeenCalled()
  })

  it('can be answered with no knife', async () => {
    const { onSkip } = renderQuestion()
    await userEvent.click(
      await screen.findByRole('button', { name: 'Not carrying today' }),
    )
    expect(onSkip).toHaveBeenCalledOnce()
    expect(posted()).toEqual([])
  })
})
