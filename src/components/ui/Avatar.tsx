import { cn } from '@/lib/utils'
import { getAvatarColor, getAvatarInitial } from '@/lib/avatar'

export type AvatarSize = 'sm' | 'md' | 'lg'

const SIZE_CLASSES: Record<AvatarSize, string> = {
  sm: 'size-[calc(20*var(--px))] text-caption',
  md: 'size-[calc(28*var(--px))] text-footnote',
  lg: 'size-[calc(36*var(--px))] text-callout',
}

export interface AvatarProps {
  name: string
  size?: AvatarSize
  color?: string
  className?: string
}

export function Avatar({ name, size = 'md', color, className }: AvatarProps) {
  return (
    <span
      role="img"
      aria-label={name}
      title={name}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white select-none',
        SIZE_CLASSES[size],
        className,
      )}
      style={{ backgroundColor: color ?? getAvatarColor(name) }}
    >
      {getAvatarInitial(name)}
    </span>
  )
}
