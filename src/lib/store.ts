// App-wide state: the open database, its schema, the workspace tabs, and the
// actions every part of the UI shares (menus, palette, sidebar, shortcuts).
import { computed, reactive, watch } from 'vue'
import { confirmModal, toast } from '@octans/ui'
import type { DbState, Filter, Schema, TableInfo } from '../shared/types'
import { api, errText } from './api'
import { focusWindow, isMainWindow, openWindow } from './windows'

export type TabKind = 'table' | 'query' | 'info' | 'diagram'

export interface Tab {
  id: string
  kind: TabKind
  title: string
  /** table tabs */
  table?: string
  view?: 'data' | 'structure'
  /** filters a table tab opens with (Follow foreign key, "show rows where …") */
  initialFilters?: Filter[]
  /** query tabs */
  sql?: string
  file?: string
  /** staged, unsaved row edits in a table tab */
  dirty?: number
  /** a pinned tab stays put; an unpinned table tab is replaced by the next one opened from the sidebar */
  pinned?: boolean
}

/** What a mounted tab can do for the menus and the save bar. */
export interface TabHandle {
  save?: () => Promise<void> | void
  discard?: () => void
  refresh?: () => Promise<void> | void
  exportData?: () => void
  addRow?: () => void
  focusFilter?: () => void
  run?: (all: boolean) => void
  format?: () => void
  saveFile?: (as: boolean) => void
  openFile?: () => void
  /** query tabs: open the Ask AI bar */
  ask?: () => void
  /** what the screenshot tour (lib/tour.ts) drives directly */
  tour?: Record<string, (...args: any[]) => unknown>
}

export interface Recent {
  path: string
  name: string
  opened: number
}

/** A database with a tab in the title bar. Only the active one has a connection. */
export interface OpenDb {
  path: string
  name: string
  readOnly: boolean
}

export const state = reactive({
  db: null as DbState | null,
  counts: {} as Record<string, number | null>,
  tabs: [] as Tab[],
  active: '' as string,
  recents: [] as Recent[],
  /** the title bar's database tabs; state.db is the one that's connected */
  open: [] as OpenDb[],
  sidebar: true,
  inTransaction: false,
  busy: false,
  /** bumps whenever data may have changed under open tabs */
  dataVersion: 0,
  paletteOpen: false,
  modal: null as null | { kind: string; props?: Record<string, unknown> },
})

export const handles = new Map<string, TabHandle>()

export const activeTab = computed(() => state.tabs.find((t) => t.id === state.active) ?? null)
export const schema = computed<Schema>(() => state.db?.schema ?? { tables: [], objects: [] })
export const tables = computed(() => schema.value.tables)

export function tableByName(name: string): TableInfo | undefined {
  return schema.value.tables.find((t) => t.name === name)
}

let seq = 0
const newId = () => `t${Date.now().toString(36)}${(seq++).toString(36)}`

// ── recents & per-database session ─────────────────────────────────────────

export async function loadRecents() {
  const r = (await tiny.store.get('recents')) as Recent[] | null
  state.recents = Array.isArray(r) ? r : []
}

async function rememberRecent(db: DbState) {
  state.recents = [{ path: db.path, name: db.name, opened: Date.now() }, ...state.recents.filter((r) => r.path !== db.path)].slice(0, 12)
  await tiny.store.set('recents', state.recents)
  void syncRecentMenu()
}

export async function forgetRecent(path: string) {
  state.recents = state.recents.filter((r) => r.path !== path)
  await tiny.store.set('recents', state.recents)
  void syncRecentMenu()
}

let recentMenuHook: (() => Promise<void>) | null = null
export function onRecentsChanged(fn: () => Promise<void>) { recentMenuHook = fn }
async function syncRecentMenu() { await recentMenuHook?.() }

interface SavedSession {
  tabs: Pick<Tab, 'kind' | 'title' | 'table' | 'view' | 'sql' | 'file' | 'pinned'>[]
  active: number
}

