import { describe, expect, it } from 'vitest'
import { buildChipFilterFields } from '@/lib/chip-filter-fields'
import { filterLumenKnives } from '@/lib/lumen-collection'
import {
  collectionKnives,
  isOwned,
  ownedKnives,
  wishlistOnlyKnives,
} from '@/lib/ownership'
import {
  DEFAULT_COLLECTION_DISPLAY,
  normalizeCollectionDisplay,
} from '@/lib/settings-shared'
import { matchesCollection, OWNERSHIP_PARAM } from '@/lib/smart-collections'
import { createKnife } from '@/tests/fixtures/knife'

const owned = createKnife({ id: 'owned' })
const sold = createKnife({ id: 'sold', sold: true })
const planned = createKnife({ id: 'planned', wishlistOnly: true })
const all = [owned, sold, planned]
const ids = (knives: Array<{ id: string }>) => knives.map((knife) => knife.id)

describe('ownership helpers', () => {
  it('splits owned knives from planned purchases', () => {
    expect(ids(ownedKnives(all))).toEqual(['owned', 'sold'])
    expect(ids(wishlistOnlyKnives(all))).toEqual(['planned'])
    expect(isOwned({})).toBe(true)
  })

  it('lists planned purchases in the Collection only when asked', () => {
    expect(ids(collectionKnives(all, false))).toEqual(['owned', 'sold'])
    expect(ids(collectionKnives(all, true))).toEqual(ids(all))
  })

  it('keeps the setting off by default and reads it back', () => {
    expect(DEFAULT_COLLECTION_DISPLAY.showWishlistItems).toBe(false)
    expect(normalizeCollectionDisplay({}).showWishlistItems).toBe(false)
    expect(
      normalizeCollectionDisplay({ showWishlistItems: true }).showWishlistItems,
    ).toBe(true)
    expect(
      normalizeCollectionDisplay({ showWishlistItems: 'yes' })
        .showWishlistItems,
    ).toBe(false)
  })
})

describe('ownership filters', () => {
  const match = (value: string) =>
    ids(
      all.filter((knife) =>
        matchesCollection(
          knife,
          new URLSearchParams([[OWNERSHIP_PARAM, value]]),
        ),
      ),
    )

  it('filters the Collection by owned or wishlist', () => {
    expect(match('owned')).toEqual(['owned', 'sold'])
    expect(match('wishlist')).toEqual(['planned'])
    expect(match('other')).toEqual(ids(all))
  })

  it('offers an Ownership chip only when planned purchases are listed', () => {
    const keys = (knives: typeof all) =>
      buildChipFilterFields(knives, []).map((field) => field.key)
    expect(keys([owned, sold])).not.toContain(OWNERSHIP_PARAM)
    const field = buildChipFilterFields(all, []).find(
      (entry) => entry.key === OWNERSHIP_PARAM,
    )
    expect(field?.options).toEqual([
      { value: 'owned', label: 'Owned', count: 2 },
      { value: 'wishlist', label: 'Wishlist', count: 1 },
    ])
  })

  it('treats planned purchases as neither owned nor sold in Lumen layouts', () => {
    const status = (value: string) =>
      ids(filterLumenKnives(all, new URLSearchParams([['status', value]])))
    expect(status('owned')).toEqual(['owned'])
    expect(status('sold')).toEqual(['sold'])
    expect(status('wishlist')).toEqual(['planned'])
  })
})
