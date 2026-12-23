/**
 * Native tray menu labels. The tray lives in the main process, so it cannot
 * use the renderer's i18next bundle; labels are resolved from the `language`
 * setting here (zh fallback -> English). New locales get an entry as their
 * translations land (S65–S68).
 */
export interface TrayLabels {
  tooltip: string
  showMain: string
  showFloating: string
  /** Shown while the floating window is visible; clicking it hides the window. */
  hideFloating: string
  quit: string
}

const LABELS: Record<'zh' | 'en', TrayLabels> = {
  zh: {
    tooltip: 'Marl',
    showMain: '显示主窗口',
    showFloating: '显示悬浮窗',
    hideFloating: '关闭悬浮窗',
    quit: '退出',
  },
  en: {
    tooltip: 'Marl',
    showMain: 'Show main window',
    showFloating: 'Show floating window',
    hideFloating: 'Hide floating window',
    quit: 'Quit',
  },
}

export function trayLabels(language: string | undefined): TrayLabels {
  return language && language.toLowerCase().startsWith('zh') ? LABELS.zh : LABELS.en
}
