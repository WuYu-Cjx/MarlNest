'use strict'

const $ = (sel) => document.querySelector(sel)
const t = (key, vars) => window.I18N.t(key, vars)

const state = {
  step: 0,
  lang: 'zh-CN',
  languages: [],
  meta: null,
  agreed: false,
  desktopShortcut: false,
  target: '',
  installing: false,
  query: '',
  progressOff: null
}

const STEPS = ['s1', 's2', 's3']

const ICONS = {
  check: '<svg class="check" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  search: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M10.5 10.5L14 14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
  folder: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h3l1.2 1.5h4.8A1.5 1.5 0 0 1 14 6v5.5A1.5 1.5 0 0 1 12.5 13h-9A1.5 1.5 0 0 1 2 11.5v-7Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>',
  shield: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8 13 3.6v3.9c0 3-2.1 5.3-5 6.7-2.9-1.4-5-3.7-5-6.7V3.6L8 1.8Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M5.7 8.1 7.4 9.8l3-3.2" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  info: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M8 7v4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="8" cy="4.8" r="0.85" fill="currentColor"/></svg>',
  spinner: '<svg class="spin" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.5" opacity="0.2"/><path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>',
  rocket: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2c.9-.9.9-2.2 0-3s-2.1-.9-3 0Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 13 5 9c1-4 4.5-7 9-7h5v5c0 4.5-3 8-7 9l-3-3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="15" cy="8" r="1.6" fill="currentColor"/></svg>'
}

function renderChrome() {
  document.title = t('title')
  const tagline = $('#tagline')
  if (tagline) tagline.innerHTML = t('tagline').split('\n').join('<br />')
  const repo = $('#repo-link span')
  if (repo) repo.textContent = t('repo')
  const min = $('#btn-minimize')
  const close = $('#btn-close')
  if (min) { min.setAttribute('aria-label', t('min')); min.title = t('min') }
  if (close) { close.setAttribute('aria-label', t('close')); close.title = t('close') }
  document.body.dir = window.I18N.dirOf(state.lang)
}

function renderRail() {
  const wrap = $('#rail-steps')
  wrap.innerHTML = STEPS.map((key, i) => {
    const cls = i === state.step ? 'step active' : i < state.step ? 'step done' : 'step'
    const num = i < state.step
      ? `<span class="step-number">${ICONS.check}</span>`
      : `<span class="step-number">${i + 1}</span>`
    return `<div class="${cls}">
      ${num}
      <div class="step-text"><span class="step-title">${t(key)}</span><span class="step-sub">${t(key + 's')}</span></div>
    </div>`
  }).join('')
}

function renderFooter() {
  const back = $('#btn-back')
  const next = $('#btn-next')
  const hint = $('#foot-hint')
  back.hidden = state.step === 0 || state.step > 2
  hint.textContent = ''

  if (state.step === 0) {
    next.querySelector('span').textContent = t('next')
    next.disabled = false
  } else if (state.step === 1) {
    next.querySelector('span').textContent = t('next')
    next.disabled = !state.agreed
    if (!state.agreed) hint.textContent = t('hintAgree')
  } else if (state.step === 2) {
    next.querySelector('span').textContent = t('install')
    next.disabled = !state.target
    if (!state.target) hint.textContent = t('hintLoc')
  } else if (state.step === 4) {
    next.querySelector('span').textContent = t('open')
    next.disabled = false
  }
}

function langItemsHtml() {
  const q = state.query || ''
  const list = state.languages.filter(
    (l) => l.label.toLowerCase().includes(q) || l.code.toLowerCase().includes(q)
  )
  return list.map((l) => `
    <button class="lang-item ${l.code === state.lang ? 'selected' : ''}" data-code="${l.code}" type="button" aria-pressed="${l.code === state.lang}">
      <span class="name">${l.label}</span>
      <span style="display:flex;align-items:center;gap:8px">
        <span class="code">${l.code}</span>
        <span class="tick">${ICONS.check}</span>
      </span>
    </button>`).join('')
}

function renderStep0() {
  return `
    <p class="eyebrow">${t('stepN', { n: 1 })}</p>
    <h1>${t('s1')}</h1>
    <p class="lead">${t('l1lead')}</p>
    <div class="lang-search">
      ${ICONS.search}
      <input id="lang-filter" type="text" placeholder="${t('search')}" autocomplete="off" />
    </div>
    <div class="lang-grid" id="lang-grid">${langItemsHtml()}</div>`
}

