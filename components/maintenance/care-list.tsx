'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { Popover } from '@base-ui/react/popover'
import { Check, ChevronDown } from 'lucide-react'
import { careToneDotClass, careToneTextClass } from '@/components/care-badge'
import { fullKnifeName, knifeName } from '@/components/carry/knife-picker'
import { KnifePlate, useKnifeCutout } from '@/components/carry/knife-plate'
import { CareIntervalsDialog } from '@/components/maintenance/care-intervals-dialog'
import { CareJobPopover } from '@/components/maintenance/care-job-popover'
import type { CareLog } from '@/components/maintenance/use-care-log'
import { useCare } from '@/components/providers/care-provider'
import {
  careDueText,
  careTypesOf,
  formatCareDay,
  isCareOn,
  sentenceCase,
  sortCareTypes,
} from '@/lib/care-day'
import { localDay } from '@/lib/care-insights'
import { shiftCarryDay } from '@/lib/carry'
import {
  maintenanceTypeLabel,
  type Knife,
  type MaintenanceEvent,
} from '@/lib/data'
import {
  CARE_FILTER_VALUES,
  CARE_STATUS_LABELS,
  type CareStatusLevel,
  type CareTrackStatus,
  type KnifeCareStatus,
} from '@/lib/maintenance-due'
import {
  CARE_TRACKS,
  CARE_TRACK_NAMES,
  type CareTrack,
} from '@/lib/settings-shared'
import { cn } from '@/lib/utils'
import carry from '@/components/carry/carry-page.module.css'
import styles from './care-page.module.css'

/** What a job's button says: its state, and the date behind it. */
function describeJob(
  { level, dueInDays, lastAt, deferredUntil }: CareTrackStatus,
  done: boolean,
  today: string,
): [main: string, detail: string] {
  const lastDay = lastAt && localDay(lastAt)
  if (level === 'never' || dueInDays === null || !lastDay)
    return ['Not logged', '']
  if (done)
    return [
      'Done today',
      `next ${formatCareDay(shiftCarryDay(today, dueInDays), today)}`,
    ]
  return [
    sentenceCase(careDueText(dueInDays)),
    deferredUntil
      ? `moved to ${formatCareDay(deferredUntil, today)}`
      : `last ${formatCareDay(lastDay, today)}`,
  ]
}

function CareJob({
  knife,
  track,
  status,
  done,
  today,
  ...actions
}: {
  knife: Knife
  track: CareTrack
  /** Undefined when this knife gets no reminders for it. */
  status: CareTrackStatus | undefined
  done: boolean
  today: string
  onDone: () => void
  onDoneOn: (day: string) => void
  onMove: () => void
  onIntervals: () => void
}) {
  const name = fullKnifeName(knife)
  const title = CARE_TRACK_NAMES[track]
  if (!status)
    return (
      <div className={styles.job}>
        <span className={styles.off}>
          <span className={styles.kind}>{title}</span> No reminder
        </span>
      </div>
    )
  const [main, detail] = describeJob(status, done, today)
  return (
    <div className={styles.job}>
      <button
        type="button"
        className={styles.circle}
        data-level={status.level}
        aria-pressed={done}
        aria-label={`${title} of ${name}, done today`}
        title={done ? 'Undo today' : 'Done today'}
        onClick={actions.onDone}
      >
        <Check aria-hidden="true" />
      </button>
      <CareJobPopover
        knife={knife}
        status={status}
        done={done}
        today={today}
        {...actions}
        trigger={
          <Popover.Trigger
            className={styles.date}
            aria-label={`${title} of ${name}: ${[main, detail].filter(Boolean).join(', ')}`}
          >
            <span className={styles.kind}>{title}</span>
            <span
              className={cn(
                !done &&
                  status.level !== 'ok' &&
                  careToneTextClass(status.level),
              )}
            >
              {main}
            </span>
            {detail && <small>{detail}</small>}
          </Popover.Trigger>
        }
      />
    </div>
  )
}

function CareRow({
  knife,
  status,
  tracks,
  entries,
  today,
  log,
  onChange,
  onIntervals,
}: {
  knife: Knife
  status: KnifeCareStatus
  tracks: readonly CareTrack[]
  /** Everything logged for this knife, newest first. */
  entries: readonly MaintenanceEvent[]
  today: string
  log: CareLog
  /** Runs before every change made in this row. */
  onChange: () => void
  onIntervals: () => void
}) {
  const { reminders } = useCare()
  const lastDay = entries[0] ? localDay(entries[0].occurredAt) : null
  const last = sortCareTypes(
    entries
      .filter((entry) => lastDay && isCareOn(entry, lastDay))
      .map(({ type }) => type),
  )
  return (
    <li className={styles.row} data-care-row={status.level}>
      <span className={styles.who}>
        <KnifePlate {...useKnifeCutout(knife)} />
        <span>
          <Link href={`/collection/${encodeURIComponent(knife.id)}`}>
            {knifeName(knife)}
          </Link>
          <small>{knife.brand}</small>
        </span>
      </span>
      {tracks.map((track) => {
        const types = careTypesOf(track, reminders)
        const done = entries.some(
          (entry) => types.includes(entry.type) && isCareOn(entry, today),
        )
        return (
          <CareJob
            key={track}
            knife={knife}
            track={track}
            status={status.tracks.find((item) => item.track === track)}
            done={done}
            today={today}
            onDone={() => {
              onChange()
              if (done) log.remove(knife, today, types)
              else log.log(knife, today, [track])
            }}
            onDoneOn={(day) => {
              onChange()
              log.log(knife, day, [track])
            }}
            onMove={onChange}
            onIntervals={onIntervals}
          />
        )
      })}
      <span className={styles.last}>
        {lastDay && (
          <>
            <span className="sr-only">Last care: </span>
            <b>{lastDay === today ? 'Today' : formatCareDay(lastDay, today)}</b>
            {sentenceCase(
              last
                .map((type) => maintenanceTypeLabel(type).toLowerCase())
                .join(', '),
            )}
          </>
        )}
      </span>
    </li>
  )
}

