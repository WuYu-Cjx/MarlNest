import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { APP_PATHS } from './paths'
import { redactText, redactValue } from './redact'

type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR'

let currentDay = ''
let dirReady = false

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function dayStamp(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function timestamp(date: Date): string {
  return `${dayStamp(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${String(date.getMilliseconds()).padStart(3, '0')}`
}

function formatArg(arg: unknown): string {
  if (typeof arg === 'string') return redactText(arg)
  if (arg instanceof Error) {
    return redactText(`${arg.name}: ${arg.message}${arg.stack ? `\n${arg.stack}` : ''}`)
  }
  if (arg === undefined) return 'undefined'
  try {
    return JSON.stringify(redactValue(arg))
  } catch {
    return '[Unserializable]'
  }
}

function currentLogFile(date: Date): string {
  const day = dayStamp(date)
  if (day !== currentDay) currentDay = day
  return join(APP_PATHS.logs, `marl-${day}.log`)
}

function write(level: LogLevel, message: string, args: unknown[]): void {
  const now = new Date()
  const line = `${timestamp(now)} [${level}] ${[message, ...args].map(formatArg).join(' ')}\n`
  try {
    if (!dirReady) {
      mkdirSync(APP_PATHS.logs, { recursive: true })
      dirReady = true
    }
    appendFileSync(currentLogFile(now), line, 'utf8')
  } catch {
    // Logging must never crash the app.
  }
  if (!app.isPackaged) {
    const stream = level === 'ERROR' ? console.error : level === 'WARN' ? console.warn : console.log
    stream(`[marl] ${line.trimEnd()}`)
  }
}

export const logger = {
  debug(message: string, ...args: unknown[]): void {
    if (!app.isPackaged) write('DEBUG', message, args)
  },
  info(message: string, ...args: unknown[]): void {
    write('INFO', message, args)
  },
  warn(message: string, ...args: unknown[]): void {
    write('WARN', message, args)
  },
  error(message: string, ...args: unknown[]): void {
    write('ERROR', message, args)
  },
}

export function initLogger(): void {
  mkdirSync(APP_PATHS.logs, { recursive: true })
  dirReady = true
  logger.info('logger initialised', { logDir: APP_PATHS.logs })
}

export { redactText }
