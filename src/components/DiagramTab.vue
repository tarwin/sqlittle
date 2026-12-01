<script setup lang="ts">
// The schema as boxes and foreign-key lines. Tables start in columns by how
// many references deep they are; drag them where you like (remembered per
// database), drag the background to pan, pinch or ⌘-scroll to zoom.
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { Icon } from '@octans/ui'
import type { TableInfo } from '../shared/types'
import { openTable, schema, state } from '../lib/store'

const props = defineProps<{ active?: boolean }>()

const W = 220
const ROW = 20
const HEAD = 30
const GAP_X = 90
const GAP_Y = 36

const showViews = ref(false)
const pos = reactive<Record<string, { x: number; y: number }>>({})
const view = reactive({ x: 40, y: 40, k: 1 })
const svg = ref<SVGSVGElement>()
const hover = ref<string | null>(null)

const list = computed(() => schema.value.tables.filter((t) => showViews.value || t.type !== 'view'))
const height = (t: TableInfo) => HEAD + Math.max(1, t.columns.filter((c) => c.hidden !== 1).length) * ROW + 6
const storeKey = computed(() => 'diagram:' + (state.db?.path ?? ''))

function autoLayout(keep = true) {
  const names = new Set(list.value.map((t) => t.name))
  const depth = new Map<string, number>()
  const visit = (t: TableInfo, seen: Set<string>): number => {
    if (depth.has(t.name)) return depth.get(t.name)!
    if (seen.has(t.name)) return 0
    seen.add(t.name)
    const parents = t.fks.map((f) => f.table).filter((p) => p !== t.name && names.has(p))
    const d = parents.length ? 1 + Math.max(...parents.map((p) => visit(list.value.find((x) => x.name === p)!, seen))) : 0
    depth.set(t.name, d)
    return d
  }
  for (const t of list.value) visit(t, new Set())
  const cols: TableInfo[][] = []
  for (const t of list.value) (cols[depth.get(t.name)!] ??= []).push(t)
  // Centre each column against the tallest, so short columns don't hug the top.
  const colH = cols.map((col) => (col ?? []).reduce((h, t) => h + height(t) + GAP_Y, -GAP_Y))
  const tallest = Math.max(0, ...colH)
  cols.forEach((col, ci) => {
    let y = Math.round((tallest - colH[ci]) / 2)
    for (const t of col) {
      if (!keep || !pos[t.name]) pos[t.name] = { x: ci * (W + GAP_X), y }
      y += height(t) + GAP_Y
    }
  })
}

async function load() {
  for (const k of Object.keys(pos)) delete pos[k]
  const saved = (await tiny.store.get(storeKey.value).catch(() => null)) as Record<string, { x: number; y: number }> | null
  if (saved && Object.keys(saved).length) Object.assign(pos, saved)
  autoLayout(!!saved)
  needsFit = true
  fitWhenVisible()
}
onMounted(load)
watch(() => state.db?.path, load)
watch(list, () => autoLayout())

let saveTimer: ReturnType<typeof setTimeout> | undefined
function persist() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => void tiny.store.set(storeKey.value, JSON.parse(JSON.stringify(pos))), 400)
}

function reset() {
  for (const k of Object.keys(pos)) delete pos[k]
  autoLayout(false)
  fit()
  persist()
}

let needsFit = true
/** Fit once the pane is actually on screen (a hidden v-show pane measures 0×0). */
function fitWhenVisible() {
  if (!needsFit || !props.active) return
  requestAnimationFrame(() => { if (fit()) needsFit = false })
}

function fit(): boolean {
  const el = svg.value
  if (!el || !list.value.length) return false
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const t of list.value) {
    const p = pos[t.name]
    if (!p) continue
    x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y)
    x1 = Math.max(x1, p.x + W); y1 = Math.max(y1, p.y + height(t))
  }
  const r = el.getBoundingClientRect()
  if (r.width < 100 || r.height < 100 || !isFinite(x0)) return false
  const k = Math.min(1.25, (r.width - 60) / (x1 - x0), (r.height - 60) / (y1 - y0))
  view.k = Math.max(0.2, k)
  view.x = (r.width - (x1 - x0) * view.k) / 2 - x0 * view.k
  view.y = (r.height - (y1 - y0) * view.k) / 2 - y0 * view.k
  return true
}
watch(() => props.active, fitWhenVisible, { immediate: true })

