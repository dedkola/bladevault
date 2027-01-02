'use client'

import { useCallback, useState, useSyncExternalStore } from 'react'
import { ImageIcon } from 'lucide-react'
import Image from '@/components/vault-image'
import { getImageUrl, type Knife } from '@/lib/data'
import { findPhotoCutout } from '@/lib/photo-cutout'
import { hashString } from '@/lib/spotlight'
import styles from './knife-plate.module.css'

/** For black and steel knives, which have no color to read from the photo. */
const QUIET_COLORS = [
  'rgb(126 112 78)',
  'rgb(82 120 112)',
  'rgb(124 92 128)',
  'rgb(80 84 90)',
  'rgb(148 98 92)',
  'rgb(98 108 150)',
  'rgb(112 124 72)',
  'rgb(80 122 146)',
]
/** Always the same color for the same knife. */
const quietColor = (knife: Knife) =>
  QUIET_COLORS[hashString(knife.id) % QUIET_COLORS.length]

/** Gray until the photo has been read, so no lane changes from one color to
 * another. */
const READING_COLOR = 'rgb(128 128 128)'

/** The trimmed photo, or null when the photo is shown as it is. */
type Cutout = { src: string; color: string | null } | null

/** Pixels to trim at, enough for a small plate. */
const WORK_SIZE = 360
/** For a photo shown large. */
export const LARGE_CUTOUT = 760
const PADDING = 4
/** Half the height of the shadow under a knife, as a share of its width. */
const SHADOW_SHARE = 0.05
// Photos keep their result while the app is open, so each is read once.
const cutouts = new Map<string, Cutout>()
/** Colors read so far by photo; null where a photo gave none. */
let colors: ReadonlyMap<string, string | null> = new Map()
const colorListeners = new Set<() => void>()

/** The first color read from a photo stays, whatever size is read later. */
function saveColor(source: string, color: string | null) {
  if (colors.get(source) || (color === null && colors.has(source))) return
  colors = new Map(colors).set(source, color)
  for (const listener of colorListeners) listener()
}

function subscribeColors(listener: () => void) {
  colorListeners.add(listener)
  return () => {
    colorListeners.delete(listener)
  }
}

const getColors = () => colors

const photoOf = (knife: Knife) =>
  knife.images[0] ? getImageUrl(knife.images[0]) : null

/**
 * The color of any knife whose photo is on the page, for marks drawn away from
 * the photo. Gray until that photo has been read.
 */
export function useKnifeColors(): (knife: Knife) => string {
  const read = useSyncExternalStore(subscribeColors, getColors, getColors)
  return useCallback(
    (knife: Knife) => {
      const source = photoOf(knife)
      if (source !== null && !read.has(source)) return READING_COLOR
      return (source && read.get(source)) || quietColor(knife)
    },
    [read],
  )
}

/** A photo's color made readable on the page. Needs `knifeTones` around it. */
export const knifeTone = (color: string) =>
  `oklch(from ${color} clamp(var(--tone-low), l + var(--tone-shift), var(--tone-high)) min(c * var(--tone-gain), var(--tone-chroma)) h)`
/** Class that sets how light the knives' colors are in light and dark. */
export const knifeTones = styles.tones

/** A soft, flat shadow, like the one in most product photos. */
function drawShadow(
  context: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  radiusX: number,
  radiusY: number,
) {
  const shade = context.createRadialGradient(0, 0, 0, 0, 0, 1)
  shade.addColorStop(0, 'rgb(0 0 0 / 34%)')
  shade.addColorStop(0.55, 'rgb(0 0 0 / 16%)')
  shade.addColorStop(1, 'rgb(0 0 0 / 0%)')
  context.save()
  context.translate(centerX, centerY)
  context.scale(radiusX, radiusY)
  context.fillStyle = shade
  context.fillRect(-1, -1, 2, 2)
  context.restore()
}

