'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { CareDay } from '@/components/maintenance/care-day'
import { CareHistory } from '@/components/maintenance/care-history'
import { CareList } from '@/components/maintenance/care-list'
import { useCareLog } from '@/components/maintenance/use-care-log'
import { useCare } from '@/components/providers/care-provider'
import { useCarry } from '@/components/providers/carry-provider'
import { useKnives } from '@/components/providers/knives-provider'
import { Button } from '@/components/ui/button'
import { careStatusesOf, usualCareSets, type CareJobType } from '@/lib/care-day'
import carry from '@/components/carry/carry-page.module.css'
import styles from './care-page.module.css'
import { cn } from '@/lib/utils'

const FIRST_JOBS: CareJobType[] = ['sharpening', 'stropping']

/** The Maintenance page: log care for a day, see what is due, look back. */
export function CarePage() {
  const log = useCareLog()
  const { events } = log
  const { ownedKnives: knives, isLoading } = useKnives()
  const care = useCare()
  const { reminders, overrides, deferrals } = care
  const { today } = useCarry()
  // Null follows the calendar, so the page moves on to a new day at midnight.
  const [picked, setPicked] = useState<string | null>(null)
  // Null until jobs are chosen here: the combination used most.
  const [chosen, setChosen] = useState<CareJobType[] | null>(null)
  const statuses = useMemo(
    () =>
      careStatusesOf(
        knives,
        events,
        { reminders, overrides, deferrals },
        today ?? '1970-01-01',
      ),
    [knives, events, reminders, overrides, deferrals, today],
  )

  if (!log.isLoading && !log.hasLoaded)
    return (
      <p role="alert" className={carry.message}>
        The care log could not be loaded. Reload the page to try again.
      </p>
    )
  if (log.isLoading || isLoading || care.isLoading || today === null)
    return (
      // The key keeps React from turning the placeholder into the day card:
      // Safari would go on pulsing the reused element.
      <div key="loading" role="status" aria-label="Loading the care log">
        <div className="h-96 animate-pulse rounded-xl bg-muted" />
      </div>
    )
  if (!knives.length)
    return (
      <div className={carry.message}>
        <p>Add a knife to your collection, then log its care here.</p>
        <Button
          className="mt-4"
          render={<Link href="/add" />}
          nativeButton={false}
        >
          Add knife
        </Button>
      </div>
    )

  return (
    <div className={cn(carry.root, styles.root)}>
      <CareDay
        day={picked ?? today}
        today={today}
        log={log}
        knives={knives}
        statuses={statuses}
        jobs={chosen ?? usualCareSets(events, 1)[0] ?? FIRST_JOBS}
        onJobsChange={setChosen}
        onSelectDay={(day) => setPicked(day === today ? null : day)}
      />
      <CareList
        key={today}
        log={log}
        knives={knives}
        statuses={statuses}
        today={today}
      />
      {events.length > 0 && (
        <CareHistory events={events} knives={knives} today={today} />
      )}
    </div>
  )
}
