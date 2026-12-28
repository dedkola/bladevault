'use client'

import Link from 'next/link'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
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
import {
  KnifePlate,
  knifeTone,
  knifeTones,
  useKnifeCutout,
} from '@/components/carry/knife-plate'
import { useDayCursor } from '@/components/carry/use-day-cursor'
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
  daysSinceCarry,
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
import { cn } from '@/lib/utils'
import styles from './carry-log.module.css'

type Range = 'days' | 'months' | 'year'
/** Days are wide enough to pick one by one only in the short range. */
const EDITABLE_RANGE = 35
/** Fewer days where the dates of five weeks would run into each other. */
const NARROW_WIDTH = 640
const rangesFor = (narrow: boolean) =>
  [
    narrow
      ? { id: 'days', days: 14, label: '2 weeks' }
      : { id: 'days', days: EDITABLE_RANGE, label: '5 weeks' },
    { id: 'months', days: 182, label: '6 months' },
    { id: 'year', days: 365, label: 'Year' },
  ] as const satisfies readonly { id: Range; days: number; label: string }[]
const LANE_LIMIT = 7
const SUMMARY_LIMIT = 3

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
const CARE_LEGEND = [
  ['sharpening', 'Sharpened'],
  ['lubrication', 'Lubricated'],
  ['cleaning', 'Cleaned'],
  ['service', 'Service'],
] as const satisfies readonly (readonly [CareSessionKind, string])[]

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

/** The open day as a column behind the bars and the dates. */
function SelectedDay({
  day,
  windowDays,
}: {
  day: string | null
  windowDays: readonly string[]
}) {
  const index = day === null ? -1 : windowDays.indexOf(day)
  if (index < 0) return null
  return (
    <span
      aria-hidden="true"
      className={styles.selected}
      style={{
        left: `${(index / windowDays.length) * 100}%`,
        width: `${100 / windowDays.length}%`,
      }}
    />
  )
}

/** The dates above the lanes; each opens its day on the page. */
function DateRow({
  windowDays,
  today,
  selectedDay,
  onSelectDay,
}: {
  windowDays: readonly string[]
  today: string
  selectedDay: string
  onSelectDay: (day: string) => void
}) {
  const cursor = useDayCursor(windowDays[0], windowDays.at(-1)!, selectedDay)
  return (
    <div
      role="group"
      aria-label="Open a day"
      className={styles.dates}
      style={{ '--days': windowDays.length } as CSSProperties}
      onKeyDown={cursor.onKeyDown}
    >
      {windowDays.map((day) => {
        const weekday = formatDay(day, { weekday: 'short' })
        return (
          <button
            key={day}
            type="button"
            data-day={day}
            data-weekend={/^S/.test(weekday) || undefined}
            tabIndex={day === cursor.tabDay ? 0 : -1}
            aria-pressed={day === selectedDay}
            aria-current={day === today ? 'date' : undefined}
            aria-label={formatDay(day, {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
            })}
            title={formatDay(day, {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
            })}
            onClick={() => {
              cursor.setCursor(day)
              onSelectDay(day)
            }}
          >
            <span>{weekday[0]}</span>
            <b>{Number(day.slice(8))}</b>
          </button>
        )
      })}
    </div>
  )
}

