'use client'

import { useEffect, useRef } from 'react'
import { KnifePicker, fullKnifeName } from '@/components/carry/knife-picker'
import { useCarry, useCarryDay } from '@/components/providers/carry-provider'
import { useKnives } from '@/components/providers/knives-provider'
import { Button } from '@/components/ui/button'
import { joinNames } from '@/lib/carry'

/** Names of the knives logged for a day, read from the carry log itself. */
export function useCarriedNames(day: string | null): string {
  const { entries } = useCarry()
  const { ownedKnives } = useKnives()
  const carried = new Set(
    entries.filter((entry) => entry.day === day).map((entry) => entry.knifeId),
  )
  return joinNames(
    ownedKnives.filter((knife) => carried.has(knife.id)).map(fullKnifeName),
  )
}

/** The answer to a carry question. */
export function CarryAnswer({
  day,
  skipped,
}: {
  day: string
  skipped: boolean
}) {
  const names = useCarriedNames(day)
  if (names) return <>Carrying {names}</>
  return <>{skipped ? 'Not carrying a knife' : 'No knife logged'}</>
}

/**
 * Answers for the daily carry question. It takes several knives: each tap is
 * saved, and the question stays until Done. Leaving it with a knife logged
 * counts as Done.
 */
export function CarryQuestion({
  day,
  compact = false,
  onStart,
  onDone,
  onSkip,
}: {
  /** The day asked about, YYYY-MM-DD. */
  day: string
  compact?: boolean
  /** The first knife was picked, so the question must stay open. */
  onStart?: () => void
  onDone: () => void
  /** Closes the question without a knife; left out when it is answered. */
  onSkip?: () => void
}) {
  const { today } = useCarry()
  const { carried } = useCarryDay(day)
  const startedRef = useRef(false)
  const doneRef = useRef(onDone)
  useEffect(() => {
    doneRef.current = onDone
  }, [onDone])
  useEffect(
    () => () => {
      if (startedRef.current) doneRef.current()
    },
    [],
  )

  return (
    <div
      data-carry-question
      className="mt-2 flex w-full basis-full flex-col gap-2"
      // A pop-up opens on click; answering does not. The search list is a
      // portal, and its events bubble through here too.
      onClick={(event) => event.stopPropagation()}
    >
      <KnifePicker
        day={day}
        compact={compact}
        onPick={() => {
          if (startedRef.current) return
          startedRef.current = true
          onStart?.()
        }}
      />
      <div className="flex items-center justify-end gap-2">
        {carried.size > 0 || !onSkip ? (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              startedRef.current = false
              onDone()
            }}
          >
            Done
          </Button>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              startedRef.current = false
              onSkip()
            }}
            className="mr-auto -ml-2.5 text-xs"
          >
            {today && day !== today
              ? 'No knife that day'
              : 'Not carrying today'}
          </Button>
        )}
      </div>
    </div>
  )
}
