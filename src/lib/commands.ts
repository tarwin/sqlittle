// Every command in one place: the native menu bar, the ⌘K palette and the
// keyboard all run these by id.
import { nextTick } from 'vue'
import { setTheme } from '@octans/ui'
import {
  activeHandle, activeTab, closeDatabase, handles, closeTab, createDatabase, cycleTab, openModal, openQuery, openSample,
  moveToNewWindow, openSingleton, pickAndOpen, pickAndOpenInNewWindow, pickAnyAndOpen, refreshSchema, state,
} from './store'
import { openWindow } from './windows'
import { ai } from './ai'
import { DENSITY_OPTIONS, notifyOtherWindows, prefs, setPref, stepZoom } from './settings'

export interface Command {
  id: string
  label: string
  /** menu key equivalent (tinyjs syntax: 'S' = ⌘⇧S, 'alt+s' = ⌥⌘S) */
  key?: string
  /** how the shortcut reads in the palette */
  hint?: string
  icon?: string
  run: () => unknown
  when?: () => boolean
  group: string
}

const hasDb = () => !!state.db
const writable = () => !!state.db && !state.db.readOnly
const tabIs = (k: string) => () => activeTab.value?.kind === k

/** the theme preference, as the menu bar shows it */
export const ui = { theme: 'system' as 'system' | 'light' | 'dark' }

export async function setThemePref(pref: 'system' | 'light' | 'dark') {
  ui.theme = pref
  setTheme(pref)
  await tiny.store.set('theme', pref)
  notifyOtherWindows()
  for (const p of ['system', 'light', 'dark']) void tiny.menu.update('theme-' + p, { checked: p === pref }).catch(() => {})
}

