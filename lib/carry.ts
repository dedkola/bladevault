import type { Knife } from '@/lib/data'

/** One knife carried on one calendar day. A knife counts once per day. */
export type CarryEntry = {
  knifeId: string
  /** The collector's local day, YYYY-MM-DD. Never a moment in time. */
  day: string
}

export type CarryChange = CarryEntry & {
  /** True logs the day, false removes it. Repeating a change is harmless. */
  carried: boolean
}

const DAY_MS = 86_400_000
// A browser can be up to 14 hours ahead of the server's UTC day.
const MAX_CLOCK_AHEAD_MS = 14 * 60 * 60 * 1000

function dayNumber(day: string): number {
  return Date.parse(`${day}T00:00:00Z`) / DAY_MS
}

export function isCarryDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false
  const time = Date.parse(`${value}T00:00:00Z`)
  return (
    Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value
  )
}

/** Whether `day` has not started anywhere on Earth yet. */
export function isFutureCarryDay(day: string, now: Date = new Date()): boolean {
  return (
    day >
    new Date(now.getTime() + MAX_CLOCK_AHEAD_MS).toISOString().slice(0, 10)
  )
}

/** Checks a change from a request; throws with a message for the user. */
export function parseCarryChange(
  body: unknown,
  now: Date = new Date(),
): CarryChange {
  const { knifeId, day, carried } = (
    body && typeof body === 'object' ? body : {}
  ) as Record<string, unknown>
  if (typeof knifeId !== 'string' || !knifeId.trim())
    throw new Error('Choose a knife')
  if (!isCarryDay(day)) throw new Error('day must be a date like 2026-01-31')
  if (typeof carried !== 'boolean')
    throw new Error('carried must be true or false')
  if (carried && isFutureCarryDay(day, now))
    throw new Error('A carry cannot be logged for a future day')
  return { knifeId, day, carried }
}

/** Only a knife the collector has can be carried. */
export function canCarry(
  knife: Pick<Knife, 'sold'> & { wishlistOnly?: boolean },
): boolean {
  return !knife.sold && knife.wishlistOnly !== true
}

/** Whole calendar days from `day` to `today`; never negative. */
export function daysSinceCarry(day: string, today: string): number {
  return Math.max(0, dayNumber(today) - dayNumber(day))
}

export function carryAgo(days: number): string {
  if (days === 0) return 'today'
  if (days === 1) return 'yesterday'
  return `${days} days ago`
}

/** The calendar day `offset` days after `day`. */
export function shiftCarryDay(day: string, offset: number): string {
  return new Date((dayNumber(day) + offset) * DAY_MS).toISOString().slice(0, 10)
}

/** Every calendar day between two days, both included, oldest first. */
export function carryDaysBetween(first: string, second: string): string[] {
  const [from, to] = first <= second ? [first, second] : [second, first]
  return Array.from({ length: dayNumber(to) - dayNumber(from) + 1 }, (_, i) =>
    shiftCarryDay(from, i),
  )
}

/** Days in a row on which one knife was carried. */
export type CarryRun = { start: string; end: string; days: number }

/** Joins single days into runs, oldest first. */
export function carryRuns(days: Iterable<string>): CarryRun[] {
  const runs: CarryRun[] = []
  for (const day of [...new Set(days)].sort()) {
    const last = runs.at(-1)
    if (last && shiftCarryDay(last.end, 1) === day) {
      last.end = day
      last.days += 1
    } else runs.push({ start: day, end: day, days: 1 })
  }
  return runs
}

/** One carried knife with every day it was carried. */
export type CarryLane<T> = {
  knife: T
  days: ReadonlySet<string>
  firstDay: string
  lastDay: string
}

/** Knives with a carry, most recently carried first. */
export function buildCarryLanes<T extends Pick<Knife, 'id'>>(
  knives: readonly T[],
  entries: readonly CarryEntry[],
): CarryLane<T>[] {
  const daysById = new Map<string, Set<string>>()
  for (const { knifeId, day } of entries) {
    const days = daysById.get(knifeId)
    if (days) days.add(day)
    else daysById.set(knifeId, new Set([day]))
  }
  return knives
    .flatMap((knife) => {
      const days = daysById.get(knife.id)
      if (!days) return []
      const sorted = [...days].sort()
      return { knife, days, firstDay: sorted[0], lastDay: sorted.at(-1)! }
    })
    .sort(
      (left, right) =>
        right.lastDay.localeCompare(left.lastDay) ||
        right.days.size - left.days.size ||
        left.knife.id.localeCompare(right.knife.id),
    )
}

/** How far back the daily carry question looks for knives to offer. */
export const CARRY_QUESTION_DAYS = 30

/**
 * Knives the daily carry question offers for `day`: everything carried in the
 * days before it, most recent first, so yesterday's knife leads.
 */
export function recentCarryLanes<
  T extends Pick<Knife, 'id' | 'sold'> & { wishlistOnly?: boolean },
>(
  knives: readonly T[],
  entries: readonly CarryEntry[],
  day: string,
): CarryLane<T>[] {
  const from = shiftCarryDay(day, -CARRY_QUESTION_DAYS)
  return buildCarryLanes(
    knives.filter(canCarry),
    entries.filter((entry) => entry.day >= from && entry.day < day),
  )
}

/** "Dec 5" for a carry day. */
export function formatCarryDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
  })
}

/** What is in the pocket now and for how long, in a sentence or two. */
export function describeCarry(
  lanes: readonly CarryLane<Pick<Knife, 'id' | 'name'>>[],
  today: string,
): string {
  const lastDay = lanes.reduce(
    (last, lane) => (lane.lastDay > last ? lane.lastDay : last),
    '',
  )
  if (!lastDay) return ''
  const isToday = lastDay === today
  const current = lanes
    .filter((lane) => lane.lastDay === lastDay)
    .map(({ knife, days }) => ({
      name: knife.name || 'Untitled knife',
      run: carryRuns(days).at(-1)!,
    }))
    .sort((left, right) => right.run.days - left.run.days)
  const longest = current[0].run
  const together = current.filter(({ run }) => run.days === longest.days)
  const names =
    together.length > 2
      ? `${together[0].name} and ${together.length - 1} others`
      : together.map(({ name }) => name).join(' and ')
  const many = together.length > 1

  const lead = isToday ? '' : 'Nothing logged for today yet. '
  if (longest.days === 1)
    return isToday
      ? `${names} ${many ? 'are' : 'is'} in your pocket today.`
      : `${lead}You last carried ${names} on ${formatCarryDay(lastDay)}.`

  const joined = current
    .slice(together.length, together.length + 2)
    .map(({ name, run }) => ` ${name} joined on ${formatCarryDay(run.start)}.`)
    .join('')
  return isToday
    ? `${names} ${many ? 'have' : 'has'} been in your pocket every day since ${formatCarryDay(longest.start)}, ${longest.days} days in a row.${joined}`
    : `${lead}${names} ${many ? 'were' : 'was'} in your pocket ${longest.days} days in a row, until ${formatCarryDay(lastDay)}.`
}
