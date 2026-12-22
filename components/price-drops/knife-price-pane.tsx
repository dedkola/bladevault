'use client'

import { Fragment } from 'react'
import { AppWindow, ArrowUpRight, Loader2, RefreshCw } from 'lucide-react'
import { useMarket } from '@/components/providers/market-provider'
import { benchChange } from '@/lib/bench-collection'
import { getSafeExternalUrl } from '@/lib/external-url'
import type {
  ChangeEvent,
  KnifeHistory,
  KnifeHistoryStats,
} from '@/lib/price-monitor/insights'
import type { PriceSourceView } from '@/lib/price-monitor/shared'
import {
  AVAILABILITY_LABEL,
  money,
  moneyMajor,
  relativeTime,
  STATUS_LABEL,
  storeLabel,
} from './price-format'
import { CurrencyMismatch, SourcePrice } from './price-ui'
import { RetireHintNotice } from './retire-hint'
import { storeColor } from './row-price-chart-model'
import { SOLVE_UNAVAILABLE_TEXT } from './solve-in-browser'

/*
 * The parts of `KnifePricePanel`'s `pane` variant: the market column beside
 * an open knife. The panel owns the data and actions; these only draw them,
 * styled in `app/bench.css`.
 */

/** Latest changes listed below the store table. */
const CHANGES_SHOWN = 5

/** A 30-day or single change as a coloured "▼ 13.1%", or a dash. */
function Change({
  share,
  period = true,
}: {
  share: number | null | undefined
  period?: boolean
}) {
  const moved = benchChange(share)
  if (!moved)
    return (
      <>
        <span aria-hidden="true">–</span>
        <span className="sr-only">no change</span>
      </>
    )
  return (
    <span data-tone={moved.direction}>
      <span aria-hidden="true">{moved.text}</span>
      <span className="sr-only">
        {period ? moved.spoken : moved.spoken.replace(' in 30 days', '')}
      </span>
    </span>
  )
}

function StoreName({ url, storeName }: { url: string; storeName: string }) {
  const href = getSafeExternalUrl(url)
  if (!href) return <span>{storeLabel(storeName)}</span>
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {storeLabel(storeName)}
    </a>
  )
}

/** The best price, how it moved, and the way to the store. */
export function PaneBestPrice({
  knifeId,
  best,
  currency,
  stats,
  monthChange,
  sources,
  otherCurrency,
  paidCurrency,
}: {
  knifeId: string
  best: KnifeHistoryStats['bestNow']
  currency: string | null
  stats: KnifeHistoryStats | null
  monthChange: number | null
  /** The knife's own store links; null while they load. */
  sources: PriceSourceView[] | null
  /** The stores' currency when the regular price is in another one. */
  otherCurrency: string | null
  paidCurrency: string | null
}) {
  // Until the sources load, the list's own summary already knows the price,
  // so stepping through knives never flashes an empty one.
  const summary = useMarket().byId.get(knifeId)
  const price = best
    ? money(best.priceMinor, currency)
    : !sources && summary && summary.bestPriceMinor !== null
      ? money(summary.bestPriceMinor, summary.currency)
      : null
  const listed = (sources ?? []).filter((source) => source.enabled)
  const soldOut = sources
    ? !best &&
      // A store that only lost its price may still have the knife.
      !listed.some((source) => source.priceGone) &&
      listed.some((source) => source.lastAvailability === 'out_of_stock')
    : Boolean(summary?.outOfStock)
  const moved = price ? benchChange(monthChange) : null
  const bestUrl = best ? getSafeExternalUrl(best.url) : null
  const gap = stats?.gapMinor ?? null

  return (
    <div data-pane-best>
      <div>
        <h3>Best price now</h3>
        <p>
          <strong>{price ?? (soldOut ? 'Out of stock' : '—')}</strong>
          {moved ? (
            <span data-pane-chip data-tone={moved.direction}>
              <span aria-hidden="true">{moved.text} in 30 days</span>
              <span className="sr-only">{moved.spoken}</span>
            </span>
          ) : null}
        </p>
        <p data-pane-where>
          {best ? (
            <>
              At {storeLabel(best.storeName)}
              {best.availability
                ? `, ${(AVAILABILITY_LABEL[best.availability] ?? 'In stock').toLowerCase()}`
                : ''}
              .
              {gap
                ? ` ${money(Math.abs(gap), currency)} ${gap < 0 ? 'under' : 'over'} the regular price.`
                : gap === 0
                  ? ' Same as the regular price.'
                  : ''}
            </>
          ) : !sources ? (
            'Loading stores…'
          ) : soldOut ? (
            'No store has it right now.'
          ) : sources.some((source) => source.priceGone) ? (
            'No store shows a price now.'
          ) : listed.length ? (
            'No store price yet.'
          ) : (
            'No store links yet. Add one under Manage sources.'
          )}
          {otherCurrency && paidCurrency ? (
            <>
              {' '}
              <CurrencyMismatch
                currency={otherCurrency}
                paidCurrency={paidCurrency}
              />
            </>
          ) : null}
        </p>
      </div>
      {best && bestUrl ? (
        <a
          data-pane-open
          href={bestUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          Open at {storeLabel(best.storeName)}
          <ArrowUpRight aria-hidden="true" />
        </a>
      ) : null}
    </div>
  )
}

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })
}