function policyHtml() {
  return `
    <h3>${t('pTitle')}</h3>
    <p>${t('pVer')}</p>
    <p>${t('pIntro')}</p>
    <h3>${t('pH1')}</h3><p>${t('pP1')}</p>
    <h3>${t('pH2')}</h3><p>${t('pP2')}</p>
    <h3>${t('pH3')}</h3><p>${t('pP3')}</p>
    <h3>${t('pH4')}</h3><p>${t('pP4')}</p>
    <h3>${t('pH5')}</h3><p>${t('pP5')}</p>
    <p><a href="#" id="policy-repo">https://github.com/WuYu-Cjx/MarlNest</a></p>
    <p class="policy-meta">${t('pMeta')}</p>`
}

function renderStep1() {
  return `
    <p class="eyebrow">${t('stepN', { n: 2 })}</p>
    <h1>${t('p1Title')}</h1>
    <p class="lead">${t('p1Lead')}</p>
    <div class="policy">
      <div class="policy-head">${ICONS.shield}<strong>${t('pTitle')}</strong></div>
      <div class="policy-body">${policyHtml()}</div>
    </div>
    <div class="agree-row ${state.agreed ? 'checked' : ''}" id="agree-row" role="checkbox" aria-checked="${state.agreed}" tabindex="0">
      <span class="checkbox">${ICONS.check}</span>
      <span class="agree-text">${t('agree')}<span class="warn">${t('agreeWarn')}</span></span>
    </div>`
}

function renderStep2() {
  return `
    <p class="eyebrow">${t('stepN', { n: 3 })}</p>
    <h1>${t('l2Title')}</h1>
    <p class="lead">${t('l2Lead')}</p>
    <div class="path-card">
      <div class="path-label">${t('folder')}</div>
      <div class="path-row">
        <div class="path-input">${ICONS.folder}<span id="path-text">${state.target || t('noSel')}</span></div>
        <button class="btn-browse" id="btn-browse" type="button">${t('browse')}</button>
      </div>
      <div class="path-note">${ICONS.info}<span>${t('pathNote')}</span></div>
    </div>
    <div class="agree-row ${state.desktopShortcut ? 'checked' : ''}" id="desk-row" role="checkbox" aria-checked="${state.desktopShortcut}" tabindex="0">
      <span class="checkbox">${ICONS.check}</span>
      <span class="agree-text">${t('deskShortcut')}</span>
    </div>
    <div class="summary">
      <div class="summary-row"><span class="key">${t('sumApp')}</span><span class="val">Marl Nest v1.0.0</span></div>
      <div class="summary-row"><span class="key">${t('sumLang')}</span><span class="val">${langLabel(state.lang)}</span></div>
      <div class="summary-row"><span class="key">${t('sumLoc')}</span><span class="val">${state.target || '—'}</span></div>
    </div>`
}

function renderProgress() {
  return `
    <div class="progress-wrap">
      <div class="progress-icon">${ICONS.spinner}</div>
      <h1 class="progress-title">${t('installing')}</h1>
      <p class="progress-sub" id="progress-detail">${t('preparing')}</p>
      <div class="progress-track"><div class="progress-fill" id="progress-fill"></div></div>
      <div class="progress-percent" id="progress-percent">0%</div>
    </div>`
}

function renderDone() {
  return `
    <div class="progress-wrap">
      <div class="progress-icon success">${ICONS.check.replace('class="check"', '')}</div>
      <h1 class="progress-title">${t('done')}</h1>
      <p class="progress-sub">Marl Nest v1.0.0 ${t('installedTo')}<br />${state.target}</p>
    </div>`
}

function langLabel(code) {
  const l = state.languages.find((x) => x.code === code)
  return l ? l.label : code
}

function render() {
  renderChrome()
  renderRail()
  const inner = $('#content')
  if (state.step === 0) inner.innerHTML = renderStep0()
  else if (state.step === 1) inner.innerHTML = renderStep1()
  else if (state.step === 2) inner.innerHTML = renderStep2()
  else if (state.step === 3) inner.innerHTML = renderProgress()
  else if (state.step === 4) inner.innerHTML = renderDone()

  const footer = $('.actions')
  footer.hidden = state.step === 3
  bindStepEvents()
  renderFooter()
}

