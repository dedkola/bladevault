'use client'

import { useEffect, useMemo, useState } from 'react'
import { useMarket } from '@/components/providers/market-provider'
import { trendChange, type PriceTrends } from '@/lib/wishlist'

export type PriceChanges = {
  /** Net best-price change over 30 days by knife id, as a share. */
  knives: ReadonlyMap<string, number>
  /** The same for each store link, by source id. */
  sources: ReadonlyMap<number, number>
}

const NO_CHANGES: PriceChanges = { knives: new Map(), sources: new Map() }

function toChanges(trends: PriceTrends): PriceChanges {
  const read = (entries: PriceTrends['knives']) =>
    Object.entries(entries).flatMap(([id, trend]): [string, number][] => {
      const change = trendChange(trend)
      return change === null ? [] : [[id, change]]
    })
  return {
    knives: new Map(read(trends.knives)),
    sources: new Map(
      read(trends.sources).map(([id, change]) => [Number(id), change]),
    ),
  }
}

/**
 * When the newest store check finished, or an empty string before the first
 * one. Prices only move when a check finishes, so this is what to reload on.
 */
export function useNewestPriceCheck(): string {
  const { byId } = useMarket()
  return useMemo(() => {
    let latest = ''
    for (const summary of byId.values())
      if (summary.lastCheckedAt && summary.lastCheckedAt > latest)
        latest = summary.lastCheckedAt
    return latest
  }, [byId])
}

/**
 * How far every knife's best price moved in 30 days. A failed load keeps the
 * last values.
 */
export function usePriceChanges(): PriceChanges {
  const { available } = useMarket()
  const [changes, setChanges] = useState(NO_CHANGES)
  const checkedAt = useNewestPriceCheck()

  useEffect(() => {
    if (!available || !checkedAt) return
    const controller = new AbortController()
    fetch('/api/prices/trends', {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { trends?: PriceTrends } | null) => {
        if (data?.trends) setChanges(toChanges(data.trends))
      })
      .catch(() => {
        // Changes are optional; the list still shows prices.
      })
    return () => controller.abort()
  }, [available, checkedAt])

  return changes
}
