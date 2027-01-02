'use client'

import Link from 'next/link'
import { useId, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { fullKnifeName, knifeName } from '@/components/carry/knife-picker'
import { KnifePlate, useKnifeCutout } from '@/components/carry/knife-plate'
import { Button } from '@/components/ui/button'
import { formatCareDay, sortCareTypes } from '@/lib/care-day'
import {
  CARE_SESSION_KINDS,
  buildCareTimeline,
  careSessionKind,
  type CareSession,
  type CareSessionKind,
  type CareTimelineRow,
} from '@/lib/care-insights'
import { formatCarryDay, joinNames } from '@/lib/carry'
import {
  maintenanceTypeLabel,
  maintenanceTypeName,
  type Knife,
  type MaintenanceEvent,
  type SharpeningDetails,
} from '@/lib/data'
import { cn } from '@/lib/utils'
import carry from '@/components/carry/carry-page.module.css'
import page from './care-page.module.css'
import styles from './care-history.module.css'

const KIND_NAMES: Record<CareSessionKind, string> = {
  sharpening: 'Sharpen / strop',
  cleaning: 'Clean',
  lubrication: 'Lube',
  service: 'Take apart / parts',
  other: 'Other',
}
/** Rows shown before "Show all". */
const SHORT_ROWS = 5
const CARD_WIDTH = 280

const SHARPENING_FIELDS: readonly [keyof SharpeningDetails, string][] = [
  ['angle', 'Angle'],
  ['grit', 'Grit'],
  ['system', 'System'],
  ['ceramic', 'Ceramic'],
  ['strop', 'Strop'],
  ['compound', 'Compound'],
  ['passes', 'Passes'],
]

const percent = (position: number) => `${(position * 100).toFixed(2)}%`
const monthName = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
  })

const sessionSummary = ({ types }: CareSession) =>
  joinNames(
    sortCareTypes(types).map((type) =>
      maintenanceTypeLabel(type).toLowerCase(),
    ),
  )

const sessionDate = ({ day }: CareSession) =>
  `${formatCarryDay(day)}, ${day.slice(0, 4)}`

/** The day closest to a place on the lane, both 0–1 across it. */
const nearestSession = (sessions: readonly CareSession[], place: number) =>
  sessions.reduce((best, session) =>
    Math.abs(session.position - place) < Math.abs(best.position - place)
      ? session
      : best,
  )