type Place = { level: CareStatusLevel; dueInDays: number }

const placeOf = ({ level, worst }: KnifeCareStatus): Place | null =>
  level && { level, dueInDays: worst?.dueInDays ?? 0 }

/**
 * Every knife with care logged, most urgent first. A knife keeps its place
 * once it has been changed here, so a tick can be taken back where it was made.
 */
export function CareList({
  log,
  knives,
  statuses,
  today,
}: {
  log: CareLog
  knives: readonly Knife[]
  statuses: ReadonlyMap<string, KnifeCareStatus>
  today: string
}) {
  const { reminders } = useCare()
  const [places, setPlaces] = useState<ReadonlyMap<string, Place>>(new Map())
  const [allOpen, setAllOpen] = useState<boolean | null>(null)
  const [intervalsFor, setIntervalsFor] = useState<string | null>(null)

  const entriesById = useMemo(() => {
    const byId = new Map<string, MaintenanceEvent[]>()
    for (const event of log.events) {
      const day = localDay(event.occurredAt)
      if (!day || day > today) continue
      const list = byId.get(event.knifeId)
      if (list) list.push(event)
      else byId.set(event.knifeId, [event])
    }
    return byId
  }, [log.events, today])

  const rows = knives
    .flatMap((knife) => {
      const status = statuses.get(knife.id)
      const place = places.get(knife.id) ?? (status && placeOf(status))
      return status && place ? [{ knife, status, place }] : []
    })
    .sort(
      (left, right) =>
        left.place.dueInDays - right.place.dueInDays ||
        left.knife.name.localeCompare(right.knife.name),
    )
  const tracks = CARE_TRACKS.filter(
    (track) =>
      reminders.intervals[track] !== null ||
      rows.some(({ status }) =>
        status.tracks.some((item) => item.track === track),
      ),
  )
  const isUrgent = rows.some(({ place }) => place.level !== 'ok')

  return (
    <section
      aria-labelledby="care-list"
      className={cn(carry.card, styles.list)}
    >
      <div className={styles.listHead}>
        <h2 id="care-list">Knives in care</h2>
        {reminders.enabled && rows.length > 0 && (
          <p>Circle: done today. Date: log another day or postpone.</p>
        )}
      </div>
      {!reminders.enabled ? (
        <p className={styles.empty}>
          Care reminders are off. Turn them on in{' '}
          <Link href="/settings?tab=notifications">
            Settings → Notifications
          </Link>{' '}
          to see what is due.
        </p>
      ) : rows.length === 0 ? (
        <p className={styles.empty}>
          No knife has care logged yet. Log it above, and the knife appears here
          with its next date.
        </p>
      ) : (
        <div
          className={styles.table}
          style={{ '--care-tracks': tracks.length } as React.CSSProperties}
        >
          <div className={styles.columns}>
            <span>Knife</span>
            {tracks.map((track) => (
              <span key={track}>
                <b>{CARE_TRACK_NAMES[track]}</b>{' '}
                {reminders.intervals[track] !== null && (
                  <Link
                    href="/settings?tab=maintenance"
                    title="Change the default intervals"
                  >
                    every {reminders.intervals[track]} days
                  </Link>
                )}
              </span>
            ))}
            <span>Last care</span>
          </div>
          {CARE_FILTER_VALUES.map((level) => {
            const group = rows.filter(({ place }) => place.level === level)
            if (!group.length) return null
            const label = (
              <>
                <i className={careToneDotClass(level)} aria-hidden="true" />
                {CARE_STATUS_LABELS[level]}{' '}
                <span>
                  {group.filter(({ status }) => status.level === level).length}
                </span>
              </>
            )
            // Knives that need nothing stay out of the way.
            const open = level !== 'ok' || (allOpen ?? !isUrgent)
            return (
              <div key={level}>
                <h3 className={styles.group}>
                  {level === 'ok' && isUrgent ? (
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setAllOpen(!open)}
                    >
                      {label}
                      <ChevronDown aria-hidden="true" />
                    </button>
                  ) : (
                    label
                  )}
                </h3>
                {open && (
                  <ul aria-label={CARE_STATUS_LABELS[level]}>
                    {group.map(({ knife, status, place }) => (
                      <CareRow
                        key={knife.id}
                        knife={knife}
                        status={status}
                        tracks={tracks}
                        entries={entriesById.get(knife.id) ?? []}
                        today={today}
                        log={log}
                        onChange={() =>
                          setPlaces((current) =>
                            new Map(current).set(knife.id, place),
                          )
                        }
                        onIntervals={() => setIntervalsFor(knife.id)}
                      />
                    ))}
                  </ul>
                )}
              </div>
            )
          })}
        </div>
      )}
      {intervalsFor && (
        <CareIntervalsDialog
          key={intervalsFor}
          knifeId={intervalsFor}
          open
          onOpenChange={(open) => {
            if (!open) setIntervalsFor(null)
          }}
        />
      )}
    </section>
  )
}
