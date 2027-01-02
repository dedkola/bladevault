'use client'

import { useState } from 'react'
import { Popover } from '@base-ui/react/popover'
import { Ellipsis } from 'lucide-react'
import { fullKnifeName } from '@/components/carry/knife-picker'
import { CarePopover } from '@/components/maintenance/care-popover'
import type { CareLog } from '@/components/maintenance/use-care-log'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { CARE_EXTRAS, readCareDetails } from '@/lib/care-day'
import { carryDayTitle } from '@/lib/carry'
import {
  maintenanceTypeLabel,
  type Knife,
  type MaintenanceEvent,
} from '@/lib/data'
import styles from './care-page.module.css'

type DetailsProps = {
  knife: Knife
  day: string
  entries: readonly MaintenanceEvent[]
  log: CareLog
}

/** Starts from the saved details each time it opens. */
function CareDetailsForm({
  knife,
  day,
  entries,
  log,
  onClose,
}: DetailsProps & { onClose: () => void }) {
  const saved = readCareDetails(entries)
  const [angle, setAngle] = useState(saved.angle)
  const [grit, setGrit] = useState(saved.grit)
  const [note, setNote] = useState(saved.note)
  const changed =
    note.trim() !== saved.note.trim() ||
    (saved.hasEdge &&
      (angle.trim() !== saved.angle.trim() ||
        grit.trim() !== saved.grit.trim()))
  return (
    <>
      <div role="group" aria-label="More care" className={styles.chips}>
        {CARE_EXTRAS.map((type) => {
          const done = entries.some((entry) => entry.type === type)
          return (
            <button
              key={type}
              type="button"
              className={styles.chip}
              aria-pressed={done}
              onClick={() =>
                done
                  ? log.remove(knife, day, [type])
                  : log.log(knife, day, [type])
              }
            >
              {maintenanceTypeLabel(type)}
            </button>
          )
        })}
      </div>
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault()
          if (changed)
            log.saveDetails(knife, day, {
              angle: saved.hasEdge ? angle : '',
              grit: saved.hasEdge ? grit : '',
              note,
            })
          onClose()
        }}
      >
        {saved.hasEdge && (
          <div className={styles.fields}>
            <label>
              Angle
              <Input
                value={angle}
                placeholder="17°"
                onChange={(event) => setAngle(event.target.value)}
              />
            </label>
            <label>
              Grit
              <Input
                value={grit}
                placeholder="600"
                onChange={(event) => setGrit(event.target.value)}
              />
            </label>
          </div>
        )}
        <label>
          Note
          <Textarea
            value={note}
            rows={2}
            placeholder="What did you change?"
            className="min-h-14 md:text-[13px]"
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
        <Button type="submit" size="sm" disabled={!changed}>
          Save details
        </Button>
      </form>
    </>
  )
}

/** Rarer care, the angle, the grit and a note for a knife's day. */
export function CareDetailsPopover({
  today,
  ...details
}: DetailsProps & { today: string }) {
  const { knife, day, entries } = details
  const [open, setOpen] = useState(false)
  // The button keeps its size while the window hangs on it, or a change made
  // in the window would move it away from the pointer.
  const [openLabel, setOpenLabel] = useState('')
  const { angle, grit, note } = readCareDetails(entries)
  const extras = CARE_EXTRAS.filter((type) =>
    entries.some((entry) => entry.type === type),
  ).map(maintenanceTypeLabel)
  const summary = [
    angle && `${angle.replace(/°$/, '')}°`,
    grit && `${grit} grit`,
    ...extras,
    note,
  ].filter(Boolean)
  const name = fullKnifeName(knife)
  const label = open ? openLabel : (summary[0] ?? '')
  return (
    <CarePopover
      open={open}
      onOpenChange={(next) => {
        setOpenLabel(label)
        setOpen(next)
      }}
      title={name}
      description={carryDayTitle(day, today)}
      trigger={
        <Popover.Trigger
          className={styles.chip}
          data-filled={summary.length > 0 || undefined}
          aria-label={[`More for ${name}`, ...summary].join(', ')}
          title={summary.join(', ') || 'Angle, grit, note, parts'}
        >
          <Ellipsis aria-hidden="true" />
          {label && <span>{label}</span>}
        </Popover.Trigger>
      }
    >
      <CareDetailsForm {...details} onClose={() => setOpen(false)} />
    </CarePopover>
  )
}
