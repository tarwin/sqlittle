<script setup lang="ts">
// One table (or view): its rows in a paged grid with filters and sorting,
// and edits staged until Save — inserted, changed and deleted rows show in
// colour, ⌘Z steps back through them, and Save writes them all in one
// transaction (or none of them, if any fails).
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import { Badge, Button, Icon, SegmentedControl, Splitter, TextField, toast, confirmModal, promptModal } from '@octans/ui'
import type { Change, CellValue, Filter, RowKey, Sort, WriteValue } from '../shared/types'
import { api, errText } from '../lib/api'
import { handles, openModal, openQuery, openTable, refreshCounts, state, tableByName, type Tab } from '../lib/store'
import { showContextMenu, type MenuItem } from '../lib/contextMenu'
import {
  display, fullText, parseClipboardGrid, parseTyped, rowsToText, sameValue, niceIdent, filterSql, fmtMs, type AnyValue, type CopyFormat,
} from '../lib/values'
import DataGrid, { type GridColumn, type GridSelection } from './DataGrid.vue'
import FilterBar from './FilterBar.vue'
import CellInspector from './CellInspector.vue'
import StructureView from './StructureView.vue'

const props = defineProps<{ tab: Tab }>()

const PAGE = 200
const info = computed(() => tableByName(props.tab.table!))
const isView = computed(() => info.value?.type === 'view')
const editable = computed(() => !!info.value && !isView.value && !state.db?.readOnly &&
  (!!info.value.rowidName || info.value.columns.some((c) => c.pk > 0)))
const readOnlyReason = computed(() => {
  if (state.db?.readOnly) return 'The database is open read-only'
  if (isView.value) return 'Views are read-only'
  if (!editable.value) return 'This table has neither a rowid nor a primary key, so rows can’t be told apart'
  return ''
})

// ── query state ────────────────────────────────────────────────────────────

const sort = ref<Sort[]>([])
const filters = ref<Filter[]>(props.tab.initialFilters ? [...props.tab.initialFilters] : [])
const where = ref('')
const search = ref('')
const showFilters = ref(filters.value.length > 0)
const appliedKey = ref('') // what the loaded pages were fetched with

const columnsInfo = computed(() => (info.value?.columns ?? []).filter((c) => c.hidden !== 1))
const columns = computed<GridColumn[]>(() => {
  const fks = info.value?.fks ?? []
  return columnsInfo.value.map((c) => {
    const fk = fks.find((f) => f.from.length === 1 && f.from[0] === c.name)
    return {
      name: c.name, type: c.type, pk: c.pk > 0, notnull: c.notnull,
      fk: fk ? { table: fk.table, column: fk.to[0] || 'rowid' } : undefined,
      readonly: c.hidden >= 2, // generated columns
    }
  })
})

// ── loaded pages ───────────────────────────────────────────────────────────

const pages = shallowRef(new Map<number, { rows: CellValue[][]; keys: (RowKey | null)[] }>())
const loadingPages = new Set<number>()
const total = ref<number | null>(null)
const lastMs = ref(0)
const loading = ref(false)
const error = ref<string | null>(null)
let generation = 0

function requestBase() {
  return {
    table: props.tab.table!,
    sort: sort.value,
    filters: filters.value.filter((f) => f.column),
    where: where.value,
    search: search.value,
  }
}

async function loadPage(p: number, withCount = false) {
  if (loadingPages.has(p)) return
  loadingPages.add(p)
  const gen = generation
  try {
    const r = await api.rows({ ...requestBase(), limit: PAGE, offset: p * PAGE, withCount })
    if (gen !== generation) return
    const next = new Map(pages.value)
    next.set(p, { rows: r.rows, keys: r.keys })
    pages.value = next
    if (r.total !== undefined) total.value = r.total
    lastMs.value = r.ms
    error.value = null
  } catch (e) {
    if (gen === generation) { error.value = errText(e); if (withCount) total.value = 0 }
  } finally {
    loadingPages.delete(p)
  }
}

async function reload(keepScroll = false) {
  generation++
  loadingPages.clear()
  pages.value = new Map()
  loading.value = true
  appliedKey.value = JSON.stringify(requestBase())
  await loadPage(0, true)
  loading.value = false
  if (!keepScroll) grid.value?.scrollToTop()
}

