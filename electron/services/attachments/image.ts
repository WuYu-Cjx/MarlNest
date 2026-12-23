/**
 * Image processing with sharp (S29/S27).
 *
 * - `probeImage` reads dimensions (EXIF-rotated).
 * - `createThumb` writes a small webp thumbnail (`<sha>.thumb.webp`).
 * - `createModelCopy` shrinks images whose longer edge exceeds 2048px into a
 *   `<sha>.model.jpg` copy that is the one actually sent to vision models.
 */
import sharp from 'sharp'
import { MODEL_IMAGE_MAX_EDGE, THUMB_IMAGE_MAX_EDGE } from '@shared/attachments'

export interface ImageDimensions {
  width: number
  height: number
}

function swappedOrientation(orientation: number | undefined): boolean {
  return orientation === 5 || orientation === 6 || orientation === 7 || orientation === 8
}

export async function probeImage(inputPath: string): Promise<ImageDimensions> {
  const meta = await sharp(inputPath, { failOn: 'none' }).metadata()
  const rawWidth = meta.width ?? 0
  const rawHeight = meta.height ?? 0
  if (swappedOrientation(meta.orientation)) {
    return { width: rawHeight, height: rawWidth }
  }
  return { width: rawWidth, height: rawHeight }
}

export async function createThumb(inputPath: string, outputPath: string): Promise<ImageDimensions> {
  const info = await sharp(inputPath, { failOn: 'none' })
    .rotate()
    .resize({
      width: THUMB_IMAGE_MAX_EDGE,
      height: THUMB_IMAGE_MAX_EDGE,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: 78 })
    .toFile(outputPath)
  return { width: info.width, height: info.height }
}

/** Returns null when the image already fits within `maxEdge` (no copy needed). */
export async function createModelCopy(
  inputPath: string,
  outputPath: string,
  maxEdge: number = MODEL_IMAGE_MAX_EDGE,
): Promise<ImageDimensions | null> {
  const dims = await probeImage(inputPath)
  if (Math.max(dims.width, dims.height) <= maxEdge) return null
  const info = await sharp(inputPath, { failOn: 'none' })
    .rotate()
    .resize({ width: maxEdge, height: maxEdge, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 86, mozjpeg: true })
    .toFile(outputPath)
  return { width: info.width, height: info.height }
}
