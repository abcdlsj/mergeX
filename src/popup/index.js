import './index.css'

const SNOOZE_MS = 30 * 60 * 1000

const icons = {
  settings: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06-2.2 2.2-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21h-3.4v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06-2.2-2.2.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3v-3.4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06 2.2-2.2.06.06a1.65 1.65 0 0 0 1.82.33H8.3a1.65 1.65 0 0 0 1-1.51V3h3.4v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06 2.2 2.2-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21v3.4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>`,
  merge: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v3a5 5 0 0 0 5 5h7"/><path d="m16 9 3 3-3 3"/><path d="M7 20v-3a5 5 0 0 1 5-5"/></svg>`,
  pause: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>`,
  sort: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h12M4 12h9M4 17h6"/><path d="m17 15 3 3 3-3M20 6v12"/></svg>`,
  domain: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>`,
  age: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
  ungroup: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="11" height="11" rx="2"/><path d="M9 15v2a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-4"/></svg>`,
  check: `<svg width="9" height="9" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.5 6.2L5 8.7L9.5 3.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
}

const getHostname = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

const getRuleDomain = (url) => {
  try {
    const parsed = new URL(url)
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.hostname.toLowerCase() : ''
  } catch {
    return ''
  }
}

const formatTime = (timestamp) =>
  new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

const setBadge = async (text, failed = false) => {
  await chrome.action.setBadgeText({ text: String(text) })
  await chrome.action.setBadgeBackgroundColor({ color: failed ? '#c13f35' : '#16a34a' })
  setTimeout(() => chrome.action.setBadgeText({ text: '' }), 2400)
}

const moveTabs = async (tabs) => {
  for (let index = 0; index < tabs.length; index += 1) {
    await chrome.tabs.move(tabs[index].id, { index })
  }
}

const actions = {
  async merge() {
    const [windows, currentWindow] = await Promise.all([
      chrome.windows.getAll({ populate: true, windowTypes: ['normal'] }),
      chrome.windows.getCurrent(),
    ])
    const target = windows.find((item) => item.id === currentWindow.id)
    if (!target) return { message: 'Current window is unavailable' }

    const seenUrls = new Set()
    const duplicateIds = []
    for (const tab of target.tabs || []) {
      if (!tab.url || tab.pinned) continue
      if (seenUrls.has(tab.url)) duplicateIds.push(tab.id)
      else seenUrls.add(tab.url)
    }

    const movePlans = []
    let targetPinnedCount = (target.tabs || []).filter((tab) => tab.pinned).length
    for (const source of windows) {
      if (source.id === currentWindow.id) continue
      const groups = await chrome.tabGroups.query({ windowId: source.id }).catch(() => [])
      const groupMeta = new Map(groups.map((group) => [group.id, group]))
      const grouped = new Map()
      const loose = []
      const pinned = []

      for (const tab of source.tabs || []) {
        if (tab.pinned) {
          pinned.push(tab.id)
          continue
        }
        if (tab.url && !tab.pinned && seenUrls.has(tab.url)) {
          duplicateIds.push(tab.id)
          continue
        }
        if (tab.url && !tab.pinned) seenUrls.add(tab.url)
        if (tab.groupId !== chrome.tabs.TAB_ID_NONE) {
          if (!grouped.has(tab.groupId)) grouped.set(tab.groupId, [])
          grouped.get(tab.groupId).push(tab.id)
        } else {
          loose.push(tab.id)
        }
      }
      movePlans.push({ pinned, loose, grouped, groupMeta })
    }

    if (duplicateIds.length) await chrome.tabs.remove(duplicateIds).catch(() => {})

    let moved = 0
    for (const plan of movePlans) {
      for (const tabId of plan.pinned) {
        await chrome.tabs.move(tabId, { windowId: currentWindow.id, index: targetPinnedCount })
        targetPinnedCount += 1
        moved += 1
      }
      const tabIds = [...plan.loose, ...[...plan.grouped.values()].flat()]
      if (!tabIds.length) continue
      await chrome.tabs.move(tabIds, { windowId: currentWindow.id, index: -1 })
      moved += tabIds.length
      for (const [oldGroupId, ids] of plan.grouped) {
        const survivingIds = ids.filter((id) => tabIds.includes(id))
        if (!survivingIds.length) continue
        const newGroupId = await chrome.tabs.group({ tabIds: survivingIds })
        const meta = plan.groupMeta.get(oldGroupId)
        if (meta) {
          await chrome.tabGroups.update(newGroupId, {
            title: meta.title,
            color: meta.color,
            collapsed: meta.collapsed,
          })
        }
      }
    }
    return {
      count: moved + duplicateIds.length,
      message: duplicateIds.length
        ? `Merged windows · removed ${duplicateIds.length} duplicate${duplicateIds.length === 1 ? '' : 's'}`
        : moved
          ? `Moved ${moved} tab${moved === 1 ? '' : 's'} into this window`
          : 'Everything is already together',
    }
  },

  async sort() {
    const tabs = await chrome.tabs.query({ currentWindow: true })
    const sorted = [...tabs].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
      return getHostname(a.url).localeCompare(getHostname(b.url)) || a.index - b.index
    })
    await moveTabs(sorted)
    return { count: sorted.length, message: `Sorted ${sorted.length} tabs by website` }
  },

  async domain() {
    const tabs = await chrome.tabs.query({ currentWindow: true })
    const domains = new Map()
    for (const tab of tabs) {
      if (tab.pinned || tab.active || !tab.url) continue
      const hostname = getHostname(tab.url)
      if (!hostname) continue
      if (!domains.has(hostname)) domains.set(hostname, [])
      domains.get(hostname).push(tab.id)
    }
    const colors = ['blue', 'green', 'purple', 'cyan', 'orange', 'pink', 'yellow', 'red']
    let groupedCount = 0
    let colorIndex = 0
    for (const [hostname, tabIds] of domains) {
      if (tabIds.length < 2) continue
      const groupId = await chrome.tabs.group({ tabIds })
      await chrome.tabGroups.update(groupId, {
        title: hostname.split('.')[0],
        color: colors[colorIndex % colors.length],
      })
      groupedCount += tabIds.length
      colorIndex += 1
    }
    return {
      count: groupedCount,
      message: groupedCount
        ? `Grouped ${groupedCount} tabs by website`
        : 'No websites need grouping',
    }
  },

  async age() {
    const tabs = await chrome.tabs.query({ currentWindow: true })
    const now = Date.now()
    const day = 24 * 60 * 60 * 1000
    const older = tabs.filter(
      (tab) =>
        !tab.pinned &&
        !tab.active &&
        now - (tab.lastAccessed || now) >= day &&
        now - (tab.lastAccessed || now) < day * 3,
    )
    const oldest = tabs.filter(
      (tab) => !tab.pinned && !tab.active && now - (tab.lastAccessed || now) >= day * 3,
    )
    if (older.length) {
      const id = await chrome.tabs.group({ tabIds: older.map((tab) => tab.id) })
      await chrome.tabGroups.update(id, { title: 'A while ago', color: 'yellow', collapsed: true })
    }
    if (oldest.length) {
      const id = await chrome.tabs.group({ tabIds: oldest.map((tab) => tab.id) })
      await chrome.tabGroups.update(id, { title: 'Older', color: 'grey', collapsed: true })
    }
    const count = older.length + oldest.length
    return { count, message: count ? `Put ${count} older tabs aside` : 'No older tabs to tidy' }
  },

  async ungroup() {
    const tabs = await chrome.tabs.query({ currentWindow: true })
    const grouped = tabs.filter((tab) => tab.groupId !== chrome.tabs.TAB_ID_NONE)
    if (grouped.length) await chrome.tabs.ungroup(grouped.map((tab) => tab.id))
    return {
      count: grouped.length,
      message: grouped.length ? `Ungrouped ${grouped.length} tabs` : 'There are no tab groups',
    }
  },
}

const renderWindowCount = (el, tabs) => {
  const groups = new Set(
    tabs.map((tab) => tab.groupId).filter((id) => id !== chrome.tabs.TAB_ID_NONE),
  )
  const tabLabel = `${tabs.length} tab${tabs.length === 1 ? '' : 's'}`
  el.innerHTML = groups.size
    ? `${tabLabel} <span>· ${groups.size} group${groups.size === 1 ? '' : 's'}</span>`
    : tabLabel
}

const render = async () => {
  const app = document.getElementById('app')
  app.innerHTML = `
    <main class="popup-shell">
      <header class="topbar">
        <div class="brand"><img src="/icons/logo.svg" alt="" /><span>MergeX</span></div>
        <button class="icon-button" id="settingsButton" type="button" aria-label="Open preferences" title="Preferences">${icons.settings}</button>
      </header>

      <section class="overview">
        <div>
          <p class="kicker">Current Window</p>
          <p class="window-count" id="windowCount">Checking…</p>
        </div>
        <div class="guard-pill" id="guardPill" title="Automatic duplicate protection is active">
          <span class="dot" aria-hidden="true"></span>
          <span id="guardStats">Guard on</span>
        </div>
      </section>

      <button class="primary-action" type="button" data-action="merge">
        <span class="primary-icon">${icons.merge}</span>
        <span class="cta-text">
          <strong>Merge all windows</strong>
          <small>Bring tabs here &amp; remove duplicates</small>
        </span>
        <span class="arrow" aria-hidden="true">↗</span>
      </button>

      <section class="site-card" id="currentSiteSection" aria-label="Current site duplicate rules">
        <div class="site-top">
          <div class="site-host">
            <span class="site-dot" aria-hidden="true"></span>
            <code class="host-code" id="currentDomain">—</code>
          </div>
          <div class="site-actions" id="siteActions"></div>
        </div>

        <div class="paused-banner" id="pausedBanner" hidden>
          <span id="pausedText">Duplicate guard paused on this site</span>
          <code id="pausedTag">EXCLUDED</code>
        </div>

        <div class="rule-chips">
          <label class="chip" id="chipQuery">
            <input type="checkbox" class="sr-only" id="siteIgnoreQuery" />
            <span class="chk" aria-hidden="true">${icons.check}</span>
            <span>Ignore <code>?query</code></span>
          </label>
          <label class="chip" id="chipHash">
            <input type="checkbox" class="sr-only" id="siteIgnoreHash" />
            <span class="chk" aria-hidden="true">${icons.check}</span>
            <span>Ignore <code>#anchor</code></span>
          </label>
        </div>
      </section>

      <section class="tools" aria-label="Quick tidy">
        <div class="section-head">
          <p class="kicker">Quick Tidy</p>
        </div>
        <div class="tidy-grid">
          <button class="tidy-tile" type="button" data-action="sort">
            <div class="tidy-top">${icons.sort}<span class="tidy-idx">01</span></div>
            <div><strong>Sort tabs</strong><small>Order by website</small></div>
          </button>
          <button class="tidy-tile" type="button" data-action="domain">
            <div class="tidy-top">${icons.domain}<span class="tidy-idx">02</span></div>
            <div><strong>Group by site</strong><small>Cluster same domain</small></div>
          </button>
          <button class="tidy-tile" type="button" data-action="age">
            <div class="tidy-top">${icons.age}<span class="tidy-idx">03</span></div>
            <div><strong>Set older aside</strong><small>Collapse idle &gt; 24h</small></div>
          </button>
          <button class="tidy-tile" type="button" data-action="ungroup">
            <div class="tidy-top">${icons.ungroup}<span class="tidy-idx">04</span></div>
            <div><strong>Clear groups</strong><small>Flatten tab strip</small></div>
          </button>
        </div>
      </section>

      <div class="toast" id="toast" role="status" aria-live="polite"></div>
    </main>
  `

  const toastEl = document.getElementById('toast')
  let toastTimer
  const showToast = (message, isError = false, duration = 2200) => {
    clearTimeout(toastTimer)
    toastEl.className = `toast is-visible${isError ? ' is-error' : ''}`
    toastEl.textContent = message
    if (duration > 0) {
      toastTimer = setTimeout(() => {
        toastEl.className = 'toast'
      }, duration)
    }
  }

  const [{ duplicateStats = {} }, tabs, { siteSettings = [] }] = await Promise.all([
    chrome.storage.local.get('duplicateStats'),
    chrome.tabs.query({ currentWindow: true }),
    chrome.storage.sync.get('siteSettings'),
  ])

  const windowCountEl = document.getElementById('windowCount')
  renderWindowCount(windowCountEl, tabs)

  if (duplicateStats.count) {
    document.getElementById('guardStats').textContent = `${duplicateStats.count} guarded`
  }

  const activeTab = tabs.find((tab) => tab.active)
  const currentDomain = getRuleDomain(activeTab?.url)
  const currentSiteSection = document.getElementById('currentSiteSection')
  const siteActionsEl = document.getElementById('siteActions')
  const pausedBannerEl = document.getElementById('pausedBanner')
  const pausedTextEl = document.getElementById('pausedText')
  const pausedTagEl = document.getElementById('pausedTag')
  const queryCheckbox = document.getElementById('siteIgnoreQuery')
  const hashCheckbox = document.getElementById('siteIgnoreHash')
  const chipQuery = document.getElementById('chipQuery')
  const chipHash = document.getElementById('chipHash')

  const rules = Array.isArray(siteSettings) ? siteSettings : []
  let currentRule = rules.find((rule) => rule.domain?.toLowerCase() === currentDomain) || null

  const syncSiteCard = () => {
    if (!currentDomain) {
      currentSiteSection.hidden = true
      return
    }
    const now = Date.now()
    const isSnoozed =
      typeof currentRule?.disabledUntil === 'number' && currentRule.disabledUntil > now
    const isPaused = !!currentRule?.disabled || isSnoozed

    currentSiteSection.hidden = false
    currentSiteSection.classList.toggle('is-paused', isPaused)
    document.getElementById('currentDomain').textContent = currentDomain

    queryCheckbox.checked = !!currentRule?.ignoreQuery
    hashCheckbox.checked = !!currentRule?.ignoreHash
    queryCheckbox.disabled = isPaused
    hashCheckbox.disabled = isPaused

    chipQuery.classList.toggle('is-active', queryCheckbox.checked && !isPaused)
    chipHash.classList.toggle('is-active', hashCheckbox.checked && !isPaused)
    chipQuery.classList.toggle('is-muted', isPaused)
    chipHash.classList.toggle('is-muted', isPaused)

    if (isPaused) {
      pausedBannerEl.hidden = false
      if (currentRule?.disabled) {
        pausedTextEl.textContent = 'Duplicate guard paused on this site'
        pausedTagEl.textContent = 'EXCLUDED'
      } else {
        pausedTextEl.textContent = `Paused until ${formatTime(currentRule.disabledUntil)}`
        pausedTagEl.textContent = 'SNOOZED'
      }
      siteActionsEl.innerHTML = `<button class="mini-btn resume" type="button" data-site-action="resume">Resume</button>`
    } else {
      pausedBannerEl.hidden = true
      siteActionsEl.innerHTML = `
        <button class="mini-btn mono" type="button" data-site-action="snooze" title="Pause duplicate guard on ${currentDomain} for 30 minutes">30m</button>
        <button class="mini-btn" type="button" data-site-action="pause" title="Pause duplicate guard on ${currentDomain}">${icons.pause} Pause</button>
      `
    }
  }

  syncSiteCard()

  const updateCurrentSiteRule = async (mutator, feedbackMessage) => {
    if (!currentDomain) return
    try {
      const { siteSettings: latest = [] } = await chrome.storage.sync.get('siteSettings')
      const next = Array.isArray(latest) ? [...latest] : []
      const index = next.findIndex((rule) => rule.domain?.toLowerCase() === currentDomain)
      const base = index >= 0 ? { ...next[index] } : { domain: currentDomain }
      const updated = mutator(base)

      const isActiveSnooze =
        typeof updated?.disabledUntil === 'number' && updated.disabledUntil > Date.now()
      const hasAnySetting =
        updated &&
        (updated.ignoreQuery || updated.ignoreHash || updated.disabled || isActiveSnooze)

      if (hasAnySetting) {
        updated.domain = currentDomain
        if (!isActiveSnooze) delete updated.disabledUntil
        if (!updated.disabled) updated.disabled = false
        if (index >= 0) next[index] = updated
        else next.push(updated)
        currentRule = updated
      } else {
        if (index >= 0) next.splice(index, 1)
        currentRule = null
      }

      await chrome.storage.sync.set({ siteSettings: next })
      syncSiteCard()
      if (feedbackMessage) showToast(feedbackMessage)
    } catch (error) {
      console.error('[MergeX] Failed to save current site rule', error)
      showToast('Could not save site rule', true)
    }
  }

  const onRuleCheckboxChange = () =>
    updateCurrentSiteRule(
      (rule) => ({
        ...rule,
        ignoreQuery: queryCheckbox.checked,
        ignoreHash: hashCheckbox.checked,
        disabled: false,
      }),
      queryCheckbox.checked || hashCheckbox.checked ? 'Site rule saved' : 'Site rule cleared',
    )

  queryCheckbox.addEventListener('change', onRuleCheckboxChange)
  hashCheckbox.addEventListener('change', onRuleCheckboxChange)

  siteActionsEl.addEventListener('click', (event) => {
    const button = event.target.closest('[data-site-action]')
    if (!button) return
    const action = button.dataset.siteAction
    if (action === 'pause') {
      updateCurrentSiteRule((rule) => {
        const nextRule = { ...rule, disabled: true }
        delete nextRule.disabledUntil
        return nextRule
      }, `Paused on ${currentDomain}`)
    } else if (action === 'snooze') {
      updateCurrentSiteRule(
        (rule) => ({
          ...rule,
          disabled: false,
          disabledUntil: Date.now() + SNOOZE_MS,
        }),
        `Paused on ${currentDomain} for 30m`,
      )
    } else if (action === 'resume') {
      updateCurrentSiteRule((rule) => {
        const nextRule = { ...rule, disabled: false }
        delete nextRule.disabledUntil
        return nextRule
      }, `Resumed on ${currentDomain}`)
    }
  })

  document
    .getElementById('settingsButton')
    .addEventListener('click', () => chrome.runtime.openOptionsPage())

  app.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]')
    if (!button || button.disabled) return
    const action = actions[button.dataset.action]
    if (!action) return
    button.disabled = true
    button.classList.add('is-busy')
    showToast('Working…', false, 0)
    try {
      const result = await action()
      showToast(result.message, false, 2400)
      await setBadge(result.count || '✓')
      const updatedTabs = await chrome.tabs.query({ currentWindow: true })
      renderWindowCount(windowCountEl, updatedTabs)
    } catch (error) {
      console.error(`[MergeX] ${button.dataset.action} failed`, error)
      showToast('That did not work. Please try again.', true, 2600)
      await setBadge('!', true)
    } finally {
      button.disabled = false
      button.classList.remove('is-busy')
    }
  })

  chrome.action.setBadgeText({ text: '' })
}

document.addEventListener('DOMContentLoaded', render)
