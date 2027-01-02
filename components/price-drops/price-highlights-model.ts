import type { MonitoredSource } from '@/lib/price-monitor/insights'
import type { PriceMonitorScopeKind } from '@/lib/settings-shared'
import {
  groupByKnife,
  hasBuyablePrice,
  isBelowPaid,
  vsPaid,
} from './price-table-model'

/**
 * The card on top of Price Drops: the best prices now, what changed lately
 * and whether the checks run. Pure functions, judged per knife: a knife's
 * stores are one item.
 */

const HOUR_MS = 60 * 60 * 1000
export const DAY_MS = 24 * HOUR_MS

export type Deal = {
  /** The store with the knife's best price now. */
  source: MonitoredSource
  /** How far below the regular price it is, in percent. */
  pct: number
}

/** Knives sold below their regular price, the biggest discount first. */
export function bestDeals(sources: MonitoredSource[]): Deal[] {
  return groupByKnife(sources)
    .filter(({ lead }) => isBelowPaid(lead))
    .map(({ lead }) => ({ source: lead, pct: -vsPaid(lead)!.pct }))
    .sort(
      (a, b) =>
        b.pct - a.pct || a.source.knife.name.localeCompare(b.source.knife.name),
    )
}

export type MoveKind = 'down' | 'back' | 'up'

const MOVE_KIND: Partial<Record<MonitoredSource['result'], MoveKind>> = {
  drop: 'down',
  restocked: 'back',
  increase: 'up',
}
const MOVE_ORDER: Record<MoveKind, number> = { down: 0, back: 1, up: 2 }

const moveTime = (source: MonitoredSource) =>
  source.changedAt ?? source.restockedAt

/**
 * Whether a store's change matters to a buyer of the knife: a drop or a
 * restock only when no other store sells it cheaper, a rise only when the
 * knife can no longer be bought at the earlier price.
 */
function changesBestPrice(
  source: MonitoredSource,
  kind: MoveKind,
  stores: MonitoredSource[],
): boolean {
  const others = stores.filter(
    (other) =>
      other !== source &&
      hasBuyablePrice(other) &&
      other.result !== 'pending' &&
      other.currency === source.currency,
  )
  if (kind === 'up')
    return (
      source.previousPriceMinor !== null &&
      others.every((other) => other.priceMinor! > source.previousPriceMinor!)
    )
  if (source.priceMinor === null) return false
  return others.every((other) =>
    kind === 'down'
      ? other.priceMinor! >= source.priceMinor!
      : other.priceMinor! > source.priceMinor!,
  )
}

export type PriceMove = {
  kind: MoveKind
  /**
   * Versions of one model that moved the same way at one store, cheapest
   * first; usually a single knife.
   */
  sources: MonitoredSource[]
  /** The newest of their changes. */
  at: string
}

/**
 * Price and stock changes since a moment: drops, then restocks, then rises,
 * newest first. Each knife appears once.
 */
export function recentMoves(
  sources: MonitoredSource[],
  since: number,
): PriceMove[] {
  const moves = new Map<string, PriceMove>()
  for (const { sources: stores } of groupByKnife(sources)) {
    const [best] = stores
      .flatMap((source) => {
        const kind = MOVE_KIND[source.result]
        const at = moveTime(source)
        return kind &&
          at &&
          Date.parse(at) >= since &&
          changesBestPrice(source, kind, stores)
          ? [{ source, kind, at }]
          : []
      })
      .sort(
        (a, b) =>
          MOVE_ORDER[a.kind] - MOVE_ORDER[b.kind] || b.at.localeCompare(a.at),
      )
    if (!best) continue
    const { source, kind, at } = best
    const key = JSON.stringify([
      kind,
      source.laneKey,
      source.knife.brand,
      source.knife.name,
    ])
    const move = moves.get(key)
    if (!move) moves.set(key, { kind, sources: [source], at })
    else {
      move.sources.push(source)
      if (at > move.at) move.at = at
    }
  }
  for (const move of moves.values())
    move.sources.sort((a, b) => (a.priceMinor ?? 0) - (b.priceMinor ?? 0))
  return [...moves.values()].sort(
    (a, b) =>
      MOVE_ORDER[a.kind] - MOVE_ORDER[b.kind] || b.at.localeCompare(a.at),
  )
}

/** "9 up, none down, 1 back in stock", counted in knives. */
export function movesSummary(moves: PriceMove[]): string {
  const count = (kind: MoveKind) =>
    moves
      .filter((move) => move.kind === kind)
      .reduce((sum, move) => sum + move.sources.length, 0)
  const back = count('back')
  return [
    `${count('up') || 'none'} up`,
    `${count('down') || 'none'} down`,
    ...(back ? [`${back} back in stock`] : []),
  ].join(', ')
}

export type DayChecks = {
  /** Calendar day where the checks run, "2027-01-02". */
  day: string
  checks: number
  /** A whole day without a check, after checks had begun. */
  gap: boolean
}