function onNeed(from: number, to: number) {
  const off = pending.inserts.length
  const a = Math.max(0, from - off), b = to - off
  if (b < 0) return
  for (let p = Math.floor(a / PAGE); p <= Math.floor(b / PAGE); p++) if (!pages.value.has(p)) void loadPage(p)
}

function serverRow(i: number) {
  const pg = pages.value.get(Math.floor(i / PAGE))
  if (!pg) return undefined
  return { row: pg.rows[i % PAGE], key: pg.keys[i % PAGE] }
}

// ── staged edits ───────────────────────────────────────────────────────────

interface Insert { id: number; values: Record<string, WriteValue> }
const pending = reactive({
  updates: new Map<string, { key: RowKey; values: Record<string, WriteValue> }>(),
  inserts: [] as Insert[],
  deletes: new Map<string, RowKey>(),
})
let insertSeq = 1
const keyStr = (k: RowKey) => JSON.stringify(k)

const dirtyCount = computed(() => {
  let n = pending.inserts.length + pending.deletes.size
  for (const u of pending.updates.values()) n += Object.keys(u.values).length
  return n
})
watch(dirtyCount, (n) => { props.tab.dirty = n; if (n) props.tab.pinned = true }, { immediate: true })

type Snapshot = string
const undoStack: Snapshot[] = []
const redoStack: Snapshot[] = []
function snapshot(): Snapshot {
  return JSON.stringify({ u: [...pending.updates.entries()], i: pending.inserts, d: [...pending.deletes.entries()] })
}
function restore(s: Snapshot) {
  const o = JSON.parse(s)
  pending.updates = new Map(o.u)
  pending.inserts = o.i
  pending.deletes = new Map(o.d)
}
function checkpoint() {
  undoStack.push(snapshot())
  if (undoStack.length > 200) undoStack.shift()
  redoStack.length = 0
}
function undo() { if (undoStack.length) { redoStack.push(snapshot()); restore(undoStack.pop()!) } }
function redo() { if (redoStack.length) { undoStack.push(snapshot()); restore(redoStack.pop()!) } }

const rowCount = computed(() => pending.inserts.length + (total.value ?? 0))

/** What the grid shows for row i: inserts first, then server rows with edits laid over. */
function getRow(i: number): AnyValue[] | undefined {
  const ins = pending.inserts[i]
  if (ins) {
    return columnsInfo.value.map((c) => {
      if (c.name in ins.values) return ins.values[c.name]
      if (c.pk > 0 && /INT/i.test(c.type) && columnsInfo.value.filter((x) => x.pk > 0).length === 1) return { $sql: 'auto' }
      if (c.dflt !== null) return { $sql: 'default ' + c.dflt }
      return null
    })
  }
  const s = serverRow(i - pending.inserts.length)
  if (!s) return undefined
  const upd = s.key ? pending.updates.get(keyStr(s.key)) : undefined
  if (!upd) return s.row
  return columnsInfo.value.map((c, j) => (c.name in upd.values ? upd.values[c.name] : s.row[j]))
}

function rowClass(i: number) {
  if (i < pending.inserts.length) return 'inserted'
  const s = serverRow(i - pending.inserts.length)
  if (s?.key && pending.deletes.has(keyStr(s.key))) return 'deleted'
  return undefined
}

function cellClass(i: number, c: number) {
  if (i < pending.inserts.length) return undefined
  const s = serverRow(i - pending.inserts.length)
  if (!s?.key) return undefined
  const u = pending.updates.get(keyStr(s.key))
  return u && columnsInfo.value[c].name in u.values ? 'edited' : undefined
}

/** Stage one cell's new value (no checkpoint — callers take one per user action). */
function stageCell(i: number, c: number, value: WriteValue) {
  const col = columnsInfo.value[c]
  if (!col || col.hidden >= 2) return
  const ins = pending.inserts[i]
  if (ins) { ins.values = { ...ins.values, [col.name]: value }; return }
  const s = serverRow(i - pending.inserts.length)
  if (!s?.key) return
  const k = keyStr(s.key)
  if (pending.deletes.has(k)) return
  const orig = s.row[c]
  const u = pending.updates.get(k) ?? { key: s.key, values: {} }
  const values = { ...u.values }
  if (sameValue(orig, value)) delete values[col.name]
  else values[col.name] = value
  if (Object.keys(values).length) pending.updates.set(k, { key: s.key, values })
  else pending.updates.delete(k)
}

