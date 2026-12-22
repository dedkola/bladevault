import type { Knife } from '@/lib/data'
import { parsePrice } from '@/lib/lumen-collection'
import {
  formatMoney,
  fromMinorUnits,
  toMinorUnits,
} from '@/lib/price-monitor/money'
import { purchasePrice, purchaseSaving } from '@/lib/purchase'

/**
 * Approximate value of one unit of each currency in US dollars. Prices are
 * free text the collector typed or a shop listed, so Insights only needs a
 * ballpark total; update these now and then rather than fetching live rates,
 * which keeps the total working offline and in the static demo.
 *
 * ECB reference rates (via Banque de France) for 2026-12-04; RUB, UAH and
 * TWD are not published there and are approximate.
 */
export const USD_RATES_AS_OF = '2026-12-04'
export const USD_RATES: Readonly<Record<string, number>> = {
  USD: 1,
  EUR: 1.08,
  GBP: 1.29,
  CHF: 1.17,
  CAD: 0.701,
  AUD: 0.657,
  NZD: 0.537,
  JPY: 0.00621,
  CNY: 0.15,
  HKD: 0.128,
  TWD: 0.031,
  KRW: 0.000758,
  SGD: 0.771,
  INR: 0.0108,
  SEK: 0.0961,
  NOK: 0.1,
  DKK: 0.145,
  PLN: 0.243,
  CZK: 0.0443,
  HUF: 0.00292,
  TRY: 0.0196,
  ILS: 0.304,
  ZAR: 0.0572,
  MXN: 0.0505,
  BRL: 0.175,
  UAH: 0.024,
  RUB: 0.0125,
}

export type CollectionValueUsd = {
  /** Sum of every recognised price, in US dollars. */
  total: number
  /** Knives whose price was added to the total. */
  pricedCount: number
  /** Of those, knives priced in another currency and converted. */
  convertedCount: number
  /** Knives with a price that could not be read or converted. */
  skippedCount: number
  /** Knives counted toward the value: owned and not marked sold. */
  knifeCount: number
}

/**
 * Totals the recorded prices of the knives still in the collection, in US
 * dollars. Sold knives are left out. Prices without a currency mark, or in a
 * currency without a rate, are skipped and counted so the UI can say so.
 */
export function summarizeCollectionValueUsd(
  knives: Pick<Knife, 'sold' | 'specs'>[],
): CollectionValueUsd {
  const summary: CollectionValueUsd = {
    total: 0,
    pricedCount: 0,
    convertedCount: 0,
    skippedCount: 0,
    knifeCount: 0,
  }
  for (const knife of knives) {
    if (knife.sold) continue
    summary.knifeCount += 1
    const price = parsePrice(knife.specs.price)
    if (!price) continue
    const rate = USD_RATES[price.currency]
    if (!rate) {
      summary.skippedCount += 1
      continue
    }
    summary.total += price.amount * rate
    summary.pricedCount += 1
    if (price.currency !== 'USD') summary.convertedCount += 1
  }
  return summary
}

export type CollectionTotal = CollectionValueUsd & {
  /** Currency of `total`: the collection currency from Settings. */
  currency: string
  /** Knives priced in another currency, left out because nothing is converted. */
  otherCurrencyCount: number
}

/**
 * Totals the collection in the collection currency from Settings. USD keeps
 * the converted total of `summarizeCollectionValueUsd`. Any other currency is
 * display only: prices read as that currency (see `parsePrice`) are summed
 * and knives priced in a different currency are counted, never converted.
 */
export function summarizeCollectionTotal(
  knives: Pick<Knife, 'sold' | 'specs'>[],
  currency: string = 'USD',
): CollectionTotal {
  if (currency === 'USD') {
    return {
      ...summarizeCollectionValueUsd(knives),
      currency,
      otherCurrencyCount: 0,
    }
  }
  const summary: CollectionTotal = {
    currency,
    total: 0,
    pricedCount: 0,
    convertedCount: 0,
    otherCurrencyCount: 0,
    skippedCount: 0,
    knifeCount: 0,
  }
  for (const knife of knives) {
    if (knife.sold) continue
    summary.knifeCount += 1
    const price = parsePrice(knife.specs.price, currency)
    if (!price) continue
    if (price.currency !== currency) {
      summary.otherCurrencyCount += 1
      continue
    }
    summary.total += price.amount
    summary.pricedCount += 1
  }
  return summary
}

/** One line under the total: coverage, then conversions and skips. */
export function describeCollectionValue(
  value: CollectionValueUsd & { otherCurrencyCount?: number },
): string {
  if (!value.knifeCount) return 'No knives in the collection'
  const parts = [`${value.pricedCount} of ${value.knifeCount} knives priced`]
  if (value.convertedCount) {
    parts.push(`${value.convertedCount} converted`)
  }
  if (value.otherCurrencyCount) {
    parts.push(
      `${value.otherCurrencyCount} in ${value.otherCurrencyCount === 1 ? 'another currency' : 'other currencies'}`,
    )
  }
  if (value.skippedCount) {
    parts.push(`${value.skippedCount} in an unknown currency`)
  }
  return parts.join(' · ')
}

export type CollectionPurchases = {
  currency: string
  /** Knives with a price paid that could be added up. */
  count: number
  total: number
  /** Regular prices minus prices paid, where both are comparable. */
  saved: number
}

/**
 * What was paid for the knives still in the collection, where recorded. As
 * with the total, only a USD collection converts other currencies.
 */
export function summarizeCollectionPurchases(
  knives: Pick<Knife, 'sold' | 'specs'>[],
  currency: string = 'USD',
): CollectionPurchases {
  const summary = { currency, count: 0, total: 0, saved: 0 }
  for (const knife of knives) {
    if (knife.sold) continue
    const paid = purchasePrice(knife, currency)
    if (!paid) continue
    const saving = purchaseSaving(knife, currency)
    const paidIn = paid.currency
    const rate =
      paidIn === currency ? 1 : currency === 'USD' ? USD_RATES[paidIn] : 0
    if (!rate) continue
    summary.count += 1
    summary.total += paid.amount * rate
    if (saving) summary.saved += fromMinorUnits(saving.minor, paidIn) * rate
  }
  return summary
}

/** "Paid $140.24 for 2 knives, saved $28.75"; empty with nothing recorded. */
export function describeCollectionPurchases(
  purchases: CollectionPurchases,
): string {
  const { count, currency, saved, total } = purchases
  if (!count) return ''
  const money = (amount: number) =>
    formatMoney(toMinorUnits(amount, currency), currency)
  const paid = `Paid ${money(total)} for ${count} ${count === 1 ? 'knife' : 'knives'}`
  const difference = toMinorUnits(Math.abs(saved), currency)
  if (!difference) return paid
  return saved > 0
    ? `${paid}, saved ${money(saved)}`
    : `${paid}, ${money(-saved)} above regular`
}
