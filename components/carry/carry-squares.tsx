'use client'

import { useMemo, useState } from 'react'
import {
  KnifePlate,
  knifeTone,
  knifeTones,
  useKnifeColors,
  useKnifeCutout,
} from '@/components/carry/knife-plate'
import { fullKnifeName, knifeName } from '@/components/carry/knife-picker'
import { useDayCursor } from '@/components/carry/use-day-cursor'
import { useCarry } from '@/components/providers/carry-provider'
import { useKnives } from '@/components/providers/knives-provider'
import {
  buildCarryLanes,
  carryDaysBetween,
  formatCarryDay,
  joinNames,
  shiftCarryDay,
} from '@/lib/carry'
import type { Knife } from '@/lib/data'
import { cn } from '@/lib/utils'
import styles from './carry-page.module.css'

const WEEKS = 26
const STEPS = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }

/** The Monday that starts the first of the last 26 weeks. */
function firstMonday(today: string): string {
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7
  return shiftCarryDay(today, -weekday - (WEEKS - 1) * 7)
}

/** One hard-edged stripe per knife, corner to corner. */
function stripes(tones: readonly string[]): string {
  const share = 100 / tones.length
  return `linear-gradient(135deg, ${tones
    .map((tone, index) => `${tone} ${index * share}% ${(index + 1) * share}%`)
    .join(', ')})`
}

function LegendKnife({
  knife,
  days,
  selected,
  onToggle,
}: {
  knife: Knife
  days: number
  selected: boolean
  onToggle: () => void
}) {
  const plate = useKnifeCutout(knife)
  const text = `${days} ${days === 1 ? 'day' : 'days'}`
  return (
    <li>
      <button
        type="button"
        aria-pressed={selected}
        aria-label={`${fullKnifeName(knife)}, ${text}`}
        title={fullKnifeName(knife)}
        onClick={onToggle}
      >
        <span
          aria-hidden="true"
          className={styles.swatch}
          style={{ background: knifeTone(plate.color) }}
        />
        {/* The squares need the color of every knife, also of one far down. */}
        <KnifePlate {...plate} eager />
        <strong>{knifeName(knife)}</strong>
        <span>{text}</span>
      </button>
    </li>
  )
}

/**
 * The last half year as squares, a column per week from Monday to Sunday. Each
 * takes the colors of the knives carried that day and opens the day.
 */
export function CarrySquares({
  day: selectedDay,
  today,
  onSelectDay,
}: {
  day: string
  today: string
  onSelectDay: (day: string) => void
}) {
  const { entries } = useCarry()
  const { ownedKnives } = useKnives()
  const colorOf = useKnifeColors()
  const [onlyId, setOnlyId] = useState<string | null>(null)
  const start = firstMonday(today)
  const cursor = useDayCursor(start, today, selectedDay, STEPS)
  const days = useMemo(() => carryDaysBetween(start, today), [start, today])
  const lanes = useMemo(
    () =>
      buildCarryLanes(
        ownedKnives,
        entries.filter(({ day }) => day >= start && day <= today),
      ).sort((left, right) => right.days.size - left.days.size),
    [ownedKnives, entries, start, today],
  )
  const only = lanes.find(({ knife }) => knife.id === onlyId)
  const months = days.flatMap((day, index) =>
    day.endsWith('-01') ? [{ day, column: Math.floor(index / 7) + 1 }] : [],
  )

  if (!lanes.length) return null
  return (
    <div className={cn(styles.squaresBody, knifeTones)}>
      <div className={styles.calendar}>
        <div aria-hidden="true" className={styles.months}>
          {months.map(({ day, column }) => (
            <span key={day} style={{ gridColumn: column }}>
              {formatCarryDay(day).split(' ')[0]}
            </span>
          ))}
        </div>
        <div
          role="group"
          aria-label={`Days since ${formatCarryDay(start)}`}
          className={styles.squares}
          onKeyDown={cursor.onKeyDown}
        >
          {days.map((day) => {
            const knives = lanes
              .filter((lane) => lane.days.has(day))
              .map(({ knife }) => knife)
            const text = `${formatCarryDay(day)}: ${joinNames(knives.map(knifeName)) || 'nothing logged'}`
            return (
              <button
                key={day}
                type="button"
                data-day={day}
                data-dim={(only && !only.days.has(day)) || undefined}
                tabIndex={day === cursor.tabDay ? 0 : -1}
                aria-pressed={day === selectedDay}
                aria-label={text}
                title={text}
                style={
                  knives.length
                    ? {
                        background: stripes(
                          knives.map((knife) => knifeTone(colorOf(knife))),
                        ),
                      }
                    : undefined
                }
                onClick={() => {
                  cursor.setCursor(day)
                  onSelectDay(day)
                }}
              />
            )
          })}
        </div>
      </div>
      <ul aria-label="Show the days of one knife" className={styles.knives}>
        {lanes.map(({ knife, days: carried }) => (
          <LegendKnife
            key={knife.id}
            knife={knife}
            days={carried.size}
            selected={knife.id === only?.knife.id}
            onToggle={() =>
              setOnlyId(knife.id === only?.knife.id ? null : knife.id)
            }
          />
        ))}
      </ul>
    </div>
  )
}
