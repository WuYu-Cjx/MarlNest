/**
 * Attachment storage service (S27–S31).
 *
 * - Streams copies into `attachments/<sha256[0..2]>/<sha256>.<ext>`; a second
 *   upload of the same bytes only adds a DB row pointing at the same file
 *   (reference counted, deleted when the last row is removed).
 * - Drafts (`message_id = NULL`) live until sent or discarded.
 * - Images are probed/thumbnailed (and shrunk to ≤2048px) synchronously with
 *   sharp; document extraction and video keyframe extraction run in the
 *   background and are awaited by `chat:send` before building the prompt.
 * - `app://attachments/...` URLs are resolved to files inside `baseDir` only.
 * - The renderer never sees a real filesystem path for previews.
 */
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, statSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { Attachment } from '@shared/types'
import {
  ATTACHMENT_LIMIT_DEFAULTS,
  ATTACHMENT_LIMIT_SETTING_KEYS,
  ATTACHMENT_URL_HOST,
  attachmentAppUrl,
  formatClock,
  formatFileSize,
  imageTokenEstimate,
  MODEL_IMAGE_MAX_EDGE,
  scaledImageSize,
  type AttachmentAddBytesInput,
  type AttachmentAddResult,
  type AttachmentExtractStatus,
  type AttachmentLimits,
  type AttachmentReject,
  type AttachmentView,
  type VideoFrameView,
} from '@shared/attachments'
import type { PromptAttachment, PromptMediaPart } from '@shared/chat'
import { IPC_CHANNELS } from '@shared/ipc'
import { estimateTokens } from '../adapters/estimate'
import { broadcastToAll } from '../main/window'
import { logger } from '../main/logger'
import { APP_PATHS } from '../main/paths'
import { createRepositories, type Repositories } from './db/repositories'
import { newId } from './db/helpers'
import type { MarlDatabase } from './db'
import { AppError } from './errors'
import { getSetting } from './settings'
import { createModelCopy, createThumb, probeImage } from './attachments/image'
import { extractDocument, isExtractableDocument } from './attachments/extract'
import { extOf, kindForFile, mimeForFileName, mimeForExt, storageExt } from './attachments/mime'
import { extractVideoFrames, probeVideo, resolveFfmpegBinary } from './attachments/video'

export interface AttachmentServiceOptions {
  db: MarlDatabase
  baseDir: string
  /** undefined = auto (env / ffmpeg-static), null = disabled, string = explicit path. */
  ffmpegPath?: string | null
  /** Override limits (tests). Defaults to settings values with declared defaults. */
  getLimits?: () => AttachmentLimits
  onChanged?: (roomId: string) => void
}

export interface StoredFrame {
  /** Path relative to `baseDir`. */
  path: string
  timeMs: number
  width: number
  height: number
}

export interface AttachmentService {
  ffmpegAvailable(): boolean
  limits(): AttachmentLimits
  toView(row: Attachment): AttachmentView
  listDrafts(roomId: string): AttachmentView[]
  getView(id: string): AttachmentView
  addPaths(roomId: string, paths: string[]): Promise<AttachmentAddResult>
  addBytes(input: AttachmentAddBytesInput): Promise<AttachmentAddResult>
  discard(id: string): Promise<void>
  getStoredFile(id: string): { absPath: string; fileName: string }
  resolveAppUrl(rawUrl: string): { path: string; mime: string; size: number } | null
  waitForProcessing(ids: string[]): Promise<void>
  buildPromptAttachments(
    rows: Attachment[],
    options: { vision: boolean; maxChars?: number },
  ): Promise<PromptAttachment[]>
  releaseIfUnreferenced(shas: string[]): Promise<void>
  /** Await every in-flight extraction / video task (tests + shutdown). */
  awaitPending(): Promise<void>
}