function bindLangGrid() {
  const grid = $('#lang-grid')
  if (!grid) return
  grid.querySelectorAll('.lang-item').forEach((el) => {
    el.addEventListener('click', () => selectLanguage(el.dataset.code))
  })
}

function bindStepEvents() {
  if (state.step === 0) {
    const input = $('#lang-filter')
    input.value = state.query || ''
    input.addEventListener('input', () => {
      state.query = input.value.trim().toLowerCase()
      $('#lang-grid').innerHTML = langItemsHtml()
      bindLangGrid()
    })
    bindLangGrid()
    input.focus()
  } else if (state.step === 1) {
    const toggle = () => {
      state.agreed = !state.agreed
      const row = $('#agree-row')
      row.classList.toggle('checked', state.agreed)
      row.setAttribute('aria-checked', String(state.agreed))
      renderFooter()
    }
    $('#agree-row').addEventListener('click', toggle)
    $('#agree-row').addEventListener('keydown', (e) => {
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle() }
    })
    const repo = $('#policy-repo')
    if (repo) repo.addEventListener('click', (e) => { e.preventDefault(); window.setup.openRepo() })
  } else if (state.step === 2) {
    $('#btn-browse').addEventListener('click', async () => {
      const dir = await window.setup.pickDir()
      if (dir) { state.target = dir; render() }
    })
    const toggleDesk = () => {
      state.desktopShortcut = !state.desktopShortcut
      const row = $('#desk-row')
      row.classList.toggle('checked', state.desktopShortcut)
      row.setAttribute('aria-checked', String(state.desktopShortcut))
    }
    $('#desk-row').addEventListener('click', toggleDesk)
    $('#desk-row').addEventListener('keydown', (e) => {
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggleDesk() }
    })
  } else if (state.step === 4) {
    // Completion page: the footer's Open button launches the app.
  }
}

function selectLanguage(code) {
  state.lang = code
  window.I18N.setLang(code)
  // Re-render everything so every visible string follows the chosen language.
  // Keep the current step, filter query, agreement and target intact.
  render()
}

function goNext() {
  if (state.step === 0 || state.step === 1) {
    state.step += 1
    render()
  } else if (state.step === 2) {
    runInstall()
  } else if (state.step === 4) {
    window.setup.launch(state.target)
  }
}

async function runInstall() {
  state.step = 3
  state.installing = true
  render()
  state.progressOff = window.setup.onProgress(({ done, total, name }) => {
    const pct = total ? Math.round((done / total) * 100) : 0
    const fill = $('#progress-fill')
    const label = $('#progress-percent')
    const detail = $('#progress-detail')
    if (fill) fill.style.width = pct + '%'
    if (label) label.textContent = pct + '%'
    if (detail && name) {
      if (name === 'finish') detail.textContent = t('finishing')
      else if (name === 'payload') detail.textContent = t('installingFiles')
      else detail.textContent = t('copying', { name })
    }
  })
  const result = await window.setup.install(state.target, {
    desktopShortcut: state.desktopShortcut
  })
  if (state.progressOff) { state.progressOff(); state.progressOff = null }
  if (result && result.ok) {
    state.step = 4
  } else {
    state.step = 2
    window.alert(t('fail') + ((result && result.error) || t('unknown')))
  }
  render()
}

// Preview hook: only active when a mock bridge is present (static preview), never in Electron.
if (typeof window !== 'undefined' && window.setup && window.setup.__preview !== undefined) {
  window.__goto = (n) => {
    if (n >= 2) { state.agreed = true; state.target = state.meta ? state.meta.defaultDir : 'C:\\Program Files\\Marl Nest' }
    state.step = n
    render()
  }
}

function init() {
  $('#btn-close').addEventListener('click', () => window.setup.close())
  $('#btn-minimize').addEventListener('click', () => window.setup.minimize())
  $('#btn-next').addEventListener('click', goNext)
  $('#btn-back').addEventListener('click', () => {
    if (state.step > 0 && state.step < 3) { state.step -= 1; render() }
  })
  $('#repo-link').addEventListener('click', () => window.setup.openRepo())

  Promise.all([window.setup.meta(), window.setup.languages()]).then(([meta, langs]) => {
    state.meta = meta
    state.languages = langs
    state.target = meta.defaultDir
    render()
  })
}

init()
