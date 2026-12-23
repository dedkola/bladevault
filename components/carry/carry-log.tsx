'use client'

import Link from 'next/link'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Droplet,
  Slice,
  SprayCan,
  Undo2,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import { KnifePlate, useKnifeCutout } from '@/components/carry/knife-plate'
import { useCare } from '@/components/providers/care-provider'
import { useCarry } from '@/components/providers/carry-provider'
import { useKnives } from '@/components/providers/knives-provider'
import { Button } from '@/components/ui/button'
import {
  careSessionKind,
  careTrackForType,
  localDay,
  type CareSessionKind,
} from '@/lib/care-insights'
import {
  buildCarryLanes,
  canCarry,
  carryDaysBetween,
  carryRuns,
  describeCarry,
  formatCarryDay,
  shiftCarryDay,
  type CarryEntry,
  type CarryLane,
} from '@/lib/carry'
import {
  maintenanceTypeLabel,
  type Knife,
  type MaintenanceEvent,
} from '@/lib/data'
import { useMaintenanceHistory } from '@/lib/use-maintenance-history'
import styles from './carry-log.module.css'

const RANGES = [
  { days: 35, label: '5 weeks' },
  { days: 182, label: '6 months' },
] as const
/** Days are wide enough to pick one by one only in the short range. */
const EDITABLE_RANGE = 35
const LANE_LIMIT = 7

const CARE_ICONS: Record<CareSessionKind, LucideIcon> = {
  sharpening: Slice,
  lubrication: Droplet,
  cleaning: SprayCan,
  service: Wrench,
  other: Wrench,
}
/** The mark shows the first of these when one day has several jobs. */
const CARE_ORDER: CareSessionKind[] = [
  'service',
  'sharpening',
  'lubrication',
  'cleaning',
  'other',
]

type Change = { knife: Knife; days: readonly string[]; carried: boolean }
type Drag = { knifeId: string; from: string; to: string; carried: boolean }
type Sort = 'recent' | 'count' | 'sharpening'
type CareDays = ReadonlyMap<string, MaintenanceEvent[]>

const NO_CARE: CareDays = new Map()
const number = new Intl.NumberFormat('en-US')
const plural = (count: number, one: string, many: string) =>
  `${number.format(count)} ${count === 1 ? one : many}`
const fullName = (knife: Knife) => `${knife.brand} ${knife.name}`.trim()
const shortName = (knife: Knife) => knife.name || 'Untitled knife'
const knifeHref = (knife: Knife) =>
  `/collection/${encodeURIComponent(knife.id)}`
const formatDay = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    ...options,
  })

/** The Insights panel shows once the log can be read or has failed to load. */
export function useCarryLogVisible(): boolean {
  const { available, status, today } = useCarry()
  return available && status !== 'loading' && today !== null
}

function careText(events: readonly MaintenanceEvent[]): string {
  return events
    .map(({ type, notes }) => {
      const note = notes.trim().replace(/\s+/g, ' ')
      const short = note.length > 60 ? `${note.slice(0, 59)}…` : note
      return maintenanceTypeLabel(type) + (short ? ` (${short})` : '')
    })
    .join(', ')
}

function careKind(events: readonly MaintenanceEvent[]): CareSessionKind {
  const kinds = events.map(({ type }) => careSessionKind(type))
  return CARE_ORDER.find((kind) => kinds.includes(kind)) ?? 'other'
}

