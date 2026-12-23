/**
 * Video probing + keyframe extraction with the bundled ffmpeg binary (S31).
 *
 * - Duration and resolution come from ffmpeg's `-i` banner (no ffprobe).
 * - Four evenly spaced JPEG frames (≤768px) are extracted; each frame is
 *   independent, so one failure only drops that frame.
 * - When ffmpeg is missing (`ffmpegPath: null` or a deleted binary) callers
 *   degrade to metadata-only instead of blocking the send.
 */
import { spawn } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import ffmpegStatic from 'ffmpeg-static'
import { frameTimestamps, scaledImageSize, VIDEO_FRAME_MAX_EDGE } from '@shared/attachments'

export interface VideoMetadata {
  durationMs: number
  width: number
  height: number
  hasVideo: boolean
}

export interface ExtractedFrame {
  /** Absolute path of the written JPEG. */
  absPath: string
  timeMs: number
  width: number
  height: number
}

export interface FfmpegRunResult {
  code: number | null
  stderr: string
  stdout: string
  timedOut: boolean
  error?: string
}

const PROBE_TIMEOUT_MS = 10_000
const FRAME_TIMEOUT_MS = 20_000
const MAX_CAPTURE_CHARS = 512 * 1024

/** Resolve the ffmpeg executable: explicit override → env → ffmpeg-static. */
export function resolveFfmpegBinary(override?: string | null): string | null {
  if (override === null) return null
  if (typeof override === 'string') return fileExists(override) ? override : null
  const env = process.env.MARL_FFMPEG_PATH
  if (env === '') return null
  if (env && fileExists(env)) return env
  const bundled = ffmpegStatic
  return bundled && fileExists(bundled) ? bundled : null
}

function fileExists(path: string): boolean {
  try {
    return Boolean(path) && existsSync(path) && statSync(path).isFile()
  } catch {
    return false
  }
}

export function runFfmpeg(
  binary: string,
  args: string[],
  timeoutMs: number,
): Promise<FfmpegRunResult> {
  return new Promise((resolve) => {
    let stderr = ''
    let stdout = ''
    let timedOut = false
    let settled = false
    const finish = (result: FfmpegRunResult): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(result)
    }
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(binary, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      resolve({
        code: -1,
        stderr: '',
        stdout: '',
        timedOut: false,
        error: error instanceof Error ? error.message : String(error),
      })
      return
    }
    const timer = setTimeout(() => {
      timedOut = true
      try {
        child.kill('SIGKILL')
      } catch {
        // ignore
      }
    }, timeoutMs)
    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length < MAX_CAPTURE_CHARS) stdout += chunk.toString('utf8')
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < MAX_CAPTURE_CHARS) stderr += chunk.toString('utf8')
    })
    child.on('error', (error) => {
      finish({ code: -1, stderr, stdout, timedOut, error: error.message })
    })
    child.on('close', (code) => {
      finish({ code, stderr, stdout, timedOut })
    })
  })
}

/** Parse ffmpeg's `-i` banner: `Duration: hh:mm:ss.xx` and the first video stream size. */
export function parseFfmpegProbe(text: string): VideoMetadata {
  let durationMs = 0
  const duration = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text)
  if (duration) {
    const hours = Number(duration[1])
    const minutes = Number(duration[2])
    const seconds = Number(duration[3])
    if (Number.isFinite(hours) && Number.isFinite(minutes) && Number.isFinite(seconds)) {
      durationMs = Math.round((hours * 3600 + minutes * 60 + seconds) * 1000)
    }
  }
  let width = 0
  let height = 0
  let hasVideo = false
  for (const line of text.split(/\r?\n/)) {
    if (!/Stream #\d+:\d+.*:\s*Video:/.test(line)) continue
    hasVideo = true
    const size = /(?<![0-9A-Za-z])(\d{2,5})x(\d{2,5})(?![0-9A-Za-z])/.exec(line)
    if (size) {
      width = Number(size[1])
      height = Number(size[2])
      break
    }
  }
  return { durationMs, width, height, hasVideo }
}

export async function probeVideo(binary: string, inputPath: string): Promise<VideoMetadata> {
  const result = await runFfmpeg(binary, ['-hide_banner', '-i', inputPath], PROBE_TIMEOUT_MS)
  return parseFfmpegProbe(result.stderr)
}

export interface ExtractFramesOptions {
  maxEdge?: number
  count?: number
  /** Map frame index → absolute output path. */
  outputPathFor: (index: number) => string
}

export async function extractVideoFrames(
  binary: string,
  inputPath: string,
  meta: VideoMetadata,
  options: ExtractFramesOptions,
): Promise<ExtractedFrame[]> {
  if (!meta.durationMs || meta.durationMs <= 0) return []
  const maxEdge = options.maxEdge ?? VIDEO_FRAME_MAX_EDGE
  const stamps = frameTimestamps(meta.durationMs, options.count)
  const scaled = scaledImageSize(meta.width, meta.height, maxEdge)
  const frameWidth = scaled?.width ?? meta.width
  const frameHeight = scaled?.height ?? meta.height
  const frames: ExtractedFrame[] = []

  for (let index = 0; index < stamps.length; index += 1) {
    const timeMs = stamps[index]!
    const absPath = options.outputPathFor(index)
    const seconds = (timeMs / 1000).toFixed(3)
    const filter = `scale='min(${maxEdge},iw)':-2`
    const result = await runFfmpeg(
      binary,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-ss',
        seconds,
        '-i',
        inputPath,
        '-frames:v',
        '1',
        '-vf',
        filter,
        '-q:v',
        '3',
        absPath,
      ],
      FRAME_TIMEOUT_MS,
    )
    let written = false
    try {
      written = existsSync(absPath) && statSync(absPath).size > 0
    } catch {
      written = false
    }
    if (result.code === 0 && !result.timedOut && written) {
      frames.push({
        absPath,
        timeMs,
        width: frameWidth,
        height: frameHeight,
      })
    }
  }
  return frames
}
