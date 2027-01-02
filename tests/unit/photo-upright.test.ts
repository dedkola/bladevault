import { describe, expect, it } from 'vitest'
import { clearBackground, findPhotoCutout } from '@/lib/photo-cutout'
import { findSceneKnife } from '@/lib/photo-scene'
import { standKnifeUp } from '@/lib/photo-upright'

const SIZE = 240
type Color = [number, number, number]
const WHITE: Color = [250, 250, 250]
const STONE: Color = [60, 62, 64]
const HANDLE: Color = [40, 90, 60]
const BLADE: Color = [150, 152, 155]
/** A polished blade, almost as light as the background. */
const LIGHT_BLADE: Color = [232, 232, 232]
const BLADE_WIDTH = 29
const HANDLE_WIDTH = 33

type Scene = {
  background?: Color
  /** A polished blade: only its spine is darker, and its edge is blurred. */
  isPolished?: boolean
  /** Where the tip points, clockwise from the right. */
  degrees?: number
  /** How far below the middle the far edge of the table is; none by default. */
  table?: number
}

/**
 * A photo of a knife 180 long: a pointed blade of 80, then a wider handle with
 * screws. With a table, the knife's shadow starts at the table's level edge and
 * fades out below it.
 */
function photo({
  background = WHITE,
  isPolished = false,
  degrees = 180,
  table,
}: Scene = {}) {
  const pixels = new Uint8ClampedArray(SIZE * SIZE * 4)
  const angle = (degrees * Math.PI) / 180
  for (let y = 0; y < SIZE; y += 1)
    for (let x = 0; x < SIZE; x += 1) {
      const dx = x - SIZE / 2
      const dy = y - SIZE / 2
      // Counted from the tip, and across the knife.
      const along = 90 - dx * Math.cos(angle) - dy * Math.sin(angle)
      const side = dy * Math.cos(angle) - dx * Math.sin(angle)
      const across = Math.abs(side)
      let color = background
      if (table !== undefined && dy >= table && Math.abs(dx) < 84) {
        const depth = dy - table
        const shade = depth < 3 ? 180 : Math.min(250, 205 + depth * 1.5)
        color = [shade, shade, shade]
      }
      if (along >= 0 && along < 80 && across <= Math.min(14, along * 0.45))
        color = isPolished && side < 7 ? LIGHT_BLADE : BLADE
      if (along >= 80 && along <= 180 && across <= 16)
        color = along % 20 < 4 && across < 3 ? [200, 200, 200] : HANDLE
      pixels.set([...color, 255], (y * SIZE + x) * 4)
    }
  return isPolished ? blur(pixels) : pixels
}

function blur(pixels: Uint8ClampedArray) {
  const result = pixels.slice()
  const reach = [-2, -1, 0, 1, 2]
  for (let y = 2; y < SIZE - 2; y += 1)
    for (let x = 2; x < SIZE - 2; x += 1)
      for (let channel = 0; channel < 3; channel += 1) {
        let sum = 0
        for (const down of reach)
          for (const right of reach)
            sum += pixels[((y + down) * SIZE + x + right) * 4 + channel]
        result[(y * SIZE + x) * 4 + channel] = sum / 25
      }
  return result
}

function stand(scene: Scene) {
  const pixels = photo(scene)
  const found = findPhotoCutout(pixels, SIZE, SIZE)!
  clearBackground(pixels, found)
  const knife = standKnifeUp(pixels, SIZE, SIZE, found)!
  const at = (x: number, y: number) => (y * knife.width + x) * 4
  return {
    ...knife,
    middle: Math.round(knife.width / 2),
    colorAt: (x: number, y: number) =>
      Array.from(knife.pixels.slice(at(x, y), at(x, y) + 3)),
    alphaAt: (x: number, y: number) => knife.pixels[at(x, y) + 3],
    /** How many pixels of a row belong to the knife. */
    widthAt: (share: number) => {
      const y = Math.round(knife.height * share)
      let count = 0
      for (let x = 0; x < knife.width; x += 1)
        if (knife.pixels[at(x, y) + 3] > 127) count += 1
      return count
    },
  }
}

