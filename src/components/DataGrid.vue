<script setup lang="ts">
// A spreadsheet-style grid for any number of rows: only the rows in view are
// in the DOM, and the parent loads pages on demand (`need`). Cells select
// like a spreadsheet (click, shift-click, drag, arrows), copy and paste as
// TSV through the real Edit menu, and edit in place. The grid owns none of
// the data — it shows what getRow() returns and reports what the user did.
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { Icon } from '@octans/ui'
import type { Sort } from '../shared/types'
import { rowHeight } from '../lib/settings'
import { display, fullText, kindOf, type AnyValue } from '../lib/values'

export interface GridColumn {
  name: string
  type?: string
  pk?: boolean
  notnull?: boolean
  fk?: { table: string; column: string }
  readonly?: boolean
}

export interface GridSelection {
  r0: number; c0: number // anchor
  r1: number; c1: number // focus
  rows: boolean // whole rows (picked in the gutter)
}

const props = withDefaults(defineProps<{
  columns: GridColumn[]
  rowCount: number
  getRow: (i: number) => AnyValue[] | undefined
  rowClass?: (i: number) => string | undefined
  cellClass?: (i: number, c: number) => string | undefined
  editable?: boolean
  sort?: Sort[]
  loading?: boolean
  /** remembered column widths, keyed by column name */
  widths?: Record<string, number>
  emptyText?: string
}>(), { editable: false, sort: () => [], loading: false, emptyText: 'No rows' })

const emit = defineEmits<{
  need: [from: number, to: number]
  sort: [column: string, additive: boolean]
  edit: [row: number, col: number, text: string]
  /** ask the parent for the text to edit (full value); null = not editable */
  'select': [sel: GridSelection]
  activate: [row: number, col: number]
  contextmenu: [e: MouseEvent, row: number, col: number]
  headercontext: [e: MouseEvent, col: number]
  paste: [row: number, col: number, text: string]
  'delete-key': []
  follow: [row: number, col: number]
  undo: []
  redo: []
  'update:widths': [widths: Record<string, number>]
}>()

const HEAD_H = 30
const GUTTER_MIN = 44
const MAX_PX = 8_000_000 // stay well under WebKit's maximum element height

const scroller = ref<HTMLElement | null>(null)
const scrollTop = ref(0)
const scrollLeft = ref(0)
const viewH = ref(400)
const viewW = ref(800)

const sel = reactive<GridSelection>({ r0: 0, c0: 0, r1: 0, c1: 0, rows: false })
const editing = ref<{ r: number; c: number; text: string; multiline: boolean } | null>(null)
const editor = ref<HTMLTextAreaElement | null>(null)
const startEditHook = ref<((r: number, c: number) => Promise<string | null>) | null>(null)

// ── geometry ───────────────────────────────────────────────────────────────

const widthsLocal = reactive<Record<string, number>>({})
watch(() => props.widths, (w) => { if (w) Object.assign(widthsLocal, w) }, { immediate: true })

function guessWidth(c: GridColumn, idx: number): number {
  // the header must fit: bold name, small type label, key/link icon, padding
  const head = c.name.length * 7.8 + (c.type ? c.type.length * 6.2 + 8 : 0) + (c.pk || c.fk ? 18 : 0) + 26
  let chars = 0
  for (let i = 0; i < Math.min(props.rowCount, 40); i++) {
    const r = props.getRow(i)
    if (!r) continue
    chars = Math.max(chars, Math.min(display(r[idx]).length, 48))
  }
  return Math.round(Math.min(360, Math.max(64, Math.min(head, 240), chars * 7.4 + 26)))
}

const colWidths = computed(() => props.columns.map((c, i) => widthsLocal[c.name] ?? guessWidth(c, i)))
const gutterW = computed(() => Math.max(GUTTER_MIN, String(props.rowCount).length * 8 + 20))
const colLefts = computed(() => {
  const out: number[] = []
  let x = gutterW.value
  for (const w of colWidths.value) { out.push(x); x += w }
  return out
})
const totalW = computed(() => gutterW.value + colWidths.value.reduce((a, b) => a + b, 0))

