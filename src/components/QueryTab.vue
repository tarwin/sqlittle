<script setup lang="ts">
// The SQL editor: write, run (the statement under the cursor, the selection,
// or everything), and read results — one result tab per statement, with
// big result sets paged in as you scroll.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { Button, Icon, Select, Splitter, toast } from '@octans/ui'
import type { SQLNamespace } from '@codemirror/lang-sql'
import { format as formatSql } from 'sql-formatter'
import type { CellValue, StatementResult } from '../shared/types'
import { api, errText } from '../lib/api'
import { dataChanged, handles, openModal, refreshSchema, schema, state, type Tab } from '../lib/store'
import { splitSql, statementAt, type Statement } from '../lib/sqlsplit'
import { addHistory } from '../lib/history'
import { showContextMenu } from '../lib/contextMenu'
import { fmtMs, rowsToText, type CopyFormat } from '../lib/values'
import { ai, compileError, fixSql, generateSql } from '../lib/ai'
import SqlEditor from './SqlEditor.vue'
import DataGrid, { type GridColumn } from './DataGrid.vue'

const props = defineProps<{ tab: Tab }>()

const editor = ref<InstanceType<typeof SqlEditor> | null>(null)
const text = computed({
  get: () => props.tab.sql ?? '',
  set: (v: string) => { props.tab.sql = v; fileDirty.value = !!props.tab.file },
})
const fileDirty = ref(false)
const cursor = ref({ line: 1, col: 1 })
const limit = ref(1000)
const wrap = ref(false)

// ── Ask AI: a sentence in, a statement into the editor (never run for you) ──
const askOpen = ref(false)
const askText = ref('')
const asking = ref(false)
const askInput = ref<HTMLInputElement | null>(null)
/** the editor selection the request rewrites, if there was one when Ask opened */
const askTarget = ref<{ text: string; from: number } | null>(null)
let askSeq = 0

async function openAsk() {
  if (ai.status !== 'available') return
  askTarget.value = editor.value?.selection() ?? null
  askOpen.value = true
  await nextTick()
  askInput.value?.focus()
  askInput.value?.select()
}
function closeAsk() {
  askOpen.value = false
  askSeq++ // a reply still on its way is dropped
  asking.value = false
  editor.value?.focus()
}
// ── the editor's right-click menu: editing, running, and the AI helpers ──

/** What a right-click acts on: the selection if the click is in it, else the statement under the click. */
function targetAt(e: MouseEvent): Statement | null {
  const ed = editor.value
  if (!ed) return null
  const r = ed.range()
  const pos = ed.posAt(e.clientX, e.clientY) ?? ed.cursor()
  if (r.from !== r.to && pos >= r.from && pos <= r.to) {
    const sel = text.value.slice(r.from, r.to)
    const lead = sel.length - sel.trimStart().length
    return { text: sel.trim(), from: r.from + lead, to: r.from + lead + sel.trim().length }
  }
  const at = statementAt(splitSql(text.value), pos)
  return at && at.text.trim() ? at : null
}

const aiHelp = computed(() => ai.status === 'available' ? undefined : 'Needs Apple Intelligence (System Settings)')

function editorMenu(e: MouseEvent) {
  const ed = editor.value
  if (!ed) return
  const target = targetAt(e)
  const r = ed.range()
  const hasSel = r.from !== r.to
  const selText = () => text.value.slice(r.from, r.to)
  const aiOff = ai.status !== 'available'
  showContextMenu(e, [
    { items: [
      { label: 'Cut', icon: 'mdi:content-cut', disabled: !hasSel, onAction: () => { void tiny.clipboard.write({ text: selText() }); ed.replaceRange(r.from, r.to, ''); ed.focus() } },
      { label: 'Copy', icon: 'mdi:content-copy', disabled: !hasSel, onAction: () => void tiny.clipboard.write({ text: selText() }) },
      { label: 'Paste', icon: 'mdi:content-paste', onAction: async () => { const c = await tiny.clipboard.read().catch(() => null); if (c?.text) ed.insert(c.text) } },
      { label: 'Select All', onAction: () => ed.selectAll() },
    ] },
    { items: [
      { label: hasSel ? 'Run Selection' : 'Run Statement', icon: 'mdi:play', helpText: '⌘↩', disabled: !target, onAction: () => {
        if (target && !hasSel) ed.select(target.from, target.from)
        void run('current')
      } },
      { label: 'Format SQL', icon: 'mdi:format-align-left', onAction: format },
    ] },
    ai.status !== 'unsupported' && { items: [
      { label: 'Ask AI…', icon: 'mdi:creation-outline', helpText: aiHelp.value ?? '⌘J', disabled: aiOff, onAction: () => void openAsk() },
      { label: 'Explain with AI', icon: 'mdi:comment-question-outline', helpText: aiHelp.value, disabled: aiOff || !target, onAction: () => target && explainWithAi(target) },
      { label: 'Fix with AI', icon: 'mdi:auto-fix', helpText: aiHelp.value, disabled: aiOff || !target, onAction: () => target && void fixWithAi(target) },
    ] },
  ])
}

