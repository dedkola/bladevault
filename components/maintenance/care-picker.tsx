'use client'

import { useMemo } from 'react'
import { Check } from 'lucide-react'
import {
  KnifeSearch,
  fullKnifeName,
  knifeName,
} from '@/components/carry/knife-picker'
import { KnifePlate, useKnifeCutout } from '@/components/carry/knife-plate'
import { careToneTextClass } from '@/components/care-badge'
import { CareJobIcon } from '@/components/maintenance/care-job-icon'
import { useCare } from '@/components/providers/care-provider'
import { useCarry } from '@/components/providers/carry-provider'
import {
  CARE_JOBS,
  CARE_JOB_VERBS,
  careDueText,
  careShelf,
  careStatusesOf,
  isCareOn,
  usualCareSets,
  type CareJobType,
} from '@/lib/care-day'
import { canCarry } from '@/lib/carry'
import type { Knife, MaintenanceEvent } from '@/lib/data'
import type { KnifeCareStatus } from '@/lib/maintenance-due'
import { CARE_TRACK_VERBS } from '@/lib/settings-shared'
import { cn } from '@/lib/utils'
import carry from '@/components/carry/carry-page.module.css'
import picker from '@/components/carry/knife-picker.module.css'
import styles from './care-page.module.css'

function KnifeTile({
  knife,
  status,
  hasCare,
  selected,
  onSelect,
}: {
  knife: Knife
  status: KnifeCareStatus | undefined
  hasCare: boolean
  selected: boolean
  onSelect: () => void
}) {
  const due = status?.worst?.dueInDays ?? null
  return (
    <button
      type="button"
      className={picker.tile}
      aria-pressed={selected}
      title={fullKnifeName(knife)}
      onClick={onSelect}
    >
      <KnifePlate {...useKnifeCutout(knife)} />
      <span className={picker.name}>{knifeName(knife)}</span>
      <span
        className={cn(
          styles.due,
          status?.level !== 'ok' && careToneTextClass(status?.level ?? null),
        )}
      >
        {status?.worst && due !== null
          ? `${CARE_TRACK_VERBS[status.worst.track]} ${careDueText(due)}`
          : hasCare
            ? ' '
            : 'No care yet'}
      </span>
      {selected && (
        <span className={picker.tick}>
          <Check aria-hidden="true" />
        </span>
      )}
    </button>
  )
}

/**
 * What was done, and the knives it was done to. A tap on a knife logs the
 * chosen jobs at once, and a second tap takes them off again.
 */
export function CarePicker({
  day,
  today,
  events,
  knives,
  statuses,
  jobs,
  listed,
  onJobsChange,
  onLog,
  onRemove,
  onList,
}: {
  day: string
  today: string
  events: readonly MaintenanceEvent[]
  knives: readonly Knife[]
  statuses: ReadonlyMap<string, KnifeCareStatus>
  jobs: readonly CareJobType[]
  /** Ids of the knives in the day's list, with or without care. */
  listed: readonly string[]
  onJobsChange: (jobs: CareJobType[]) => void
  onLog: (knife: Knife, jobs: readonly CareJobType[]) => void
  onRemove: (knife: Knife, jobs: readonly CareJobType[]) => void
  /** Puts a knife in the day's list without care, or takes it out. */
  onList: (knife: Knife, on: boolean) => void
}) {
  const { entries: carries } = useCarry()
  const { reminders, overrides, deferrals } = useCare()
  // Leaves out the open day, so neither changes while it is being logged.
  const others = useMemo(
    () => events.filter((event) => !isCareOn(event, day)),
    [events, day],
  )
  const usual = useMemo(() => usualCareSets(others), [others])
  const shelf = useMemo(
    () =>
      careShelf(knives, {
        carries,
        events: others,
        day,
        statuses: careStatusesOf(
          knives,
          others,
          { reminders, overrides, deferrals },
          today,
        ),
      }),
    [knives, carries, others, day, today, reminders, overrides, deferrals],
  )
  const owned = useMemo(() => knives.filter(canCarry), [knives])
  const cared = useMemo(
    () => new Set(events.map(({ knifeId }) => knifeId)),
    [events],
  )

  const logged = new Map<string, Set<string>>()
  for (const { knifeId, type, occurredAt } of events)
    if (isCareOn({ occurredAt }, day))
      logged.set(knifeId, (logged.get(knifeId) ?? new Set()).add(type))
  const isSelected = (knifeId: string) =>
    jobs.length
      ? jobs.every((job) => logged.get(knifeId)?.has(job))
      : listed.includes(knifeId)
  const missing = (knifeId: string) =>
    jobs.filter((job) => !logged.get(knifeId)?.has(job))

  function toggle(knife: Knife) {
    const selected = isSelected(knife.id)
    if (!jobs.length) {
      // Care in the list is taken off there, not with one tap on a tile.
      if (!logged.has(knife.id)) onList(knife, !selected)
    } else if (selected) onRemove(knife, jobs)
    else onLog(knife, missing(knife.id))
  }

  return (
    <div className={cn(carry.pick, picker.root, styles.pick)}>
      <section>
        <h3 id="care-jobs" className={picker.label}>
          What did you do?
        </h3>
        <div role="group" aria-labelledby="care-jobs" className={styles.jobs}>
          {CARE_JOBS.map((job) => {
            const chosen = jobs.includes(job)
            return (
              <button
                key={job}
                type="button"
                aria-pressed={chosen}
                onClick={() =>
                  onJobsChange(
                    CARE_JOBS.filter((other) =>
                      other === job ? !chosen : jobs.includes(other),
                    ),
                  )
                }
              >
                <CareJobIcon job={job} />
                {CARE_JOB_VERBS[job]}
              </button>
            )
          })}
        </div>
        {usual.length > 0 && (
          <div
            role="group"
            aria-label="Usual combinations"
            className={styles.usual}
          >
            <span aria-hidden="true">Usual:</span>
            {usual.map((set) => (
              <button
                key={set.join()}
                type="button"
                aria-pressed={set.join() === jobs.join()}
                onClick={() => onJobsChange(set)}
              >
                {set.map((job) => CARE_JOB_VERBS[job]).join(' + ')}
              </button>
            ))}
          </div>
        )}
      </section>
      <section>
        <h3 className={picker.label} aria-live="polite">
          {jobs.length ? (
            <>
              Tap a knife to log{' '}
              <strong className={styles.chosen}>
                {jobs
                  .map((job) => CARE_JOB_VERBS[job].toLowerCase())
                  .join(' + ')}
              </strong>
            </>
          ) : (
            'Choose a job first, or tap a knife and mark its care in the list'
          )}
        </h3>
        <ul
          aria-label="Knives to pick from"
          className={cn(picker.tiles, styles.tiles)}
        >
          {shelf.map((knife) => (
            <li key={knife.id}>
              <KnifeTile
                knife={knife}
                status={statuses.get(knife.id)}
                hasCare={cared.has(knife.id)}
                selected={isSelected(knife.id)}
                onSelect={() => toggle(knife)}
              />
            </li>
          ))}
        </ul>
      </section>
      <KnifeSearch
        knives={owned}
        picked={
          new Set(owned.map(({ id }) => id).filter((id) => isSelected(id)))
        }
        pickedLabel="logged"
        disabled={false}
        onPick={(knife) => {
          if (!isSelected(knife.id)) toggle(knife)
        }}
      />
    </div>
  )
}
