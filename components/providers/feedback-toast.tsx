'use client'

import { startTransition, useEffect, useEffectEvent, useState } from 'react'
import { AlertCircle, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export type FeedbackTone = 'success' | 'error'
export type FeedbackAction = { label: string; onSelect: () => void }
export type Feedback = {
  id: number
  message: string
  tone: FeedbackTone
  action?: FeedbackAction
}

const FEEDBACK_DURATION_MS = 3200
const FEEDBACK_ACTION_DURATION_MS = 10_000

/**
 * One short message. With an action it stays while it is hovered or focused,
 * so the button never goes away under the pointer or keyboard.
 */
export function FeedbackToast({
  feedback,
  onClose,
}: {
  feedback: Feedback
  onClose: () => void
}) {
  const { message, tone, action } = feedback
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const close = useEffectEvent(onClose)
  const held = hovered || focused
  useEffect(() => {
    if (held) return
    const timeout = window.setTimeout(
      () => startTransition(() => close()),
      feedback.action ? FEEDBACK_ACTION_DURATION_MS : FEEDBACK_DURATION_MS,
    )
    return () => window.clearTimeout(timeout)
  }, [feedback, held])
  const isError = tone === 'error'
  return (
    <div
      role={isError ? 'alert' : 'status'}
      className={cn(
        'flex items-center gap-3 rounded-xl border bg-background/95 px-3 py-2.5 text-sm shadow-md backdrop-blur',
        isError
          ? 'border-destructive/40 text-destructive'
          : 'border-[var(--bladevault-line)] text-foreground',
        action && 'pointer-events-auto',
      )}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <div
        className={cn(
          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
          isError
            ? 'bg-destructive/10 text-destructive'
            : 'bg-[var(--bladevault-surface-soft)] text-[var(--bladevault-local)] dark:text-[var(--bladevault-gold)]',
        )}
      >
        {isError ? (
          <AlertCircle className="h-4 w-4" />
        ) : (
          <CheckCircle2 className="h-4 w-4" />
        )}
      </div>
      <span className="min-w-0 break-words font-medium">{message}</span>
      {action && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            action.onSelect()
            onClose()
          }}
        >
          {action.label}
        </Button>
      )}
    </div>
  )
}
