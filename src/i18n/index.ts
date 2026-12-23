import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { DEFAULT_LOCALE, I18N_NAMESPACES, LOCALES, type LocaleMeta } from './locales'
import { settingsBridge } from '@/lib/bridges'

type NamespaceBundle = Record<string, Record<string, unknown>>

const modules = import.meta.glob('./locales/*/*.json', {
  eager: true,
  import: 'default',
}) as Record<string, Record<string, unknown>>

const resources: Record<string, NamespaceBundle> = {}
for (const [filePath, data] of Object.entries(modules)) {
  const match = /\.\/locales\/([^/]+)\/([^/]+)\.json$/.exec(filePath)
  if (!match) continue
  const locale = match[1]
  const namespace = match[2]
  if (!locale || !namespace) continue
  if (!resources[locale]) resources[locale] = {}
  resources[locale][namespace] = data
}

function resolveLocaleMeta(code: string): LocaleMeta {
  return LOCALES.find((item) => item.code === code) ?? { code, label: code, dir: 'ltr' }
}

export function isSupportedLocale(code: string | undefined): code is string {
  return typeof code === 'string' && LOCALES.some((item) => item.code === code)
}

export function applyDocumentLocale(code: string): void {
  const meta = resolveLocaleMeta(code)
  document.documentElement.lang = meta.code
  document.documentElement.dir = meta.dir
}

export async function setLocale(code: string): Promise<void> {
  await i18n.changeLanguage(code)
  applyDocumentLocale(code)
}

void i18n.use(initReactI18next).init({
  resources,
  lng: DEFAULT_LOCALE,
  fallbackLng: DEFAULT_LOCALE,
  ns: [...I18N_NAMESPACES],
  defaultNS: 'common',
  initAsync: false,
  interpolation: { escapeValue: false },
  react: { useSuspense: false },
})

applyDocumentLocale(DEFAULT_LOCALE)

/**
 * Keeps i18next aligned with the persisted `language` setting (S13): applies
 * the stored value on boot and reacts to broadcasts from any window.
 */
export function initLocaleSync(): void {
  const bridge = settingsBridge()
  if (!bridge) return
  const apply = (code: string | undefined): void => {
    if (!isSupportedLocale(code) || code === i18n.language) return
    void setLocale(code)
  }
  void bridge
    .getAll()
    .then((result) => {
      if (result.ok) apply(result.data.language)
    })
    .catch(() => undefined)
  bridge.onChanged((change) => {
    if (change.key === 'language') apply(change.value)
  })
}

export default i18n
