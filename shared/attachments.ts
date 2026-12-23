/**
 * Attachment domain shared between main, preload and renderer (S27–S31).
 *
 * Pure types and helpers only: no Electron/Node imports so both the main
 * process storage service and the renderer cards/lightbox can import it.
 *
 * Files are stored under `%APPDATA%/Marl/attachments/<sha256[0..2]>/<sha256>.<ext>`
 * and exposed to the renderer exclusively through the `app://attachments/...`
 * protocol (never a real filesystem path).
 */
import type { AttachmentKind } from './types'

export const ATTACHMENT_URL_HOST = 'attachments'

/** Max edge (px) of the copy that is sent to vision models (PLAN 5.13). */
export const MODEL_IMAGE_MAX_EDGE = 2048
/** Max edge (px) of an inline thumbnail shown in chat cards / queue chips. */
export const THUMB_IMAGE_MAX_EDGE = 480
/** Number of keyframes extracted from a video (S31). */
export const VIDEO_FRAME_COUNT = 4
/** Max edge (px) of each extracted video keyframe. */
export const VIDEO_FRAME_MAX_EDGE = 768

export type AttachmentExtractStatus =
  'none' | 'pending' | 'done' | 'truncated' | 'empty' | 'unsupported' | 'failed'

export interface VideoFrameView {
  /** `app://` URL of the extracted JPEG frame. */
  url: string
  /** Timestamp inside the video in milliseconds. */
  timeMs: number
  width: number
  height: number
}

export interface AttachmentView {
  id: string
  roomId: string
  messageId: string | null
  kind: AttachmentKind
  fileName: string
  mime: string
  sizeBytes: number
  width: number
  height: number
  durationMs: number
  /** `app://attachments/...` URL of the original stored file. */
  url: string
  /** `app://` URL of the image/video thumbnail, when generated. */
  thumbUrl: string | null
  frames: VideoFrameView[]
  extractStatus: AttachmentExtractStatus
  /** Extra note for the UI, e.g. `scanned` for a PDF without a text layer. */
  extractNote: string
  hasText: boolean
  createdAt: string
}

export type AttachmentRejectCode = 'too_large' | 'too_many' | 'empty' | 'unsupported' | 'failed'

export interface AttachmentReject {
  fileName: string
  code: AttachmentRejectCode
  kind?: AttachmentKind
  /** Size limit in MB for `too_large`. */
  limitMb?: number
  /** Count limit for `too_many`. */
  limit?: number
  /** Short machine detail (never contains user paths or secrets). */
  detail?: string
}

export interface AttachmentAddResult {
  accepted: AttachmentView[]
  rejected: AttachmentReject[]
}

export interface AttachmentPickOptions {
  /** Defaults to true. */
  multiple?: boolean
}

export interface AttachmentAddBytesInput {
  roomId: string
  fileName: string
  mime?: string
  bytes: Uint8Array
}

export interface AttachmentSaveResult {
  saved: boolean
  /** Target path chosen by the user; empty when the dialog was cancelled. */
  path: string
}

export interface AttachmentLimits {
  imageMaxMb: number
  videoMaxMb: number
  fileMaxMb: number
  maxImages: number
  maxVideos: number
  maxFiles: number
  maxChars: number
}

/** Settings keys backing the limits table (PLAN 5.13). */
export const ATTACHMENT_LIMIT_SETTING_KEYS = {
  imageMaxMb: 'attachImageMaxMb',
  videoMaxMb: 'attachVideoMaxMb',
  fileMaxMb: 'attachFileMaxMb',
  maxImages: 'attachMaxImages',
  maxVideos: 'attachMaxVideos',
  maxFiles: 'attachMaxFiles',
  maxChars: 'maxAttachmentChars',
} as const

export const ATTACHMENT_LIMIT_DEFAULTS: AttachmentLimits = {
  imageMaxMb: 20,
  videoMaxMb: 200,
  fileMaxMb: 100,
  maxImages: 10,
  maxVideos: 3,
  maxFiles: 10,
  maxChars: 30_000,
}

export function attachmentAppUrl(relativePath: string): string {
  const parts = relativePath
    .split(/[\\/]+/)
    .filter((part) => part.length > 0 && part !== '.' && part !== '..')
    .map((part) => encodeURIComponent(part))
  return `app://${ATTACHMENT_URL_HOST}/${parts.join('/')}`
}

/** Human readable file size (`12 B`, `3.4 KB`, `18.2 MB`). */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  const digits = value >= 100 ? 0 : 1
  return `${Number(value.toFixed(digits))} ${units[unit]}`
}

/** `00:07`, `01:02:03` — duration badge for video cards. */
export function formatClock(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0:00'
  const totalSeconds = Math.round(ms / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const ss = String(seconds).padStart(2, '0')
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${ss}`
  return `${minutes}:${ss}`
}

/**
 * Vision token estimate from PLAN 5.13: `max(85, w/28 × h/28)`.
 * Used for "图片与视频帧" in the context breakdown and for estimated input.
 */
export function imageTokenEstimate(width: number, height: number): number {
  const w = Number.isFinite(width) && width > 0 ? width : 0
  const h = Number.isFinite(height) && height > 0 ? height : 0
  if (w === 0 || h === 0) return 85
  return Math.max(85, Math.ceil(w / 28) * Math.ceil(h / 28))
}

/** Proportional size after shrinking the longer edge to `maxEdge` (null = no change). */
export function scaledImageSize(
  width: number,
  height: number,
  maxEdge: number = MODEL_IMAGE_MAX_EDGE,
): { width: number; height: number } | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null
  const longest = Math.max(width, height)
  if (longest <= maxEdge) return null
  const ratio = maxEdge / longest
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  }
}

/** Sorted positions (ms) of the N keyframes sampled evenly across a video. */
export function frameTimestamps(durationMs: number, count: number = VIDEO_FRAME_COUNT): number[] {
  if (!Number.isFinite(durationMs) || durationMs <= 0 || count <= 0) return []
  if (count === 1) return [0]
  // Sample at the centre of N equal segments so frame 0 is never a black frame.
  const step = durationMs / count
  const stamps: number[] = []
  for (let index = 0; index < count; index += 1) {
    const at = Math.round(step * index + step / 2)
    stamps.push(Math.max(0, Math.min(durationMs - 1, at)))
  }
  return stamps
}
