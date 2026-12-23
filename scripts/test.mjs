/**
 * Test runner (S08–S15).
 *
 * The better-sqlite3 native addon is built against Electron's ABI, so every
 * test suite executes inside Electron, not plain Node. This script:
 *   1. discovers every `*.test.ts` under `electron/`,
 *   2. bundles each with esbuild (resolving the @shared alias, externalising
 *      electron + better-sqlite3 so they load via require), and
 *   3. runs the bundles inside Electron with node:test, printing a TAP summary
 *      and exiting non-zero on failure.
 *
 * Usage: node scripts/test.mjs
 */
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..')

function collectTests(dir, found = []) {
  if (!existsSync(dir)) return found
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) collectTests(full, found)
    else if (entry.isFile() && entry.name.endsWith('.test.ts')) found.push(full)
  }
  return found
}

const testFiles = collectTests(join(root, 'electron')).sort()
if (testFiles.length === 0) {
  console.error('[test] no *.test.ts files found under electron/')
  process.exit(1)
}

// Bundle inside the project so `require('better-sqlite3')` resolves against the
// project's node_modules when the bundle runs inside Electron.
const outdir = join(root, '.marl-test-tmp')
rmSync(outdir, { recursive: true, force: true })
mkdirSync(outdir, { recursive: true })

const bundles = []
for (const [index, entry] of testFiles.entries()) {
  const outfile = join(outdir, `tests-${index}.cjs`)
  await build({
    entryPoints: [entry],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile,
    external: [
      'electron',
      'better-sqlite3',
      'sharp',
      'ffmpeg-static',
      'pdf-parse',
      'pdf-parse/lib/pdf-parse.js',
      'mammoth',
      'xlsx',
      'jszip',
    ],
    alias: { '@shared': resolve(root, 'shared') },
    logLevel: 'warning',
  })
  bundles.push({ entry: relative(root, entry).replace(/\\/g, '/'), outfile })
  console.log(`[test] bundled ${relative(root, entry).replace(/\\/g, '/')}`)
}

// Electron runs the loader as the main script. Tests register through
// node:test's default reporter (TAP on stdout); the loader wraps `test` so it
// knows when the last running test settles and exits exactly then instead of
// racing a fixed timer.
const electronBin = require.resolve('electron/dist/electron.exe')
const electronEntry = join(outdir, 'main.js')
writeFileSync(
  electronEntry,
  [
    "const { app } = require('electron')",
    "const Module = require('node:module')",
    "const realTest = require('node:test')",
    'const bundles = ' + JSON.stringify(bundles),
    'let pending = 0',
    'let lastActivity = Date.now()',
    'let finished = false',
    'let quietTimer = null',
    'function scheduleCheck(delay) {',
    '  if (finished) return',
    '  if (quietTimer) clearTimeout(quietTimer)',
    '  quietTimer = setTimeout(() => {',
    '    quietTimer = null',
    '    if (finished) return',
    '    if (pending > 0 || Date.now() - lastActivity < 250) { scheduleCheck(250); return }',
    '    finished = true',
    '    setTimeout(() => app.quit(), 40)',
    '  }, delay)',
    '}',
    'const wrappedTest = (name, optionsOrFn, maybeFn) => {',
    "  const fn = typeof optionsOrFn === 'function' ? optionsOrFn : maybeFn",
    "  const wrapped = typeof fn === 'function' ? function (...args) {",
    '    pending += 1',
    '    lastActivity = Date.now()',
    '    let result',
    '    try {',
    '      result = fn.apply(this, args)',
    '    } catch (error) {',
    '      pending -= 1',
    '      lastActivity = Date.now()',
    '      throw error',
    '    }',
    "    if (result && typeof result.then === 'function') {",
    '      return result.then(',
    '        (value) => { pending -= 1; lastActivity = Date.now(); return value },',
    '        (error) => { pending -= 1; lastActivity = Date.now(); throw error },',
    '      )',
    '    }',
    '    pending -= 1',
    '    lastActivity = Date.now()',
    '    return result',
    '  } : fn',
    "  if (typeof optionsOrFn === 'function') return realTest(name, wrapped)",
    '  return realTest(name, optionsOrFn, wrapped)',
    '}',
    'const proxy = new Proxy(realTest, {',
    '  get(target, prop, receiver) {',
    "    if (prop === 'test' || prop === 'it') return wrappedTest",
    "    if (prop === 'default') return proxy",
    '    return Reflect.get(target, prop, receiver)',
    '  },',
    '})',
    'const origLoad = Module._load',
    'Module._load = function (request) {',
    "  if (request === 'node:test') return proxy",
    '  return origLoad.apply(this, arguments)',
    '}',
    'setTimeout(() => {',
    "  console.error('TEST_RUNNER_ERROR: global timeout')",
    '  app.exit(1)',
    '}, 120000)',
    'app.whenReady().then(() => {',
    '  for (const item of bundles) {',
    '    try {',
    '      require(item.outfile)',
    '    } catch (error) {',
    "      console.error('TEST_RUNNER_ERROR:', item.entry, error && error.stack ? error.stack : error)",
    '      process.exitCode = 1',
    '    }',
    '  }',
    '  setTimeout(() => scheduleCheck(400), 120)',
    '})',
  ].join('\n'),
)

const args = ['--no-sandbox', '--in-process-gpu', '--disable-gpu', electronEntry]

const result = spawnSync(electronBin, args, {
  cwd: root,
  encoding: 'utf8',
  env: {
    ...process.env,
    // Electron forces ELECTRON_RUN_AS_NODE in some CI setups; clear it.
    ELECTRON_RUN_AS_NODE: undefined,
  },
})

const output = (result.stdout || '') + (result.stderr || '')
process.stdout.write(output)

const failed =
  /# fail\s+[1-9]/.test(output) || /not ok\s+\d+/.test(output) || /TEST_RUNNER_ERROR/.test(output)

if (bundles.some((item) => !existsSync(item.outfile))) {
  console.error('[test] one or more bundles were not produced')
  process.exitCode = 1
} else if (result.status !== 0 || failed) {
  process.exitCode = 1
} else {
  console.log('[test] PASS')
}

rmSync(outdir, { recursive: true, force: true })
