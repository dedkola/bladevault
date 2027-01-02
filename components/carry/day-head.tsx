import type { RefObject } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { carryDayTitle, shiftCarryDay } from '@/lib/carry'
import styles from './carry-page.module.css'

/** The open day of a log, with buttons to the days around it. */
export function DayHead({
  day,
  today,
  titleRef,
  summary,
  onSelectDay,
}: {
  day: string
  today: string
  /** Takes the focus when a button goes away with its knife. */
  titleRef: RefObject<HTMLHeadingElement | null>
  summary?: string
  onSelectDay: (day: string) => void
}) {
  return (
    <div className={styles.dayHead}>
      <div className={styles.dayTitle}>
        <h2 ref={titleRef} tabIndex={-1} aria-live="polite">
          {carryDayTitle(day, today)}
        </h2>
        {summary && <p>{summary}</p>}
      </div>
      <div className={styles.dayNav}>
        {day !== today && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => onSelectDay(today)}
          >
            Today
          </Button>
        )}
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Previous day"
          onClick={() => onSelectDay(shiftCarryDay(day, -1))}
        >
          <ChevronLeft aria-hidden="true" />
        </Button>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Next day"
          disabled={day === today}
          onClick={() => onSelectDay(shiftCarryDay(day, 1))}
        >
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </div>
  )
}
