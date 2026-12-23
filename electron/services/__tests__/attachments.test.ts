/**
 * S27–S31: attachment pipeline tests.
 *
 * Covers content-addressed storage + dedupe/refcounting, draft lifecycle,
 * `app://` resolution safety, per-kind limits, image probing/thumbnail/2048px
 * shrink, document text extraction (txt/md/pdf/docx/xlsx/pptx/scanned pdf),
 * video probing + 4 keyframes with a real ffmpeg binary, the ffmpeg-disabled
 * fallback and the chat integration (multimodal parts, context breakdown,
 * attached-draft discard guard, cleanup on message delete).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import sharp from 'sharp'
import * as XLSX from 'xlsx'
import { openDatabase } from '../db'
import { createRepositories } from '../db/repositories'
import { createAttachmentService, estimatePromptAttachment, parseStoredFrames } from '../attachment'
import { extractDocument, parseSlideXml } from '../attachments/extract'
import { parseFfmpegProbe, resolveFfmpegBinary, runFfmpeg } from '../attachments/video'
import { createChatService } from '../chat'
import type { ChatWithModelRequest, LlmService } from '../llm'
import {
  ATTACHMENT_LIMIT_DEFAULTS,
  imageTokenEstimate,
  type AttachmentLimits,
} from '@shared/attachments'

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

async function makePng(path: string, width: number, height: number, rgb = 40): Promise<void> {
  await sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: rgb, g: 120, b: 220, alpha: 1 },
    },
  })
    .png()
    .toFile(path)
}

function makePdf(contentStream: string): Buffer {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(contentStream)} >>\nstream\n${contentStream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets: number[] = [0]
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf))
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`
  })
  const xrefOffset = Buffer.byteLength(pdf)
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let index = 1; index <= objects.length; index += 1) {
    pdf += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}

async function makeDocx(): Promise<Buffer> {
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '</Types>',
  )
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>',
  )
  zip.file(
    'word/document.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:r><w:t>Quarterly report paragraph.</w:t></w:r></w:p>' +
      '<w:tbl><w:tr>' +
      '<w:tc><w:p><w:r><w:t>Cell A</w:t></w:r></w:p></w:tc>' +
      '<w:tc><w:p><w:r><w:t>Cell B</w:t></w:r></w:p></w:tc>' +
      '</w:tr></w:tbl>' +
      '</w:body></w:document>',
  )
  return zip.generateAsync({ type: 'nodebuffer' })
}

function makeXlsx(): Buffer {
  const workbook = XLSX.utils.book_new()
  const sheet = XLSX.utils.aoa_to_sheet([
    ['name', 'amount'],
    ['alpha', 12],
    ['beta', 30],
  ])
  XLSX.utils.book_append_sheet(workbook, sheet, 'Budget')
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer
}

async function makePptx(): Promise<Buffer> {
  const zip = new JSZip()
  zip.file(
    'ppt/slides/slide1.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" ' +
      'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree>' +
      '<a:p><a:r><a:t>Slide one text</a:t></a:r></a:p>' +
      '<a:tbl><a:tr>' +
      '<a:tc><a:txBody><a:p><a:r><a:t>Q1</a:t></a:r></a:p></a:txBody></a:tc>' +
      '<a:tc><a:txBody><a:p><a:r><a:t>42</a:t></a:r></a:p></a:txBody></a:tc>' +
      '</a:tr></a:tbl>' +
      '</p:spTree></p:cSld></p:sld>',
  )
  return zip.generateAsync({ type: 'nodebuffer' })
}

interface Harness {
  dir: string
  baseDir: string
  db: ReturnType<typeof openDatabase>
  repos: ReturnType<typeof createRepositories>
  roomId: string
  service: ReturnType<typeof createAttachmentService>
  close: () => void
}

function makeHarness(
  options: { limits?: Partial<AttachmentLimits>; ffmpegPath?: string | null } = {},
): Harness {
  const dir = mkdtempSync(join(tmpdir(), 'marl-attach-'))
  const baseDir = join(dir, 'attachments')
  const db = openDatabase(':memory:')
  const repos = createRepositories(db)
  const room = repos.rooms.create({
    type: 'direct',
    name: 'Attachment tests',
    max_rounds: 0,
    token_budget: 0,
  })
  const limits: AttachmentLimits = { ...ATTACHMENT_LIMIT_DEFAULTS, ...options.limits }
  const service = createAttachmentService({
    db,
    baseDir,
    ffmpegPath: options.ffmpegPath === undefined ? null : options.ffmpegPath,
    getLimits: () => limits,
  })
  return {
    dir,
    baseDir,
    db,
    repos,
    roomId: room.id,
    service,
    close: () => {
      db.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

async function waitUntil(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('timed out waiting for condition')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

// ---------------------------------------------------------------------------
// S27: storage, dedupe, refcount, drafts, app:// protocol
// ---------------------------------------------------------------------------

test('S27: attachments dedupe by sha256, reference-count files and only discard drafts', async () => {
  const h = makeHarness()
  try {
    const pngPath = join(h.dir, 'photo.png')
    await makePng(pngPath, 64, 48)
    const first = await h.service.addPaths(h.roomId, [pngPath])
    assert.equal(first.rejected.length, 0)
    assert.equal(first.accepted.length, 1)
    const view = first.accepted[0]!
    assert.equal(view.kind, 'image')
    assert.equal(view.fileName, 'photo.png')
    assert.equal(view.mime, 'image/png')
    assert.equal(view.width, 64)
    assert.equal(view.height, 48)
    assert.equal(view.messageId, null)
    assert.ok(view.thumbUrl?.startsWith('app://attachments/'))
    const stored = h.service.getStoredFile(view.id)
    assert.ok(existsSync(stored.absPath))
    assert.equal(stored.fileName, 'photo.png')

    // app:// URLs resolve only inside the attachment directory.
    const resolved = h.service.resolveAppUrl(view.thumbUrl!)
    assert.ok(resolved && existsSync(resolved.path))
    assert.equal(resolved?.mime, 'image/webp')
    assert.equal(h.service.resolveAppUrl('app://attachments/..%2F..%2Fpackage.json'), null)
    assert.equal(h.service.resolveAppUrl('app://attachments/%2e%2e/secret.txt'), null)
    assert.equal(h.service.resolveAppUrl('app://other/aa/bb.png'), null)
    assert.equal(h.service.resolveAppUrl('file:///C:/Windows/win.ini'), null)

    const row = h.repos.attachments.get(view.id)!
    const shardDir = join(h.baseDir, row.sha256.slice(0, 2))
    const before = readdirSync(shardDir).sort()
    assert.deepEqual(before, [`${row.sha256}.png`, `${row.sha256}.thumb.webp`])

    // Same bytes again: a second row pointing at the same stored file.
    const second = await h.service.addPaths(h.roomId, [pngPath])
    const view2 = second.accepted[0]!
    assert.notEqual(view2.id, view.id)
    const row2 = h.repos.attachments.get(view2.id)!
    assert.equal(row2.stored_path, row.stored_path)
    assert.equal(row2.sha256, row.sha256)
    assert.deepEqual(readdirSync(shardDir).sort(), before)
    assert.equal(h.service.listDrafts(h.roomId).length, 2)

    // Discarding one row keeps the shared file; the last reference deletes it.
    await h.service.discard(view.id)
    assert.ok(existsSync(stored.absPath))
    assert.equal(h.service.listDrafts(h.roomId).length, 1)
    await h.service.discard(view2.id)
    assert.equal(existsSync(stored.absPath), false)
    assert.deepEqual(existsSync(shardDir) ? readdirSync(shardDir) : [], [])
    assert.equal(h.service.listDrafts(h.roomId).length, 0)

    // Rows already attached to a message are not drafts anymore.
    const third = await h.service.addPaths(h.roomId, [pngPath])
    const message = h.repos.messages.create({
      room_id: h.roomId,
      role: 'user',
      content: 'hi',
      thinking: '',
      status: 'done',
      tokens_in: 0,
      tokens_out: 0,
      ttft_ms: 0,
      latency_ms: 0,
      cost_usd: 0,
    })
    h.repos.attachments.attachToMessage(third.accepted[0]!.id, message.id)
    await assert.rejects(h.service.discard(third.accepted[0]!.id), (error: unknown) => {
      assert.equal((error as { code?: string }).code, 'CONFLICT')
      assert.equal((error as Error).message, 'attachment_attached')
      return true
    })
  } finally {
    h.close()
  }
})

// ---------------------------------------------------------------------------
// S28: limits + pasted bytes
// ---------------------------------------------------------------------------

test('S28: enforces count, size and emptiness limits per kind; accepts pasted bytes', async () => {
  const h = makeHarness({
    limits: { imageMaxMb: 1, fileMaxMb: 1, maxImages: 2, maxFiles: 1 },
  })
  try {
    const pngPath = join(h.dir, 'one.png')
    await makePng(pngPath, 32, 32)
    const first = await h.service.addPaths(h.roomId, [pngPath, pngPath])
    assert.equal(first.accepted.length, 2)
    assert.equal(h.service.listDrafts(h.roomId).length, 2)
    const overImages = await h.service.addPaths(h.roomId, [pngPath])
    assert.equal(overImages.accepted.length, 0)
    assert.deepEqual(overImages.rejected, [
      { fileName: 'one.png', code: 'too_many', kind: 'image', limit: 2 },
    ])

    // Free one image slot, then exercise addBytes on the image kind.
    await h.service.discard(first.accepted[0]!.id)
    const pngBytes = new Uint8Array(readFileSync(pngPath))
    const pasted = await h.service.addBytes({
      roomId: h.roomId,
      fileName: 'pasted-20261220.png',
      mime: 'image/png',
      bytes: pngBytes,
    })
    assert.equal(pasted.accepted.length, 1)
    assert.equal(pasted.accepted[0]!.kind, 'image')
    assert.equal(pasted.accepted[0]!.fileName, 'pasted-20261220.png')
    assert.equal(pasted.accepted[0]!.width, 32)
    const overBytes = await h.service.addBytes({
      roomId: h.roomId,
      fileName: 'pasted-20261220.png',
      bytes: pngBytes,
    })
    assert.equal(overBytes.accepted.length, 0)
    assert.equal(overBytes.rejected[0]?.code, 'too_many')
    assert.equal(overBytes.rejected[0]?.limit, 2)

    // Document count limit.
    const txt1 = join(h.dir, 'doc1.txt')
    const txt2 = join(h.dir, 'doc2.txt')
    writeFileSync(txt1, 'first document')
    writeFileSync(txt2, 'second document')
    const docs = await h.service.addPaths(h.roomId, [txt1, txt2])
    assert.equal(docs.accepted.length, 1)
    assert.deepEqual(docs.rejected, [
      { fileName: 'doc2.txt', code: 'too_many', kind: 'file', limit: 1 },
    ])
    await h.service.discard(docs.accepted[0]!.id)

    // Empty bytes are rejected before hitting the disk.
    const emptyBytes = await h.service.addBytes({
      roomId: h.roomId,
      fileName: 'paste.txt',
      bytes: new Uint8Array(0),
    })
    assert.equal(emptyBytes.rejected[0]?.code, 'empty')

    // Size / empty / missing / directory rejections for dropped paths.
    const big = join(h.dir, 'big.txt')
    writeFileSync(big, Buffer.alloc(1024 * 1024 + 8, 0x61))
    const empty = join(h.dir, 'empty.txt')
    writeFileSync(empty, '')
    const missing = join(h.dir, 'missing.txt')
    const folder = join(h.dir, 'folder.txt')
    mkdirSync(folder)
    const checked = await h.service.addPaths(h.roomId, [big, empty, missing, folder])
    assert.equal(checked.accepted.length, 0)
    assert.deepEqual(
      checked.rejected.map((item) => [item.fileName, item.code]),
      [
        ['big.txt', 'too_large'],
        ['empty.txt', 'empty'],
        ['missing.txt', 'failed'],
        ['folder.txt', 'failed'],
      ],
    )
    assert.equal(checked.rejected[0]!.limitMb, 1)
  } finally {
    h.close()
  }
})

// ---------------------------------------------------------------------------
// S29: image pipeline
// ---------------------------------------------------------------------------

test('S29: large images shrink to 2048px parts for vision models and degrade for text-only models', async () => {
  const h = makeHarness()
  try {
    const bigPath = join(h.dir, 'panorama.png')
    await makePng(bigPath, 3000, 1500)
    const added = await h.service.addPaths(h.roomId, [bigPath])
    assert.equal(added.rejected.length, 0)
    const view = added.accepted[0]!
    assert.equal(view.width, 3000)
    assert.equal(view.height, 1500)
    assert.ok(view.thumbUrl)
    const thumb = h.service.resolveAppUrl(view.thumbUrl!)
    assert.ok(thumb && existsSync(thumb.path))
    assert.ok(statSync(thumb.path).size > 0)
    assert.ok(statSync(thumb.path).size < 100 * 1024)

    const row = h.repos.attachments.get(view.id)!
    const modelCopyPath = join(h.baseDir, row.sha256.slice(0, 2), `${row.sha256}.model.jpg`)
    assert.ok(existsSync(modelCopyPath))

    const prompt = (await h.service.buildPromptAttachments([row], { vision: true }))[0]!
    assert.equal(prompt.kind, 'image')
    assert.equal(prompt.mediaCount, 1)
    assert.equal(prompt.media.length, 1)
    assert.equal(prompt.media[0]!.mime, 'image/jpeg')
    assert.equal(prompt.media[0]!.width, 2048)
    assert.equal(prompt.media[0]!.height, 1024)
    assert.ok(prompt.media[0]!.dataBase64.length > 100)
    assert.ok(prompt.textTokens > 0)
    assert.equal(prompt.mediaTokens, imageTokenEstimate(2048, 1024))
    assert.ok(prompt.textBlock.includes('[附件: panorama.png]'))
    assert.ok(prompt.textBlock.includes('3000x1500'))
    assert.equal(prompt.hasText, true)

    // Synchronous estimate mirrors the media tokens without disk access.
    const estimated = estimatePromptAttachment(row, true)
    assert.equal(estimated.mediaTokens, prompt.mediaTokens)
    assert.equal(estimated.mediaCount, 1)

    // Text-only model: metadata block, no image payload.
    const blind = (await h.service.buildPromptAttachments([row], { vision: false }))[0]!
    assert.equal(blind.media.length, 0)
    assert.equal(blind.mediaCount, 0)
    assert.equal(blind.mediaTokens, 0)
    assert.ok(blind.textBlock.includes('cannot view images'))
  } finally {
    h.close()
  }
})

// ---------------------------------------------------------------------------
// S30: document extraction
// ---------------------------------------------------------------------------

test('S30: text extraction detects encodings, rejects binary and truncates with a note', async () => {
  const utf8 = await extractDocument({
    buffer: Buffer.from('\ufeffHello 世界'),
    fileName: 'hello.txt',
    mime: 'text/plain',
    maxChars: 1000,
  })
  assert.equal(utf8.status, 'done')
  assert.equal(utf8.text, 'Hello 世界')

  // GBK/GB18030 bytes for "中文测试".
  const gbk = await extractDocument({
    buffer: Buffer.from([0xd6, 0xd0, 0xce, 0xc4, 0xb2, 0xe2, 0xca, 0xd4]),
    fileName: 'legacy.txt',
    mime: 'text/plain',
    maxChars: 1000,
  })
  assert.equal(gbk.status, 'done')
  assert.equal(gbk.text, '中文测试')

  const binary = await extractDocument({
    buffer: Buffer.from([0x00, 0x01, 0x00, 0x02, 0x00, 0x03, 0x00, 0x04]),
    fileName: 'mystery.txt',
    mime: 'text/plain',
    maxChars: 1000,
  })
  assert.equal(binary.status, 'unsupported')
  assert.equal(binary.note, 'binary')

  const long = Array.from({ length: 60 }, (_, index) =>
    String.fromCharCode(97 + (index % 26)),
  ).join('')
  const cut = await extractDocument({
    buffer: Buffer.from(long),
    fileName: 'long.txt',
    mime: 'text/plain',
    maxChars: 10,
  })
  assert.equal(cut.status, 'truncated')
  assert.equal(cut.note, '60')
  assert.equal(cut.text, `${long.slice(0, 10)}\n…[truncated: 60 chars total]`)

  const slides = parseSlideXml(
    '<p:sld xmlns:a="a"><a:p><a:r><a:t>Title &amp; intro</a:t></a:r></a:p>' +
      '<a:tbl><a:tr><a:tc><a:p><a:r><a:t>Q1</a:t></a:r></a:p></a:tc>' +
      '<a:tc><a:p><a:r><a:t>42</a:t></a:r></a:p></a:tc></a:tr></a:tbl></p:sld>',
  )
  assert.deepEqual(slides, ['Title & intro', '| Q1 | 42 |'])
})

test('S30: extracts pdf, docx, xlsx and pptx content; scanned pdfs report empty text', async () => {
  const h = makeHarness()
  try {
    writeFileSync(
      join(h.dir, 'report.pdf'),
      makePdf('BT /F1 18 Tf 20 100 Td (Marl attachment PDF test) Tj ET'),
    )
    writeFileSync(join(h.dir, 'scanned.pdf'), makePdf('q 100 0 0 100 10 10 cm Q'))
    writeFileSync(join(h.dir, 'report.docx'), await makeDocx())
    writeFileSync(join(h.dir, 'budget.xlsx'), makeXlsx())
    writeFileSync(join(h.dir, 'deck.pptx'), await makePptx())

    const added = await h.service.addPaths(h.roomId, [
      join(h.dir, 'report.pdf'),
      join(h.dir, 'scanned.pdf'),
      join(h.dir, 'report.docx'),
      join(h.dir, 'budget.xlsx'),
      join(h.dir, 'deck.pptx'),
    ])
    assert.equal(added.rejected.length, 0)
    assert.equal(added.accepted.length, 5)
    await h.service.waitForProcessing(added.accepted.map((item) => item.id))

    const rows = new Map(
      added.accepted.map((item) => [item.fileName, h.repos.attachments.get(item.id)!]),
    )

    const pdfRow = rows.get('report.pdf')!
    assert.equal(pdfRow.extract_status, 'done')
    assert.ok(pdfRow.extracted_text.includes('Marl attachment PDF test'))

    const scannedRow = rows.get('scanned.pdf')!
    assert.equal(scannedRow.extract_status, 'empty')
    assert.equal(scannedRow.extract_note, 'scanned')
    const scannedPrompt = (
      await h.service.buildPromptAttachments([scannedRow], { vision: true })
    )[0]!
    assert.equal(scannedPrompt.kind, 'file')
    assert.equal(scannedPrompt.mediaCount, 0)
    assert.ok(scannedPrompt.textBlock.includes('no extractable text'))
    assert.ok(scannedPrompt.textBlock.includes('possibly a scanned PDF'))

    const docxRow = rows.get('report.docx')!
    assert.equal(docxRow.extract_status, 'done')
    assert.ok(docxRow.extracted_text.includes('Quarterly report paragraph.'))
    assert.ok(docxRow.extracted_text.includes('Cell A'))
    assert.ok(docxRow.extracted_text.includes('Cell B'))

    const xlsxRow = rows.get('budget.xlsx')!
    assert.equal(xlsxRow.extract_status, 'done')
    assert.ok(xlsxRow.extracted_text.includes('## Sheet: Budget'))
    assert.ok(xlsxRow.extracted_text.includes('alpha,12'))
    assert.ok(xlsxRow.extracted_text.includes('beta,30'))

    const pptxRow = rows.get('deck.pptx')!
    assert.equal(pptxRow.extract_status, 'done')
    assert.ok(pptxRow.extracted_text.includes('## Slide 1'))
    assert.ok(pptxRow.extracted_text.includes('Slide one text'))
    assert.ok(pptxRow.extracted_text.includes('| Q1 | 42 |'))

    const docPrompt = (await h.service.buildPromptAttachments([docxRow], { vision: true }))[0]!
    assert.equal(docPrompt.mediaCount, 0)
    assert.equal(docPrompt.mediaTokens, 0)
    assert.ok(docPrompt.textBlock.startsWith('[附件: report.docx]\n'))
    assert.ok(docPrompt.textBlock.includes('Quarterly report paragraph.'))
    assert.ok(docPrompt.textBlock.endsWith('[/附件: report.docx]'))
  } finally {
    h.close()
  }
})

test('S30: markdown files extract through the service and maxChars truncates them', async () => {
  const h = makeHarness({ limits: { maxChars: 20 } })
  try {
    const mdPath = join(h.dir, 'notes.md')
    writeFileSync(mdPath, '# Plan\n\nShip the attachment pipeline today.', 'utf8')
    const added = await h.service.addPaths(h.roomId, [mdPath])
    const id = added.accepted[0]!.id
    await h.service.waitForProcessing([id])
    const row = h.repos.attachments.get(id)!
    assert.equal(row.extract_status, 'truncated')
    assert.match(row.extract_note, /^\d+$/)
    assert.ok(Number(row.extract_note) > 20)
    assert.ok(row.extracted_text.includes('…[truncated:'))
    assert.ok(row.extracted_text.endsWith('chars total]'))
    const prompt = (await h.service.buildPromptAttachments([row], { vision: true }))[0]!
    assert.equal(prompt.mediaCount, 0)
    assert.ok(prompt.textBlock.startsWith('[附件: notes.md]\n# Plan'))
    assert.ok(prompt.textBlock.endsWith('[/附件: notes.md]'))
  } finally {
    h.close()
  }
})

// ---------------------------------------------------------------------------
// S31: video pipeline
// ---------------------------------------------------------------------------

test('S31: parses ffmpeg probe output for duration and video dimensions', () => {
  const banner = [
    "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'clip.mp4':",
    '  Metadata:',
    '    major_brand     : isom',
    '  Duration: 00:00:02.50, start: 0.000000, bitrate: 512 kb/s',
    '    Stream #0:0[0x1](und): Video: h264 (High), yuv420p(progressive), 640x360, 30 fps, 30 tbr',
    '    Stream #0:1[0x2](und): Audio: aac (LC), 44100 Hz, stereo, fltp, 128 kb/s',
  ].join('\n')
  const meta = parseFfmpegProbe(banner)
  assert.equal(meta.durationMs, 2500)
  assert.equal(meta.width, 640)
  assert.equal(meta.height, 360)
  assert.equal(meta.hasVideo, true)
  assert.equal(parseFfmpegProbe('no streams here').hasVideo, false)
  assert.equal(parseFfmpegProbe('no streams here').durationMs, 0)
})

const ffmpegBin = resolveFfmpegBinary()

test(
  'S31: extracts four keyframes; disabling ffmpeg still sends metadata only',
  { skip: !ffmpegBin },
  async () => {
    assert.ok(ffmpegBin)
    const h = makeHarness({ ffmpegPath: ffmpegBin })
    try {
      const clip = join(h.dir, 'clip.mp4')
      const generated = await runFfmpeg(
        ffmpegBin,
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-y',
          '-f',
          'lavfi',
          '-i',
          'testsrc=duration=2:size=640x360:rate=10',
          '-pix_fmt',
          'yuv420p',
          clip,
        ],
        30_000,
      )
      assert.equal(generated.code, 0, generated.stderr || 'ffmpeg failed to build the clip')
      assert.ok(existsSync(clip))

      assert.equal(h.service.ffmpegAvailable(), true)
      const added = await h.service.addPaths(h.roomId, [clip])
      assert.equal(added.rejected.length, 0)
      const id = added.accepted[0]!.id
      assert.equal(added.accepted[0]!.kind, 'video')
      await h.service.waitForProcessing([id])

      const row = h.repos.attachments.get(id)!
      assert.equal(row.width, 640)
      assert.equal(row.height, 360)
      assert.ok(
        row.duration_ms >= 1800 && row.duration_ms <= 2600,
        `unexpected duration ${row.duration_ms}`,
      )
      const frames = parseStoredFrames(row.frames_json)
      assert.equal(frames.length, 4)
      for (const frame of frames) {
        const abs = join(h.baseDir, frame.path)
        assert.ok(existsSync(abs), `missing keyframe ${frame.path}`)
        assert.ok(statSync(abs).size > 0)
        assert.ok(frame.width > 0 && frame.width <= 768)
        assert.ok(frame.height > 0 && frame.height <= 768)
      }
      assert.equal(row.thumb_path, frames[0]!.path)
      assert.equal(row.extract_note, '')

      const view = h.service.getView(id)
      assert.equal(view.frames.length, 4)
      assert.equal(view.durationMs, row.duration_ms)
      assert.ok(view.thumbUrl?.startsWith('app://attachments/'))
      assert.ok(view.frames.every((frame) => frame.url.startsWith('app://attachments/')))

      const vision = (await h.service.buildPromptAttachments([row], { vision: true }))[0]!
      assert.equal(vision.kind, 'video')
      assert.equal(vision.mediaCount, 4)
      assert.equal(vision.media.length, 4)
      assert.ok(
        vision.media.every((part) => part.mime === 'image/jpeg' && part.dataBase64.length > 0),
      )
      assert.ok(vision.mediaTokens > 0)
      assert.ok(vision.textBlock.includes('4 keyframes at'))

      const blind = (await h.service.buildPromptAttachments([row], { vision: false }))[0]!
      assert.equal(blind.mediaCount, 0)
      assert.equal(blind.mediaTokens, 0)
      assert.ok(blind.textBlock.includes('metadata only'))

      // ffmpeg switched off: the clip is still stored and sent with metadata only.
      const off = makeHarness({ ffmpegPath: null })
      try {
        assert.equal(off.service.ffmpegAvailable(), false)
        const offAdded = await off.service.addPaths(off.roomId, [clip])
        assert.equal(offAdded.rejected.length, 0)
        const offId = offAdded.accepted[0]!.id
        await off.service.waitForProcessing([offId])
        const offRow = off.repos.attachments.get(offId)!
        assert.equal(offRow.extract_status, 'unsupported')
        assert.equal(offRow.extract_note, 'ffmpeg_unavailable')
        const offPrompt = (await off.service.buildPromptAttachments([offRow], { vision: true }))[0]!
        assert.equal(offPrompt.media.length, 0)
        assert.equal(offPrompt.mediaCount, 0)
        assert.ok(offPrompt.textBlock.startsWith('[附件: clip.mp4]'))
        assert.ok(offPrompt.textBlock.includes('metadata only'))
      } finally {
        off.close()
      }
    } finally {
      h.close()
    }
  },
)

// ---------------------------------------------------------------------------
// Chat integration (S28–S30)
// ---------------------------------------------------------------------------

test('S28-S30: sent drafts feed multimodal parts, context breakdown and clean up on delete', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'marl-attach-chat-'))
  const db = openDatabase(':memory:')
  const repos = createRepositories(db)
  try {
    const provider = repos.providers.create({
      kind: 'openai_compat',
      name: 'Fake Provider',
      base_url: 'http://127.0.0.1:1/v1',
      enabled: 1,
    })
    const makeModel = (key: string, capabilities: string) =>
      repos.models.create({
        provider_id: provider.id,
        model_key: key,
        display_name: key,
        ctx_window: 100000,
        price_in: 1,
        price_out: 2,
        currency: 'USD',
        capabilities_json: capabilities,
        enabled: 1,
      })
    const visionModel = makeModel('vision-one', '["image"]')
    const textModel = makeModel('text-only', '{}')

    const requests: ChatWithModelRequest[] = []
    const llm: LlmService = {
      resolveModelEndpoint() {
        return {
          provider: {} as never,
          model: {} as never,
          baseUrl: 'http://127.0.0.1:1/v1',
          apiKey: undefined,
        }
      },
      async *chatWithModel(_modelId, request) {
        requests.push(request)
        yield { type: 'text' as const, text: 'Looks blue.' }
        yield { type: 'usage' as const, inputTokens: 60, outputTokens: 3, estimated: false }
        yield { type: 'finish' as const, reason: 'stop' as const }
      },
      async testConnection() {
        throw new Error('unused')
      },
      async discoverModels() {
        throw new Error('unused')
      },
    }

    const attachments = createAttachmentService({
      db,
      baseDir: join(dir, 'attachments'),
      ffmpegPath: null,
      getLimits: () => ({ ...ATTACHMENT_LIMIT_DEFAULTS }),
    })
    const chat = createChatService({
      db,
      llm,
      emit: () => undefined,
      skipRecovery: true,
      attachments,
    })

    const visionPng = join(dir, 'blue.png')
    await makePng(visionPng, 80, 60, 20)
    const visionRoom = chat.createDirectRoom({ modelId: visionModel.id })
    assert.deepEqual(chat.listDirectRooms()[0]!.modelCapabilities, ['image'])
    const draft = (await attachments.addPaths(visionRoom.id, [visionPng])).accepted[0]!
    assert.equal(attachments.listDrafts(visionRoom.id).length, 1)

    // Attachment-only message (empty text) binds the draft to the user turn.
    const sent = chat.send({ roomId: visionRoom.id, content: '', attachmentIds: [draft.id] })
    assert.equal(sent.userMessage.content, '')
    assert.equal(sent.userMessage.attachments.length, 1)
    assert.equal(sent.userMessage.attachments[0]!.id, draft.id)
    assert.equal(sent.userMessage.attachments[0]!.messageId, sent.userMessage.id)
    assert.equal(attachments.listDrafts(visionRoom.id).length, 0)
    await chat.awaitRun(sent.run.id)

    assert.equal(requests.length, 1)
    const content = requests[0]!.messages[0]!.content
    assert.ok(Array.isArray(content))
    const parts = content as Array<{
      type: string
      text?: string
      mime?: string
      dataBase64?: string
    }>
    assert.equal(parts[0]!.type, 'text')
    assert.ok(parts[0]!.text?.includes('[附件: blue.png]'))
    assert.ok(parts[0]!.text?.includes('image 80x60'))
    const imagePart = parts.find((part) => part.type === 'image')
    assert.ok(imagePart)
    assert.equal(imagePart!.mime, 'image/png')
    assert.ok((imagePart!.dataBase64?.length ?? 0) > 50)

    // Usage + context meter include attachment text and media categories.
    const usage = chat.getContext(visionRoom.id)
    assert.equal(usage.estimated, false)
    const media = usage.breakdown.find((item) => item.key === 'media')
    assert.equal(media?.count, 1)
    assert.ok((media?.tokens ?? 0) > 0)
    assert.ok((usage.breakdown.find((item) => item.key === 'attachmentText')?.tokens ?? 0) > 0)

    // A draft that has been sent can no longer be discarded.
    await assert.rejects(attachments.discard(draft.id), (error: unknown) => {
      assert.equal((error as { code?: string }).code, 'CONFLICT')
      return true
    })
    const storedPath = attachments.getStoredFile(draft.id).absPath
    assert.ok(existsSync(storedPath))

    // Text-only model: metadata block only, never image parts.
    const blindPng = join(dir, 'other.png')
    await makePng(blindPng, 50, 40, 200)
    const textRoom = chat.createDirectRoom({ modelId: textModel.id })
    assert.deepEqual(
      chat.listDirectRooms().find((room) => room.id === textRoom.id)?.modelCapabilities,
      [],
    )
    const blindDraft = (await attachments.addPaths(textRoom.id, [blindPng])).accepted[0]!
    const blindSent = chat.send({
      roomId: textRoom.id,
      content: 'Describe it',
      attachmentIds: [blindDraft.id],
    })
    await chat.awaitRun(blindSent.run.id)
    const blindContent = requests[1]!.messages[0]!.content
    assert.equal(typeof blindContent, 'string')
    assert.ok(String(blindContent).includes('cannot view images'))
    assert.ok(String(blindContent).includes('Describe it'))
    assert.ok(String(blindContent).includes('[附件: other.png]'))

    // Deleting the user message drops its attachment row and stored file.
    chat.deleteMessage(sent.userMessage.id)
    await waitUntil(() => !existsSync(storedPath))
    assert.throws(() => attachments.getView(draft.id))
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
