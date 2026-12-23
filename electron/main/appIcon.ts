/**
 * App icon assets (S15/S70). All artwork comes from `build/logo-source.png`
 * through `npm run icon`; nothing is drawn in code here. Vite copies
 * `src/public` into `out/renderer`, and the bundled main process sits in
 * `out/main`, so `__dirname/../renderer` resolves the same files in dev and
 * inside app.asar.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { nativeImage, type NativeImage } from 'electron'

export const ICON_DIR = join(__dirname, '../renderer')

export function iconPath(name: string, dir: string = ICON_DIR): string {
  return join(dir, name)
}

/** Path used by BrowserWindow's `icon` (taskbar and window chrome on Windows). */
export function getAppIconPath(dir: string = ICON_DIR): string {
  return iconPath('app-icon.png', dir)
}

/** Tray image with explicit 1x/2x representations for Windows scaling. */
export function buildTrayImage(dir: string = ICON_DIR): NativeImage {
  const image = nativeImage.createFromPath(iconPath('tray-16.png', dir))
  image.addRepresentation({
    scaleFactor: 2,
    width: 32,
    height: 32,
    buffer: readFileSync(iconPath('tray-32.png', dir)),
  })
  return image
}
