/**
 * What a knife was bought for (`specs.pricePaid`), next to its regular price
 * (`specs.price`). Pure and client-safe. In `lib/price-monitor/` the names
 * `paid`, `paidMinor` and `belowPaid` mean the regular price, not this one.
 */
import type { Knife } from '@/lib/data'
import {
  formatCollectionPrice,
  parsePrice,
  type ParsedPrice,
} from '@/lib/lumen-collection'
import { formatMoney, toMinorUnits } from '@/lib/price-monitor/money'

/** How long after a purchase a lower store price is worth a warning. */
export const PURCHASE_WATCH_DAYS = 30
/** How far below the price paid a store must be, in percent. */
export const PURCHASE_ALERT_PERCENT = 3

const DAY_MS = 86_400_000

type PricedKnife = {
  specs: Pick<Knife['specs'], 'price' | 'pricePaid'>
}

/** What the knife cost: the price paid, or the regular price without one. */
export function knifeCostText(knife: PricedKnife): string {
  return knife.specs.pricePaid?.trim() || knife.specs.price?.trim() || ''
}

/**
 * The price paid with its currency. A bare number is in the regular price's
 * currency, or the collection currency when that has none either, so every
 * screen and alert reads it the same way.
 */
export function purchasePrice(
  knife: PricedKnife,
  collectionCurrency: string = 'USD',
): ParsedPrice | null {
  const paid = parsePrice(knife.specs.pricePaid, collectionCurrency)
  if (!paid || !(paid.amount > 0)) return null
  const regular = parsePrice(knife.specs.price, collectionCurrency)
  return {
    amount: paid.amount,
    currency: paid.currency || regular?.currency || collectionCurrency,
  }
}

export type PurchaseSaving = {
  /** Regular price minus the price paid; negative when more was paid. */
  minor: number
  /** Whole percent of the regular price, without a sign. */
  percent: number
  currency: string
}

/**
 * The price paid against the regular price. Null when either is missing or
 * they are in different currencies: nothing is converted. A price without a
 * currency is taken as the other one's.
 */
export function purchaseSaving(
  knife: PricedKnife,
  collectionCurrency: string = 'USD',
): PurchaseSaving | null {
  const paid = purchasePrice(knife, collectionCurrency)
  const regular = parsePrice(knife.specs.price, collectionCurrency)
  if (!paid || !regular || !(regular.amount > 0)) return null
  const { currency } = paid
  if ((regular.currency || currency) !== currency) return null
  const regularMinor = toMinorUnits(regular.amount, currency)
  const minor = regularMinor - toMinorUnits(paid.amount, currency)
  return {
    minor,
    percent: Math.round((Math.abs(minor) / regularMinor) * 100),
    currency,
  }
}

/** "$19.75 (25%)": the difference without a sign. */
export function purchaseSavingText(saving: PurchaseSaving): string {
  return `${formatMoney(Math.abs(saving.minor), saving.currency)} (${saving.percent}%)`
}

/** A typed price for display; a bare number gets the collection currency. */
export function displayPrice(
  text: string,
  collectionCurrency: string = 'USD',
): string {
  return /^[\d\s.,']+$/.test(text.trim())
    ? formatTypedNumber(text, collectionCurrency)
    : formatCollectionPrice(text, collectionCurrency)
}

function formatTypedNumber(text: string, currency: string): string {
  const price = parsePrice(text)
  return price
    ? formatMoney(toMinorUnits(price.amount, currency), currency)
    : text
}

/** The price paid for display. */
export function purchasePriceText(
  knife: PricedKnife,
  collectionCurrency: string = 'USD',
): string {
  return displayPrice(
    knife.specs.pricePaid ?? '',
    purchasePrice(knife, collectionCurrency)?.currency ?? collectionCurrency,
  )
}

/**
 * Start of the purchase day, to compare with event times as ISO text: a
 * purchase dated by day is stored as noon UTC, after that day's checks.
 */
export function purchaseDayStart(boughtAt: string): string {
  return `${boughtAt.slice(0, 10)}T00:00:00.000Z`
}

/** Whole calendar days since the purchase, on the reader's calendar. */
export function daysSincePurchase(boughtAt: string, now: Date): number {
  const day = (date: Date) =>
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS
  return Math.max(0, day(now) - day(new Date(boughtAt)))
}

/** Whether `at` falls inside the watch that starts with the purchase. */
export function isWithinPurchaseWatch(boughtAt: string, at: number): boolean {
  const start = Date.parse(boughtAt)
  return (
    Number.isFinite(start) &&
    // A day of slack for time zones; a later date is a mistake, not a watch.
    at > start - 2 * DAY_MS &&
    at < start + PURCHASE_WATCH_DAYS * DAY_MS
  )
}

/**
 * The price paid of an owned knife bought in the last PURCHASE_WATCH_DAYS,
 * dated by when it joined the collection. Null when there is nothing to
 * watch: no readable price paid, sold, or still a planned purchase.
 */
export function watchedPurchase(
  knife: PricedKnife & Pick<Knife, 'addedAt' | 'sold' | 'wishlistOnly'>,
  now: number,
  collectionCurrency: string = 'USD',
): ParsedPrice | null {
  if (knife.sold || knife.wishlistOnly) return null
  if (!isWithinPurchaseWatch(knife.addedAt, now)) return null
  return purchasePrice(knife, collectionCurrency)
}

/** The price paid in minor units, when it is in `currency`. */
export function purchaseMinorIn(
  paid: ParsedPrice | null,
  currency: string | null,
): number | null {
  return paid && paid.currency === currency
    ? toMinorUnits(paid.amount, currency)
    : null
}

/** Whether a store price is far enough below the price paid to warn about. */
export function isCheaperThanPaid(
  priceMinor: number,
  purchaseMinor: number,
): boolean {
  return priceMinor * 100 <= purchaseMinor * (100 - PURCHASE_ALERT_PERCENT)
}
