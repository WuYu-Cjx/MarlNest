/**
 * Single source of truth for Content-Security-Policy directives.
 * Imported by the Vite config (meta tag) and the Electron main process (headers).
 */
const BASE_DIRECTIVES = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: app:",
  "font-src 'self' data:",
  "media-src 'self' blob: app:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
]

const DEV_ONLY_DIRECTIVES = [
  "script-src 'self' 'unsafe-inline'",
  "connect-src 'self' ws: http://localhost:* http://127.0.0.1:*",
]

const PROD_ONLY_DIRECTIVES = ["script-src 'self'", "connect-src 'self' app:"]

export const DEV_CSP = [...BASE_DIRECTIVES, ...DEV_ONLY_DIRECTIVES].join('; ')
export const PROD_CSP = [...BASE_DIRECTIVES, ...PROD_ONLY_DIRECTIVES].join('; ')

export function buildCsp(isDev: boolean): string {
  return isDev ? DEV_CSP : PROD_CSP
}