export const commands: Command[] = [
  { id: 'new-db', group: 'File', label: 'New Database…', key: 'n', hint: '⌘N', icon: 'mdi:database-plus-outline', run: createDatabase },
  { id: 'open-db', group: 'File', label: 'Open Database…', key: 'o', hint: '⌘O', icon: 'mdi:folder-open-outline', run: () => pickAndOpen() },
  { id: 'open-ro', group: 'File', label: 'Open Read-Only…', key: 'O', hint: '⇧⌘O', icon: 'mdi:lock-outline', run: () => pickAndOpen(true) },
  { id: 'open-window', group: 'File', label: 'Open in New Window…', key: 'alt+o', hint: '⌥⌘O', icon: 'mdi:open-in-new', run: pickAndOpenInNewWindow },
  { id: 'new-window', group: 'File', label: 'New Window', key: 'N', hint: '⇧⌘N', icon: 'mdi:window-restore', run: () => openWindow() },
  { id: 'move-window', group: 'File', label: 'Move Database to New Window', icon: 'mdi:open-in-new', when: () => !!state.db && state.open.length > 1, run: () => state.db && moveToNewWindow(state.db.path) },
  { id: 'open-any', group: 'File', label: 'Open Any File…', icon: 'mdi:file-question-outline', run: pickAnyAndOpen },
  { id: 'sample', group: 'File', label: 'Open the Sample Database', icon: 'mdi:music-box-multiple-outline', run: openSample },
  { id: 'new-query', group: 'File', label: 'New Query', key: 't', hint: '⌘T', icon: 'mdi:code-tags', run: () => openQuery(), when: hasDb },
  { id: 'open-sql', group: 'File', label: 'Open SQL File…', icon: 'mdi:file-document-outline', when: hasDb, run: async () => {
    const t = openQuery()
    await nextTick()
    handles.get(t.id)?.openFile?.()
  } },
  { id: 'save', group: 'File', label: 'Save Changes', key: 's', hint: '⌘S', icon: 'mdi:content-save-outline', when: hasDb, run: () => activeHandle()?.save?.() },
  { id: 'save-as', group: 'File', label: 'Save Query As…', key: 'S', hint: '⇧⌘S', when: tabIs('query'), run: () => activeHandle()?.saveFile?.(true) },
  { id: 'save-copy', group: 'File', label: 'Save a Copy of the Database…', icon: 'mdi:content-copy', when: hasDb, run: () => openModal('copy') },
  { id: 'import', group: 'File', label: 'Import CSV…', key: 'i', hint: '⌘I', icon: 'mdi:import', when: writable, run: () => openModal('importCsv', {}) },
  { id: 'import-sql', group: 'File', label: 'Run SQL File…', icon: 'mdi:script-text-play-outline', when: writable, run: () => openModal('importSql') },
  { id: 'export', group: 'File', label: 'Export…', key: 'e', hint: '⌘E', icon: 'mdi:export', when: hasDb, run: () => {
    const h = activeHandle()
    if (h?.exportData) h.exportData(); else openModal('export', {})
  } },
  { id: 'dump', group: 'File', label: 'Export Database as SQL…', icon: 'mdi:database-export-outline', when: hasDb, run: () => openModal('export', { dump: true }) },
  { id: 'close-tab', group: 'File', label: 'Close Tab', key: 'w', hint: '⌘W', when: () => !!activeTab.value, run: () => activeTab.value && closeTab(activeTab.value.id) },
  { id: 'close-db', group: 'File', label: 'Close Database', key: 'W', hint: '⇧⌘W', when: hasDb, run: closeDatabase },

  { id: 'new-table', group: 'Database', label: 'New Table…', icon: 'mdi:table-plus', when: writable, run: () => openModal('designer', {}) },
  { id: 'new-index', group: 'Database', label: 'New Index…', icon: 'mdi:lightning-bolt-outline', when: writable, run: () => openModal('index', {}) },
  { id: 'info', group: 'Database', label: 'Database Info & Maintenance', key: 'alt+i', hint: '⌥⌘I', icon: 'mdi:information-outline', when: hasDb, run: () => openSingleton('info') },
  { id: 'diagram', group: 'Database', label: 'Schema Diagram', key: 'alt+d', hint: '⌥⌘D', icon: 'mdi:graph-outline', when: hasDb, run: () => openSingleton('diagram') },
  { id: 'refresh', group: 'Database', label: 'Refresh', key: 'r', hint: '⌘R', icon: 'mdi:refresh', when: hasDb, run: async () => { await refreshSchema(); await activeHandle()?.refresh?.() } },
  { id: 'history', group: 'Database', label: 'Query History…', key: 'y', hint: '⌘Y', icon: 'mdi:history', when: hasDb, run: () => openModal('history', {}) },

  { id: 'run', group: 'Query', label: 'Run Statement', hint: '⌘↩', icon: 'mdi:play', when: tabIs('query'), run: () => activeHandle()?.run?.(false) },
  { id: 'run-all', group: 'Query', label: 'Run All', hint: '⇧⌘↩', icon: 'mdi:play-box-multiple-outline', when: tabIs('query'), run: () => activeHandle()?.run?.(true) },
  { id: 'ask-ai', group: 'Query', label: 'Ask AI to Write SQL…', key: 'j', hint: '⌘J', icon: 'mdi:creation-outline', when: () => hasDb() && ai.status === 'available', run: async () => {
    const t = activeTab.value?.kind === 'query' ? activeTab.value : openQuery()
    await nextTick()
    handles.get(t.id)?.ask?.()
  } },
  { id: 'format', group: 'Query', label: 'Format SQL', key: 'alt+shift+f', hint: '⌥⇧⌘F', icon: 'mdi:format-align-left', when: tabIs('query'), run: () => activeHandle()?.format?.() },
  { id: 'add-row', group: 'Query', label: 'Add Row', key: 'alt+n', hint: '⌥⌘N', icon: 'mdi:table-row-plus-after', when: tabIs('table'), run: () => activeHandle()?.addRow?.() },
  { id: 'find', group: 'Query', label: 'Search Rows', key: 'f', hint: '⌘F', icon: 'mdi:magnify', when: tabIs('table'), run: () => activeHandle()?.focusFilter?.() },

  { id: 'palette', group: 'View', label: 'Command Palette…', key: 'k', hint: '⌘K', icon: 'mdi:magnify', run: () => { state.paletteOpen = true } },
  { id: 'sidebar', group: 'View', label: 'Toggle Sidebar', key: '\\', hint: '⌘\\', icon: 'mdi:dock-left', run: () => { state.sidebar = !state.sidebar } },
  { id: 'next-tab', group: 'View', label: 'Next Tab', hint: '⌃⇥', run: () => cycleTab(1) },
  { id: 'prev-tab', group: 'View', label: 'Previous Tab', hint: '⌃⇧⇥', run: () => cycleTab(-1) },
  { id: 'zoom-in', group: 'View', label: 'Zoom In', key: '=', hint: '⌘+', icon: 'mdi:magnify-plus-outline', run: () => stepZoom(1) },
  { id: 'zoom-out', group: 'View', label: 'Zoom Out', key: '-', hint: '⌘−', icon: 'mdi:magnify-minus-outline', run: () => stepZoom(-1) },
  { id: 'zoom-reset', group: 'View', label: 'Actual Size', key: '0', hint: '⌘0', icon: 'mdi:magnify', run: () => stepZoom(0) },
  ...DENSITY_OPTIONS.map((o) => ({ id: 'density-' + o.value, group: 'View', label: 'Density: ' + o.label, icon: o.icon, run: () => setPref('density', o.value) })),
  { id: 'theme-system', group: 'View', label: 'Theme: System', icon: 'mdi:theme-light-dark', run: () => setThemePref('system') },
  { id: 'theme-light', group: 'View', label: 'Theme: Light', icon: 'mdi:white-balance-sunny', run: () => setThemePref('light') },
  { id: 'theme-dark', group: 'View', label: 'Theme: Dark', icon: 'mdi:weather-night', run: () => setThemePref('dark') },
  { id: 'settings', group: 'App', label: 'Settings…', key: ',', hint: '⌘,', icon: 'mdi:cog-outline', run: () => openModal('settings') },
  { id: 'guide', group: 'Help', label: 'SQLittle Help', icon: 'mdi:help-circle-outline', run: () => tiny.app.shell.open('https://apps.tarwin.art/sqlittle/docs/') },
  { id: 'shortcuts', group: 'Help', label: 'Keyboard Shortcuts', icon: 'mdi:keyboard-outline', run: () => openModal('shortcuts') },
  { id: 'sqlite-docs', group: 'Help', label: 'SQLite Documentation', icon: 'mdi:book-open-variant', run: () => tiny.app.shell.open('https://sqlite.org/lang.html') },
]

