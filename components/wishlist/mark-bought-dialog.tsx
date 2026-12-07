'use client'

import { useState } from 'react'
import { PackageCheck, ShoppingBag, Trash2 } from 'lucide-react'
import { useKnives } from '@/components/providers/knives-provider'
import { useWishlist } from '@/components/providers/wishlist-provider'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import type { Knife } from '@/lib/data'

/** Today as YYYY-MM-DD in the collector's own time zone. */
function todayKey(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

/**
 * Moves a planned purchase into the collection, asking what was paid and
 * when. With `offerDelete` (taking it off the Wishlist), it also offers to
 * delete the knife, since a planned purchase cannot just leave the Wishlist,
 * or, for a knife you already own (say, added to the Wishlist by mistake),
 * to put it back in the collection as it was and take it off the Wishlist.
 */
export function MarkBoughtDialog({
  knife,
  open,
  onOpenChange,
  offerDelete = false,
}: {
  knife: Pick<Knife, 'id' | 'name' | 'brand' | 'specs'>
  open: boolean
  onOpenChange: (open: boolean) => void
  offerDelete?: boolean
}) {
  const { markKnifeBought, deleteKnife, updateKnife, showFeedback } =
    useKnives()
  const { mutate } = useWishlist()
  const [price, setPrice] = useState(knife.specs.price ?? '')
  const [date, setDate] = useState(todayKey)
  const [saving, setSaving] = useState<'buy' | 'own' | 'delete' | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const title = [knife.brand, knife.name].filter(Boolean).join(' ')

  const close = (next: boolean) => {
    if (saving) return
    if (!next) setConfirmDelete(false)
    onOpenChange(next)
  }

  const buy = async () => {
    setSaving('buy')
    try {
      await markKnifeBought(knife.id, {
        price: price.trim(),
        purchasedAt: date || undefined,
      })
      showFeedback(`${knife.name} moved into your collection`)
      onOpenChange(false)
    } catch (error) {
      showFeedback(
        error instanceof Error ? error.message : 'Could not mark as bought.',
        'error',
      )
    } finally {
      setSaving(null)
    }
  }

  // Owned again with its added date and price untouched, unlike Bought it;
  // then it can leave the Wishlist like any knife you own.
  const keepOwned = async () => {
    setSaving('own')
    try {
      await updateKnife(knife.id, { wishlistOnly: false })
      await mutate({ action: 'remove', knifeIds: [knife.id] })
      showFeedback(`${knife.name} is back in your collection`)
      onOpenChange(false)
    } catch (error) {
      showFeedback(
        error instanceof Error
          ? error.message
          : 'Could not move it back to your collection.',
        'error',
      )
    } finally {
      setSaving(null)
    }
  }

  const remove = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    setSaving('delete')
    try {
      await deleteKnife(knife.id)
      showFeedback(`Deleted ${knife.name}`)
      onOpenChange(false)
    } catch (error) {
      showFeedback(
        error instanceof Error ? error.message : 'Could not delete.',
        'error',
      )
    } finally {
      setSaving(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        // Room for its extra choices; the footer wraps where they still
        // don't fit (narrower styles, mono fonts, "Delete for good").
        className={offerDelete ? 'sm:max-w-xl' : 'sm:max-w-md'}
        data-mark-bought-dialog
      >
        <DialogHeader>
          <DialogTitle>
            {offerDelete ? 'Not in your collection yet' : 'Bought it?'}
          </DialogTitle>
          <DialogDescription>
            {offerDelete
              ? `${title} is a planned purchase, so it stays on your Wishlist until you buy it or delete it. Already own it? Put it back in your collection with its added date and price unchanged.`
              : `${title} moves into your collection. Its store links and price history stay.`}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault()
            void buy()
          }}
        >
          <label className="grid gap-1.5 text-sm font-medium">
            Price paid
            <Input
              value={price}
              placeholder="e.g. $129"
              onChange={(event) => setPrice(event.target.value)}
            />
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            Bought on
            <Input
              type="date"
              value={date}
              max={todayKey()}
              onChange={(event) => setDate(event.target.value)}
            />
          </label>
          <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
        </form>
        <DialogFooter className="gap-2 sm:flex-wrap sm:justify-between">
          {offerDelete ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={saving !== null}
                onClick={() => void keepOwned()}
              >
                <PackageCheck className="size-4" />
                {saving === 'own' ? 'Moving…' : 'Already own it'}
              </Button>
              <Button
                type="button"
                variant={confirmDelete ? 'destructive' : 'outline'}
                disabled={saving !== null}
                onClick={() => void remove()}
              >
                <Trash2 className="size-4" />
                {confirmDelete ? 'Delete for good' : 'Delete knife'}
              </Button>
            </div>
          ) : (
            <span />
          )}
          <div className="ml-auto flex gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={saving !== null}
              onClick={() => close(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={saving !== null}
              onClick={() => void buy()}
            >
              <ShoppingBag className="size-4" />
              {saving === 'buy' ? 'Moving…' : 'Move to collection'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
