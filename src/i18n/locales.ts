export interface LocaleMeta {
  code: string
  label: string
  dir: 'ltr' | 'rtl'
}

/**
 * Central locale registry. Adding a language later only needs a folder under
 * locales/ plus one entry here (full catalogue arrives in S65–S68).
 */
export const LOCALES: LocaleMeta[] = [
  { code: 'zh-CN', label: '简体中文', dir: 'ltr' },
  { code: 'zh-TW', label: '繁體中文', dir: 'ltr' },
  { code: 'en', label: 'English', dir: 'ltr' },
  { code: 'ja', label: '日本語', dir: 'ltr' },
  { code: 'ko', label: '한국어', dir: 'ltr' },
  { code: 'de', label: 'Deutsch', dir: 'ltr' },
  { code: 'fr', label: 'Français', dir: 'ltr' },
  { code: 'es', label: 'Español', dir: 'ltr' },
  { code: 'pt-BR', label: 'Português (Brasil)', dir: 'ltr' },
  { code: 'it', label: 'Italiano', dir: 'ltr' },
  { code: 'ru', label: 'Русский', dir: 'ltr' },
  { code: 'ar', label: 'العربية', dir: 'rtl' },
  { code: 'hi', label: 'हिन्दी', dir: 'ltr' },
  { code: 'id', label: 'Bahasa Indonesia', dir: 'ltr' },
  { code: 'tr', label: 'Türkçe', dir: 'ltr' },
  { code: 'vi', label: 'Tiếng Việt', dir: 'ltr' },
  { code: 'th', label: 'ไทย', dir: 'ltr' },
  { code: 'pl', label: 'Polski', dir: 'ltr' },
  { code: 'nl', label: 'Nederlands', dir: 'ltr' },
]

export const DEFAULT_LOCALE = 'zh-CN'

export const I18N_NAMESPACES = [
  'common',
  'nav',
  'settings',
  'about',
  'providers',
  'chat',
  'dev',
  'roles',
  'team',
  'memory',
  'dashboard',
  'floating',
  'skills',
  'tasks',
] as const
