/**
 * Boot screen controller.
 *
 * `index.html` renders a static, CSS-only loading page inside `#boot` so the
 * window shows "请稍等" the moment it becomes visible — before the renderer
 * bundle has parsed. `finishBoot()` fades that layer out once the first screen
 * has its data, revealing the already-rendered UI underneath.
 */
const FADE_MS = 180
const SAFETY_TIMEOUT_MS = 8000

let finished = false
let timer: number | undefined

function bootElement(): HTMLElement | null {
  return document.getElementById('boot')
}

export function isBootFinished(): boolean {
  return finished
}

/** Fade out and remove the static boot layer. Safe to call more than once. */
export function finishBoot(): void {
  if (finished) return
  finished = true
  if (timer !== undefined) {
    window.clearTimeout(timer)
    timer = undefined
  }
  const el = bootElement()
  if (!el) return
  el.dataset.leaving = 'true'
  window.setTimeout(() => el.remove(), FADE_MS)
}

/** Hard deadline so a stalled first screen can never trap the user on the boot page. */
export function armBootSafetyNet(timeoutMs = SAFETY_TIMEOUT_MS): void {
  if (finished || timer !== undefined) return
  timer = window.setTimeout(() => finishBoot(), timeoutMs)
}