let sessionTimer: ReturnType<typeof setTimeout> | undefined
function writeSession(path: string) {
  const s: SavedSession = {
    tabs: state.tabs.map(({ kind, title, table, view, sql, file, pinned }) => ({ kind, title, table, view, sql, file, pinned })),
    active: state.tabs.findIndex((t) => t.id === state.active),
  }
  return tiny.store.set('session:' + path, s)
}
function saveSession() {
  if (!state.db) return
  const path = state.db.path
  clearTimeout(sessionTimer)
  sessionTimer = setTimeout(() => void writeSession(path), 400)
}
/** Save the current database's tabs now, before switching away from it. */
async function flushSession() {
  clearTimeout(sessionTimer)
  if (state.db) await writeSession(state.db.path)
}

// ── the title bar's open databases ─────────────────────────────────────────

export async function loadOpenDbs(): Promise<OpenDb | null> {
  const v = (await tiny.store.get('openDbs')) as { list?: OpenDb[]; active?: string } | null
  state.open = Array.isArray(v?.list) ? v.list : []
  return state.open.find((d) => d.path === v?.active) ?? state.open[0] ?? null
}
function saveOpenDbs() {
  if (!isMainWindow) return // other windows' tabs last as long as the window
  void tiny.store.set('openDbs', { list: state.open, active: state.db?.path ?? null })
}
function addOpenDb(db: DbState) {
  const entry = { path: db.path, name: db.name, readOnly: db.readOnly }
  const i = state.open.findIndex((d) => d.path === db.path)
  if (i >= 0) state.open[i] = entry
  else {
    const at = state.open.findIndex((d) => d.path === state.db?.path)
    state.open.splice(at < 0 ? state.open.length : at + 1, 0, entry)
  }
}
export function moveOpenDb(from: number, to: number) {
  const [d] = state.open.splice(from, 1)
  state.open.splice(to, 0, d)
  saveOpenDbs()
}
watch(() => [state.tabs.map((t) => [t.kind, t.title, t.table, t.view, t.sql, t.pinned]), state.active], saveSession, { deep: true })

async function restoreSession(db: DbState) {
  const s = (await tiny.store.get('session:' + db.path)) as SavedSession | null
  const names = new Set(db.schema.tables.map((t) => t.name))
  const tabs: Tab[] = (s?.tabs ?? [])
    .filter((t) => t.kind !== 'table' || (t.table && names.has(t.table)))
    .map((t) => ({ ...t, id: newId() }))
  state.tabs = tabs
  state.active = tabs[Math.max(0, s?.active ?? 0)]?.id ?? ''
  if (!tabs.length) {
    const first = db.schema.tables.find((t) => t.type !== 'view') ?? db.schema.tables[0]
    if (first) openTable(first.name)
    else openQuery()
  }
}

// ── opening and closing databases ──────────────────────────────────────────

/** Ask before throwing away staged edits. True = go ahead. */
export async function confirmLoseEdits(tabs = state.tabs): Promise<boolean> {
  const n = tabs.reduce((s, t) => s + (t.dirty ?? 0), 0)
  if (!n) return true
  return !!(await confirmModal({
    title: 'Discard unsaved changes?',
    content: `${n} staged change${n === 1 ? '' : 's'} will be lost.`,
    primaryActionLabel: 'Discard',
    primaryActionType: 'destructive',
  }))
}

/** Before the connection goes away: staged edits and an open transaction would be lost. */
async function confirmLeave(): Promise<boolean> {
  if (!(await confirmLoseEdits())) return false
  if (!state.inTransaction) return true
  return !!(await confirmModal({
    title: 'Roll back the open transaction?',
    content: 'A transaction you started in the SQL editor is still open. Leaving this database rolls it back.',
    primaryActionLabel: 'Roll back',
    primaryActionType: 'destructive',
  }))
}

async function adopt(db: DbState, restore = true) {
  handles.clear()
  addOpenDb(db)
  state.db = db
  saveOpenDbs()
  state.counts = {}
  state.inTransaction = false
  state.dataVersion++
  void tiny.win.setTitle(db.name + (db.readOnly ? ' — read-only' : ''))
  await rememberRecent(db)
  if (restore) await restoreSession(db)
  void refreshCounts()
}