// Very tall tables are scaled: the scrollbar maps proportionally onto rows.
const fullH = computed(() => props.rowCount * rowHeight.value)
const virtH = computed(() => Math.min(fullH.value, MAX_PX))
const ratio = computed(() => {
  const body = viewH.value - HEAD_H
  if (fullH.value <= MAX_PX || virtH.value <= body) return 1
  return (fullH.value - body) / (virtH.value - body)
})
const offsetPx = computed(() => scrollTop.value * ratio.value) // where the view starts, in unscaled px

const firstRow = computed(() => Math.max(0, Math.floor(offsetPx.value / rowHeight.value) - 4))
const lastRow = computed(() => Math.min(props.rowCount - 1, Math.ceil((offsetPx.value + viewH.value) / rowHeight.value) + 4))
const visible = computed(() => {
  const out: number[] = []
  for (let i = firstRow.value; i <= lastRow.value; i++) out.push(i)
  return out
})
const rowTop = (i: number) => HEAD_H + scrollTop.value + (i * rowHeight.value - offsetPx.value)

// columns outside the viewport aren't rendered either
const visCols = computed(() => {
  const out: number[] = []
  const l = scrollLeft.value, r = l + viewW.value
  colLefts.value.forEach((x, i) => { if (x + colWidths.value[i] >= l + gutterW.value - 40 && x <= r + 40) out.push(i) })
  return out
})

let needTimer: ReturnType<typeof setTimeout> | undefined
watch([firstRow, lastRow, () => props.rowCount], () => {
  clearTimeout(needTimer)
  needTimer = setTimeout(() => { if (props.rowCount) emit('need', firstRow.value, lastRow.value) }, 16)
}, { immediate: true })

function onScroll() {
  const el = scroller.value!
  scrollTop.value = el.scrollTop
  scrollLeft.value = el.scrollLeft
}

let ro: ResizeObserver | undefined
onMounted(() => {
  ro = new ResizeObserver(() => {
    if (!scroller.value) return
    viewH.value = scroller.value.clientHeight
    viewW.value = scroller.value.clientWidth
  })
  if (scroller.value) ro.observe(scroller.value)
})
onBeforeUnmount(() => ro?.disconnect())

// ── selection ──────────────────────────────────────────────────────────────

const range = computed(() => ({
  top: Math.min(sel.r0, sel.r1), bottom: Math.max(sel.r0, sel.r1),
  left: sel.rows ? 0 : Math.min(sel.c0, sel.c1), right: sel.rows ? props.columns.length - 1 : Math.max(sel.c0, sel.c1),
}))

function inRange(r: number, c: number) {
  const g = range.value
  return r >= g.top && r <= g.bottom && c >= g.left && c <= g.right
}
const rowSelected = (r: number) => sel.rows && r >= range.value.top && r <= range.value.bottom
const isFocus = (r: number, c: number) => r === sel.r1 && c === sel.c1 && !sel.rows

function clampSel() {
  const maxR = Math.max(0, props.rowCount - 1), maxC = Math.max(0, props.columns.length - 1)
  sel.r0 = Math.min(Math.max(0, sel.r0), maxR); sel.r1 = Math.min(Math.max(0, sel.r1), maxR)
  sel.c0 = Math.min(Math.max(0, sel.c0), maxC); sel.c1 = Math.min(Math.max(0, sel.c1), maxC)
}
watch(() => [props.rowCount, props.columns.length], () => { clampSel(); emit('select', { ...sel }) })

function setSel(r: number, c: number, extend = false, rows = false) {
  if (!extend) { sel.r0 = r; sel.c0 = c }
  sel.r1 = r; sel.c1 = c; sel.rows = rows
  clampSel()
  emit('select', { ...sel })
}

