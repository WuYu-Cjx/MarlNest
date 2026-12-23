/**
 * Skill registry, importer validator and progressive loader (S56–S59).
 *
 * Skill files stay on disk; SQLite only owns metadata and member bindings.
 * Imported content is untrusted: it is validated before it is copied and
 * sanitised again when injected into a prompt.
 */
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { extname, join, relative, resolve } from 'node:path'
import JSZip from 'jszip'
import {
  SKILL_MAX_EXTRACTED_BYTES,
  SKILL_MAX_FILES,
  SKILL_MAX_IMPORT_BYTES,
  SKILL_MAX_REFERENCES,
  SKILL_MAX_REFERENCE_CHARS,
  formatSkillResult,
  parseSkillMarkdown,
  type SkillFileKind,
  type SkillFileView,
  type SkillView,
} from '@shared/skills'
import type { Skill } from '@shared/types'
import { estimateTokens } from '../adapters/estimate'
import { APP_PATHS } from '../main/paths'
import { broadcastToAll } from '../main/window'
import { IPC_CHANNELS } from '@shared/ipc'
import type { MarlDatabase } from './db'
import { createRepositories, type Repositories } from './db/repositories'
import { newId, nowIso } from './db/helpers'
import { AppError } from './errors'

const BUILD_BUILTIN_DIR = resolve(__dirname, '..', '..', 'skills')
const CWD_BUILTIN_DIR = resolve(process.cwd(), 'skills')

function builtinDir(): string {
  return (
    [BUILD_BUILTIN_DIR, CWD_BUILTIN_DIR].find((dir) =>
      existsSync(join(dir, 'weekly-report', 'SKILL.md')),
    ) ?? BUILD_BUILTIN_DIR
  )
}

const FILE_KIND_ORDER: Record<SkillFileKind, number> = {
  body: 0,
  reference: 1,
  script: 2,
  asset: 3,
}
const BUILTINS = [
  { id: 'builtin-weekly-report', dir: 'weekly-report' },
  { id: 'builtin-meeting-notes', dir: 'meeting-notes' },
  { id: 'builtin-table-analysis', dir: 'table-analysis' },
] as const

interface ValidatedFile {
  path: string
  bytes: Buffer
  kind: SkillFileKind
}

export interface LoadedSkill {
  skill: Skill
  body: string
  references: string[]
  tokens: number
  result: string
}

export interface SkillService {
  list(): SkillView[]
  get(id: string): SkillView | null
  listForMember(memberId: string): SkillView[]
  attach(memberId: string, skillId: string): void
  detach(memberId: string, skillId: string): void
  setEnabled(id: string, enabled: boolean): SkillView
  confirmRisk(id: string): SkillView
  remove(id: string): void
  loadForMember(memberId: string, name: string): LoadedSkill | null
  notifyChanged(): void
}

let singleton: SkillService | null = null

function safeRelativePath(raw: string): string {
  const normalized = raw.replace(/\\/g, '/')
  if (!normalized || normalized.startsWith('/') || /^[A-Za-z]:\//.test(normalized)) {
    throw new AppError('INVALID_ARGUMENT', 'absolute skill path is not allowed')
  }
  const parts = normalized.split('/')
  if (parts.some((part) => part === '..' || part === '.' || part === '')) {
    throw new AppError('INVALID_ARGUMENT', 'path traversal is not allowed')
  }
  return parts.join('/')
}

function fileKind(path: string): SkillFileKind {
  if (path === 'SKILL.md') return 'body'
  if (path.startsWith('references/')) return 'reference'
  if (path.startsWith('scripts/')) return 'script'
  return 'asset'
}

