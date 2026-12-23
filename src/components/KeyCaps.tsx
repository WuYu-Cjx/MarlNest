import { Fragment } from 'react'

/** Renders a shortcut label like `Ctrl + Shift + F` as individual keycaps. */
export function KeyCaps({ keys }: { keys: string }) {
  const parts = keys.split(' + ')
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-1">
      {parts.map((part, index) => (
        <Fragment key={`${part}-${index}`}>
          {index > 0 ? (
            <span className="text-footnote text-muted-foreground" aria-hidden="true">
              +
            </span>
          ) : null}
          <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-xs border border-border bg-muted px-1.5 font-sans text-footnote text-foreground">
            {part}
          </kbd>
        </Fragment>
      ))}
    </span>
  )
}
