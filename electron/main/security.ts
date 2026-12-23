import { createReadStream } from 'node:fs'
import { Readable } from 'node:stream'
import { protocol, session, type WebContents } from 'electron'
import { buildCsp } from '@shared/csp'
import { isExternalUrl } from '@shared/urls'
import { getAttachmentService } from '../services/attachment'
import { openExternalUrl } from '../services/externalLinks'
import { logger } from './logger'

export const APP_SCHEME = 'app'

/** Must be called before app ready. Placeholder for S27 attachment serving. */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: APP_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
      },
    },
  ])
}

type ParsedRange = { start: number; end: number } | 'invalid' | null

export function parseRangeHeader(header: string | null, size: number): ParsedRange {
  if (!header) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match) return 'invalid'
  const startRaw = match[1] ?? ''
  const endRaw = match[2] ?? ''
  if (!startRaw && !endRaw) return 'invalid'
  if (!startRaw) {
    const suffix = Number(endRaw)
    if (!Number.isFinite(suffix) || suffix <= 0) return 'invalid'
    return { start: Math.max(0, size - suffix), end: size - 1 }
  }
  const start = Number(startRaw)
  if (!Number.isFinite(start) || start < 0 || start >= size) return 'invalid'
  let end = endRaw ? Number(endRaw) : size - 1
  if (!Number.isFinite(end) || end >= size) end = size - 1
  if (end < start) return 'invalid'
  return { start, end }
}

function notFound(): Response {
  return new Response('Not Found', {
    status: 404,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  })
}

/**
 * Serves `app://attachments/...` from the attachment store (S27). Only files
 * inside `APP_PATHS.attachments` are reachable; the real path never appears in
 * a URL. Range requests are supported so <video> seeking works.
 */
export function registerAppProtocol(): void {
  protocol.handle(APP_SCHEME, (request) => {
    try {
      const resolved = getAttachmentService().resolveAppUrl(request.url)
      if (!resolved) return notFound()
      const headers: Record<string, string> = {
        'content-type': resolved.mime,
        'accept-ranges': 'bytes',
        'cache-control': 'private, max-age=31536000, immutable',
      }
      const range = parseRangeHeader(request.headers.get('range'), resolved.size)
      if (range === 'invalid') {
        return new Response(null, {
          status: 416,
          headers: { ...headers, 'content-range': `bytes */${resolved.size}` },
        })
      }
      if (range) {
        const stream = createReadStream(resolved.path, { start: range.start, end: range.end })
        return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
          status: 206,
          headers: {
            ...headers,
            'content-length': String(range.end - range.start + 1),
            'content-range': `bytes ${range.start}-${range.end}/${resolved.size}`,
          },
        })
      }
      const stream = createReadStream(resolved.path)
      return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
        status: 200,
        headers: { ...headers, 'content-length': String(resolved.size) },
      })
    } catch (error) {
      logger.warn('app protocol request failed', {
        url: request.url.slice(0, 200),
        error,
      })
      return notFound()
    }
  })
}

/** Kept as an alias for older bootstrap code / tests. */
export const registerAppProtocolPlaceholder = registerAppProtocol

function isSameOrigin(targetUrl: string, allowedUrl: string): boolean {
  try {
    const target = new URL(targetUrl)
    const allowed = new URL(allowedUrl)
    if (allowed.protocol === 'file:') return target.protocol === 'file:'
    return target.origin === allowed.origin
  } catch {
    return false
  }
}

/**
 * Window-open / navigation attempts leave the app through the same external
 * link service as the UI buttons, so the user's browser choice (S14) applies
 * everywhere and a failing browser still falls back to the system default.
 */
function openExternalSafely(rawUrl: string): void {
  if (!isExternalUrl(rawUrl)) return
  void openExternalUrl(rawUrl).catch((error: unknown) => {
    logger.warn('failed to open external url', error)
  })
}

/**
 * Locks down the default session: CSP header on every response, deny all
 * renderer permission requests by default, and block unexpected navigation.
 */
export function applySessionSecurity(isDev: boolean): void {
  const csp = buildCsp(isDev)
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders: Record<string, string[]> = {}
    for (const [key, value] of Object.entries(details.responseHeaders ?? {})) {
      if (key.toLowerCase() === 'content-security-policy') continue
      if (value) responseHeaders[key] = value
    }
    responseHeaders['Content-Security-Policy'] = [csp]
    callback({ responseHeaders })
  })
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false)
  })
}

export function hardenWebContents(
  contents: WebContents,
  options: { isDev: boolean; allowedUrl: string },
): void {
  contents.setWindowOpenHandler(({ url }) => {
    if (isExternalUrl(url)) openExternalSafely(url)
    return { action: 'deny' }
  })

  contents.on('will-navigate', (event, url) => {
    if (isSameOrigin(url, options.allowedUrl)) return
    event.preventDefault()
    if (isExternalUrl(url)) openExternalSafely(url)
  })

  contents.on('will-attach-webview', (event) => {
    event.preventDefault()
  })
}