function explainWithAi(target: Statement) {
  openModal('aiExplain', {
    sql: target.text,
    // the comment goes on the line above the statement
    onInsert: (comment: string) => {
      const lineStart = text.value.lastIndexOf('\n', target.from - 1) + 1
      editor.value?.replaceRange(lineStart, lineStart, comment)
    },
  })
}

const fixing = ref(false)
async function fixWithAi(target: Statement) {
  if (fixing.value) return
  // the error from the last run of this statement, else whatever SQLite says compiling it
  const ran = results.value.find((v) => v.res.kind === 'error' && v.stmt.text.trim() === target.text.trim())
  const error = ran?.res.error ?? (await compileError(target.text))
  if (!error) {
    toast({ title: 'Nothing to fix', content: 'SQLite accepts this statement. Run it to see if it fails when it runs.', tone: 'info' })
    return
  }
  fixing.value = true
  const t = toast({ title: 'Fixing with AI…', content: error, tone: 'info', loading: true, duration: 120000 })
  try {
    const r = await fixSql(target.text, error)
    // the editor may have changed while the model thought: only replace an untouched statement
    if (text.value.slice(target.from, target.to) !== target.text) {
      toast({ title: 'The SQL changed meanwhile', content: 'The fix wasn’t applied.', tone: 'warning' })
      return
    }
    const fixed = r.sql.replace(/;$/, target.text.trim().endsWith(';') ? ';' : '')
    editor.value?.replaceRange(target.from, target.to, fixed)
    editor.value?.select(target.from, target.from + fixed.length)
    editor.value?.clearError()
    if (r.error) toast({ title: 'The fix may still fail', content: 'SQLite says: ' + r.error, tone: 'warning', duration: 8000 })
    else toast({ title: 'Fixed', content: 'SQLite accepts it now. ⌘Z undoes the change.', tone: 'success' })
  } catch (e) {
    toast({ title: 'Couldn’t fix it', content: errText(e), tone: 'error' })
  } finally {
    fixing.value = false
    t.remove?.()
  }
}

async function submitAsk() {
  const request = askText.value.trim()
  if (!request || asking.value || !editor.value) return
  const seq = ++askSeq
  const target = askTarget.value
  asking.value = true
  try {
    const r = await generateSql(request, target?.text)
    if (seq !== askSeq) return
    const ed = editor.value
    const comment = '-- ' + request.replace(/\s+/g, ' ') + '\n'
    if (target) {
      // rewrite in place: the selection becomes the new statement
      ed.replaceRange(target.from, target.from + target.text.length, r.sql)
      ed.select(target.from, target.from + r.sql.length)
    } else if (!text.value.trim()) {
      ed.replaceAll(comment + r.sql)
      ed.select(comment.length, comment.length + r.sql.length)
    } else {
      // a new statement after the one at the cursor, on its own lines
      const at = text.value.length
      const lead = text.value.endsWith('\n\n') ? '' : text.value.endsWith('\n') ? '\n' : '\n\n'
      ed.replaceRange(at, at, lead + comment + r.sql)
      const from = at + lead.length + comment.length
      ed.select(from, from + r.sql.length)
    }
    askOpen.value = false
    askText.value = ''
    ed.focus()
    if (r.error) toast({ title: 'The suggestion may not run', content: 'SQLite says: ' + r.error, tone: 'warning', duration: 8000 })
  } catch (e) {
    if (seq === askSeq) toast({ title: 'Couldn’t write that query', content: errText(e), tone: 'error' })
  } finally {
    if (seq === askSeq) asking.value = false
  }
}

