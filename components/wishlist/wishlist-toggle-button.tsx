'use client'

import { useCallback, useState } from 'react'
import { Heart, Loader2, ShoppingBag } from 'lucide-react'
import { useKnives } from '@/components/providers/knives-provider'
import { useWishlist } from '@/components/providers/wishlist-provider'
import { Button } from '@/components/ui/button'
import { MarkBoughtDialog } from '@/components/wishlist/mark-bought-dialog'
import type { Knife } from '@/lib/data'
import {
  activeKnifeActionStyle,
  activeKnifeOutlineClassName,
} from '@/lib/knife-action-styles'
import { cn } from '@/lib/utils'

/**
 * Adds a knife to the wishlist or takes it off, with toast feedback. A
 * wishlist-only knife cannot leave the Wishlist, so the toggle reports itself
 * unavailable for one; such knives use "Bought it" instead.
 */
export function useWishlistToggle(
  knifeId: string,
  knifeName: string,
  wishlistOnly = false,
) {
  const { available, has, mutate, loading, error } = useWishlist()
  const { showFeedback } = useKnives()
  const [saving, setSaving] = useState(false)
  const listed = has(knifeId)

  const toggle = useCallback(async () => {
    setSaving(true)
    try {
      await mutate(
        listed
          ? { action: 'remove', knifeIds: [knifeId] }
          : { action: 'add', knifeIds: [knifeId], lane: 'saving' },
        listed
          ? `Removed ${knifeName} from the wishlist`
          : `Added ${knifeName} to the wishlist as a planned purchase`,
      )
    } catch (err) {
      showFeedback(
        err instanceof Error ? err.message : 'Could not update the wishlist.',
        'error',
      )
    } finally {
      setSaving(false)
    }
  }, [listed, mutate, knifeId, knifeName, showFeedback])

  return {
    available: available && !wishlistOnly,
    listed,
    saving,
    disabled: saving || loading || Boolean(error),
    toggle,
  }
}

/**
 * Collection card heart: filled for any knife on the Wishlist. A planned
 * purchase cannot just leave the Wishlist, so its heart opens "Bought it"
 * (with Already own it and Delete); any other knife toggles. Cards render
 * `dialog` next to the heart.
 */
export function useCardWishlistHeart(
  knife: Pick<Knife, 'id' | 'name' | 'brand' | 'specs' | 'wishlistOnly'>,
) {
  const name = `${knife.brand} ${knife.name}`.trim()
  const wishlist = useWishlistToggle(knife.id, name)
  const planned = Boolean(knife.wishlistOnly)
  const [boughtOpen, setBoughtOpen] = useState(false)
  const filled = planned || wishlist.listed
  const { toggle } = wishlist

  const onClick = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault()
      event.stopPropagation()
      if (planned) setBoughtOpen(true)
      else void toggle()
    },
    [planned, toggle],
  )

  return {
    available: wishlist.available,
    filled,
    // A planned purchase's heart opens a dialog rather than toggling.
    pressed: planned ? undefined : filled,
    hasPopup: planned ? ('dialog' as const) : undefined,
    disabled: planned ? false : wishlist.disabled,
    onClick,
    label: planned
      ? `${name} is on the wishlist: mark it bought or take it off`
      : `${filled ? 'Remove' : 'Add'} ${name} ${filled ? 'from' : 'to'} the wishlist`,
    title: planned
      ? 'On your wishlist, not bought yet'
      : filled
        ? 'Remove from wishlist'
        : 'Add to wishlist',
    dialog:
      planned && boughtOpen ? (
        <MarkBoughtDialog
          knife={knife}
          open={boughtOpen}
          onOpenChange={setBoughtOpen}
          offerDelete
        />
      ) : null,
  }
}

/** Knife page action: adds the knife to the wishlist or takes it off. */
export function WishlistToggleButton({
  knifeId,
  knifeName,
  disabled,
}: {
  knifeId: string
  knifeName: string
  disabled?: boolean
}) {
  const wishlist = useWishlistToggle(knifeId, knifeName)
  if (!wishlist.available) return null
  const { listed, saving } = wishlist

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => void wishlist.toggle()}
      aria-pressed={listed}
      disabled={disabled || wishlist.disabled}
      className={cn(
        'text-[var(--bladevault-olive)] hover:text-[var(--bladevault-olive)] dark:text-[var(--bladevault-gold)] dark:hover:text-[var(--bladevault-gold)]',
        listed && activeKnifeOutlineClassName,
      )}
      style={listed ? activeKnifeActionStyle : undefined}
    >
      {saving ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <Heart className={cn('h-3.5 w-3.5', listed && 'fill-current')} />
      )}
      {listed ? 'On wishlist' : 'Wishlist'}
    </Button>
  )
}

/**
 * Knife page action: a planned purchase offers "Bought it" (it cannot just
 * leave the Wishlist); any other knife gets the wishlist toggle.
 */
export function KnifeWishlistAction({
  knife,
  disabled,
}: {
  knife: Pick<Knife, 'id' | 'name' | 'brand' | 'specs' | 'wishlistOnly'>
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  if (!knife.wishlistOnly)
    return (
      <WishlistToggleButton
        knifeId={knife.id}
        knifeName={knife.name}
        disabled={disabled}
      />
    )
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        disabled={disabled}
        className="text-[var(--bladevault-olive)] hover:text-[var(--bladevault-olive)] dark:text-[var(--bladevault-gold)] dark:hover:text-[var(--bladevault-gold)]"
      >
        <ShoppingBag className="h-3.5 w-3.5" />
        Bought it
      </Button>
      {open && (
        <MarkBoughtDialog knife={knife} open={open} onOpenChange={setOpen} />
      )}
    </>
  )
}
