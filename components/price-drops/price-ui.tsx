'use client'

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { getImageUrl } from '@/lib/data'
import type { ChangeEvent, KnifeRef } from '@/lib/price-monitor/insights'
import type { PriceSourceView } from '@/lib/price-monitor/shared'
import { cn } from '@/lib/utils'
import { deltaLabel, money, type StatusTone } from './price-format'

/** Shared small pieces of the Price Drops page and the Market tab. */

export function KnifeThumb({
  knife,
  className,
  photoStage = false,
}: {
  knife: KnifeRef
  className?: string
  /** Put the photo on the theme's photo stage, like Wishlist rows. */
  photoStage?: boolean
}) {
  const [failed, setFailed] = useState(false)
  const initials = (knife.brand || knife.name).slice(0, 2).toUpperCase()
  const photo = failed ? null : knife.image
  return (
    <span
      data-price-thumb
      data-photo-stage={photoStage && photo ? '' : undefined}
      className={cn(
        'grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-[var(--bladevault-surface-soft)] text-[11px] font-semibold text-muted-foreground',
        className,
      )}
      aria-hidden="true"
    >
      {photo ? (
        // Collection images are local files served by the vault API.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={getImageUrl(photo)}
          alt=""
          className="size-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        initials
      )}
    </span>
  )
}

const PILL =
  'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-semibold tabular-nums'

/** Drop, increase or stock change, styled so stock never reads as price. */
export function ChangePill({ event }: { event: ChangeEvent }) {
  if (event.kind === 'out_of_stock')
    return (
      <span data-price-pill="oos" className={PILL}>
        Out of stock
      </span>
    )
  if (event.kind === 'back_in_stock')
    return (
      <span data-price-pill="back" className={PILL}>
        Back in stock
      </span>
    )
  return (
    <span data-price-pill={event.kind} className={PILL}>
      {deltaLabel(event)}
    </span>
  )
}

/**
 * A drop of a knife outside What to monitor that reached the super-sale
 * line (collection pass), with how far below the regular price it is.
 */
export function SuperSalePill({
  percentBelow,
}: {
  percentBelow: number | null
}) {
  return (
    <span data-price-pill="super" className={PILL}>
      {percentBelow === null
        ? 'Super sale'
        : `Super sale · ${percentBelow}% below regular`}
    </span>
  )
}

/** A drop or restock below what the knife was bought for. */
export function CheaperThanPaidPill() {
  return (
    <span data-price-pill="below-paid" className={PILL}>
      Cheaper than you paid
    </span>
  )
}

/**
 * Stands in for a price comparison when the store shows another currency
 * than the regular price ("UAH price"), so the blank reads as intended.
 */
export function CurrencyMismatch({
  currency,
  paidCurrency,
  className,
}: {
  currency: string
  paidCurrency: string
  className?: string
}) {
  const title = `This store shows prices in ${currency} and the regular price is in ${paidCurrency}, so they are not compared.`
  return (
    <span
      data-price-currency-mismatch
      title={title}
      className={cn('text-xs text-muted-foreground', className)}
    >
      {currency} price
      <span className="sr-only"> — {title}</span>
    </span>
  )
}

/** A store link's last price, crossed out once its page no longer shows it. */
export function SourcePrice({
  source,
}: {
  source: Pick<
    PriceSourceView,
    'enabled' | 'lastPriceMinor' | 'lastCurrency' | 'priceGone'
  >
}) {
  const price = money(source.lastPriceMinor, source.lastCurrency)
  if (!source.priceGone) return <>{price}</>
  return (
    <span
      data-price-gone
      // Paused links are dimmed already.
      className={source.enabled ? 'text-muted-foreground' : undefined}
      title="The page no longer shows this price"
    >
      <span className="sr-only">no price now, was </span>
      <s>{price}</s>
    </span>
  )
}

export function StatusDot({ tone }: { tone: StatusTone }) {
  return (
    <span
      data-price-dot={tone}
      aria-hidden="true"
      className="inline-block size-2 shrink-0 rounded-full"
    />
  )
}

/** Re-renders every minute so relative times stay current. */
export function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

/**
 * Per-browser preferences (last tab, chart range, collapsed panels). Storage
 * can be blocked or throw, so a value written this session is also kept in
 * memory and the page works without it.
 */
const memory = new Map<string, string>()
const storageListeners = new Set<() => void>()

function readStored(key: string): string | null {
  if (memory.has(key)) return memory.get(key)!
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function subscribeStored(listener: () => void) {
  storageListeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    storageListeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

/**
 * A string preference stored in localStorage under `key`. The server render
 * and first paint use `fallback`, so hydration never mismatches.
 */
export function useStoredValue<T extends string>(
  key: string,
  fallback: T,
  parse: (raw: string | null) => T | null,
): [T, (value: T) => void] {
  const raw = useSyncExternalStore(
    subscribeStored,
    () => readStored(key),
    () => null,
  )
  const value = parse(raw) ?? fallback
  const setValue = useCallback(
    (next: T) => {
      memory.set(key, next)
      try {
        window.localStorage.setItem(key, next)
      } catch {
        // Private windows and blocked storage keep it for this session only.
      }
      for (const listener of storageListeners) listener()
    },
    [key],
  )
  return [value, setValue]
}

/** True while a CSS media query matches; false on the server. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', listener)
      return () => list.removeEventListener('change', listener)
    },
    () => window.matchMedia(query).matches,
    () => false,
  )
}