const completionSchema = computed<SQLNamespace>(() => {
  const ns: Record<string, string[]> = {}
  for (const t of schema.value.tables) ns[t.name] = t.columns.filter((c) => c.hidden !== 1).map((c) => c.name)
  return ns
})

// ── results ────────────────────────────────────────────────────────────────

interface ResultView {
  res: StatementResult
  stmt: Statement
  rows: CellValue[][]
  more: boolean
  loadingMore: boolean
}
interface PlanNode { id: number; parent: number; detail: string; depth: number }

const results = shallowRef<ResultView[]>([])
const activeResult = ref(0)
const running = ref(false)
const plan = ref<PlanNode[] | null>(null)
const lastRun = ref<{ ms: number; at: Date } | null>(null)
const resultTab = ref<'result' | 'messages' | 'plan'>('result')

const current = computed(() => results.value[activeResult.value] ?? null)

function pickStatements(mode: 'current' | 'all'): { stmts: Statement[]; base: number } {
  const ed = editor.value
  const sel = ed?.selection()
  if (sel && mode === 'current') return { stmts: splitSql(sel.text), base: sel.from }
  const all = splitSql(text.value)
  if (mode === 'all') return { stmts: all, base: 0 }
  const at = statementAt(all, ed?.cursor() ?? 0)
  return { stmts: at ? [at] : [], base: 0 }
}

async function run(mode: 'current' | 'all' = 'current') {
  if (running.value || !state.db) return
  const { stmts, base } = pickStatements(mode)
  if (!stmts.length) return
  running.value = true
  editor.value?.clearError()
  plan.value = null
  const started = performance.now()
  try {
    const r = await api.query(stmts.map((s) => s.text), limit.value)
    state.inTransaction = r.inTransaction
    const views: ResultView[] = r.results.map((res, i) => ({
      res, stmt: { ...stmts[i], from: stmts[i].from + base, to: stmts[i].to + base },
      rows: res.rows ?? [], more: !!res.more, loadingMore: false,
    }))
    results.value = views
    // show the last statement that returned rows, else the failure, else the last
    const failed = views.findIndex((v) => v.res.kind === 'error')
    let lastRows = -1
    views.forEach((v, i) => { if (v.res.kind === 'rows') lastRows = i })
    activeResult.value = failed >= 0 ? failed : lastRows >= 0 ? lastRows : views.length - 1
    resultTab.value = 'result'
    if (failed >= 0) editor.value?.markError(views[failed].stmt.from, views[failed].stmt.to)
    lastRun.value = { ms: performance.now() - started, at: new Date() }
    const ok = failed < 0
    void addHistory({ sql: stmts.map((s) => s.text).join(';\n'), db: state.db.path, ok, ms: lastRun.value.ms, at: Date.now() })
    if (r.schemaChanged) await refreshSchema()
    if (views.some((v) => v.res.kind === 'ok' || (v.res.changes ?? 0) > 0)) dataChanged()
  } catch (e) {
    toast({ title: 'Query failed', content: errText(e), tone: 'error' })
  } finally {
    running.value = false
  }
}

async function explain() {
  const { stmts } = pickStatements('current')
  if (!stmts.length) return
  try {
    const rows = await api.explain(stmts[0].text)
    const depth = new Map<number, number>()
    plan.value = rows.map((r) => {
      const d = (depth.get(r.parent) ?? -1) + 1
      depth.set(r.id, d)
      return { ...r, depth: d }
    })
    resultTab.value = 'plan'
  } catch (e) {
    toast({ title: 'Can’t explain that', content: errText(e), tone: 'error' })
  }
}

function format() {
  const ed = editor.value
  const sel = ed?.selection()
  const opts = { language: 'sqlite' as const, keywordCase: 'upper' as const, tabWidth: 2, linesBetweenQueries: 1 }
  try {
    if (sel) {
      const src = sel.text
      ed!.replaceRange(sel.from, sel.from + src.length, formatSql(src, opts))
    } else {
      ed?.replaceAll(formatSql(text.value, opts) + '\n')
    }
  } catch (e) {
    toast({ title: 'Couldn’t format', content: errText(e), tone: 'warning' })
  }
}