function validateFiles(files: ValidatedFile[]): SkillFileView[] {
  if (files.length === 0 || files.length > SKILL_MAX_FILES) {
    throw new AppError('INVALID_ARGUMENT', 'skill package must contain 1 to 500 files')
  }
  let total = 0
  const views: SkillFileView[] = []
  for (const file of files) {
    total += file.bytes.length
    if (total > SKILL_MAX_EXTRACTED_BYTES) {
      throw new AppError('INVALID_ARGUMENT', 'extracted skill exceeds 100 MB')
    }
    views.push({ path: file.path, sizeBytes: file.bytes.length, kind: file.kind })
  }
  const body = files.find((file) => file.path === 'SKILL.md')
  if (!body) throw new AppError('INVALID_ARGUMENT', 'SKILL.md is missing at package root')
  const parsed = parseSkillMarkdown(body.bytes.toString('utf8'))
  if (!parsed) {
    throw new AppError('INVALID_ARGUMENT', 'SKILL.md requires name and description frontmatter')
  }
  return views
}

function walkFolder(root: string): ValidatedFile[] {
  const files: ValidatedFile[] = []
  const visit = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const absolute = join(dir, entry)
      const stat = lstatSync(absolute)
      if (stat.isSymbolicLink()) {
        throw new AppError('INVALID_ARGUMENT', 'symbolic links are not allowed')
      }
      if (stat.isDirectory()) {
        visit(absolute)
        continue
      }
      if (!stat.isFile()) {
        throw new AppError('INVALID_ARGUMENT', 'device files are not allowed')
      }
      const path = safeRelativePath(relative(root, absolute))
      files.push({ path, bytes: readFileSync(absolute), kind: fileKind(path) })
    }
  }
  visit(root)
  return files
}

async function readZipFiles(source: string): Promise<ValidatedFile[]> {
  const buffer = readFileSync(source)
  if (buffer.length > SKILL_MAX_IMPORT_BYTES) {
    throw new AppError('INVALID_ARGUMENT', 'skill package exceeds 20 MB')
  }
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(buffer)
  } catch {
    throw new AppError('INVALID_ARGUMENT', 'invalid zip archive')
  }
  const files: ValidatedFile[] = []
  for (const [entryPath, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue
    // JSZip sanitises `entryPath`; the original name is the security-relevant one.
    const path = safeRelativePath(entry.unsafeOriginalName ?? entryPath)
    // JSZip exposes Unix mode in `unixPermissions`; 0o120000 is a symlink.
    const mode = Number(entry.unixPermissions ?? 0)
    if ((mode & 0o170000) === 0o120000) {
      throw new AppError('INVALID_ARGUMENT', 'symbolic links are not allowed')
    }
    files.push({ path, bytes: await entry.async('nodebuffer'), kind: fileKind(path) })
  }
  return files
}

function readSkillBody(dir: string): string {
  const bodyPath = join(dir, 'SKILL.md')
  if (!existsSync(bodyPath)) return ''
  return parseSkillMarkdown(readFileSync(bodyPath, 'utf8'))?.body ?? ''
}

function listSkillFiles(dir: string): SkillFileView[] {
  if (!existsSync(dir)) return []
  return walkFolder(dir)
    .map((file) => ({ path: file.path, sizeBytes: file.bytes.length, kind: file.kind }))
    .sort(
      (a, b) => FILE_KIND_ORDER[a.kind] - FILE_KIND_ORDER[b.kind] || a.path.localeCompare(b.path),
    )
}

function toView(skill: Skill, repos: Repositories, cache: Map<string, SkillView>): SkillView {
  const cached = cache.get(skill.id)
  if (cached) return cached
  const view: SkillView = {
    ...skill,
    body: readSkillBody(skill.dir_path),
    files: listSkillFiles(skill.dir_path),
    attachedMemberIds: repos.skills.listMembersForSkill(skill.id).map((item) => item.member_id),
  }
  cache.set(skill.id, view)
  return view
}

function readOnlySkillFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return listSkillFiles(dir)
    .filter((file) => file.kind === 'reference')
    .slice(0, SKILL_MAX_REFERENCES)
    .map((file) => {
      const raw = readFileSync(join(dir, file.path), 'utf8')
      return raw.slice(0, SKILL_MAX_REFERENCE_CHARS)
    })
}