function scrollIntoView(r: number, c: number) {
  const el = scroller.value
  if (!el) return
  const body = viewH.value - HEAD_H
  const y = r * rowHeight.value
  if (y < offsetPx.value) el.scrollTop = y / ratio.value
  else if (y + rowHeight.value > offsetPx.value + body) el.scrollTop = (y + rowHeight.value - body) / ratio.value
  if (c >= 0 && c < colLefts.value.length) {
    const x = colLefts.value[c], w = colWidths.value[c]
    if (x - gutterW.value < el.scrollLeft) el.scrollLeft = x - gutterW.value
    else if (x + w > el.scrollLeft + viewW.value) el.scrollLeft = x + w - viewW.value
  }
}

let dragging: false | 'cells' | 'rows' = false
function cellDown(e: MouseEvent, r: number, c: number) {
  if (e.button === 2) {
    if (!inRange(r, c)) setSel(r, c)
    return
  }
  if (editing.value) commitEdit()
  scroller.value?.focus({ preventScroll: true })
  setSel(r, c, e.shiftKey)
  dragging = 'cells'
}
function cellEnter(r: number, c: number) {
  if (dragging === 'cells') setSel(r, c, true)
  else if (dragging === 'rows') setSel(r, 0, true, true)
}
function gutterDown(e: MouseEvent, r: number) {
  if (e.button === 2) { if (!rowSelected(r)) setSel(r, 0, false, true); return }
  if (editing.value) commitEdit()
  scroller.value?.focus({ preventScroll: true })
  setSel(r, sel.rows ? sel.c1 : 0, e.shiftKey, true)
  dragging = 'rows'
}
function up() { dragging = false }
onMounted(() => addEventListener('mouseup', up))
onBeforeUnmount(() => removeEventListener('mouseup', up))

function selectAll() {
  if (!props.rowCount) return
  sel.r0 = 0; sel.c0 = 0; sel.r1 = props.rowCount - 1; sel.c1 = props.columns.length - 1; sel.rows = false
  emit('select', { ...sel })
}

// ── keyboard ───────────────────────────────────────────────────────────────

function move(dr: number, dc: number, extend: boolean) {
  const r = Math.min(Math.max(0, sel.r1 + dr), props.rowCount - 1)
  const c = Math.min(Math.max(0, sel.c1 + dc), props.columns.length - 1)
  setSel(r, c, extend, extend && sel.rows)
  scrollIntoView(r, c)
}

function onKey(e: KeyboardEvent) {
  if (editing.value) return
  const mod = e.metaKey || e.ctrlKey
  const page = Math.max(1, Math.floor((viewH.value - HEAD_H) / rowHeight.value) - 1)
  switch (e.key) {
    case 'ArrowUp': move(mod ? -sel.r1 : -1, 0, e.shiftKey); break
    case 'ArrowDown': move(mod ? props.rowCount : 1, 0, e.shiftKey); break
    case 'ArrowLeft': move(0, mod ? -sel.c1 : -1, e.shiftKey); break
    case 'ArrowRight': move(0, mod ? props.columns.length : 1, e.shiftKey); break
    case 'PageUp': move(-page, 0, e.shiftKey); break
    case 'PageDown': move(page, 0, e.shiftKey); break
    case 'Home': move(mod ? -sel.r1 : 0, -sel.c1, e.shiftKey); break
    case 'End': move(mod ? props.rowCount : 0, props.columns.length, e.shiftKey); break
    case 'Tab': move(0, e.shiftKey ? -1 : 1, false); break
    case 'Enter': case 'F2':
      if (e.metaKey || e.altKey) return
      if (props.rowCount) void beginEdit(sel.r1, sel.c1)
      break
    case 'Escape': setSel(sel.r1, sel.c1); break
    case 'Backspace': case 'Delete': emit('delete-key'); break
    case 'a': case 'A':
      if (!mod) return typeIn(e)
      selectAll(); break
    case 'z': case 'Z':
      if (!mod) return typeIn(e)
      if (e.shiftKey) emit('redo'); else emit('undo')
      break
    default:
      return typeIn(e)
  }
  e.preventDefault()
}