async function loadMore(v: ResultView) {
  if (!v.more || v.loadingMore || !v.res.pageable) return
  v.loadingMore = true
  try {
    const r = await api.queryPage(v.stmt.text, v.rows.length, limit.value)
    v.rows = v.rows.concat(r.rows)
    v.more = r.more
    results.value = [...results.value]
  } catch (e) {
    v.more = false
    toast({ title: 'Couldn’t load more rows', content: errText(e), tone: 'error' })
  } finally {
    v.loadingMore = false
  }
}

const gridColumns = computed<GridColumn[]>(() => (current.value?.res.columns ?? []).map((name) => ({ name, readonly: true })))
const getRow = (i: number) => current.value?.rows[i]
function onNeed(_from: number, to: number) {
  const v = current.value
  if (v && v.more && to >= v.rows.length - 50) void loadMore(v)
}

const grid = ref<InstanceType<typeof DataGrid> | null>(null)
function copyAs(format: CopyFormat, header = false) {
  const g = grid.value
  const v = current.value
  if (!g || !v?.res.columns) return
  const r = g.range
  const text = rowsToText(format, v.res.columns.slice(r.left, r.right + 1), g.selectedValues(), { header })
  void tiny.clipboard.write({ text })
}
function onGridContext(e: MouseEvent) {
  showContextMenu(e, [
    { items: [
      { label: 'Copy', icon: 'mdi:content-copy', onAction: () => copyAs('tsv') },
      { label: 'Copy with Headers', onAction: () => copyAs('tsv', true) },
      { label: 'Copy as', icon: 'mdi:code-braces', items: [
        { label: 'CSV', onAction: () => copyAs('csv', true) },
        { label: 'JSON', onAction: () => copyAs('json') },
        { label: 'SQL INSERT', onAction: () => copyAs('sql') },
        { label: 'Markdown', onAction: () => copyAs('markdown') },
      ] },
    ] },
    { items: [
      { label: 'Select All', onAction: () => grid.value?.selectAll() },
      { label: 'Export Results…', icon: 'mdi:export', onAction: exportResults },
    ] },
  ])
}

function exportResults() {
  const v = current.value
  if (v?.res.kind !== 'rows') return
  openModal('export', { sql: v.stmt.text })
}

function resultLabel(v: ResultView, i: number) {
  const r = v.res
  if (r.kind === 'rows') return `${i + 1} · ${(v.rows.length).toLocaleString()}${v.more ? '+' : ''} row${v.rows.length === 1 ? '' : 's'}`
  if (r.kind === 'ok') return `${i + 1} · ${r.changes ? r.changes.toLocaleString() + ' changed' : 'done'}`
  if (r.kind === 'error') return `${i + 1} · error`
  return `${i + 1} · skipped`
}
function resultIcon(v: ResultView) {
  return { rows: 'mdi:table', ok: 'mdi:check-circle-outline', error: 'mdi:alert-circle-outline', skipped: 'mdi:debug-step-over' }[v.res.kind]
}

function jumpTo(v: ResultView) {
  editor.value?.select(v.stmt.from, v.stmt.to)
}

// ── files ──────────────────────────────────────────────────────────────────

async function openFile() {
  const path = await tiny.dialog.openFile({ types: ['sql', 'txt'] })
  if (!path) return
  try {
    const sqlText = await api.readTextFile(path)
    props.tab.sql = sqlText
    props.tab.file = path
    props.tab.title = path.split(/[\\/]/).pop()!
    fileDirty.value = false
  } catch (e) {
    toast({ title: 'Couldn’t open the file', content: errText(e), tone: 'error' })
  }
}

async function saveFile(as = false) {
  let path = props.tab.file
  if (!path || as) {
    path = (await tiny.dialog.saveFile({ types: ['sql'], name: (props.tab.title.replace(/\.sql$/, '') || 'query') + '.sql' })) ?? undefined
    if (!path) return
  }
  try {
    await api.writeTextFile(path, text.value)
    props.tab.file = path
    props.tab.title = path.split(/[\\/]/).pop()!
    fileDirty.value = false
    toast({ title: 'Saved', content: props.tab.title, tone: 'success', duration: 2000 })
  } catch (e) {
    toast({ title: 'Couldn’t save', content: errText(e), tone: 'error' })
  }
}