export async function openPath(path: string, readOnly = false, opts: { asked?: boolean } = {}) {
  if (state.db?.path === path && state.db.readOnly === readOnly) return
  // Already open in another window: go there instead of opening it twice.
  const owner = await api.owner(path).catch(() => null)
  if (owner) {
    if (!opts.asked) await focusWindow(owner)
    return
  }
  if (!opts.asked && !(await confirmLeave())) return
  if (!opts.asked) await flushSession()
  try {
    state.busy = true
    const db = await api.open(path, readOnly)
    await adopt(db)
  } catch (e) {
    toast({ title: 'Could not open database', content: errText(e), tone: 'error' })
    if (/no such file|ENOENT|not found/i.test(errText(e))) {
      void forgetRecent(path)
      state.open = state.open.filter((d) => d.path !== path)
      saveOpenDbs()
    }
  } finally {
    state.busy = false
  }
}

export async function pickAndOpen(readOnly = false) {
  const path = await tiny.dialog.openFile({ types: ['db', 'sqlite', 'sqlite3', 'db3', 's3db', 'sl3'] })
  if (path) await openPath(path, readOnly)
}

/** Open any file the user picks, whatever its extension. */
export async function pickAnyAndOpen() {
  const path = await tiny.dialog.openFile()
  if (path) await openPath(path)
}

export async function createDatabase() {
  if (!(await confirmLeave())) return
  await flushSession()
  const path = await tiny.dialog.saveFile({ types: ['db', 'sqlite'], name: 'Untitled.db' })
  if (!path) return
  try {
    const db = await api.create(path)
    await adopt(db, false)
    state.tabs = []
    openQuery('-- A new, empty database. Create your first table:\nCREATE TABLE notes (\n  id INTEGER PRIMARY KEY,\n  title TEXT NOT NULL,\n  body TEXT,\n  created TEXT DEFAULT CURRENT_TIMESTAMP\n);\n')
  } catch (e) {
    toast({ title: 'Could not create database', content: errText(e), tone: 'error' })
  }
}

/** A fresh copy of the sample database, built by the backend, opened. */
export async function openSample() {
  if (!(await confirmLeave())) return
  await flushSession()
  try {
    state.busy = true
    const db = await api.createSample()
    await adopt(db)
  } catch (e) {
    toast({ title: 'Could not create the sample', content: errText(e), tone: 'error' })
  } finally {
    state.busy = false
  }
}

/**
 * Close one database tab (the connected one by default). Closing on purpose
 * means done with its tabs, so they're forgotten; the next open starts
 * fresh. The neighbouring database tab, if any, becomes the connected one.
 */
export async function closeDatabase(path = state.db?.path, opts: { keepSession?: boolean } = {}): Promise<boolean> {
  if (!path) return false
  const i = state.open.findIndex((d) => d.path === path)
  if (path !== state.db?.path) {
    if (i >= 0) state.open.splice(i, 1)
    if (!opts.keepSession) void tiny.store.delete('session:' + path)
    saveOpenDbs()
    return true
  }
  if (!(await confirmLeave())) return false
  if (opts.keepSession) await flushSession()
  clearTimeout(sessionTimer)
  if (!opts.keepSession) void tiny.store.delete('session:' + path)
  if (i >= 0) state.open.splice(i, 1)
  const next = state.open[i] ?? state.open[i - 1]
  for (const t of state.tabs) t.dirty = 0 // already agreed to lose them
  if (next) {
    await openPath(next.path, next.readOnly, { asked: true })
    if (state.db?.path === next.path) return true
  }
  await api.close()
  handles.clear()
  state.db = null
  state.tabs = []
  state.active = ''
  state.counts = {}
  saveOpenDbs()
  void tiny.win.setTitle('SQLittle')
  return true
}

/** Hand a database tab to a new window of its own, tabs and all. */
export async function moveToNewWindow(path: string) {
  const d = state.open.find((x) => x.path === path)
  if (!d) return
  if (!(await closeDatabase(path, { keepSession: true }))) return
  await openWindow({ path: d.path, readOnly: d.readOnly })
}