export function parseStoredFrames(raw: string): StoredFrame[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const frames: StoredFrame[] = []
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue
      const record = item as Record<string, unknown>
      if (typeof record.path !== 'string' || !record.path) continue
      frames.push({
        path: record.path,
        timeMs: Number.isFinite(Number(record.timeMs)) ? Math.max(0, Number(record.timeMs)) : 0,
        width: Number.isFinite(Number(record.width)) ? Math.max(0, Number(record.width)) : 0,
        height: Number.isFinite(Number(record.height)) ? Math.max(0, Number(record.height)) : 0,
      })
    }
    return frames
  } catch {
    return []
  }
}

function parseExtractStatus(raw: string): AttachmentExtractStatus {
  switch (raw) {
    case 'pending':
    case 'done':
    case 'truncated':
    case 'empty':
    case 'unsupported':
    case 'failed':
      return raw
    default:
      return 'none'
  }
}

function readLimitsFromSettings(): AttachmentLimits {
  const readNumber = (
    key: keyof typeof ATTACHMENT_LIMIT_SETTING_KEYS,
    fallback: number,
  ): number => {
    try {
      const raw = getSetting(ATTACHMENT_LIMIT_SETTING_KEYS[key])
      const value = Number(raw)
      return Number.isFinite(value) && value > 0 ? value : fallback
    } catch {
      return fallback
    }
  }
  const readCount = (key: keyof typeof ATTACHMENT_LIMIT_SETTING_KEYS, fallback: number): number =>
    Math.max(1, Math.floor(readNumber(key, fallback)))
  return {
    imageMaxMb: readNumber('imageMaxMb', ATTACHMENT_LIMIT_DEFAULTS.imageMaxMb),
    videoMaxMb: readNumber('videoMaxMb', ATTACHMENT_LIMIT_DEFAULTS.videoMaxMb),
    fileMaxMb: readNumber('fileMaxMb', ATTACHMENT_LIMIT_DEFAULTS.fileMaxMb),
    maxImages: readCount('maxImages', ATTACHMENT_LIMIT_DEFAULTS.maxImages),
    maxVideos: readCount('maxVideos', ATTACHMENT_LIMIT_DEFAULTS.maxVideos),
    maxFiles: readCount('maxFiles', ATTACHMENT_LIMIT_DEFAULTS.maxFiles),
    maxChars: readCount('maxChars', ATTACHMENT_LIMIT_DEFAULTS.maxChars),
  }
}

function hashFile(path: string): Promise<string> {
  return new Promise((resolveHash, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(path)
    stream.on('error', reject)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolveHash(hash.digest('hex')))
  })
}