function Lane({
  lane,
  care,
  sinceText,
  windowDays,
  drag,
  onDrag,
  onCommit,
}: {
  lane: CarryLane<Knife>
  care: CareDays
  sinceText: ReactNode
  windowDays: readonly string[]
  drag: Drag | null
  onDrag: (drag: Drag | null) => void
  onCommit: (change: Change) => void
}) {
  const { knife, days } = lane
  const plate = useKnifeCutout(knife)
  const start = windowDays[0]
  const end = windowDays.at(-1)!
  const [cursor, setCursor] = useState(end)
  // The browser sends a click after a press that already changed the days.
  const pressedRef = useRef(false)
  const trackRef = useRef<HTMLDivElement>(null)
  const editable = windowDays.length <= EDITABLE_RANGE && canCarry(knife)
  const focusDay = cursor >= start && cursor <= end ? cursor : end

  const shown = useMemo(() => {
    if (!drag) return days
    const next = new Set(days)
    for (const day of carryDaysBetween(drag.from, drag.to))
      if (drag.carried) next.add(day)
      else next.delete(day)
    return next
  }, [days, drag])
  const position = (day: string) =>
    (windowDays.indexOf(day) / windowDays.length) * 100
  const runs = carryRuns(shown).flatMap((run) => {
    if (run.end < start || run.start > end) return []
    const from = run.start < start ? start : run.start
    const to = run.end > end ? end : run.end
    const length = windowDays.indexOf(to) - windowDays.indexOf(from) + 1
    return { ...run, from, to, length }
  })

  /** The day as it is named on screen, with the length of its run. */
  function dayHint(day: string): string {
    const run = runs.find(({ from, to }) => from <= day && day <= to)
    const name = formatDay(day, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    })
    return run && run.days > 1 ? `${name}, ${run.days} days in a row` : name
  }
  function dragHint({ from, to, carried }: Drag): string {
    const dragged = carryDaysBetween(from, to)
    return `${carried ? 'Add' : 'Remove'} ${formatCarryDay(dragged[0])}${
      dragged.length > 1 ? ` – ${formatCarryDay(dragged.at(-1)!)}` : ''
    }`
  }

  function commit(from: string, to: string, carried: boolean) {
    const changed = carryDaysBetween(from, to).filter(
      (day) => days.has(day) !== carried,
    )
    if (changed.length) onCommit({ knife, days: changed, carried })
  }

  const dayOf = (target: EventTarget) =>
    (target as HTMLElement).closest<HTMLElement>('[data-day]')?.dataset.day

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    const day = dayOf(event.target)
    if (event.button !== 0 || !day) return
    pressedRef.current = true
    event.currentTarget.setPointerCapture?.(event.pointerId)
    setCursor(day)
    onDrag({ knifeId: knife.id, from: day, to: day, carried: !days.has(day) })
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!drag) return
    const { left, width } = event.currentTarget.getBoundingClientRect()
    if (!width) return
    const index = Math.floor(
      ((event.clientX - left) / width) * windowDays.length,
    )
    const to = windowDays[Math.max(0, Math.min(windowDays.length - 1, index))]
    if (to !== drag.to) onDrag({ ...drag, to })
  }

  function endPress() {
    onDrag(null)
    // The click, if any, follows in the same task.
    window.setTimeout(() => {
      pressedRef.current = false
    })
  }

  function onPointerUp() {
    if (drag) commit(drag.from, drag.to, drag.carried)
    endPress()
  }

  // Keyboards and screen readers click without a press.
  function onClick(event: MouseEvent<HTMLDivElement>) {
    const day = dayOf(event.target)
    if (!pressedRef.current && day) commit(day, day, !days.has(day))
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const next = {
      ArrowLeft: shiftCarryDay(focusDay, -1),
      ArrowRight: shiftCarryDay(focusDay, 1),
      Home: start,
      End: end,
    }[event.key]
    if (!next) return
    event.preventDefault()
    if (next < start || next > end) return
    setCursor(next)
    trackRef.current
      ?.querySelector<HTMLButtonElement>(`[data-day="${next}"]`)
      ?.focus()
  }

  return (
    <li
      className={styles.lane}
      style={
        {
          '--knife': plate.color,
          '--days': windowDays.length,
        } as CSSProperties
      }
    >
      <Link href={knifeHref(knife)} className={styles.who}>
        <KnifePlate {...plate} />
        <strong>{shortName(knife)}</strong>
      </Link>
      <div
        ref={trackRef}
        className={styles.track}
        data-far={windowDays.length > EDITABLE_RANGE || undefined}
        role="group"
        aria-label={`${fullName(knife)}, carried on ${plural(
          windowDays.filter((day) => days.has(day)).length,
          'day',
          'days',
        )} from ${formatCarryDay(start)} to ${formatCarryDay(end)}`}
        {...(editable && {
          onPointerDown,
          onPointerMove,
          onPointerUp,
          onPointerCancel: endPress,
          onClick,
          onKeyDown,
        })}
      >
        {runs.map((run) => {
          const text = plural(run.days, 'day', 'days')
          // The length is written in the part of the bar after its last mark.
          const clear = carryDaysBetween(run.from, run.to)
            .reverse()
            .findIndex((day) => care.has(day))
          const room = clear < 0 ? 1 : clear / run.length
          return (
            <span
              key={run.start}
              className={styles.bar}
              title={
                run.days === 1
                  ? formatCarryDay(run.start)
                  : `${formatCarryDay(run.start)} – ${formatCarryDay(run.end)}, ${text}`
              }
              style={{
                left: `${position(run.from)}%`,
                width: `${(run.length / windowDays.length) * 100}%`,
              }}
            >
              {run.length > 2 && room > 0 && (
                <span
                  className={styles.length}
                  style={{ width: `${room * 100}%` }}
                >
                  <span>{text}</span>
                </span>
              )}
            </span>
          )
        })}
        {windowDays.map((day, index) => {
          const events = care.get(day)
          if (!events) return null
          const Icon = CARE_ICONS[careKind(events)]
          return (
            <span
              key={day}
              className={styles.mark}
              data-carried={shown.has(day) || undefined}
              title={`${careText(events)}, ${formatCarryDay(day)}`}
              style={
                {
                  '--at': `${((index + 0.5) / windowDays.length) * 100}%`,
                } as CSSProperties
              }
            >
              <Icon aria-hidden="true" />
              {/* Where days can be edited, their buttons say this. */}
              {!editable && (
                <span className="sr-only">
                  {careText(events)}, {formatCarryDay(day)}
                </span>
              )}
            </span>
          )
        })}
        {editable && (
          <div className={styles.days}>
            {windowDays.map((day) => {
              const events = care.get(day)
              const hint = dayHint(day)
              return (
                <button
                  key={day}
                  type="button"
                  data-day={day}
                  tabIndex={day === focusDay ? 0 : -1}
                  aria-pressed={shown.has(day)}
                  aria-label={`${shortName(knife)}, ${hint}: ${shown.has(day) ? 'carried' : 'not carried'}${events ? `. ${careText(events)}` : ''}`}
                  data-hint={hint}
                  title={events && careText(events)}
                />
              )
            })}
          </div>
        )}
        {drag && (
          <span
            className={styles.hint}
            style={
              position(drag.to) < 50
                ? { left: `${position(drag.to)}%` }
                : {
                    right: `${100 - position(drag.to) - 100 / windowDays.length}%`,
                  }
            }
          >
            {dragHint(drag)}
          </span>
        )}
      </div>
      <span className={styles.count}>
        {number.format(days.size)}
        <span className={styles.unit}>
          {days.size === 1 ? ' carry' : ' carries'}
        </span>
      </span>
      <span className={styles.since}>{sinceText}</span>
    </li>
  )
}

