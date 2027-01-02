/**
 * Finds a knife on a plain, light photo background, so it can be shown trimmed
 * and lying flat, and reads the knife's own color. Works on raw RGBA pixels.
 * A sheath, a second view or a caption beside the knife is left out.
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
  /** One byte per pixel: 1 where the photo shows something beside the knife. */
  beside: Uint8Array
}

/** Corners darker than this mean a scene, not a product photo. */
const LIGHT_BACKGROUND = 222
/** Pixels darker than this belong to the knife and not to its soft shadow. */
const KNIFE_PIXEL = 212
/** A change this sharp is the edge of a blade too light for KNIFE_PIXEL. Soft
 * shadows and pale watermarks change more slowly. */
const KNIFE_EDGE = 16
/** An edge is measured over 1/360 of the photo, whatever its size. */
const EDGE_SHARE = 360
/** Gaps of about 1/120 of the photo do not split an object. */
const GAP_SHARE = 120
/** The knife has at least this share of the dark pixels of any other object. */
const SOLID_SHARE = 0.2
/** Sheaths are less than this much longer than wide, and knives are more. */
const SHEATH_SHAPE = 3
const KNIFE_SHAPE = 3.5
/** A knife has at least this share of the length of a sheath beside it. */
const NEARLY_AS_LONG = 0.75
/** How far past the longest part the middle of another part of the knife may
 * be, as shares of that part's length. */
const IN_LINE_ALONG = 0.5
const IN_LINE_ACROSS = 0.02
/** Only a shape this much longer than wide is turned to lie flat. */
const LONG_SHAPE = 2.4
const HUE_BINS = 24
/** What a marked pixel is. */
const EDGE = 1
export const DARK = 2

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

  const channelAt = (index: number, channel: number) =>
    Math.min(255, (pixels[index + channel] * 255) / background[channel])
  const lightness = new Float32Array(width * height)
  for (let pixel = 0; pixel < lightness.length; pixel += 1)
    lightness[pixel] = Math.min(
      channelAt(pixel * 4, 0),
      channelAt(pixel * 4, 1),
      channelAt(pixel * 4, 2),
    )
  const step = Math.max(1, Math.round(Math.max(width, height) / EDGE_SHARE))
  const change = (pixel: number, distance: number) =>
    Math.abs(lightness[pixel + distance] - lightness[pixel - distance])
  const isInside = (x: number, y: number) =>
    x >= step && y >= step && x < width - step && y < height - step
  const marks = new Uint8Array(width * height)
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      const pixel = y * width + x
      if (lightness[pixel] < KNIFE_PIXEL) marks[pixel] = DARK
      else if (
        isInside(x, y) &&
        (change(pixel, step) >= KNIFE_EDGE ||
          change(pixel, step * width) >= KNIFE_EDGE)
      )
        marks[pixel] = EDGE
    }

  const { objects, objectAt, besideOf } = findObjects(width, height, marks)
  // A thin line or a pale frame can be longer than the knife, but not as dark.
  const darkest = Math.max(0, ...objects.map(({ dark }) => dark))
  if (!darkest) return null
  const solid = objects.filter(({ dark }) => dark >= darkest * SOLID_SHARE)
  const longestOf = (candidates: readonly PhotoObject[]) =>
    candidates.reduce((best, object) =>
      object.length > best.length ? object : best,
    )
  let longest = longestOf(solid)
  const pixelsOf = (included: ReadonlySet<PhotoObject>) => {
    const points: Point[] = []
    for (let y = 0; y < height; y += 1)
      for (let x = 0; x < width; x += 1) {
        const object = objectAt(x, y)
        if (object && included.has(object) && marks[y * width + x])
          points.push([x, y])
      }
    return points
  }

  // A sheath, above all with a chain that touches it, can be the longer one.
  const shapeOf = (object: PhotoObject) => {
    const { box } = measureShape(pixelsOf(new Set([object])))
    return box.width / box.height
  }
  if (shapeOf(longest) < SHEATH_SHAPE) {
    const knives = solid.filter(
      (object) =>
        object.length >= longest.length * NEARLY_AS_LONG &&
        shapeOf(object) >= KNIFE_SHAPE,
    )
    if (knives.length) longest = longestOf(knives)
  }

  // The faint outline of a light blade can break into pieces or off the handle,
  // and an engraving is apart from it. They lie in line with the knife; a
  // sheath, a second view or a caption does not.
  const first = measureShape(pixelsOf(new Set([longest])))
  const { left, top, width: length, height: thickness } = first.box
  const turnFirst = turnBack(first.angle)
  const isInLine = (object: PhotoObject) => {
    const [x, y] = turnFirst(object.center)
    return (
      object.length < longest.length * 1.5 &&
      x > left - length * IN_LINE_ALONG &&
      x < left + length * (1 + IN_LINE_ALONG) &&
      y > top - length * IN_LINE_ACROSS &&
      y < top + thickness + length * IN_LINE_ACROSS
    )
  }
  const knife = new Set(
    objects.filter((object) => object === longest || isInLine(object)),
  )
  const points = pixelsOf(knife)
  // The table's shadow under a slanted knife has a level edge, unlike the knife.
  const isSlanted = Math.abs(Math.sin(2 * first.angle)) > 0.5
  const { angle, box } = measureShape(
    isSlanted
      ? points.filter(([x, y]) => {
          const pixel = y * width + x
          return marks[pixel] === DARK || change(pixel, step) >= KNIFE_EDGE / 2
        })
      : points,
  )

  let darkCount = 0
  const hues = Array.from({ length: HUE_BINS }, () => [0, 0, 0, 0])
  for (const [x, y] of points) {
    if (marks[y * width + x] !== DARK) continue
    const low = lightness[y * width + x]
    darkCount += 1
    const red = channelAt(at(x, y), 0)
    const green = channelAt(at(x, y), 1)
    const blue = channelAt(at(x, y), 2)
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
  if (darkCount < 40) return null

  const main = hues.reduce((best, bin) => (bin[0] > best[0] ? bin : best))
  return {
    background,
    angle,
    box,
    color:
      main[0] / darkCount > 4.5
        ? `rgb(${main
            .slice(1)
            .map((sum) => Math.round(sum / main[0]))
            .join(' ')})`
        : null,
    beside: besideOf(knife),
  }
}

