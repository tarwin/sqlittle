<script setup lang="ts">
// Create a table, or change one. Renames, added columns and dropped columns
// run as plain ALTER TABLE statements; anything SQLite can't alter in place
// (types, keys, constraints, order) rebuilds the table: create the new
// shape, copy the rows across, swap it in, re-create indexes and triggers —
// all in one savepoint, with a foreign key check before it commits.
import { computed, nextTick, ref } from 'vue'
import { Banner, Button, Checkbox, Icon, Modal, ModalSection, TextField } from '@octans/ui'
import type { TableInfo } from '../shared/types'
import { runDdl } from '../lib/ddl'
import { openTable, state, tableByName, tables } from '../lib/store'
import { SQL_TYPES } from '../lib/sqlCompletions'
import { ident, niceIdent } from '../lib/values'
import SqlEditor from '../components/SqlEditor.vue'

const props = defineProps<{ table?: string; addColumn?: boolean }>()
const emit = defineEmits<{ close: [] }>()

interface Col {
  id: number
  orig: string | null
  name: string
  type: string
  pk: boolean
  ai: boolean
  notnull: boolean
  unique: boolean
  dflt: string
  check: string
  fkTable: string
  fkColumn: string
  open: boolean
}

let seq = 1
const original: TableInfo | undefined = props.table ? tableByName(props.table) : undefined
const editing = !!original
const name = ref(original?.name ?? '')
const withoutRowid = ref(original?.withoutRowid ?? false)
const strict = ref(original?.strict ?? false)
const busy = ref(false)
const showSql = ref(false)

function uniqueCols(t: TableInfo): Set<string> {
  return new Set(t.indexes.filter((i) => i.origin === 'u' && i.columns.length === 1).map((i) => i.columns[0]))
}

function fromTable(t: TableInfo): Col[] {
  const uq = uniqueCols(t)
  const sql = t.sql ?? ''
  const autoinc = /AUTOINCREMENT/i.test(sql)
  return t.columns.filter((c) => c.hidden === 0).map((c) => {
    const fk = t.fks.find((f) => f.from.length === 1 && f.from[0] === c.name)
    return {
      id: seq++, orig: c.name, name: c.name, type: c.type, pk: c.pk > 0,
      ai: autoinc && c.pk > 0 && /^INTEGER$/i.test(c.type), notnull: c.notnull, unique: uq.has(c.name),
      dflt: c.dflt ?? '', check: '', fkTable: fk?.table ?? '', fkColumn: fk?.to[0] ?? '', open: false,
    }
  })
}

const blank = (): Col => ({ id: seq++, orig: null, name: '', type: 'TEXT', pk: false, ai: false, notnull: false, unique: false, dflt: '', check: '', fkTable: '', fkColumn: '', open: false })

const cols = ref<Col[]>(original ? fromTable(original) : [
  { ...blank(), name: 'id', type: 'INTEGER', pk: true },
  { ...blank(), name: 'name', type: 'TEXT', notnull: true },
  { ...blank(), name: 'created_at', type: 'TEXT', dflt: 'CURRENT_TIMESTAMP' },
])
const initial = JSON.stringify(cols.value)
if (props.addColumn) cols.value.push(blank())

const nameInputs = ref<HTMLInputElement[]>([])
async function addCol() {
  cols.value.push(blank())
  await nextTick()
  nameInputs.value[nameInputs.value.length - 1]?.focus()
}
function removeCol(i: number) { cols.value.splice(i, 1) }
function move(i: number, d: number) {
  const j = i + d
  if (j < 0 || j >= cols.value.length) return
  const [c] = cols.value.splice(i, 1)
  cols.value.splice(j, 0, c)
}

// ── SQL ────────────────────────────────────────────────────────────────────

