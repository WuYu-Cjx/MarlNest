/**
 * Browser detection + external link policy tests (S14). Only pure helpers are
 * exercised so the tests never touch the real registry.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isExternalUrl } from '@shared/urls'
import { trayLabels } from '@shared/trayLabels'
import {
  browserIdFromExe,
  decodeRegOutput,
  filesystemBrowserCandidates,
  parseCommandExe,
  parseRegDefaultValue,
  parseRegSubkeys,
  resolveBrowserChoice,
} from '../browsers'

const SAMPLE_SUBKEYS = [
  '',
  'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet',
  '    (Default)    REG_SZ    (value not set)',
  '',
  'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Google Chrome',
  'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Microsoft Edge',
  'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Google Chrome\\shell',
  '',
].join('\r\n')

const SAMPLE_COMMAND = [
  '',
  'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Google Chrome\\shell\\open\\command',
  '    (Default)    REG_SZ    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"',
  '',
].join('\r\n')

const SAMPLE_COMMAND_EXPANDED = [
  'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Firefox-308046B0AF4A39CB\\shell\\open\\command',
  '    (Default)    REG_EXPAND_SZ    C:\\Program Files\\Mozilla Firefox\\firefox.exe -osint -url "%1"',
  '',
].join('\r\n')

test('S14: parseRegSubkeys lists only direct children, deduplicated', () => {
  const leaves = parseRegSubkeys(SAMPLE_SUBKEYS, 'HKLM\\SOFTWARE\\Clients\\StartMenuInternet')
  assert.deepEqual(leaves, ['Google Chrome', 'Microsoft Edge'])
})

test('S14: parseRegDefaultValue reads REG_SZ and REG_EXPAND_SZ values', () => {
  assert.equal(
    parseRegDefaultValue(SAMPLE_COMMAND),
    '"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"',
  )
  assert.equal(
    parseRegDefaultValue(SAMPLE_COMMAND_EXPANDED),
    'C:\\Program Files\\Mozilla Firefox\\firefox.exe -osint -url "%1"',
  )
  assert.equal(parseRegDefaultValue('(Default)    REG_SZ    (value not set)'), '(value not set)')
  assert.equal(parseRegDefaultValue('no value here'), null)
})

test('S14: parseCommandExe extracts quoted and unquoted executables', () => {
  assert.equal(
    parseCommandExe('"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"'),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  )
  assert.equal(
    parseCommandExe(
      '"C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" --single-argument %1',
    ),
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  )
  assert.equal(
    parseCommandExe('C:\\Program Files\\Mozilla Firefox\\firefox.exe -osint -url "%1"'),
    'C:\\Program Files\\Mozilla Firefox\\firefox.exe',
  )
  assert.equal(parseCommandExe(''), null)
  assert.equal(parseCommandExe('"unterminated'), null)
  assert.equal(parseCommandExe('not-a-path'), null)
})

test('S14: browserIdFromExe produces stable lowercase ids', () => {
  assert.equal(
    browserIdFromExe('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'),
    'chrome',
  )
  assert.equal(
    browserIdFromExe('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'),
    'msedge',
  )
  assert.equal(browserIdFromExe('C:\\Tools\\QQ Browser\\QQBrowser.exe'), 'qqbrowser')
  assert.equal(browserIdFromExe('C:\\Tools\\.exe'), 'browser')
})

test('S14: decodeRegOutput handles UTF-8 and falls back to GBK', () => {
  const utf8 = Buffer.from('Google Chrome', 'utf8')
  assert.equal(decodeRegOutput(new Uint8Array(utf8)), 'Google Chrome')
  // GBK bytes for "中文" (D6 D0 CE C4) are invalid UTF-8 and must fall back.
  const gbk = new Uint8Array([0xd6, 0xd0, 0xce, 0xc4])
  assert.equal(decodeRegOutput(gbk), '中文')
})

test('S14: resolveBrowserChoice falls back when the chosen browser is missing', () => {
  const browsers = [
    { id: 'chrome', name: 'Google Chrome', exePath: 'C:\\chrome.exe' },
    { id: 'msedge', name: 'Microsoft Edge', exePath: 'C:\\msedge.exe' },
  ]
  assert.deepEqual(resolveBrowserChoice(browsers, 'system'), { browser: null, fellBack: false })
  assert.deepEqual(resolveBrowserChoice(browsers, undefined), { browser: null, fellBack: false })
  assert.equal(resolveBrowserChoice(browsers, 'chrome').browser?.name, 'Google Chrome')
  assert.equal(resolveBrowserChoice(browsers, 'chrome').fellBack, false)
  assert.deepEqual(resolveBrowserChoice(browsers, 'firefox'), { browser: null, fellBack: true })
})

test('S14: isExternalUrl accepts only http, https and mailto', () => {
  assert.equal(isExternalUrl('https://www.electronjs.org/'), true)
  assert.equal(isExternalUrl('http://example.com/a?b=1'), true)
  assert.equal(isExternalUrl('mailto:hello@example.com'), true)
  assert.equal(isExternalUrl('file:///C:/Windows/System32/cmd.exe'), false)
  assert.equal(isExternalUrl('javascript:alert(1)'), false)
  assert.equal(isExternalUrl('app://attachments/x'), false)
  assert.equal(isExternalUrl('not a url'), false)
  assert.equal(isExternalUrl(''), false)
})

test('S14: filesystem candidates build paths from the Windows environment', () => {
  const withLocal = filesystemBrowserCandidates({
    ProgramFiles: 'C:\\PF',
    'ProgramFiles(x86)': 'C:\\PF86',
    LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local',
  })
  const paths = withLocal.map((item) => item.exePath)
  assert.ok(paths.includes('C:\\PF\\Google\\Chrome\\Application\\chrome.exe'))
  assert.ok(paths.includes('C:\\PF86\\Microsoft\\Edge\\Application\\msedge.exe'))
  assert.ok(paths.includes('C:\\Users\\u\\AppData\\Local\\Vivaldi\\Application\\vivaldi.exe'))
  assert.ok(withLocal.every((item) => item.exePath.toLowerCase().endsWith('.exe')))

  const withoutLocal = filesystemBrowserCandidates({
    ProgramFiles: 'C:\\PF',
    'ProgramFiles(x86)': 'C:\\PF86',
  })
  assert.ok(withoutLocal.every((item) => item.exePath.startsWith('C:\\PF')))
  assert.ok(withoutLocal.every((item) => !item.exePath.includes('AppData')))
  const bare = filesystemBrowserCandidates({})
  assert.ok(bare.some((item) => item.exePath.startsWith('C:\\Program Files\\')))
})

test('S15: trayLabels follow the interface language with English fallback', () => {
  assert.equal(trayLabels('zh-CN').quit, '退出')
  assert.equal(trayLabels('zh-TW').showMain, '显示主窗口')
  assert.equal(trayLabels('en').quit, 'Quit')
  assert.equal(trayLabels('de').quit, 'Quit')
  assert.equal(trayLabels(undefined).quit, 'Quit')
})
