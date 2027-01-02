/**
 * Draws a loaded photo on white, at most `size` pixels long, and reads its
 * pixels. Throws for another site's photo, which a page may not read.
 */
export function readPhoto(photo: HTMLImageElement, size: number) {
  const scale = Math.min(
    1,
    size / Math.max(photo.naturalWidth, photo.naturalHeight),
  )
  const width = Math.round(photo.naturalWidth * scale)
  const height = Math.round(photo.naturalHeight * scale)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context || !width || !height) return null
  context.fillStyle = '#fff'
  context.fillRect(0, 0, width, height)
  context.drawImage(photo, 0, 0, width, height)
  return { canvas, context, image: context.getImageData(0, 0, width, height) }
}
