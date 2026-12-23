import { test } from 'node:test'
import assert from 'node:assert/strict'
import { safeStorage } from 'electron'
import {
  SECRET_PREFIX,
  decryptSecret,
  encryptSecret,
  isEncryptedSecret,
  maskSecret,
  type SecretCodec,
} from '../secretVault'
import { AppError } from '../errors'

const fakeCodec: SecretCodec = {
  isAvailable: () => true,
  encrypt: (plain) => Buffer.from([...plain].reverse().join(''), 'utf8'),
  decrypt: (payload) => [...payload.toString('utf8')].reverse().join(''),
}

test('S17: encryptSecret seals with prefix and hides plaintext', () => {
  const plain = 'sk-live-super-secret-4f2a'
  const stored = encryptSecret(plain, fakeCodec)
  assert.ok(stored.startsWith(SECRET_PREFIX))
  assert.ok(!stored.includes(plain))
  assert.ok(isEncryptedSecret(stored))
  assert.equal(decryptSecret(stored, fakeCodec), plain)
})

test('S17: decryptSecret rejects plaintext or malformed payloads', () => {
  assert.throws(() => decryptSecret('sk-plain-text', fakeCodec), /not encrypted/)
  assert.throws(() => decryptSecret('enc:v1:%%%', fakeCodec))
})

test('S17: encryptSecret fails closed when no vault is available', () => {
  const unavailable: SecretCodec = { ...fakeCodec, isAvailable: () => false }
  try {
    encryptSecret('sk-anything', unavailable)
    assert.fail('expected AppError')
  } catch (error) {
    assert.ok(error instanceof AppError)
    assert.equal(error.code, 'UNSUPPORTED')
  }
  assert.throws(() => decryptSecret(encryptSecret('sk-anything', fakeCodec), unavailable))
})

test('S17: maskSecret reveals only the last four characters for long keys', () => {
  assert.equal(maskSecret('sk-1234567890abcd'), '****abcd')
  assert.equal(maskSecret('  sk-1234567890abcd  '), '****abcd')
  assert.equal(maskSecret('short'), '****')
  assert.equal(maskSecret('1234567'), '****')
  assert.ok(!maskSecret('sk-1234567890abcd').includes('1234567'))
})

test('S17: real safeStorage roundtrip when the OS vault is available', () => {
  if (!safeStorage.isEncryptionAvailable()) return
  const plain = 'sk-real-vault-probe-9x8y'
  const stored = encryptSecret(plain)
  assert.ok(stored.startsWith(SECRET_PREFIX))
  assert.ok(!stored.includes(plain))
  assert.equal(decryptSecret(stored), plain)
})