function onEdit(i: number, c: number, text: string) {
  const before = getRow(i)?.[c]
  const value = parseTyped(text, columnsInfo.value[c])
  if (sameValue(before, value) || (before && typeof before === 'object' && '$trunc' in before && before.text === text)) return
  checkpoint()
  stageCell(i, c, value)
}

function setCells(value: WriteValue) {
  if (!editable.value || !grid.value) return
  const g = grid.value.range
  checkpoint()
  for (let r = g.top; r <= g.bottom; r++) for (let c = g.left; c <= g.right; c++) stageCell(r, c, value)
}

function onPaste(r0: number, c0: number, text: string) {
  if (!editable.value) return
  const cells = parseClipboardGrid(text)
  const g = grid.value?.range
  // one value pasted over a selection fills it
  const fill = cells.length === 1 && cells[0].length === 1 && g && (g.bottom > g.top || g.right > g.left)
  checkpoint()
  if (fill) {
    for (let r = g!.top; r <= g!.bottom; r++) for (let c = g!.left; c <= g!.right; c++) {
      stageCell(r, c, parseTyped(cells[0][0], columnsInfo.value[c]))
    }
    return
  }
  // more rows than there are below? add them as new rows
  const room = rowCount.value - r0
  for (let k = room; k < cells.length; k++) pending.inserts.push({ id: insertSeq++, values: {} })
  cells.forEach((row, dr) => row.forEach((t, dc) => {
    const c = c0 + dc
    if (c < columnsInfo.value.length) stageCell(r0 + dr, c, t === 'NULL' ? null : parseTyped(t, columnsInfo.value[c]))
  }))
}

function addRow() {
  if (!editable.value) return
  checkpoint()
  pending.inserts.unshift({ id: insertSeq++, values: {} })
  nextTick(() => {
    const first = columnsInfo.value.findIndex((c) => !(c.pk > 0 && /INT/i.test(c.type)))
    grid.value?.setSel(0, Math.max(0, first))
    grid.value?.scrollIntoView(0, Math.max(0, first))
    grid.value?.focus()
  })
}

function selectedRowIndexes(): number[] {
  const g = grid.value?.range
  if (!g) return []
  return Array.from({ length: g.bottom - g.top + 1 }, (_, k) => g.top + k)
}

function deleteRows(rows = selectedRowIndexes()) {
  if (!editable.value || !rows.length) return
  checkpoint()
  const insertIds = new Set<number>()
  const keys: RowKey[] = []
  for (const i of rows) {
    if (i < pending.inserts.length) insertIds.add(pending.inserts[i].id)
    else { const s = serverRow(i - pending.inserts.length); if (s?.key) keys.push(s.key) }
  }
  const allDeleted = keys.length > 0 && keys.every((k) => pending.deletes.has(keyStr(k)))
  for (const k of keys) {
    if (allDeleted) pending.deletes.delete(keyStr(k))
    else { pending.deletes.set(keyStr(k), k); pending.updates.delete(keyStr(k)) }
  }
  pending.inserts = pending.inserts.filter((x) => !insertIds.has(x.id))
}

function duplicateRows(rows = selectedRowIndexes()) {
  if (!editable.value) return
  checkpoint()
  const t = info.value!
  const autoPk = columnsInfo.value.filter((c) => c.pk > 0).length === 1 ? columnsInfo.value.find((c) => c.pk > 0 && /INT/i.test(c.type)) : undefined
  const fresh: Insert[] = []
  for (const i of rows) {
    const row = getRow(i)
    if (!row) continue
    const s = i >= pending.inserts.length ? serverRow(i - pending.inserts.length) : undefined
    const values: Record<string, WriteValue> = {}
    columnsInfo.value.forEach((c, j) => {
      if (c === autoPk || c.hidden >= 2) return
      const v = row[j]
      if (v && typeof v === 'object' && ('$trunc' in v || '$blob' in v)) {
        // the grid has only a preview: copy the stored value in SQL instead
        if (s?.key && 'rowid' in s.key && t.rowidName) {
          values[c.name] = { $sql: `SELECT ${niceIdent(c.name)} FROM ${niceIdent(t.name)} WHERE ${t.rowidName} = ${typeof s.key.rowid === 'string' ? s.key.rowid : Number(s.key.rowid)}` }
        }
        return
      }
      if (v && typeof v === 'object' && '$sql' in v && /^(auto|default )/.test(v.$sql)) return
      values[c.name] = v as WriteValue
    })
    fresh.push({ id: insertSeq++, values })
  }
  pending.inserts = [...fresh, ...pending.inserts]
}