async function endTx(commit: boolean) {
  try {
    state.inTransaction = await api.endTransaction(commit)
    dataChanged()
    await refreshSchema()
    toast({ title: commit ? 'Committed' : 'Rolled back', tone: commit ? 'success' : 'info', duration: 2000 })
  } catch (e) {
    toast({ title: commit ? 'Commit failed' : 'Rollback failed', content: errText(e), tone: 'error' })
  }
}

function showHistory() {
  openModal('history', { onPick: (sql: string, replace: boolean) => { if (replace) editor.value?.replaceAll(sql); else editor.value?.insert(sql) } })
}

function insertSnippet(sql: string) {
  editor.value?.insert(sql)
}

function snippetsMenu(e: MouseEvent) {
  const first = schema.value.tables[0]?.name ?? 'table_name'
  const s = (label: string, sql: string) => ({ label, onAction: () => insertSnippet(sql) })
  showContextMenu(e, [
    { title: 'Insert', items: [
      s('SELECT …', `SELECT *\nFROM ${first}\nWHERE \nLIMIT 100;`),
      s('INSERT …', `INSERT INTO ${first} (…)\nVALUES (…);`),
      s('UPDATE …', `UPDATE ${first}\nSET column = value\nWHERE id = 1;`),
      s('DELETE …', `DELETE FROM ${first}\nWHERE id = 1;`),
      s('CREATE TABLE …', `CREATE TABLE new_table (\n  id INTEGER PRIMARY KEY,\n  name TEXT NOT NULL,\n  created_at TEXT DEFAULT CURRENT_TIMESTAMP\n);`),
      s('CREATE INDEX …', `CREATE INDEX idx_${first}_column ON ${first} (column);`),
      s('WITH … (CTE)', `WITH recent AS (\n  SELECT * FROM ${first} LIMIT 10\n)\nSELECT * FROM recent;`),
      s('Recursive CTE (1…10)', `WITH RECURSIVE n(x) AS (\n  SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 10\n)\nSELECT x FROM n;`),
      s('Window function', `SELECT *, row_number() OVER (PARTITION BY col ORDER BY other) AS rn\nFROM ${first};`),
      s('JSON each', `SELECT j.key, j.value\nFROM ${first}, json_each(${first}.json_column) AS j;`),
      s('UPSERT', `INSERT INTO ${first} (id, name) VALUES (1, 'x')\nON CONFLICT (id) DO UPDATE SET name = excluded.name;`),
    ] },
    { title: 'Inspect', items: [
      s('All tables', `SELECT name, type, sql FROM sqlite_schema ORDER BY type, name;`),
      s('Table sizes (dbstat)', `SELECT name, sum(pgsize) AS bytes FROM dbstat GROUP BY name ORDER BY bytes DESC;`),
      s('Columns of every table', `SELECT m.name AS table_name, p.*\nFROM sqlite_schema m, pragma_table_info(m.name) p\nWHERE m.type = 'table'\nORDER BY 1, p.cid;`),
      s('Foreign keys', `SELECT m.name AS table_name, f.*\nFROM sqlite_schema m, pragma_foreign_key_list(m.name) f\nWHERE m.type = 'table';`),
      s('Index usage plan', `EXPLAIN QUERY PLAN\nSELECT * FROM ${first} WHERE 1;`),
    ] },
  ])
}

onMounted(() => {
  handles.set(props.tab.id, {
    run: (all) => void run(all ? 'all' : 'current'),
    format,
    save: () => saveFile(false),
    saveFile: (as) => void saveFile(as),
    openFile: () => void openFile(),
    exportData: exportResults,
    ask: () => void openAsk(),
    tour: {
      explain: () => explain(),
      ask: async (q: string) => { await openAsk(); askText.value = q; await submitAsk() },
    },
  })
  setTimeout(() => editor.value?.focus(), 30)
})
onBeforeUnmount(() => handles.delete(props.tab.id))

watch(() => props.tab.id, () => setTimeout(() => editor.value?.focus(), 30))

const limitOptions = [
  { label: '100 rows', value: 100 }, { label: '1,000 rows', value: 1000 },
  { label: '10,000 rows', value: 10000 }, { label: '100,000 rows', value: 100000 },
]

