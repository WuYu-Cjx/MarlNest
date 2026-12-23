'use strict'

const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { execFile, spawn } = require('node:child_process')

const VERSION = '1.0.0'
const APP_EXE = 'Marl Nest.exe'
const REPO_URL = 'https://github.com/WuYu-Cjx/MarlNest'
const REG_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\MarlNestSetup'
const TAR = path.join(process.env['SystemRoot'] || 'C:\\Windows', 'System32', 'tar.exe')

let mainWindow = null

function payloadPath() {
  const base = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', '..')
  return path.join(base, 'payload', 'payload.zip')
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 960,
    height: 680,
    minWidth: 900,
    minHeight: 640,
    frame: false,
    resizable: false,
    show: false,
    backgroundColor: '#ffffff',
    icon: path.join(__dirname, '..', 'build', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'))
  mainWindow.once('ready-to-show', () => mainWindow && mainWindow.show())
  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

app.whenReady().then(createWindow)

app.on('window-all-closed', () => app.quit())

// --- Window chrome ---------------------------------------------------------
ipcMain.handle('win:close', () => mainWindow && mainWindow.close())
ipcMain.handle('win:minimize', () => mainWindow && mainWindow.minimize())

// --- Metadata --------------------------------------------------------------
ipcMain.handle('meta:get', () => ({
  version: VERSION,
  repoUrl: REPO_URL,
  defaultDir: path.join(
    process.env['LOCALAPPDATA'] || path.join(process.env['USERPROFILE'] || 'C:\\Users', 'AppData', 'Local'),
    'Programs',
    'Marl Nest'
  )
}))

// --- Step 1: languages -----------------------------------------------------
const LANGUAGES = [
  { code: 'zh-CN', label: '简体中文' },
  { code: 'zh-TW', label: '繁體中文' },
  { code: 'en', label: 'English' },
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
  { code: 'de', label: 'Deutsch' },
  { code: 'fr', label: 'Français' },
  { code: 'es', label: 'Español' },
  { code: 'pt-BR', label: 'Português (Brasil)' },
  { code: 'it', label: 'Italiano' },
  { code: 'ru', label: 'Русский' },
  { code: 'ar', label: 'العربية', rtl: true },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'id', label: 'Bahasa Indonesia' },
  { code: 'tr', label: 'Türkçe' },
  { code: 'vi', label: 'Tiếng Việt' },
  { code: 'th', label: 'ไทย' },
  { code: 'pl', label: 'Polski' },
  { code: 'nl', label: 'Nederlands' }
]

ipcMain.handle('meta:languages', () => LANGUAGES)

// --- Step 3: folder picker -------------------------------------------------
ipcMain.handle('dir:pick', async () => {
  if (!mainWindow) return null
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '选择安装位置',
    properties: ['openDirectory', 'createDirectory', 'dontAddToRecent']
  })
  if (result.canceled || result.filePaths.length === 0) return null
  return result.filePaths[0]
})

ipcMain.handle('dir:exists', (_event, target) => {
  try {
    return fs.existsSync(path.join(target, APP_EXE))
  } catch {
    return false
  }
})

function runReg(args) {
  return new Promise((resolve) => {
    execFile('reg.exe', args, { windowsHide: true }, (error) => resolve(!error))
  })
}

async function writeShortcuts(target, options) {
  const exe = path.join(target, APP_EXE)
  const desktop = app.getPath('desktop')
  const programs = path.join(
    app.getPath('appData'),
    'Microsoft',
    'Windows',
    'Start Menu',
    'Programs'
  )
  const link = {
    target: exe,
    icon: exe,
    iconIndex: 0,
    description: 'Marl Nest'
  }
  if (options && options.desktopShortcut) {
    try {
      fs.mkdirSync(desktop, { recursive: true })
      await shell.writeShortcutLink(path.join(desktop, 'Marl Nest.lnk'), 'create', link)
    } catch {
      /* desktop shortcut is best-effort */
    }
  }
  try {
    fs.mkdirSync(programs, { recursive: true })
    await shell.writeShortcutLink(path.join(programs, 'Marl Nest.lnk'), 'create', link)
  } catch {
    /* start menu shortcut is best-effort */
  }
}

async function writeRegistry(target) {
  const exe = path.join(target, APP_EXE)
  const base = ['add', REG_KEY, '/f']
  await runReg([...base, '/v', 'DisplayName', '/t', 'REG_SZ', '/d', 'Marl Nest'])
  await runReg([...base, '/v', 'DisplayVersion', '/t', 'REG_SZ', '/d', VERSION])
  await runReg([...base, '/v', 'Publisher', '/t', 'REG_SZ', '/d', 'Marl Nest'])
  await runReg([...base, '/v', 'InstallLocation', '/t', 'REG_SZ', '/d', target])
  await runReg([...base, '/v', 'DisplayIcon', '/t', 'REG_SZ', '/d', exe])
  await runReg([
    ...base,
    '/v',
    'UninstallString',
    '/t',
    'REG_SZ',
    '/d',
    `"${path.join(target, 'uninstall.cmd')}"`
  ])
  await runReg([...base, '/v', 'NoModify', '/t', 'REG_DWORD', '/d', '1'])
  await runReg([...base, '/v', 'NoRepair', '/t', 'REG_DWORD', '/d', '1'])
}