/** Regular, lowest and highest price, and how long the stores are tracked. */
export function PaneStats({
  stats,
  paid,
  stores,
}: {
  /** Null while the history loads; the notes stay empty until then. */
  stats: KnifeHistoryStats | null
  paid: KnifeHistory['paid']
  /** Enabled store links; null while they load. */
  stores: number | null
}) {
  const extreme = (value: KnifeHistoryStats['lowest'] | undefined) => ({
    value: value ? money(value.priceMinor, stats?.currency ?? null) : '—',
    note: value
      ? `${shortDate(value.at)} · ${storeLabel(value.storeName)}`
      : '',
  })
  const since = stats?.trackingSince ? new Date(stats.trackingSince) : null
  const items = [
    {
      label: 'Regular price',
      value: paid
        ? moneyMajor(paid.amount, paid.currency)
        : stats?.paidMinor != null
          ? money(stats.paidMinor, stats.currency)
          : '—',
      note: !stats
        ? ''
        : paid || stats.paidMinor !== null
          ? 'Set on the knife'
          : 'Not set',
    },
    { label: 'Lowest seen', ...extreme(stats?.lowest) },
    { label: 'Highest seen', ...extreme(stats?.highest) },
    {
      label: 'Tracking since',
      value: since
        ? since.toLocaleDateString(undefined, {
            month: 'short',
            year: 'numeric',
          })
        : '—',
      note:
        stores === null
          ? ''
          : `${stores} ${stores === 1 ? 'store link' : 'store links'}`,
    },
  ]
  return (
    <dl data-pane-stats>
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
          {/* Keeps its line while empty, so nothing jumps after loading. */}
          <dd title={item.note || undefined}>{item.note || '\u00a0'}</dd>
        </div>
      ))}
    </dl>
  )
}

const PROBLEMS: readonly PriceSourceView['status'][] = [
  'failed',
  'blocked',
  'price_unavailable',
]

function isOut(source: PriceSourceView): boolean {
  return (
    source.status === 'out_of_stock' ||
    source.lastAvailability === 'out_of_stock'
  )
}

/** What the Stock column says: stock, or why there is no fresh reading. */
function stockState(source: PriceSourceView): {
  text: string
  tone?: 'stock' | 'bad'
  title?: string
} {
  if (!source.enabled) return { text: 'Paused' }
  if (source.status === 'needs_review')
    return {
      text: 'Check link',
      tone: 'stock',
      title: 'AI doubts this link: compare it above',
    }
  if (PROBLEMS.includes(source.status))
    return {
      text:
        source.status === 'price_unavailable'
          ? 'No price'
          : STATUS_LABEL[source.status],
      tone: source.status === 'price_unavailable' ? 'stock' : 'bad',
      title: source.lastError ?? STATUS_LABEL[source.status],
    }
  // The status moves on while a check runs; the price is still gone.
  if (source.priceGone) return { text: 'No price', tone: 'stock' }
  if (isOut(source))
    return {
      text: 'Out of stock',
      tone: 'stock',
      title: source.stockAlertsOff
        ? 'No out-of-stock alerts for the official site (Settings → Price monitoring). Still checked on every round; a restock still notifies.'
        : undefined,
    }
  if (!source.lastAvailability)
    return { text: source.status === 'pending' ? 'Not checked' : '—' }
  return { text: AVAILABILITY_LABEL[source.lastAvailability] ?? 'In stock' }
}

/** Cheapest in stock first, then sold out, without a price, and paused. */
function byOffer(currency: string | null) {
  const rank = (source: PriceSourceView) =>
    !source.enabled
      ? 4
      : source.lastPriceMinor === null || source.priceGone
        ? 3
        : isOut(source)
          ? 2
          : source.lastCurrency !== currency
            ? 1
            : 0
  return (left: PriceSourceView, right: PriceSourceView) =>
    rank(left) - rank(right) ||
    (left.lastPriceMinor ?? 0) - (right.lastPriceMinor ?? 0)
}