const messages = computed(() => results.value.map((v) => {
  const r = v.res
  const head = v.stmt.text.replace(/\s+/g, ' ').slice(0, 120)
  if (r.kind === 'rows') return { kind: 'ok', head, text: `${v.rows.length}${v.more ? '+' : ''} rows · ${fmtMs(r.ms)}` }
  if (r.kind === 'ok') return { kind: 'ok', head, text: `${r.changes ?? 0} row(s) changed${r.lastInsertRowid !== undefined ? ` · last rowid ${r.lastInsertRowid}` : ''} · ${fmtMs(r.ms)}` }
  if (r.kind === 'error') return { kind: 'error', head, text: r.error ?? 'error' }
  return { kind: 'skipped', head, text: 'not run (an earlier statement failed)' }
}))
</script>

<template>
  <div class="QueryTab">
    <div class="sl-toolbar">
      <Button size="small" type="primary" icon="mdi:play" :loading="running" :disabled="!state.db" title="Run the statement at the cursor (⌘↩)" @click="run('current')">Run</Button>
      <Button size="small" icon="mdi:play-box-multiple-outline" :disabled="running || !state.db" title="Run every statement (⇧⌘↩)" @click="run('all')">Run all</Button>
      <span class="sl-sep" />
      <button v-if="ai.status !== 'unsupported'" class="sl-iconbtn" :class="{ 'is-on': askOpen }" :disabled="ai.status !== 'available'"
        :title="ai.status === 'available' ? 'Ask AI to write SQL, on-device (⌘J)' : 'Ask AI needs Apple Intelligence: turn it on in System Settings, or wait for the model to download'"
        @click="askOpen ? closeAsk() : openAsk()"><Icon icon="mdi:creation-outline" /></button>
      <button class="sl-iconbtn" title="Explain query plan" @click="explain"><Icon icon="mdi:sitemap-outline" /></button>
      <button class="sl-iconbtn" title="Format SQL (⌥⇧⌘F)" @click="format"><Icon icon="mdi:format-align-left" /></button>
      <button class="sl-iconbtn" title="Snippets" @click="snippetsMenu"><Icon icon="mdi:code-braces-box" /></button>
      <button class="sl-iconbtn" title="History" @click="showHistory"><Icon icon="mdi:history" /></button>
      <span class="sl-sep" />
      <button class="sl-iconbtn" title="Open .sql file" @click="openFile"><Icon icon="mdi:folder-open-outline" /></button>
      <button class="sl-iconbtn" :title="tab.file ? 'Save ' + tab.file : 'Save as .sql file'" @click="saveFile(false)">
        <Icon icon="mdi:content-save-outline" /><span v-if="fileDirty" class="Dot" />
      </button>
      <button class="sl-iconbtn" :class="{ 'is-on': wrap }" title="Wrap lines" @click="wrap = !wrap"><Icon icon="mdi:wrap" /></button>
      <span class="spacer" />
      <div class="Limit"><Select v-model="limit" :options="limitOptions" /></div>
      <span class="subdued Pos tabular">Ln {{ cursor.line }}, Col {{ cursor.col }}</span>
    </div>

    <form v-if="askOpen" class="Ask" @submit.prevent="submitAsk">
      <Icon icon="mdi:creation-outline" class="AskIcon" />
      <input ref="askInput" v-model="askText" class="AskInput" :disabled="asking" spellcheck="false"
        :placeholder="askTarget ? 'How should the selected SQL change? e.g. only rows from 2024, sorted by name' : 'Describe the query, e.g. the ten most played tracks with their artist'"
        @keydown.esc.prevent.stop="closeAsk" />
      <span v-if="askTarget" class="AskNote subdued">rewrites the selection</span>
      <Button size="small" type="primary" :loading="asking" :disabled="!askText.trim()" @click="submitAsk">Write SQL</Button>
      <button type="button" class="sl-iconbtn" title="Close (Esc)" @click="closeAsk"><Icon icon="mdi:close" /></button>
    </form>

    <div v-if="state.inTransaction" class="Tx">
      <Icon icon="mdi:source-branch" />
      <span><strong>A transaction is open.</strong> Its changes aren’t written until you commit.</span>
      <span class="spacer" />
      <Button size="small" @click="endTx(false)">Roll back</Button>
      <Button size="small" type="primary" @click="endTx(true)">Commit</Button>
    </div>

    <Splitter direction="vertical" size="45%" :min="80" storage-key="sl-query-split" class="Split" deferred>
      <template #start>
        <SqlEditor ref="editor" v-model="text" :schema="completionSchema" :wrap="wrap" @contextmenu.prevent="editorMenu"
          placeholder="SELECT * FROM …   — ⌘↩ runs the statement under the cursor, ⇧⌘↩ runs everything"
          @run="run" @format="format" @cursor="(_p, line, col) => (cursor = { line, col })" />
      </template>
      <template #end>
        <div class="Results">
          <div class="RTabs">
            <button v-for="(v, i) in results" :key="i" class="RTab" :class="[v.res.kind, { on: resultTab === 'result' && i === activeResult }]"
              @click="activeResult = i; resultTab = 'result'" @dblclick="jumpTo(v)" :title="v.stmt.text">
              <Icon :icon="resultIcon(v)" /> {{ resultLabel(v, i) }}
            </button>
            <button v-if="results.length" class="RTab" :class="{ on: resultTab === 'messages' }" @click="resultTab = 'messages'">
              <Icon icon="mdi:message-text-outline" /> Messages
            </button>
            <button v-if="plan" class="RTab" :class="{ on: resultTab === 'plan' }" @click="resultTab = 'plan'">
              <Icon icon="mdi:sitemap-outline" /> Query plan
            </button>
            <span class="spacer" />
            <span v-if="lastRun" class="subdued RMeta">{{ fmtMs(lastRun.ms) }} · {{ lastRun.at.toLocaleTimeString() }}</span>
            <button v-if="current?.res.kind === 'rows'" class="sl-iconbtn" title="Export results…" @click="exportResults"><Icon icon="mdi:export" /></button>
          </div>

          <div class="RBody">
            <div v-if="!results.length && !plan" class="REmpty subdued">
              <Icon icon="mdi:database-search-outline" class="REmptyIcon" />
              <div>Run a query to see results here.</div>
              <div class="hint">Type to get completions for tables, columns and functions. ⌘/ comments a line.</div>
            </div>

            <template v-else-if="resultTab === 'plan' && plan">
              <div class="Plan mono">
                <div v-for="n in plan" :key="n.id" class="PlanRow" :style="{ paddingLeft: 14 + n.depth * 22 + 'px' }">
                  <Icon :icon="/SCAN/.test(n.detail) && !/INDEX/.test(n.detail) ? 'mdi:alert-outline' : 'mdi:subdirectory-arrow-right'"
                    :class="{ warn: /SCAN/.test(n.detail) && !/INDEX/.test(n.detail) }" />
                  {{ n.detail }}
                </div>
                <p v-if="plan.some((n) => /SCAN/.test(n.detail) && !/INDEX/.test(n.detail))" class="subdued PlanHint">A SCAN without an index reads the whole table — consider an index on the filtered columns.</p>
              </div>
            </template>

            <template v-else-if="resultTab === 'messages'">
              <div class="Messages">
                <div v-for="(m, i) in messages" :key="i" class="Msg" :class="m.kind">
                  <div class="mono MsgHead ellipsis">{{ m.head }}</div>
                  <div class="MsgText">{{ m.text }}</div>
                </div>
              </div>
            </template>

            <template v-else-if="current">
              <DataGrid v-if="current.res.kind === 'rows'" ref="grid" :key="activeResult" :columns="gridColumns"
                :row-count="current.rows.length" :get-row="getRow" empty-text="The query returned no rows"
                @need="onNeed" @contextmenu="onGridContext" @headercontext="onGridContext" />
              <div v-else-if="current.res.kind === 'ok'" class="Done">
                <Icon icon="mdi:check-circle" class="DoneIcon" />
                <div>
                  <strong>{{ (current.res.changes ?? 0).toLocaleString() }} row{{ current.res.changes === 1 ? '' : 's' }} changed</strong>
                  <span class="subdued"> · {{ fmtMs(current.res.ms) }}</span>
                  <div v-if="current.res.lastInsertRowid !== undefined" class="subdued">Last inserted rowid: {{ current.res.lastInsertRowid }}</div>
                </div>
              </div>
              <div v-else-if="current.res.kind === 'error'" class="Fail">
                <Icon icon="mdi:alert-circle" class="FailIcon" />
                <div>
                  <strong class="mono">{{ current.res.error }}</strong>
                  <pre class="mono subdued FailSql">{{ current.stmt.text }}</pre>
                  <Button size="small" @click="jumpTo(current)">Show in editor</Button>
                </div>
              </div>
              <div v-else class="REmpty subdued">Not run — an earlier statement failed.</div>
            </template>
          </div>
          <div v-if="current?.loadingMore" class="More subdued">Loading more rows…</div>
        </div>
      </template>
    </Splitter>
  </div>
