/**
 * Data cleanup service (S64).
 *
 * Deletes chat records by three scopes — all, one team room, or one model's
 * direct rooms — inside a single transaction. SQLite foreign keys cascade
 * messages/runs/attachments/tasks/usage/proactive rows when a room is removed;
 * orphaned attachment files are then released by SHA refcount. Usage logs and
 * memories are preserved unless the caller opts in.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import JSZip from 'jszip'
import type { MarlDatabase } from './db'
import { createRepositories, type Repositories } from './db/repositories'
import { nowIso } from './db/helpers'
import { IPC_CHANNELS } from '@shared/ipc'
import { AppError } from './errors'
import { broadcastToAll } from '../main/window'
import { logger } from '../main/logger'
import { APP_PATHS } from '../main/paths'
import type {
  CleanupPreview,
  CleanupScope,
  CleanupTarget,
  ClearChatsResult,
  ExportBackupResult,
} from '@shared/cleanup'
import type { AttachmentService } from './attachment'

export interface CleanupServiceOptions {
  db: MarlDatabase
  attachments: AttachmentService
  emit?: (channel: string, payload: unknown) => void
}

export interface CleanupService {
  preview(): CleanupPreview
  exportBackup(destination: string): Promise<ExportBackupResult>
  clearChats(input: unknown): Promise<ClearChatsResult>
  onChanged(listener: () => void): () => void
}

/** Resolve a scope to the concrete room ids it deletes. */
export function roomsForScope(
  scope: CleanupScope,
  repos: Repositories,
): { roomIds: string[]; label: string } {
  if (scope.kind === 'all') {
    return { roomIds: repos.rooms.list().map((room) => room.id), label: 'all' }
  }
  if (scope.kind === 'room') {
    const room = repos.rooms.get(scope.roomId)
    if (!room) throw new AppError('NOT_FOUND', 'room not found')
    return { roomIds: [room.id], label: room.name }
  }
  const model = repos.models.get(scope.modelId)
  if (!model) throw new AppError('NOT_FOUND', 'model not found')
  // Only direct rooms bound to this model; team/group rooms are preserved.
  const roomIds = repos.rooms
    .listByType('direct')
    .filter((room) => room.model_id === scope.modelId)
    .map((room) => room.id)
  return { roomIds, label: model.display_name || model.model_key }
}

