'use client'

import { useMemo, type ComponentProps } from 'react'
import { useCareInbox } from '@/components/providers/care-inbox-provider'
import { useCarry } from '@/components/providers/carry-provider'
import { useKnives } from '@/components/providers/knives-provider'
import { getSystemMessageBox } from '@/lib/system-messages'
import { cn } from '@/lib/utils'

/**
 * Knives carried today, and whether today is still to be answered. A skipped
 * question, or one turned off in Settings, leaves nothing to do.
 */
export function useCarryNavState(): { count: number; isOpen: boolean } {
  const { entries, today } = useCarry()
  const { ownedKnives } = useKnives()
  const { systemMessages } = useCareInbox()
  const count = useMemo(() => {
    const ids = new Set(
      entries.filter(({ day }) => day === today).map(({ knifeId }) => knifeId),
    )
    return ownedKnives.filter(({ id }) => ids.has(id)).length
  }, [entries, today, ownedKnives])
  const isOpen =
    count === 0 &&
    systemMessages.some(
      (message) =>
        message.kind === 'carry-question' &&
        message.key === today &&
        getSystemMessageBox(message) === 'open',
    )
  return { count, isOpen }
}

export function carryNavLabel({
  count,
  isOpen,
}: ReturnType<typeof useCarryNavState>): string | null {
  if (count) return `${count} ${count === 1 ? 'knife' : 'knives'} today`
  return isOpen ? 'nothing logged today' : null
}

/**
 * The badge beside Carry: how many knives are carried today, or a dot while
 * the day is still to be answered. `as` keeps each style's own badge element.
 */
export function CarryNavBadge({
  as: Badge = 'span',
  ...props
}: ComponentProps<'span'> & { as?: 'span' | 'small' }) {
  const state = useCarryNavState()
  const label = carryNavLabel(state)
  if (!label) return null
  return (
    <>
      <span className="sr-only">{label}</span>
      {state.count ? (
        <Badge {...props} aria-hidden="true">
          {state.count}
        </Badge>
      ) : (
        <span data-carry-dot aria-hidden="true" />
      )}
    </>
  )
}

/** The badge in the sidebar, beside the counts of Collection and Wishlist. */
export function CarryNavCount({ active }: { active: boolean }) {
  return (
    <CarryNavBadge
      data-sidebar-count
      className={cn(
        'inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none',
        active
          ? 'bg-[var(--bladevault-gold)] text-[var(--bladevault-olive)]'
          : 'bg-muted text-foreground',
      )}
    />
  )
}