// ── dragging & panning ───────────────────────────────────────────────────
let drag: { name: string | null; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null = null
function down(e: PointerEvent, name: string | null) {
  if (e.button !== 0) return
  const o = name ? pos[name] : view
  drag = { name, sx: e.clientX, sy: e.clientY, ox: o.x, oy: o.y, moved: false }
  ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
  e.stopPropagation()
}
function move(e: PointerEvent) {
  if (!drag) return
  const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy
  if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true
  if (drag.name) {
    pos[drag.name] = { x: Math.round((drag.ox + dx / view.k) / 10) * 10, y: Math.round((drag.oy + dy / view.k) / 10) * 10 }
  } else {
    view.x = drag.ox + dx
    view.y = drag.oy + dy
  }
}
function up() {
  if (drag?.name && drag.moved) persist()
  drag = null
}
function dbl(name: string) { openTable(name, { pin: true }) }
function wheel(e: WheelEvent) {
  e.preventDefault()
  if (e.ctrlKey || e.metaKey) {
    const r = svg.value!.getBoundingClientRect()
    const mx = e.clientX - r.left, my = e.clientY - r.top
    const k = Math.min(3, Math.max(0.15, view.k * Math.exp(-e.deltaY * 0.01)))
    view.x = mx - (mx - view.x) * (k / view.k)
    view.y = my - (my - view.y) * (k / view.k)
    view.k = k
  } else {
    view.x -= e.deltaX
    view.y -= e.deltaY
  }
}
function zoom(f: number) {
  const r = svg.value!.getBoundingClientRect()
  const k = Math.min(3, Math.max(0.15, view.k * f))
  view.x = r.width / 2 - (r.width / 2 - view.x) * (k / view.k)
  view.y = r.height / 2 - (r.height / 2 - view.y) * (k / view.k)
  view.k = k
}

// ── edges ─────────────────────────────────────────────────────────────────
const colY = (t: TableInfo, col: string) => {
  const i = t.columns.filter((c) => c.hidden !== 1).findIndex((c) => c.name === col)
  return HEAD + (i < 0 ? 0 : i) * ROW + ROW / 2
}
const edges = computed(() => {
  const out: { key: string; d: string; from: string; to: string; label: string }[] = []
  for (const t of list.value) {
    const a = pos[t.name]
    if (!a) continue
    for (const f of t.fks) {
      const target = list.value.find((x) => x.name === f.table)
      const b = target && pos[target.name]
      if (!target || !b) continue
      const y1 = a.y + colY(t, f.from[0])
      const toCol = f.to[0] ?? target.columns.find((c) => c.pk)?.name ?? ''
      const y2 = b.y + colY(target, toCol)
      let d: string
      if (target === t) {
        const x = a.x + W
        d = `M${x},${y1} C${x + 50},${y1} ${x + 50},${y2} ${x},${y2}`
      } else {
        const rightward = b.x > a.x + W / 2
        const leftward = b.x + W < a.x + W / 2
        const x1 = rightward ? a.x + W : a.x
        const x2 = rightward ? b.x : leftward ? b.x + W : b.x
        const c = Math.max(40, Math.abs(x2 - x1) / 2)
        const s1 = rightward ? 1 : -1
        const s2 = rightward ? -1 : leftward ? 1 : -1
        d = `M${x1},${y1} C${x1 + s1 * c},${y1} ${x2 + s2 * c},${y2} ${x2},${y2}`
      }
      out.push({ key: `${t.name}.${f.id}.${f.from.join()}`, d, from: t.name, to: target.name, label: `${t.name}.${f.from.join(', ')} → ${target.name}.${f.to.join(', ') || toCol}` })
    }
  }
  return out
})
const lit = (e: { from: string; to: string }) => hover.value === e.from || hover.value === e.to
const fkCols = (t: TableInfo) => new Set(t.fks.flatMap((f) => f.from))
</script>

<template>
  <div class="Diagram">
    <div class="sl-toolbar Bar">
      <button class="sl-iconbtn" title="Zoom out" @click="zoom(1 / 1.2)"><Icon icon="mdi:minus" /></button>
      <span class="tabular subdued Z">{{ Math.round(view.k * 100) }}%</span>
      <button class="sl-iconbtn" title="Zoom in" @click="zoom(1.2)"><Icon icon="mdi:plus" /></button>
      <button class="sl-iconbtn" title="Fit everything" @click="fit"><Icon icon="mdi:fit-to-screen-outline" /> Fit</button>
      <span class="sl-sep" />
      <button class="sl-iconbtn" title="Lay the tables out again" @click="reset"><Icon icon="mdi:auto-fix" /> Tidy</button>
      <button class="sl-iconbtn" :class="{ 'is-on': showViews }" @click="showViews = !showViews"><Icon icon="mdi:eye-outline" /> Views</button>
      <span class="spacer" />
      <span class="subdued Help">Drag tables · drag the background to pan · ⌘-scroll to zoom · double-click to open</span>
    </div>
    <svg ref="svg" class="Canvas" @pointerdown="down($event, null)" @pointermove="move" @pointerup="up" @wheel="wheel">
      <defs>
        <marker id="sl-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="currentColor" />
        </marker>
        <pattern id="sl-dots" width="20" height="20" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r="1" class="Dot" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#sl-dots)" />
      <g :transform="`translate(${view.x},${view.y}) scale(${view.k})`">
        <path v-for="e in edges" :key="e.key" :d="e.d" class="Edge" :class="{ lit: lit(e) }" marker-end="url(#sl-arrow)"><title>{{ e.label }}</title></path>
        <g v-for="t in list" v-show="pos[t.name]" :key="t.name" :transform="`translate(${pos[t.name]?.x ?? 0},${pos[t.name]?.y ?? 0})`"
          class="Box" :class="{ view: t.type === 'view', hov: hover === t.name }"
          @pointerdown="down($event, t.name)" @dblclick="dbl(t.name)" @mouseenter="hover = t.name" @mouseleave="hover = null">
          <rect :width="W" :height="height(t)" rx="8" class="Card" />
          <path :d="`M0,8 a8,8 0 0 1 8,-8 h${W - 16} a8,8 0 0 1 8,8 v${HEAD - 8} h-${W} z`" class="Head" />
          <text x="12" y="20" class="Title">{{ t.name.length > 24 ? t.name.slice(0, 23) + '…' : t.name }}</text>
          <text :x="W - 10" y="20" class="Count" text-anchor="end">{{ t.type === 'view' ? 'view' : (state.counts[t.name] ?? '').toLocaleString() }}</text>
          <g v-for="(c, i) in t.columns.filter((x) => x.hidden !== 1)" :key="c.name" :transform="`translate(0,${HEAD + i * ROW})`">
            <text x="12" y="14" class="Col" :class="{ pk: c.pk, fk: fkCols(t).has(c.name) }">{{ c.pk ? '🔑 ' : fkCols(t).has(c.name) ? '↗ ' : '' }}{{ c.name.length > 20 ? c.name.slice(0, 19) + '…' : c.name }}</text>
            <text :x="W - 10" y="14" class="Type" text-anchor="end">{{ (c.type || '').toLowerCase().slice(0, 12) }}</text>
          </g>
        </g>
      </g>
    </svg>
    <div v-if="!list.length" class="Empty subdued">No tables to draw.</div>
  </div>
</template>

<style scoped>
.Diagram { height: 100%; display: flex; flex-direction: column; position: relative; }
.Bar { border-bottom: 1px solid var(--octans-border); }
.Z { font-size: 11.5px; min-width: 38px; text-align: center; }
.Help { font-size: 11.5px; }
.Canvas { flex: 1; min-height: 0; width: 100%; background: var(--octans-surface-app); cursor: grab; touch-action: none; user-select: none; }
.Canvas:active { cursor: grabbing; }
.Dot { fill: var(--octans-border); }
.Edge { fill: none; stroke: var(--octans-text-disabled); stroke-width: 1.5; color: var(--octans-text-disabled); }
.Edge.lit { stroke: var(--octans-primary); color: var(--octans-primary); stroke-width: 2.2; }
.Box { cursor: move; }
.Card { fill: var(--octans-surface); stroke: var(--octans-border-strong, var(--octans-border)); filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.08)); }
.Box.hov .Card { stroke: var(--octans-primary); }
.Head { fill: color-mix(in srgb, var(--octans-primary) 14%, var(--octans-surface)); }
.Box.view .Head { fill: color-mix(in srgb, var(--octans-info, #4a8fd8) 14%, var(--octans-surface)); }
.Title { font-size: 13px; font-weight: 600; fill: var(--octans-text); }
.Count { font-size: 11px; fill: var(--octans-text-subdued); }
.Col { font-size: 12px; fill: var(--octans-text); }
.Col.pk { font-weight: 600; }
.Col.fk { fill: var(--octans-text-info); }
.Type { font-size: 10.5px; fill: var(--octans-text-subdued); font-family: var(--octans-font-mono); }
.Empty { position: absolute; inset: 40px 0 0; display: flex; align-items: center; justify-content: center; pointer-events: none; }
</style>
