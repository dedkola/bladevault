'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import { CarryDay } from '@/components/carry/carry-day'
import { CarryLog } from '@/components/carry/carry-log'
import { CarrySquares } from '@/components/carry/carry-squares'
import { useCarry } from '@/components/providers/carry-provider'
import { useKnives } from '@/components/providers/knives-provider'
import { Button } from '@/components/ui/button'
import { canCarry } from '@/lib/carry'
import styles from './carry-page.module.css'

/** The Carry page: one open day, the lanes and the squares, all on one day. */
export function CarryPage() {
  const { status, entries, today } = useCarry()
  const { ownedKnives, isLoading } = useKnives()
  // Null follows the calendar, so the page moves on to a new day at midnight.
  const [picked, setPicked] = useState<string | null>(null)
  const dayRef = useRef<HTMLDivElement>(null)

  if (status === 'error')
    return (
      <p role="alert" className={styles.message}>
        The carry log could not be loaded. Reload the page to try again.
      </p>
    )
  if (status === 'loading' || isLoading || today === null)
    return (
      // The key keeps React from turning the placeholder into the day card:
      // Safari would go on pulsing the reused element.
      <div key="loading" role="status" aria-label="Loading the carry log">
        <div className="h-96 animate-pulse rounded-xl bg-muted" />
      </div>
    )
  if (!entries.length && !ownedKnives.some(canCarry))
    return (
      <div className={styles.message}>
        <p>Add a knife to your collection, then log here when you carry it.</p>
        <Button
          className="mt-4"
          render={<Link href="/add" />}
          nativeButton={false}
        >
          Add knife
        </Button>
      </div>
    )

  const day = picked ?? today
  const selectDay = (next: string) => setPicked(next === today ? null : next)
  /** From the lanes and the squares, the opened day can be out of sight. */
  function openDay(next: string) {
    selectDay(next)
    dayRef.current?.scrollIntoView?.({
      block: 'nearest',
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth',
    })
  }

  return (
    <div className={styles.root}>
      <div ref={dayRef} className={styles.top}>
        <CarryDay day={day} today={today} onSelectDay={selectDay} />
      </div>
      <section aria-labelledby="carry-history" className={styles.card}>
        <h2 id="carry-history">History</h2>
        <CarryLog day={day} onSelectDay={openDay} />
      </section>
      {entries.length > 0 && (
        <section aria-labelledby="carry-squares" className={styles.card}>
          <h2 id="carry-squares">Last 6 months</h2>
          <CarrySquares day={day} today={today} onSelectDay={openDay} />
        </section>
      )}
    </div>
  )
}
