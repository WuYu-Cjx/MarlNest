/**
 * Document text extraction (S30).
 *
 * - Plain text / Markdown / CSV / JSON / code: BOM + UTF-8 / GB18030 detection.
 * - PDF: text layer via pdf-parse (scanned PDFs yield status `empty`).
 * - DOCX: mammoth HTML → structured text (paragraphs + tables).
 * - XLSX: SheetJS, one section per sheet, CSV-like rows.
 * - PPTX: JSZip + slide XML (paragraphs and table rows, in document order).
 *
 * The result is stored in `attachments.extracted_text`; text longer than
 * `maxAttachmentChars` is truncated and marked `truncated`.
 */
import JSZip from 'jszip'
import mammoth from 'mammoth'
import pdfParse from 'pdf-parse/lib/pdf-parse.js'
import * as XLSX from 'xlsx'
import type { AttachmentExtractStatus } from '@shared/attachments'
import { extOf, isTextLikeExt } from './mime'

export interface ExtractOutcome {
  status: AttachmentExtractStatus
  text: string
  note: string
}

export interface ExtractInput {
  buffer: Buffer
  fileName: string
  mime: string
  maxChars: number
}

const BIN_EXTS_WITHOUT_TEXT = new Set([
  'zip',
  'exe',
  'dll',
  'psd',
  'rar',
  '7z',
  'gz',
  'tar',
  'mp3',
  'wav',
  'flac',
])

/** True when `extractDocument` knows how to pull text out of this file type. */
export function isExtractableDocument(fileName: string, mime: string): boolean {
  const ext = extOf(fileName)
  if (ext === 'pdf' || ext === 'docx' || ext === 'xlsx' || ext === 'pptx') return true
  if (ext && isTextLikeExt(ext)) return true
  const type = (mime ?? '').toLowerCase()
  return (
    type.startsWith('text/') ||
    type === 'application/json' ||
    type === 'application/xml' ||
    type === 'application/x-ndjson'
  )
}

export function decodeTextBuffer(buffer: Buffer): string {
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(buffer.subarray(3))
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(buffer.subarray(2))
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(buffer.subarray(2))
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    // Not valid UTF-8: try GB18030 (common for Chinese text exports).
  }
  try {
    return new TextDecoder('gb18030', { fatal: true }).decode(buffer)
  } catch {
    return new TextDecoder('utf-8').decode(buffer)
  }
}

function looksBinary(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, Math.min(buffer.length, 4096))
  let zeros = 0
  for (const byte of sample) {
    if (byte === 0) zeros += 1
  }
  return sample.length > 0 && zeros / sample.length > 0.05
}

export function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_match, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_match, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
}

export function htmlToText(html: string): string {
  let text = html
  text = text.replace(/<br\s*\/?>/gi, '\n')
  text = text.replace(/<\/(td|th)>/gi, ' | ')
  text = text.replace(/<\/tr>/gi, '\n')
  text = text.replace(/<li[^>]*>/gi, '- ')
  text = text.replace(/<\/(p|div|li|h[1-6]|table|thead|tbody|blockquote|pre|ul|ol)>/gi, '\n')
  text = text.replace(/<[^>]+>/g, '')
  text = decodeXmlEntities(text)
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .map((line) => line.replace(/\s*\|\s*$/, '').trim())
    .filter((line, index, list) => line.length > 0 || (index > 0 && list[index - 1]?.length > 0))
  return lines.join('\n').trim()
}

function normalizeExtracted(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function truncate(
  text: string,
  maxChars: number,
): { text: string; truncated: boolean; total: number } {
  const chars = Array.from(text)
  const limit = Math.max(1, Math.floor(maxChars))
  if (chars.length <= limit) return { text, truncated: false, total: chars.length }
  const kept = chars.slice(0, limit).join('')
  return {
    text: `${kept}\n…[truncated: ${chars.length} chars total]`,
    truncated: true,
    total: chars.length,
  }
}

async function extractPdf(buffer: Buffer): Promise<ExtractOutcome> {
  // pdf.js 1.10 ignores a typed-array's byteOffset; small Node Buffers come
  // from the shared pool with a non-zero offset, so hand it a standalone copy.
  const standalone = new Uint8Array(buffer.length)
  standalone.set(buffer)
  const parsed = await pdfParse(standalone)
  const text = normalizeExtracted(parsed.text ?? '')
  if (!text) {
    return { status: 'empty', text: '', note: 'scanned' }
  }
  return { status: 'done', text, note: '' }
}

async function extractDocx(buffer: Buffer): Promise<string> {
  const html = await mammoth.convertToHtml({ buffer })
  const text = htmlToText(html.value ?? '')
  if (text) return text
  const raw = await mammoth.extractRawText({ buffer })
  return normalizeExtracted(raw.value ?? '')
}

function extractXlsx(buffer: Buffer): string {
  const workbook = XLSX.read(buffer, { type: 'buffer' })
  const sections: string[] = []
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name]
    if (!sheet) continue
    const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false })
    const rows = csv
      .split(/\r?\n/)
      .map((row) => row.replace(/,+$/g, '').trimEnd())
      .filter((row) => row.replace(/,/g, '').trim().length > 0)
    if (rows.length === 0) continue
    sections.push(`## Sheet: ${name}\n${rows.join('\n')}`)
  }
  return sections.join('\n\n').trim()
}

