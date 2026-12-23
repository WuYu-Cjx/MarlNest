/**
 * External-link policy (S14): every http/https/mailto link opened by the app
 * goes through here, so the "外部链接打开方式" setting is honoured everywhere
 * (About page, future AI answers, window.open / navigation attempts).
 *
 * - `linkBrowser = 'system'` (default) -> shell.openExternal
 * - `linkBrowser = <id>` -> launch that executable with the URL as argument;
 *   when it is no longer installed or fails to start, fall back to the system
 *   default and report `fellBack: true` so the UI can explain what happened.
 */
import { spawn } from 'node:child_process'
import { shell } from 'electron'
import type { OpenExternalResult } from '@shared/ipc'
import { isExternalUrl } from '@shared/urls'
import { logger } from '../main/logger'
import { getInstalledBrowsers, resolveBrowserChoice } from './browsers'
import { AppError } from './errors'
import { getSetting } from './settings'

function launchWithBrowser(exePath: string, url: string): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false
    const finish = (ok: boolean): void => {
      if (settled) return
      settled = true
      resolve(ok)
    }
    try {
      const child = spawn(exePath, [url], { detached: true, stdio: 'ignore', windowsHide: false })
      child.once('error', () => finish(false))
      child.once('spawn', () => {
        child.unref()
        finish(true)
      })
    } catch {
      finish(false)
    }
  })
}

async function openWithSystem(url: string): Promise<void> {
  try {
    await shell.openExternal(url)
  } catch (error) {
    logger.warn('failed to open external url with system browser', error)
    throw new AppError('OPEN_FAILED', 'failed to open external url')
  }
}

export async function openExternalUrl(rawUrl: string): Promise<OpenExternalResult> {
  if (!isExternalUrl(rawUrl)) {
    throw new AppError('INVALID_ARGUMENT', 'unsupported url')
  }

  const browsers = await getInstalledBrowsers()
  const choice = getSetting('linkBrowser') ?? 'system'
  const { browser, fellBack } = resolveBrowserChoice(browsers, choice)

  if (browser) {
    const launched = await launchWithBrowser(browser.exePath, rawUrl)
    if (launched) return { used: browser.id, fellBack: false }
    logger.warn('failed to launch configured browser, falling back to system default', {
      browser: browser.id,
    })
    await openWithSystem(rawUrl)
    return { used: 'system', fellBack: true }
  }

  if (fellBack) {
    logger.warn('configured browser is not installed, falling back to system default', { choice })
  }
  await openWithSystem(rawUrl)
  return { used: 'system', fellBack }
}