/** Calendar day of a moment in a time zone, as "2027-01-02". */
export function dayIn(time: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(time)
}

const shiftDay = (day: string, days: number) =>
  new Date(dayStart(day) + days * DAY_MS).toISOString().slice(0, 10)

/**
 * Checks per day over the last `count` days, today last. Today and the days
 * before checks began (`firstDay`) are never a gap.
 */
export function checksPerDay(
  daily: readonly { day: string; checks: number }[],
  {
    today,
    firstDay,
    count,
  }: { today: string; firstDay: string | null; count: number },
): DayChecks[] {
  const totals = new Map<string, number>()
  for (const { day, checks } of daily)
    totals.set(day, (totals.get(day) ?? 0) + checks)
  const began = [firstDay, ...totals.keys()]
    .filter((day) => day !== null)
    .sort()[0]
  return Array.from({ length: count }, (_, index) => {
    const day = shiftDay(today, index - count + 1)
    const checks = totals.get(day) ?? 0
    return {
      day,
      checks,
      gap: !checks && day !== today && began !== undefined && day > began,
    }
  })
}

const DAY_FORMAT = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})
const dayStart = (day: string) => Date.parse(`${day}T00:00:00Z`)

/** "Dec 29" */
export const shortDay = (day: string) => DAY_FORMAT.format(dayStart(day))

/** "Dec 29 – 30", or "5 days" when they do not follow each other. */
export function gapLabel(days: readonly DayChecks[]): string | null {
  const gaps = days.filter((day) => day.gap).map((day) => dayStart(day.day))
  if (!gaps.length) return null
  const first = gaps[0]
  const last = gaps[gaps.length - 1]
  return last - first === (gaps.length - 1) * DAY_MS
    ? DAY_FORMAT.formatRange(first, last)
    : `${gaps.length} days`
}

/** Recent checks this much of the collection no longer count as a catch-up. */
const CAUGHT_UP_SHARE = 0.9
/** A gap this many days back, today not counted, is still being caught up. */
const CATCH_UP_DAYS = 3
/** Due links without any check for this long are called waiting. */
const WAITING_MS = 3 * HOUR_MS

/** Days off right before now that the checks are still catching up on. */
function daysOff(days: readonly DayChecks[]): number {
  const past = days.slice(0, -1)
  const last = past.findLastIndex((day) => day.gap)
  if (last === -1 || past.length - last > CATCH_UP_DAYS) return 0
  const before = past.slice(0, last).findLastIndex((day) => !day.gap)
  return last - before
}

/** The parts of the queue the status reads. */
export type StatusQueue = {
  enabled: boolean
  /** Scheduled links due now, waiting for their store's turn. */
  backlog?: number
  round: { knives: number; done: number } | null
  lanes: {
    laneKey: string
    checking: boolean
    last24h: { checks: number }
  }[]
  scope?: { kind: PriceMonitorScopeKind }
}

export type CheckStatus = { done: number; knives: number } & (
  | { kind: 'unknown' | 'off' | 'waiting' | 'running' }
  | { kind: 'nothing'; scope: PriceMonitorScopeKind | null }
  /** Check all now, with its own progress in `done` of `knives`. */
  | { kind: 'all' }
  | { kind: 'attention'; pages: number }
  | { kind: 'catching-up'; daysOff: number }
)

/**
 * Whether prices are being checked, as one answer. `done` counts the knives
 * with a store checked in the last 24 hours.
 */
export function checkStatus({
  sources,
  queue,
  days,
  attention,
  now,
}: {
  sources: readonly MonitoredSource[]
  /** Null until the queue answers. */
  queue: StatusQueue | null
  days: readonly DayChecks[]
  /** Store pages that need the user. */
  attention: number
  now: number
}): CheckStatus {
  const knives = new Map<string, number>()
  let last = 0
  for (const source of sources) {
    const at = source.lastCheckedAt ? Date.parse(source.lastCheckedAt) : 0
    knives.set(source.knife.id, Math.max(knives.get(source.knife.id) ?? 0, at))
    last = Math.max(last, at)
  }
  const counts = {
    done: [...knives.values()].filter((at) => now - at <= DAY_MS).length,
    knives: knives.size,
  }
  if (!queue) return { kind: 'unknown', ...counts }
  if (!queue.enabled) return { kind: 'off', ...counts }
  if (!knives.size)
    return { kind: 'nothing', scope: queue.scope?.kind ?? null, ...counts }
  if (queue.round)
    return {
      kind: 'all',
      done: Math.min(queue.round.done, queue.round.knives),
      knives: queue.round.knives,
    }
  if (
    queue.backlog &&
    now - last > WAITING_MS &&
    !queue.lanes.some((lane) => lane.checking)
  )
    return { kind: 'waiting', ...counts }
  if (attention) return { kind: 'attention', pages: attention, ...counts }
  const off = daysOff(days)
  if (off && counts.done < counts.knives * CAUGHT_UP_SHARE)
    return { kind: 'catching-up', daysOff: off, ...counts }
  return { kind: 'running', ...counts }
}
