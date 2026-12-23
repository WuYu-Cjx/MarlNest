/** Fixed palette of dark tones that keep white initials above AA contrast. */
export const AVATAR_PALETTE = [
  '#B91C1C',
  '#C2410C',
  '#B45309',
  '#047857',
  '#0F766E',
  '#0E7490',
  '#1D4ED8',
  '#4338CA',
  '#6D28D9',
  '#A21CAF',
  '#BE185D',
  '#334155',
] as const

function hashName(name: string): number {
  let hash = 0
  for (const char of name) {
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0
  }
  return hash
}

export function getAvatarColor(name: string): string {
  return AVATAR_PALETTE[hashName(name) % AVATAR_PALETTE.length] ?? AVATAR_PALETTE[0]
}

export function getAvatarInitial(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return '?'
  const first = Array.from(trimmed)[0] ?? '?'
  return /[a-z]/i.test(first) ? first.toUpperCase() : first
}