function discard() {
  if (!dirtyCount.value) return
  checkpoint()
  pending.updates = new Map()
  pending.inserts = []
  pending.deletes = new Map()
}

const saving = ref(false)
async function save() {
  if (!dirtyCount.value || saving.value) return
  const changes: Change[] = []
  for (const u of pending.updates.values()) changes.push({ op: 'update', key: u.key, values: u.values })
  for (const ins of [...pending.inserts].reverse()) changes.push({ op: 'insert', values: ins.values })
  for (const k of pending.deletes.values()) changes.push({ op: 'delete', key: k })
  saving.value = true
  try {
    const r = await api.apply(props.tab.table!, changes)
    pending.updates = new Map(); pending.inserts = []; pending.deletes = new Map()
    undoStack.length = 0; redoStack.length = 0
    toast({ title: `Saved ${r.applied} change${r.applied === 1 ? '' : 's'}`, content: `${props.tab.table} · ${fmtMs(r.ms)}`, tone: 'success', duration: 2500 })
    await reload(true)
    void refreshCounts()
  } catch (e) {
    toast({ title: 'Nothing was saved', content: errText(e), tone: 'error', duration: 8000 })
  } finally {
    saving.value = false
  }
}

// ── selection, inspector, menus ────────────────────────────────────────────

const grid = ref<InstanceType<typeof DataGrid> | null>(null)
const selection = ref<GridSelection>({ r0: 0, c0: 0, r1: 0, c1: 0, rows: false })
const showInspector = ref(false)

const focusCell = computed(() => {
  const r = selection.value.r1, c = selection.value.c1
  const col = columnsInfo.value[c]
  if (!col || r >= rowCount.value) return null
  const value = getRow(r)?.[c]
  const s = r >= pending.inserts.length ? serverRow(r - pending.inserts.length) : undefined
  return { r, c, col, value, key: s?.key ?? null }
})

const inspectorLoad = computed(() => {
  const f = focusCell.value
  if (!f?.key) return null
  const key = f.key, name = f.col.name
  return () => api.cell(props.tab.table!, key, name)
})

function onActivate(_r: number, _c: number) {
  showInspector.value = true
}

async function startEdit(r: number, c: number): Promise<string | null> {
  const v = getRow(r)?.[c]
  if (v === undefined) return null
  if (v && typeof v === 'object') {
    if ('$blob' in v || '$b64' in v || '$file' in v) return null // blobs edit in the inspector
    if ('$trunc' in v) {
      const s = serverRow(r - pending.inserts.length)
      if (!s?.key) return null
      const full = await api.cell(props.tab.table!, s.key, columnsInfo.value[c].name)
      return full.kind === 'text' ? full.text : null
    }
    if ('$sql' in v) return /^(auto|default )/.test(v.$sql) ? '' : v.$sql
  }
  return fullText(v, '')
}

function onSort(column: string, additive: boolean) {
  const cur = sort.value.find((s) => s.column === column)
  let next: Sort[]
  if (!cur) next = additive ? [...sort.value, { column, desc: false }] : [{ column, desc: false }]
  else if (!cur.desc) next = sort.value.map((s) => (s.column === column ? { column, desc: true } : s))
  else next = sort.value.filter((s) => s.column !== column)
  if (!additive && cur) next = next.filter((s) => s.column === column)
  sort.value = next
  void reload()
}

function copyAs(format: CopyFormat, header = false) {
  const g = grid.value
  if (!g) return
  const r = g.range
  const cols = columnsInfo.value.slice(r.left, r.right + 1).map((c) => c.name)
  const text = rowsToText(format, cols, g.selectedValues(), { header, table: props.tab.table })
  void tiny.clipboard.write({ text })
}

function filterBy(op: Filter['op'], c: number, v: AnyValue | undefined) {
  const col = columnsInfo.value[c].name
  const isNull = v === null || v === undefined
  filters.value = [...filters.value, isNull ? { column: col, op: op === '!=' ? 'not null' : 'null' } : { column: col, op, value: fullText(v) }]
  showFilters.value = true
  void reload()
}

function follow(r: number, c: number) {
  const col = columns.value[c]
  const v = getRow(r)?.[c]
  if (!col.fk || v === null || v === undefined) return
  openTable(col.fk.table, { filters: [{ column: col.fk.column, op: '=', value: fullText(v) }] })
}

