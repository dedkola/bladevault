'use client'

import Link from 'next/link'
import { useMemo, useRef } from 'react'
import { ChevronLeft, ChevronRight, Repeat, X } from 'lucide-react'
import {
  KnifePicker,
  fullKnifeName,
  knifeName,
} from '@/components/carry/knife-picker'
import {
  KnifePlate,
  LARGE_CUTOUT,
  useKnifeCutout,
} from '@/components/carry/knife-plate'
import { useCarry, useCarryDay } from '@/components/providers/carry-provider'
import { useKnives } from '@/components/providers/knives-provider'
import { Button } from '@/components/ui/button'
import {
  canCarry,
  carryDayTitle,
  describeCarryRun,
  formatCarryDay,
  joinNames,
  shiftCarryDay,
} from '@/lib/carry'
import type { Knife } from '@/lib/data'
import styles from './carry-page.module.css'

const NO_DAYS: ReadonlySet<string> = new Set()

function HeldKnife({
  knife,
  detail,
  disabled,
  onRemove,
}: {
  knife: Knife
  detail: string
  disabled: boolean
  onRemove: () => void
}) {
  return (
    <li className={styles.held}>
      <KnifePlate {...useKnifeCutout(knife, LARGE_CUTOUT)} />
      <span className={styles.heldText}>
        <Link href={`/collection/${encodeURIComponent(knife.id)}`}>
          {knifeName(knife)}
        </Link>
        <span>{[knife.brand, detail].filter(Boolean).join(' · ')}</span>
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Remove ${fullKnifeName(knife)}`}
        disabled={disabled}
        onClick={onRemove}
      >
        <X aria-hidden="true" />
      </Button>
    </li>
  )
}

/** One day of the log: the knives carried on it, and the ones to add. */
export function CarryDay({
  day,
  today,
  onSelectDay,
}: {
  day: string
  today: string
  onSelectDay: (day: string) => void
}) {
  const { entries } = useCarry()
  const { ownedKnives } = useKnives()
  const { carried, disabled, setKnives } = useCarryDay(day)
  const titleRef = useRef<HTMLHeadingElement>(null)

  const { daysById, lastDay } = useMemo(() => {
    const byId = new Map<string, Set<string>>()
    let last = ''
    for (const entry of entries) {
      const days = byId.get(entry.knifeId) ?? new Set()
      byId.set(entry.knifeId, days.add(entry.day))
      if (entry.day < day && entry.day > last) last = entry.day
    }
    return { daysById: byId, lastDay: last }
  }, [entries, day])
  const daysOf = (knife: Knife) => daysById.get(knife.id) ?? NO_DAYS
  // The knives carried most on other days lead, so none moves while the day is
  // being changed.
  const others = (knife: Knife) =>
    daysOf(knife).size - Number(daysOf(knife).has(day))
  const held = ownedKnives
    .filter(({ id }) => carried.has(id))
    .sort(
      (left, right) =>
        others(right) - others(left) || left.id.localeCompare(right.id),
    )
  const before = ownedKnives.filter(
    (knife) => canCarry(knife) && daysOf(knife).has(lastDay),
  )

  return (
    <section aria-label="Knives of the day" className={styles.day}>
      <div className={styles.now}>
        <div className={styles.dayHead}>
          <h2 ref={titleRef} tabIndex={-1} aria-live="polite">
            {carryDayTitle(day, today)}
          </h2>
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
        {held.length ? (
          <ul aria-label="Carried" className={styles.pocket}>
            {held.map((knife) => (
              <HeldKnife
                key={knife.id}
                knife={knife}
                detail={describeCarryRun(daysOf(knife), day)}
                disabled={disabled}
                onRemove={() => {
                  // The button goes away with its knife, so the focus moves.
                  titleRef.current?.focus()
                  void setKnives([knife], false)
                }}
              />
            ))}
          </ul>
        ) : (
          <div className={styles.none}>
            <p>
              {day === today
                ? 'Nothing in your pocket yet'
                : 'Nothing logged for this day'}
            </p>
            {before.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                className="h-auto min-h-8 max-w-full py-1.5 whitespace-normal"
                disabled={disabled}
                onClick={() => {
                  titleRef.current?.focus()
                  void setKnives(before, true)
                }}
              >
                <Repeat aria-hidden="true" />
                Same as{' '}
                {lastDay === shiftCarryDay(today, -1)
                  ? 'yesterday'
                  : formatCarryDay(lastDay)}
                : {joinNames(before.map(knifeName))}
              </Button>
            )}
          </div>
        )}
      </div>
      <div className={styles.pick}>
        <KnifePicker key={day} day={day} />
      </div>
    </section>
  )
}
