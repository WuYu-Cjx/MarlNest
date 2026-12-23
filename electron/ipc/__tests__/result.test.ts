/**
 * IPC envelope tests (S12). Pure helpers — no Electron runtime required beyond
 * the shared runner.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AppError } from '../../services/errors'
import { assertString, fail, ok, toIpcError } from '../result'

test('S12: ok() wraps data in a success envelope', () => {
  const result = ok({ value: 1 })
  assert.equal(result.ok, true)
  if (result.ok) assert.deepEqual(result.data, { value: 1 })
})

test('S12: fail() produces an error envelope', () => {
  const result = fail('NOT_FOUND', 'missing')
  assert.equal(result.ok, false)
  if (!result.ok) {
    assert.equal(result.error.code, 'NOT_FOUND')
    assert.equal(result.error.message, 'missing')
  }
})

test('S12: AppError keeps its code and message', () => {
  const mapped = toIpcError(new AppError('UNKNOWN_SETTING', 'unknown setting key: nope'))
  assert.deepEqual(mapped, { code: 'UNKNOWN_SETTING', message: 'unknown setting key: nope' })
})

test('S12: unexpected errors are masked as INTERNAL', () => {
  const mapped = toIpcError(new Error('C:\\secret\\path leaked sk-1234567890'))
  assert.deepEqual(mapped, { code: 'INTERNAL', message: 'Internal error' })
})

test('S12: assertString accepts strings and rejects everything else', () => {
  assert.equal(assertString('abc', 'key'), 'abc')
  assert.throws(
    () => assertString(42, 'key'),
    (error: unknown) => error instanceof AppError && error.code === 'INVALID_ARGUMENT',
  )
  assert.throws(
    () => assertString(undefined, 'value'),
    (error: unknown) => error instanceof AppError && error.code === 'INVALID_ARGUMENT',
  )
})
