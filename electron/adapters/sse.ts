/**
 * Server-sent events parser (S18).
 *
 * Pure string processing so chunk-boundary behaviour can be unit-tested
 * without a network. Follows the SSE field rules: `data:` lines of an event
 * join with `\n`, a blank line dispatches, `:` comments are ignored, and a
 * single optional space after the colon is stripped.
 */
import { LlmError } from './errors'

export interface SseEvent {
  event?: string
  data: string
  id?: string
}

export class SseParser {
  private buffer = ''
  private eventName = ''
  private dataLines: string[] = []
  private eventId: string | undefined

  /** Feed decoded text; returns whatever events completed in this chunk. */
  feed(chunk: string): SseEvent[] {
    this.buffer += chunk
    const events: SseEvent[] = []
    let newlineIndex = this.buffer.search(/\r?\n/)
    while (newlineIndex !== -1) {
      const lineEnd = this.buffer[newlineIndex] === '\r' ? newlineIndex + 2 : newlineIndex + 1
      const line = this.buffer.slice(0, newlineIndex)
      this.buffer = this.buffer.slice(lineEnd)
      const event = this.consumeLine(line)
      if (event) events.push(event)
      newlineIndex = this.buffer.search(/\r?\n/)
    }
    return events
  }

  /** Flush a trailing line/event at end of stream. */
  flush(): SseEvent[] {
    const events: SseEvent[] = []
    if (this.buffer.length > 0) {
      const event = this.consumeLine(this.buffer)
      this.buffer = ''
      if (event) events.push(event)
    }
    const last = this.dispatch()
    if (last) events.push(last)
    return events
  }

  private consumeLine(line: string): SseEvent | null {
    if (line === '') return this.dispatch()
    if (line.startsWith(':')) return null
    const colon = line.indexOf(':')
    const field = colon === -1 ? line : line.slice(0, colon)
    let value = colon === -1 ? '' : line.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    switch (field) {
      case 'data':
        this.dataLines.push(value)
        break
      case 'event':
        this.eventName = value
        break
      case 'id':
        this.eventId = value
        break
      default:
        // retry / unknown fields are ignored.
        break
    }
    return null
  }

  private dispatch(): SseEvent | null {
    if (this.dataLines.length === 0) {
      this.eventName = ''
      return null
    }
    const event: SseEvent = { data: this.dataLines.join('\n') }
    if (this.eventName) event.event = this.eventName
    if (this.eventId !== undefined) event.id = this.eventId
    this.eventName = ''
    this.dataLines = []
    return event
  }
}

/** Iterate SSE events from a fetch response body. */
export async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<SseEvent> {
  const reader = body.getReader()
  const decoder = new TextDecoder('utf-8')
  const parser = new SseParser()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) {
        const tail = decoder.decode()
        if (tail) for (const event of parser.feed(tail)) yield event
        for (const event of parser.flush()) yield event
        return
      }
      if (value) {
        for (const event of parser.feed(decoder.decode(value, { stream: true }))) yield event
      }
    }
  } finally {
    reader.releaseLock()
  }
}

/** Parse one SSE `data` payload as JSON, turning malformed data into a protocol error. */
export function parseSseJson(data: string): unknown {
  try {
    return JSON.parse(data) as unknown
  } catch {
    throw new LlmError('unknown', 'malformed SSE json')
  }
}