</template>

<style scoped>
.QueryTab {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.Split {
  flex: 1;
  min-height: 0;
}

.Limit {
  width: 140px;
}

.Pos {
  font-size: 12px;
  white-space: nowrap;
}

.Dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--octans-text-warning);
}

.Ask {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--octans-border);
  background: color-mix(in srgb, var(--octans-primary) 7%, var(--octans-surface));
}

.AskIcon {
  color: var(--octans-text-primary);
  flex: none;
}

.AskInput {
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0 8px;
  font: inherit;
  font-size: 13px;
  color: var(--octans-text);
  background: var(--octans-surface);
  border: 1px solid var(--octans-border);
  border-radius: var(--octans-radius-field, 6px);
  outline: none;
}

.AskInput:focus {
  border-color: var(--octans-text-primary);
}

.AskNote {
  font-size: 12px;
  white-space: nowrap;
}

.Tx {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  font-size: 13px;
  background: var(--octans-info-surface);
  border-bottom: 1px solid var(--octans-border);
}

.Tx .spacer {
  flex: 1;
}

.Results {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-top: 1px solid var(--octans-border);
}

.RTabs {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 4px 8px;
  border-bottom: 1px solid var(--octans-border);
  background: var(--octans-surface-sunken, var(--octans-surface));
  overflow-x: auto;
  flex: none;
}

