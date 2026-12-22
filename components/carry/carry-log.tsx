'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronLeft, ChevronRight, ImageIcon } from 'lucide-react'
import { useCarry } from '@/components/providers/carry-provider'
import { useKnives } from '@/components/providers/knives-provider'
import Image from '@/components/vault-image'
import {
  CARRY_REST_DAYS,
  carryAgo,
  formatCarryMoney,
  summarizeCarry,
  type CarriedKnife,
  type CarrySummary,
} from '@/lib/carry'
import { getImageUrl, type Knife } from '@/lib/data'
import { spotlightDateKey } from '@/lib/spotlight'
import styles from './carry-log.module.css'

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
const PREVIEW_LIMIT = 6
const RANKINGS = [
  { value: 'most', label: 'Most carried' },
  { value: 'cost', label: 'Cost per carry' },
  { value: 'resting', label: 'Resting' },
] as const
type Ranking = (typeof RANKINGS)[number]['value']

const number = new Intl.NumberFormat('en-US')
const parseDay = (day: string) => new Date(`${day}T00:00:00`)
const fullName = (knife: Knife) => `${knife.brand} ${knife.name}`.trim()
const knifeHref = (knife: Knife) =>
  `/collection/${encodeURIComponent(knife.id)}`
const plural = (count: number, one: string, many: string) =>
  `${number.format(count)} ${count === 1 ? one : many}`

function formatDay(day: string, options: Intl.DateTimeFormatOptions) {
  return parseDay(day).toLocaleDateString('en-US', options)
}

/** The Insights panel shows once the log can be read or has failed to load. */
export function useCarryLogVisible(): boolean {
  const { available, status, today } = useCarry()
  return available && status !== 'loading' && today !== null
}

function Thumb({ knife, sizes }: { knife: Knife; sizes: string }) {
  return knife.images[0] ? (
    <Image
      src={getImageUrl(knife.images[0])}
      alt=""
      fill
      sizes={sizes}
      className="object-contain"
      referrerPolicy="no-referrer"
    />
  ) : (
    <ImageIcon size={13} aria-hidden="true" />
  )
}

