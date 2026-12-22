/**
 * Client-safe ownership helpers. A wishlist-only knife is a planned purchase:
 * it lives on the Wishlist and in Price Drops but is not part of what the
 * collector owns. Counts, Insights, achievements, care and history always use
 * owned knives; the Collection list may also show wishlist-only knives when
 * the collector asks for it in Settings.
 *
 * Filter at each surface with these helpers, never inside
 * `Storage.getAllKnives()`: snapshot restore, backups and the Wishlist rely
 * on that call returning every knife in the vault.
 */

type OwnershipFields = { wishlistOnly?: boolean }

export type KnifeOwnership = 'owned' | 'wishlist'

export const WISHLIST_ONLY_SOLD_CONFLICT =
  'A knife on the wishlist only is not owned yet, so it cannot be marked as sold.'

/** Lane a knife joins when it becomes wishlist-only off the Wishlist page. */
export const WISHLIST_ONLY_DEFAULT_LANE = 'someday'

export const PRICE_PAID_NEEDS_OWNED =
  'Price paid is only for knives you own, not for planned purchases'

/** Raised when a change does not fit whether the knife is owned. */
export class KnifeOwnershipError extends Error {
  readonly status = 400
  constructor(message = WISHLIST_ONLY_SOLD_CONFLICT) {
    super(message)
    this.name = 'KnifeOwnershipError'
  }
}

export function assertKnifeOwnership(knife: {
  sold?: boolean
  wishlistOnly?: boolean
}): void {
  if (knife.sold && knife.wishlistOnly) throw new KnifeOwnershipError()
}

/** A new price paid needs an owned knife; one already saved may stay. */
export function assertPricePaidOwnership(knife: {
  wishlistOnly?: boolean
  pricePaid?: string
}): void {
  if (knife.wishlistOnly && knife.pricePaid?.trim())
    throw new KnifeOwnershipError(PRICE_PAID_NEEDS_OWNED)
}

export function isWishlistOnly(knife: OwnershipFields): boolean {
  return knife.wishlistOnly === true
}

export function isOwned(knife: OwnershipFields): boolean {
  return knife.wishlistOnly !== true
}

export function getKnifeOwnership(knife: OwnershipFields): KnifeOwnership {
  return isWishlistOnly(knife) ? 'wishlist' : 'owned'
}

/** Knives the collector owns (sold ones included, as before). */
export function ownedKnives<T extends OwnershipFields>(
  knives: readonly T[],
): T[] {
  return knives.filter(isOwned)
}

/** Planned purchases only. */
export function wishlistOnlyKnives<T extends OwnershipFields>(
  knives: readonly T[],
): T[] {
  return knives.filter(isWishlistOnly)
}

/**
 * Knives the Collection list shows: owned ones, plus wishlist-only ones when
 * `showWishlistItems` is on.
 */
export function collectionKnives<T extends OwnershipFields>(
  knives: readonly T[],
  showWishlistItems: boolean,
): T[] {
  return showWishlistItems ? [...knives] : ownedKnives(knives)
}

/** Ids of owned knives, for filtering records keyed by knife id. */
export function ownedKnifeIds(
  knives: ReadonlyArray<OwnershipFields & { id: string }>,
): Set<string> {
  return new Set(ownedKnives(knives).map((knife) => knife.id))
}