/** A printable key starts editing with that character. */
function typeIn(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1 || !props.rowCount) return
  e.preventDefault()
  void beginEdit(sel.r1, sel.c1, e.key)
}

// ── clipboard (fired by the Edit menu, so ⌘C/⌘V work as usual) ─────────────

function selectedValues(): AnyValue[][] {
  const g = range.value
  const out: AnyValue[][] = []
  for (let r = g.top; r <= g.bottom; r++) {
    const row = props.getRow(r)
    out.push(Array.from({ length: g.right - g.left + 1 }, (_, i) => row?.[g.left + i] ?? null))
  }
  return out
}

function onCopy(e: ClipboardEvent) {
  if (editing.value || !props.rowCount) return
  e.preventDefault()
  const text = selectedValues().map((r) => r.map((v) => fullText(v, 'NULL').replace(/\t/g, ' ').replace(/\r?\n/g, ' ')).join('\t')).join('\n')
  e.clipboardData?.setData('text/plain', text)
}

function onPaste(e: ClipboardEvent) {
  if (editing.value || !props.editable) return
  e.preventDefault()
  const text = e.clipboardData?.getData('text/plain') ?? ''
  if (text) emit('paste', range.value.top, range.value.left, text)
}

// ── editing ────────────────────────────────────────────────────────────────

async function beginEdit(r: number, c: number, replaceWith?: string) {
  const col = props.columns[c]
  if (!props.editable || !col || col.readonly) { emit('activate', r, c); return }
  const hook = startEditHook.value
  const text = hook ? await hook(r, c) : fullText(props.getRow(r)?.[c], '')
  if (text === null) { emit('activate', r, c); return }
  setSel(r, c)
  scrollIntoView(r, c)
  const value = replaceWith ?? text
  editing.value = { r, c, text: value, multiline: value.includes('\n') }
  await nextTick()
  const el = editor.value
  if (el) {
    el.focus()
    if (replaceWith === undefined) el.select()
    else el.setSelectionRange(value.length, value.length)
  }
}

function commitEdit(move?: [number, number]) {
  const ed = editing.value
  if (!ed) return
  editing.value = null
  emit('edit', ed.r, ed.c, ed.text)
  scroller.value?.focus({ preventScroll: true })
  if (move) moveAfterEdit(move)
}

function moveAfterEdit([dr, dc]: [number, number]) {
  nextTick(() => move(dr, dc, false))
}

function cancelEdit() {
  editing.value = null
  scroller.value?.focus({ preventScroll: true })
}

function editorKey(e: KeyboardEvent) {
  const ed = editing.value
  if (!ed) return
  if (e.key === 'Escape') { e.preventDefault(); cancelEdit() }
  else if (e.key === 'Enter' && (e.altKey || e.shiftKey)) {
    // newline in the cell
    e.preventDefault()
    const el = editor.value!
    const s = el.selectionStart, t = el.selectionEnd
    ed.text = ed.text.slice(0, s) + '\n' + ed.text.slice(t)
    ed.multiline = true
    nextTick(() => el.setSelectionRange(s + 1, s + 1))
  } else if (e.key === 'Enter') { e.preventDefault(); commitEdit([1, 0]) }
  else if (e.key === 'Tab') { e.preventDefault(); commitEdit([0, e.shiftKey ? -1 : 1]) }
  e.stopPropagation()
}

const editorStyle = computed(() => {
  const ed = editing.value
  if (!ed) return {}
  const w = Math.max(colWidths.value[ed.c], 160)
  return {
    left: colLefts.value[ed.c] + 'px',
    top: rowTop(ed.r) + 'px',
    width: w + 'px',
    height: ed.multiline ? Math.min(8, ed.text.split('\n').length + 1) * 18 + 10 + 'px' : rowHeight.value + 'px',
  }
})