/** Rows that reference this row, from other tables' foreign keys. */
function referencing(r: number): MenuItem[] {
  const row = getRow(r)
  if (!row) return []
  const out: MenuItem[] = []
  for (const t of state.db?.schema.tables ?? []) {
    for (const fk of t.fks) {
      if (fk.table !== props.tab.table || fk.from.length !== 1) continue
      const target = fk.to[0] || columnsInfo.value.find((c) => c.pk > 0)?.name
      const idx = columnsInfo.value.findIndex((c) => c.name === target)
      if (idx < 0 || row[idx] === null) continue
      out.push({
        label: `${t.name}.${fk.from[0]} = ${display(row[idx])}`, icon: 'mdi:table-arrow-left',
        onAction: () => openTable(t.name, { filters: [{ column: fk.from[0], op: '=', value: fullText(row[idx]) }] }),
      })
    }
  }
  return out
}

function onContext(e: MouseEvent, r: number, c: number) {
  const ed = editable.value
  const v = c >= 0 ? getRow(r)?.[c] : undefined
  const col = c >= 0 ? columnsInfo.value[c] : null
  const nRows = selectedRowIndexes().length
  const refs = referencing(r)
  showContextMenu(e, [
    { items: [
      { label: 'Copy', icon: 'mdi:content-copy', onAction: () => copyAs('tsv') },
      { label: 'Copy with Headers', onAction: () => copyAs('tsv', true) },
      { label: 'Copy as', icon: 'mdi:code-braces', items: [
        { label: 'CSV', onAction: () => copyAs('csv', true) },
        { label: 'JSON', onAction: () => copyAs('json') },
        { label: 'SQL INSERT', onAction: () => copyAs('sql') },
        { label: 'Markdown', onAction: () => copyAs('markdown') },
        { label: 'SQL values', onAction: () => copyAs('values') },
      ] },
    ] },
    ed && col && { items: [
      { label: 'Edit', icon: 'mdi:pencil-outline', onAction: () => grid.value?.beginEdit(r, c) },
      { label: 'Set to', icon: 'mdi:form-textbox', items: [
        { label: 'NULL', disabled: col.notnull, onAction: () => setCells(null) },
        { label: 'Empty text', onAction: () => setCells('') },
        { label: 'CURRENT_TIMESTAMP', onAction: () => setCells({ $sql: 'CURRENT_TIMESTAMP' }) },
        { label: 'Unix time (now)', onAction: () => setCells({ $sql: "CAST(strftime('%s','now') AS INTEGER)" }) },
        { label: 'Random UUID', onAction: () => setCells({ $sql: "lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))" }) },
        { label: 'SQL expression…', onAction: () => void askExpression() },
      ] },
      { label: 'Load from File…', icon: 'mdi:file-upload-outline', onAction: () => void loadFile() },
    ] },
    col && { items: [
      { label: 'Inspect Value', icon: 'mdi:dock-right', onAction: () => { showInspector.value = true } },
      ...(columns.value[c].fk && v !== null ? [{ label: `Open ${columns.value[c].fk!.table} row`, icon: 'mdi:arrow-right-bold-circle-outline', onAction: () => follow(r, c) }] : []),
      ...(refs.length ? [{ label: 'Referenced by', icon: 'mdi:table-arrow-left', items: refs }] : []),
      { label: 'Filter', icon: 'mdi:filter-outline', items: [
        { label: `${col.name} = ${display(v).slice(0, 30)}`, onAction: () => filterBy('=', c, v) },
        { label: `${col.name} ≠ ${display(v).slice(0, 30)}`, onAction: () => filterBy('!=', c, v) },
        ...(typeof v === 'number' ? [
          { label: `${col.name} > ${v}`, onAction: () => filterBy('>', c, v) },
          { label: `${col.name} < ${v}`, onAction: () => filterBy('<', c, v) },
        ] : []),
      ] },
    ] },
    ed && { items: [
      { label: 'Add Row', icon: 'mdi:table-row-plus-after', onAction: addRow },
      { label: nRows > 1 ? `Duplicate ${nRows} Rows` : 'Duplicate Row', icon: 'mdi:content-duplicate', onAction: () => duplicateRows() },
      { label: nRows > 1 ? `Delete ${nRows} Rows` : 'Delete Row', icon: 'mdi:delete-outline', onAction: () => deleteRows() },
    ] },
  ])
}

