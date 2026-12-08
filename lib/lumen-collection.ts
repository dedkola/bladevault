import { prioritizePinnedKnives, type Knife } from '@/lib/data'
import { matchesCollection } from '@/lib/smart-collections'
import type { KnifeCareStatus } from '@/lib/maintenance-due'
import type { MarketSummaryMap } from '@/lib/market-status'
import type { CollectionDisplay } from '@/lib/settings-shared'

/**
 * Collection helpers shared by the Lumen-palette layouts (Atrium, Ledger and
 * Shelf). They read the same URL filters as the Modern collection, so links
 * such as `/collection?brand=…` or `?view=pinned` keep working in every style.
 */

/** URL keys the Lumen layouts write in addition to the shared filters. */
export const LUMEN_STATUS_PARAM = 'status'

export function filterLumenKnives(
  knives: Knife[],
  params: URLSearchParams,
  careStatusById?: ReadonlyMap<string, KnifeCareStatus>,
  marketById?: MarketSummaryMap,
): Knife[] {
  const filters = new URLSearchParams(params)
  const pinnedOnly = filters.get('view') === 'pinned'
  const status = filters.get(LUMEN_STATUS_PARAM)
  const query = filters.get('q') ?? ''
  filters.delete('q')
  filters.delete('view')
  filters.delete(LUMEN_STATUS_PARAM)
  filters.delete('smart')
  return knives.filter(
    (knife) =>
      matchesLumenSearch(knife, query) &&
      matchesCollection(knife, filters, careStatusById, marketById) &&
      (!pinnedOnly || knife.pinned) &&
      (status === 'sold'
        ? knife.sold
        : status === 'owned'
          ? !knife.sold && !knife.wishlistOnly
          : status === 'wishlist'
            ? knife.wishlistOnly === true
            : true),
  )
}

const SEARCH_FIELDS: Record<string, (knife: Knife) => string | undefined> = {
  brand: (knife) => knife.brand,
  maker: (knife) => knife.brand,
  model: (knife) => knife.specs.modelNumber,
  style: (knife) => knife.bladeStyle,
  steel: (knife) => knife.specs.bladeMaterial,
  lock: (knife) => knife.specs.lockingMechanism,
  handle: (knife) => knife.handleMaterial,
}

/**
 * Text search for the Lumen-based layouts. Every word must appear in the
 * knife's name, brand, model number, blade style, steel, lock or handle, so
 * "spyderco s30v" narrows to Spyderco knives in S30V. A `field:value` word
 * (steel, lock, brand, maker, style, handle, model) only checks that field.
 */
export function matchesLumenSearch(knife: Knife, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const text = Object.values(SEARCH_FIELDS)
    .concat((item) => item.name)
    .map((getValue) => getValue(knife))
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  return words.every((word) => {
    const separator = word.indexOf(':')
    const getField =
      separator > 0 ? SEARCH_FIELDS[word.slice(0, separator)] : undefined
    if (!getField) return text.includes(word)
    const value = word.slice(separator + 1)
    return (getField(knife) ?? '').toLowerCase().includes(value)
  })
}

export function sortLumenKnives(
  knives: Knife[],
  sort: CollectionDisplay['sort'],
  pinnedFirst: boolean,
): Knife[] {
  const sorted = [...knives].sort((left, right) => {
    if (sort === 'model') return left.name.localeCompare(right.name)
    if (sort === 'brand')
      return (
        left.brand.localeCompare(right.brand) ||
        left.name.localeCompare(right.name)
      )
    return Date.parse(right.addedAt) - Date.parse(left.addedAt)
  })
  return prioritizePinnedKnives(sorted, pinnedFirst)
}

export type FacetCount = { value: string; count: number }