.RTab {
  font: inherit;
  font-size: 12px;
  color: var(--octans-text-subdued);
  background: transparent;
  border: 0;
  border-radius: var(--octans-radius-field);
  padding: 3px 8px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

.RTab:hover {
  background: var(--octans-surface-hover);
}

.RTab.on {
  background: var(--octans-surface);
  color: var(--octans-text);
  box-shadow: var(--octans-shadow-sm);
}

.RTab.error {
  color: var(--octans-text-error);
}

.RTab.ok {
  color: var(--octans-text-success);
}

.RTab .spacer,
.RTabs .spacer {
  flex: 1;
}

.RMeta {
  font-size: 11px;
  white-space: nowrap;
  padding: 0 6px;
}

.RBody {
  flex: 1;
  min-height: 0;
  position: relative;
  overflow: hidden;
}

.REmpty {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  text-align: center;
  padding: 20px;
}

.REmptyIcon {
  font-size: 36px;
  opacity: 0.5;
}

.hint {
  font-size: 12px;
}

.Done,
.Fail {
  display: flex;
  gap: 12px;
  padding: 20px;
  align-items: flex-start;
}

.DoneIcon {
  font-size: 28px;
  color: var(--octans-text-success);
}

.FailIcon {
  font-size: 28px;
  color: var(--octans-text-error);
}

.Fail strong {
  color: var(--octans-text-error);
  white-space: pre-wrap;
}

.FailSql {
  font-size: 12px;
  white-space: pre-wrap;
  max-height: 160px;
  overflow: auto;
  margin: 8px 0;
  user-select: text;
}

.Messages {
  height: 100%;
  overflow: auto;
  padding: 6px 0;
}

.Msg {
  padding: 6px 14px;
  border-bottom: 1px solid var(--octans-border);
  font-size: 12px;
}

.Msg.error .MsgText {
  color: var(--octans-text-error);
}

.Msg.skipped {
  opacity: 0.6;
}

.MsgHead {
  color: var(--octans-text-subdued);
}

.Plan {
  height: 100%;
  overflow: auto;
  padding: 10px 0;
  font-size: 12.5px;
}

.PlanRow {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-top: 3px;
  padding-bottom: 3px;
}

.PlanRow .warn {
  color: var(--octans-text-warning);
}

.PlanHint {
  font-family: var(--octans-font);
  font-size: 12px;
  padding: 10px 14px;
}

.More {
  font-size: 11px;
  padding: 2px 10px;
  border-top: 1px solid var(--octans-border);
}
</style>