function dfltSql(d: string): string {
  const t = d.trim()
  if (/^(-?\d+(\.\d+)?|NULL|TRUE|FALSE|CURRENT_(TIME|DATE|TIMESTAMP))$/i.test(t) || /^['(]/.test(t) || /^X'/i.test(t)) return t
  return "'" + t.replace(/'/g, "''") + "'"
}

const pks = computed(() => cols.value.filter((c) => c.pk && c.name.trim()))

function colDef(c: Col): string {
  const parts = [niceIdent(c.name.trim())]
  if (c.type.trim()) parts.push(c.type.trim())
  if (c.pk && pks.value.length === 1) {
    parts.push('PRIMARY KEY')
    if (c.ai && /^INTEGER$/i.test(c.type.trim())) parts.push('AUTOINCREMENT')
  }
  if (c.notnull) parts.push('NOT NULL')
  if (c.unique && !(c.pk && pks.value.length === 1)) parts.push('UNIQUE')
  if (c.dflt.trim()) parts.push('DEFAULT ' + dfltSql(c.dflt))
  if (c.check.trim()) parts.push(`CHECK (${c.check.trim()})`)
  if (c.fkTable) parts.push(`REFERENCES ${niceIdent(c.fkTable)}${c.fkColumn ? `(${niceIdent(c.fkColumn)})` : ''}`)
  return parts.join(' ')
}

function createSql(tableName: string): string {
  const defs = cols.value.filter((c) => c.name.trim()).map((c) => '  ' + colDef(c))
  if (pks.value.length > 1) defs.push(`  PRIMARY KEY (${pks.value.map((c) => niceIdent(c.name.trim())).join(', ')})`)
  const opts = [withoutRowid.value && 'WITHOUT ROWID', strict.value && 'STRICT'].filter(Boolean).join(', ')
  return `CREATE TABLE ${niceIdent(tableName)} (\n${defs.join(',\n')}\n)${opts ? ' ' + opts : ''}`
}

/** Can this edit be done with ALTER TABLE alone? Then do that: it keeps everything else intact. */
const alterPlan = computed<string[] | null>(() => {
  if (!original) return null
  const before = JSON.parse(initial) as Col[]
  if (withoutRowid.value !== original.withoutRowid || strict.value !== original.strict) return null
  const kept = cols.value.filter((c) => c.orig !== null)
  // existing columns must keep their order and definition (bar the name)
  const keptOrig = before.filter((b) => kept.some((k) => k.orig === b.orig))
  if (kept.some((k, i) => k.orig !== keptOrig[i]?.orig)) return null
  const strip = (c: Col) => JSON.stringify({ ...c, name: '', open: false })
  for (const k of kept) {
    const b = before.find((x) => x.orig === k.orig)!
    if (strip(k) !== strip({ ...b, id: k.id })) return null
  }
  // new columns: appended, and nothing ALTER ADD COLUMN refuses
  const added = cols.value.filter((c) => c.orig === null && c.name.trim())
  if (cols.value.findIndex((c) => c.orig === null) !== -1 && cols.value.slice(cols.value.findIndex((c) => c.orig === null)).some((c) => c.orig !== null)) return null
  if (added.some((c) => c.pk || c.unique || (c.notnull && !c.dflt.trim()) || /^\s*\(|CURRENT_/i.test(c.dflt))) return null
  // dropped columns: not keys or indexed
  const dropped = before.filter((b) => !cols.value.some((c) => c.orig === b.orig))
  const indexed = new Set(original.indexes.flatMap((i) => i.columns))
  const fkCols = new Set(original.fks.flatMap((f) => f.from))
  if (dropped.some((d) => d.pk || d.unique || indexed.has(d.orig!) || fkCols.has(d.orig!))) return null

  const t = ident(original.name)
  const out: string[] = []
  for (const k of kept) if (k.name.trim() !== k.orig) out.push(`ALTER TABLE ${t} RENAME COLUMN ${ident(k.orig!)} TO ${ident(k.name.trim())}`)
  for (const d of dropped) out.push(`ALTER TABLE ${t} DROP COLUMN ${ident(d.orig!)}`)
  for (const a of added) out.push(`ALTER TABLE ${t} ADD COLUMN ${colDef(a)}`)
  if (name.value.trim() !== original.name) out.push(`ALTER TABLE ${t} RENAME TO ${ident(name.value.trim())}`)
  return out
})

const rebuildWarning = computed(() => {
  if (!original || alterPlan.value) return ''
  const sql = original.sql ?? ''
  // table-level constraints the designer doesn't model
  const body = sql.slice(sql.indexOf('(') + 1, sql.lastIndexOf(')'))
  if (/,\s*(CONSTRAINT|CHECK|UNIQUE\s*\(|FOREIGN\s+KEY)/i.test(body) || /\bCHECK\s*\(/i.test(body) || /\bCOLLATE\b|\bGENERATED\b|\bAS\s*\(/i.test(body)) {
    return 'This table has constraints or column options the designer doesn’t show (CHECK, COLLATE, multi-column UNIQUE or FOREIGN KEY, generated columns). Rebuilding writes the table as shown here, so those would be lost. Check the SQL below, or edit the table with ALTER statements in a query tab.'
  }
  return ''
})

function rebuildSql(): string {
  const t = original!
  const target = name.value.trim()
  const tmp = '__sqlittle_new_' + Date.now().toString(36)
  const pairs = cols.value.filter((c) => c.orig !== null && c.name.trim())
  const renamed = new Map(pairs.map((c) => [c.orig!, c.name.trim()]))
  const lines: string[] = [
    'PRAGMA legacy_alter_table = ON',
    createSql(tmp),
    pairs.length ? `INSERT INTO ${ident(tmp)} (${pairs.map((c) => ident(c.name.trim())).join(', ')})\n  SELECT ${pairs.map((c) => ident(c.orig!)).join(', ')} FROM ${ident(t.name)}` : '',
    `DROP TABLE ${ident(t.name)}`,
    `ALTER TABLE ${ident(tmp)} RENAME TO ${ident(target)}`,
  ]
  for (const ix of t.indexes) {
    if (ix.origin !== 'c' || !ix.sql) continue
    if (ix.columns.every((c) => renamed.has(c))) {
      if (!ix.partial && ix.columns.every((c) => c !== '(expression)')) {
        lines.push(`CREATE ${ix.unique ? 'UNIQUE ' : ''}INDEX ${ident(ix.name)} ON ${ident(target)} (${ix.columns.map((c) => ident(renamed.get(c)!)).join(', ')})`)
      } else if (ix.columns.every((c) => renamed.get(c) === c) && target === t.name) {
        lines.push(ix.sql)
      }
    }
  }
  if (target === t.name) for (const tr of t.triggers) if (tr.sql) lines.push(tr.sql)
  lines.push('PRAGMA legacy_alter_table = OFF')
  return lines.filter(Boolean).join(';\n') + ';'
}

const sql = computed(() => {
  if (!name.value.trim()) return '-- give the table a name'
  if (!cols.value.some((c) => c.name.trim())) return '-- add a column'
  if (!editing) return createSql(name.value.trim()) + ';'
  if (alterPlan.value) return alterPlan.value.length ? alterPlan.value.join(';\n') + ';' : '-- no changes'
  return rebuildSql()
})

const problems = computed(() => {
  const out: string[] = []
  const names = cols.value.map((c) => c.name.trim().toLowerCase()).filter(Boolean)
  if (new Set(names).size !== names.length) out.push('Two columns have the same name.')
  const n = name.value.trim()
  if (n && n !== original?.name && tables.value.some((t) => t.name.toLowerCase() === n.toLowerCase())) out.push(`There’s already a table called ${n}.`)
  if (withoutRowid.value && !pks.value.length) out.push('A WITHOUT ROWID table needs a primary key.')
  if (cols.value.some((c) => c.ai) && (pks.value.length !== 1 || !/^INTEGER$/i.test(pks.value[0].type.trim()))) out.push('AUTOINCREMENT needs a single INTEGER PRIMARY KEY.')
  return out
})

const noChanges = computed(() => editing && alterPlan.value?.length === 0)
const canApply = computed(() => !!name.value.trim() && cols.value.some((c) => c.name.trim()) && !problems.value.length && !noChanges.value && !busy.value)

async function apply() {
  if (!canApply.value) return
  busy.value = true
  const target = name.value.trim()
  const ok = await runDdl(sql.value, {
    foreignKeysOff: editing && !alterPlan.value,
    success: editing ? `Updated ${target}` : `Created ${target}`,
  })
  busy.value = false
  if (!ok) return
  if (editing && original && target !== original.name) {
    for (const t of state.tabs) if (t.table === original.name) { t.table = target; t.title = target }
  }
  if (!editing) openTable(target, { pin: true })
  emit('close')
}

const tableOptions = computed(() => tables.value.filter((t) => t.type !== 'view').map((t) => t.name))
const fkColumns = (t: string) => tableByName(t)?.columns.map((c) => c.name) ?? []
const rowsToCopy = computed(() => (original ? state.counts[original.name] ?? null : null))
</script>

<template>
  <Modal :visible="true" :title="editing ? `Edit ${original!.name}` : 'New table'" :dialog-style="{ width: '900px', maxWidth: '96vw' }"
    :primary-action="{ label: editing ? (alterPlan ? 'Apply changes' : 'Rebuild table') : 'Create table', disabled: !canApply, loading: busy, onAction: apply }"
    :secondary-actions="[{ label: 'Cancel', onAction: () => emit('close') }]" @close="emit('close')">
    <ModalSection>
      <div class="Top">
        <div class="Name"><TextField v-model="name" label="Table name" placeholder="e.g. customers" monospace /></div>
        <Checkbox v-model="withoutRowid" label="WITHOUT ROWID" />
        <Checkbox v-model="strict" label="STRICT types" />
      </div>

      <div class="Cols">
        <div class="CHead">
          <span />
          <span>Name</span><span>Type</span>
          <span title="Primary key">PK</span><span title="AUTOINCREMENT">AI</span><span title="NOT NULL">NN</span><span title="UNIQUE">UQ</span>
          <span>Default</span><span />
        </div>
        <template v-for="(c, i) in cols" :key="c.id">
          <div class="CRow" :class="{ isNew: editing && c.orig === null }">
            <span class="Order">
              <button class="Mini" :disabled="i === 0" title="Move up" @click="move(i, -1)"><Icon icon="mdi:chevron-up" /></button>
              <button class="Mini" :disabled="i === cols.length - 1" title="Move down" @click="move(i, 1)"><Icon icon="mdi:chevron-down" /></button>
            </span>
            <input ref="nameInputs" v-model="c.name" class="In mono" placeholder="column_name" spellcheck="false" />
            <input v-model="c.type" class="In mono" list="sl-types" placeholder="TEXT" spellcheck="false" />
            <input v-model="c.pk" type="checkbox" title="Primary key" />
            <input v-model="c.ai" type="checkbox" title="AUTOINCREMENT (INTEGER PRIMARY KEY only)" :disabled="!c.pk || !/^INTEGER$/i.test(c.type.trim())" />
            <input v-model="c.notnull" type="checkbox" title="NOT NULL" />
            <input v-model="c.unique" type="checkbox" title="UNIQUE" :disabled="c.pk && pks.length === 1" />
            <input v-model="c.dflt" class="In mono" placeholder="—" spellcheck="false" title="A value, or an expression like CURRENT_TIMESTAMP or (random())" />
            <span class="RowAct">
              <button class="Mini" :class="{ on: c.open || c.fkTable || c.check }" title="Foreign key & CHECK" @click="c.open = !c.open"><Icon icon="mdi:link-variant" /></button>
              <button class="Mini" title="Remove column" @click="removeCol(i)"><Icon icon="mdi:close" /></button>
            </span>
          </div>
          <div v-if="c.open" class="CMore">
            <label>References
              <select v-model="c.fkTable" class="In">
                <option value="">— none —</option>
                <option v-for="t in tableOptions" :key="t" :value="t">{{ t }}</option>
              </select>
            </label>
            <label v-if="c.fkTable">column
              <select v-model="c.fkColumn" class="In">
                <option value="">(primary key)</option>
                <option v-for="fc in fkColumns(c.fkTable)" :key="fc" :value="fc">{{ fc }}</option>
              </select>
            </label>
            <label class="Grow">CHECK
              <input v-model="c.check" class="In mono" placeholder="e.g. price >= 0" spellcheck="false" />
            </label>
          </div>
        </template>
        <datalist id="sl-types"><option v-for="t in SQL_TYPES" :key="t" :value="t" /></datalist>
        <Button size="small" icon="mdi:plus" class="Add" @click="addCol">Add column</Button>
      </div>

      <Banner v-for="p in problems" :key="p" status="warning" class="Gap">{{ p }}</Banner>
      <Banner v-if="rebuildWarning" status="warning" class="Gap">{{ rebuildWarning }}</Banner>
      <p v-if="editing && !alterPlan && !noChanges" class="subdued Note">
        <Icon icon="mdi:information-outline" /> SQLite can’t make these changes in place, so the table will be rebuilt and
        {{ rowsToCopy === null ? 'its rows' : rowsToCopy.toLocaleString() + ' rows' }} copied across, in one transaction.
      </p>

      <div class="SqlHead">
        <button class="sl-iconbtn" @click="showSql = !showSql"><Icon :icon="showSql ? 'mdi:chevron-down' : 'mdi:chevron-right'" /> SQL</button>
      </div>
      <div v-if="showSql" class="Sql"><SqlEditor :model-value="sql" readonly compact wrap /></div>
    </ModalSection>
  </Modal>
</template>

<style scoped>
.Top {
  display: flex;
  align-items: flex-end;
  gap: 18px;
  margin-bottom: 16px;
}

.Name {
  width: 300px;
}

.Cols {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.CHead,
.CRow {
  display: grid;
  grid-template-columns: 38px 1.4fr 1fr 30px 30px 30px 30px 1fr 56px;
  gap: 6px;
  align-items: center;
}

.CHead {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--octans-text-subdued);
  padding-bottom: 2px;
}

.CHead span:nth-child(n + 4):nth-child(-n + 7) {
  text-align: center;
}

.CRow input[type='checkbox'] {
  justify-self: center;
  width: 15px;
  height: 15px;
  accent-color: var(--octans-primary);
}

.CRow.isNew .In {
  border-color: color-mix(in srgb, var(--octans-success) 60%, var(--octans-border));
}

.In {
  font: inherit;
  font-size: 12.5px;
  color: var(--octans-text);
  background: var(--octans-surface);
  border: 1px solid var(--octans-border-input, var(--octans-border));
  border-radius: var(--octans-radius-field);
  height: 28px;
  padding: 0 8px;
  min-width: 0;
  width: 100%;
  outline: none;
}

.In:focus {
  border-color: var(--octans-border-focus);
}

.Order,
.RowAct {
  display: flex;
  gap: 1px;
}

.Mini {
  border: 0;
  background: transparent;
  color: var(--octans-text-subdued);
  width: 22px;
  height: 22px;
  border-radius: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
}

.Mini:hover:not(:disabled) {
  background: var(--octans-surface-hover);
  color: var(--octans-text);
}

.Mini:disabled {
  opacity: 0.3;
}

.Mini.on {
  color: var(--octans-text-info);
}

.CMore {
  display: flex;
  gap: 10px;
  align-items: center;
  margin: 0 62px 6px 44px;
  padding: 8px;
  border-radius: var(--octans-radius-field);
  background: var(--octans-surface-sunken, var(--octans-surface));
  font-size: 12px;
}

.CMore label {
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.CMore .In {
  width: 160px;
}

.CMore .Grow {
  flex: 1;
}

.CMore .Grow .In {
  width: 100%;
}

.Add {
  align-self: flex-start;
  margin: 6px 0 0 44px;
}

.Gap {
  margin-top: 12px;
}

.Note {
  font-size: 12.5px;
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 12px 0 0;
}

.SqlHead {
  margin-top: 12px;
}

.Sql {
  border: 1px solid var(--octans-border);
  border-radius: var(--octans-radius-field);
  overflow: hidden;
  max-height: 240px;
  overflow-y: auto;
}
</style>
