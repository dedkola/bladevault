'use client'

import type { ComponentProps, ReactNode } from 'react'
import { KnifePlate, useKnifeCutout } from '@/components/carry/knife-plate'
import { useKnives } from '@/components/providers/knives-provider'
import type { Knife } from '@/lib/data'
import type { MonitoredSource } from '@/lib/price-monitor/insights'
import { CheckStatusStrip } from './check-status'
import { money, percentLabel, relativeTime, storeLabel } from './price-format'
import {
  bestDeals,
  DAY_MS,
  movesSummary,
  recentMoves,
  type Deal,
  type MoveKind,
  type PriceMove,
} from './price-highlights-model'
import { KnifeThumb, useStoredValue } from './price-ui'
import styles from './price-highlights.module.css'

/** Rows on each side of the card. */
const ROWS = 5
/** A price read longer ago than this may be gone: its age is marked. */
const OLD_PRICE_MS = 2 * DAY_MS

type Period = 'day' | 'week'
const PERIODS: Record<
  Period,
  { label: string; title: string; empty: string; ms: number }
> = {
  day: {
    label: '24 h',
    title: 'Since yesterday',
    empty: 'No best price changed since yesterday.',
    ms: DAY_MS,
  },
  week: {
    label: '7 days',
    title: 'Last 7 days',
    empty: 'No best price changed in the last 7 days.',
    ms: 7 * DAY_MS,
  },
}
const parsePeriod = (raw: string | null): Period | null =>
  raw === 'day' || raw === 'week' ? raw : null

function CutoutPhoto({ knife }: { knife: Knife }) {
  return <KnifePlate {...useKnifeCutout(knife)} />
}

/** One knife: photo, name and store, its price and how far it moved. */
function HighlightRow({
  source,
  count = 1,
  at,
  old = false,
  price,
  note,
  change,
  tone,
  now,
  onSelect,
}: {
  source: MonitoredSource
  /** Versions of the model this row stands for. */
  count?: number
  at: string | null
  old?: boolean
  price: ReactNode
  note: ReactNode
  change: string
  tone: MoveKind
  now: number
  onSelect: () => void
}) {
  const { knives } = useKnives()
  const knife = knives.find((item) => item.id === source.knife.id)
  return (
    <li>
      <button type="button" className={styles.row} onClick={onSelect}>
        {knife ? (
          <CutoutPhoto knife={knife} />
        ) : (
          <KnifeThumb knife={source.knife} className={styles.thumb} />
        )}
        <span className={styles.name}>
          <b>
            <span>
              {source.knife.brand} {source.knife.name}
            </span>
            {count > 1 ? <span>&nbsp;×{count}</span> : null}
          </b>
          <small>
            <span>{storeLabel(source.storeName)}</span>
            {at ? (
              <span>
                &nbsp;·{' '}
                <span
                  data-old={old || undefined}
                  title={old ? 'This price may be out of date' : undefined}
                >
                  {relativeTime(at, now)}
                </span>
              </span>
            ) : null}
          </small>
        </span>
        <span className={styles.price}>
          {price}
          <small>{note}</small>
        </span>
        <span className={styles.change} data-tone={tone}>
          {change}
        </span>
      </button>
    </li>
  )
}

function DealRow({
  deal: { source, pct },
  now,
  onSelect,
}: {
  deal: Deal
  now: number
  onSelect: () => void
}) {
  return (
    <HighlightRow
      source={source}
      at={source.lastCheckedAt}
      old={
        source.lastCheckedAt !== null &&
        now - Date.parse(source.lastCheckedAt) > OLD_PRICE_MS
      }
      price={money(source.priceMinor, source.currency)}
      note={
        <>
          <span className="sr-only">regular price </span>
          <s>{money(source.paidMinor, source.currency)}</s>
        </>
      }
      change={`−${percentLabel(pct)}`}
      tone="down"
      now={now}
      onSelect={onSelect}
    />
  )
}

