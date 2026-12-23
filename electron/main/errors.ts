import { dialog } from 'electron'
import { APP_PATHS } from './paths'
import { logger } from './logger'

let installed = false
let lastDialogAt = 0

function report(kind: string, error: unknown): void {
  logger.error(`[${kind}]`, error)
  const now = Date.now()
  // Avoid stacking error dialogs when failures cascade.
  if (now - lastDialogAt < 5000) return
  lastDialogAt = now
  try {
    dialog.showErrorBox(
      'Marl 遇到未处理的错误',
      `程序发生了未预期的错误，详情已写入本地日志。\n日志目录：${APP_PATHS.logs}`,
    )
  } catch {
    // Nothing else we can do safely here.
  }
}

export function installErrorHandlers(): void {
  if (installed) return
  installed = true
  process.on('uncaughtException', (error) => {
    report('uncaughtException', error)
  })
  process.on('unhandledRejection', (reason) => {
    report('unhandledRejection', reason instanceof Error ? reason : new Error(String(reason)))
  })
}