// ── column resizing ────────────────────────────────────────────────────────

function startResize(e: MouseEvent, c: number) {
  e.preventDefault(); e.stopPropagation()
  const name = props.columns[c].name
  const x0 = e.clientX, w0 = colWidths.value[c]
  const onMove = (ev: MouseEvent) => { widthsLocal[name] = Math.max(40, w0 + ev.clientX - x0) }
  const onUp = () => {
    removeEventListener('mousemove', onMove); removeEventListener('mouseup', onUp)
    emit('update:widths', { ...widthsLocal })
  }
  addEventListener('mousemove', onMove); addEventListener('mouseup', onUp)
}

function autofit(c: number) {
  const col = props.columns[c]
  let chars = col.name.length + 3
  for (const i of visible.value) {
    const r = props.getRow(i)
    if (r) chars = Math.max(chars, Math.min(display(r[c]).length, 120))
  }
  widthsLocal[col.name] = Math.round(Math.max(48, chars * 7.4 + 26))
  emit('update:widths', { ...widthsLocal })
}

function headerClick(e: MouseEvent, c: number) {
  emit('sort', props.columns[c].name, e.shiftKey)
}

const sortOf = (name: string) => {
  const i = props.sort.findIndex((s) => s.column === name)
  return i < 0 ? null : { desc: props.sort[i].desc, n: props.sort.length > 1 ? i + 1 : 0 }
}

function cellClasses(r: number, c: number, v: AnyValue | undefined) {
  const k = kindOf(v)
  return [
    'Cell', 'k-' + k,
    inRange(r, c) && (range.value.top !== range.value.bottom || range.value.left !== range.value.right || sel.rows) && 'in-range',
    isFocus(r, c) && 'focus',
    props.cellClass?.(r, c),
  ]
}

defineExpose({
  selection: sel,
  range,
  selectedValues,
  setSel,
  selectAll,
  scrollIntoView,
  beginEdit,
  focus: () => scroller.value?.focus({ preventScroll: true }),
  scrollToTop: () => { if (scroller.value) { scroller.value.scrollTop = 0; scroller.value.scrollLeft = 0 } },
  /** The parent supplies full cell text (long text is truncated in rows). */
  setStartEdit: (fn: (r: number, c: number) => Promise<string | null>) => { startEditHook.value = fn },
  autofit,
})
</script>

