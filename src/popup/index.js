import './index.css'
import { CHECK_SVG, mountKubaiIcons } from '../shared/icons.js'

const SNOOZE_MS = 30 * 60 * 1000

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
  await chrome.action.setBadgeBackgroundColor({ color: failed ? '#c13f35' : '#1d5cff' })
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
  el.textContent = groups.size
    ? `${tabLabel} · ${groups.size} group${groups.size === 1 ? '' : 's'}`
    : tabLabel
}

const render = async () => {
  const app = document.getElementById('app')
  app.innerHTML = `
    <main class="popup-shell">
      <header class="topbar">
        <div class="brand">
          <img src="/icons/logo.svg" alt="" />
          <span class="brand-name">MergeX</span>
          <span class="window-meta" id="windowCount">Checking…</span>
        </div>
        <button class="icon-button" id="settingsButton" type="button" data-kubai-trigger aria-label="Open preferences" title="Preferences">
          <i class="ki" data-ki="settings" data-size="18" data-color="var(--icon-tone)"></i>
        </button>
      </header>

      <button class="primary-action" type="button" data-action="merge" data-kubai-trigger>
        <span class="cta-text">
          <strong>Merge all windows</strong>
          <small>Bring tabs here &amp; remove duplicates</small>
        </span>
        <span class="arrow-badge" aria-hidden="true">
          <i class="ki" data-ki="arrow-up-right" data-size="15" data-stroke="2"></i>
        </span>
      </button>

      <section class="site-card" id="currentSiteSection" aria-label="Current site duplicate rules">
        <div class="site-top">
          <div class="site-host">
            <span class="site-icon" id="siteIcon" aria-hidden="true"></span>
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
            <span class="ui-check" aria-hidden="true">${CHECK_SVG}</span>
            <span>Ignore <code>?query</code></span>
          </label>
          <label class="chip" id="chipHash">
            <input type="checkbox" class="sr-only" id="siteIgnoreHash" />
            <span class="ui-check" aria-hidden="true">${CHECK_SVG}</span>
            <span>Ignore <code>#hash</code></span>
          </label>
        </div>
      </section>

      <section class="tools" aria-label="Quick tidy">
        <p class="section-title">Quick tidy</p>
        <div class="tidy-grid">
          <button class="tidy-tile" type="button" data-action="sort" data-kubai-trigger>
            <span class="tidy-icon"><i class="ki" data-ki="sort" data-size="19" data-color="var(--icon-tone)"></i></span>
            <span class="tidy-copy"><strong>Sort tabs</strong><small>Order by site</small></span>
          </button>
          <button class="tidy-tile" type="button" data-action="domain" data-kubai-trigger>
            <span class="tidy-icon"><i class="ki" data-ki="folder-open" data-size="19" data-color="var(--icon-tone)"></i></span>
            <span class="tidy-copy"><strong>Group by site</strong><small>Same domain</small></span>
          </button>
          <button class="tidy-tile" type="button" data-action="age" data-kubai-trigger>
            <span class="tidy-icon"><i class="ki" data-ki="clock" data-size="19" data-color="var(--icon-tone)"></i></span>
            <span class="tidy-copy"><strong>Set older aside</strong><small>Idle &gt; 24h</small></span>
          </button>
          <button class="tidy-tile" type="button" data-action="ungroup" data-kubai-trigger>
            <span class="tidy-icon"><i class="ki" data-ki="layers-x" data-size="19" data-color="var(--icon-tone)"></i></span>
            <span class="tidy-copy"><strong>Clear groups</strong><small>Flatten strip</small></span>
          </button>
        </div>
      </section>

      <footer class="popup-footer">
        <span class="footer-status">
          <i class="ki" data-ki="shield-check" data-size="14" data-trigger="none" data-color="var(--icon-tone-muted)"></i>
          <span>Auto-dedupe active</span>
        </span>
        <span class="mono" id="guardStats"></span>
      </footer>

      <div class="toast" id="toast" role="status" aria-live="polite"></div>
    </main>
  `

  mountKubaiIcons(app)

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
  const siteIconEl = document.getElementById('siteIcon')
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
    const domainEl = document.getElementById('currentDomain')
    domainEl.textContent = currentDomain
    domainEl.title = currentDomain

    siteIconEl.innerHTML = isPaused
      ? `<i class="ki" data-ki="shield-alert" data-size="16" data-trigger="none" data-color="var(--warn-icon)"></i>`
      : `<i class="ki" data-ki="globe" data-size="16" data-trigger="none" data-color="var(--icon-tone-muted)"></i>`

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
      siteActionsEl.innerHTML = `
        <button class="mini-btn resume" type="button" data-site-action="resume" data-kubai-trigger>
          <i class="ki" data-ki="play" data-size="11" data-stroke="2"></i>
          <span>Resume</span>
        </button>
      `
    } else {
      pausedBannerEl.hidden = true
      siteActionsEl.innerHTML = `
        <button class="mini-btn" type="button" data-site-action="snooze" data-kubai-trigger title="Snooze duplicate guard on ${currentDomain} for 30 minutes">
          <i class="ki" data-ki="moon" data-size="11" data-stroke="2"></i>
          <span>Snooze 30m</span>
        </button>
        <button class="mini-btn" type="button" data-site-action="pause" data-kubai-trigger title="Pause duplicate guard on ${currentDomain}">
          <i class="ki" data-ki="pause" data-size="11" data-stroke="2"></i>
          <span>Pause</span>
        </button>
      `
    }

    mountKubaiIcons(currentSiteSection)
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
