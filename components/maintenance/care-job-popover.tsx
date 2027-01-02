'use client'

import { useState, type ReactNode } from 'react'
import { Check, Undo2 } from 'lucide-react'
import { fullKnifeName } from '@/components/carry/knife-picker'
import { CarePopover } from '@/components/maintenance/care-popover'
import { useCare } from '@/components/providers/care-provider'
import { useKnives } from '@/components/providers/knives-provider'
import { Button } from '@/components/ui/button'
import { DateInput } from '@/components/ui/date-input'
import { localDay } from '@/lib/care-insights'
import { careDueText, formatCareDay, sentenceCase } from '@/lib/care-day'
import { shiftCarryDay } from '@/lib/carry'
import type { Knife } from '@/lib/data'
import type { CareTrackStatus } from '@/lib/maintenance-due'
import { CARE_TRACK_NAMES } from '@/lib/settings-shared'
import styles from './care-page.module.css'

function CareJobMenu({
  knife,
  status,
  done,
  today,
  onDone,
  onDoneOn,
  onMove,
  onIntervals,
  onClose,
}: {
  knife: Knife
  status: CareTrackStatus
  done: boolean
  today: string
  onDone: () => void
  onDoneOn: (day: string) => void
  /** Runs when the reminder is about to get another date. */
  onMove: () => void
  onIntervals: () => void
  onClose: () => void
}) {
  const { deferCare } = useCare()
  const { showFeedback } = useKnives()
  const [day, setDay] = useState(shiftCarryDay(today, -1))
  const [moving, setMoving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { track, dueInDays, intervalDays, deferredUntil } = status
  const lastDay = status.lastAt && localDay(status.lastAt)
  const dueDay = dueInDays === null ? null : shiftCarryDay(today, dueInDays)
  // Moving a job only ever makes it later than its normal date.
  const normalDay = lastDay && shiftCarryDay(lastDay, intervalDays + 1)
  const earliest = normalDay && normalDay > today ? normalDay : today
  const title = CARE_TRACK_NAMES[track]
  // Only dates later than the current one help.
  const later = [
    { label: 'Tomorrow', days: 1 },
    { label: 'Next week', days: 7 },
    { label: 'Next month', days: 30 },
    { label: 'Skip this time', days: intervalDays },
  ]
    .map(({ label, days }) => ({ label, until: shiftCarryDay(today, days) }))
    .filter(({ until }) => dueDay !== null && until > dueDay)

  async function move(until: string) {
    if (until < earliest) {
      setError(`Pick ${formatCareDay(earliest, today)} or later.`)
      return
    }
    setMoving(true)
    setError(null)
    onMove()
    try {
      await deferCare(knife.id, track, until)
      onClose()
      showFeedback(
        `${title} for ${fullKnifeName(knife)} moved to ${formatCareDay(until, today)}`,
        'success',
        {
          label: 'Undo',
          onSelect: () =>
            void deferCare(knife.id, track, deferredUntil).then(
              () => showFeedback('Change undone'),
              (caught: unknown) =>
                showFeedback(
                  caught instanceof Error
                    ? caught.message
                    : 'The change could not be undone.',
                  'error',
                ),
            ),
        },
      )
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'The care could not be moved.',
      )
      setMoving(false)
    }
  }

  return (
    <>
      <Button
        size="sm"
        variant={done ? 'outline' : 'default'}
        onClick={() => {
          onDone()
          onClose()
        }}
      >
        {done ? <Undo2 aria-hidden="true" /> : <Check aria-hidden="true" />}
        {done ? 'Undo today' : 'Done today'}
      </Button>
      <div role="group" aria-labelledby="care-other-day">
        <p id="care-other-day" className={styles.popoverLabel}>
          Done on another day
        </p>
        <div className={styles.popoverRow}>
          <DateInput
            className="text-[13px]"
            value={day}
            max={today}
            onChange={(event) => setDay(event.target.value)}
          />
          <Button
            size="sm"
            variant="outline"
            className="h-8"
            disabled={!day || day > today}
            onClick={() => {
              onDoneOn(day)
              onClose()
            }}
          >
            Log
          </Button>
        </div>
      </div>
      {dueDay !== null && (
        <div role="group" aria-labelledby="care-later">
          <p id="care-later" className={styles.popoverLabel}>
            Not now, remind me
          </p>
          {later.length > 0 && (
            <div className={styles.popoverOptions}>
              {later.map(({ label, until }) => (
                <Button
                  key={label}
                  size="xs"
                  variant="outline"
                  disabled={moving}
                  title={`Move to ${formatCareDay(until, today)}`}
                  onClick={() => void move(until)}
                >
                  {label}
                </Button>
              ))}
            </div>
          )}
          <DateInput
            className="text-[13px]"
            value=""
            placeholder="Pick a day"
            min={earliest}
            disabled={moving}
            onChange={(event) => {
              if (event.target.value) void move(event.target.value)
            }}
          />
          {error && (
            <p role="alert" className={styles.popoverError}>
              {error}
            </p>
          )}
        </div>
      )}
      <button
        type="button"
        className={styles.link}
        onClick={() => {
          onClose()
          onIntervals()
        }}
      >
        Change intervals for this knife…
      </button>
    </>
  )
}

/** One reminder of one knife: log it, log it for another day or move it. */
export function CareJobPopover({
  trigger,
  ...menu
}: Omit<Parameters<typeof CareJobMenu>[0], 'onClose'> & {
  trigger: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const { knife, status, today } = menu
  const lastDay = status.lastAt && localDay(status.lastAt)
  return (
    <CarePopover
      open={open}
      onOpenChange={setOpen}
      trigger={trigger}
      title={`${CARE_TRACK_NAMES[status.track]}, ${fullKnifeName(knife)}`}
      description={
        lastDay && status.dueInDays !== null
          ? `Last ${formatCareDay(lastDay, today)}, every ${status.intervalDays} days. ${sentenceCase(careDueText(status.dueInDays))}.`
          : `Never logged. The first entry starts a reminder every ${status.intervalDays} days.`
      }
    >
      <CareJobMenu {...menu} onClose={() => setOpen(false)} />
    </CarePopover>
  )
}
