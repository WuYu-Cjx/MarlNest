/**
 * Minimal ambient types for bundled third-party packages that ship without
 * their own declarations (mammoth, pdf-parse).
 */
declare module 'mammoth' {
  export interface MammothMessage {
    type: string
    message: string
  }
  export interface MammothResult {
    value: string
    messages: MammothMessage[]
  }
  export function convertToHtml(
    input: { buffer: Buffer },
    options?: Record<string, unknown>,
  ): Promise<MammothResult>
  export function extractRawText(input: { buffer: Buffer }): Promise<MammothResult>
  const mammoth: {
    convertToHtml: typeof convertToHtml
    extractRawText: typeof extractRawText
  }
  export default mammoth
}

declare module 'pdf-parse/lib/pdf-parse.js' {
  export interface PdfParseResult {
    text: string
    numpages: number
    info?: unknown
    metadata?: unknown
  }
  export interface PdfParseOptions {
    max?: number
    pagerender?: (pageData: unknown) => Promise<string> | string
  }
  function pdfParse(buffer: Buffer | Uint8Array, options?: PdfParseOptions): Promise<PdfParseResult>
  export default pdfParse
}
