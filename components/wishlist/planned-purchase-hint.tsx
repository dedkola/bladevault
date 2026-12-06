'use client'

import { useState, useSyncExternalStore } from 'react'
import { Info } from 'lucide-react'
import { useKnives } from '@/components/providers/knives-provider'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { Knife } from '@/lib/data'

const DISMISS_KEY = 'bladevault:wishlist-planned-hint-dismissed'
const DISMISS_EVENT = 'bladevault:wishlist-planned-hint'

function subscribe(onChange: () => void) {
  window.addEventListener(DISMISS_EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(DISMISS_EVENT, onChange)
    window.removeEventListener('storage', onChange)
  }
}

function readDismissed(): boolean {
  try {
    return window.localStorage.getItem(DISMISS_KEY) === '1'
  } catch {
    return false
  }
}

function dismiss() {
  try {
    window.localStorage.setItem(DISMISS_KEY, '1')
  } catch {
    // Private mode: the hint simply comes back next time.
  }
  window.dispatchEvent(new Event(DISMISS_EVENT))
}

/**
 * For Wishlists made before planned purchases existed: knives on the
 * Wishlist still count as owned. Offers to mark the ones not bought yet as
 * planned purchases, once, until dismissed.
 */
export function PlannedPurchaseHint({ knives }: { knives: Knife[] }) {
  const { updateKnife, showFeedback } = useKnives()
  const dismissed = useSyncExternalStore(subscribe, readDismissed, () => true)
  const candidates = knives.filter(
    (knife) => !knife.wishlistOnly && !knife.sold,
  )
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)

  if (dismissed || !candidates.length) return null

  const apply = async () => {
    setSaving(true)
    let done = 0
    try {
      for (const id of picked) {
        await updateKnife(id, { wishlistOnly: true })
        done += 1
      }
      showFeedback(
        `Marked ${done} ${done === 1 ? 'knife' : 'knives'} as planned purchases`,
      )
      setOpen(false)
      dismiss()
    } catch (error) {
      showFeedback(
        `Marked ${done} of ${picked.size}. ${error instanceof Error ? error.message : 'Could not save.'}`,
        'error',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      data-wishlist-planned-hint
      role="note"
      className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--bladevault-line)] bg-[color:var(--bladevault-surface-soft)]/60 px-4 py-3 text-sm"
    >
      <Info
        aria-hidden="true"
        className="size-4 shrink-0 text-muted-foreground"
      />
      <p className="min-w-0 flex-1 text-muted-foreground">
        {candidates.length === 1
          ? '1 knife on your Wishlist counts as owned.'
          : `${candidates.length} knives on your Wishlist count as owned.`}{' '}
        {candidates.length === 1
          ? 'Not bought yet? Mark it as a planned purchase to keep it out of your collection totals.'
          : 'Not bought yet? Mark them as planned purchases to keep them out of your collection totals.'}
      </p>
      <div className="flex gap-2">
        <Button variant="ghost" size="sm" onClick={dismiss}>
          Dismiss
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setPicked(new Set())
            setOpen(true)
          }}
        >
          Choose knives
        </Button>
      </div>
      <Dialog open={open} onOpenChange={(next) => !saving && setOpen(next)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Which ones haven’t you bought yet?</DialogTitle>
            <DialogDescription>
              They stay on your Wishlist and in Price Drops, and leave your
              collection totals, Insights and achievements until you buy them.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-72 space-y-1 overflow-y-auto">
            {candidates.map((knife) => (
              <li key={knife.id}>
                <label className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-[color:var(--bladevault-surface-soft)]">
                  <Checkbox
                    checked={picked.has(knife.id)}
                    onCheckedChange={(checked) =>
                      setPicked((current) => {
                        const next = new Set(current)
                        if (checked === true) next.add(knife.id)
                        else next.delete(knife.id)
                        return next
                      })
                    }
                  />
                  <span className="min-w-0 truncate text-sm">
                    {[knife.brand, knife.name].filter(Boolean).join(' ')}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button
              variant="ghost"
              disabled={saving}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              disabled={saving || !picked.size}
              onClick={() => void apply()}
            >
              {saving
                ? 'Saving…'
                : picked.size
                  ? `Mark ${picked.size} as planned`
                  : 'Mark as planned'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
