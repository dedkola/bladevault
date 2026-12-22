/**
 * One order from a single store: what the wishlist knives it sells cost
 * together, and how much more that is than each knife's best price.
 * Shipping and tax are unknown, so no figure here includes them.
 */
import type { KnifeStoreEntry } from '@/lib/price-monitor/shared'
import type { WishlistStorePrice } from '@/lib/wishlist'

/** A wishlist knife and the stores selling it now. */
export type OrderKnife = {
  /** The currency of `prices`. */
  currency: string | null
  /** From `wishlistStorePrices`: cheapest first, one per store. */
  prices: readonly WishlistStorePrice[]
}

export type StoreOrder = {
  /** Knives the store sells now, in the order's currency. */
  count: number
  totalMinor: number
  /** What the same knives cost, each at its cheapest store. */
  bestMinor: number
  /** `totalMinor` over `bestMinor`, never negative. */
  extraMinor: number
  /** Knives another store sells for less. */
  cheaperElsewhere: number
  /** Knives the store sells in another currency, left out of the sums. */
  otherCurrency: number
}

export type OrderStore = StoreOrder & { key: string; label: string }

/** The store's price for the knife, or null when it does not sell it now. */
export function storePriceFor(
  knife: OrderKnife,
  storeKey: string,
): WishlistStorePrice | null {
  return knife.prices.find((price) => price.key === storeKey) ?? null
}

/** The knives of `knives` that the store sells now, as one order. */
export function storeOrder(
  knives: readonly OrderKnife[],
  storeKey: string,
  currency: string,
): StoreOrder {
  const order: StoreOrder = {
    count: 0,
    totalMinor: 0,
    bestMinor: 0,
    extraMinor: 0,
    cheaperElsewhere: 0,
    otherCurrency: 0,
  }
  for (const knife of knives) {
    const price = storePriceFor(knife, storeKey)
    if (!price) continue
    if (knife.currency !== currency) {
      order.otherCurrency += 1
      continue
    }
    const best = knife.prices[0].priceMinor
    order.count += 1
    order.totalMinor += price.priceMinor
    order.bestMinor += best
    if (price.priceMinor > best) order.cheaperElsewhere += 1
  }
  order.extraMinor = order.totalMinor - order.bestMinor
  return order
}

/** Every store selling one of the knives, the one with the most first. */
export function orderStores(
  knives: readonly OrderKnife[],
  currency: string,
): OrderStore[] {
  const labels = new Map<string, string>()
  for (const knife of knives)
    for (const price of knife.prices) labels.set(price.key, price.label)
  return [...labels]
    .map(([key, label]) => ({
      key,
      label,
      ...storeOrder(knives, key, currency),
    }))
    .sort(
      (a, b) =>
        b.count - a.count ||
        a.extraMinor - b.extraMinor ||
        a.label.localeCompare(b.label),
    )
}

/** Why a knife the store carries can't be ordered there now. */
export const LEFT_OUT_REASONS = [
  'sold_out',
  'no_price',
  'other_currency',
  'paused',
  'variant',
] as const
export type LeftOutReason = (typeof LEFT_OUT_REASONS)[number]

/**
 * Why a knife `storePriceFor` finds no price for is missing from the store's
 * order, or null when the store does not carry it at all.
 */
export function leftOutReason(
  entries: readonly KnifeStoreEntry[] | undefined,
  storeKey: string,
): LeftOutReason | null {
  const entry = entries?.find((item) => item.laneKey === storeKey)
  if (entry?.state === 'variant') return 'variant'
  if (entry?.state !== 'listed' || !entry.source) return null
  const { enabled, availability, priceMinor, currency, priceGone } =
    entry.source
  if (!enabled) return 'paused'
  if (availability === 'out_of_stock') return 'sold_out'
  if (priceMinor === null || !currency || priceGone) return 'no_price'
  return 'other_currency'
}
