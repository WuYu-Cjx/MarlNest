export const APP_ID = 'com.marl.nest'
export const APP_NAME = 'Marl Nest'
export const APP_TAGLINE = 'Multiple AI models. One team. One answer.'

export const MIN_WINDOW_WIDTH = 1024
export const MIN_WINDOW_HEIGHT = 640
export const DEFAULT_WINDOW_WIDTH = 1280
export const DEFAULT_WINDOW_HEIGHT = 800

export const THEME_PREFERENCES = ['dark', 'light', 'system'] as const
export type ThemePreference = (typeof THEME_PREFERENCES)[number]
export type ResolvedTheme = 'light' | 'dark'
export const DEFAULT_THEME_PREFERENCE: ThemePreference = 'dark'
export const DEFAULT_SYSTEM_THEME: ResolvedTheme = 'dark'

export const FONT_SCALES = ['sm', 'md', 'lg', 'xl'] as const
export type FontScale = (typeof FONT_SCALES)[number]
export const FONT_SCALE_PX: Record<FontScale, number> = {
  sm: 13,
  md: 14,
  lg: 16,
  xl: 18,
}
export const DEFAULT_FONT_SCALE: FontScale = 'md'
