import type { PhotoCutout } from '@/lib/photo-cutout'

/** A knife standing on its handle, tip up, with nothing around it. */
export type UprightKnife = {
  /** RGBA; transparent outside the knife. */
  pixels: Uint8ClampedArray<ArrayBuffer>
  width: number
  height: number
}

/** Shapes less long than this have no clear direction to stand in. */
const MIN_RATIO = 2
/** Too few pixels to follow an outline. */
const MIN_LENGTH = 60
/** Room around the knife, so its own edge is inside the picture. */
const MARGIN = 6
/** Anything darker is the knife, never its shadow. */
const SURELY_KNIFE = 115
/** As light as the background, which is 255 by now. */
const BACKGROUND = 246
/** A wall behind the table: this light, and for this many pixels. */
const WALL = 251
const WALL_WIDTH = 6
/** How light an evenly light part of a blade is. Shadows under a knife are
 * darker, and pale artwork behind it is lighter. */
const LIGHT_BLADE = [208, 242]
/** A knife standing steeper than this in the photo does not lie on a table. */
const MAX_TABLE_SLOPE = 1.2
/** How much darker the photo gets at a clear edge, and at a faint one. */
const CLEAR_EDGE = 14
const FAINT_EDGE = 5
/** Blades bulge outwards over this share of the knife, from the tip down. */
const BLADE_SHARE = 0.28

/**
 * The knife as rows across it, from the tip to the end of the handle. The side
 * it lay on in the photo is on the left.
 */
type Rows = {
  /** RGB. */
  colors: Uint8ClampedArray
  /** The darkest channel, or 255 outside the photo. */
  light: (x: number, y: number) => number
  width: number
  height: number
  /** How far a line that is level in the photo moves to the right per row. */
  levelSlope: number
}

/**
 * Stands the knife found by `findPhotoCutout` upright and cuts it out. Takes
 * the photo after `clearBackground`. Null when it is not long enough to stand.
 */
export function standKnifeUp(
  pixels: ArrayLike<number>,
  width: number,
  height: number,
  { angle, box }: Pick<PhotoCutout, 'angle' | 'box'>,
): UprightKnife | null {
  if (box.width < box.height * MIN_RATIO || box.width < MIN_LENGTH) return null
  const read = (isTipRight: boolean) =>
    readRows(pixels, width, height, { angle, box }, isTipRight)
  let rows = read(false)
  const isTipRight = !isTipFirst(rows)
  if (isTipRight) rows = read(true)

  const { left, right } = findOutline(rows)
  const size = rows.width * rows.height
  const result = new Uint8ClampedArray(size * 4)
  for (let y = 0; y < rows.height; y += 1) {
    if (left[y] < 0) continue
    for (let x = 0; x < rows.width; x += 1) {
      const cover =
        Math.min(1, Math.max(0, x - left[y] + 0.5)) *
        Math.min(1, Math.max(0, right[y] - x + 0.5))
      if (!cover) continue
      // Turned the other way, the side it lay on ends up on the right.
      const to = (y * rows.width + (isTipRight ? rows.width - 1 - x : x)) * 4
      const from = (y * rows.width + x) * 3
      for (let channel = 0; channel < 3; channel += 1)
        result[to + channel] = rows.colors[from + channel]
      result[to + 3] = cover * 255
    }
  }
  return { pixels: result, width: rows.width, height: rows.height }
}

function readRows(
  pixels: ArrayLike<number>,
  photoWidth: number,
  photoHeight: number,
  { angle, box }: Pick<PhotoCutout, 'angle' | 'box'>,
  isTipRight: boolean,
): Rows {
  const width = Math.ceil(box.height) + MARGIN * 2
  const height = Math.ceil(box.width) + MARGIN * 2
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const colors = new Uint8ClampedArray(width * height * 3).fill(255)
  const darkest = new Uint8ClampedArray(width * height).fill(255)
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      const along = isTipRight
        ? box.left + box.width + MARGIN - 1 - y
        : box.left - MARGIN + y
      const across = box.top + box.height + MARGIN - 1 - x
      const photoX = cos * along - sin * across
      const photoY = sin * along + cos * across
      const column = Math.floor(photoX)
      const row = Math.floor(photoY)
      if (
        column < 0 ||
        row < 0 ||
        column >= photoWidth - 1 ||
        row >= photoHeight - 1
      )
        continue
      const partX = photoX - column
      const partY = photoY - row
      const at = (row * photoWidth + column) * 4
      const below = at + photoWidth * 4
      const to = y * width + x
      for (let channel = 0; channel < 3; channel += 1)
        colors[to * 3 + channel] =
          (pixels[at + channel] * (1 - partX) +
            pixels[at + 4 + channel] * partX) *
            (1 - partY) +
          (pixels[below + channel] * (1 - partX) +
            pixels[below + 4 + channel] * partX) *
            partY
      darkest[to] = Math.min(
        colors[to * 3],
        colors[to * 3 + 1],
        colors[to * 3 + 2],
      )
    }
  return {
    colors,
    light: (x, y) =>
      x < 0 || y < 0 || x >= width || y >= height
        ? 255
        : darkest[y * width + x],
    width,
    height,
    levelSlope: Math.tan(angle) * (isTipRight ? -1 : 1),
  }
}