/** Seed the three bundled skills once; they are verified and enabled. */
export function seedBuiltinSkills(repos: Repositories): void {
  const root = builtinDir()
  for (const builtin of BUILTINS) {
    const dir = join(root, builtin.dir)
    const bodyPath = join(dir, 'SKILL.md')
    if (!existsSync(bodyPath)) continue
    const parsed = parseSkillMarkdown(readFileSync(bodyPath, 'utf8'))
    if (!parsed) continue
    const existing = repos.skills.get(builtin.id)
    const files = listSkillFiles(dir)
    const size = files.reduce((sum, item) => sum + item.sizeBytes, 0)
    const patch = {
      id: builtin.id,
      name: parsed.name,
      description: parsed.description,
      version: parsed.version,
      author: parsed.author,
      source: 'builtin' as const,
      content_hash: createHash('sha256').update(readFileSync(bodyPath)).digest('hex'),
      dir_path: dir,
      enabled: 1 as const,
      trust: 'verified' as const,
      risk_ack_at: null,
      body_tokens: estimateTokens(parsed.body),
      file_count: files.length,
      size_bytes: size,
      imported_at: null,
    }
    if (existing) repos.skills.update(builtin.id, patch)
    else repos.skills.create(patch)
  }
}

export function createSkillService(db: MarlDatabase, repos = createRepositories(db)): SkillService {
  let cache = new Map<string, SkillView>()

  const publish = (): void => {
    cache = new Map()
    broadcastToAll(IPC_CHANNELS.skillsChanged, null)
  }

  const viewOf = (skill: Skill): SkillView => toView(skill, repos, cache)
  const listForMember = (memberId: string): SkillView[] => {
    const ids = new Set(repos.skills.listForMember(memberId).map((item) => item.skill_id))
    return repos.skills
      .list()
      .filter((skill) => ids.has(skill.id))
      .filter((skill) => skill.enabled === 1)
      .map(viewOf)
  }

  return {
    list(): SkillView[] {
      return repos.skills.list().map(viewOf)
    },
    get(id: string): SkillView | null {
      const skill = repos.skills.get(id)
      return skill ? viewOf(skill) : null
    },
    listForMember,
    attach(memberId: string, skillId: string): void {
      if (!repos.skills.get(skillId)) throw new AppError('NOT_FOUND', 'skill not found')
      if (!repos.members.get(memberId)) throw new AppError('NOT_FOUND', 'member not found')
      const alreadyAttached = repos.skills
        .listForMember(memberId)
        .some((item) => item.skill_id === skillId)
      if (!alreadyAttached) repos.skills.attach(memberId, skillId)
      publish()
    },
    detach(memberId: string, skillId: string): void {
      repos.skills.detach(memberId, skillId)
      publish()
    },
    setEnabled(id: string, enabled: boolean): SkillView {
      const skill = repos.skills.update(id, { enabled: enabled ? 1 : 0 })
      if (!skill) throw new AppError('NOT_FOUND', 'skill not found')
      publish()
      return viewOf(skill)
    },
    confirmRisk(id: string): SkillView {
      const skill = repos.skills.get(id)
      if (!skill) throw new AppError('NOT_FOUND', 'skill not found')
      if (skill.risk_ack_at) return viewOf(skill)
      const updated = repos.skills.update(id, {
        risk_ack_at: nowIso(),
        enabled: 0,
        trust: 'unverified',
      })
      publish()
      return viewOf(updated!)
    },
    remove(id: string): void {
      const skill = repos.skills.get(id)
      if (!skill) throw new AppError('NOT_FOUND', 'skill not found')
      if (skill.source === 'builtin') {
        throw new AppError('INVALID_ARGUMENT', 'built-in skills cannot be deleted')
      }
      repos.skills.remove(id)
      const dir = resolve(skill.dir_path)
      if (dir.startsWith(resolve(APP_PATHS.skills))) rmSync(dir, { recursive: true, force: true })
      publish()
    },
    loadForMember(memberId: string, name: string): LoadedSkill | null {
      const skill = listForMember(memberId).find(
        (item) => item.name.toLowerCase() === name.toLowerCase(),
      )
      if (!skill) return null
      const body = readSkillBody(skill.dir_path)
      const references = readOnlySkillFiles(skill.dir_path)
      const result = formatSkillResult(skill.name, body, references)
      return {
        skill,
        body,
        references,
        tokens: estimateTokens(result),
        result,
      }
    },
    notifyChanged: publish,
  }
}

