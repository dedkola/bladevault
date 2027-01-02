'use client'

import { useState, type ReactNode } from 'react'
import { LARGE_CUTOUT } from '@/components/carry/knife-plate'
import Image from '@/components/vault-image'
import { getImageUrl } from '@/lib/data'
import { readPhoto } from '@/lib/photo-canvas'
import { clearBackground, findPhotoCutout } from '@/lib/photo-cutout'
import { findSceneKnife } from '@/lib/photo-scene'
import { standKnifeUp } from '@/lib/photo-upright'
import { cn } from '@/lib/utils'
import styles from './upright-knife-photo.module.css'

/** Null when the photo does not show clearly how the knife lies. */
type UprightPhoto = {
  src: string
  /** Turned as a whole, with the background that could not be taken away. */
  isScene: boolean
} | null

/** Enough to find a knife in a scene. */
const SCENE_SIZE = 300
/** The turned photo of a scene, in pixels; its shape is the row's photo. */
const SCENE_HEIGHT = 480
const SCENE_WIDTH = 194
/** The knife's share of that height. */
const SCENE_KNIFE = 0.93
// Photos keep their result while the app is open, so each is read once.
const uprightPhotos = new Map<string, UprightPhoto>()

function newCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  return context && { canvas, context }
}

/**
 * The same photo in its own size. An image with `sizes` gives that size as its
 * own, which is smaller than the photo the browser chose for it.
 */
async function inFullSize(photo: HTMLImageElement) {
  const full = document.createElement('img')
  full.src = photo.currentSrc
  await full.decode()
  return full
}

async function standPhotoUp(loaded: HTMLImageElement): Promise<UprightPhoto> {
  try {
    const photo = await inFullSize(loaded)
    const read = readPhoto(photo, LARGE_CUTOUT)
    if (!read) return null
    const { data, width, height } = read.image
    const found = findPhotoCutout(data, width, height)
    if (!found) return turnScene(photo)
    clearBackground(data, found)
    const knife = standKnifeUp(data, width, height, found)
    const result = knife && newCanvas(knife.width, knife.height)
    if (!result) return null
    result.context.putImageData(
      new ImageData(knife.pixels, knife.width, knife.height),
      0,
      0,
    )
    return { src: result.canvas.toDataURL('image/webp', 0.92), isScene: false }
  } catch {
    // Another site's photo, whose pixels a page may not read, or a broken one.
    return null
  }
}

function turnScene(photo: HTMLImageElement): UprightPhoto {
  const image = readPhoto(photo, SCENE_SIZE)?.image
  const knife = image && findSceneKnife(image.data, image.width, image.height)
  const result = knife && newCanvas(SCENE_WIDTH, SCENE_HEIGHT)
  if (!result) return null
  const { canvas, context } = result
  const scale = (SCENE_HEIGHT * SCENE_KNIFE) / knife.length
  context.fillStyle = knife.background
  context.fillRect(0, 0, SCENE_WIDTH, SCENE_HEIGHT)
  context.translate(SCENE_WIDTH / 2, SCENE_HEIGHT / 2)
  context.rotate(knife.turn)
  context.scale(scale, scale)
  context.drawImage(
    photo,
    -knife.centerX,
    -knife.centerY,
    image.width,
    image.height,
  )
  return { src: canvas.toDataURL('image/webp', 0.9), isScene: true }
}

/**
 * The knife cut out of its photo and standing tip up, as long as the row is
 * high. Shows `children` when the photo cannot be turned.
 */
export function UprightKnifePhoto({
  image,
  children,
}: {
  /** The knife's first photo, as its record names it. */
  image: string | null | undefined
  children: ReactNode
}) {
  const source = image ? getImageUrl(image) : null
  const [read, setRead] = useState<{ source: string; photo: UprightPhoto }>()
  const photo =
    source === null
      ? null
      : read?.source === source
        ? read.photo
        : uprightPhotos.get(source)
  if (source === null || photo === null) return children
  return (
    <span
      // Pages place it in their rows by this name.
      data-upright-photo={photo?.isScene ? 'scene' : ''}
      className={cn(
        styles.photo,
        photo?.isScene ? styles.scene : styles.cutout,
      )}
    >
      {photo ? (
        // Its own element, so the photo it came from never shows.
        <Image key="upright" src={photo.src} alt="" fill unoptimized />
      ) : (
        <Image
          key="source"
          src={source}
          alt=""
          fill
          // Larger than the photo in the row: cutting out enlarges the knife.
          sizes="480px"
          // Appears once it has been turned.
          className="opacity-0"
          onLoad={async (event) => {
            const result = await standPhotoUp(event.currentTarget)
            uprightPhotos.set(source, result)
            setRead({ source, photo: result })
          }}
          onError={() => setRead({ source, photo: null })}
        />
      )}
    </span>
  )
}
