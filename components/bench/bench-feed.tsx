'use client'

import { useEffect, useMemo, useState } from 'react'
import { KnifePhoto } from '@/components/lumen/knife-photo'
import {
  money,
  relativeTime,
  storeLabel,
} from '@/components/price-drops/price-format'
import { useMinuteClock } from '@/components/price-drops/price-ui'
import { useKnives } from '@/components/providers/knives-provider'
import { useMarket } from '@/components/providers/market-provider'
import { useBenchWorkspace } from '@/components/bench/bench-workspace'
import { useNewestPriceCheck } from '@/components/bench/use-price-changes'
import {
  benchChange,
  benchPriceFeed,
  type BenchFeedRow,
} from '@/lib/bench-collection'
import type { Knife } from '@/lib/data'
import type { PriceOverview } from '@/lib/price-monitor/insights'
import { hasServerRuntime } from '@/lib/runtime-capabilities'

const FEED_ROWS = 40

type FeedState =
  | { status: 'loading' }
  | { status: 'ready'; sources: PriceOverview['monitored'] }
  | { status: 'error' }

/** Store links with their latest change; reloads after new checks. */
function useFeedSources(): FeedState {
  const { isLoading: marketLoading } = useMarket()
  const checkedAt = useNewestPriceCheck()
  const [state, setState] = useState<FeedState>({ status: 'loading' })
  useEffect(() => {
    // The newest check is only known once the summaries load.
    if (marketLoading) return
    const controller = new AbortController()
    fetch('/api/prices/overview', {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = (await response.json()) as { overview?: PriceOverview }
        if (!response.ok || !data.overview) throw new Error('No overview')
        setState({ status: 'ready', sources: data.overview.monitored })
      })
      .catch(() => {
        if (controller.signal.aborted) return
        // Keep the changes already on screen.
        setState((current) =>
          current.status === 'ready' ? current : { status: 'error' },
        )
      })
    return () => controller.abort()
  }, [checkedAt, marketLoading])
  return state
}

/** The right-hand side while no knife is open. */
export function BenchFeed() {
  // The static app has no price monitoring, so nothing to list here.
  if (!hasServerRuntime())
    return (
      <div data-bench-feed="empty">
        <h2>Pick a knife</h2>
        <p>Its details, maintenance and history open here.</p>
      </div>
    )
  return <PriceFeed />
}

function PriceFeed() {
  const { knives } = useKnives()
  const { open } = useBenchWorkspace()
  const feed = useFeedSources()
  const now = useMinuteClock()
  const byId = useMemo(
    () => new Map(knives.map((knife) => [knife.id, knife])),
    [knives],
  )
  const rows = useMemo(
    () =>
      feed.status === 'ready'
        ? benchPriceFeed(
            feed.sources.filter((source) => byId.has(source.knife.id)),
            FEED_ROWS,
          )
        : [],
    [feed, byId],
  )
  return (
    <div data-bench-feed>
      <h2>Latest price changes</h2>
      <p>Pick any knife to open it next to its market.</p>
      {rows.length ? (
        <ul>
          {rows.map((row) => (
            <li key={row.knife.id}>
              <FeedRow
                row={row}
                knife={byId.get(row.knife.id)!}
                now={now}
                onOpen={() => open(row.knife.id)}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p data-bench-feed-note role="status">
          {feed.status === 'loading'
            ? 'Loading price changes…'
            : feed.status === 'error'
              ? 'Could not load price changes. The knives on the left still open as usual.'
              : 'No store changed a price lately.'}
        </p>
      )}
    </div>
  )
}

function FeedRow({
  row,
  knife,
  now,
  onOpen,
}: {
  row: BenchFeedRow
  knife: Knife
  now: number
  onOpen: () => void
}) {
  const moved = benchChange(row.deltaPct === null ? null : row.deltaPct / 100)
  const store = storeLabel(row.storeName)
  return (
    <button type="button" onClick={onOpen}>
      <span data-bench-thumb aria-hidden="true">
        <KnifePhoto knife={knife} sizes="80px" />
      </span>
      <span data-bench-feed-name>
        <b>{`${knife.brand} ${knife.name}`.trim()}</b>
        <small>
          {[
            knife.specs.modelNumber?.trim(),
            row.moreStores
              ? `${store} and ${row.moreStores} more ${row.moreStores === 1 ? 'store' : 'stores'}`
              : store,
          ]
            .filter(Boolean)
            .join(' · ')}
        </small>
      </span>
      <span data-bench-feed-price>
        {row.previousPriceMinor !== null && (
          <small>{money(row.previousPriceMinor, row.currency)} →</small>
        )}{' '}
        {money(row.priceMinor, row.currency)}
      </span>
      <b data-tone={moved?.direction}>
        {moved ? (
          <>
            <span aria-hidden="true">{moved.text}</span>
            <span className="sr-only">
              {moved.spoken.replace(' in 30 days', '')}
            </span>
          </>
        ) : null}
      </b>
      <time dateTime={row.changedAt}>
        {relativeTime(row.changedAt, now, 'short')}
      </time>
    </button>
  )
}