<template>
  <div ref="scroller" class="Grid" tabindex="0" @scroll="onScroll" @keydown="onKey" @copy="onCopy" @paste="onPaste">
    <!-- header: sticky, so it never lags the scroll -->
    <div class="Head" :style="{ width: totalW + 'px' }">
      <div class="HCell Gutter" :style="{ width: gutterW + 'px' }" @mousedown.prevent="selectAll" title="Select all">
        <Icon icon="mdi:table" />
      </div>
      <div v-for="c in visCols" :key="columns[c].name" class="HCell" :class="{ sorted: !!sortOf(columns[c].name) }"
        :style="{ left: colLefts[c] + 'px', width: colWidths[c] + 'px' }"
        :title="[columns[c].name, columns[c].type, columns[c].pk ? 'PRIMARY KEY' : '', columns[c].notnull ? 'NOT NULL' : '', columns[c].fk ? `→ ${columns[c].fk!.table}.${columns[c].fk!.column}` : ''].filter(Boolean).join('  ·  ')"
        @click="headerClick($event, c)" @contextmenu.prevent="emit('headercontext', $event, c)">
        <Icon v-if="columns[c].pk" icon="mdi:key-variant" class="HIcon pk" />
        <Icon v-else-if="columns[c].fk" icon="mdi:link-variant" class="HIcon fk" />
        <span class="HName">{{ columns[c].name }}</span>
        <span v-if="columns[c].type" class="HType">{{ columns[c].type.toLowerCase() }}</span>
        <span v-if="sortOf(columns[c].name)" class="HSort">
          <Icon :icon="sortOf(columns[c].name)!.desc ? 'mdi:arrow-down' : 'mdi:arrow-up'" />
          <sub v-if="sortOf(columns[c].name)!.n">{{ sortOf(columns[c].name)!.n }}</sub>
        </span>
        <span class="Resize" @mousedown="startResize($event, c)" @click.stop @dblclick.stop="autofit(c)" />
      </div>
    </div>
    <div class="Sizer" :style="{ width: totalW + 'px', height: virtH + 'px' }" />

    <!-- rows -->
    <div v-for="r in visible" :key="r" class="Row" :class="[rowClass?.(r), { odd: r % 2 === 1, 'row-sel': rowSelected(r) }]"
      :style="{ top: rowTop(r) + 'px', width: totalW + 'px' }">
      <div class="Gutter GCell" :style="{ width: gutterW + 'px' }"
        @mousedown="gutterDown($event, r)" @mouseenter="cellEnter(r, 0)"
        @contextmenu.prevent="emit('contextmenu', $event, r, -1)">{{ r + 1 }}</div>
      <template v-if="getRow(r)">
        <div v-for="c in visCols" :key="c" :class="cellClasses(r, c, getRow(r)![c])"
          :style="{ left: colLefts[c] + 'px', width: colWidths[c] + 'px' }"
          @mousedown="cellDown($event, r, c)" @mouseenter="cellEnter(r, c)"
          @dblclick="beginEdit(r, c)" @contextmenu.prevent="emit('contextmenu', $event, r, c)">
          <span class="CText">{{ display(getRow(r)![c]) }}</span>
          <button v-if="columns[c].fk && getRow(r)![c] !== null" class="Follow" title="Open the referenced row"
            @mousedown.stop @click.stop="emit('follow', r, c)"><Icon icon="mdi:arrow-right-bold-circle-outline" /></button>
        </div>
      </template>
      <div v-else class="Loading" :style="{ left: gutterW + 8 + scrollLeft + 'px' }" />
    </div>

    <textarea v-if="editing" ref="editor" v-model="editing.text" class="Editor mono" :style="editorStyle"
      spellcheck="false" @keydown="editorKey" @blur="commitEdit()" @mousedown.stop />

    <div v-if="!rowCount && !loading" class="Empty" :style="{ top: scrollTop + HEAD_H + 'px', left: scrollLeft + 'px' }">{{ emptyText }}</div>
  </div>
</template>

<style scoped>
.Grid {
  position: relative;
  overflow: auto;
  height: 100%;
  outline: none;
  font-size: var(--sl-grid-font);
  background: var(--octans-surface);
  contain: strict;
}

.Sizer {
  pointer-events: none;
}

.Head {
  position: sticky;
  top: 0;
  height: 30px;
  z-index: 3;
  background: var(--octans-surface-raised, var(--octans-surface));
  border-bottom: 1px solid var(--octans-border-strong);
}

.HCell {
  position: absolute;
  top: 0;
  height: 30px;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 8px;
  border-right: 1px solid var(--octans-border);
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  background: var(--octans-surface);
}

.HCell:hover {
  background: var(--octans-surface-hover);
}

.HCell.sorted .HName {
  color: var(--octans-text-primary);
}

.HName {
  overflow: hidden;
  text-overflow: ellipsis;
}

.HType {
  font-weight: 400;
  font-size: 11px;
  color: var(--octans-text-subdued);
  overflow: hidden;
  text-overflow: ellipsis;
}

.HIcon {
  flex: none;
  font-size: 12px;
}

.HIcon.pk {
  color: var(--octans-text-warning);
}

.HIcon.fk {
  color: var(--octans-text-info);
}

.HSort {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  color: var(--octans-text-primary);
}

.HSort sub {
  font-size: 9px;
}

