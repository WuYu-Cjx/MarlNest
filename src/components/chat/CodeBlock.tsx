import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Copy } from 'lucide-react'
import { useThemeStore } from '@/stores/theme'
import { copyText } from '@/lib/clipboard'
import { cn } from '@/lib/utils'

const LANG_LOADERS: Record<string, () => Promise<unknown>> = {
  typescript: () => import('shiki/langs/typescript.mjs'),
  tsx: () => import('shiki/langs/tsx.mjs'),
  javascript: () => import('shiki/langs/javascript.mjs'),
  jsx: () => import('shiki/langs/jsx.mjs'),
  json: () => import('shiki/langs/json.mjs'),
  bash: () => import('shiki/langs/bash.mjs'),
  python: () => import('shiki/langs/python.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'),
  css: () => import('shiki/langs/css.mjs'),
  html: () => import('shiki/langs/html.mjs'),
  sql: () => import('shiki/langs/sql.mjs'),
  yaml: () => import('shiki/langs/yaml.mjs'),
  rust: () => import('shiki/langs/rust.mjs'),
  go: () => import('shiki/langs/go.mjs'),
  java: () => import('shiki/langs/java.mjs'),
  c: () => import('shiki/langs/c.mjs'),
  cpp: () => import('shiki/langs/cpp.mjs'),
  diff: () => import('shiki/langs/diff.mjs'),
  xml: () => import('shiki/langs/xml.mjs'),
  toml: () => import('shiki/langs/toml.mjs'),
}

const LANG_ALIASES: Record<string, string> = {
  sh: 'bash',
  shell: 'bash',
  shellscript: 'bash',
  zsh: 'bash',
  py: 'python',
  python3: 'python',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  yml: 'yaml',
  md: 'markdown',
  'c++': 'cpp',
  htm: 'html',
  svg: 'xml',
  postgres: 'sql',
  postgresql: 'sql',
  rs: 'rust',
  golang: 'go',
}

let corePromise: Promise<import('shiki/core').HighlighterCore> | null = null

/**
 * Renderer-safe Shiki setup: the JS regex engine (no WASM) plus a small set
 * of on-demand languages, so the chat bundle stays small and works under the
 * strict production CSP.
 */
async function loadCore(): Promise<import('shiki/core').HighlighterCore> {
  if (!corePromise) {
    corePromise = (async () => {
      const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] = await Promise.all([
        import('shiki/core'),
        import('shiki/engine/javascript'),
      ])
      return createHighlighterCore({
        themes: [import('shiki/themes/github-dark.mjs'), import('shiki/themes/github-light.mjs')],
        langs: [],
        engine: createJavaScriptRegexEngine(),
      })
    })().catch((error: unknown) => {
      corePromise = null
      throw error
    })
  }
  return corePromise
}

async function highlight(code: string, rawLang: string, theme: string): Promise<string | null> {
  const lang = LANG_ALIASES[rawLang] ?? rawLang
  const loadLang = lang ? LANG_LOADERS[lang] : undefined
  if (!lang || !loadLang) return null
  try {
    const core = await loadCore()
    if (!core.getLoadedLanguages().includes(lang)) {
      const mod = (await loadLang()) as { default: unknown }
      await core.loadLanguage(mod.default as never)
    }
    return core.codeToHtml(code, { lang, theme })
  } catch {
    return null
  }
}

export interface CodeBlockProps {
  code: string
  lang: string
  className?: string
}

/** Fenced code block: language tag + copy button + Shiki highlighting. */
export function CodeBlock({ code, lang, className }: CodeBlockProps) {
  const { t } = useTranslation('chat')
  const resolved = useThemeStore((state) => state.resolved)
  const [html, setHtml] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const copyTimer = useRef<number | null>(null)

  useEffect(() => {
    let cancelled = false
    setHtml(null)
    if (!lang) return
    const theme = resolved === 'dark' ? 'github-dark' : 'github-light'
    void highlight(code, lang, theme).then((result) => {
      if (!cancelled) setHtml(result)
    })
    return () => {
      cancelled = true
    }
  }, [code, lang, resolved])

  useEffect(
    () => () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current)
    },
    [],
  )

  const handleCopy = async (): Promise<void> => {
    const ok = await copyText(code)
    if (!ok) return
    setCopied(true)
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current)
    copyTimer.current = window.setTimeout(() => setCopied(false), 1800)
  }

  return (
    <div
      className={cn(
        'markdown-code my-2 overflow-hidden rounded-xl border border-border',
        resolved === 'dark' ? 'bg-[#24292e]' : 'bg-white',
        className,
      )}
      data-code-lang={lang || 'text'}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/80 bg-muted/60 px-3 py-1.5">
        <span className="font-mono text-caption text-muted-foreground">
          {lang || t('message.markdown.plainText')}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-caption text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          aria-label={t('message.markdown.copyCode')}
        >
          {copied ? (
            <Check size={12} strokeWidth={2} aria-hidden="true" />
          ) : (
            <Copy size={12} strokeWidth={1.75} aria-hidden="true" />
          )}
          {copied ? t('message.markdown.copied') : t('message.markdown.copyCode')}
        </button>
      </div>
      {html ? (
        <div dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <pre
          className="overflow-x-auto p-3 font-mono leading-relaxed text-foreground"
          style={{ fontSize: 'calc(12.5 * var(--px))' }}
        >
          <code>{code}</code>
        </pre>
      )}
    </div>
  )
}
