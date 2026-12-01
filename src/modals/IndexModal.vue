<script setup lang="ts">
// CREATE INDEX: pick a table, tick columns (order is the order you tick
// them), optionally UNIQUE and a WHERE clause for a partial index.
import { computed, ref, watch } from 'vue'
import { Checkbox, Modal, ModalSection, Select, TextField } from '@octans/ui'
import { runDdl } from '../lib/ddl'
import { tableByName, tables } from '../lib/store'
import { ident } from '../lib/values'
import SqlEditor from '../components/SqlEditor.vue'

const props = defineProps<{ table?: string; columns?: string[] }>()
const emit = defineEmits<{ close: [] }>()

const table = ref(props.table ?? tables.value.find((t) => t.type === 'table')?.name ?? '')
const picked = ref<string[]>([...(props.columns ?? [])])
const desc = ref(new Set<string>())
const unique = ref(false)
const where = ref('')
const name = ref('')
const nameEdited = ref(false)
const busy = ref(false)

const cols = computed(() => tableByName(table.value)?.columns.filter((c) => c.hidden !== 1).map((c) => c.name) ?? [])
const tableOptions = computed(() => tables.value.filter((t) => t.type === 'table').map((t) => ({ label: t.name, value: t.name })))
watch(table, () => { picked.value = []; desc.value = new Set() })
watch([table, picked, unique], () => {
  if (!nameEdited.value) name.value = `${table.value}_${picked.value.join('_') || 'idx'}${unique.value ? '_unique' : ''}`.replace(/[^\w]/g, '_')
}, { immediate: true, deep: true })

function toggle(c: string, on: boolean) {
  picked.value = on ? [...picked.value, c] : picked.value.filter((x) => x !== c)
}
function toggleDesc(c: string) {
  const s = new Set(desc.value)
  if (s.has(c)) s.delete(c); else s.add(c)
  desc.value = s
}

const taken = computed(() => tables.value.some((t) => t.indexes.some((i) => i.name.toLowerCase() === name.value.trim().toLowerCase())))
const sql = computed(() => `CREATE ${unique.value ? 'UNIQUE ' : ''}INDEX ${ident(name.value.trim() || 'idx')}\n  ON ${ident(table.value)} (${picked.value.map((c) => ident(c) + (desc.value.has(c) ? ' DESC' : '')).join(', ')})${where.value.trim() ? `\n  WHERE ${where.value.trim()}` : ''};`)
const can = computed(() => !!table.value && picked.value.length > 0 && !!name.value.trim() && !taken.value && !busy.value)

async function go() {
  if (!can.value) return
  busy.value = true
  const ok = await runDdl(sql.value, { success: `Created index ${name.value.trim()}` })
  busy.value = false
  if (ok) emit('close')
}
</script>

<template>
  <Modal :visible="true" title="New index" :dialog-style="{ width: '560px' }"
    :primary-action="{ label: 'Create index', disabled: !can, loading: busy, onAction: go }"
    :secondary-actions="[{ label: 'Cancel', onAction: () => emit('close') }]" @close="emit('close')">
    <ModalSection>
      <div class="Form">
        <Select v-model="table" label="Table" :options="tableOptions" />
        <div>
          <div class="Lbl">Columns <span class="subdued">— in the order you tick them</span></div>
          <div class="Cols">
            <div v-for="c in cols" :key="c" class="Col">
              <Checkbox :model-value="picked.includes(c)" :label="c" @update:model-value="toggle(c, !!$event)" />
              <span v-if="picked.includes(c)" class="Pos">{{ picked.indexOf(c) + 1 }}</span>
              <button v-if="picked.includes(c)" class="sl-iconbtn Dir" @click="toggleDesc(c)">{{ desc.has(c) ? 'DESC' : 'ASC' }}</button>
            </div>
          </div>
        </div>
        <Checkbox v-model="unique" label="UNIQUE — refuse duplicate values" />
        <TextField v-model="name" label="Index name" monospace :error="taken ? 'An index with this name exists' : false" @input="nameEdited = true" />
        <TextField v-model="where" label="WHERE (optional, for a partial index)" placeholder="e.g. deleted_at IS NULL" monospace />
        <div class="Sql"><SqlEditor :model-value="sql" readonly compact wrap /></div>
      </div>
    </ModalSection>
  </Modal>
</template>

<style scoped>
.Form { display: flex; flex-direction: column; gap: 14px; }
.Lbl { font-size: 13px; font-weight: 500; margin-bottom: 6px; }
.Cols { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 12px; max-height: 200px; overflow: auto; }
.Col { display: flex; align-items: center; gap: 6px; }
.Pos { font-size: 10px; font-weight: 700; color: var(--octans-text-on-primary); background: var(--octans-primary); border-radius: 8px; min-width: 16px; text-align: center; }
.Dir { font-size: 10.5px; padding: 0 4px; height: 18px; }
.Sql { border: 1px solid var(--octans-border); border-radius: var(--octans-radius-field); overflow: hidden; }
</style>
