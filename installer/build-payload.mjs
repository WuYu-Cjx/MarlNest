// Build the payload archive consumed by the installer.
// Compresses the unpacked app into a single zip so the portable exe only has
// to extract ONE file at startup (fast), and installation uses tar.exe to
// expand it directly to the target folder (also fast).
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

// Run from the installer directory (npm script / this tool always cd here).
const root = process.cwd()
const source = path.join(root, '..', 'dist', 'win-unpacked')
const out = path.join(root, 'build', 'payload.zip')
const tar = 'C:\\Windows\\System32\\tar.exe'

if (!fs.existsSync(source)) {
  console.error('Source not found:', source)
  process.exit(1)
}
fs.mkdirSync(path.dirname(out), { recursive: true })
if (fs.existsSync(out)) fs.unlinkSync(out)

// Windows bsdtar creates a standard zip from all entries in the unpacked dir.
const entries = fs.readdirSync(source)
execFileSync(tar, ['-a', '-c', '-f', out, '-C', source, ...entries], { stdio: 'inherit' })

const size = fs.statSync(out).size
console.log(`payload.zip written: ${(size / 1048576).toFixed(1)} MB (${entries.length} top-level entries)`)
