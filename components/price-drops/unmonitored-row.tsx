'use client'

import Link from 'next/link'
import { Loader2, Play, Plus } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import type {
  UnmonitoredKnife,
  UnmonitoredReason,
} from '@/lib/price-monitor/insights'
import { cn } from '@/lib/utils'
import { money, relativeTime } from './price-format'
import { KnifeThumb } from './price-ui'

const REASON_TEXT: Record<UnmonitoredReason, string> = {
  stopped: 'Stopped',
  paused: 'All its stores are paused',
  no_link: 'No store link yet',
  sold: 'Sold, skipped in Settings',
  out_of_scope: 'Outside What to monitor in Settings',
}

/** A knife nothing checks: why, its last price, and what turns it on. */
export function UnmonitoredRow({
  item,
  now,
  selected,
  resuming,
  onSelect,
  onResume,
}: {
  item: UnmonitoredKnife
  now: number
  selected: boolean
  resuming: boolean
  onSelect: () => void
  onResume: () => void
}) {
  const { knife, reason } = item
  const name = `${knife.brand} ${knife.name}`.trim()
  const bySettings = reason === 'sold' || reason === 'out_of_scope'
  return (
    <div
      data-price-unmonitored-row={reason}
      data-knife-row={knife.id}
      data-selected={selected || undefined}
      onClick={onSelect}
    >
      <KnifeThumb
        knife={knife}
        className="h-11 w-[60px] rounded-[10px]"
        photoStage
      />
      <div className="min-w-0">
        <button
          type="button"
          data-price-name
          aria-pressed={selected}
          className="block max-w-full"
          onClick={(event) => {
            event.stopPropagation()
            onSelect()
          }}
        >
          {name}
        </button>
        {knife.subtitle ? (
          <span
            data-price-subtitle
            className="block truncate text-xs text-muted-foreground"
          >
            {knife.subtitle}
          </span>
        ) : null}
        <span className="block text-xs text-muted-foreground">
          {REASON_TEXT[reason]}
          {item.lastCheckedAt
            ? ` · last checked ${relativeTime(item.lastCheckedAt, now)}`
            : null}
        </span>
      </div>
      <div data-price-last>
        {item.bestPriceMinor !== null ? (
          <>
            <b>{money(item.bestPriceMinor, item.currency)}</b>
            <span>last price</span>
          </>
        ) : item.outOfStock ? (
          <span>Out of stock</span>
        ) : null}
      </div>
      <div onClick={(event) => event.stopPropagation()}>
        {reason === 'no_link' ? (
          <Link
            href={`/collection/${encodeURIComponent(knife.id)}?edit=1`}
            className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}
            aria-label={`Add a store link to ${name}`}
          >
            <Plus className="size-3.5" />
            Add link
          </Link>
        ) : bySettings ? (
          <Link
            href="/settings?tab=prices"
            className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }))}
            aria-label={`Change in Settings why ${name} is not monitored`}
          >
            Settings
          </Link>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={resuming}
            aria-label={`Resume monitoring ${name}`}
            onClick={onResume}
          >
            {resuming ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Play className="size-3.5" />
            )}
            Resume
          </Button>
        )}
      </div>
    </div>
  )
}