function SessionEntry({ entry }: { entry: MaintenanceEvent }) {
  const details = SHARPENING_FIELDS.flatMap(([field, label]) => {
    const value = String(entry.sharpeningDetails?.[field] ?? '').trim()
    if (!value) return []
    return [
      {
        label,
        value: field === 'angle' ? `${value.replace(/°$/, '')}°` : value,
      },
    ]
  })
  const notes = [entry.sharpeningDetails?.notes?.trim(), entry.notes.trim()]
  return (
    <li>
      <i
        className={styles.swatch}
        data-kind={careSessionKind(entry.type)}
        aria-hidden="true"
      />
      <div>
        <b>{maintenanceTypeName(entry.type)}</b>
        {details.length > 0 && (
          <dl>
            {details.map(({ label, value }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {notes.map((note, index) => note && <q key={index}>{note}</q>)}
      </div>
    </li>
  )
}

function SessionEntries({ session }: { session: CareSession }) {
  return (
    <ol className={styles.entries}>
      {session.entries.map((entry) => (
        <SessionEntry key={entry.id} entry={entry} />
      ))}
    </ol>
  )
}

/** The day opened by touch, under its lane, with the days around it. */
function PickedDay({
  name,
  sessions,
  session,
  onPick,
  onClose,
}: {
  name: string
  sessions: readonly CareSession[]
  session: CareSession
  onPick: (day: string) => void
  onClose: () => void
}) {
  const index = sessions.indexOf(session)
  const earlier = sessions[index - 1]
  const later = sessions[index + 1]
  return (
    <div role="group" aria-label={`Care of ${name}`} className={styles.picked}>
      <div className={styles.pickedHead}>
        <p aria-live="polite">
          <time dateTime={session.day}>{sessionDate(session)}</time>
          {sessions.length > 1 && (
            <small>
              {index + 1} of {sessions.length}
            </small>
          )}
        </p>
        <div className={styles.steps}>
          {sessions.length > 1 && (
            <>
              <Button
                variant="outline"
                size="icon"
                aria-label="Earlier care"
                disabled={!earlier}
                focusableWhenDisabled
                onClick={() => earlier && onPick(earlier.day)}
              >
                <ChevronLeft aria-hidden="true" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                aria-label="Later care"
                disabled={!later}
                focusableWhenDisabled
                onClick={() => later && onPick(later.day)}
              >
                <ChevronRight aria-hidden="true" />
              </Button>
            </>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close"
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      </div>
      <SessionEntries session={session} />
    </div>
  )
}

function Lane({
  row,
  knife,
  months,
  today,
  active,
  cardId,
  onOpen,
  onClose,
}: {
  row: CareTimelineRow
  knife: Knife
  months: readonly { day: string; position: number }[]
  today: string
  /** Day of the session whose card is open. */
  active: string | null
  cardId: string
  onOpen: (session: CareSession, mark: HTMLElement) => void
  onClose: () => void
}) {
  const [pickedDay, setPickedDay] = useState<string | null>(null)
  // A finger cannot point at one day among many: a touch anywhere on the lane
  // opens the nearest day under it, in place of the card for mouse and keyboard.
  const touched = useRef(false)
  const nameRef = useRef<HTMLAnchorElement>(null)
  const picked = row.sessions.find(({ day }) => day === pickedDay)

  function show(session: CareSession, mark: HTMLElement) {
    if (!touched.current) onOpen(session, mark)
  }
  function pick(event: React.MouseEvent<HTMLElement>) {
    if (!touched.current) return
    touched.current = false
    const { left, width } = event.currentTarget.getBoundingClientRect()
    const place = (event.clientX - left) / width
    setPickedDay(nearestSession(row.sessions, place).day)
  }

  return (
    <li className={styles.lane}>
      <span className={page.who}>
        <KnifePlate {...useKnifeCutout(knife)} />
        <span>
          <Link
            ref={nameRef}
            href={`/collection/${encodeURIComponent(knife.id)}`}
          >
            {knifeName(knife)}
          </Link>
          <small>{knife.brand}</small>
        </span>
      </span>
      <div
        className={styles.track}
        onPointerEnter={(event) => {
          // A long press ends without a click: the mouse starts over.
          if (event.pointerType === 'mouse') touched.current = false
        }}
        onPointerDown={(event) => {
          touched.current = event.pointerType !== 'mouse'
        }}
        onPointerCancel={() => {
          touched.current = false
        }}
        onClick={pick}
      >
        {months.map(({ day, position }) => (
          <i
            key={day}
            className={styles.month}
            style={{ left: percent(position) }}
          />
        ))}
        {row.sessions.map((session) => {
          const open = active === session.day
          return (
            <button
              key={session.day}
              type="button"
              className={styles.mark}
              style={{ left: percent(session.position) }}
              data-noted={
                session.notes.length + session.details.length > 0 || undefined
              }
              data-picked={session === picked || undefined}
              aria-label={`${fullKnifeName(knife)} ${sessionSummary(session)}, ${formatCareDay(session.day, today)}`}
              aria-describedby={open ? cardId : undefined}
              onMouseEnter={(event) => show(session, event.currentTarget)}
              onMouseLeave={onClose}
              onFocus={(event) => {
                // Only the keyboard: a tap also focuses the mark.
                if (!event.currentTarget.matches(':focus-visible')) return
                touched.current = false
                show(session, event.currentTarget)
              }}
              onBlur={onClose}
              onClick={(event) => show(session, event.currentTarget)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') onClose()
              }}
            >
              {session.kinds.map((kind) => (
                <i key={kind} data-kind={kind} />
              ))}
            </button>
          )
        })}
      </div>
      <span className={styles.ago}>
        {row.daysSince === 0 ? 'Today' : `${row.daysSince}d ago`}
      </span>
      {picked && (
        <PickedDay
          name={fullKnifeName(knife)}
          sessions={row.sessions}
          session={picked}
          onPick={setPickedDay}
          onClose={() => {
            // The button goes away with its panel: the focus stays in the lane.
            nameRef.current?.focus({ preventScroll: true })
            setPickedDay(null)
          }}
        />
      )}
    </li>
  )
}

/** The last half year of care, knife by knife, latest first. */
export function CareHistory({
  events,
  knives,
  today,
}: {
  events: readonly MaintenanceEvent[]
  knives: readonly Knife[]
  today: string
}) {
  const [showAll, setShowAll] = useState(false)
  const [card, setCard] = useState<{
    knife: Knife
    session: CareSession
    style: React.CSSProperties
  } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const cardId = useId()
  const timeline = useMemo(
    () => buildCareTimeline(events, new Date(`${today}T12:00:00`)),
    [events, today],
  )
  const knivesById = new Map(knives.map((knife) => [knife.id, knife]))
  const lanes = timeline.rows.flatMap((row) => {
    const knife = knivesById.get(row.knifeId)
    return knife ? [{ row, knife }] : []
  })
  const kinds = CARE_SESSION_KINDS.filter((kind) => timeline.kindCounts[kind])

  function open(knife: Knife, session: CareSession, mark: HTMLElement) {
    const box = ref.current?.getBoundingClientRect()
    if (!box) return
    const at = mark.getBoundingClientRect()
    const width = Math.min(CARD_WIDTH, box.width)
    const left = Math.min(
      Math.max(at.left + at.width / 2 - box.left - width / 2, 0),
      box.width - width,
    )
    const top = at.top - box.top
    // Below marks in the upper half and above the rest, so the card stays
    // inside the panel.
    setCard({
      knife,
      session,
      style:
        top < box.height / 2
          ? { left, width, top: top + at.height + 8 }
          : { left, width, bottom: box.height - top + 8 },
    })
  }

  return (
    <section
      aria-labelledby="care-history"
      className={cn(carry.card, page.list)}
    >
      <div className={page.listHead}>
        <h2 id="care-history">History</h2>
        <ul className={styles.legend}>
          {kinds.map((kind) => (
            <li key={kind}>
              <i
                className={styles.swatch}
                data-kind={kind}
                aria-hidden="true"
              />
              {KIND_NAMES[kind]}
            </li>
          ))}
          <li>
            <i className={styles.note} aria-hidden="true" />
            Note or angle
          </li>
        </ul>
      </div>
      {lanes.length === 0 ? (
        <p className={page.empty}>No care logged in the last six months.</p>
      ) : (
        <div ref={ref} className={styles.chart}>
          <div className={cn(styles.lane, styles.axis)} aria-hidden="true">
            <div className={styles.track}>
              {timeline.months.map(({ day, position }) => (
                <span key={day} style={{ left: percent(position) }}>
                  {monthName(day)}
                </span>
              ))}
            </div>
          </div>
          <ul>
            {(showAll ? lanes : lanes.slice(0, SHORT_ROWS)).map(
              ({ row, knife }) => (
                <Lane
                  key={knife.id}
                  row={row}
                  knife={knife}
                  months={timeline.months}
                  today={today}
                  active={card?.knife.id === knife.id ? card.session.day : null}
                  cardId={cardId}
                  onOpen={(session, mark) => open(knife, session, mark)}
                  onClose={() => setCard(null)}
                />
              ),
            )}
          </ul>
          {card && (
            <div
              id={cardId}
              role="tooltip"
              className={styles.card}
              style={card.style}
            >
              <b>{fullKnifeName(card.knife)}</b>
              <time dateTime={card.session.day}>
                {sessionDate(card.session)}
              </time>
              <SessionEntries session={card.session} />
            </div>
          )}
        </div>
      )}
      <div className={styles.foot}>
        {lanes.length > SHORT_ROWS && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowAll((value) => !value)}
          >
            {showAll ? 'Show fewer' : `Show all ${lanes.length} knives`}
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          render={<Link href="/maintenance/log" />}
          nativeButton={false}
        >
          {events.length === 1 ? '1 entry' : `All ${events.length} entries`}
        </Button>
      </div>
    </section>
  )
}
