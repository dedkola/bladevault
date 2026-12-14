'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'

const UNDO_MS = 10_000

/**
 * A short note with Undo at the bottom of the page. It stays while it is
 * hovered or focused, so it never goes away under the pointer or keyboard.
 */
export function UndoToast({
  message,
  busy,
  takeFocus,
  onUndo,
  onExpire,
}: {
  message: string
  busy: boolean
  /** Focus Undo: the keyboard pressed a button that is gone now. */
  takeFocus: boolean
  onUndo: () => void
  onExpire: () => void
}) {
  const button = useRef<HTMLButtonElement>(null)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const expire = useEffectEvent(onExpire)
  const held = hovered || focused || busy
  useEffect(() => {
    if (takeFocus) button.current?.focus()
  }, [takeFocus])
  useEffect(() => {
    if (held) return
    const timer = setTimeout(() => expire(), UNDO_MS)
    return () => clearTimeout(timer)
  }, [held])
  return (
    <div
      role="status"
      data-undo-toast
      className="fixed bottom-5 left-1/2 z-50 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-4 rounded-lg border bg-popover px-4 py-3 text-sm shadow-lg"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <span className="min-w-0 break-words">{message}</span>
      <Button
        ref={button}
        size="sm"
        variant="outline"
        disabled={busy}
        focusableWhenDisabled
        onClick={onUndo}
      >
        Undo
      </Button>
    </div>
  )
}