export function createCleanupService(options: CleanupServiceOptions): CleanupService {
  const { db, attachments } = options
  const repos: Repositories = createRepositories(db)
  const emit = options.emit ?? ((channel, payload) => broadcastToAll(channel, payload))
  const changedListeners = new Set<() => void>()

  function changed(): void {
    for (const listener of changedListeners) {
      try {
        listener()
      } catch (error) {
        logger.warn('cleanup changed listener failed', error)
      }
    }
    try {
      emit(IPC_CHANNELS.dataChanged, null)
    } catch (error) {
      logger.warn('cleanup broadcast failed', error)
    }
  }

  function statsFor(
    roomIds: string[],
  ): Pick<CleanupTarget, 'roomCount' | 'messageCount' | 'attachmentBytes' | 'active'> {
    let messageCount = 0
    let attachmentBytes = 0
    let active = false
    const unique = [...new Set(roomIds)]
    for (const roomId of unique) {
      messageCount += repos.messages.listByRoom(roomId).length
      for (const row of repos.attachments.listByRoom(roomId)) {
        attachmentBytes += row.size_bytes
      }
      if (repos.runs.activeByRoom(roomId)) active = true
    }
    return { roomCount: unique.length, messageCount, attachmentBytes, active }
  }

  function preview(): CleanupPreview {
    const all = repos.rooms.list()
    const targets: CleanupTarget[] = []
    targets.push({
      key: 'all',
      scope: { kind: 'all' },
      label: 'all',
      ...statsFor(all.map((room) => room.id)),
    })
    for (const room of repos.rooms.listByType('team')) {
      targets.push({
        key: `room:${room.id}`,
        scope: { kind: 'room', roomId: room.id },
        label: room.name,
        ...statsFor([room.id]),
      })
    }
    const allModels = repos.providers
      .list()
      .flatMap((provider) => repos.models.listByProvider(provider.id))
    for (const model of allModels) {
      const ids = repos.rooms
        .listByType('direct')
        .filter((room) => room.model_id === model.id)
        .map((room) => room.id)
      if (ids.length === 0) continue
      targets.push({
        key: `model:${model.id}`,
        scope: { kind: 'model', modelId: model.id },
        label: model.display_name || model.model_key,
        ...statsFor(ids),
      })
    }
    return { targets, generatedAt: nowIso() }
  }

  async function exportBackup(destination: string): Promise<ExportBackupResult> {
    if (typeof destination !== 'string' || !destination.trim()) {
      throw new AppError('INVALID_ARGUMENT', 'destination is required')
    }
    const zip = new JSZip()
    if (existsSync(APP_PATHS.db)) {
      zip.file('marl.db', readFileSync(APP_PATHS.db))
      for (const suffix of ['-wal', '-shm']) {
        const side = `${APP_PATHS.db}${suffix}`
        if (existsSync(side)) zip.file(`marl.db${suffix}`, readFileSync(side))
      }
    }
    const attachmentsRoot = resolve(APP_PATHS.attachments)
    if (existsSync(attachmentsRoot)) {
      const addDir = (dir: string, prefix: string): void => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          const full = join(dir, entry.name)
          if (entry.isDirectory()) addDir(full, `${prefix}${entry.name}/`)
          else if (entry.isFile()) zip.file(`${prefix}${entry.name}`, readFileSync(full))
        }
      }
      addDir(attachmentsRoot, 'attachments/')
    }
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
    writeFileSync(destination, buffer)
    return { path: destination, bytes: buffer.length }
  }

  async function clearChats(raw: unknown): Promise<ClearChatsResult> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new AppError('INVALID_ARGUMENT', 'input must be an object')
    }
    const input = raw as Record<string, unknown>
    if (input.acknowledged !== true) {
      throw new AppError('INVALID_ARGUMENT', 'acknowledgement required')
    }
    if (typeof input.clearUsage !== 'boolean' || typeof input.clearMemory !== 'boolean') {
      throw new AppError('INVALID_ARGUMENT', 'clearUsage and clearMemory are required')
    }
    const scope = input.scope as CleanupScope
    if (!scope || (scope.kind !== 'all' && scope.kind !== 'room' && scope.kind !== 'model')) {
      throw new AppError('INVALID_ARGUMENT', 'invalid scope')
    }

    const { roomIds } = roomsForScope(scope, repos)
    const skippedActiveRooms: string[] = []
    const deletable: string[] = []
    for (const roomId of roomIds) {
      if (repos.runs.activeByRoom(roomId)) skippedActiveRooms.push(roomId)
      else deletable.push(roomId)
    }
    if (deletable.length === 0) {
      return {
        roomsDeleted: 0,
        messagesDeleted: 0,
        attachmentsDeleted: 0,
        usageDeleted: 0,
        memoriesDeleted: 0,
        skippedActiveRooms,
      }
    }

    // Collect attachment SHAs + a message count before the cascade removes rows.
    const shas: string[] = []
    let messagesDeleted = 0
    for (const roomId of deletable) {
      messagesDeleted += repos.messages.listByRoom(roomId).length
      for (const row of repos.attachments.listByRoom(roomId)) shas.push(row.sha256)
    }

    let usageDeleted = 0
    let memoriesDeleted = 0
    const run = db.transaction(() => {
      if (input.clearUsage) {
        usageDeleted = db
          .prepare(
            `DELETE FROM usage_logs WHERE room_id IN (${deletable.map(() => '?').join(',')})`,
          )
          .run(...deletable).changes
      }
      if (input.clearMemory) {
        for (const roomId of deletable) {
          memoriesDeleted += repos.memories.detachSourceRoom(roomId)
        }
      }
      // Detach remaining references that point at messages in these rooms so
      // the room DELETE cascade does not violate message FKs.
      db.prepare(
        `UPDATE messages SET reply_to = NULL WHERE reply_to IN (
           SELECT id FROM messages WHERE room_id IN (${deletable.map(() => '?').join(',')})
         )`,
      ).run(...deletable)
      const placeholders = deletable.map(() => '?').join(',')
      const messageIds = `SELECT id FROM messages WHERE room_id IN (${placeholders})`
      // Every table holding a non-cascade FK to messages/rooms must be
      // detached before the room DELETE, otherwise SQLite rejects the cascade.
      db.prepare(
        `UPDATE memories SET source_message_id = NULL WHERE source_message_id IN (${messageIds})`,
      ).run(...deletable)
      db.prepare(`UPDATE usage_logs SET message_id = NULL WHERE message_id IN (${messageIds})`).run(
        ...deletable,
      )
      db.prepare(
        `UPDATE tasks SET result_message_id = NULL WHERE result_message_id IN (${messageIds})`,
      ).run(...deletable)
      db.prepare(
        `UPDATE proactive_tasks SET last_result_message_id = NULL WHERE last_result_message_id IN (${messageIds})`,
      ).run(...deletable)
      db.prepare(
        `UPDATE proactive_tasks SET source_message_id = NULL WHERE source_message_id IN (${messageIds})`,
      ).run(...deletable)
      db.prepare(`UPDATE messages SET reply_snapshot = '' WHERE room_id IN (${placeholders})`).run(
        ...deletable,
      )
      db.prepare(`UPDATE limit_events SET room_id = NULL WHERE room_id IN (${placeholders})`).run(
        ...deletable,
      )
      // Chat rooms may hold a secretary reference and proactive tasks may
      // point at a room; both are detached by the room cascade only when the
      // FK declares ON DELETE CASCADE. Be explicit for the message side.
      db.prepare(`UPDATE messages SET run_id = NULL WHERE room_id IN (${placeholders})`).run(
        ...deletable,
      )
      for (const roomId of deletable) repos.rooms.remove(roomId)
    })
    run()

    // Release attachment files whose SHA no longer has any row.
    const before = [...new Set(shas)]
    await attachments.releaseIfUnreferenced(before)

    const result: ClearChatsResult = {
      roomsDeleted: deletable.length,
      messagesDeleted,
      attachmentsDeleted: shas.length,
      usageDeleted,
      memoriesDeleted,
      skippedActiveRooms,
    }
    logger.info('chat records cleared', result)
    changed()
    return result
  }

  return {
    preview,
    exportBackup,
    clearChats,
    onChanged(listener) {
      changedListeners.add(listener)
      return () => changedListeners.delete(listener)
    },
  }
}

let singleton: CleanupService | null = null

export function initCleanupService(db: MarlDatabase, attachments: AttachmentService): void {
  singleton = createCleanupService({ db, attachments })
}

export function getCleanupService(): CleanupService {
  if (!singleton) throw new Error('cleanup service not initialised')
  return singleton
}
