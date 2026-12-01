<script setup lang="ts">
// CSV/TSV into a new table (names and types guessed, all editable) or onto
// an existing one (each file column mapped to a table column, or skipped).
import { computed, onMounted, ref, watch } from 'vue'
import { Button, Checkbox, Modal, ModalSection, SegmentedControl, Select, TextField, toast } from '@octans/ui'
import type { CsvPreview } from '../shared/types'
import { api, errText } from '../lib/api'
import { openTable, refreshSchema, dataChanged, tables, tableByName } from '../lib/store'
import { SQL_TYPES } from '../lib/sqlCompletions'

const props = defineProps<{ path?: string; table?: string }>()
const emit = defineEmits<{ close: [] }>()

const path = ref(props.path ?? '')
const preview = ref<CsvPreview | null>(null)
const delimiter = ref('')
const header = ref(true)
const emptyAsNull = ref(true)
const target = ref<'new' | 'existing'>(props.table ? 'existing' : 'new')
const newName = ref('')
const existing = ref(props.table ?? tables.value.find((t) => t.type === 'table')?.name ?? '')
const cols = ref<{ name: string; type: string; include: boolean; map: string }[]>([])
const busy = ref(false)
const error = ref<string | null>(null)

async function pick() {
  const p = await tiny.dialog.openFile({ types: ['csv', 'tsv', 'txt'] })
  if (p) { path.value = p; await load() }
}

function sanitize(s: string, i: number) {
  const t = s.trim().replace(/\s+/g, '_').replace(/[^\w]/g, '').replace(/^(\d)/, '_$1')
  return t || `column${i + 1}`
}

async function load() {
  if (!path.value) return
  error.value = null
  try {
    const p = await api.csvPreview(path.value, delimiter.value || undefined)
    preview.value = p
    delimiter.value = p.delimiter
    if (!newName.value) newName.value = sanitize(path.value.split(/[\\/]/).pop()!.replace(/\.\w+$/, ''), 0).toLowerCase()
    remap()
  } catch (e) {
    error.value = errText(e)
  }
}

function remap() {
  const p = preview.value
  if (!p) return
  const width = Math.max(p.header.length, ...p.rows.map((r) => r.length))
  const names = header.value ? p.header : Array.from({ length: width }, (_, i) => `column${i + 1}`)
  const targetCols = tableByName(existing.value)?.columns.map((c) => c.name) ?? []
  cols.value = Array.from({ length: width }, (_, i) => {
    const name = sanitize(names[i] ?? '', i)
    const match = targetCols.find((c) => c.toLowerCase() === name.toLowerCase()) ?? targetCols[i] ?? ''
    return { name, type: p.types[i] ?? 'TEXT', include: true, map: match }
  })
}

watch(header, remap)
watch(existing, remap)
watch(delimiter, (d, old) => { if (old && d !== old) void load() })
onMounted(() => { if (path.value) void load() })

const bodyRows = computed(() => (preview.value ? (header.value ? preview.value.rows : [preview.value.header, ...preview.value.rows]).slice(0, 8) : []))
const totalRows = computed(() => (preview.value ? preview.value.totalRows + (header.value ? 0 : 1) : 0))
const tableOptions = computed(() => tables.value.filter((t) => t.type === 'table').map((t) => ({ label: t.name, value: t.name })))
const targetColOptions = computed(() => [{ label: '— skip —', value: '' }, ...(tableByName(existing.value)?.columns.map((c) => ({ label: c.name, value: c.name })) ?? [])])
const typeOptions = SQL_TYPES.map((t) => ({ label: t, value: t }))
const delimOptions = [{ label: 'Comma ,', value: ',' }, { label: 'Tab ⇥', value: '\t' }, { label: 'Semicolon ;', value: ';' }, { label: 'Pipe |', value: '|' }]

const nameTaken = computed(() => target.value === 'new' && !!tableByName(newName.value))
const canImport = computed(() => !!preview.value && !busy.value && (target.value === 'new'
  ? !!newName.value.trim() && !nameTaken.value && cols.value.some((c) => c.include)
  : !!existing.value && cols.value.some((c) => c.map)))

