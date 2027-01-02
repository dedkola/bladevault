'use client'

import Link from 'next/link'
import { useRef, useState } from 'react'
import { X } from 'lucide-react'
import { DayHead } from '@/components/carry/day-head'
import { fullKnifeName, knifeName } from '@/components/carry/knife-picker'
import { KnifePlate, useKnifeCutout } from '@/components/carry/knife-plate'
import { CareDetailsPopover } from '@/components/maintenance/care-details-popover'
import { CareJobIcon } from '@/components/maintenance/care-job-icon'
import { CarePicker } from '@/components/maintenance/care-picker'
import type { CareLog } from '@/components/maintenance/use-care-log'
import { Button } from '@/components/ui/button'
import {
  CARE_JOBS,
  CARE_JOB_VERBS,
  isCareOn,
  type CareJobType,
} from '@/lib/care-day'
import type { Knife, MaintenanceEvent } from '@/lib/data'
import type { KnifeCareStatus } from '@/lib/maintenance-due'
import { cn } from '@/lib/utils'
import carry from '@/components/carry/carry-page.module.css'
import styles from './care-page.module.css'

const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`

function CaredKnife({
  knife,
  day,
  today,
  entries,
  log,
  onToggle,
  onRemove,
}: {
  knife: Knife
  day: string
  today: string
  entries: readonly MaintenanceEvent[]
  log: CareLog
  onToggle: (job: CareJobType, on: boolean) => void
  onRemove: () => void
}) {
  const name = fullKnifeName(knife)
  return (
    <li className={styles.cared}>
      <KnifePlate {...useKnifeCutout(knife)} />
      <div className={styles.caredText}>
        <p>
          <Link href={`/collection/${encodeURIComponent(knife.id)}`}>
            {knifeName(knife)}
          </Link>{' '}
          <span>{knife.brand}</span>
        </p>
        <div role="group" aria-label={`Care of ${name}`}>
          {CARE_JOBS.map((job) => {
            const done = entries.some(({ type }) => type === job)
            return (
              <button
                key={job}
                type="button"
                className={styles.chip}
                aria-pressed={done}
                aria-label={`${CARE_JOB_VERBS[job]} ${name}`}
                title={CARE_JOB_VERBS[job]}
                onClick={() => onToggle(job, !done)}
              >
                <CareJobIcon job={job} />
                {done && CARE_JOB_VERBS[job]}
              </button>
            )
          })}
          <CareDetailsPopover
            knife={knife}
            day={day}
            today={today}
            entries={entries}
            log={log}
          />
        </div>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Remove ${name}`}
        onClick={onRemove}
      >
        <X aria-hidden="true" />
      </Button>
    </li>
  )
}

type DayRows = {
  day: string
  /** Ids in the order they are shown, so no row moves while it is changed. */
  order: readonly string[]
  /** Knives shown without care: just added, or with the last job taken off. */
  kept: readonly string[]
}

/** One day of care: what was done to which knife, and the knives to add. */
export function CareDay({
  day,
  today,
  log,
  knives,
  statuses,
  jobs,
  onJobsChange,
  onSelectDay,
}: {
  day: string
  today: string
  log: CareLog
  knives: readonly Knife[]
  statuses: ReadonlyMap<string, KnifeCareStatus>
  /** The jobs that a tap on a knife logs. */
  jobs: readonly CareJobType[]
  onJobsChange: (jobs: CareJobType[]) => void
  onSelectDay: (day: string) => void
}) {
  const titleRef = useRef<HTMLHeadingElement>(null)
  const [saved, setRows] = useState<DayRows>({ day, order: [], kept: [] })
  const rows = saved.day === day ? saved : { day, order: [], kept: [] }

  const byKnife = new Map<string, MaintenanceEvent[]>()
  const knivesById = new Map(knives.map((knife) => [knife.id, knife]))
  for (const event of log.events)
    if (isCareOn(event, day) && knivesById.has(event.knifeId))
      byKnife.set(event.knifeId, [...(byKnife.get(event.knifeId) ?? []), event])
  const firstId = (knifeId: string) =>
    Math.min(...(byKnife.get(knifeId) ?? []).map(({ id }) => id))

  const added = [
    ...rows.kept.filter((id) => !byKnife.has(id)),
    ...[...byKnife.keys()].sort(
      (left, right) => firstId(right) - firstId(left),
    ),
  ].filter((id) => !rows.order.includes(id))
  const order = [...added, ...rows.order]
  if (added.length || rows !== saved) setRows({ ...rows, order })
  const shown = order.filter((id) => byKnife.has(id) || rows.kept.includes(id))

  const keep = (knifeId: string, on: boolean) =>
    setRows({
      ...rows,
      order,
      kept: [
        ...rows.kept.filter((id) => id !== knifeId),
        ...(on ? [knifeId] : []),
      ],
    })
  const entries = [...byKnife.values()].reduce(
    (sum, list) => sum + list.length,
    0,
  )

  return (
    <section aria-label="Care of the day" className={carry.day}>
      <div className={carry.now}>
        <DayHead
          day={day}
          today={today}
          titleRef={titleRef}
          summary={
            entries
              ? `${plural(byKnife.size, 'knife', 'knives')}, ${plural(entries, 'entry', 'entries')}`
              : undefined
          }
          onSelectDay={onSelectDay}
        />
        {shown.length ? (
          <ul aria-label="Cared for" className={styles.caredList}>
            {shown.flatMap((id) => {
              const knife = knivesById.get(id)
              if (!knife) return []
              return (
                <CaredKnife
                  key={id}
                  knife={knife}
                  day={day}
                  today={today}
                  entries={byKnife.get(id) ?? []}
                  log={log}
                  onToggle={(job, on) => {
                    // The row stays, so another job can be chosen instead.
                    keep(id, true)
                    if (on) log.log(knife, day, [job])
                    else log.remove(knife, day, [job])
                  }}
                  onRemove={() => {
                    // The button goes away with its knife, so the focus moves.
                    titleRef.current?.focus()
                    keep(id, false)
                    if (byKnife.has(id)) log.remove(knife, day)
                  }}
                />
              )
            })}
          </ul>
        ) : (
          <div className={cn(carry.none, styles.none)}>
            <p>No care logged {day === today ? 'today' : 'on this day'}</p>
            <p>Choose what you did, then tap the knives you did it to.</p>
          </div>
        )}
      </div>
      <CarePicker
        day={day}
        today={today}
        events={log.events}
        knives={knives}
        statuses={statuses}
        jobs={jobs}
        listed={shown}
        onJobsChange={onJobsChange}
        onLog={(knife, types) => log.log(knife, day, types)}
        onRemove={(knife, types) => {
          keep(knife.id, false)
          log.remove(knife, day, types)
        }}
        onList={(knife, on) => keep(knife.id, on)}
      />
    </section>
  )
}
