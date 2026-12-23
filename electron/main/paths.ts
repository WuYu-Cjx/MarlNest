import { join } from 'node:path'
import { app } from 'electron'

/**
 * Every filesystem location owned by Marl is derived from this object.
 * No other module should join userData paths by hand.
 */
const userDataDir = app.getPath('userData')

export const APP_PATHS = Object.freeze({
  userData: userDataDir,
  db: join(userDataDir, 'marl.db'),
  attachments: join(userDataDir, 'attachments'),
  skills: join(userDataDir, 'skills'),
  logs: join(userDataDir, 'logs'),
  windowState: join(userDataDir, 'window-state.json'),
})

export type AppPaths = typeof APP_PATHS
