'use client'

import { useState } from 'react'
import { PackageCheck, ShoppingBag, Trash2 } from 'lucide-react'
import { useKnives } from '@/components/providers/knives-provider'
import { useMarket } from '@/components/providers/market-provider'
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
import { storeLabel } from '@/components/price-drops/price-format'
import type { Knife } from '@/lib/data'
import { parsePrice } from '@/lib/lumen-collection'
import { formatMoney } from '@/lib/price-monitor/money'
import {
  displayPrice,
  purchaseSaving,
  purchaseSavingText,
} from '@/lib/purchase'
import { cn } from '@/lib/utils'
import '@/components/price-drops/price-drops.css'

/** Today as YYYY-MM-DD in the collector's own time zone. */
function todayKey(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

/**
 * Moves a planned purchase into the collection, asking what was paid and
 * when. For a knife you already own (say, added to the Wishlist by mistake),
 * it also offers to put it back in the collection as it was, since buying it
 * moves its added date. With `offerDelete` (taking it off the Wishlist), it
 * offers to delete the knife too, since a planned purchase cannot just leave
 * the Wishlist.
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
  const {
    markKnifeBought,
    deleteKnife,
    updateKnife,
    showFeedback,
    collectionCurrency = 'USD',
  } = useKnives()
  const market = useMarket().byId.get(knife.id)
  const { mutate } = useWishlist()
  // Until it is edited, the field follows the best price monitoring knows.
  const [typedPrice, setPrice] = useState<string | null>(null)
  const [date, setDate] = useState(todayKey)
  const [saving, setSaving] = useState<'buy' | 'own' | 'delete' | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  // Saved as text, so its currency must read the same in every locale.
  const bestPrice =
    market && !market.outOfStock && market.bestPriceMinor && market.currency
      ? formatMoney(market.bestPriceMinor, market.currency, 'en-US')
      : ''
  const regularPrice = knife.specs.price?.trim() ?? ''
  const price = typedPrice ?? bestPrice
  const difference = purchaseSaving(
    { specs: { price: regularPrice, pricePaid: price } },
    collectionCurrency,
  )
  const suggestions = [
    {
      value: bestPrice,
      note: market?.bestStore
        ? `best price now, ${storeLabel(market.bestStore.name)}`
        : 'best price now',
    },
    { value: regularPrice, note: 'regular' },
  ].filter(({ value }) => parsePrice(value))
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
        className={offerDelete ? 'sm:max-w-xl' : 'sm:max-w-lg'}
        data-mark-bought-dialog
      >
        <DialogHeader>
          <DialogTitle>
            {offerDelete ? 'Not in your collection yet' : 'Bought it?'}
          </DialogTitle>
          <DialogDescription>
            {offerDelete
              ? `${title} is a planned purchase, so it stays on your Wishlist until you buy it or delete it. Already own it? Put it back in your collection with its added date and price unchanged.`
              : `${title} moves into your collection, added on the day you bought it. Its store links and price history stay. Already own it? Put it back with its added date and price unchanged.`}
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
          {suggestions.length > 0 && (
            <div
              role="group"
              aria-label="Suggested prices"
              className="flex flex-wrap gap-1.5 sm:col-span-2"
            >
              {suggestions.map(({ value, note }) => {
                const active = price.trim() === value
                return (
                  <Button
                    key={note}
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-pressed={active}
                    onClick={() => setPrice(value)}
                    className={cn(
                      'h-auto! min-h-7 max-w-full shrink flex-wrap justify-start whitespace-normal rounded-full py-1 text-left',
                      active &&
                        'border-primary bg-primary/10 dark:border-primary dark:bg-primary/15',
                    )}
                  >
                    <span className="tabular-nums">
                      {displayPrice(value, collectionCurrency)}
                    </span>
                    <span
                      className={cn(
                        'text-xs font-normal',
                        !active && 'text-muted-foreground',
                      )}
                    >
                      {note}
                    </span>
                  </Button>
                )
              })}
            </div>
          )}
          <dl
            data-purchase-summary
            className="grid gap-1 rounded-lg border border-[var(--bladevault-line)] bg-muted/30 px-3 py-2.5 text-sm sm:col-span-2"
          >
            {regularPrice && (
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Regular price, kept</dt>
                <dd className="tabular-nums">
                  {displayPrice(regularPrice, collectionCurrency)}
                </dd>
              </div>
            )}
            <div
              aria-live="polite"
              aria-atomic="true"
              className="flex justify-between gap-3"
            >
              <dt className="text-muted-foreground">
                {difference && difference.minor < 0
                  ? 'Above regular'
                  : 'You saved'}
              </dt>
              <dd
                data-purchase-saving={
                  difference && difference.minor !== 0
                    ? difference.minor > 0
                      ? 'saved'
                      : 'above'
                    : undefined
                }
                className={cn('tabular-nums', difference && 'font-semibold')}
              >
                {difference
                  ? purchaseSavingText(difference)
                  : price.trim()
                    ? 'Can’t compare'
                    : 'Not recorded'}
              </dd>
            </div>
          </dl>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Price of the knife itself, without tax and shipping.
          </p>
          <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
        </form>
        <DialogFooter className="gap-2 sm:flex-wrap sm:justify-between">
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
            {offerDelete && (
              <Button
                type="button"
                variant={confirmDelete ? 'destructive' : 'outline'}
                disabled={saving !== null}
                onClick={() => void remove()}
              >
                <Trash2 className="size-4" />
                {confirmDelete ? 'Delete for good' : 'Delete knife'}
              </Button>
            )}
          </div>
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