async function go() {
  if (!canImport.value) return
  busy.value = true
  try {
    const isNew = target.value === 'new'
    const table = isNew ? newName.value.trim() : existing.value
    const r = await api.importCsv({
      path: path.value, table, create: isNew, delimiter: delimiter.value, header: header.value, emptyAsNull: emptyAsNull.value,
      columns: cols.value.map((c) => (isNew ? (c.include ? { name: c.name, type: c.type } : null) : (c.map ? { name: c.map, type: '' } : null))),
    })
    await refreshSchema()
    dataChanged()
    toast({ title: `Imported ${r.rows.toLocaleString()} rows into ${table}`, content: `${Math.round(r.ms)} ms`, tone: 'success' })
    openTable(table, { pin: true })
    emit('close')
  } catch (e) {
    error.value = errText(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Modal :visible="true" title="Import CSV" :dialog-style="{ width: '820px' }"
    :primary-action="{ label: busy ? 'Importing…' : `Import ${totalRows ? totalRows.toLocaleString() + ' rows' : ''}`, disabled: !canImport, loading: busy, onAction: go }"
    :secondary-actions="[{ label: 'Cancel', onAction: () => emit('close') }]" @close="emit('close')">
    <ModalSection>
      <div class="Form">
        <div class="File">
          <TextField :model-value="path" label="File" readonly placeholder="Choose a CSV or TSV file" monospace />
          <Button @click="pick">Choose…</Button>
        </div>

        <template v-if="preview">
          <div class="Opts">
            <div class="W180"><Select v-model="delimiter" label="Separator" :options="delimOptions" /></div>
            <Checkbox v-model="header" label="First row is column names" />
            <Checkbox v-model="emptyAsNull" label="Empty fields become NULL" />
          </div>

          <div class="Target">
            <SegmentedControl v-model="target" :options="[{ value: 'new', label: 'New table' }, { value: 'existing', label: 'Existing table' }]" />
            <div v-if="target === 'new'" class="W240"><TextField v-model="newName" placeholder="table name" :error="nameTaken ? 'A table with this name exists' : false" /></div>
            <div v-else class="W240"><Select v-model="existing" :options="tableOptions" /></div>
          </div>

          <div class="Preview">
            <table>
              <thead>
                <tr>
                  <th v-for="(c, i) in cols" :key="i">
                    <template v-if="target === 'new'">
                      <div class="ColHead">
                        <input type="checkbox" v-model="c.include" :title="c.include ? 'Import this column' : 'Skip this column'" />
                        <input v-model="c.name" class="mono ColName" :disabled="!c.include" spellcheck="false" />
                      </div>
                      <select v-model="c.type" class="ColType" :disabled="!c.include">
                        <option v-for="t in typeOptions" :key="t.value" :value="t.value">{{ t.label }}</option>
                      </select>
                    </template>
                    <template v-else>
                      <div class="subdued small">{{ c.name }} →</div>
                      <select v-model="c.map" class="ColType">
                        <option v-for="t in targetColOptions" :key="t.value" :value="t.value">{{ t.label }}</option>
                      </select>
                    </template>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(r, i) in bodyRows" :key="i">
                  <td v-for="(_, j) in cols" :key="j" :class="{ off: target === 'new' ? !cols[j].include : !cols[j].map }">{{ r[j] ?? '' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="subdued small">{{ totalRows.toLocaleString() }} rows · showing the first {{ bodyRows.length }}. The import runs in one transaction.</p>
        </template>
        <p v-if="error" class="Err mono">{{ error }}</p>
      </div>
    </ModalSection>
  </Modal>
</template>

<style scoped>
.Form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.File {
  display: flex;
  align-items: flex-end;
  gap: 8px;
}

.File > :first-child {
  flex: 1;
}

.Opts,
.Target {
  display: flex;
  align-items: flex-end;
  gap: 18px;
}

.W180 {
  width: 180px;
}

.W240 {
  width: 240px;
}

.Preview {
  max-height: 300px;
  overflow: auto;
  border: 1px solid var(--octans-border);
  border-radius: var(--octans-radius-field);
}

table {
  border-collapse: collapse;
  font-size: 12px;
  min-width: 100%;
}

th {
  position: sticky;
  top: 0;
  background: var(--octans-surface-sunken, var(--octans-surface));
  padding: 6px;
  text-align: left;
  border-bottom: 1px solid var(--octans-border);
  border-right: 1px solid var(--octans-border);
  vertical-align: top;
  min-width: 120px;
}

td {
  padding: 4px 8px;
  border-bottom: 1px solid var(--octans-border);
  border-right: 1px solid var(--octans-border);
  white-space: nowrap;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
}

td.off {
  color: var(--octans-text-disabled);
  text-decoration: line-through;
}

.ColHead {
  display: flex;
  align-items: center;
  gap: 4px;
}

.ColName,
.ColType {
  font: inherit;
  font-size: 12px;
  color: var(--octans-text);
  background: var(--octans-surface);
  border: 1px solid var(--octans-border);
  border-radius: 4px;
  padding: 2px 4px;
  width: 100%;
  margin-top: 4px;
}

.ColHead .ColName {
  margin-top: 0;
}

.small {
  font-size: 12px;
  margin: 0;
}

.Err {
  color: var(--octans-text-error);
  font-size: 12px;
  margin: 0;
  white-space: pre-wrap;
}
</style>
