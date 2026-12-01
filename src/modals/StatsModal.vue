<script setup lang="ts">
// Column statistics: counts, NULLs, distinct values, range, stored types
// and the most common values (click one to filter the table by it).
import { computed, onMounted, ref } from 'vue'
import { Modal, ModalSection, Spinner } from '@octans/ui'
import type { CellValue } from '../shared/types'
import { api, errText } from '../lib/api'
import { openTable } from '../lib/store'
import { display, fmtMs, ident } from '../lib/values'

const props = defineProps<{ table: string; column: string }>()
const emit = defineEmits<{ close: [] }>()

const loading = ref(true)
const error = ref<string | null>(null)
const summary = ref<Record<string, CellValue>>({})
const types = ref<{ type: string; n: number }[]>([])
const top = ref<{ value: CellValue; n: number }[]>([])
const ms = ref(0)

onMounted(async () => {
  const t = ident(props.table)
  const c = ident(props.column)
  const r = await api.query([
    `SELECT count(*) AS total, count(${c}) AS nonnull, count(DISTINCT ${c}) AS distinct_values,
       min(${c}) AS min, max(${c}) AS max,
       avg(CASE WHEN typeof(${c}) IN ('integer','real') THEN ${c} END) AS avg,
       sum(CASE WHEN typeof(${c}) IN ('integer','real') THEN ${c} END) AS sum,
       min(length(${c})) AS min_len, max(length(${c})) AS max_len, avg(length(${c})) AS avg_len,
       sum(CASE WHEN ${c} = '' THEN 1 ELSE 0 END) AS empty
     FROM ${t}`,
    `SELECT typeof(${c}) AS type, count(*) AS n FROM ${t} GROUP BY 1 ORDER BY 2 DESC`,
    `SELECT ${c} AS value, count(*) AS n FROM ${t} GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 50`,
  ], 100).catch((e) => { error.value = errText(e); return null })
  loading.value = false
  if (!r) return
  const bad = r.results.find((x) => x.kind === 'error')
  if (bad) { error.value = bad.error ?? 'failed'; return }
  const [s, ty, tp] = r.results
  summary.value = Object.fromEntries(s.columns!.map((k, i) => [k, s.rows![0][i]]))
  types.value = ty.rows!.map((x) => ({ type: String(x[0]), n: Number(x[1]) }))
  top.value = tp.rows!.map((x) => ({ value: x[0], n: Number(x[1]) }))
  ms.value = r.results.reduce((a, x) => a + (x.ms ?? 0), 0)
})

const total = computed(() => Number(summary.value.total ?? 0))
const pct = (n: number) => (total.value ? (100 * n / total.value) : 0)
const num = (v: CellValue | undefined, digits = 2) => (typeof v === 'number' ? (Number.isInteger(v) ? v.toLocaleString() : v.toLocaleString(undefined, { maximumFractionDigits: digits })) : v == null ? '—' : display(v))
const tiles = computed(() => {
  const s = summary.value
  const nulls = total.value - Number(s.nonnull ?? 0)
  return [
    { k: 'Rows', v: num(s.total) },
    { k: 'NULL', v: `${num(nulls)} (${pct(nulls).toFixed(1)}%)` },
    { k: 'Distinct', v: num(s.distinct_values) },
    { k: 'Empty text', v: num(s.empty) },
    { k: 'Min', v: num(s.min) },
    { k: 'Max', v: num(s.max) },
    { k: 'Average', v: num(s.avg) },
    { k: 'Sum', v: num(s.sum) },
    { k: 'Length', v: s.min_len == null ? '—' : `${num(s.min_len)} – ${num(s.max_len)} (avg ${num(s.avg_len, 1)})` },
  ]
})
const maxTop = computed(() => Math.max(1, ...top.value.map((x) => x.n)))

function filterBy(v: CellValue) {
  openTable(props.table, { pin: true, filters: [v === null ? { column: props.column, op: 'null', value: '' } : { column: props.column, op: '=', value: display(v) }] })
  emit('close')
}
</script>

<template>
  <Modal :visible="true" :title="`${table}.${column}`" :dialog-style="{ width: '640px' }"
    :secondary-actions="[{ label: 'Close', onAction: () => emit('close') }]" @close="emit('close')">
    <ModalSection>
      <div v-if="loading" class="Center"><Spinner /></div>
      <p v-else-if="error" class="Err mono">{{ error }}</p>
      <template v-else>
        <div class="Tiles">
          <div v-for="t in tiles" :key="t.k" class="Tile"><span class="subdued">{{ t.k }}</span><strong class="tabular ellipsis" :title="t.v">{{ t.v }}</strong></div>
        </div>
        <h4>Stored types</h4>
        <div class="Types">
          <div v-for="t in types" :key="t.type" class="TBar" :class="'t-' + t.type" :style="{ flexGrow: t.n }" :title="`${t.type}: ${t.n.toLocaleString()}`" />
        </div>
        <div class="TLegend">
          <span v-for="t in types" :key="t.type"><i :class="'t-' + t.type" /> {{ t.type }} {{ pct(t.n).toFixed(1) }}%</span>
        </div>
        <h4>Most common values</h4>
        <div class="Top">
          <div v-for="(t, i) in top" :key="i" class="TRow" title="Filter the table by this value" @click="filterBy(t.value)">
            <span class="mono ellipsis Val" :class="{ subdued: t.value === null }">{{ t.value === null ? 'NULL' : display(t.value) || '(empty)' }}</span>
            <span class="Bar"><span :style="{ width: (100 * t.n / maxTop) + '%' }" /></span>
            <span class="tabular N">{{ t.n.toLocaleString() }}</span>
          </div>
        </div>
        <p class="subdued Foot">Computed over the whole table in {{ fmtMs(ms) }}.</p>
      </template>
    </ModalSection>
  </Modal>
</template>

<style scoped>
.Center { display: flex; justify-content: center; padding: 40px; }
.Err { color: var(--octans-text-error); font-size: 12px; white-space: pre-wrap; }
.Tiles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.Tile { display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; border: 1px solid var(--octans-border); border-radius: var(--octans-radius-field); min-width: 0; font-size: 12px; }
.Tile strong { font-size: 14px; }
h4 { margin: 18px 0 6px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--octans-text-subdued); }
.Types { display: flex; height: 10px; border-radius: 5px; overflow: hidden; gap: 1px; }
.TBar { min-width: 2px; }
.TLegend { display: flex; flex-wrap: wrap; gap: 12px; font-size: 12px; margin-top: 6px; }
.TLegend i { display: inline-block; width: 9px; height: 9px; border-radius: 2px; vertical-align: -1px; }
.t-integer { background: var(--octans-info, #4a8fd8); }
.t-real { background: var(--octans-success, #3a9a62); }
.t-text { background: var(--octans-primary); }
.t-blob { background: var(--octans-warning, #d8a23a); }
.t-null { background: var(--octans-border-strong, #999); }
.Top { display: flex; flex-direction: column; gap: 2px; max-height: 230px; overflow: auto; }
.TRow { display: grid; grid-template-columns: minmax(0, 1fr) 160px 70px; gap: 10px; align-items: center; font-size: 12.5px; padding: 3px 6px; border-radius: 4px; }
.TRow:hover { background: var(--octans-surface-hover); }
.Bar { height: 8px; background: var(--octans-surface-hover); border-radius: 4px; overflow: hidden; }
.Bar span { display: block; height: 100%; background: color-mix(in srgb, var(--octans-primary) 70%, transparent); }
.N { text-align: right; }
.Foot { font-size: 11.5px; margin: 12px 0 0; }
</style>
