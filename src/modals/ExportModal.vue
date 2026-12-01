<script setup lang="ts">
// Export a table (as filtered in its tab, or whole), a query's results, or
// the whole database as an SQL dump.
import { computed, ref } from 'vue'
import { Checkbox, Modal, ModalSection, SegmentedControl, Select, TextField, toast } from '@octans/ui'
import type { ExportFormat, RowsRequest } from '../shared/types'
import { api, errText } from '../lib/api'
import { state, tables } from '../lib/store'

const props = defineProps<{
  table?: string
  rows?: Omit<RowsRequest, 'table' | 'limit' | 'offset' | 'withCount'>
  filtered?: boolean
  sql?: string
  dump?: boolean
}>()
const emit = defineEmits<{ close: [] }>()

type What = 'table' | 'query' | 'dump'
const what = ref<What>(props.dump ? 'dump' : props.sql ? 'query' : 'table')
const table = ref(props.table ?? tables.value[0]?.name ?? '')
const onlyFiltered = ref(!!props.filtered)
const format = ref<ExportFormat>('csv')
const header = ref(true)
const nullText = ref('')
const dumpTables = ref<string[] | null>(null) // null = all
const busy = ref(false)

const FORMATS: { value: ExportFormat; label: string; ext: string }[] = [
  { value: 'csv', label: 'CSV', ext: 'csv' },
  { value: 'tsv', label: 'TSV', ext: 'tsv' },
  { value: 'json', label: 'JSON', ext: 'json' },
  { value: 'jsonl', label: 'JSON Lines', ext: 'jsonl' },
  { value: 'sql', label: 'SQL INSERTs', ext: 'sql' },
  { value: 'markdown', label: 'Markdown', ext: 'md' },
  { value: 'html', label: 'HTML', ext: 'html' },
]
const whatOptions = computed(() => [
  { value: 'table', label: 'A table' },
  ...(props.sql ? [{ value: 'query', label: 'Query results' }] : []),
  { value: 'dump', label: 'Whole database (SQL)' },
])
const tableOptions = computed(() => tables.value.map((t) => ({ label: t.name, value: t.name })))
const textual = computed(() => format.value === 'csv' || format.value === 'tsv' || format.value === 'markdown' || format.value === 'html')

function toggleDumpTable(name: string, on: boolean) {
  const all = tables.value.filter((t) => t.type !== 'view').map((t) => t.name)
  const cur = new Set(dumpTables.value ?? all)
  if (on) cur.add(name); else cur.delete(name)
  dumpTables.value = cur.size === all.length ? null : [...cur]
}

async function go() {
  const base = what.value === 'dump' ? state.db?.name.replace(/\.\w+$/, '') ?? 'dump' : what.value === 'table' ? table.value : 'results'
  const ext = what.value === 'dump' ? 'sql' : FORMATS.find((f) => f.value === format.value)!.ext
  const path = await tiny.dialog.saveFile({ types: [ext], name: `${base}.${ext}` })
  if (!path) return
  busy.value = true
  try {
    let msg: string
    if (what.value === 'dump') {
      const r = await api.dump(path, dumpTables.value ?? undefined)
      msg = `${r.tables} table${r.tables === 1 ? '' : 's'}`
    } else {
      const r = await api.export({
        path, format: format.value, header: header.value, nullText: nullText.value,
        ...(what.value === 'table'
          ? { table: table.value, rows: onlyFiltered.value && table.value === props.table && props.rows ? { ...props.rows, table: table.value } : undefined }
          : { sql: props.sql }),
      })
      msg = `${r.rows.toLocaleString()} row${r.rows === 1 ? '' : 's'}`
    }
    toast({ title: 'Exported ' + msg, content: path.split(/[\\/]/).pop(), tone: 'success', actions: [{ label: 'Show in Finder', onAction: () => void tiny.app.shell.reveal(path) }] })
    emit('close')
  } catch (e) {
    toast({ title: 'Export failed', content: errText(e), tone: 'error' })
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Modal :visible="true" title="Export" :dialog-style="{ width: '560px' }"
    :primary-action="{ label: busy ? 'Exporting…' : 'Export…', loading: busy, disabled: what === 'table' && !table, onAction: go }"
    :secondary-actions="[{ label: 'Cancel', onAction: () => emit('close') }]" @close="emit('close')">
    <ModalSection>
      <div class="Form">
        <SegmentedControl v-model="what" :options="whatOptions" full-width />

        <template v-if="what === 'table'">
          <Select v-model="table" label="Table" :options="tableOptions" />
          <Checkbox v-if="filtered && table === props.table" v-model="onlyFiltered" label="Only the rows matching the current filter and search" />
        </template>
        <p v-else-if="what === 'query'" class="mono Sql">{{ sql }}</p>

        <template v-if="what !== 'dump'">
          <Select v-model="format" label="Format" :options="FORMATS" />
          <div class="Row">
            <Checkbox v-if="format === 'csv' || format === 'tsv'" v-model="header" label="Column names in the first row" />
            <div v-if="textual" class="Null"><TextField v-model="nullText" label="Write NULL as" placeholder="(empty)" /></div>
          </div>
          <p class="subdued Help">Blobs export as hex in text formats and base64 in JSON. Large exports stream to disk.</p>
        </template>
        <template v-else>
          <p class="subdued Help">CREATE statements and INSERTs for every row, in one transaction — like <code>sqlite3 .dump</code>. Run it with File › Run SQL File to rebuild the database.</p>
          <div class="Tables">
            <Checkbox v-for="t in tables.filter((x) => x.type !== 'view')" :key="t.name" :model-value="!dumpTables || dumpTables.includes(t.name)"
              :label="t.name" @update:model-value="toggleDumpTable(t.name, !!$event)" />
          </div>
        </template>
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

.Row {
  display: flex;
  align-items: flex-end;
  gap: 16px;
}

.Null {
  width: 160px;
}

.Help {
  margin: 0;
  font-size: 12.5px;
}

.Sql {
  margin: 0;
  font-size: 12px;
  padding: 8px;
  max-height: 100px;
  overflow: auto;
  white-space: pre-wrap;
  background: var(--octans-surface-sunken, var(--octans-surface));
  border-radius: var(--octans-radius-field);
}

.Tables {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  max-height: 220px;
  overflow: auto;
}
</style>
