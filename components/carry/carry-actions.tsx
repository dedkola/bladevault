'use client'

import { useState, type ReactNode } from 'react'
import { Popover } from '@base-ui/react/popover'
import {
  CalendarCheck,
  CalendarPlus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
} from 'lucide-react'
import { DayPicker, SelectionState } from 'react-day-picker'
import { useCarry, useCarryToday } from '@/components/providers/carry-provider'
import { Button } from '@/components/ui/button'
import { dayPickerClassNames } from '@/components/ui/date-input'
import { carryAgo, daysSinceCarry } from '@/lib/carry'
import type { Knife } from '@/lib/data'
import {
  activeKnifeActionStyle,
  activeKnifeOutlineClassName,
} from '@/lib/knife-action-styles'
import { spotlightDateKey } from '@/lib/spotlight'
import { cn } from '@/lib/utils'
import styles from './carry-actions.module.css'

// The day number is a button with its own color, so a carried day is filled
// there: the shared cell styling is too faint to read in most dark styles.
const carryDayClassNames = {
  ...dayPickerClassNames,
  [SelectionState.selected]:
    '[&>button]:bg-primary [&>button]:font-semibold [&>button]:text-primary-foreground [&>button]:hover:bg-primary/85 [html[data-theme-palette=lumen]_&>button]:text-foreground',
}

const parseDay = (day: string) => new Date(`${day}T00:00:00`)

/** Knife page: one tap logs today, the arrow picks any past day. */
export function CarryActions({ knife }: { knife: Knife }) {
  const {
    available,
    days,
    today,
    carrying,
    saving,
    disabled,
    toggleDay,
    toggle,
  } = useCarryToday(knife)
  const [open, setOpen] = useState(false)
  if (!available) return null

  const buttonClassName = cn(
    'text-[var(--bladevault-olive)] hover:text-[var(--bladevault-olive)] dark:text-[var(--bladevault-gold)] dark:hover:text-[var(--bladevault-gold)]',
    carrying && activeKnifeOutlineClassName,
  )
  const buttonStyle = carrying ? activeKnifeActionStyle : undefined

  return (
    <div
      role="group"
      aria-label="Carry log"
      className={styles.split}
      data-carrying={carrying || undefined}
    >
      <Button
        variant="outline"
        size="sm"
        onClick={() => void toggle()}
        aria-pressed={carrying}
        disabled={disabled}
        className={cn(buttonClassName, styles.main)}
        style={buttonStyle}
      >
        {saving ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : carrying ? (
          <CalendarCheck className="h-3.5 w-3.5" />
        ) : (
          <CalendarPlus className="h-3.5 w-3.5" />
        )}
        {carrying ? 'Carrying today' : 'Carry today'}
      </Button>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger
          render={
            <Button
              variant="outline"
              size="sm"
              aria-label="Choose another day"
              disabled={disabled}
              className={cn(buttonClassName, styles.arrow)}
              style={buttonStyle}
            />
          }
        >
          <ChevronDown className="h-3.5 w-3.5" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner
            side="bottom"
            align="end"
            sideOffset={6}
            className="isolate z-50"
          >
            <Popover.Popup
              aria-label="Carry days"
              className="rounded-xl border border-[var(--bladevault-line)] bg-popover p-2.5 pt-1.5 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
            >
              <DayPicker
                mode="multiple"
                weekStartsOn={1}
                defaultMonth={today ? parseDay(today) : undefined}
                selected={[...days].map(parseDay)}
                onDayClick={(date) => {
                  const day = spotlightDateKey(date)
                  if (today && day <= today) void toggleDay(day)
                }}
                disabled={today ? { after: parseDay(today) } : true}
                endMonth={today ? parseDay(today) : undefined}
                classNames={carryDayClassNames}
                components={{
                  Chevron: ({ orientation }) =>
                    orientation === 'left' ? (
                      <ChevronLeft className="size-4" />
                    ) : (
                      <ChevronRight className="size-4" />
                    ),
                }}
              />
              <p className="mt-2 border-t border-[var(--bladevault-line)]/60 pt-2 text-xs text-muted-foreground">
                Pick a day to add or remove a carry.
              </p>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}

/** "15× · 2 days ago" for the knife's details; hidden until the log loads. */
export function CarriedDetail({
  knife,
  children,
}: {
  knife: Knife
  children: (value: string) => ReactNode
}) {
  const { available, status, entries, today } = useCarry()
  if (!available || status !== 'ready' || !today || knife.wishlistOnly)
    return null
  const days = entries
    .filter((entry) => entry.knifeId === knife.id)
    .map((entry) => entry.day)
    .sort()
  const last = days.at(-1)
  return children(
    last ? `${days.length}× · ${carryAgo(daysSinceCarry(last, today))}` : '',
  )
}