function onHeaderContext(e: MouseEvent, c: number) {
  const col = columnsInfo.value[c]
  showContextMenu(e, [
    { items: [
      { label: 'Sort Ascending', icon: 'mdi:sort-ascending', onAction: () => { sort.value = [{ column: col.name, desc: false }]; void reload() } },
      { label: 'Sort Descending', icon: 'mdi:sort-descending', onAction: () => { sort.value = [{ column: col.name, desc: true }]; void reload() } },
      { label: 'Clear Sort', disabled: !sort.value.length, onAction: () => { sort.value = []; void reload() } },
    ] },
    { items: [
      { label: 'Filter on this Column…', icon: 'mdi:filter-plus-outline', onAction: () => {
        filters.value = [...filters.value, { column: col.name, op: 'contains', value: '' }]; showFilters.value = true
      } },
      { label: 'Fit Width', icon: 'mdi:arrow-expand-horizontal', onAction: () => grid.value?.autofit(c) },
      { label: 'Copy Name', icon: 'mdi:content-copy', onAction: () => void tiny.clipboard.write({ text: col.name }) },
      { label: 'Select Column', onAction: () => { grid.value?.setSel(0, c); grid.value?.setSel(rowCount.value - 1, c, true) } },
    ] },
    { items: [
      { label: 'Column Statistics', icon: 'mdi:chart-box-outline', onAction: () => openModal('stats', { table: props.tab.table, column: col.name }) },
      { label: 'Edit Structure', icon: 'mdi:table-cog', onAction: () => { props.tab.view = 'structure' } },
    ] },
  ])
}

async function askExpression() {
  const expr = await promptModal({ title: 'Set to an SQL expression', inputPlaceholder: "e.g. upper(name) or date('now')", primaryActionLabel: 'Stage' })
  if (expr) setCells({ $sql: String(expr) })
}

async function loadFile() {
  const path = await tiny.dialog.openFile()
  if (!path) return
  const size = await api.fileSize(path)
  if (size > 256 * 1024 * 1024 && !(await confirmModal({ title: 'Load a large file?', content: `This file is ${Math.round(size / 1048576)} MB.` }))) return
  setCells({ $file: path })
}

async function saveCellToFile() {
  const f = focusCell.value
  if (!f?.key) return
  const path = await tiny.dialog.saveFile({ name: `${props.tab.table}-${f.col.name}` })
  if (!path) return
  try { await api.saveCell(props.tab.table!, f.key, f.col.name, path); toast({ title: 'Saved', content: path, tone: 'success' }) }
  catch (e) { toast({ title: 'Could not save', content: errText(e), tone: 'error' }) }
}

function stageFromInspector(v: WriteValue) {
  const f = focusCell.value
  if (!f) return
  checkpoint()
  stageCell(f.r, f.c, v)
}

function onDeleteKey() {
  if (!editable.value) return
  if (grid.value?.selection.rows) deleteRows()
  else {
    const g = grid.value?.range
    if (!g) return
    // Delete on cells clears them to NULL where allowed
    checkpoint()
    for (let r = g.top; r <= g.bottom; r++) for (let c = g.left; c <= g.right; c++) {
      if (!columnsInfo.value[c].notnull) stageCell(r, c, null)
    }
  }
}

// ── column widths, remembered per table for the session ───────────────────

const widthStore = (globalThis as unknown as { __slWidths?: Map<string, Record<string, number>> }).__slWidths ??= new Map()
const widthKey = computed(() => `${state.db?.path}::${props.tab.table}`)
const widths = computed({
  get: () => widthStore.get(widthKey.value) ?? {},
  set: (w) => { widthStore.set(widthKey.value, w) },
})

// ── lifecycle ──────────────────────────────────────────────────────────────

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(search, () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => void reload(), 250) })
watch(() => state.dataVersion, () => void reload(true))
watch(() => info.value?.sql + JSON.stringify(info.value?.columns), (a, b) => { if (a !== b) void reload(true) })

const searchField = ref<HTMLElement | null>(null)

const filterCount = computed(() => filters.value.filter((f) => f.column).length + (where.value.trim() ? 1 : 0))
const stale = computed(() => appliedKey.value && appliedKey.value !== JSON.stringify(requestBase()))

async function exportData() {
  openModal('export', { table: props.tab.table, rows: { sort: sort.value, filters: filters.value, where: where.value, search: search.value }, filtered: filterCount.value > 0 || !!search.value })
}

watch(grid, (g) => g?.setStartEdit(startEdit))