function cutPhoto(photo: HTMLImageElement, workSize: number): Cutout {
  const scale = Math.min(
    1,
    workSize / Math.max(photo.naturalWidth, photo.naturalHeight),
  )
  const width = Math.round(photo.naturalWidth * scale)
  const height = Math.round(photo.naturalHeight * scale)
  const work = document.createElement('canvas')
  work.width = width
  work.height = height
  const context = work.getContext('2d', { willReadFrequently: true })
  if (!context || !width || !height) return null
  context.fillStyle = '#fff'
  context.fillRect(0, 0, width, height)
  context.drawImage(photo, 0, 0, width, height)
  try {
    const image = context.getImageData(0, 0, width, height)
    const found = findPhotoCutout(image.data, width, height)
    if (!found) return null
    // A pure white background leaves the shadow drawn below it (multiply).
    for (let index = 0; index < image.data.length; index += 4)
      for (let channel = 0; channel < 3; channel += 1)
        image.data[index + channel] = found.beside[index / 4]
          ? 255
          : (image.data[index + channel] * 255) / found.background[channel]
    context.putImageData(image, 0, 0)

    const { angle, box, color } = found
    const result = document.createElement('canvas')
    const shadowHeight = Math.max(4, box.width * SHADOW_SHARE)
    // The same room above and below keeps the knife in the middle.
    const paddingY = PADDING + Math.ceil(shadowHeight)
    result.width = Math.ceil(box.width) + PADDING * 2
    result.height = Math.ceil(box.height) + paddingY * 2
    const output = result.getContext('2d')
    if (!output) return null
    output.fillStyle = '#fff'
    output.fillRect(0, 0, result.width, result.height)
    drawShadow(
      output,
      result.width / 2,
      paddingY + box.height,
      box.width * 0.48,
      shadowHeight,
    )
    output.globalCompositeOperation = 'multiply'
    output.translate(PADDING - box.left, paddingY - box.top)
    output.rotate(-angle)
    output.drawImage(work, 0, 0)
    return { src: result.toDataURL('image/png'), color }
  } catch {
    // The browser does not let a page read pixels of another site's photo.
    return null
  }
}

/** The knife's photo, trimmed once it has loaded, and the color read from it. */
export function useKnifeCutout(knife: Knife, workSize = WORK_SIZE) {
  const source = photoOf(knife)
  const cacheKey = `${workSize} ${source}`
  const [read, setRead] = useState<{ source: string; cutout: Cutout }>()
  const cutout =
    source === null
      ? null
      : read?.source === source
        ? read.cutout
        : cutouts.get(cacheKey)
  return {
    source,
    workSize,
    /** Undefined until the photo has been read. */
    cutout,
    color:
      cutout === undefined
        ? READING_COLOR
        : (cutout?.color ?? quietColor(knife)),
    onLoad: (photo: HTMLImageElement) => {
      if (!source || cutout !== undefined) return
      const result = cutPhoto(photo, workSize)
      cutouts.set(cacheKey, result)
      saveColor(source, result?.color ?? null)
      setRead({ source, cutout: result })
    },
    onError: () => {
      if (!source) return
      saveColor(source, null)
      setRead({ source, cutout: null })
    },
  }
}

/** Sized by --plate-width and --plate-height of the element around it. */
export function KnifePlate({
  source,
  workSize,
  cutout,
  onLoad,
  onError,
  eager = false,
}: ReturnType<typeof useKnifeCutout> & {
  /** Reads the photo even while it is scrolled out of view. */
  eager?: boolean
}) {
  return (
    <span className={styles.plate}>
      {source === null ? (
        <ImageIcon size={14} aria-hidden="true" />
      ) : cutout ? (
        <Image
          src={cutout.src}
          alt=""
          fill
          unoptimized
          className={styles.cutout}
        />
      ) : (
        <Image
          src={source}
          alt=""
          fill
          // Wider than the plate: trimming enlarges what is left.
          sizes={workSize > WORK_SIZE ? '480px' : '240px'}
          loading={eager ? 'eager' : undefined}
          className={styles.photo}
          data-reading={cutout === undefined || undefined}
          referrerPolicy="no-referrer"
          onLoad={(event) => onLoad(event.currentTarget)}
          onError={onError}
        />
      )}
    </span>
  )
}