function CarryCalendar({
  byDay,
  knivesById,
  today,
}: {
  byDay: CarrySummary<Knife>['byDay']
  knivesById: ReadonlyMap<string, Knife>
  today: string
}) {
  const [selected, setSelected] = useState(today)
  const [month, setMonth] = useState(today.slice(0, 7))
  const gridRef = useRef<HTMLDivElement>(null)
  const focusRef = useRef<string>(undefined)

  // Focus a day once its month has rendered.
  useEffect(() => {
    const day = focusRef.current
    if (!day) return
    focusRef.current = undefined
    gridRef.current
      ?.querySelector<HTMLButtonElement>(`[data-day="${day}"]`)
      ?.focus()
  })

  const lastMonth = today.slice(0, 7)
  const firstMonth = [...byDay.keys()].reduce(
    (first, day) => (day < first ? day.slice(0, 7) : first),
    lastMonth,
  )
  const [year, monthNumber] = month.split('-').map(Number)
  const first = new Date(year, monthNumber - 1, 1)
  const dayCount = new Date(year, monthNumber, 0).getDate()
  const days = Array.from(
    { length: dayCount },
    (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`,
  )
  const pageBy = (step: -1 | 1) =>
    setMonth(
      spotlightDateKey(new Date(year, monthNumber - 1 + step, 1)).slice(0, 7),
    )
  const namesOn = (day: string) =>
    (byDay.get(day) ?? []).flatMap((id) => knivesById.get(id) ?? [])
  const rovingDay = selected.startsWith(month)
    ? selected
    : days.findLast((day) => day <= today)
  const picked = namesOn(selected)

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, day: string) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[
      event.key
    ]
    if (!step) return
    event.preventDefault()
    const date = parseDay(day)
    date.setDate(date.getDate() + step)
    const next = spotlightDateKey(date)
    if (next > today || next.slice(0, 7) < firstMonth) return
    focusRef.current = next
    setSelected(next)
    setMonth(next.slice(0, 7))
  }

  return (
    <div>
      <div className={styles.monthHeader}>
        <h3 aria-live="polite">
          {first.toLocaleDateString('en-US', {
            month: 'long',
            year: 'numeric',
          })}
        </h3>
        <div>
          <button
            type="button"
            aria-label="Previous month"
            disabled={month <= firstMonth}
            onClick={() => pageBy(-1)}
          >
            <ChevronLeft size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Next month"
            disabled={month >= lastMonth}
            onClick={() => pageBy(1)}
          >
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div
        ref={gridRef}
        role="group"
        aria-label="Carries by day. Arrow keys move between days."
        className={styles.calendar}
      >
        {WEEKDAYS.map((label) => (
          <span key={label} aria-hidden="true" className={styles.weekday}>
            {label}
          </span>
        ))}
        {days.map((day, index) => {
          const style =
            index === 0
              ? { gridColumnStart: ((first.getDay() + 6) % 7) + 1 }
              : undefined
          if (day > today)
            return (
              <span
                key={day}
                aria-hidden="true"
                className={styles.future}
                style={style}
              >
                <span className={styles.dayNumber}>{index + 1}</span>
              </span>
            )
          const knives = namesOn(day)
          const names = knives.map(fullName).join(', ') || 'Nothing logged'
          return (
            <button
              key={day}
              type="button"
              data-day={day}
              data-carried={knives.length > 0 || undefined}
              className={styles.day}
              style={style}
              tabIndex={day === rovingDay ? 0 : -1}
              aria-pressed={day === selected}
              aria-label={`${formatDay(day, { weekday: 'long', month: 'long', day: 'numeric' })}: ${names}`}
              title={names}
              onClick={() => setSelected(day)}
              onKeyDown={(event) => onKeyDown(event, day)}
            >
              <span className={styles.dayNumber}>{index + 1}</span>
              {knives[0] && (
                <span className={styles.dayPhoto}>
                  <Thumb knife={knives[0]} sizes="80px" />
                </span>
              )}
              {knives.length > 1 && (
                <span className={styles.dayMore}>+{knives.length - 1}</span>
              )}
            </button>
          )
        })}
      </div>
      <p className={styles.readout} aria-live="polite">
        <strong>
          {formatDay(selected, {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
          })}
        </strong>
        {' · '}
        {picked.length
          ? picked.map((knife, index) => (
              <span key={knife.id}>
                {index > 0 && ', '}
                <Link href={knifeHref(knife)}>{fullName(knife)}</Link>
              </span>
            ))
          : 'Nothing logged'}
      </p>
    </div>
  )
}

function KnifeRow({
  knife,
  value,
  detail,
  share,
}: {
  knife: Knife
  value?: string
  detail: string
  /** Bar length in percent; without it the row shows the maker. */
  share?: number
}) {
  return (
    <li>
      <Link href={knifeHref(knife)} className={styles.row}>
        <span className={styles.thumb}>
          <Thumb knife={knife} sizes="38px" />
        </span>
        <span className={styles.identity}>
          <strong>{knife.name || 'Untitled knife'}</strong>
          {share === undefined ? (
            <small>{knife.brand || 'Maker not recorded'}</small>
          ) : (
            <span className={styles.meter} aria-hidden="true">
              <span style={{ width: `${share}%` }} />
            </span>
          )}
        </span>
        <span className={styles.value}>
          {value && <strong>{value}</strong>}
          <small>{detail}</small>
        </span>
      </Link>
    </li>
  )
}

function RankingRow({
  item,
  ranking,
  peak,
}: {
  item: CarriedKnife<Knife>
  ranking: Ranking
  peak: number
}) {
  const { knife, count, lastDay, daysSince, cost } = item
  if (ranking === 'most')
    return (
      <KnifeRow
        knife={knife}
        value={`${number.format(count)}×`}
        detail={carryAgo(daysSince)}
        share={(count / peak) * 100}
      />
    )
  if (ranking === 'cost')
    return (
      <KnifeRow
        knife={knife}
        value={formatCarryMoney(cost!.perCarry, cost!.currency)}
        detail={`${formatCarryMoney(cost!.price, cost!.currency)} ÷ ${number.format(count)}`}
      />
    )
  return (
    <KnifeRow
      knife={knife}
      value={`${number.format(daysSince)} days`}
      detail={`since ${formatDay(lastDay, { month: 'short', day: 'numeric' })}`}
    />
  )
}

const EMPTY_TEXT: Record<Ranking, string> = {
  most: 'No carries logged yet.',
  cost: 'None of the carried knives has a saved price.',
  resting: `No carried knife has rested for ${CARRY_REST_DAYS} days.`,
}

function CarryRankings({ summary }: { summary: CarrySummary<Knife> }) {
  const [ranking, setRanking] = useState<Ranking>('most')
  const [expanded, setExpanded] = useState(false)
  const [showNever, setShowNever] = useState(false)
  const items = {
    most: summary.mostCarried,
    cost: summary.lowestCost,
    resting: summary.resting,
  }[ranking]
  const never = summary.neverCarried

  return (
    <div>
      <div className={styles.rangeTabs} role="group" aria-label="Ranking">
        {RANKINGS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={ranking === value}
            onClick={() => {
              setRanking(value)
              setExpanded(false)
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {items.length ? (
        <ol className={styles.list} data-scroll={expanded || undefined}>
          {items.slice(0, expanded ? undefined : PREVIEW_LIMIT).map((item) => (
            <RankingRow
              key={item.knife.id}
              item={item}
              ranking={ranking}
              peak={items[0].count}
            />
          ))}
        </ol>
      ) : (
        <p className={styles.note}>{EMPTY_TEXT[ranking]}</p>
      )}
      {items.length > PREVIEW_LIMIT && (
        <button
          type="button"
          className={styles.textButton}
          aria-expanded={expanded}
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? 'Show fewer' : `Show all ${number.format(items.length)}`}
        </button>
      )}
      {ranking === 'cost' && (
        <p className={styles.note}>
          Price paid ÷ carries, or the regular price when no price paid is
          saved. Knives without a price are left out.
        </p>
      )}
      {ranking === 'resting' && never.length > 0 && (
        <>
          <p className={styles.note}>
            {plural(never.length, 'knife has', 'knives have')} no carry logged
            yet.{' '}
            <button
              type="button"
              className={styles.textButton}
              aria-expanded={showNever}
              onClick={() => setShowNever((current) => !current)}
            >
              {showNever ? 'Hide them' : 'Show them'}
            </button>
          </p>
          {showNever && (
            <ul className={styles.list} data-scroll>
              {never.map((knife) => (
                <KnifeRow key={knife.id} knife={knife} detail="Never carried" />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}

/** Insights: a photo calendar of carried knives with three rankings. */
export function CarryLog() {
  const { status, entries, today } = useCarry()
  const { ownedKnives, collectionCurrency } = useKnives()
  const summary = useMemo(
    () =>
      today
        ? summarizeCarry(ownedKnives, entries, today, collectionCurrency)
        : null,
    [ownedKnives, entries, today, collectionCurrency],
  )
  const knivesById = useMemo(
    () => new Map(ownedKnives.map((knife) => [knife.id, knife])),
    [ownedKnives],
  )

  if (status === 'error')
    return (
      <p role="alert" className={styles.note}>
        The carry log could not be loaded. Reload the page to try again.
      </p>
    )
  if (!summary || !today) return null
  if (!summary.carries)
    return (
      <p className={styles.note}>
        No carries logged yet. Open a knife and select Carry today, or use the
        arrow beside it to add a past day.
      </p>
    )

  const facts = [
    [
      number.format(summary.carries),
      summary.carries === 1 ? 'carry' : 'carries',
    ],
    [
      number.format(summary.days),
      summary.days === 1 ? 'day logged' : 'days logged',
    ],
    [
      `${number.format(summary.mostCarried.length)} of ${number.format(ownedKnives.length)}`,
      'knives carried',
    ],
    [number.format(summary.resting.length), `resting ${CARRY_REST_DAYS}+ days`],
  ]

  return (
    <div className={styles.root}>
      <dl className={styles.facts}>
        {facts.map(([value, label]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className={styles.columns}>
        <CarryCalendar
          byDay={summary.byDay}
          knivesById={knivesById}
          today={today}
        />
        <CarryRankings summary={summary} />
      </div>
    </div>
  )
}