function Lane({
  lane,
  care,
  sinceText,
  windowDays,
  selectedDay,
  readOnly,
  drag,
  onDrag,
  onCommit,
}: {
  lane: CarryLane<Knife>
  care: CareDays
  sinceText: ReactNode
  windowDays: readonly string[]
  /** The day open on the page, marked through every lane. */
  selectedDay: string | null
  readOnly: boolean
  drag: Drag | null
  onDrag: (drag: Drag | null) => void
  onCommit: (change: Change) => void
}) {
  const { knife, days } = lane
  const plate = useKnifeCutout(knife)
  const start = windowDays[0]
  const end = windowDays.at(-1)!
  const cursor = useDayCursor(start, end)
  // The browser sends a click after a press that already changed the days.
  const pressedRef = useRef(false)
  const isFar = windowDays.length > EDITABLE_RANGE
  const editable = !readOnly && !isFar && canCarry(knife)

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
    event.currentTarget.setPointerCapture(event.pointerId)
    pressedRef.current = true
    cursor.setCursor(day)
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

  return (
    <li
      className={styles.lane}
      style={
        {
          '--knife': plate.color,
          '--lane-bar': knifeTone(plate.color),
          '--days': windowDays.length,
        } as CSSProperties
      }
    >
      <Link href={knifeHref(knife)} className={styles.who}>
        <KnifePlate {...plate} />
        <strong>{shortName(knife)}</strong>
      </Link>
      <div
        className={styles.track}
        data-far={isFar || undefined}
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
          onKeyDown: cursor.onKeyDown,
        })}
      >
        <SelectedDay day={selectedDay} windowDays={windowDays} />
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
            {windowDays.map((day, index) => {
              const events = care.get(day)
              const hint = dayHint(day)
              return (
                <button
                  key={day}
                  type="button"
                  data-day={day}
                  tabIndex={day === cursor.tabDay ? 0 : -1}
                  aria-pressed={shown.has(day)}
                  aria-label={`${shortName(knife)}, ${hint}: ${shown.has(day) ? 'carried' : 'not carried'}${events ? `. ${careText(events)}` : ''}`}
                  data-hint={hint}
                  data-late={index >= windowDays.length / 2 || undefined}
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

type CarryLogProps =
  /** Insights: the last weeks at a glance, without anything to change. */
  | { summary: true; day?: undefined; onSelectDay?: undefined }
  /** The Carry page: the whole log, together with the day open above it. */
  | { summary?: false; day: string; onSelectDay: (day: string) => void }

/** One lane per carried knife, with its care days on the same line. */
export function CarryLog({
  summary = false,
  day: selectedDay,
  onSelectDay,
}: CarryLogProps) {
  const { status, entries, today, setCarriedDays } = useCarry()
  const { ownedKnives } = useKnives()
  const { reminders } = useCare()
  const history = useMaintenanceHistory()
  const [narrow, setNarrow] = useState(false)
  const [rangeId, setRangeId] = useState<Range>('days')
  const ranges = rangesFor(narrow)
  const { days: range, label: rangeLabel } = ranges.find(
    ({ id }) => id === rangeId,
  )!
  const [page, setPage] = useState(0)
  // The days on screen follow the open day, until the collector pages away.
  const [followedDay, setFollowedDay] = useState(selectedDay)
  const pageOf = (day: string | undefined, days: number) =>
    day && today ? Math.floor(daysSinceCarry(day, today) / days) : 0
  if (selectedDay !== followedDay) {
    setFollowedDay(selectedDay)
    setPage(pageOf(selectedDay, range))
  }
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

  const measure = useCallback((node: HTMLDivElement | null) => {
    if (!node || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) =>
      setNarrow(entry.contentRect.width < NARROW_WIDTH),
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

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
      <div ref={measure} className={cn(styles.root, knifeTones)}>
        <p className={styles.note}>
          {summary
            ? 'No carries logged yet. Select Details to log what is in your pocket.'
            : 'No carries logged yet. Pick a knife above, or open one in your collection and select Carry today.'}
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
  const limit = summary ? SUMMARY_LIMIT : LANE_LIMIT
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
    : sorted.slice(0, limit)
  const canExpand =
    !summary && (expanded || Math.min(limit, sorted.length) < lanes.length)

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
  const heading = (value: Sort, label: string) =>
    summary ? (
      <span data-column={value}>{label}</span>
    ) : (
      <button
        type="button"
        data-column={value}
        aria-pressed={sort === value}
        onClick={() => setSort(sort === value ? 'recent' : value)}
      >
        {label}
      </button>
    )

  return (
    <div ref={measure} className={cn(styles.root, knifeTones)}>
      <div className={styles.top}>
        <p className={styles.sentence}>{describeCarry(lanes, today)}</p>
        {!summary && (
          <div className={styles.controls}>
            {(page > 0 || firstDay < start) && (
              <div className={styles.pager}>
                <Button
                  variant="outline"
                  size="icon-sm"
                  aria-label={`Previous ${rangeLabel.toLowerCase()}`}
                  disabled={firstDay >= start}
                  onClick={() => setPage(page + 1)}
                >
                  <ChevronLeft aria-hidden="true" />
                </Button>
                <Button
                  variant="outline"
                  size="icon-sm"
                  aria-label={`Next ${rangeLabel.toLowerCase()}`}
                  disabled={page === 0}
                  onClick={() => setPage(page - 1)}
                >
                  <ChevronRight aria-hidden="true" />
                </Button>
              </div>
            )}
            <div className={styles.rangeTabs} role="group" aria-label="Period">
              {ranges.map(({ id, days, label }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={rangeId === id}
                  onClick={() => {
                    setRangeId(id)
                    setPage(pageOf(selectedDay, days))
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className={styles.head}>
        {onSelectDay && !isFar ? (
          <DateRow
            windowDays={windowDays}
            today={today}
            selectedDay={selectedDay}
            onSelectDay={onSelectDay}
          />
        ) : (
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
        )}
        {heading('count', 'Carries')}
        {heading('sharpening', 'Since sharpening')}
      </div>
      {visible.length ? (
        <ul aria-label="Knives" className={styles.lanes}>
          {visible.map((lane) => (
            <Lane
              key={lane.knife.id}
              lane={lane}
              care={care.get(lane.knife.id) ?? NO_CARE}
              sinceText={sinceText(lane)}
              windowDays={windowDays}
              selectedDay={selectedDay ?? null}
              readOnly={summary}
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

      <div className={styles.foot}>
        {!summary && (
          <p className={styles.help}>
            {isFar
              ? `A dot above a lane is logged care. Switch to ${ranges[0].label} to change days.`
              : 'Select a date to open it above. Click or drag along a line to add and remove days of that knife.'}
          </p>
        )}
        {!isFar && (
          <ul aria-label="Care marks" className={styles.legend}>
            {CARE_LEGEND.map(([kind, label]) => {
              const Icon = CARE_ICONS[kind]
              return (
                <li key={kind}>
                  <Icon aria-hidden="true" />
                  {label}
                </li>
              )
            })}
          </ul>
        )}
        {!summary && (undoButton || canExpand) && (
          <div className={styles.actions}>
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
    </div>
  )
}
