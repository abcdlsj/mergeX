import { createIcon } from 'kubai-icons'
import Settings from 'kubai-icons/line/icons/settings'
import AppWindows from 'kubai-icons/line/icons/app-windows'
import Sort from 'kubai-icons/line/icons/sort'
import FolderOpen from 'kubai-icons/line/icons/folder-open'
import Clock from 'kubai-icons/line/icons/clock'
import Ungroup from 'kubai-icons/line/icons/ungroup'
import Globe from 'kubai-icons/line/icons/globe'
import ShieldCheck from 'kubai-icons/line/icons/shield-check'
import ShieldAlert from 'kubai-icons/line/icons/shield-alert'
import ArrowUpRight from 'kubai-icons/line/icons/arrow-up-right'
import Moon from 'kubai-icons/line/icons/moon'
import Pause from 'kubai-icons/line/icons/pause'
import Play from 'kubai-icons/line/icons/play'
import Trash from 'kubai-icons/line/icons/trash'
import Plus from 'kubai-icons/line/icons/plus'

export const KUBAI_ICONS = {
  settings: Settings,
  'app-windows': AppWindows,
  sort: Sort,
  'folder-open': FolderOpen,
  clock: Clock,
  ungroup: Ungroup,
  globe: Globe,
  'shield-check': ShieldCheck,
  'shield-alert': ShieldAlert,
  'arrow-up-right': ArrowUpRight,
  moon: Moon,
  pause: Pause,
  play: Play,
  trash: Trash,
  plus: Plus,
}

export const CHECK_SVG = `<svg width="9" height="9" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.2 6.3L4.9 8.9L9.8 3.3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`

/**
 * Mount Kubai line icons into placeholder elements marked with `data-ki="<name>"`.
 * Supports `data-size`, `data-trigger` ("parent" | "hover" | "none"),
 * `data-variant`, `data-stroke`, and `data-color`.
 */
export const mountKubaiIcons = (root = document) => {
  const nodes = root.querySelectorAll('[data-ki]')
  for (const node of nodes) {
    const icon = KUBAI_ICONS[node.dataset.ki]
    if (!icon) continue
    const size = node.dataset.size ? Number(node.dataset.size) : 18
    const trigger = node.dataset.trigger || 'parent'
    const options = {
      size,
      trigger,
      strokeWidth: node.dataset.stroke ? Number(node.dataset.stroke) : 1.8,
      className: node.getAttribute('class') || undefined,
    }
    if (node.dataset.color) options.color = node.dataset.color
    if (node.dataset.variant) options.variant = node.dataset.variant
    const svg = createIcon(icon, options)
    node.replaceWith(svg)
  }
}
