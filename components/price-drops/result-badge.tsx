'use client'

import { AppWindow } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type {
  MonitoredSource,
  SourceResult,
} from '@/lib/price-monitor/insights'
import { verdictTitle } from './attention-actions'
import { money, percentLabel, storeLabel } from './price-format'
import './price-drops.css'

const DAY_MS = 24 * 60 * 60 * 1000

const RESULT_LABEL: Record<SourceResult, string> = {
  drop: '↓ Down',
  increase: '↑ Up',
  restocked: 'Restocked',
  out_of_stock: 'Out of stock',
  same: 'Unchanged',
  attention: 'Needs attention',
  pending: 'Pending',
}

/** "−0.3%", "+1.2%", "<0.1%": a small move under the Minimum change. */
function driftLabel(pct: number) {
  const sign = pct < 0 ? '−' : '+'
  const abs = Math.abs(pct)
  return abs < 0.1 ? `${sign}<0.1%` : `${sign}${abs.toFixed(1)}%`
}

/** "41 d", "today": how long ago an ISO time was, in whole days. */
function daysAgo(iso: string, now: number) {
  const days = Math.floor((now - Date.parse(iso)) / DAY_MS)
  return days < 1 ? 'today' : `${days} d`
}

/**
 * A source's result: icon plus words, never color alone. With `onResolve`, a
 * blocked, failed or unavailable store page also gets a Solve or Fix button
 * that opens it in a browser window; `solveUnavailable` explains instead,
 * where this server cannot open a visible window.
 */
export function ResultBadge({
  source,
  now,
  onResolve,
  solveUnavailable,
}: {
  source: MonitoredSource
  /** With `now`, stock badges say how long ago they changed. */
  now?: number
  onResolve?: () => void
  solveUnavailable?: string
}) {
  if (
    (source.result === 'drop' || source.result === 'increase') &&
    source.deltaMinor !== null
  )
    return (
      <span
        className="pd-badge"
        data-result={source.result}
        title={
          source.changedAt
            ? `${RESULT_LABEL[source.result]} ${new Date(source.changedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}${source.fluctuating ? '; the price has also gone back and forth' : ''}`
            : undefined
        }
      >
        {source.deltaMinor < 0 ? '▼' : '▲'}{' '}
        {money(Math.abs(source.deltaMinor), source.currency)}
        {source.deltaPct !== null ? ` · ${percentLabel(source.deltaPct)}` : ''}
      </span>
    )
  const icon: Record<SourceResult, string> = {
    drop: '▼',
    increase: '▲',
    restocked: '↺',
    out_of_stock: '⊘',
    same: '=',
    attention: '!',
    pending: '…',
  }
  const text =
    source.result === 'attention'
      ? source.status === 'price_unavailable'
        ? 'Unavailable'
        : source.status === 'blocked'
          ? 'Blocked'
          : source.status === 'needs_review'
            ? 'Review'
            : 'Failed'
      : source.result === 'pending'
        ? 'Pending'
        : source.result === 'drop'
          ? 'Down'
          : source.result === 'increase'
            ? 'Up'
            : source.result === 'restocked' && source.restockedAt && now
              ? `Restocked · ${daysAgo(source.restockedAt, now).replace(/ d$/, ' d ago')}`
              : source.result === 'out_of_stock' && source.since && now
                ? `Out of stock · ${daysAgo(source.since, now)}`
                : RESULT_LABEL[source.result]
  // A quiet or put-off problem: a grey mark that says why, no Solve.
  const muted =
    source.result === 'attention' &&
    source.attention !== null &&
    source.attention.class !== 'attention'
      ? source.attention
      : null
  if (muted)
    return (
      <span
        className="pd-badge"
        data-result={source.result}
        data-attention={muted.class}
        title={verdictTitle(muted) ?? undefined}
      >
        {muted.class === 'snoozed' ? '◷' : icon[source.result]} {text}
        {muted.class === 'snoozed'
          ? ` · later ${new Date(muted.until).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
          : null}
      </span>
    )
  if (source.result === 'attention' && solveUnavailable)
    return (
      <span
        className="pd-badge"
        data-result={source.result}
        title={solveUnavailable}
      >
        {icon[source.result]} {text}
      </span>
    )
  const solvable =
    source.status === 'blocked' ||
    source.status === 'failed' ||
    source.status === 'price_unavailable'
  if (source.result === 'attention' && solvable && onResolve) {
    const blocked = source.status === 'blocked'
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <span className="pd-badge" data-result={source.result}>
          {icon[source.result]} {text}
        </span>
        <Button
          type="button"
          variant="outline"
          size="xs"
          data-price-solve
          title={
            blocked
              ? 'Solve the bot check in a browser window'
              : 'Open the store page in a browser window to fix it'
          }
          aria-label={`${blocked ? 'Solve the bot check' : 'Fix the page'} at ${storeLabel(source.storeName)} in a browser`}
          onClick={(event) => {
            event.stopPropagation()
            onResolve()
          }}
        >
          <AppWindow className="size-3" aria-hidden="true" />
          {blocked ? 'Solve' : 'Fix'}
        </Button>
      </span>
    )
  }
  if (source.result === 'same' && (source.fluctuating || source.driftPct))
    return (
      <span
        className="pd-badge"
        data-result="same"
        data-fluctuating={source.fluctuating || undefined}
        title={
          source.fluctuating
            ? 'The price moved and came back to an earlier level in the last 30 days, so it counts as no change.'
            : 'The price moved by less than the Minimum change in Settings, so it counts as no change.'
        }
      >
        {source.fluctuating ? '~ Fluctuating' : `${icon.same} ${text}`}
        {source.driftPct ? (
          <span className="pd-drift"> · {driftLabel(source.driftPct)}</span>
        ) : null}
      </span>
    )
  const since =
    source.result === 'out_of_stock' && source.since
      ? source.since
      : source.result === 'restocked'
        ? source.restockedAt
        : null
  return (
    <span
      className="pd-badge"
      data-result={source.result}
      title={
        since
          ? `Since ${new Date(since).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
          : undefined
      }
    >
      {icon[source.result]} {text}
    </span>
  )
}