/** Async variant kept separate so the sync service surface stays predictable. */
export async function importSkillSource(
  service: SkillService,
  sourcePath: string,
  conflict: 'rename' | 'overwrite',
  destRoot: string = APP_PATHS.skills,
): Promise<SkillView> {
  if (typeof sourcePath !== 'string' || !sourcePath.trim()) {
    throw new AppError('INVALID_ARGUMENT', 'source path is required')
  }
  const absolute = resolve(sourcePath)
  if (!existsSync(absolute)) throw new AppError('NOT_FOUND', 'skill source not found')

  let stat
  try {
    stat = lstatSync(absolute)
  } catch {
    throw new AppError('INVALID_ARGUMENT', 'skill source cannot be read')
  }
  if (stat.isSymbolicLink())
    throw new AppError('INVALID_ARGUMENT', 'symbolic links are not allowed')

  const extension = extname(absolute).toLowerCase()
  if (stat.isDirectory()) {
    if (!['', '.skill'].includes(extension)) {
      throw new AppError('INVALID_ARGUMENT', 'only folders or .zip/.skill packages are supported')
    }
  } else if (!['.zip', '.skill'].includes(extension)) {
    throw new AppError('INVALID_ARGUMENT', 'only .zip or .skill packages are supported')
  } else if (stat.size > SKILL_MAX_IMPORT_BYTES) {
    throw new AppError('INVALID_ARGUMENT', 'skill package exceeds 20 MB')
  }

  const files = stat.isDirectory() ? walkFolder(absolute) : await readZipFiles(absolute)
  const views = validateFiles(files)
  const bodyFile = files.find((file) => file.path === 'SKILL.md')!
  const parsed = parseSkillMarkdown(bodyFile.bytes.toString('utf8'))!
  const repos = createRepositories(getSkillDb())
  const collision = repos.skills.list().find((item) => item.name === parsed.name)

  let id = newId()
  if (collision) {
    if (conflict === 'overwrite' && collision.source === 'imported') {
      service.remove(collision.id)
    } else {
      id = `${newId()}-${collision.id.slice(0, 6)}`
    }
  }

  const dir = join(destRoot, id)
  mkdirSync(dir, { recursive: true })
  try {
    for (const file of files) {
      const target = join(dir, safeRelativePath(file.path))
      mkdirSync(resolve(target, '..'), { recursive: true })
      writeFileSync(target, file.bytes)
    }
  } catch (error) {
    rmSync(dir, { recursive: true, force: true })
    throw error
  }

  const created = repos.skills.create({
    id,
    name: parsed.name,
    description: parsed.description,
    version: parsed.version,
    author: parsed.author,
    source: 'imported',
    content_hash: createHash('sha256').update(bodyFile.bytes).digest('hex'),
    dir_path: dir,
    enabled: 0,
    trust: 'unverified',
    risk_ack_at: null,
    body_tokens: estimateTokens(parsed.body),
    file_count: views.length,
    size_bytes: views.reduce((sum, item) => sum + item.sizeBytes, 0),
    imported_at: nowIso(),
  })
  service.notifyChanged()
  return service.get(created.id)!
}

let dbRef: MarlDatabase | null = null
function getSkillDb(): MarlDatabase {
  if (!dbRef) throw new AppError('INTERNAL', 'skill service not initialised')
  return dbRef
}

export function initSkillService(db: MarlDatabase): void {
  dbRef = db
  const repos = createRepositories(db)
  seedBuiltinSkills(repos)
  singleton = createSkillService(db, repos)
}

export function getSkillService(): SkillService {
  if (!singleton) throw new AppError('INTERNAL', 'skill service not initialised')
  return singleton
}

/** Null-safe accessor for optional integrations before `initSkillService`. */
export function getSkillServiceOrNull(): SkillService | null {
  return singleton
}