onMounted(() => {
  grid.value?.setStartEdit(startEdit)
  void reload()
  handles.set(props.tab.id, {
    save, discard,
    refresh: () => reload(true),
    exportData,
    addRow,
    focusFilter: () => { (searchField.value?.querySelector('input') as HTMLInputElement | null)?.focus() },
    tour: {
      col: (name: string) => columnsInfo.value.findIndex((c) => c.name === name),
      select: (r: number, c: number, r2 = r, c2 = c) => { grid.value?.setSel(r, c); if (r2 !== r || c2 !== c) grid.value?.setSel(r2, c2, true) },
      edit: (r: number, c: number, text: string) => onEdit(r, c, text),
      deleteRow: (r: number) => deleteRows([r]),
      inspector: (on: boolean) => { showInspector.value = on },
      filter: (f: Filter[], w = '') => { filters.value = f; where.value = w; showFilters.value = true; void reload() },
    },
  })
})
onBeforeUnmount(() => handles.delete(props.tab.id))

const shownRange = computed(() => {
  const n = total.value
  if (n === null) return ''
  return `${n.toLocaleString()} row${n === 1 ? '' : 's'}` + (filterCount.value || search.value ? ' match' + (n === 1 ? 'es' : '') : '')
})

const viewOptions = [
  { value: 'data', label: 'Data', icon: 'mdi:table' },
  { value: 'structure', label: 'Structure', icon: 'mdi:table-cog' },
]

const statusSql = computed(() => {
  const t = info.value
  if (!t) return ''
  const parts = filters.value.filter((f) => f.column).map(filterSql).filter((x): x is string => !!x)
  const q = search.value.trim()
  if (q) {
    // the toolbar's search: any column containing it, as the backend does
    const cols = t.columns.filter((c) => c.hidden !== 1).map((c) => filterSql({ column: c.name, op: 'contains', value: q })!)
    if (cols.length) parts.push('(' + cols.join(' OR ') + ')')
  }
  if (where.value.trim()) parts.push('(' + where.value.trim() + ')')
  const ord = sort.value.map((s) => `${niceIdent(s.column)}${s.desc ? ' DESC' : ''}`)
  return `SELECT * FROM ${niceIdent(t.name)}${parts.length ? ' WHERE ' + parts.join(' AND ') : ''}${ord.length ? ' ORDER BY ' + ord.join(', ') : ''}`
})

function openInEditor() {
  openQuery(statusSql.value + ';\n', `${props.tab.table} query`)
}
</script>