async function copyStreamTo(sourcePath: string, destPath: string): Promise<void> {
  const temp = `${destPath}.copying-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  try {
    await pipeline(createReadStream(sourcePath), createWriteStream(temp))
    await rename(temp, destPath)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined)
    throw error
  }
}

function safeFileName(name: string): string {
  const base = basename(name.replace(/\\/g, '/'))
  let cleaned = ''
  for (const char of base) {
    const code = char.charCodeAt(0)
    if (code > 0x1f && code !== 0x7f) cleaned += char
  }
  return cleaned.trim() || 'file'
}

function imageTextBlock(row: Attachment, vision: boolean, hasMedia: boolean): string {
  const dims = row.width > 0 && row.height > 0 ? ` ${row.width}x${row.height}` : ''
  if (!vision) {
    return `[附件: ${row.file_name}] (image${dims}; this model cannot view images)`
  }
  return hasMedia
    ? `[附件: ${row.file_name}] (image${dims})`
    : `[附件: ${row.file_name}] (image${dims}; content unavailable)`
}

function videoTextBlock(
  row: Attachment,
  vision: boolean,
  mediaCount: number,
  stored: StoredFrame[],
): string {
  const dims = row.width > 0 && row.height > 0 ? `${row.width}x${row.height}, ` : ''
  const duration = row.duration_ms > 0 ? formatClock(row.duration_ms) : 'unknown length'
  let text = `[附件: ${row.file_name}] (video, ${dims}${duration}`
  if (vision && stored.length > 0 && mediaCount > 0) {
    const stamps = stored
      .slice(0, mediaCount)
      .map((frame) => `${Number((frame.timeMs / 1000).toFixed(1))}s`)
    text += `; ${mediaCount} keyframes at ${stamps.join(', ')}`
  } else if (!vision) {
    text += '; this model cannot view video frames, metadata only'
  } else {
    text += '; keyframes unavailable, metadata only'
  }
  return `${text})`
}

function fileTextBlock(row: Attachment): string {
  const text = row.extracted_text.trim()
  const status = parseExtractStatus(row.extract_status)
  if (text) return `[附件: ${row.file_name}]\n${text}\n[/附件: ${row.file_name}]`
  if (status === 'empty') {
    return row.extract_note === 'scanned'
      ? `[附件: ${row.file_name}] (no extractable text; possibly a scanned PDF)`
      : `[附件: ${row.file_name}] (no extractable text)`
  }
  return `[附件: ${row.file_name}] (${row.mime || 'file'}, ${formatFileSize(row.size_bytes)})`
}

/**
 * Synchronous, I/O-free estimate of how an attachment will appear in a prompt.
 * Used by the context meter before/without a request; the real send path reads
 * media bytes in `buildPromptAttachments`.
 */
export function estimatePromptAttachment(row: Attachment, vision: boolean): PromptAttachment {
  if (row.kind === 'image') {
    let mediaTokens = 0
    let mediaCount = 0
    if (vision) {
      const scaled = scaledImageSize(row.width, row.height, MODEL_IMAGE_MAX_EDGE) ?? {
        width: row.width,
        height: row.height,
      }
      if (row.width > 0 && row.height > 0) {
        mediaTokens = imageTokenEstimate(scaled.width, scaled.height)
        mediaCount = 1
      }
    }
    const textBlock = imageTextBlock(row, vision, mediaCount > 0)
    return {
      kind: 'image',
      fileName: row.file_name,
      textBlock,
      media: [],
      textTokens: estimateTokens(textBlock),
      mediaTokens,
      mediaCount,
      hasText: true,
    }
  }
  if (row.kind === 'video') {
    const stored = parseStoredFrames(row.frames_json)
    const useFrames = vision && stored.length > 0
    const mediaCount = useFrames ? stored.length : 0
    const mediaTokens = useFrames
      ? stored.reduce((sum, frame) => sum + imageTokenEstimate(frame.width, frame.height), 0)
      : 0
    const textBlock = videoTextBlock(row, vision, mediaCount, stored)
    return {
      kind: 'video',
      fileName: row.file_name,
      textBlock,
      media: [],
      textTokens: estimateTokens(textBlock),
      mediaTokens,
      mediaCount,
      hasText: true,
    }
  }
  const textBlock = fileTextBlock(row)
  return {
    kind: 'file',
    fileName: row.file_name,
    textBlock,
    media: [],
    textTokens: estimateTokens(textBlock),
    mediaTokens: 0,
    mediaCount: 0,
    hasText: true,
  }
}

export function createAttachmentService(options: AttachmentServiceOptions): AttachmentService {
  const { db } = options
  const repos: Repositories = createRepositories(db)
  const baseDir = resolve(options.baseDir)
  const ffmpegBinary = resolveFfmpegBinary(
    options.ffmpegPath === undefined ? undefined : options.ffmpegPath,
  )
  const getLimits = options.getLimits ?? readLimitsFromSettings
  const pending = new Map<string, Promise<void>>()
  const tempDir = join(baseDir, '.tmp')
  try {
    mkdirSync(baseDir, { recursive: true })
  } catch {
    // Individual operations report their own errors.
  }

  function absOf(rel: string): string {
    return resolve(baseDir, rel)
  }

  function relOf(abs: string): string {
    return relative(baseDir, abs).split(sep).join('/')
  }

  function notifyChanged(roomId: string): void {
    try {
      options.onChanged?.(roomId)
    } catch (error) {
      logger.warn('attachment change callback failed', { error })
    }
  }

  function requireRow(id: unknown): Attachment {
    if (typeof id !== 'string' || !id) {
      throw new AppError('INVALID_ARGUMENT', 'attachmentId is required')
    }
    const row = repos.attachments.get(id)
    if (!row) throw new AppError('NOT_FOUND', 'attachment not found')
    return row
  }

  function requireRoomId(roomId: unknown): string {
    if (typeof roomId !== 'string' || !roomId) {
      throw new AppError('INVALID_ARGUMENT', 'roomId is required')
    }
    return roomId
  }

  function toView(row: Attachment): AttachmentView {
    const frames: VideoFrameView[] = parseStoredFrames(row.frames_json).map((frame) => ({
      url: attachmentAppUrl(frame.path),
      timeMs: frame.timeMs,
      width: frame.width,
      height: frame.height,
    }))
    return {
      id: row.id,
      roomId: row.room_id,
      messageId: row.message_id,
      kind: row.kind,
      fileName: row.file_name,
      mime: row.mime,
      sizeBytes: row.size_bytes,
      width: row.width,
      height: row.height,
      durationMs: row.duration_ms,
      url: attachmentAppUrl(row.stored_path),
      thumbUrl: row.thumb_path ? attachmentAppUrl(row.thumb_path) : null,
      frames,
      extractStatus: parseExtractStatus(row.extract_status),
      extractNote: row.extract_note,
      hasText: row.extracted_text.trim().length > 0,
      createdAt: row.created_at,
    }
  }

  function checkLimits(
    fileName: string,
    kind: Attachment['kind'],
    sizeBytes: number,
    limits: AttachmentLimits,
    counts: Record<'image' | 'video' | 'file', number>,
  ): AttachmentReject | null {
    const maxCount =
      kind === 'image' ? limits.maxImages : kind === 'video' ? limits.maxVideos : limits.maxFiles
    if (counts[kind] >= maxCount) {
      return { fileName, code: 'too_many', kind, limit: maxCount }
    }
    if (sizeBytes <= 0) return { fileName, code: 'empty', kind }
    const maxMb =
      kind === 'image' ? limits.imageMaxMb : kind === 'video' ? limits.videoMaxMb : limits.fileMaxMb
    if (sizeBytes > maxMb * 1024 * 1024) {
      return { fileName, code: 'too_large', kind, limitMb: maxMb }
    }
    return null
  }

  function draftCounts(roomId: string): Record<'image' | 'video' | 'file', number> {
    const counts = { image: 0, video: 0, file: 0 }
    for (const row of repos.attachments.listDrafts(roomId)) {
      counts[row.kind] += 1
    }
    return counts
  }

  // -------------------------------------------------------------------------
  // Background processing
  // -------------------------------------------------------------------------

  async function processImageRow(row: Attachment): Promise<void> {
    const absPath = absOf(row.stored_path)
    try {
      const dims = await probeImage(absPath)
      const shard = row.sha256.slice(0, 2)
      const thumbRel = `${shard}/${row.sha256}.thumb.webp`
      await createThumb(absPath, absOf(thumbRel))
      if (Math.max(dims.width, dims.height) > MODEL_IMAGE_MAX_EDGE) {
        await createModelCopy(
          absPath,
          absOf(`${shard}/${row.sha256}.model.jpg`),
          MODEL_IMAGE_MAX_EDGE,
        )
      }
      repos.attachments.update(row.id, {
        width: dims.width,
        height: dims.height,
        thumb_path: thumbRel,
      })
    } catch (error) {
      logger.warn('image processing failed', { id: row.id, error })
      repos.attachments.update(row.id, { extract_note: 'image_probe_failed' })
    }
  }

  async function processDocumentRow(row: Attachment): Promise<void> {
    try {
      const buffer = await readFile(absOf(row.stored_path))
      const outcome = await extractDocument({
        buffer,
        fileName: row.file_name,
        mime: row.mime,
        maxChars: getLimits().maxChars,
      })
      repos.attachments.update(row.id, {
        extracted_text: outcome.text,
        extract_status: outcome.status,
        extract_note: outcome.note,
      })
    } catch (error) {
      logger.warn('document extraction failed', { id: row.id, error })
      repos.attachments.update(row.id, {
        extract_status: 'failed',
        extract_note: error instanceof Error ? error.message.slice(0, 120) : 'extract failed',
      })
    }
  }

  async function processVideoRow(row: Attachment): Promise<void> {
    const absPath = absOf(row.stored_path)
    if (!ffmpegBinary || !existsSync(ffmpegBinary)) {
      repos.attachments.update(row.id, {
        extract_status: 'unsupported',
        extract_note: 'ffmpeg_unavailable',
      })
      return
    }
    try {
      const meta = await probeVideo(ffmpegBinary, absPath)
      repos.attachments.update(row.id, {
        width: meta.width,
        height: meta.height,
        duration_ms: meta.durationMs,
      })
      if (meta.durationMs <= 0) {
        repos.attachments.update(row.id, { extract_note: 'probe_failed' })
        return
      }
      const shard = row.sha256.slice(0, 2)
      const frames = await extractVideoFrames(ffmpegBinary, absPath, meta, {
        outputPathFor: (index) => absOf(`${shard}/${row.sha256}.frame-${index}.jpg`),
      })
      if (frames.length === 0) {
        repos.attachments.update(row.id, { extract_note: 'frames_failed' })
        return
      }
      const stored: StoredFrame[] = frames.map((frame) => ({
        path: relOf(frame.absPath),
        timeMs: frame.timeMs,
        width: frame.width,
        height: frame.height,
      }))
      repos.attachments.update(row.id, {
        frames_json: JSON.stringify(stored),
        thumb_path: stored[0]!.path,
      })
    } catch (error) {
      logger.warn('video processing failed', { id: row.id, error })
      repos.attachments.update(row.id, { extract_note: 'video_failed' })
    }
  }

  function scheduleBackground(row: Attachment): void {
    const shouldProcessVideo = row.kind === 'video'
    const shouldExtract =
      row.kind === 'file' &&
      row.extract_status === 'pending' &&
      isExtractableDocument(row.file_name, row.mime)
    if (!shouldProcessVideo && !shouldExtract) return
    if (pending.has(row.id)) return
    const task = (shouldProcessVideo ? processVideoRow(row) : processDocumentRow(row))
      .catch((error: unknown) => {
        logger.warn('attachment background task crashed', { id: row.id, error })
      })
      .finally(() => {
        pending.delete(row.id)
        notifyChanged(row.room_id)
      })
    pending.set(row.id, task)
  }

  // -------------------------------------------------------------------------
  // Ingest
  // -------------------------------------------------------------------------

  async function ingestPath(input: {
    roomId: string
    sourcePath: string
    fileName: string
    mime: string
    kind: Attachment['kind']
    sizeBytes: number
  }): Promise<Attachment> {
    const sha256 = await hashFile(input.sourcePath)
    const reusable = repos.attachments
      .findBySha256(sha256)
      .find((row) => existsSync(absOf(row.stored_path)))

    if (reusable) {
      const created = repos.attachments.create({
        id: newId(),
        room_id: input.roomId,
        message_id: null,
        kind: reusable.kind,
        file_name: input.fileName,
        mime: input.mime || reusable.mime,
        size_bytes: input.sizeBytes,
        sha256,
        stored_path: reusable.stored_path,
        thumb_path: reusable.thumb_path,
        width: reusable.width,
        height: reusable.height,
        duration_ms: reusable.duration_ms,
        frames_json: reusable.frames_json,
        extracted_text: reusable.extracted_text,
        extract_status: reusable.extract_status,
        extract_note: reusable.extract_note,
      })
      return created
    }

    const ext = storageExt(input.fileName, input.mime)
    const shard = sha256.slice(0, 2)
    const relPath = `${shard}/${sha256}.${ext}`
    const absDest = absOf(relPath)
    await mkdir(dirname(absDest), { recursive: true })
    await copyStreamTo(input.sourcePath, absDest)

    const extractable = input.kind === 'file' && isExtractableDocument(input.fileName, input.mime)
    const created = repos.attachments.create({
      id: newId(),
      room_id: input.roomId,
      message_id: null,
      kind: input.kind,
      file_name: input.fileName,
      mime: input.mime,
      size_bytes: input.sizeBytes,
      sha256,
      stored_path: relPath,
      thumb_path: null,
      width: 0,
      height: 0,
      duration_ms: 0,
      frames_json: '[]',
      extracted_text: '',
      extract_status: input.kind === 'file' ? (extractable ? 'pending' : 'unsupported') : 'none',
      extract_note: '',
    })

    if (input.kind === 'image') {
      await processImageRow(created)
      return repos.attachments.get(created.id) ?? created
    }
    scheduleBackground(created)
    return repos.attachments.get(created.id) ?? created
  }

  const MAX_BATCH_FILES = 50

  async function addPaths(roomIdRaw: string, paths: string[]): Promise<AttachmentAddResult> {
    const roomId = requireRoomId(roomIdRaw)
    if (!Array.isArray(paths)) throw new AppError('INVALID_ARGUMENT', 'paths must be an array')
    const limits = getLimits()
    const counts = draftCounts(roomId)
    const accepted: AttachmentView[] = []
    const rejected: AttachmentReject[] = []

    for (const rawPath of paths.slice(0, MAX_BATCH_FILES)) {
      if (typeof rawPath !== 'string' || !rawPath) continue
      const fileName = safeFileName(rawPath)
      let sizeBytes = 0
      try {
        const info = await stat(rawPath)
        if (!info.isFile()) {
          rejected.push({ fileName, code: 'failed', detail: 'not_a_file' })
          continue
        }
        sizeBytes = info.size
      } catch {
        rejected.push({ fileName, code: 'failed', detail: 'missing' })
        continue
      }
      const mime = mimeForFileName(fileName)
      const kind = kindForFile(fileName, mime)
      const problem = checkLimits(fileName, kind, sizeBytes, limits, counts)
      if (problem) {
        rejected.push(problem)
        continue
      }
      try {
        const row = await ingestPath({
          roomId,
          sourcePath: rawPath,
          fileName,
          mime,
          kind,
          sizeBytes,
        })
        counts[kind] += 1
        accepted.push(toView(row))
      } catch (error) {
        logger.warn('attachment ingest failed', { fileName, error })
        rejected.push({ fileName, code: 'failed', detail: 'copy_failed' })
      }
    }
    if (accepted.length > 0) notifyChanged(roomId)
    return { accepted, rejected }
  }

  async function addBytes(input: AttachmentAddBytesInput): Promise<AttachmentAddResult> {
    if (!input || typeof input !== 'object') {
      throw new AppError('INVALID_ARGUMENT', 'input must be an object')
    }
    const roomId = requireRoomId(input.roomId)
    const fileName = safeFileName(typeof input.fileName === 'string' ? input.fileName : 'file')
    const raw = input.bytes
    if (!(raw instanceof Uint8Array)) {
      throw new AppError('INVALID_ARGUMENT', 'bytes must be a Uint8Array')
    }
    const sizeBytes = raw.byteLength
    const mime = mimeForFileName(fileName, input.mime)
    const kind = kindForFile(fileName, mime)
    const limits = getLimits()
    const counts = draftCounts(roomId)
    const problem = checkLimits(fileName, kind, sizeBytes, limits, counts)
    if (problem) return { accepted: [], rejected: [problem] }

    await mkdir(tempDir, { recursive: true })
    const tempPath = join(tempDir, `${newId()}.part`)
    try {
      await writeFile(tempPath, Buffer.from(raw))
      const row = await ingestPath({
        roomId,
        sourcePath: tempPath,
        fileName,
        mime,
        kind,
        sizeBytes,
      })
      notifyChanged(roomId)
      return { accepted: [toView(row)], rejected: [] }
    } catch (error) {
      logger.warn('attachment addBytes failed', { fileName, error })
      return { accepted: [], rejected: [{ fileName, code: 'failed', detail: 'copy_failed' }] }
    } finally {
      await unlink(tempPath).catch(() => undefined)
    }
  }

  // -------------------------------------------------------------------------
  // Drafts, cleanup, file access
  // -------------------------------------------------------------------------

  function listDrafts(roomId: string): AttachmentView[] {
    return repos.attachments.listDrafts(requireRoomId(roomId)).map(toView)
  }

  function getView(id: string): AttachmentView {
    return toView(requireRow(id))
  }

  async function removeStoredFiles(sha256: string): Promise<void> {
    if (!sha256) return
    const dir = join(baseDir, sha256.slice(0, 2))
    try {
      const entries = await readdir(dir)
      await Promise.all(
        entries
          .filter((name) => name.startsWith(`${sha256}.`))
          .map((name) => rm(join(dir, name), { force: true }).catch(() => undefined)),
      )
    } catch {
      // Directory missing: nothing to delete.
    }
  }

  async function releaseIfUnreferenced(shas: string[]): Promise<void> {
    for (const sha of new Set(shas)) {
      if (!sha) continue
      if (repos.attachments.countBySha256(sha) > 0) continue
      await removeStoredFiles(sha)
    }
  }

  async function discard(idRaw: string): Promise<void> {
    const row = requireRow(idRaw)
    if (row.message_id !== null) {
      throw new AppError('CONFLICT', 'attachment_attached')
    }
    const settle = pending.get(row.id)
    repos.attachments.remove(row.id)
    if (settle) await settle.catch(() => undefined)
    await releaseIfUnreferenced([row.sha256])
    notifyChanged(row.room_id)
  }

  function getStoredFile(idRaw: string): { absPath: string; fileName: string } {
    const row = requireRow(idRaw)
    const absPath = absOf(row.stored_path)
    if (!existsSync(absPath)) throw new AppError('NOT_FOUND', 'attachment file missing')
    return { absPath, fileName: row.file_name }
  }

  function resolveAppUrl(rawUrl: string): { path: string; mime: string; size: number } | null {
    try {
      const url = new URL(rawUrl)
      if (url.protocol !== 'app:' || url.hostname !== ATTACHMENT_URL_HOST) return null
      const decoded = decodeURIComponent(url.pathname)
      const segments = decoded.split('/').filter((segment) => segment.length > 0)
      if (segments.length === 0) return null
      for (const segment of segments) {
        if (
          segment === '.' ||
          segment === '..' ||
          segment.includes('\\') ||
          segment.includes('\0')
        ) {
          return null
        }
      }
      const absPath = resolve(baseDir, ...segments)
      const rootPrefix = baseDir.endsWith(sep) ? baseDir : `${baseDir}${sep}`
      const absComparable = process.platform === 'win32' ? absPath.toLowerCase() : absPath
      const rootComparable = process.platform === 'win32' ? rootPrefix.toLowerCase() : rootPrefix
      if (!absComparable.startsWith(rootComparable)) return null
      const info = statSync(absPath)
      if (!info.isFile()) return null
      return {
        path: absPath,
        mime: mimeForExt(extOf(absPath), 'application/octet-stream'),
        size: info.size,
      }
    } catch {
      return null
    }
  }

  // -------------------------------------------------------------------------
  // Prompt preparation
  // -------------------------------------------------------------------------

  async function waitForProcessing(ids: string[]): Promise<void> {
    for (;;) {
      const tasks = ids
        .map((id) => pending.get(id))
        .filter((task): task is Promise<void> => Boolean(task))
      if (tasks.length === 0) return
      await Promise.allSettled(tasks)
    }
  }

  async function awaitPending(): Promise<void> {
    for (;;) {
      const tasks = [...pending.values()]
      if (tasks.length === 0) return
      await Promise.allSettled(tasks)
    }
  }

  function readMediaPart(
    absPath: string,
    mime: string,
    width: number,
    height: number,
  ): Promise<PromptMediaPart | null> {
    return readFile(absPath)
      .then((data) =>
        data.length > 0 ? { mime, dataBase64: data.toString('base64'), width, height } : null,
      )
      .catch(() => null)
  }

  async function buildImagePrompt(row: Attachment, vision: boolean): Promise<PromptAttachment> {
    const width = row.width
    const height = row.height
    let media: PromptMediaPart[] = []

    if (vision) {
      const needsShrink = Math.max(width, height) > MODEL_IMAGE_MAX_EDGE
      const copyAbs = absOf(`${row.sha256.slice(0, 2)}/${row.sha256}.model.jpg`)
      let mediaPath = absOf(row.stored_path)
      let mediaMime = row.mime || 'image/png'
      let mediaWidth = width
      let mediaHeight = height
      if (needsShrink) {
        try {
          if (!existsSync(copyAbs)) await createModelCopy(mediaPath, copyAbs, MODEL_IMAGE_MAX_EDGE)
        } catch {
          // fall through to the original file
        }
        if (existsSync(copyAbs)) {
          const scaled = scaledImageSize(width, height, MODEL_IMAGE_MAX_EDGE)
          mediaPath = copyAbs
          mediaMime = 'image/jpeg'
          mediaWidth = scaled?.width ?? width
          mediaHeight = scaled?.height ?? height
        }
      }
      const part = await readMediaPart(mediaPath, mediaMime, mediaWidth, mediaHeight)
      if (part) media = [part]
    }

    const textBlock = imageTextBlock(row, vision, media.length > 0)
    const mediaTokens = media.reduce(
      (sum, part) => sum + imageTokenEstimate(part.width, part.height),
      0,
    )
    return {
      kind: 'image',
      fileName: row.file_name,
      textBlock,
      media,
      textTokens: estimateTokens(textBlock),
      mediaTokens,
      mediaCount: media.length,
      hasText: true,
    }
  }

  async function buildVideoPrompt(row: Attachment, vision: boolean): Promise<PromptAttachment> {
    const stored = parseStoredFrames(row.frames_json)
    const media: PromptMediaPart[] = []

    if (vision && stored.length > 0) {
      for (const frame of stored) {
        const part = await readMediaPart(absOf(frame.path), 'image/jpeg', frame.width, frame.height)
        if (part) media.push(part)
      }
    }

    const textBlock = videoTextBlock(row, vision, media.length, stored)
    const mediaTokens = media.reduce(
      (sum, part) => sum + imageTokenEstimate(part.width, part.height),
      0,
    )
    return {
      kind: 'video',
      fileName: row.file_name,
      textBlock,
      media,
      textTokens: estimateTokens(textBlock),
      mediaTokens,
      mediaCount: media.length,
      hasText: true,
    }
  }

  async function buildPromptAttachments(
    rows: Attachment[],
    opts: { vision: boolean; maxChars?: number },
  ): Promise<PromptAttachment[]> {
    const out: PromptAttachment[] = []
    for (const row of rows) {
      if (row.kind === 'image') out.push(await buildImagePrompt(row, opts.vision))
      else if (row.kind === 'video') out.push(await buildVideoPrompt(row, opts.vision))
      else out.push(estimatePromptAttachment(row, opts.vision))
    }
    return out
  }

  return {
    ffmpegAvailable: () => Boolean(ffmpegBinary && existsSync(ffmpegBinary)),
    limits: () => getLimits(),
    toView,
    listDrafts,
    getView,
    addPaths,
    addBytes,
    discard,
    getStoredFile,
    resolveAppUrl,
    waitForProcessing,
    buildPromptAttachments,
    releaseIfUnreferenced,
    awaitPending,
  }
}

let singleton: AttachmentService | null = null

export function initAttachmentService(db: MarlDatabase): void {
  singleton = createAttachmentService({
    db,
    baseDir: APP_PATHS.attachments,
    onChanged: (roomId) => {
      broadcastToAll(IPC_CHANNELS.attachmentsChanged, { roomId })
    },
  })
  if (singleton.ffmpegAvailable()) {
    logger.info('ffmpeg available for video keyframes')
  } else {
    logger.warn('ffmpeg unavailable; videos will be sent as metadata only')
  }
}

export function getAttachmentService(): AttachmentService {
  if (!singleton) throw new Error('attachment service not initialised')
  return singleton
}

export function __setAttachmentServiceForTests(service: AttachmentService | null): void {
  singleton = service
}
