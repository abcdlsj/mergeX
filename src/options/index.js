import './index.css'
import { CHECK_SVG, mountKubaiIcons } from '../shared/icons.js'

const escapeHtml = (value = '') =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;')

const normalizeDomain = (value) =>
  value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]

const isValidDomain = (value) => {
  const domain = value.startsWith('*.') ? value.slice(2) : value
  return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i.test(domain)
}

const getRules = async () => {
  const { siteSettings = [] } = await chrome.storage.sync.get('siteSettings')
  return Array.isArray(siteSettings) ? siteSettings : []
}

const saveRulesToStorage = (rules) => chrome.storage.sync.set({ siteSettings: rules })

document.addEventListener('DOMContentLoaded', async () => {
  const app = document.getElementById('app')
  app.innerHTML = `
    <main class="settings-shell">
      <header class="page-header">
        <div class="header-row">
          <div class="brand">
            <img src="/icons/logo.svg" alt="" />
            <h1>MergeX</h1>
            <span class="brand-sep" aria-hidden="true">/</span>
            <span class="brand-sub">Settings</span>
          </div>
          <span class="guard-status">
            <i class="ki" data-ki="shield-check" data-size="14" data-trigger="none" data-color="var(--icon-tone)"></i>
            <span>Auto-dedupe active</span>
          </span>
        </div>
        <p class="header-desc">Duplicate tabs redirect to the original tab across all windows. Add per-site exceptions below.</p>
      </header>

      <section class="rules-section" aria-label="Site rules">
        <div class="section-bar">
          <h2>Site rules</h2>
          <span id="ruleCount" class="rule-count"></span>
        </div>

        <form class="rule-form" id="ruleForm" novalidate>
          <div class="form-main">
            <label class="sr-only" for="domainInput">Website domain</label>
            <input class="domain-input" id="domainInput" autocomplete="off" spellcheck="false" placeholder="example.com or *.example.com" />
            <button class="add-button" type="submit" data-kubai-trigger>
              <i class="ki" data-ki="plus" data-size="13" data-stroke="2.2"></i>
              <span>Add rule</span>
            </button>
          </div>
          <div class="field-error" id="domainError" aria-live="polite"></div>
          <div class="check-options">
            <div class="check-group">
              <label class="check-label">
                <input type="checkbox" class="sr-only" id="ignoreQuery" />
                <span class="ui-check" aria-hidden="true">${CHECK_SVG}</span>
                <span>Ignore <code>?query</code></span>
              </label>
              <label class="check-label">
                <input type="checkbox" class="sr-only" id="ignoreHash" />
                <span class="ui-check" aria-hidden="true">${CHECK_SVG}</span>
                <span>Ignore <code>#hash</code></span>
              </label>
            </div>
            <span class="form-hint">Wildcards supported</span>
          </div>
        </form>

        <div class="rule-list" id="ruleList"></div>
      </section>
      <div class="toast" id="toast" role="status" aria-live="polite"></div>
    </main>
  `

  mountKubaiIcons(app)

  let rules = await getRules()
  const list = document.getElementById('ruleList')
  const count = document.getElementById('ruleCount')
  const toast = document.getElementById('toast')
  let toastTimer

  const showToast = (message) => {
    clearTimeout(toastTimer)
    toast.textContent = message
    toast.classList.add('is-visible')
    toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 2200)
  }

  const renderRules = () => {
    count.textContent = `${rules.length} ${rules.length === 1 ? 'rule' : 'rules'}`
    if (!rules.length) {
      list.innerHTML = `<div class="empty-state">No site rules yet — default duplicate matching applies everywhere.</div>`
      return
    }
    list.innerHTML = rules
      .map((rule, index) => {
        const snoozed = typeof rule.disabledUntil === 'number' && rule.disabledUntil > Date.now()
        const isPaused = !!rule.disabled || snoozed
        const stateTag = rule.disabled
          ? '<span class="rule-state">Paused</span>'
          : snoozed
            ? `<span class="rule-state">Until ${new Date(rule.disabledUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>`
            : ''
        const leadIcon = isPaused
          ? `<i class="ki" data-ki="shield-alert" data-size="16" data-trigger="none" data-color="var(--warn-icon)"></i>`
          : `<i class="ki" data-ki="globe" data-size="16" data-trigger="none" data-color="var(--icon-tone-muted)"></i>`
        return `
        <article class="rule-item ${isPaused ? 'is-paused' : ''}" data-index="${index}">
          <div class="rule-main">
            ${leadIcon}
            <code class="rule-domain" title="${escapeHtml(rule.domain)}">${escapeHtml(rule.domain)}</code>
            ${stateTag}
          </div>
          <div class="rule-controls">
            <div class="rule-toggles">
              <label class="rule-toggle" title="Ignore ?query parameters">
                <input type="checkbox" class="sr-only" data-field="ignoreQuery" ${rule.ignoreQuery ? 'checked' : ''} />
                <span class="ui-check" aria-hidden="true">${CHECK_SVG}</span>
                <span>?query</span>
              </label>
              <label class="rule-toggle" title="Ignore #hash anchors">
                <input type="checkbox" class="sr-only" data-field="ignoreHash" ${rule.ignoreHash ? 'checked' : ''} />
                <span class="ui-check" aria-hidden="true">${CHECK_SVG}</span>
                <span>#hash</span>
              </label>
            </div>
            <div class="rule-actions">
              <button type="button" class="pause-btn ${isPaused ? 'is-resume' : ''}" data-action="pause" data-kubai-trigger>
                <i class="ki" data-ki="${isPaused ? 'play' : 'pause'}" data-size="11" data-stroke="2"></i>
                <span>${isPaused ? 'Resume' : 'Pause'}</span>
              </button>
              <button class="remove" type="button" data-action="remove" data-kubai-trigger aria-label="Remove ${escapeHtml(rule.domain)}" title="Remove ${escapeHtml(rule.domain)}">
                <i class="ki" data-ki="trash" data-size="13" data-stroke="1.9"></i>
              </button>
            </div>
          </div>
        </article>`
      })
      .join('')

    mountKubaiIcons(list)
  }

  renderRules()

  // Each save fires onChanged later. With two quick toggles the first echo
  // arrives after the second click and would re-render the list without it,
  // so the checkbox flicks back. Skip echoes of our own writes and only
  // re-render for changes made elsewhere (popup, another tab, sync).
  const ownWrites = []
  const saveRules = async (next) => {
    const json = JSON.stringify(next)
    ownWrites.push(json)
    try {
      await saveRulesToStorage(next)
    } catch (error) {
      const i = ownWrites.lastIndexOf(json)
      if (i !== -1) ownWrites.splice(i, 1)
      throw error
    }
  }

  chrome.storage.onChanged?.addListener((changes, areaName) => {
    if (areaName === 'sync' && changes.siteSettings) {
      const next = Array.isArray(changes.siteSettings.newValue) ? changes.siteSettings.newValue : []
      const i = ownWrites.indexOf(JSON.stringify(next))
      if (i !== -1) {
        ownWrites.splice(0, i + 1)
        return
      }
      ownWrites.length = 0
      rules = next
      renderRules()
    }
  })

  document.getElementById('ruleForm').addEventListener('submit', async (event) => {
    event.preventDefault()
    const input = document.getElementById('domainInput')
    const error = document.getElementById('domainError')
    const domain = normalizeDomain(input.value)
    if (!isValidDomain(domain)) {
      input.classList.add('is-invalid')
      error.textContent = 'Enter a domain such as example.com'
      input.focus()
      return
    }
    input.classList.remove('is-invalid')
    error.textContent = ''
    const nextRule = {
      domain,
      ignoreQuery: document.getElementById('ignoreQuery').checked,
      ignoreHash: document.getElementById('ignoreHash').checked,
    }
    const existing = rules.findIndex((rule) => rule.domain === domain)
    if (existing === -1) rules.push(nextRule)
    else rules[existing] = { ...rules[existing], ...nextRule }
    await saveRules(rules)
    event.target.reset()
    renderRules()
    showToast(existing === -1 ? 'Site rule added' : 'Site rule updated')
  })

  list.addEventListener('change', async (event) => {
    const input = event.target.closest('input[data-field]')
    const item = event.target.closest('.rule-item')
    if (!input || !item) return
    const index = Number(item.dataset.index)
    rules[index] = { ...rules[index], [input.dataset.field]: input.checked }
    await saveRules(rules)
    showToast('Rule updated')
  })

  list.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-action]')
    const item = event.target.closest('.rule-item')
    if (!button || !item) return
    const index = Number(item.dataset.index)
    if (button.dataset.action === 'remove') {
      const [removed] = rules.splice(index, 1)
      await saveRules(rules)
      renderRules()
      showToast(`${removed.domain} removed`)
    } else if (button.dataset.action === 'pause') {
      const snoozed =
        typeof rules[index].disabledUntil === 'number' && rules[index].disabledUntil > Date.now()
      const currentlyPaused = !!rules[index].disabled || snoozed
      rules[index] = { ...rules[index], disabled: !currentlyPaused }
      delete rules[index].disabledUntil
      await saveRules(rules)
      renderRules()
      showToast(currentlyPaused ? 'Protection resumed' : 'Protection paused for this site')
    }
  })
})