function xmlRunsToText(fragment: string): string {
  const withBreaks = fragment.replace(/<a:br\s*\/?>/g, '\n')
  let out = ''
  const pattern = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g
  let match = pattern.exec(withBreaks)
  while (match) {
    out += decodeXmlEntities(match[1] ?? '')
    match = pattern.exec(withBreaks)
  }
  return out
}

export function parseSlideXml(xml: string): string[] {
  const lines: string[] = []
  // Walk tables and paragraphs in document order; tables consume their
  // inner paragraphs so rows are not duplicated as standalone paragraphs.
  const block = /<a:tbl>[\s\S]*?<\/a:tbl>|<a:p(?:\s[^>]*)?>[\s\S]*?<\/a:p>/g
  let match = block.exec(xml)
  while (match) {
    const chunk = match[0]
    if (chunk.startsWith('<a:tbl>')) {
      const rowPattern = /<a:tr(?:\s[^>]*)?>([\s\S]*?)<\/a:tr>/g
      let row = rowPattern.exec(chunk)
      while (row) {
        const cells: string[] = []
        const cellPattern = /<a:tc(?:\s[^>]*)?>([\s\S]*?)<\/a:tc>/g
        let cell = cellPattern.exec(row[1] ?? '')
        while (cell) {
          cells.push(
            xmlRunsToText(cell[1] ?? '')
              .replace(/\s+/g, ' ')
              .trim(),
          )
          cell = cellPattern.exec(row[1] ?? '')
        }
        if (cells.some((value) => value.length > 0)) {
          lines.push(`| ${cells.join(' | ')} |`)
        }
        row = rowPattern.exec(chunk)
      }
    } else {
      const text = xmlRunsToText(chunk).trim()
      if (text) {
        for (const line of text.split(/\r?\n/)) {
          const trimmed = line.trim()
          if (trimmed) lines.push(trimmed)
        }
      }
    }
    match = block.exec(xml)
  }
  return lines
}

async function extractPptx(buffer: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer)
  const slides = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((left, right) => {
      const a = Number(/slide(\d+)\.xml$/.exec(left)?.[1] ?? 0)
      const b = Number(/slide(\d+)\.xml$/.exec(right)?.[1] ?? 0)
      return a - b
    })
  const sections: string[] = []
  for (let index = 0; index < slides.length; index += 1) {
    const name = slides[index]!
    const entry = zip.files[name]
    if (!entry) continue
    const xml = await entry.async('string')
    const lines = parseSlideXml(xml)
    if (lines.length === 0) continue
    sections.push(`## Slide ${index + 1}\n${lines.join('\n')}`)
  }
  return sections.join('\n\n').trim()
}

export async function extractDocument(input: ExtractInput): Promise<ExtractOutcome> {
  const ext = extOf(input.fileName)
  const mime = input.mime.toLowerCase()
  const isText =
    isTextLikeExt(ext) ||
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime === 'application/x-ndjson'

  try {
    let raw = ''
    if (ext === 'pdf' || mime === 'application/pdf') {
      const outcome = await extractPdf(input.buffer)
      if (outcome.status !== 'done') return outcome
      raw = outcome.text
    } else if (ext === 'docx') {
      raw = await extractDocx(input.buffer)
    } else if (ext === 'xlsx') {
      raw = extractXlsx(input.buffer)
    } else if (ext === 'pptx') {
      raw = await extractPptx(input.buffer)
    } else if (isText) {
      if (BIN_EXTS_WITHOUT_TEXT.has(ext)) {
        return { status: 'unsupported', text: '', note: '' }
      }
      if (looksBinary(input.buffer)) {
        return { status: 'unsupported', text: '', note: 'binary' }
      }
      raw = normalizeExtracted(decodeTextBuffer(input.buffer))
    } else {
      return { status: 'unsupported', text: '', note: '' }
    }

    const cleaned = normalizeExtracted(raw)
    if (!cleaned) return { status: 'empty', text: '', note: 'empty' }
    const cut = truncate(cleaned, input.maxChars)
    if (cut.truncated) {
      return { status: 'truncated', text: cut.text, note: String(cut.total) }
    }
    return { status: 'done', text: cut.text, note: '' }
  } catch (error) {
    return {
      status: 'failed',
      text: '',
      note: error instanceof Error ? error.message.slice(0, 200) : 'extract failed',
    }
  }
}
