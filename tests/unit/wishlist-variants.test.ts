import { describe, expect, it } from 'vitest'
import type { Knife } from '@/lib/data'
import {
  knifeSpecLine,
  ownedByModel,
  ownedVersions,
  versionNovelty,
} from '@/lib/wishlist-variants'
import { createKnife } from '@/tests/fixtures/knife'

function version(
  id: string,
  bladeMaterial: string,
  handleMaterial = 'Titanium',
  overrides: Partial<Knife> = {},
): Knife {
  return createKnife({
    id,
    name: 'Raccoon',
    brand: 'Vosteed',
    handleMaterial,
    ...overrides,
    specs: {
      ...createKnife().specs,
      modelNumber: id,
      bladeMaterial,
      bladeCoating: 'Stonewash',
      ...overrides.specs,
    },
  })
}

describe('wishlist versions of a model', () => {
  it('names a version by its specs, without scraped sentences', () => {
    expect(knifeSpecLine(version('A4502', '154CM'))).toBe(
      'A4502 · 154CM · Titanium · Stonewash',
    )
    expect(knifeSpecLine(version('A4502', '154CM'), { finish: false })).toBe(
      'A4502 · 154CM · Titanium',
    )
    expect(
      knifeSpecLine(
        version(
          ' ',
          'AR-RPM9 Blade Hardness HRC 59–61 Blade Style Clip Point',
          'G-10',
        ),
      ),
    ).toBe('G-10 · Stonewash')
  })

  it('lists the versions in the collection, not planned or sold ones', () => {
    const wanted = version('wanted', 'S35VN', 'Titanium', {
      wishlistOnly: true,
    })
    const owned = ownedByModel([
      wanted,
      version('owned', '154CM'),
      version('planned', 'M390', 'Titanium', { wishlistOnly: true }),
      version('sold', 'D2', 'Titanium', { sold: true }),
      version('other', 'D2', 'Titanium', { name: 'Corgi' }),
    ])
    expect(ownedVersions(wanted, owned).map(({ id }) => id)).toEqual(['owned'])
    // A knife that still counts as owned is not its own other version.
    const self = version('self', '154CM')
    expect(ownedVersions(self, ownedByModel([self]))).toEqual([])
  })

  it('says what a version adds: its steel, else its handle', () => {
    const owned = [version('one', '154CM'), version('two', 'CPM-S30V')]
    const adds = (steel: string, handle?: string) =>
      versionNovelty(version('new', steel, handle), owned)
    expect(adds('S35VN')).toBe('first in S35VN')
    expect(adds('S30V', 'Fat Carbon')).toBe('first in fat carbon')
    expect(adds('154CM', 'G-10')).toBe('first in G-10')
    expect(adds('154CM')).toBe('')
    // "Titanium / Aluminum" may be the same handle under a longer name.
    expect(adds('154CM', 'Titanium / Aluminum')).toBe('')
    expect(adds('', '')).toBe('')
    expect(versionNovelty(version('new', 'S35VN'), [])).toBe('')
  })

  it('claims nothing new next to a version saved without the material', () => {
    const owned = [version('one', '154CM'), version('two', '', '')]
    expect(versionNovelty(version('new', 'S35VN', 'FRN'), owned)).toBe('')
  })
})
