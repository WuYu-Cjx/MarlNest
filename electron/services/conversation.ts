/**
 * Per-conversation settings shared by direct (DM) rooms and team rooms:
 * task brief, permission mode, working folder and proactive-message opt-in.
 */
import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import { IPC_CHANNELS } from '@shared/ipc'
import type { Room } from '@shared/types'
import {
  DEFAULT_CONVERSATION_SETTINGS,
  TASK_BRIEF_MAX,
  WORKSPACE_DIR_MAX,
  isPermissionMode,
  type ConversationChangedEvent,
  type ConversationSettings,
  type ConversationSettingsUpdate,
} from '@shared/conversation'
import type { MarlDatabase } from './db'
import { createRepositories, type Repositories } from './db/repositories'
import { AppError } from './errors'
import { broadcastToAll } from '../main/window'
import { logger } from '../main/logger'

export interface ConversationService {
  get(roomId: unknown): ConversationSettings
  updateSettings(input: unknown): ConversationSettings
}

export function settingsOfRoom(room: Room): ConversationSettings {
  return {
    taskBrief: room.task_brief ?? '',
    permissionMode: isPermissionMode(room.permission_mode)
      ? room.permission_mode
      : DEFAULT_CONVERSATION_SETTINGS.permissionMode,
    workspaceDir: room.workspace_dir ?? '',
    proactiveEnabled: room.proactive_enabled === 1,
  }
}

export function createConversationService(db: MarlDatabase, repos?: Repositories): ConversationService {
  const r = repos ?? createRepositories(db)

  function emitChanged(room: Room): void {
    const payload: ConversationChangedEvent = {
      roomId: room.id,
      kind: room.type === 'team' ? 'team' : 'direct',
    }
    try {
      broadcastToAll(IPC_CHANNELS.conversationChanged, payload)
    } catch (error) {
      logger.warn('conversation broadcast failed', { error })
    }
  }

  function get(roomId: unknown): ConversationSettings {
    if (typeof roomId !== 'string' || !roomId) throw new AppError('INVALID_ARGUMENT', 'roomId is required')
    const room = r.rooms.get(roomId)
    if (!room) throw new AppError('NOT_FOUND', 'room not found')
    return settingsOfRoom(room)
  }

  function updateSettings(input: unknown): ConversationSettings {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new AppError('INVALID_ARGUMENT', 'input must be an object')
    }
    const raw = input as Partial<ConversationSettingsUpdate>
    if (typeof raw.roomId !== 'string' || !raw.roomId) {
      throw new AppError('INVALID_ARGUMENT', 'roomId is required')
    }
    const room = r.rooms.get(raw.roomId)
    if (!room) throw new AppError('NOT_FOUND', 'room not found')

    const patch: {
      task_brief?: string
      permission_mode?: Room['permission_mode']
      workspace_dir?: string
      proactive_enabled?: number
    } = {}

    if (raw.taskBrief !== undefined) {
      if (typeof raw.taskBrief !== 'string') throw new AppError('INVALID_ARGUMENT', 'taskBrief must be a string')
      const brief = raw.taskBrief.trim()
      if (brief.length > TASK_BRIEF_MAX) {
        throw new AppError('INVALID_ARGUMENT', `taskBrief exceeds ${TASK_BRIEF_MAX} characters`)
      }
      patch.task_brief = brief
    }
    if (raw.permissionMode !== undefined) {
      if (!isPermissionMode(raw.permissionMode)) {
        throw new AppError('INVALID_ARGUMENT', 'invalid permissionMode')
      }
      patch.permission_mode = raw.permissionMode
    }
    if (raw.workspaceDir !== undefined) {
      if (typeof raw.workspaceDir !== 'string') throw new AppError('INVALID_ARGUMENT', 'workspaceDir must be a string')
      const trimmed = raw.workspaceDir.trim()
      if (trimmed.length > WORKSPACE_DIR_MAX) {
        throw new AppError('INVALID_ARGUMENT', `workspaceDir exceeds ${WORKSPACE_DIR_MAX} characters`)
      }
      if (trimmed) {
        const target = resolve(trimmed)
        let isDir = false
        try {
          isDir = statSync(target).isDirectory()
        } catch {
          isDir = false
        }
        if (!isDir) throw new AppError('INVALID_ARGUMENT', 'workspace folder does not exist')
        patch.workspace_dir = target
      } else {
        patch.workspace_dir = ''
      }
    }
    if (raw.proactiveEnabled !== undefined) {
      if (typeof raw.proactiveEnabled !== 'boolean') {
        throw new AppError('INVALID_ARGUMENT', 'proactiveEnabled must be a boolean')
      }
      patch.proactive_enabled = raw.proactiveEnabled ? 1 : 0
    }

    const updated = r.rooms.update(room.id, patch) ?? room
    emitChanged(updated)
    return settingsOfRoom(updated)
  }

  return { get, updateSettings }
}

let singleton: ConversationService | null = null

export function initConversationService(db: MarlDatabase): ConversationService {
  singleton = createConversationService(db)
  return singleton
}

export function getConversationService(): ConversationService {
  if (!singleton) throw new AppError('INTERNAL', 'conversation service not initialised')
  return singleton
}