export async function pickAndOpenInNewWindow() {
  const path = await tiny.dialog.openFile({ types: ['db', 'sqlite', 'sqlite3', 'db3', 's3db', 'sl3'] })
  if (!path) return
  const owner = await api.owner(path).catch(() => null)
  if (owner) await focusWindow(owner)
  else if (path === state.db?.path) await moveToNewWindow(path)
  else await openWindow({ path })
}

/** Close every database tab but this one. */
export async function closeOtherDatabases(keep: string) {
  for (const d of state.open.filter((x) => x.path !== keep && x.path !== state.db?.path)) await closeDatabase(d.path)
  if (state.db && state.db.path !== keep) await closeDatabase()
}

/** Re-read the schema after DDL; drops tabs whose table is gone. */
export async function refreshSchema() {
  const db = await api.state()
  if (!db) return
  state.db = db
  const names = new Set(db.schema.tables.map((t) => t.name))
  for (const t of [...state.tabs]) if (t.kind === 'table' && t.table && !names.has(t.table)) closeTab(t.id, true)
  void refreshCounts()
}

export async function refreshCounts() {
  try { state.counts = await api.counts() } catch { /* closed meanwhile */ }
}

/** Data changed outside a tab's own save (a query, an import): tabs reload. */
export function dataChanged() {
  state.dataVersion++
  void refreshCounts()
}

// ── tabs ───────────────────────────────────────────────────────────────────

export function openTable(name: string, opts: { view?: 'data' | 'structure'; filters?: Filter[]; pin?: boolean } = {}) {
  const existing = state.tabs.find((t) => t.kind === 'table' && t.table === name && !opts.filters)
  if (existing) {
    if (opts.view) existing.view = opts.view
    if (opts.pin) existing.pinned = true
    state.active = existing.id
    return existing
  }
  const tab: Tab = {
    id: newId(), kind: 'table', title: name, table: name, view: opts.view ?? 'data',
    initialFilters: opts.filters, pinned: !!opts.pin,
  }
  // Like a preview tab: a sidebar click replaces the last unpinned, clean table tab.
  const preview = state.tabs.findIndex((t) => t.kind === 'table' && !t.pinned && !t.dirty)
  if (preview >= 0 && !opts.pin) {
    handles.delete(state.tabs[preview].id)
    state.tabs.splice(preview, 1, tab)
  } else {
    const at = state.tabs.findIndex((t) => t.id === state.active)
    state.tabs.splice(at < 0 ? state.tabs.length : at + 1, 0, tab)
  }
  state.active = tab.id
  return tab
}

export function openQuery(sql = '', title?: string, file?: string) {
  const n = state.tabs.filter((t) => t.kind === 'query').length + 1
  const tab: Tab = { id: newId(), kind: 'query', title: title ?? `Query ${n}`, sql, file, pinned: true }
  state.tabs.push(tab)
  state.active = tab.id
  return tab
}

export function openSingleton(kind: 'info' | 'diagram') {
  const existing = state.tabs.find((t) => t.kind === kind)
  if (existing) { state.active = existing.id; return existing }
  const tab: Tab = { id: newId(), kind, title: kind === 'info' ? 'Database' : 'Diagram', pinned: true }
  state.tabs.push(tab)
  state.active = tab.id
  return tab
}

export async function closeTab(id: string, force = false) {
  const i = state.tabs.findIndex((t) => t.id === id)
  if (i < 0) return
  if (!force && !(await confirmLoseEdits([state.tabs[i]]))) return
  state.tabs.splice(i, 1)
  handles.delete(id)
  if (state.active === id) state.active = (state.tabs[i] ?? state.tabs[i - 1])?.id ?? ''
}

export function cycleTab(dir: 1 | -1) {
  const n = state.tabs.length
  if (!n) return
  const i = state.tabs.findIndex((t) => t.id === state.active)
  state.active = state.tabs[(i + dir + n) % n].id
}

export function moveTab(from: number, to: number) {
  const [t] = state.tabs.splice(from, 1)
  state.tabs.splice(to, 0, t)
}

export function activeHandle(): TabHandle | undefined {
  return handles.get(state.active)
}

export function openModal(kind: string, props?: Record<string, unknown>) {
  state.modal = { kind, props }
}
