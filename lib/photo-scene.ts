import { DARK, findObjects, measureShape } from '@/lib/photo-cutout'
import { isTipFirst } from '@/lib/photo-upright'

/** Where a knife lies in a photo whose background cannot be taken away. */
export type SceneKnife = {
  centerX: number
  centerY: number
  length: number
  /** Radians to turn the photo by, so the knife stands with its tip up. */
  turn: number
  /** The color around it. */
  background: string
}

/** The frame around the photo that shows only background. */
const RIM_SHARE = 0.07
/** A rim more colorful than this is not one plain surface. */
const MAX_RIM_SPREAD = 60
const MIN_DISTANCE = 28
/** A smaller object is a part of a knife, like a handle with a black blade. */
const MIN_AREA_SHARE = 0.08
const MIN_RATIO = 2.4
const MAX_RATIO = 8
/** A second object this large could be another knife. */
const MAX_OTHER_SHARE = 0.3

/**
 * Finds a knife on a plain background of any color, such as stone or cloth.
 * Null when it is not clear where the knife is. A photo of 300 pixels is
 * enough.
 */
export function findSceneKnife(
  pixels: ArrayLike<number>,
  width: number,
  height: number,
): SceneKnife | null {
  if (width < 60 || height < 60) return null
  const rim: number[] = []
  const edgeX = width * RIM_SHARE
  const edgeY = height * RIM_SHARE
  const isRim = (x: number, y: number) =>
    x < edgeX || y < edgeY || x >= width - edgeX || y >= height - edgeY
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) if (isRim(x, y)) rim.push(y * width + x)
  const shareOf = (values: number[], share: number) =>
    values.sort((a, b) => a - b)[Math.floor((values.length - 1) * share)]
  const background = [0, 1, 2].map((channel) =>
    shareOf(
      rim.map((pixel) => pixels[pixel * 4 + channel]),
      0.5,
    ),
  )
  const distance = (pixel: number) =>
    Math.hypot(
      pixels[pixel * 4] - background[0],
      pixels[pixel * 4 + 1] - background[1],
      pixels[pixel * 4 + 2] - background[2],
    )
  const limit = Math.max(MIN_DISTANCE, shareOf(rim.map(distance), 0.97) * 1.15)
  if (limit > MAX_RIM_SPREAD) return null

  const differs = new Uint8Array(width * height)
  for (let pixel = 0; pixel < differs.length; pixel += 1)
    differs[pixel] = distance(pixel) > limit ? 1 : 0
  // Most pixels around one of the knife are the knife too; around a speck of
  // stone or dust they are not.
  const marks = new Uint8Array(width * height)
  for (let y = 1; y < height - 1; y += 1)
    for (let x = 1; x < width - 1; x += 1) {
      let count = 0
      for (let row = y - 1; row <= y + 1; row += 1)
        for (let column = x - 1; column <= x + 1; column += 1)
          count += differs[row * width + column]
      if (count >= 6) marks[y * width + x] = DARK
    }
  const { objects, objectAt } = findObjects(width, height, marks)
  const [knife, other] = objects.sort((a, b) => b.dark - a.dark)
  if (
    !knife ||
    knife.dark < width * height * MIN_AREA_SHARE ||
    (other && other.dark > knife.dark * MAX_OTHER_SHARE)
  )
    return null
  const points: [number, number][] = []
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1)
      if (marks[y * width + x] && objectAt(x, y) === knife) {
        // Cut off by the photo.
        if (x < 2 || y < 2 || x > width - 3 || y > height - 3) return null
        points.push([x, y])
      }
  const { angle, box } = measureShape(points)
  const ratio = box.width / box.height
  if (ratio < MIN_RATIO || ratio > MAX_RATIO) return null

  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const toPhoto = (along: number, across: number) => [
    cos * along - sin * across,
    sin * along + cos * across,
  ]
  const isTipLeft = isTipFirst({
    width: Math.ceil(box.height),
    height: Math.ceil(box.width),
    light: (across, along) => {
      const [x, y] = toPhoto(box.left + along, box.top + across).map(Math.round)
      const pixel = y * width + x
      if (x < 0 || y < 0 || x >= width || y >= height || !marks[pixel])
        return 255
      const at = pixel * 4
      return Math.min(224, pixels[at], pixels[at + 1], pixels[at + 2])
    },
  })
  const [centerX, centerY] = toPhoto(
    box.left + box.width / 2,
    box.top + box.height / 2,
  )
  return {
    centerX,
    centerY,
    length: box.width,
    turn: -angle + (isTipLeft ? Math.PI / 2 : -Math.PI / 2),
    background: `rgb(${background.map(Math.round).join(' ')})`,
  }
}
