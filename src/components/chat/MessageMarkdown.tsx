import { Children, isValidElement, memo, type ReactNode } from 'react'
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { CodeBlock } from './CodeBlock'
import { cn } from '@/lib/utils'

const REMARK_PLUGINS = [remarkGfm]

function nodeText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map((item) => nodeText(item)).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) return nodeText(node.props.children)
  return ''
}

function isSafeExternal(href: string | undefined): boolean {
  if (!href) return false
  return /^(https?:|mailto:)/i.test(href.trim())
}

const COMPONENTS: Components = {
  pre({ children }) {
    const child = Children.toArray(children)[0]
    if (isValidElement<{ className?: string; children?: ReactNode }>(child)) {
      const text = nodeText(child.props.children).replace(/\n$/, '')
      const match = /language-([\w+#.-]+)/.exec(child.props.className ?? '')
      return <CodeBlock code={text} lang={(match?.[1] ?? '').toLowerCase()} />
    }
    return <pre>{children}</pre>
  },
  code({ className, children }) {
    return <code className={className}>{children}</code>
  },
  a({ href, children }) {
    if (!isSafeExternal(href)) return <span>{children}</span>
    return (
      <a
        href={href}
        onClick={(event) => {
          event.preventDefault()
          void window.marl?.system.openExternal(href as string)
        }}
        rel="noreferrer noopener"
        title={href}
      >
        {children}
      </a>
    )
  },
}

export interface MessageMarkdownProps {
  content: string
  className?: string
}

/** Markdown + GFM renderer for assistant messages (Shiki code blocks). */
export const MessageMarkdown = memo(function MessageMarkdown({
  content,
  className,
}: MessageMarkdownProps) {
  return (
    <div className={cn('markdown-body', className)}>
      <Markdown remarkPlugins={REMARK_PLUGINS} components={COMPONENTS}>
        {content}
      </Markdown>
    </div>
  )
})
