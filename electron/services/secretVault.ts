/**
 * Secret vault (S17).
 *
 * API keys are sealed with Electron's `safeStorage` (DPAPI on Windows) before
 * they touch SQLite. The stored value is `enc:v1:<base64 ciphertext>`, so a
 * plaintext key never exists in the database file, in logs, or across the IPC
 * bridge. Decryption happens only in the main process, in memory, at request
 * time.
 *
 * The codec is injectable so unit tests can run without the OS keychain.
 */
import { safeStorage } from 'electron'
import { AppError } from './errors'

export const SECRET_PREFIX = 'enc:v1:'

export interface SecretCodec {
  isAvailable: () => boolean
  encrypt: (plain: string) => Buffer
  decrypt: (payload: Buffer) => string
}

export const safeStorageCodec: SecretCodec = {
  isAvailable: () => safeStorage.isEncryptionAvailable(),
  encrypt: (plain) => safeStorage.encryptString(plain),
  decrypt: (payload) => safeStorage.decryptString(payload),
}

export function isEncryptedSecret(stored: string | null | undefined): boolean {
  return typeof stored === 'string' && stored.startsWith(SECRET_PREFIX)
}

/** Seal a plaintext secret. Throws AppError('UNSUPPORTED') when no OS vault exists. */
export function encryptSecret(plain: string, codec: SecretCodec = safeStorageCodec): string {
  if (!codec.isAvailable()) {
    throw new AppError('UNSUPPORTED', 'secure storage unavailable')
  }
  const sealed = codec.encrypt(plain)
  return `${SECRET_PREFIX}${sealed.toString('base64')}`
}

/** Open a stored secret. Only ever called in the main process. */
export function decryptSecret(stored: string, codec: SecretCodec = safeStorageCodec): string {
  if (!isEncryptedSecret(stored)) {
    throw new Error('secret payload is not encrypted')
  }
  if (!codec.isAvailable()) {
    throw new Error('secure storage unavailable')
  }
  const payload = Buffer.from(stored.slice(SECRET_PREFIX.length), 'base64')
  if (payload.length === 0) throw new Error('malformed secret payload')
  return codec.decrypt(payload)
}

/**
 * Hint shown in the UI: `****` plus the last 4 characters. Short secrets never
 * reveal anything beyond a fixed mask.
 */
export function maskSecret(plain: string): string {
  const trimmed = plain.trim()
  if (trimmed.length < 8) return '****'
  return `****${trimmed.slice(-4)}`
}
