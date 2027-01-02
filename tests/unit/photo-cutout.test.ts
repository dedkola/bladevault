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

  /** Draws a filled box into a photo. */
  const draw = (
    pixels: Uint8ClampedArray,
    [left, top, width, height]: number[],
    color: number[],
  ) => {
    for (let y = top; y < top + height; y += 1)
      for (let x = left; x < left + width; x += 1)
        pixels.set(color, (y * SIZE + x) * 4)
    return pixels
  }

  it('keeps the whole of a blade almost as light as the background', () => {
    // A dark handle on the right, and a polished blade on the left.
    const pixels = draw(
      photo({ length: 0, thickness: 0 }),
      [60, 53, 45, 14],
      [40, 42, 45],
    )
    draw(pixels, [10, 53, 50, 14], [226, 228, 230])
    const found = findPhotoCutout(pixels, SIZE, SIZE)!
    expect(Math.abs(found.box.left - 10)).toBeLessThan(3)
    expect(Math.abs(found.box.width - 95)).toBeLessThan(4)
  })

  it('leaves out a soft shadow', () => {
    const pixels = photo({})
    for (let row = 0; row < 30; row += 1)
      draw(pixels, [20, 75 + row, 80, 1], Array(3).fill(220 + row))
    const found = findPhotoCutout(pixels, SIZE, SIZE)!
    expect(found.box.height).toBeLessThan(25)
  })

  it('trims to the knife when a sheath or a caption is beside it', () => {
    const sheath = [30, 85, 60, 28]
    const pixels = draw(
      photo({ length: 100, color: [40, 90, 160] }),
      sheath,
      [200, 40, 30],
    )
    const found = findPhotoCutout(pixels, SIZE, SIZE)!
    expect(Math.abs(found.box.width - 101)).toBeLessThan(4)
    expect(Math.abs(found.box.height - 15)).toBeLessThan(4)
    expect(found.color).toMatch(/^rgb\((39|4\d) 9\d 16\d\)$/)
    // The sheath is marked to be painted over, and the knife is not.
    expect(found.beside[100 * SIZE + 60]).toBe(1)
    expect(found.beside[60 * SIZE + 60]).toBe(0)
  })

  it('takes the knife and not a longer sheath with its chain', () => {
    const pixels = draw(
      photo({ length: 90, thickness: 12 }),
      [6, 80, 104, 38],
      [40, 42, 45],
    )
    const found = findPhotoCutout(pixels, SIZE, SIZE)!
    expect(Math.abs(found.box.width - 91)).toBeLessThan(4)
    expect(Math.abs(found.box.height - 13)).toBeLessThan(4)
    expect(found.beside[100 * SIZE + 60]).toBe(1)
    expect(found.beside[60 * SIZE + 60]).toBe(0)
  })

  it('takes the longest of the slender objects beside a sheath', () => {
    const pixels = draw(
      photo({ length: 96, thickness: 12 }),
      [6, 80, 104, 38],
      [40, 42, 45],
    )
    // A pen above the knife, which is found before it.
    draw(pixels, [16, 20, 88, 12], [40, 42, 45])
    const found = findPhotoCutout(pixels, SIZE, SIZE)!
    expect(Math.abs(found.box.width - 97)).toBeLessThan(4)
    expect(found.beside[26 * SIZE + 60]).toBe(1)
    expect(found.beside[60 * SIZE + 60]).toBe(0)
  })

  it('does not take a longer, thin line for the knife', () => {
    const pixels = draw(
      photo({ length: 70, thickness: 14 }),
      [8, 100, 104, 1],
      [60, 60, 60],
    )
    const found = findPhotoCutout(pixels, SIZE, SIZE)!
    expect(Math.abs(found.box.width - 71)).toBeLessThan(4)
    expect(found.beside[60 * SIZE + 60]).toBe(0)
  })

  it('leaves out the level shadow under the tip of a slanted knife', () => {
    const plain = findPhotoCutout(photo({ degrees: -35 }), SIZE, SIZE)!
    const pixels = photo({ degrees: -35 })
    // Like in product photos, it is level and fades out to both sides.
    for (let y = 86; y < 89; y += 1)
      for (let x = 4; x < 84; x += 1)
        if (pixels[(y * SIZE + x) * 4] === 250)
          draw(
            pixels,
            [x, y, 1, 1],
            Array(3).fill(222 + Math.round(Math.abs(x - 44) * 0.7)),
          )
    const found = findPhotoCutout(pixels, SIZE, SIZE)!
    expect(found.box.height - plain.box.height).toBeLessThan(4)
  })

  it('keeps parts in line with the knife, like a blade apart from it', () => {
    const pixels = draw(
      photo({ length: 0, thickness: 0 }),
      [50, 53, 60, 14],
      [40, 42, 45],
    )
    draw(pixels, [8, 55, 34, 10], [60, 62, 65])
    const found = findPhotoCutout(pixels, SIZE, SIZE)!
    expect(Math.abs(found.box.left - 8)).toBeLessThan(3)
    expect(found.beside.some(Boolean)).toBe(false)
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
