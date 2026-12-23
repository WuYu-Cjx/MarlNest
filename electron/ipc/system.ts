import { app } from 'electron'
import { IPC_CHANNELS, type BrowserInfo, type GetBrowsersOptions } from '@shared/ipc'
import { getInstalledBrowsers, type DetectedBrowser } from '../services/browsers'
import { AppError } from '../services/errors'
import { openExternalUrl } from '../services/externalLinks'
import { registerHandler } from './handle'
import { assertString } from './result'

const iconCache = new Map<string, string | null>()

async function iconFor(exePath: string): Promise<string | null> {
  if (iconCache.has(exePath)) return iconCache.get(exePath) ?? null
  let dataUrl: string | null = null
  try {
    const image = await app.getFileIcon(exePath, { size: 'small' })
    if (!image.isEmpty()) dataUrl = image.toDataURL()
  } catch {
    dataUrl = null
  }
  iconCache.set(exePath, dataUrl)
  return dataUrl
}

function readRefreshOption(value: unknown): boolean {
  if (value === undefined || value === null) return false
  if (typeof value !== 'object') {
    throw new AppError('INVALID_ARGUMENT', 'options must be an object')
  }
  return (value as GetBrowsersOptions).refresh === true
}

export function registerSystemIpc(): void {
  registerHandler(IPC_CHANNELS.systemGetBrowsers, async (options): Promise<BrowserInfo[]> => {
    const detected: DetectedBrowser[] = await getInstalledBrowsers({
      refresh: readRefreshOption(options),
    })
    return Promise.all(
      detected.map(async (browser) => ({
        ...browser,
        iconDataUrl: await iconFor(browser.exePath),
      })),
    )
  })

  registerHandler(IPC_CHANNELS.systemOpenExternal, (url) =>
    openExternalUrl(assertString(url, 'url')),
  )
}