const expectColor = (color: number[], expected: Color) =>
  color.forEach((value, channel) =>
    // The background is made white, which lightens the knife a little.
    expect(Math.abs(value - expected[channel])).toBeLessThan(12),
  )

describe('standKnifeUp', () => {
  it.each([180, 0, 150, 35, -40, 90, -90])(
    'puts the tip up when it points to %i degrees',
    (degrees) => {
      const knife = stand({ degrees })
      expect(knife.height).toBeGreaterThan(180)
      expect(knife.height).toBeLessThan(200)
      expect(knife.width).toBeLessThan(54)
      expectColor(knife.colorAt(knife.middle, 50), BLADE)
      expectColor(knife.colorAt(knife.middle + 8, 150), HANDLE)
      expect(knife.widthAt(0.1)).toBeLessThan(knife.widthAt(0.8))
    },
  )

  it('leaves nothing around the knife', () => {
    const knife = stand({ degrees: 150 })
    for (const x of [0, knife.width - 1])
      for (const y of [0, 20, knife.height - 1])
        expect(knife.alphaAt(x, y)).toBe(0)
    expect(knife.alphaAt(knife.middle, 100)).toBe(255)
  })

  it.each([180, 0])(
    'keeps the whole of a blade as light as the background, pointing to %i degrees',
    (degrees) => {
      const knife = stand({ degrees, isPolished: true })
      expect(Math.abs(knife.widthAt(0.35) - BLADE_WIDTH)).toBeLessThan(7)
    },
  )

  it.each([175, 185, 5, -5])(
    'cuts off the edge of the table under a knife pointing to %i degrees',
    (degrees) => {
      const knife = stand({ degrees, table: 24 })
      // The wall between the knife and the table is gone with the table.
      // The cut is up to two pixels outside the knife on each side.
      expect(Math.abs(knife.widthAt(0.35) - BLADE_WIDTH)).toBeLessThan(7)
      expect(Math.abs(knife.widthAt(0.8) - HANDLE_WIDTH)).toBeLessThan(7)
    },
  )

  it('leaves a compact shape as it is', () => {
    const box = { left: 10, top: 10, width: 90, height: 60 }
    expect(standKnifeUp(photo(), SIZE, SIZE, { angle: 0, box })).toBeNull()
  })
})

describe('findSceneKnife', () => {
  it.each([125, -55, 180])(
    'turns a photo with a dark background whose knife points to %i degrees',
    (degrees) => {
      const pixels = photo({ background: STONE, degrees })
      const found = findSceneKnife(pixels, SIZE, SIZE)!
      // Straight up is -90 degrees.
      const off = degrees + (found.turn * 180) / Math.PI + 90
      expect(Math.abs(((off + 900) % 360) - 180)).toBeLessThan(3)
      expect(Math.abs(found.centerX - SIZE / 2)).toBeLessThan(8)
      expect(Math.abs(found.centerY - SIZE / 2)).toBeLessThan(8)
      expect(found.length).toBeGreaterThan(160)
      expect(found.background).toBe('rgb(60 62 64)')
    },
  )

  it('leaves a photo alone when the surroundings are not plain', () => {
    const pixels = photo({ background: STONE, degrees: 125 })
    for (let y = 0; y < SIZE; y += 1)
      for (let x = 0; x < 60; x += 1)
        pixels.set([200, 150, 90, 255], (y * SIZE + x) * 4)
    expect(findSceneKnife(pixels, SIZE, SIZE)).toBeNull()
  })

  it('leaves a photo without a knife alone', () => {
    const pixels = new Uint8ClampedArray(SIZE * SIZE * 4).fill(70)
    expect(findSceneKnife(pixels, SIZE, SIZE)).toBeNull()
  })
})