/** Distinct non-empty values with their counts, most common first. */
export function countFacet(
  knives: Knife[],
  getValue: (knife: Knife) => string | undefined,
): FacetCount[] {
  const counts = new Map<string, number>()
  for (const knife of knives) {
    const value = getValue(knife)?.trim()
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  return [...counts]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  $: 'USD',
  '€': 'EUR',
  '£': 'GBP',
  '¥': 'JPY',
  '₽': 'RUB',
  '₴': 'UAH',
  '₹': 'INR',
  '₩': 'KRW',
  '₪': 'ILS',
}

/**
 * Prefixed dollar and yuan marks, as people write them and as Intl formats
 * them ("A$250", "CA$90", "CN¥800"). Checked before the bare "$" and "¥".
 */
const PREFIXED_CURRENCY_MARKS: Record<string, string> = {
  US$: 'USD',
  AU$: 'AUD',
  A$: 'AUD',
  CA$: 'CAD',
  C$: 'CAD',
  NZ$: 'NZD',
  HK$: 'HKD',
  S$: 'SGD',
  NT$: 'TWD',
  MX$: 'MXN',
  R$: 'BRL',
  'CN¥': 'CNY',
}
const PREFIXED_CURRENCY_PATTERN =
  /(?<![A-Za-z])(US\$|AU\$|CA\$|NZ\$|HK\$|NT\$|MX\$|A\$|C\$|S\$|R\$|CN¥)/

/** Currencies whose own sign is a bare "$" at home. */
const DOLLAR_CURRENCIES = new Set([
  'USD',
  'AUD',
  'CAD',
  'NZD',
  'SGD',
  'HKD',
  'TWD',
  'MXN',
])

export type ParsedPrice = { amount: number; currency: string }

/**
 * Reads an amount and currency from a free-text price such as "$189",
 * "189.95 USD" or "1.299,00 €". Returns null when no amount is present.
 *
 * `preferred` is the collection currency from Settings. With USD (or none),
 * "$" means US dollars and prices without a currency mark are reported as
 * `''`, so they are never added to amounts in a known currency. With another
 * currency, a price without a mark is in that currency, and so is "$" when it
 * is a dollar currency (or "¥" for CNY). An explicit code always wins.
 */
export function parsePrice(
  value: string | undefined,
  preferred?: string,
): ParsedPrice | null {
  const text = value?.trim()
  if (!text) return null
  const number = text.match(/\d[\d\s.,']*/)
  if (!number) return null
  let digits = number[0].replace(/[\s']/g, '').replace(/[.,]$/, '')
  const lastComma = digits.lastIndexOf(',')
  const lastDot = digits.lastIndexOf('.')
  if (lastComma > lastDot) {
    // "1.299,00" or "189,95": the comma is the decimal mark when two digits
    // or fewer follow it; otherwise it separates thousands ("1,299").
    digits =
      digits.length - lastComma - 1 <= 2
        ? digits.replace(/\./g, '').replace(',', '.')
        : digits.replace(/,/g, '')
  } else {
    digits = digits.replace(/,/g, '')
    // "1.299" with three digits after a single dot is a thousands mark.
    if (/^\d{1,3}(\.\d{3})+$/.test(digits)) digits = digits.replace(/\./g, '')
  }
  const amount = Number(digits)
  if (!Number.isFinite(amount)) return null
  return { amount, currency: readCurrency(text, preferred) }
}

function readCurrency(text: string, preferred?: string): string {
  const code = text.match(/\b([A-Z]{3})\b/)?.[1]
  if (code) return code
  const prefixed = text.match(PREFIXED_CURRENCY_PATTERN)?.[1]
  if (prefixed) return PREFIXED_CURRENCY_MARKS[prefixed]
  const local = preferred && preferred !== 'USD' ? preferred : undefined
  const symbol = Object.keys(CURRENCY_SYMBOLS).find((mark) =>
    text.includes(mark),
  )
  if (symbol === '$' && local && DOLLAR_CURRENCIES.has(local)) return local
  if (symbol === '¥' && local === 'CNY') return local
  if (symbol) return CURRENCY_SYMBOLS[symbol]
  return local ?? ''
}

export type CollectionValue = {
  total: number
  currency: string
  pricedCount: number
}

/**
 * Sums recorded prices in the most common currency, or in `preferred` when
 * the collection currency is not USD. Knives priced in another currency, or
 * without one, are left out rather than mixed in.
 */
export function summarizeCollectionValue(
  knives: Knife[],
  preferred?: string,
): CollectionValue | null {
  const byCurrency = new Map<string, { total: number; count: number }>()
  for (const knife of knives) {
    const price = parsePrice(knife.specs.price, preferred)
    if (!price || !price.currency) continue
    const entry = byCurrency.get(price.currency) ?? { total: 0, count: 0 }
    entry.total += price.amount
    entry.count += 1
    byCurrency.set(price.currency, entry)
  }
  if (preferred && preferred !== 'USD') {
    const entry = byCurrency.get(preferred)
    return entry
      ? { total: entry.total, currency: preferred, pricedCount: entry.count }
      : null
  }
  const top = [...byCurrency].sort((a, b) => b[1].count - a[1].count)[0]
  return top
    ? { total: top[1].total, currency: top[0], pricedCount: top[1].count }
    : null
}

export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(amount)
  } catch {
    return `${Math.round(amount).toLocaleString('en-US')} ${currency}`.trim()
  }
}

/**
 * A total for a large number slot. A sign stays with the amount ("$27,055",
 * "A$2,281"); a currency Intl writes as its code ("CHF 12,500") loses it to
 * `code`, so the number is no longer than a dollar total and the code can go
 * in a smaller unit label instead.
 */
export function formatMoneyTotal(
  amount: number,
  currency: string,
): { value: string; code?: string } {
  try {
    const parts = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).formatToParts(amount)
    const sign = parts.find((part) => part.type === 'currency')?.value
    if (sign !== currency) {
      return { value: parts.map((part) => part.value).join('') }
    }
    return {
      value: parts
        .filter((part) => part.type !== 'currency' && part.type !== 'literal')
        .map((part) => part.value)
        .join(''),
      code: currency,
    }
  } catch {
    return {
      value: Math.round(amount).toLocaleString('en-US'),
      code: currency,
    }
  }
}

/**
 * One knife's price for display, in the collection currency from Settings.
 * With USD the text stays exactly as typed. With another currency, a price
 * that reads as that currency ("250", "$250" for AUD) is shown with its sign,
 * keeping cents ("A$249.95"); a price in any other currency stays as typed,
 * because nothing is converted.
 */
export function formatCollectionPrice(
  text: string,
  currency: string = 'USD',
): string {
  if (currency === 'USD') return text
  const price = parsePrice(text, currency)
  if (!price || price.currency !== currency) return text
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: Number.isInteger(price.amount) ? 0 : 2,
    }).format(price.amount)
  } catch {
    return text
  }
}

/** Knives added in the same calendar month as `now`. */
export function countAddedThisMonth(knives: Knife[], now = new Date()): number {
  return knives.filter((knife) => {
    const added = new Date(knife.addedAt)
    return (
      added.getFullYear() === now.getFullYear() &&
      added.getMonth() === now.getMonth()
    )
  }).length
}

/** Additions per calendar month, oldest first, ending with `now`'s month. */
export function countAddedByMonth(
  knives: Knife[],
  months: number,
  now = new Date(),
): { label: string; count: number }[] {
  return Array.from({ length: months }, (_, index) => {
    const date = new Date(
      now.getFullYear(),
      now.getMonth() - (months - 1 - index),
      1,
    )
    return {
      label: date.toLocaleDateString('en-US', { month: 'short' }),
      count: knives.filter((knife) => {
        const added = new Date(knife.addedAt)
        return (
          added.getFullYear() === date.getFullYear() &&
          added.getMonth() === date.getMonth()
        )
      }).length,
    }
  })
}

export function formatShortDate(value: string, withYear = false): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(withYear ? { year: 'numeric' } : {}),
  })
}
