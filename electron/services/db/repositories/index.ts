import type { MarlDatabase } from '../index'
import { createProviderRepository } from './providers'
import { createModelRepository } from './models'
import { createPositionRepository } from './positions'
import { createMemberRepository } from './members'
import { createRoomRepository } from './rooms'
import { createMessageRepository } from './messages'
import { createRunRepository } from './runs'
import { createTaskRepository } from './tasks'
import { createAttachmentRepository } from './attachments'
import { createUsageLogRepository } from './usageLogs'
import { createMemoryRepository } from './memories'
import { createProactiveTaskRepository } from './proactiveTasks'
import { createSkillRepository } from './skills'
import { createLimitEventRepository } from './limitEvents'
import { createSettingRepository } from './settings'

export interface Repositories {
  providers: ReturnType<typeof createProviderRepository>
  models: ReturnType<typeof createModelRepository>
  positions: ReturnType<typeof createPositionRepository>
  members: ReturnType<typeof createMemberRepository>
  rooms: ReturnType<typeof createRoomRepository>
  messages: ReturnType<typeof createMessageRepository>
  runs: ReturnType<typeof createRunRepository>
  tasks: ReturnType<typeof createTaskRepository>
  attachments: ReturnType<typeof createAttachmentRepository>
  usageLogs: ReturnType<typeof createUsageLogRepository>
  memories: ReturnType<typeof createMemoryRepository>
  proactiveTasks: ReturnType<typeof createProactiveTaskRepository>
  skills: ReturnType<typeof createSkillRepository>
  limitEvents: ReturnType<typeof createLimitEventRepository>
  settings: ReturnType<typeof createSettingRepository>
}

/** Assemble all repositories against one database handle. */
export function createRepositories(db: MarlDatabase): Repositories {
  return {
    providers: createProviderRepository(db),
    models: createModelRepository(db),
    positions: createPositionRepository(db),
    members: createMemberRepository(db),
    rooms: createRoomRepository(db),
    messages: createMessageRepository(db),
    runs: createRunRepository(db),
    tasks: createTaskRepository(db),
    attachments: createAttachmentRepository(db),
    usageLogs: createUsageLogRepository(db),
    memories: createMemoryRepository(db),
    proactiveTasks: createProactiveTaskRepository(db),
    skills: createSkillRepository(db),
    limitEvents: createLimitEventRepository(db),
    settings: createSettingRepository(db),
  }
}