.Resize {
  position: absolute;
  right: -3px;
  top: 0;
  bottom: 0;
  width: 7px;
  cursor: col-resize;
  z-index: 2;
}

.Gutter {
  position: sticky;
  left: 0;
  top: 0;
  z-index: 2;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding-right: 8px;
  color: var(--octans-text-subdued);
  background: var(--octans-surface-sunken, var(--octans-surface));
  border-right: 1px solid var(--octans-border);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
}

.Head .Gutter {
  justify-content: center;
  padding: 0;
  z-index: 4;
}

.Row {
  position: absolute;
  left: 0;
  height: var(--sl-row-h);
}

.Row.odd .Cell {
  background: color-mix(in srgb, var(--octans-surface-hover) 45%, transparent);
}

.Row:hover .Cell {
  background: var(--octans-surface-hover);
}


.Row.row-sel .GCell {
  background: var(--octans-primary);
  color: var(--octans-text-on-primary);
}

.Row.row-sel .Cell {
  background: var(--octans-surface-selected);
}

.Cell {
  position: absolute;
  top: 0;
  height: var(--sl-row-h);
  line-height: calc(var(--sl-row-h) - 1px);
  padding: 0 var(--sl-cell-x);
  border-right: 1px solid var(--octans-border);
  border-bottom: 1px solid var(--octans-border);
  white-space: pre;
  overflow: hidden;
  display: flex;
  align-items: center;
}

.CText {
  overflow: hidden;
  text-overflow: ellipsis;
  flex: 1;
  min-width: 0;
}

.Cell.k-number {
  font-variant-numeric: tabular-nums;
}

.Cell.k-number .CText {
  text-align: right;
}

.Cell.k-null .CText {
  color: var(--octans-text-disabled);
  font-style: italic;
  font-size: 11px;
}

.Cell.k-blob .CText,
.Cell.k-file .CText {
  color: var(--octans-text-info);
  font-size: 11px;
}

.Cell.k-expr .CText {
  color: var(--octans-text-tertiary, var(--octans-text-info));
  font-family: var(--octans-font-mono);
  font-size: 11px;
}

.Cell.in-range,
.Row .Cell.in-range {
  background: var(--octans-surface-selected);
}

.Cell.focus {
  box-shadow: inset 0 0 0 2px var(--octans-primary);
}

.Grid:not(:focus-within) .Cell.focus {
  box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--octans-text-subdued) 60%, transparent);
}

/* staged edits */
.Row.inserted .Cell {
  background: var(--sl-inserted);
}

.Row.inserted .GCell {
  color: var(--octans-text-success);
  font-weight: 700;
}

.Row.deleted .Cell {
  background: var(--sl-deleted);
  text-decoration: line-through;
  color: var(--octans-text-subdued);
}

.Row.deleted .GCell {
  color: var(--octans-text-error);
}

.Row .Cell.edited {
  background: var(--sl-edited);
}

.Follow {
  display: none;
  flex: none;
  border: 0;
  background: transparent;
  color: var(--octans-text-info);
  padding: 0 0 0 4px;
  cursor: pointer;
  font-size: 14px;
  line-height: 1;
}

.Cell:hover .Follow {
  display: inline-flex;
}

.Loading {
  position: absolute;
  top: 9px;
  height: 8px;
  width: 50%;
  border-radius: 4px;
  background: linear-gradient(90deg, var(--octans-surface-hover), transparent);
}

.Editor {
  position: absolute;
  z-index: 5;
  font-size: var(--sl-grid-font);
  line-height: 18px;
  padding: 3px 7px;
  border: 2px solid var(--octans-primary);
  border-radius: 2px;
  background: var(--octans-surface);
  color: var(--octans-text);
  resize: none;
  outline: none;
  box-shadow: var(--octans-shadow-md);
  white-space: pre;
  overflow: auto;
}

.Empty {
  position: absolute;
  width: 100%;
  padding: 40px;
  text-align: center;
  color: var(--octans-text-subdued);
}
</style>
