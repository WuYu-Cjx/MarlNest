/**
 * URL classification shared by the main process (navigation hardening,
 * external link service) and tests. Pure — no Electron imports.
 */
const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])

export function isExternalUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0 || rawUrl.length > 8192) return false
  try {
    const url = new URL(rawUrl)
    return EXTERNAL_PROTOCOLS.has(url.protocol)
  } catch {
    return false
  }
}