/** Insights: one lane per carried knife, with its care days on the same line. */
export function CarryLog() {
  const { status, entries, today, setCarriedDays } = useCarry()
  const { ownedKnives } = useKnives()
  const { reminders } = useCare()
  const history = useMaintenanceHistory()
  const [range, setRange] = useState<number>(RANGES[0].days)
  const [page, setPage] = useState(0)
  const [sort, setSort] = useState<Sort>('recent')
  const [expanded, setExpanded] = useState(false)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [pending, setPending] = useState<readonly Change[]>([])
  const [undo, setUndo] = useState<Change | null>(null)

  useEffect(() => {
    if (!drag) return
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setDrag(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drag])

  // Changes show at once and stay in place while they are being saved.
  const lanes = useMemo(() => {
    const current = pending.reduce<readonly CarryEntry[]>(
      (list, { knife, days, carried }) => {
        const rest = list.filter(
          (entry) => entry.knifeId !== knife.id || !days.includes(entry.day),
        )
        return carried
          ? [...rest, ...days.map((day) => ({ knifeId: knife.id, day }))]
          : rest
      },
      entries,
    )
    return buildCarryLanes(ownedKnives, current)
  }, [ownedKnives, entries, pending])
  const care = useMemo(() => {
    const byKnife = new Map<string, Map<string, MaintenanceEvent[]>>()
    for (const event of history.events) {
      const day = localDay(event.occurredAt)
      if (!day) continue
      const days = byKnife.get(event.knifeId) ?? new Map()
      byKnife.set(event.knifeId, days)
      days.set(day, [...(days.get(day) ?? []), event])
    }
    return byKnife
  }, [history.events])

  if (status === 'error')
    return (
      <p role="alert" className={styles.note}>
        The carry log could not be loaded. Reload the page to try again.
      </p>
    )
  if (!today) return null

  async function save(change: Change, canUndo = true) {
    setUndo(null)
    setPending((list) => [...list, change])
    const saved = await setCarriedDays(
      {
        knifeId: change.knife.id,
        days: change.days,
        carried: change.carried,
      },
      fullName(change.knife),
    )
    setPending((list) => list.filter((item) => item !== change))
    if (canUndo && saved.length) setUndo({ ...change, days: saved })
  }

  const undoButton = undo && (
    <Button
      variant="outline"
      size="sm"
      onClick={() => void save({ ...undo, carried: !undo.carried }, false)}
    >
      <Undo2 aria-hidden="true" />
      Undo {undo.carried ? 'adding' : 'removing'}{' '}
      {undo.days.length === 1
        ? formatCarryDay(undo.days[0])
        : `${undo.days.length} days`}
    </Button>
  )

  if (!lanes.length)
    return (
      <div className={styles.root}>
        <p className={styles.note}>
          No carries logged yet. Open a knife and select Carry today, or use the
          arrow beside it to add a past day.
        </p>
        {undoButton}
      </div>
    )

  /** Carries after the day of the last sharpening; null without one. */
  function sinceSharpening({ knife, days }: CarryLane<Knife>): number | null {
    let last = ''
    for (const [day, events] of care.get(knife.id) ?? NO_CARE)
      if (
        day > last &&
        events.some(
          ({ type }) => careTrackForType(type, reminders) === 'sharpening',
        )
      )
        last = day
    return last ? [...days].filter((day) => day > last).length : null
  }
  const since = new Map(
    lanes.map((lane) => [lane.knife.id, sinceSharpening(lane)]),
  )

  const end = shiftCarryDay(today, -page * range)
  const windowDays = carryDaysBetween(shiftCarryDay(end, 1 - range), end)
  const start = windowDays[0]
  const firstDay = lanes.reduce(
    (first, lane) => (lane.firstDay < first ? lane.firstDay : first),
    today,
  )
  const isFar = range > EDITABLE_RANGE
  const ticks = windowDays.flatMap((day, index) => {
    const date = new Date(`${day}T00:00:00Z`)
    if (isFar ? date.getUTCDate() !== 1 : date.getUTCDay() !== 1) return []
    return {
      day,
      isLast: !isFar && index >= range - 2,
      left: (index / range) * 100,
      label: isFar ? formatDay(day, { month: 'short' }) : formatCarryDay(day),
    }
  })

  // By date, the short list holds the knives of the days on screen. Any other
  // order ranks the whole log.
  const sorted =
    sort === 'recent'
      ? lanes.filter(({ days }) => windowDays.some((day) => days.has(day)))
      : [...lanes].sort((left, right) =>
          sort === 'count'
            ? right.days.size - left.days.size
            : (since.get(right.knife.id) ?? -1) -
              (since.get(left.knife.id) ?? -1),
        )
  const visible = expanded
    ? sort === 'recent'
      ? lanes
      : sorted
    : sorted.slice(0, LANE_LIMIT)
  const canExpand =
    expanded || Math.min(LANE_LIMIT, sorted.length) < lanes.length

  function sinceText(lane: CarryLane<Knife>) {
    // Without the history, "not logged" could be wrong.
    if (!history.hasLoaded) return ''
    const count = since.get(lane.knife.id)
    return count == null ? (
      <>
        <span className={styles.unit}>Sharpening </span>not logged
      </>
    ) : (
      <>
        {number.format(count)}
        <span className={styles.wideUnit}>
          {count === 1 ? ' carry' : ' carries'}
        </span>
        <span className={styles.unit}> since sharpening</span>
      </>
    )
  }
  const sortButton = (value: Sort, label: string) => (
    <button
      type="button"
      data-sort={value}
      aria-pressed={sort === value}
      onClick={() => setSort(sort === value ? 'recent' : value)}
    >
      {label}
    </button>
  )

  return (
    <div className={styles.root}>
      <div className={styles.top}>
        <p className={styles.sentence}>{describeCarry(lanes, today)}</p>
        <div className={styles.controls}>
          {(page > 0 || firstDay < start) && (
            <div className={styles.pager}>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label={`Previous ${isFar ? '6 months' : '5 weeks'}`}
                disabled={firstDay >= start}
                onClick={() => setPage(page + 1)}
              >
                <ChevronLeft aria-hidden="true" />
              </Button>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label={`Next ${isFar ? '6 months' : '5 weeks'}`}
                disabled={page === 0}
                onClick={() => setPage(page - 1)}
              >
                <ChevronRight aria-hidden="true" />
              </Button>
            </div>
          )}
          <div className={styles.rangeTabs} role="group" aria-label="Period">
            {RANGES.map(({ days, label }) => (
              <button
                key={days}
                type="button"
                aria-pressed={range === days}
                onClick={() => {
                  setRange(days)
                  setPage(0)
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className={styles.head}>
        <div className={styles.axis} aria-hidden="true">
          {ticks.map(({ day, left, label, isLast }) => (
            <span
              key={day}
              data-last={isLast || undefined}
              // The last date keeps room for itself inside the lane.
              style={{ left: `min(${left}%, 100% - ${isFar ? 24 : 40}px)` }}
            >
              {label}
            </span>
          ))}
        </div>
        {sortButton('count', 'Carries')}
        {sortButton('sharpening', 'Since sharpening')}
      </div>
      {visible.length ? (
        <ul className={styles.lanes}>
          {visible.map((lane) => (
            <Lane
              key={lane.knife.id}
              lane={lane}
              care={care.get(lane.knife.id) ?? NO_CARE}
              sinceText={sinceText(lane)}
              windowDays={windowDays}
              drag={drag?.knifeId === lane.knife.id ? drag : null}
              onDrag={setDrag}
              onCommit={(change) => void save(change)}
            />
          ))}
        </ul>
      ) : (
        <p className={styles.empty}>
          Nothing logged from {formatCarryDay(start)} to {formatCarryDay(end)}.
        </p>
      )}

      {(undoButton || canExpand) && (
        <div className={styles.foot}>
          {undoButton}
          {canExpand && (
            <Button
              variant="outline"
              size="sm"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded
                ? 'Show fewer'
                : `Show all ${number.format(lanes.length)}`}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
