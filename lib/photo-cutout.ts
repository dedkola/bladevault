/**
 * Finds a knife on a plain, light photo background, so it can be shown trimmed
 * and lying flat, and reads the knife's own color. Works on raw RGBA pixels.
 */
export type PhotoCutout = {
  /** Average background color; dividing by it turns the background white. */
  background: [number, number, number]
  /** Radians to turn the photo back by, so the knife lies flat. */
  angle: number
  /** The knife's bounds after that turn around the photo's top left corner. */
  box: { left: number; top: number; width: number; height: number }
  /** The knife's main color, or null for black and steel knives. */
  color: string | null
}

/** Corners darker than this mean a scene, not a product photo. */
const LIGHT_BACKGROUND = 222
/** Pixels darker than this belong to the knife and not to its soft shadow. */
const KNIFE_PIXEL = 212
/** Only a shape this much longer than wide is turned to lie flat. */
const LONG_SHAPE = 2.4
const HUE_BINS = 24

export function findPhotoCutout(
  pixels: ArrayLike<number>,
  width: number,
  height: number,
): PhotoCutout | null {
  if (width < 16 || height < 16) return null
  const at = (x: number, y: number) => (y * width + x) * 4
  const corners = [
    at(3, 3),
    at(width - 4, 3),
    at(3, height - 4),
    at(width - 4, height - 4),
  ]
  if (
    corners.some((index) =>
      [0, 1, 2].some((channel) => pixels[index + channel] < LIGHT_BACKGROUND),
    )
  )
    return null
  const background = [0, 1, 2].map(
    (channel) =>
      corners.reduce((sum, index) => sum + pixels[index + channel], 0) / 4,
  ) as [number, number, number]

  const xs: number[] = []
  const ys: number[] = []
  let sumX = 0
  let sumY = 0
  const hues = Array.from({ length: HUE_BINS }, () => [0, 0, 0, 0])
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      const index = at(x, y)
      const red = Math.min(255, (pixels[index] * 255) / background[0])
      const green = Math.min(255, (pixels[index + 1] * 255) / background[1])
      const blue = Math.min(255, (pixels[index + 2] * 255) / background[2])
      const low = Math.min(red, green, blue)
      if (low >= KNIFE_PIXEL) continue
      xs.push(x)
      ys.push(y)
      sumX += x
      sumY += y
      const high = Math.max(red, green, blue)
      const chroma = high - low
      if (chroma <= 24) continue
      const hue =
        high === red
          ? ((green - blue) / chroma + 6) % 6
          : high === green
            ? (blue - red) / chroma + 2
            : (red - green) / chroma + 4
      const bin = hues[Math.floor((hue * HUE_BINS) / 6) % HUE_BINS]
      bin[0] += chroma
      bin[1] += red * chroma
      bin[2] += green * chroma
      bin[3] += blue * chroma
    }
  const count = xs.length
  if (count < 40) return null

  // The shape's long axis, from the spread of its pixels.
  const meanX = sumX / count
  const meanY = sumY / count
  let spreadX = 0
  let spreadY = 0
  let spreadXY = 0
  for (let index = 0; index < count; index += 1) {
    const dx = xs[index] - meanX
    const dy = ys[index] - meanY
    spreadX += dx * dx
    spreadY += dy * dy
    spreadXY += dx * dy
  }
  const middle = (spreadX + spreadY) / 2
  const offset = Math.hypot((spreadX - spreadY) / 2, spreadXY)
  const isLong =
    middle + offset > LONG_SHAPE ** 2 * Math.max(1, middle - offset)
  const angle = isLong ? Math.atan2(2 * spreadXY, spreadX - spreadY) / 2 : 0

  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (let index = 0; index < count; index += 1) {
    const x = cos * xs[index] + sin * ys[index]
    const y = cos * ys[index] - sin * xs[index]
    if (x < left) left = x
    if (x > right) right = x
    if (y < top) top = y
    if (y > bottom) bottom = y
  }

  const main = hues.reduce((best, bin) => (bin[0] > best[0] ? bin : best))
  return {
    background,
    angle,
    box: { left, top, width: right - left + 1, height: bottom - top + 1 },
    color:
      main[0] / count > 4.5
        ? `rgb(${main
            .slice(1)
            .map((sum) => Math.round(sum / main[0]))
            .join(' ')})`
        : null,
  }
}
