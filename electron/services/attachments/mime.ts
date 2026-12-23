/**
 * Extension / MIME / attachment-kind detection for the attachment pipeline
 * (S27–S31). Pure lookup tables — no I/O, no Electron imports.
 */
import type { AttachmentKind } from '@shared/types'

export const IMAGE_EXTS = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'bmp',
  'avif',
  'tif',
  'tiff',
])

export const VIDEO_EXTS = new Set(['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v', 'mpeg', 'mpg'])

export const DOCUMENT_EXTS = new Set([
  'txt',
  'md',
  'markdown',
  'csv',
  'tsv',
  'json',
  'jsonl',
  'xml',
  'yaml',
  'yml',
  'html',
  'htm',
  'css',
  'scss',
  'less',
  'js',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'jsx',
  'py',
  'java',
  'kt',
  'go',
  'rs',
  'c',
  'h',
  'cc',
  'cpp',
  'hpp',
  'cs',
  'rb',
  'php',
  'swift',
  'sh',
  'bash',
  'zsh',
  'ps1',
  'bat',
  'sql',
  'ini',
  'toml',
  'conf',
  'log',
  'env',
  'gitignore',
  'pdf',
  'docx',
  'xlsx',
  'pptx',
])

export const TEXT_PLAIN_EXTS = new Set(
  [...DOCUMENT_EXTS].filter((ext) => !['pdf', 'docx', 'xlsx', 'pptx'].includes(ext)),
)

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  avif: 'image/avif',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  mp4: 'video/mp4',
  m4v: 'video/x-m4v',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  mpeg: 'video/mpeg',
  mpg: 'video/mpeg',
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  json: 'application/json',
  jsonl: 'application/x-ndjson',
  xml: 'application/xml',
  yaml: 'text/yaml',
  yml: 'text/yaml',
  html: 'text/html',
  htm: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  cjs: 'text/javascript',
  ts: 'text/typescript',
  tsx: 'text/typescript',
  jsx: 'text/javascript',
  py: 'text/x-python',
  java: 'text/x-java',
  go: 'text/x-go',
  rs: 'text/x-rust',
  c: 'text/x-c',
  h: 'text/x-c',
  cpp: 'text/x-c++',
  hpp: 'text/x-c++',
  cs: 'text/x-csharp',
  rb: 'text/x-ruby',
  php: 'text/x-php',
  sh: 'text/x-shellscript',
  sql: 'text/x-sql',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
}

const MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/avif': 'avif',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'video/x-matroska': 'mkv',
  'video/x-msvideo': 'avi',
  'application/pdf': 'pdf',
}

/** Lower-case extension without the dot; `''` when absent. */
export function extOf(fileName: string): string {
  const base = fileName.replace(/\\/g, '/').split('/').pop() ?? ''
  const dot = base.lastIndexOf('.')
  if (dot <= 0 || dot === base.length - 1) return ''
  const raw = base.slice(dot + 1).toLowerCase()
  return /^[a-z0-9]{1,12}$/.test(raw) ? raw : ''
}

export function mimeForExt(ext: string, fallback = 'application/octet-stream'): string {
  return MIME_BY_EXT[ext.toLowerCase()] ?? fallback
}

/** Resolve a MIME type from an explicit header value or the file extension. */
export function mimeForFileName(fileName: string, explicit?: string | null): string {
  const given = explicit?.trim().toLowerCase()
  if (given && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(given)) return given
  const ext = extOf(fileName)
  return ext ? mimeForExt(ext) : fallbackMimeForUnknown()
}

function fallbackMimeForUnknown(): string {
  return 'application/octet-stream'
}

export function extForMime(mime: string): string {
  return MIME_EXT[mime.toLowerCase()] ?? ''
}

/** Decide the attachment category (image / video / file) from name + mime. */
export function kindForFile(fileName: string, mime?: string | null): AttachmentKind {
  const ext = extOf(fileName)
  const lower = (mime ?? '').toLowerCase()
  if (IMAGE_EXTS.has(ext) || lower.startsWith('image/')) return 'image'
  if (VIDEO_EXTS.has(ext) || lower.startsWith('video/')) return 'video'
  return 'file'
}

export function isTextLikeExt(ext: string): boolean {
  return TEXT_PLAIN_EXTS.has(ext.toLowerCase())
}

/** Format tag for the `mime` column when the OS gives no useful type. */
export function storageExt(fileName: string, mime: string): string {
  const fromName = extOf(fileName)
  if (fromName) return fromName
  const fromMime = extForMime(mime)
  return fromMime || 'bin'
}
