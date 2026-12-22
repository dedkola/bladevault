import type { Knife } from '@/lib/data'
import { USD_RATES } from '@/lib/collection-value'
import { parsePrice, type ParsedPrice } from '@/lib/lumen-collection'
import { purchasePrice } from '@/lib/purchase'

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

/** Days without a carry after which a knife counts as resting. */
export const CARRY_REST_DAYS = 90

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

/** The price behind cost per carry: the price paid, or the regular price. */
function carryPrice(
  knife: Pick<Knife, 'specs'>,
  collectionCurrency: string,
): ParsedPrice | null {
  return (
    purchasePrice(knife, collectionCurrency) ??
    parsePrice(knife.specs.price, collectionCurrency)
  )
}

export type CarryCost = {
  price: number
  perCarry: number
  currency: string
}

function carryCost(
  knife: Pick<Knife, 'specs'>,
  count: number,
  collectionCurrency: string,
): CarryCost | null {
  const price = carryPrice(knife, collectionCurrency)
  if (!price || !(price.amount > 0)) return null
  return {
    price: price.amount,
    perCarry: price.amount / count,
    currency: price.currency || collectionCurrency,
  }
}

export type CarriedKnife<T> = {
  knife: T
  count: number
  lastDay: string
  daysSince: number
  cost: CarryCost | null
}

export type CarrySummary<T> = {
  /** Every carry of a knife still in the vault. */
  carries: number
  /** Days with at least one carry. */
  days: number
  /** Knives with a carry, most carried first. */
  mostCarried: CarriedKnife<T>[]
  /** Knives with a readable price, cheapest carry first. */
  lowestCost: CarriedKnife<T>[]
  /** Carried before, but not for CARRY_REST_DAYS; longest rest first. */
  resting: CarriedKnife<T>[]
  /** Knives that could be carried and never were. */
  neverCarried: T[]
  /** Knife ids per day, in the order they were logged. */
  byDay: Map<string, string[]>
}

export function summarizeCarry<
  T extends Pick<Knife, 'id' | 'name' | 'brand' | 'sold' | 'specs'> & {
    wishlistOnly?: boolean
  },
>(
  knives: readonly T[],
  entries: readonly CarryEntry[],
  today: string,
  collectionCurrency: string = 'USD',
): CarrySummary<T> {
  const knivesById = new Map(knives.map((knife) => [knife.id, knife]))
  const byDay = new Map<string, string[]>()
  const totals = new Map<string, { count: number; lastDay: string }>()
  let carries = 0
  for (const { knifeId, day } of entries) {
    if (!knivesById.has(knifeId)) continue
    carries += 1
    byDay.set(day, [...(byDay.get(day) ?? []), knifeId])
    const total = totals.get(knifeId)
    totals.set(knifeId, {
      count: (total?.count ?? 0) + 1,
      lastDay: total && total.lastDay > day ? total.lastDay : day,
    })
  }

  const carried = [...totals].map(([id, { count, lastDay }]) => {
    const knife = knivesById.get(id)!
    return {
      knife,
      count,
      lastDay,
      daysSince: daysSinceCarry(lastDay, today),
      cost: carryCost(knife, count, collectionCurrency),
    }
  })
  // Prices are compared in one currency but always shown in their own.
  const comparable = ({ cost }: CarriedKnife<T>) =>
    cost!.perCarry * (USD_RATES[cost!.currency] ?? 1)

  return {
    carries,
    days: byDay.size,
    mostCarried: [...carried].sort(
      (left, right) =>
        right.count - left.count ||
        right.lastDay.localeCompare(left.lastDay) ||
        left.knife.id.localeCompare(right.knife.id),
    ),
    lowestCost: carried
      .filter((item) => item.cost)
      .sort(
        (left, right) =>
          comparable(left) - comparable(right) ||
          left.knife.id.localeCompare(right.knife.id),
      ),
    resting: carried
      .filter(
        (item) => canCarry(item.knife) && item.daysSince >= CARRY_REST_DAYS,
      )
      .sort(
        (left, right) =>
          right.daysSince - left.daysSince ||
          left.knife.id.localeCompare(right.knife.id),
      ),
    neverCarried: knives.filter(
      (knife) => canCarry(knife) && !totals.has(knife.id),
    ),
    byDay,
  }
}

export function formatCarryMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
    }).format(amount)
  } catch {
    return `${amount.toFixed(2)} ${currency}`.trim()
  }
}