<template>
  <div class="TableTab">
    <div class="sl-toolbar">
      <SegmentedControl v-model="tab.view" size="small" :options="viewOptions" />
      <template v-if="tab.view === 'data'">
        <div ref="searchField" class="Search">
          <TextField v-model="search" placeholder="Search all columns" />
        </div>
        <button class="sl-iconbtn" :class="{ 'is-on': showFilters }" title="Filters (⌘F)" @click="showFilters = !showFilters">
          <Icon icon="mdi:filter-variant" />
          <Badge v-if="filterCount" size="small" status="info">{{ filterCount }}</Badge>
        </button>
        <button class="sl-iconbtn" title="Reload (⌘R)" @click="reload(true)"><Icon icon="mdi:refresh" /></button>
        <span class="sl-sep" />
        <button class="sl-iconbtn" :disabled="!editable" title="Add row" @click="addRow"><Icon icon="mdi:table-row-plus-after" /></button>
        <button class="sl-iconbtn" :disabled="!editable" title="Delete selected rows (⌫)" @click="deleteRows()"><Icon icon="mdi:table-row-remove" /></button>
        <button class="sl-iconbtn" :disabled="!undoStack.length && !dirtyCount" title="Undo (⌘Z)" @click="undo"><Icon icon="mdi:undo" /></button>
        <span class="sl-sep" />
        <button class="sl-iconbtn" title="Open this view as SQL" @click="openInEditor"><Icon icon="mdi:code-tags" /></button>
        <button class="sl-iconbtn" title="Export…" @click="exportData"><Icon icon="mdi:export" /></button>
        <button class="sl-iconbtn" :class="{ 'is-on': showInspector }" title="Value inspector" @click="showInspector = !showInspector"><Icon icon="mdi:dock-right" /></button>
        <span class="spacer" />
        <span v-if="readOnlyReason" class="RO subdued" :title="readOnlyReason"><Icon icon="mdi:lock-outline" /> read-only</span>
        <span class="subdued Count tabular">{{ shownRange }}<template v-if="lastMs"> · {{ fmtMs(lastMs) }}</template></span>
      </template>
      <template v-else>
        <span class="spacer" />
      </template>
    </div>

    <template v-if="tab.view === 'data'">
      <FilterBar v-if="showFilters" v-model:filters="filters" v-model:where="where"
        :columns="columnsInfo.map((c) => c.name)" @apply="reload()" />
      <div v-if="stale && showFilters" class="Stale subdued">Press Apply or ↩ to filter.</div>
      <div v-if="error" class="Error mono">{{ error }}</div>
      <div v-if="dirtyCount" class="Pending">
        <Icon icon="mdi:pencil-circle-outline" />
        <span>{{ dirtyCount }} staged change{{ dirtyCount === 1 ? '' : 's' }}
          <span class="subdued">— {{ pending.inserts.length }} new · {{ [...pending.updates.values()].length }} edited · {{ pending.deletes.size }} deleted</span></span>
        <span class="spacer" />
        <Button size="small" type="plain" @click="discard">Discard</Button>
        <Button size="small" type="primary" :loading="saving" @click="save">Save <span class="sl-kbd onp">⌘S</span></Button>
      </div>

      <div class="Body">
        <Splitter v-if="showInspector" size="70%" :min="240" storage-key="sl-inspector" class="Split">
          <template #start>
            <DataGrid ref="grid" :columns="columns" :row-count="rowCount" :get-row="getRow" :row-class="rowClass"
              :cell-class="cellClass" :editable="editable" :sort="sort" :loading="loading" v-model:widths="widths"
              :empty-text="filterCount || search ? 'No rows match' : 'This table is empty'"
              @need="onNeed" @sort="onSort" @edit="onEdit" @select="selection = $event" @activate="onActivate"
              @contextmenu="onContext" @headercontext="onHeaderContext" @paste="onPaste" @delete-key="onDeleteKey"
              @follow="follow" @undo="undo" @redo="redo" />
          </template>
          <template #end>
            <CellInspector :column="focusCell?.col ?? null" :value="focusCell?.value" :load="inspectorLoad"
              :editable="editable && !(focusCell?.col.hidden ?? 0)" :position="focusCell ? `row ${focusCell.r + 1}` : ''"
              @stage="stageFromInspector" @save-file="saveCellToFile" @load-file="loadFile" @close="showInspector = false" />
          </template>
        </Splitter>
        <DataGrid v-else ref="grid" :columns="columns" :row-count="rowCount" :get-row="getRow" :row-class="rowClass"
          :cell-class="cellClass" :editable="editable" :sort="sort" :loading="loading" v-model:widths="widths"
          :empty-text="filterCount || search ? 'No rows match' : 'This table is empty'"
          @need="onNeed" @sort="onSort" @edit="onEdit" @select="selection = $event" @activate="onActivate"
          @contextmenu="onContext" @headercontext="onHeaderContext" @paste="onPaste" @delete-key="onDeleteKey"
          @follow="follow" @undo="undo" @redo="redo" />
      </div>
      <div class="Foot mono subdued ellipsis" :title="statusSql">{{ statusSql }}</div>
    </template>

    <StructureView v-else :table="tab.table!" />
  </div>
</template>

<style scoped>
.TableTab {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.Search {
  width: 220px;
}

.Search :deep(input) {
  height: 28px;
}

.Count {
  font-size: 12px;
  white-space: nowrap;
}

.RO {
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.Body {
  flex: 1;
  min-height: 0;
  position: relative;
}

.Split {
  height: 100%;
}

.Pending {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  font-size: 13px;
  background: var(--octans-warning-surface);
  border-bottom: 1px solid var(--octans-border);
}

.Pending .spacer {
  flex: 1;
}

.onp {
  color: inherit;
  border-color: currentColor;
  opacity: 0.75;
  margin-left: 4px;
}

.Error {
  padding: 8px 12px;
  font-size: 12px;
  color: var(--octans-text-error);
  background: var(--octans-error-surface);
  border-bottom: 1px solid var(--octans-border);
  white-space: pre-wrap;
}

.Stale {
  font-size: 12px;
  padding: 2px 12px;
}

.Foot {
  font-size: 11px;
  padding: 3px 10px;
  border-top: 1px solid var(--octans-border);
  background: var(--octans-surface);
}
</style>