export function runCommand(id: string): boolean {
  const c = commands.find((x) => x.id === id)
  if (!c || (c.when && !c.when())) return false
  void c.run()
  return true
}

const item = (id: string) => {
  const c = commands.find((x) => x.id === id)!
  return { id: c.id, label: c.label.replace(/^(Theme|Density): /, ''), key: c.key }
}
const sep = { separator: true }

const isMac = tiny.system.isMacOS()

/** Every command id the menu bar carries (their keys work through the menu). */
export function menuIds(menu: TinyMenu[]): Set<string> {
  const out = new Set<string>()
  const walk = (items: unknown[]) => {
    for (const it of items as { id?: string; items?: unknown[]; submenu?: unknown[] }[]) {
      if (it.id) out.add(it.id)
      if (it.items) walk(it.items)
      if (it.submenu) walk(it.submenu)
    }
  }
  walk(menu as unknown[])
  return out
}

/** The native menu bar. Recent files arrive as a submenu built from the store. */
export function menuBar(theme: string): TinyMenu[] {
  const recents = state.recents.slice(0, 10).map((r, i) => ({ id: 'recent:' + i, label: r.name + '  —  ' + r.path.replace(/^\/Users\/[^/]+/, '~') }))
  return [
    // macOS: Settings… sits in the application menu; elsewhere at the end of File
    ...(isMac ? [{ role: 'app', items: [item('settings')] } as TinyMenu] : []),
    { title: 'File', items: [
      item('new-db'), item('new-window'), item('open-db'), item('open-ro'), item('open-window'),
      { label: 'Open Recent', submenu: recents.length ? [...recents, sep, { id: 'recent-clear', label: 'Clear Menu' }] : [{ label: 'No recent databases', enabled: false }] },
      item('sample'), sep,
      item('new-query'), item('open-sql'), sep,
      item('save'), item('save-as'), item('save-copy'), sep,
      item('import'), item('import-sql'), item('export'), item('dump'), sep,
      item('move-window'), sep,
      item('close-tab'), item('close-db'),
      ...(isMac ? [] : [sep, { ...item('settings'), key: item('settings').key === ',' ? undefined : item('settings').key }]),
    ] },
    { role: 'edit', items: [sep, item('find')] } as TinyMenu,
    { title: 'Database', items: [
      item('new-table'), item('new-index'), sep, item('refresh'), item('info'), item('diagram'), item('history'),
    ] },
    { title: 'Query', items: [...(ai.status === 'unsupported' ? [] : [item('ask-ai'), sep]), item('format'), item('add-row')] },
    { title: 'View', items: [
      item('palette'), item('sidebar'), sep,
      item('zoom-in'), item('zoom-out'), item('zoom-reset'),
      { label: 'Density', submenu: DENSITY_OPTIONS.map((o) => ({ ...item('density-' + o.value), checked: prefs.density === o.value })) },
      { label: 'Theme', submenu: (['system', 'light', 'dark'] as const).map((p) => ({ ...item('theme-' + p), checked: theme === p })) },
    ] },
    { role: 'help', items: [item('guide'), sep, item('shortcuts'), item('sqlite-docs'), sep, { id: 'check-updates', label: 'Check for Updates…' }] } as TinyMenu,
  ]
}
