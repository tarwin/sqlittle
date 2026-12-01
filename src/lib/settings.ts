// App preferences other than the theme and shortcuts (those have their own
// store keys). Shared by every window through tiny.store; a change in one
// window is broadcast so the others apply it at once (App.vue listens).
import { computed, reactive } from 'vue'
import { api } from './api'

export type Density = 'compact' | 'regular' | 'spacious'

export interface Prefs {
  /** reopen the main window's database tabs at launch */
  reopenAtLaunch: boolean
  /** room around things: grid rows, sidebar items, tabs */
  density: Density
  /** whole-interface zoom, done natively by the webview */
  zoom: number
}

const DEFAULTS: Prefs = { reopenAtLaunch: true, density: 'regular', zoom: 1 }

export const DENSITY_OPTIONS: { label: string; value: Density; icon: string; help: string }[] = [
  { label: 'Compact', value: 'compact', icon: 'mdi:view-headline', help: 'More rows on screen, tighter cells.' },
  { label: 'Regular', value: 'regular', icon: 'mdi:view-sequential-outline', help: 'The default.' },
  { label: 'Spacious', value: 'spacious', icon: 'mdi:view-agenda-outline', help: 'Taller rows and more room around everything.' },
]

export const ZOOM_OPTIONS = [
  { label: '75%', value: 0.75 },
  { label: '90%', value: 0.9 },
  { label: '100%', value: 1 },
  { label: '110%', value: 1.1 },
  { label: '125%', value: 1.25 },
  { label: '150%', value: 1.5 },
]

/** Grid row height in px for each density; style.css sets the matching --sl-row-h. */
const ROW_HEIGHTS: Record<Density, number> = { compact: 22, regular: 26, spacious: 32 }

export const prefs = reactive<Prefs>({ ...DEFAULTS })

/** The data grid's row height: its virtual scrolling does arithmetic with it. */
export const rowHeight = computed(() => ROW_HEIGHTS[prefs.density] ?? 26)

function apply() {
  document.documentElement.dataset.density = prefs.density
  document.documentElement.style.setProperty('--sl-zoom', String(prefs.zoom))
  void tiny.win.setZoom(prefs.zoom).catch(() => {})
}

export async function loadPrefs() {
  const v = (await tiny.store.get('prefs').catch(() => null)) as Partial<Prefs> | null
  const saved = v && typeof v === 'object' ? v : {}
  Object.assign(prefs, DEFAULTS)
  if (typeof saved.reopenAtLaunch === 'boolean') prefs.reopenAtLaunch = saved.reopenAtLaunch
  if (DENSITY_OPTIONS.some((o) => o.value === saved.density)) prefs.density = saved.density!
  if (ZOOM_OPTIONS.some((o) => o.value === saved.zoom)) prefs.zoom = saved.zoom!
  apply()
}

/** Tell the other windows something shared (prefs, theme, shortcuts) changed. */
export function notifyOtherWindows() {
  void api.prefsChanged().catch(() => {})
}

export async function setPref<K extends keyof Prefs>(k: K, v: Prefs[K]) {
  prefs[k] = v
  apply()
  await tiny.store.set('prefs', { ...prefs })
  notifyOtherWindows()
}

/** View › Zoom In / Zoom Out / Actual Size: the next step up or down; 0 is back to 100%. */
export function stepZoom(dir: -1 | 0 | 1) {
  if (dir === 0) return setPref('zoom', 1)
  const values = ZOOM_OPTIONS.map((o) => o.value)
  const next = dir > 0
    ? values.find((v) => v > prefs.zoom + 1e-6)
    : [...values].reverse().find((v) => v < prefs.zoom - 1e-6)
  if (next) return setPref('zoom', next)
}