/** What one end of the knife looks like, from its very end to the middle. */
type KnifeEnd = { taper: number; texture: number; lightness: number }

/**
 * Whether the first rows are the tip. A blade narrows to its end and is smooth
 * and mostly light; a handle ends blunt, with screws and a texture.
 */
export function isTipFirst(rows: Pick<Rows, 'light' | 'width' | 'height'>) {
  const first = readEnd(rows, false)
  const last = readEnd(rows, true)
  return (
    (first.lightness - last.lightness) / 255 +
      (last.texture - first.texture) / (first.texture + last.texture + 1) +
      1.2 * (last.taper - first.taper) >
    0
  )
}

function readEnd(
  { light, width, height }: Pick<Rows, 'light' | 'width' | 'height'>,
  isLast: boolean,
): KnifeEnd {
  const length = Math.floor(height * 0.4)
  const veryEnd = height * 0.125
  const outermost = height * 0.025
  let widest = 1
  let endWidths = 0
  let endRows = 0
  let texture = 0
  let lightness = 0
  let count = 0
  for (let step = 0; step < length; step += 1) {
    const y = isLast ? height - 1 - step : step
    let from = -1
    let to = -1
    for (let x = 0; x < width; x += 1)
      if (light(x, y) < 225) {
        if (from < 0) from = x
        to = x
      }
    const across = from < 0 ? 0 : to - from + 1
    widest = Math.max(widest, across)
    if (step < veryEnd) {
      endWidths += across
      endRows += 1
    }
    if (from < 0 || step < outermost) continue
    const inset = Math.max(2, Math.round(across * 0.15))
    for (let x = from + inset; x <= to - inset; x += 1) {
      lightness += light(x, y)
      texture +=
        Math.abs(light(x + 1, y) - light(x - 1, y)) +
        Math.abs(light(x, y + 1) - light(x, y - 1))
      count += 1
    }
  }
  return {
    taper: endWidths / Math.max(1, endRows) / widest,
    texture: texture / Math.max(1, count),
    lightness: lightness / Math.max(1, count),
  }
}

/** Where the knife starts and ends in each row; -1 in rows without it. */
type Outline = { left: number[]; right: number[] }

function findOutline(rows: Rows): Outline {
  const { light, height } = rows
  const table = findTable(rows)
  const left = findSide(rows, 1, table)
  const right = findSide(rows, -1, null)

  // A soft shadow past the ends of the knife has no clear edge at all.
  const isSolid = (y: number) => {
    for (let x = 3; x < rows.width - 3; x += 1)
      if (
        light(x, y) < SURELY_KNIFE ||
        Math.abs(light(x - 1, y) - light(x + 1, y)) >= CLEAR_EDGE
      )
        return true
    return false
  }
  let top = 0
  let bottom = height - 1
  while (top < bottom && ![0, 2, 4].every((step) => isSolid(top + step)))
    top += 1
  while (bottom > top && ![0, 2, 4].every((step) => isSolid(bottom - step)))
    bottom -= 1
  for (let y = 0; y < height; y += 1)
    if (y < top || y > bottom || right[y] <= left[y]) left[y] = right[y] = -1

  // A light blade fades into the background near its tip.
  const bladeEnd = Math.round(height * BLADE_SHARE)
  fillDents(left, -1, top, bladeEnd)
  fillDents(right, 1, top, bladeEnd)
  return { left, right }
}

function isEdge(
  light: Rows['light'],
  x: number,
  y: number,
  inwards: 1 | -1,
  change: number,
) {
  return (
    light(x, y) < SURELY_KNIFE ||
    light(x - inwards, y) - light(x + inwards, y) >= change ||
    light(x - 2 * inwards, y) - light(x + 2 * inwards, y) >= change * 1.8
  )
}

