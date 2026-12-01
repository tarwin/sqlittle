<script setup lang="ts">
// The conditions above a table's grid: column · operator · value rows, all
// ANDed, plus an optional raw WHERE expression for anything they can't say.
import { computed, ref } from 'vue'
import { Button, Select, TextField } from '@octans/ui'
import type { Filter, FilterOp } from '../shared/types'

const props = defineProps<{ columns: string[] }>()
const filters = defineModel<Filter[]>('filters', { required: true })
const where = defineModel<string>('where', { required: true })
const emit = defineEmits<{ apply: [] }>()

const OPS: { value: FilterOp; label: string; noValue?: boolean }[] = [
  { value: 'contains', label: 'contains' },
  { value: 'not contains', label: 'does not contain' },
  { value: '=', label: '=' },
  { value: '!=', label: '≠' },
  { value: '<', label: '<' },
  { value: '>', label: '>' },
  { value: '<=', label: '≤' },
  { value: '>=', label: '≥' },
  { value: 'starts', label: 'starts with' },
  { value: 'ends', label: 'ends with' },
  { value: 'like', label: 'LIKE' },
  { value: 'not like', label: 'NOT LIKE' },
  { value: 'in', label: 'in (a, b, …)' },
  { value: 'not in', label: 'not in (a, b, …)' },
  { value: 'null', label: 'is NULL', noValue: true },
  { value: 'not null', label: 'is not NULL', noValue: true },
  { value: 'empty', label: 'is empty', noValue: true },
  { value: 'not empty', label: 'is not empty', noValue: true },
]
const noValue = (op: FilterOp) => !!OPS.find((o) => o.value === op)?.noValue
const colOptions = computed(() => props.columns.map((c) => ({ label: c, value: c })))
const showWhere = ref(!!where.value)

function add() {
  filters.value = [...filters.value, { column: props.columns[0] ?? '', op: 'contains', value: '' }]
}
function remove(i: number) {
  filters.value = filters.value.filter((_, j) => j !== i)
  emit('apply')
}
function set(i: number, patch: Partial<Filter>) {
  filters.value = filters.value.map((f, j) => (j === i ? { ...f, ...patch } : f))
  if (patch.op !== undefined || patch.column !== undefined) emit('apply')
}
function clearAll() {
  filters.value = []
  where.value = ''
  emit('apply')
}

defineExpose({ add, toggleWhere: () => { showWhere.value = !showWhere.value } })
</script>

<template>
  <div class="FilterBar">
    <div v-for="(f, i) in filters" :key="i" class="FRow">
      <span class="FJoin">{{ i === 0 ? 'Where' : 'and' }}</span>
      <div class="FCol"><Select :model-value="f.column" :options="colOptions" @update:model-value="set(i, { column: $event })" /></div>
      <div class="FOp"><Select :model-value="f.op" :options="OPS" @update:model-value="set(i, { op: $event })" /></div>
      <div class="FVal">
        <TextField v-if="!noValue(f.op)" :model-value="f.value ?? ''" placeholder="value" monospace
          @update:model-value="set(i, { value: String($event ?? '') })" @keydown.enter="emit('apply')" />
      </div>
      <button class="sl-iconbtn" title="Remove this condition" @click="remove(i)">✕</button>
    </div>
    <div v-if="showWhere" class="FRow">
      <span class="FJoin">{{ filters.length ? 'and' : 'Where' }}</span>
      <div class="FWhere">
        <TextField v-model="where" monospace placeholder="any SQL expression, e.g. plays > 1000 AND title LIKE '%love%'"
          @keydown.enter="emit('apply')" />
      </div>
      <button class="sl-iconbtn" title="Remove the expression" @click="where = ''; showWhere = false; emit('apply')">✕</button>
    </div>
    <div class="FActions">
      <Button size="small" icon="mdi:plus" @click="add">Condition</Button>
      <Button size="small" icon="mdi:code-tags" :disabled="showWhere" @click="showWhere = true">SQL expression</Button>
      <span class="spacer" />
      <Button size="small" type="plain" :disabled="!filters.length && !where" @click="clearAll">Clear</Button>
      <Button size="small" type="primary" @click="emit('apply')">Apply</Button>
    </div>
  </div>
</template>

<style scoped>
.FilterBar {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--octans-border);
  background: var(--octans-surface-sunken, var(--octans-surface));
}

.FRow {
  display: flex;
  align-items: center;
  gap: 6px;
}

.FJoin {
  width: 44px;
  text-align: right;
  font-size: 12px;
  color: var(--octans-text-subdued);
}

.FCol {
  width: 180px;
}

.FOp {
  width: 160px;
}

.FVal,
.FWhere {
  flex: 1;
  min-width: 120px;
}

.FActions {
  display: flex;
  gap: 6px;
  padding-left: 50px;
}

.spacer {
  flex: 1;
}
</style>
