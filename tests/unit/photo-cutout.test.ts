import { describe, expect, it } from 'vitest'
import { findPhotoCutout } from '@/lib/photo-cutout'

const SIZE = 120

/** A photo with a bar of `length` x `thickness`, turned by `degrees`. */
function photo({
  background = [250, 250, 250],
  color = [40, 90, 160],
  length = 90,
  thickness = 14,
  degrees = 0,
}) {
  const pixels = new Uint8ClampedArray(SIZE * SIZE * 4)
  const angle = (degrees * Math.PI) / 180
  for (let y = 0; y < SIZE; y += 1)
    for (let x = 0; x < SIZE; x += 1) {
      const dx = x - SIZE / 2
      const dy = y - SIZE / 2
      const along = dx * Math.cos(angle) + dy * Math.sin(angle)
      const across = dy * Math.cos(angle) - dx * Math.sin(angle)
      const inside =
        Math.abs(along) <= length / 2 && Math.abs(across) <= thickness / 2
      pixels.set([...(inside ? color : background), 255], (y * SIZE + x) * 4)
    }
  return pixels
}

describe('findPhotoCutout', () => {
  it('turns a slanted knife flat and trims it', () => {
    const found = findPhotoCutout(photo({ degrees: 50 }), SIZE, SIZE)!
    expect((found.angle * 180) / Math.PI).toBeCloseTo(50, 0)
    expect(Math.abs(found.box.width - 91)).toBeLessThan(3)
    expect(Math.abs(found.box.height - 15)).toBeLessThan(3)
  })

  it('leaves a compact shape as it is', () => {
    const found = findPhotoCutout(
      photo({ length: 60, thickness: 40, degrees: 30 }),
      SIZE,
      SIZE,
    )
    expect(found?.angle).toBe(0)
  })

  it('reads the color of the knife, and none from black or steel', () => {
    const color = (value: number[]) =>
      findPhotoCutout(photo({ color: value }), SIZE, SIZE)?.color
    expect(color([40, 90, 160])).toMatch(/^rgb\((39|4\d) 9\d 16\d\)$/)
    expect(color([35, 36, 38])).toBeNull()
    expect(color([150, 152, 155])).toBeNull()
  })

  it('skips scenes and empty photos', () => {
    expect(
      findPhotoCutout(photo({ background: [120, 100, 80] }), SIZE, SIZE),
    ).toBeNull()
    expect(
      findPhotoCutout(photo({ color: [250, 250, 250] }), SIZE, SIZE),
    ).toBeNull()
  })
})