/** One side of the knife in every row, looking inwards from the outside. */
function findSide(
  { light, width, height }: Rows,
  inwards: 1 | -1,
  table: ((y: number) => number) | null,
) {
  const firstEdge = (y: number, change: number) => {
    let x = inwards > 0 ? 3 : width - 4
    const line = table ? Math.round(table(y)) + 3 : x
    if (table && line > x) {
      x = Math.min(width - 4, line)
      // Out of the table's dark edge to the wall behind it, unless the knife
      // itself is here.
      let wall = x
      for (
        let step = 0;
        step < 14 &&
        wall < width - 5 &&
        light(wall, y) < BACKGROUND &&
        light(wall + 1, y) >= light(wall, y) - 1;
        step += 1
      )
        wall += 1
      if (light(wall, y) >= 240) x = wall
      else if (light(x, y) < 175) return x
    }
    for (; x >= 3 && x < width - 3; x += inwards)
      if (isEdge(light, x, y, inwards, change)) return x
    return -1
  }
  const clear = Array.from({ length: height }, (_, y) =>
    firstEdge(y, CLEAR_EDGE),
  )
  // A part of a blade can be nearly as light as the background. It is evenly
  // light, unlike a shadow, which fades.
  const hasFlatPart = (y: number, from: number, to: number) => {
    let run = 0
    for (let x = from; (to - x) * inwards > 0; x += inwards) {
      const isFlat =
        light(x, y) >= LIGHT_BLADE[0] &&
        light(x, y) <= LIGHT_BLADE[1] &&
        Math.abs(light(x + 2 * inwards, y) - light(x, y)) <= 1.5
      run = isFlat ? run + 1 : 0
      if (run >= 6) return true
    }
    return false
  }
  for (let y = 0; y < height; y += 1) {
    const faint = firstEdge(y, FAINT_EDGE)
    const edge = clear[y] < 0 ? (inwards > 0 ? width : 0) : clear[y]
    if (faint >= 0 && hasFlatPart(y, faint, edge)) clear[y] = faint
  }
  const near = Math.max(2, Math.round(height * 0.014))
  const smoothed = clear.map((edge, y) => {
    const usual = median(clear, y, near)
    if (usual < 0) return firstEdge(y, FAINT_EDGE)
    const inside = edge < 0 ? Infinity : (edge - usual) * inwards
    if (inside > 7) {
      // The edge was too faint here, and something inside the knife was found.
      const faint = firstEdge(y, FAINT_EDGE)
      return faint >= 0 && Math.abs(faint - usual) <= 10 ? faint : usual
    }
    // A speck beside the knife.
    return inside < -7 && Math.abs(median(clear, y, 3) - edge) > 5
      ? usual
      : edge
  })
  return smoothed.map((_, y) => median(smoothed, y, 3))
}

/** The middle one of the values around `index`, skipping missing ones (-1). */
function median(values: readonly number[], index: number, reach: number) {
  const around = values
    .slice(Math.max(0, index - reach), index + reach + 1)
    .filter((value) => value >= 0)
    .sort((a, b) => a - b)
  return around.length ? around[around.length >> 1] : -1
}

/**
 * The far edge of the table the knife lies on, as the x it has in each row.
 * Unlike at the edge of a knife, the photo gets lighter right behind it. It is
 * level in the photo, and the whole knife is above it.
 */
function findTable({ light, width, height, levelSlope }: Rows) {
  if (Math.abs(levelSlope) > MAX_TABLE_SLOPE) return null
  const reach = Math.max(6, Math.round(height / 40))
  const points: { x: number; y: number }[] = []
  for (let y = 0; y < height; y += 1) {
    let x = 3
    while (x < width - 3 && !isEdge(light, x, y, 1, 7)) x += 1
    let dip = x
    for (let step = 1; step <= 6; step += 1)
      if (light(x + step, y) < light(dip, y)) dip = x + step
    if (light(dip, y) < SURELY_KNIFE) continue
    for (let at = dip + 1; at <= dip + reach; at += 1) {
      if (isWall(light, at, y)) {
        if (at + WALL_WIDTH < width) points.push({ x: dip, y })
        break
      }
      // Darker again: the inside of a knife and not a wall.
      if (light(at, y) < light(at - 1, y) - 6) break
    }
  }

  const isUnderKnife = (slope: number, start: number) => {
    let crossed = 0
    for (let y = 0; y < height; y += 1)
      for (let x = 0; x < slope * y + start - 4 && x < width; x += 1)
        if (light(x, y) < 150) {
          crossed += 1
          break
        }
    return crossed <= height * 0.015
  }
  let found: ((y: number) => number) | null = null
  let most = height * 0.04
  // The camera is never perfectly level.
  for (let tilt = -5; tilt <= 5; tilt += 1) {
    const slope = levelSlope + tilt * 0.004
    const starts = points.map(({ x, y }) => x - slope * y)
    for (const start of new Set(starts.map(Math.round))) {
      const count = starts.filter((at) => Math.abs(at - start) <= 1.6).length
      if (count <= most || !isUnderKnife(slope, start)) continue
      most = count
      found = (y) => slope * y + start
    }
  }
  return found
}

/** Background, and not only the bright rim that sharpening adds to an edge. */
function isWall(light: Rows['light'], x: number, y: number) {
  for (let step = 0; step < WALL_WIDTH; step += 1)
    if (light(x + step, y) < WALL) return false
  return true
}

/** Stretches one side over its dents, like a string around it. */
function fillDents(side: number[], outwards: 1 | -1, from: number, to: number) {
  const corners: number[] = []
  for (let y = from; y <= to; y += 1) {
    if (side[y] < 0) continue
    while (corners.length > 1) {
      const [before, last] = corners.slice(-2)
      const turn =
        (side[last] - side[before]) * (y - before) -
        (side[y] - side[before]) * (last - before)
      if (turn * outwards > 0) break
      corners.pop()
    }
    corners.push(y)
  }
  for (let index = 1; index < corners.length; index += 1) {
    const start = corners[index - 1]
    const end = corners[index]
    for (let y = start; y <= end; y += 1)
      side[y] =
        side[start] + ((side[end] - side[start]) * (y - start)) / (end - start)
  }
}