function writeUninstaller(target) {
  const script = [
    '@echo off',
    'setlocal',
    'reg delete "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\MarlNestSetup" /f >nul 2>&1',
    'echo Uninstalling Marl Nest...',
    'timeout /t 2 /nobreak >nul',
    `if exist "%~dp0${APP_EXE}" taskkill /f /im "${APP_EXE}" >nul 2>&1`,
    'cd /d "%~dp0.."',
    `rmdir /s /q "${path.basename(target)}"`,
    'echo Marl Nest has been uninstalled.',
    'timeout /t 2 /nobreak >nul'
  ].join('\r\n')
  fs.writeFileSync(path.join(target, 'uninstall.cmd'), script, 'utf8')
}

function runTar(args, onLine) {
  return new Promise((resolve) => {
    const child = spawn(TAR, args, { windowsHide: true })
    let settled = false
    let lastErr = ''
    const fail = (msg) => {
      if (settled) return
      settled = true
      resolve({ ok: false, error: msg })
    }
    child.stderr.on('data', (buf) => {
      const line = buf.toString('utf8').trim()
      if (line) lastErr = line
      if (line && onLine) onLine(line)
    })
    child.on('error', (err) => fail(err && err.message ? err.message : String(err)))
    child.on('close', (code) => {
      if (settled) return
      settled = true
      if (code === 0) return resolve({ ok: true })
      const detail = lastErr.replace(/^tar(\.exe)?:\s*/i, '')
      resolve({
        ok: false,
        error: detail ? `解压失败：${detail}（代码 ${code}）` : `解压失败（代码 ${code}）`
      })
    })
  })
}

// Stop any Marl Nest process running from the install folder so its files can
// be overwritten. Only processes whose executable lives in `target` are killed.
function stopRunningApp(target) {
  return new Promise((resolve) => {
    const dir = path.resolve(target).replace(/'/g, "''")
    const script = [
      `$dir = [System.IO.Path]::GetFullPath('${dir}')`,
      'Get-Process -ErrorAction SilentlyContinue | Where-Object {',
      '  try { $p = $_.Path; $p -and ([System.IO.Path]::GetDirectoryName($p) -ieq $dir) } catch { $false }',
      '} | ForEach-Object { try { $_.Kill() } catch {} }'
    ].join('\n')
    const encoded = Buffer.from(script, 'utf16le').toString('base64')
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { windowsHide: true },
      () => resolve()
    )
  })
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// Wait until the install folder's exe is no longer locked by a running process.
async function waitForUnlock(target) {
  const exe = path.join(target, APP_EXE)
  for (let i = 0; i < 20; i++) {
    if (!fs.existsSync(exe)) return true
    try {
      const fd = fs.openSync(exe, 'r+')
      fs.closeSync(fd)
      return true
    } catch {
      await sleep(250)
    }
  }
  return false
}

// --- Step 3: install -------------------------------------------------------
ipcMain.handle('install:run', async (event, target, options) => {
  try {
    const zip = payloadPath()
    if (!fs.existsSync(zip)) throw new Error('安装文件缺失，请重新下载安装程序。')
    fs.mkdirSync(target, { recursive: true })

    // Overwriting an existing install fails while the old app is running:
    // Windows locks the exe and native modules. Stop it first, then wait for
    // the files to be released.
    await stopRunningApp(target)
    await waitForUnlock(target)

    // Extract the compressed payload straight into the target. Windows bsdtar
    // is native and extracts ~545 MB in a few seconds, far faster than copying
    // 119 individual files over IPC. Report progress by counting extracted files.
    event.sender.send('install:progress', { done: 0, total: 100, name: 'payload' })
    // bsdtar is quiet on success, so drive a smooth progress ramp on a timer
    // and cap it at 92% until extraction actually completes.
    let pct = 0
    const ticker = setInterval(() => {
      pct = Math.min(92, pct + 2)
      event.sender.send('install:progress', { done: pct, total: 100, name: 'payload' })
    }, 90)
    let result = await runTar(['-xf', zip, '-C', target], () => {
      pct = Math.min(90, pct + 1)
    })
    // A process that was still shutting down can hold locks briefly; give it
    // a moment and retry once before reporting failure.
    for (let attempt = 0; !result.ok && attempt < 2; attempt++) {
      await sleep(1200)
      await stopRunningApp(target)
      await waitForUnlock(target)
      result = await runTar(['-xf', zip, '-C', target], () => {
        pct = Math.min(90, pct + 1)
      })
    }
    clearInterval(ticker)
    if (!result.ok) throw new Error(result.error)

    event.sender.send('install:progress', { done: 97, total: 100, name: 'finish' })
    writeUninstaller(target)
    await writeShortcuts(target, options)
    await writeRegistry(target)
    event.sender.send('install:progress', { done: 100, total: 100, name: 'finish' })
    return { ok: true, target }
  } catch (error) {
    return { ok: false, error: error && error.message ? error.message : String(error) }
  }
})

// --- Completion actions ----------------------------------------------------
ipcMain.handle('app:launch', (_event, target) => {
  const exe = path.join(target, APP_EXE)
  if (!fs.existsSync(exe)) return false
  shell.openPath(exe)
  return true
})

ipcMain.handle('app:openRepo', () => {
  shell.openExternal(REPO_URL)
})