function MoveRow({
  move: { kind, sources, at },
  now,
  onSelect,
}: {
  move: PriceMove
  now: number
  onSelect: () => void
}) {
  const [source] = sources
  const samePrice = sources.every(
    (other) => other.priceMinor === source.priceMinor,
  )
  const price = money(source.priceMinor, source.currency)
  return (
    <HighlightRow
      source={source}
      count={sources.length}
      at={at}
      price={
        samePrice ? (
          price
        ) : (
          <span>
            <span className={styles.wide}>from </span>
            {price}
          </span>
        )
      }
      note={
        source.previousPriceMinor === null
          ? null
          : `was ${money(source.previousPriceMinor, source.currency)}`
      }
      change={
        kind === 'back' || source.deltaPct === null
          ? 'Back'
          : `${kind === 'up' ? '+' : '−'}${percentLabel(source.deltaPct)}`
      }
      tone={kind}
      now={now}
      onSelect={onSelect}
    />
  )
}

/**
 * The top of Price Drops: the best prices now, what changed since yesterday
 * or last week, and one line on whether the checks run.
 */
export function PriceHighlights({
  dealCount,
  onOpenKnife,
  onOpenModel,
  onShowDeals,
  ...status
}: ComponentProps<typeof CheckStatusStrip> & {
  /** Knives on the Down tab, where the link leads. */
  dealCount: number
  onOpenKnife: (knifeId: string) => void
  /** Lists every version of a model that moved together. */
  onOpenModel: (model: string) => void
  onShowDeals: () => void
}) {
  const { sources, now } = status
  const [period, setPeriod] = useStoredValue<Period>(
    'bladevault.priceDrops.changes',
    'day',
    parsePeriod,
  )
  const { title, empty, ms } = PERIODS[period]
  const deals = bestDeals(sources).slice(0, ROWS)
  const moves = recentMoves(sources, now - ms)

  return (
    <section
      className={styles.root}
      aria-label="Price highlights"
      data-price-highlights
    >
      <div className={styles.card}>
        <div className={styles.column}>
          <div className={styles.head}>
            <h2>Best prices now</h2>
            {dealCount > deals.length ? (
              <button
                type="button"
                className={styles.link}
                onClick={onShowDeals}
              >
                All {dealCount}
              </button>
            ) : null}
          </div>
          {deals.length ? (
            <ul className={styles.rows}>
              {deals.map((deal) => (
                <DealRow
                  key={deal.source.knife.id}
                  deal={deal}
                  now={now}
                  onSelect={() => onOpenKnife(deal.source.knife.id)}
                />
              ))}
            </ul>
          ) : (
            <p className={styles.empty}>
              No knife is below its regular price now.
            </p>
          )}
        </div>
        <div className={styles.column}>
          <div className={styles.head}>
            <h2>
              {title}
              {moves.length ? <small>{movesSummary(moves)}</small> : null}
            </h2>
            <div
              className={styles.rangeTabs}
              role="group"
              aria-label="Changes period"
            >
              {(Object.keys(PERIODS) as Period[]).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={period === value}
                  onClick={() => setPeriod(value)}
                >
                  {PERIODS[value].label}
                </button>
              ))}
            </div>
          </div>
          {moves.length ? (
            <ul className={styles.rows}>
              {moves.slice(0, ROWS).map((move) => {
                const { knife, sourceId } = move.sources[0]
                return (
                  <MoveRow
                    key={sourceId}
                    move={move}
                    now={now}
                    onSelect={() =>
                      move.sources.length > 1
                        ? onOpenModel(`${knife.brand} ${knife.name}`)
                        : onOpenKnife(knife.id)
                    }
                  />
                )
              })}
            </ul>
          ) : (
            <p className={styles.empty}>{empty}</p>
          )}
        </div>
        <CheckStatusStrip {...status} />
      </div>
    </section>
  )
}
