'use client'

import { useState } from 'react'
import { ImageIcon } from 'lucide-react'
import Image from '@/components/vault-image'
import { getImageUrl, type Knife } from '@/lib/data'
import { findPhotoCutout } from '@/lib/photo-cutout'
import { hashString } from '@/lib/spotlight'
import styles from './carry-log.module.css'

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

const WORK_SIZE = 360
const PADDING = 4
/** Half the height of the shadow under a knife, as a share of its width. */
const SHADOW_SHARE = 0.05
// Photos keep their result while the app is open, so each is read once.
const cutouts = new Map<string, Cutout>()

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

function cutPhoto(photo: HTMLImageElement): Cutout {
  const scale = Math.min(
    1,
    WORK_SIZE / Math.max(photo.naturalWidth, photo.naturalHeight),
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
        image.data[index + channel] =
          (image.data[index + channel] * 255) / found.background[channel]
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
export function useKnifeCutout(knife: Knife) {
  const source = knife.images[0] ? getImageUrl(knife.images[0]) : null
  const [read, setRead] = useState<{ source: string; cutout: Cutout }>()
  const cutout =
    source === null
      ? null
      : read?.source === source
        ? read.cutout
        : cutouts.get(source)
  return {
    source,
    /** Undefined until the photo has been read. */
    cutout,
    color:
      cutout === undefined
        ? READING_COLOR
        : (cutout?.color ?? quietColor(knife)),
    onLoad: (photo: HTMLImageElement) => {
      if (!source || cutout !== undefined) return
      const result = cutPhoto(photo)
      cutouts.set(source, result)
      setRead({ source, cutout: result })
    },
    onError: () => {
      if (source) setRead({ source, cutout: null })
    },
  }
}

export function KnifePlate({
  source,
  cutout,
  onLoad,
  onError,
}: ReturnType<typeof useKnifeCutout>) {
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
          sizes="240px"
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