/** Every store link of the knife, compared in one table. */
export function PaneStores({
  knifeId,
  sources,
  currency,
  monthChanges,
  queued,
  now,
  canSolve,
  onCheck,
  onSolve,
  onHistory,
  onPaused,
}: {
  knifeId: string
  sources: PriceSourceView[]
  currency: string | null
  monthChanges: ReadonlyMap<number, number> | undefined
  queued: ReadonlySet<number>
  now: number
  canSolve: boolean | null
  onCheck: (source: PriceSourceView) => void
  onSolve: (source: PriceSourceView) => void
  onHistory: (source: PriceSourceView) => void
  onPaused: () => void
}) {
  return (
    <table data-pane-stores>
      <thead>
        <tr>
          <th scope="col">Store</th>
          <th scope="col">Price</th>
          <th scope="col">30 days</th>
          <th scope="col">Stock</th>
          <th scope="col">Checked</th>
        </tr>
      </thead>
      <tbody>
        {[...sources].sort(byOffer(currency)).map((source) => {
          const name = storeLabel(source.storeName)
          const out = isOut(source)
          const stock = stockState(source)
          const busy = queued.has(source.id) || source.status === 'checking'
          const retire = source.enabled ? (source.retireHint ?? null) : null
          return (
            <Fragment key={source.id}>
              <tr
                data-price-source-line
                data-muted={
                  out || !source.enabled || source.priceGone || undefined
                }
                data-has-note={retire ? true : undefined}
              >
                <th scope="row">
                  <span>
                    <i
                      aria-hidden="true"
                      style={{ background: storeColor(source.laneKey) }}
                    />
                    <StoreName url={source.url} storeName={source.storeName} />
                    {source.foundByAi ? (
                      <small title="Found by AI">
                        <span aria-hidden="true">AI</span>
                        <span className="sr-only">found by AI</span>
                      </small>
                    ) : null}
                  </span>
                </th>
                <td title={out ? 'Listed price while out of stock' : undefined}>
                  <SourcePrice source={source} />
                </td>
                <td>
                  <Change
                    share={
                      out || source.priceGone
                        ? null
                        : monthChanges?.get(source.id)
                    }
                  />
                </td>
                <td data-tone={stock.tone} title={stock.title}>
                  {stock.text}
                </td>
                <td>
                  <span>
                    <button
                      type="button"
                      data-pane-checked
                      title="Check history"
                      aria-label={`Check history of ${name}`}
                      onClick={() => onHistory(source)}
                    >
                      {busy
                        ? source.status === 'checking'
                          ? 'Checking'
                          : 'Queued'
                        : relativeTime(source.lastCheckedAt, now, 'narrow') ||
                          'Never'}
                    </button>
                    {PROBLEMS.includes(source.status) && canSolve !== null ? (
                      <button
                        type="button"
                        disabled={busy || !canSolve}
                        aria-label={
                          canSolve
                            ? `${source.status === 'blocked' ? 'Solve the bot check' : 'Fix the page'} at ${name} in a browser`
                            : `Solve in browser is unavailable here. ${SOLVE_UNAVAILABLE_TEXT}`
                        }
                        title={
                          !canSolve
                            ? SOLVE_UNAVAILABLE_TEXT
                            : source.status === 'blocked'
                              ? 'Solve in browser'
                              : 'Open in a browser to fix'
                        }
                        onClick={() => onSolve(source)}
                      >
                        <AppWindow aria-hidden="true" />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Check ${name} now`}
                      title="Check now"
                      onClick={() => onCheck(source)}
                    >
                      {busy ? (
                        <Loader2 aria-hidden="true" className="animate-spin" />
                      ) : (
                        <RefreshCw aria-hidden="true" />
                      )}
                    </button>
                  </span>
                </td>
              </tr>
              {retire ? (
                <tr data-pane-note>
                  <td colSpan={5}>
                    <RetireHintNotice
                      hint={retire}
                      knifeId={knifeId}
                      sourceId={source.id}
                      storeName={source.storeName}
                      outOfStockSince={source.outOfStockSince ?? null}
                      now={now}
                      onPaused={onPaused}
                    />
                  </td>
                </tr>
              ) : null}
            </Fragment>
          )
        })}
      </tbody>
    </table>
  )
}

/** The last price and stock changes, one line each. */
export function PaneChanges({
  events,
  now,
}: {
  /** Null while the history loads. */
  events: ChangeEvent[] | null
  now: number
}) {
  return (
    <div data-pane-changes>
      <h3>Latest changes</h3>
      {!events ? null : events.length ? (
        <ul data-price-latest-changes>
          {events.slice(0, CHANGES_SHOWN).map((event) => (
            <li key={event.id}>
              {event.type === 'price' ? (
                <b>
                  <Change
                    share={
                      event.deltaPct === null ? null : event.deltaPct / 100
                    }
                    period={false}
                  />
                </b>
              ) : (
                <b
                  data-tone={
                    event.kind === 'out_of_stock' ? 'stock' : 'restock'
                  }
                >
                  {event.kind === 'out_of_stock' ? 'Sold out' : 'Restock'}
                </b>
              )}
              <span>
                <StoreName url={event.sourceUrl} storeName={event.storeName} />
                {event.type === 'price' ? (
                  <small>
                    {money(event.previousPriceMinor, event.currency)} →{' '}
                    {money(event.priceMinor, event.currency)}
                  </small>
                ) : null}
              </span>
              <time dateTime={event.occurredAt}>
                {relativeTime(event.occurredAt, now, 'narrow')}
              </time>
            </li>
          ))}
        </ul>
      ) : (
        <p>No price or stock changes in this range.</p>
      )}
    </div>
  )
}
