/**
 * Telling the versions of one model apart on the Wishlist: what this one is
 * made of, which versions are owned already, and what it would add.
 */
import type { Knife } from '@/lib/data'
import { getKnifeFamilyKey, groupKnifeFamilies } from '@/lib/knife-families'

/** Longer values are scraped sentences, not a steel or a finish. */
const MAX_SPEC_LENGTH = 30

function shortSpec(value: string | undefined): string {
  const text = value?.trim() ?? ''
  return text.length <= MAX_SPEC_LENGTH ? text : ''
}

/** "A4502 · 154CM · Titanium · Stonewash", from the specs the knife has. */
export function knifeSpecLine(
  knife: Knife,
  { finish = true }: { finish?: boolean } = {},
): string {
  return [
    knife.specs.modelNumber,
    knife.specs.bladeMaterial,
    knife.handleMaterial,
    finish ? knife.specs.bladeCoating : '',
  ]
    .map(shortSpec)
    .filter(Boolean)
    .join(' · ')
}

/** Knives in the collection by model; planned purchases and sold ones aside. */
export function ownedByModel(knives: readonly Knife[]): Map<string, Knife[]> {
  return new Map(
    groupKnifeFamilies(
      knives.filter((knife) => !knife.wishlistOnly && !knife.sold),
    ).map((family) => [family.key, family.knives]),
  )
}

/** The other versions of this model in the collection. */
export function ownedVersions(
  knife: Knife,
  owned: ReadonlyMap<string, Knife[]>,
): Knife[] {
  return (owned.get(getKnifeFamilyKey(knife)) ?? []).filter(
    (other) => other.id !== knife.id,
  )
}

/** "CPM-S35VN" and "S35VN", "G-10" and "G10" are the same material. */
function materialKey(value: string | undefined): string {
  return shortSpec(value)
    .toLowerCase()
    .replace(/^(cpm|böhler|bohler)[\s-]+/, '')
    .replace(/[^\p{L}\p{N}]/gu, '')
}

/**
 * Whether no owned version has this material. A version saved without one,
 * or with a longer or shorter name of the same ("Titanium", "Titanium /
 * Aluminum"), leaves it open.
 */
function isNewMaterial(
  value: string | undefined,
  owned: readonly (string | undefined)[],
): value is string {
  const key = materialKey(value)
  if (!key) return false
  return owned.every((other) => {
    const otherKey = materialKey(other)
    return otherKey && !otherKey.includes(key) && !key.includes(otherKey)
  })
}

/**
 * What this version would add to the ones owned: "first in S35VN", else
 * "first in titanium"; empty when neither is new.
 */
export function versionNovelty(knife: Knife, owned: readonly Knife[]): string {
  if (!owned.length) return ''
  const steel = knife.specs.bladeMaterial
  if (
    isNewMaterial(
      steel,
      owned.map((other) => other.specs.bladeMaterial),
    )
  )
    return `first in ${steel.trim()}`
  if (
    isNewMaterial(
      knife.handleMaterial,
      owned.map((other) => other.handleMaterial),
    )
  )
    // "Titanium" reads as a word here; "FRN" and "G-10" keep their capitals.
    return `first in ${knife.handleMaterial
      .trim()
      .replace(/\b[A-Z][a-z]+\b/g, (word) => word.toLowerCase())}`
  return ''
}