/** Makes the background white and paints over what is beside the knife. */
export function clearBackground(
  pixels: Uint8ClampedArray,
  { background, beside }: Pick<PhotoCutout, 'background' | 'beside'>,
) {
  for (let index = 0; index < pixels.length; index += 4)
    for (let channel = 0; channel < 3; channel += 1)
      pixels[index + channel] = beside[index / 4]
        ? 255
        : (pixels[index + channel] * 255) / background[channel]
}

export type Point = [x: number, y: number]

/** Where points land when the photo is turned back by `angle`. */
function turnBack(angle: number) {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  return ([x, y]: Point): Point => [cos * x + sin * y, cos * y - sin * x]
}

/** The turn that lays a long shape flat, and its bounds after that turn. */
export function measureShape(
  points: readonly Point[],
): Pick<PhotoCutout, 'angle' | 'box'> {
  // The shape's long axis, from the spread of its pixels.
  const count = points.length
  const meanX = points.reduce((sum, [x]) => sum + x, 0) / count
  const meanY = points.reduce((sum, [, y]) => sum + y, 0) / count
  let spreadX = 0
  let spreadY = 0
  let spreadXY = 0
  for (const [x, y] of points) {
    spreadX += (x - meanX) ** 2
    spreadY += (y - meanY) ** 2
    spreadXY += (x - meanX) * (y - meanY)
  }
  const middle = (spreadX + spreadY) / 2
  const offset = Math.hypot((spreadX - spreadY) / 2, spreadXY)
  const isLong =
    middle + offset > LONG_SHAPE ** 2 * Math.max(1, middle - offset)
  const angle = isLong ? Math.atan2(2 * spreadXY, spreadX - spreadY) / 2 : 0

  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  const turn = turnBack(angle)
  for (const point of points) {
    const [x, y] = turn(point)
    if (x < left) left = x
    if (x > right) right = x
    if (y < top) top = y
    if (y > bottom) bottom = y
  }
  return {
    angle,
    box: { left, top, width: right - left + 1, height: bottom - top + 1 },
  }
}

/** Something in the photo with clear background around it. */
type PhotoObject = { center: Point; length: number; dark: number }

/**
 * Groups the marked pixels into objects. Works on small squares instead of
 * pixels, so a thin gap does not split one.
 */
export function findObjects(width: number, height: number, marks: Uint8Array) {
  const size = Math.max(1, Math.round(Math.max(width, height) / GAP_SHARE))
  const columns = Math.ceil(width / size)
  const rows = Math.ceil(height / size)
  const squareAt = (x: number, y: number) =>
    Math.floor(y / size) * columns + Math.floor(x / size)
  const marked = new Uint8Array(columns * rows)
  const dark = new Uint32Array(columns * rows)
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      const mark = marks[y * width + x]
      if (!mark) continue
      marked[squareAt(x, y)] = 1
      if (mark === DARK) dark[squareAt(x, y)] += 1
    }

  const around = (square: number) => {
    const column = square % columns
    const row = Math.floor(square / columns)
    const squares: number[] = []
    for (let y = Math.max(0, row - 1); y <= Math.min(rows - 1, row + 1); y += 1)
      for (
        let x = Math.max(0, column - 1);
        x <= Math.min(columns - 1, column + 1);
        x += 1
      )
        squares.push(y * columns + x)
    return squares
  }

  const owners = Array.from<PhotoObject | undefined>({
    length: marked.length,
  })
  const objects: PhotoObject[] = []
  for (let start = 0; start < marked.length; start += 1) {
    if (!marked[start] || owners[start]) continue
    const object: PhotoObject = { center: [0, 0], length: 0, dark: 0 }
    objects.push(object)
    owners[start] = object
    const squares = [start]
    let left = columns
    let right = 0
    let top = rows
    let bottom = 0
    // The list grows while it is read, until every neighbor is in it.
    for (const square of squares) {
      const column = square % columns
      const row = Math.floor(square / columns)
      object.dark += dark[square]
      left = Math.min(left, column)
      right = Math.max(right, column + 1)
      top = Math.min(top, row)
      bottom = Math.max(bottom, row + 1)
      for (const next of around(square))
        if (marked[next] && !owners[next]) {
          owners[next] = object
          squares.push(next)
        }
    }
    object.center = [((left + right) / 2) * size, ((top + bottom) / 2) * size]
    object.length = Math.hypot(right - left, bottom - top) * size
  }

  return {
    objects,
    objectAt: (x: number, y: number) => owners[squareAt(x, y)],
    /** The pixels of all other objects, with the blurred rim around them. */
    besideOf: (own: ReadonlySet<PhotoObject>) => {
      const isOther = owners.map((object) => object && !own.has(object))
      const beside = new Uint8Array(width * height)
      for (let square = 0; square < owners.length; square += 1) {
        const owner = owners[square]
        if (owner ? own.has(owner) : !around(square).some((at) => isOther[at]))
          continue
        const left = (square % columns) * size
        const top = Math.floor(square / columns) * size
        for (let y = top; y < Math.min(height, top + size); y += 1)
          beside.fill(
            1,
            y * width + left,
            y * width + Math.min(width, left + size),
          )
      }
      return beside
    },
  }
}
