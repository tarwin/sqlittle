<script setup lang="ts">
// A table's structure: columns, indexes, foreign keys, triggers and the
// CREATE statement — with the changes SQLite can make in place one click
// away, and the table designer for the ones that need a rebuild.
import { computed } from 'vue'
import { Badge, Button, Icon, toast } from '@octans/ui'
import { openModal, openTable, state, tableByName } from '../lib/store'
import { dropColumn, dropObject, emptyTable, renameColumn, renameTable } from '../lib/ddl'
import { showContextMenu } from '../lib/contextMenu'
import { fmtCount } from '../lib/values'
import SqlEditor from './SqlEditor.vue'

const props = defineProps<{ table: string }>()
const t = computed(() => tableByName(props.table))
const ro = computed(() => !!state.db?.readOnly)
const isTable = computed(() => t.value?.type === 'table')

const ddl = computed(() => {
  if (!t.value) return ''
  const parts = [t.value.sql ?? '']
  for (const ix of t.value.indexes) if (ix.sql) parts.push(ix.sql)
  for (const tr of t.value.triggers) if (tr.sql) parts.push(tr.sql)
  return parts.filter(Boolean).map((s) => s.trim() + ';').join('\n\n')
})

function hiddenLabel(h: number) {
  return h === 2 ? 'generated' : h === 3 ? 'stored' : h === 1 ? 'hidden' : ''
}

function colMenu(e: MouseEvent, name: string) {
  if (ro.value || !isTable.value) return
  showContextMenu(e, [
    { items: [
      { label: 'Rename Column…', icon: 'mdi:rename-outline', onAction: () => void renameColumn(props.table, name) },
      { label: 'Drop Column…', icon: 'mdi:delete-outline', onAction: () => void dropColumn(props.table, name) },
    ] },
    { items: [
      { label: 'Index this Column…', icon: 'mdi:lightning-bolt-outline', onAction: () => openModal('index', { table: props.table, columns: [name] }) },
      { label: 'Column Statistics', icon: 'mdi:chart-box-outline', onAction: () => openModal('stats', { table: props.table, column: name }) },
    ] },
  ])
}

function copyDdl() {
  void tiny.clipboard.write({ text: ddl.value })
  toast({ title: 'Copied the CREATE statements', duration: 1500 })
}
</script>

<template>
  <div v-if="t" class="Structure">
    <div class="Head">
      <div>
        <h2>
          <Icon :icon="t.type === 'view' ? 'mdi:eye-outline' : t.type === 'virtual' ? 'mdi:table-network' : 'mdi:table'" />
          {{ t.name }}
        </h2>
        <div class="Tags">
          <Badge size="small">{{ t.type }}</Badge>
          <Badge v-if="t.withoutRowid" size="small" status="info">WITHOUT ROWID</Badge>
          <Badge v-if="t.strict" size="small" status="info">STRICT</Badge>
          <span class="subdued">{{ fmtCount(state.counts[t.name]) }} rows · {{ t.columns.length }} columns</span>
        </div>
      </div>
      <span class="spacer" />
      <template v-if="isTable && !ro">
        <Button size="small" icon="mdi:table-edit" type="primary" @click="openModal('designer', { table: t.name })">Edit table…</Button>
        <Button size="small" icon="mdi:rename-outline" @click="renameTable(t.name)">Rename…</Button>
        <Button size="small" icon="mdi:eraser" @click="emptyTable(t.name)">Empty…</Button>
      </template>
      <Button v-if="!ro" size="small" icon="mdi:delete-outline" destructive @click="dropObject(t.type === 'view' ? 'view' : 'table', t.name)">Drop…</Button>
    </div>

    <section>
      <header>
        <h3>Columns</h3>
        <span class="spacer" />
        <Button v-if="isTable && !ro" size="small" type="plain" icon="mdi:plus" @click="openModal('designer', { table: t.name, addColumn: true })">Add column</Button>
      </header>
      <table class="T">
        <thead><tr><th>#</th><th>Name</th><th>Type</th><th>Not null</th><th>Default</th><th>Key</th><th /></tr></thead>
        <tbody>
          <tr v-for="c in t.columns" :key="c.cid + c.name" @contextmenu.prevent="colMenu($event, c.name)">
            <td class="subdued tabular">{{ c.cid + 1 }}</td>
            <td><strong>{{ c.name }}</strong> <span v-if="c.hidden" class="subdued small">{{ hiddenLabel(c.hidden) }}</span></td>
            <td class="mono">{{ c.type || '—' }}</td>
            <td><Icon v-if="c.notnull" icon="mdi:check" /></td>
            <td class="mono">{{ c.dflt ?? '' }}</td>
            <td>
              <span v-if="c.pk" class="Key pk"><Icon icon="mdi:key-variant" /> PK{{ t.columns.filter((x) => x.pk).length > 1 ? ' ' + c.pk : '' }}</span>
              <template v-for="fk in t.fks.filter((f) => f.from.includes(c.name))" :key="fk.id">
                <a class="Key fk" @click="openTable(fk.table)"><Icon icon="mdi:link-variant" /> {{ fk.table }}.{{ fk.to[fk.from.indexOf(c.name)] || 'rowid' }}</a>
              </template>
            </td>
            <td class="Act">
              <button v-if="isTable && !ro" class="sl-iconbtn" title="More" @click="colMenu($event, c.name)"><Icon icon="mdi:dots-horizontal" /></button>
            </td>
          </tr>
        </tbody>
      </table>
    </section>

    <section v-if="isTable">
      <header>
        <h3>Indexes</h3>
        <span class="spacer" />
        <Button v-if="!ro" size="small" type="plain" icon="mdi:plus" @click="openModal('index', { table: t.name })">Add index</Button>
      </header>
      <table v-if="t.indexes.length" class="T">
        <thead><tr><th>Name</th><th>Columns</th><th>Unique</th><th>Origin</th><th /></tr></thead>
        <tbody>
          <tr v-for="ix in t.indexes" :key="ix.name">
            <td><strong>{{ ix.name }}</strong> <span v-if="ix.partial" class="subdued small">partial</span></td>
            <td class="mono">{{ ix.columns.join(', ') }}</td>
            <td><Icon v-if="ix.unique" icon="mdi:check" /></td>
            <td class="subdued">{{ { c: 'CREATE INDEX', u: 'UNIQUE constraint', pk: 'PRIMARY KEY' }[ix.origin] ?? ix.origin }}</td>
            <td class="Act">
              <button v-if="ix.origin === 'c' && !ro" class="sl-iconbtn" title="Drop index" @click="dropObject('index', ix.name)"><Icon icon="mdi:delete-outline" /></button>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-else class="None subdued">No indexes. Filtering or joining on a column? An index makes that fast.</p>
    </section>

    <section v-if="isTable">
      <header><h3>Foreign keys</h3></header>
      <table v-if="t.fks.length" class="T">
        <thead><tr><th>Columns</th><th>References</th><th>On update</th><th>On delete</th></tr></thead>
        <tbody>
          <tr v-for="fk in t.fks" :key="fk.id">
            <td class="mono">{{ fk.from.join(', ') }}</td>
            <td class="mono"><a class="Key fk" @click="openTable(fk.table)">{{ fk.table }}({{ fk.to.join(', ') || 'rowid' }})</a></td>
            <td class="subdued">{{ fk.onUpdate }}</td>
            <td class="subdued">{{ fk.onDelete }}</td>
          </tr>
        </tbody>
      </table>
      <p v-else class="None subdued">None.</p>
    </section>

    <section v-if="t.triggers.length">
      <header><h3>Triggers</h3></header>
      <table class="T">
        <tbody>
          <tr v-for="tr in t.triggers" :key="tr.name">
            <td><strong>{{ tr.name }}</strong></td>
            <td class="mono small ellipsis TrSql">{{ tr.sql }}</td>
            <td class="Act"><button v-if="!ro" class="sl-iconbtn" title="Drop trigger" @click="dropObject('trigger', tr.name)"><Icon icon="mdi:delete-outline" /></button></td>
          </tr>
        </tbody>
      </table>
    </section>

    <section>
      <header>
        <h3>SQL</h3>
        <span class="spacer" />
        <Button size="small" type="plain" icon="mdi:content-copy" @click="copyDdl">Copy</Button>
      </header>
      <div class="Ddl"><SqlEditor :model-value="ddl" readonly compact wrap /></div>
    </section>
  </div>
</template>

<style scoped>
.Structure {
  height: 100%;
  overflow: auto;
  padding: 16px 20px 40px;
  background: var(--octans-surface-app);
}

.Head {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-bottom: 14px;
}

.Head h2 {
  margin: 0 0 4px;
  font-size: 20px;
  display: flex;
  align-items: center;
  gap: 8px;
}

.Tags {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}

.spacer {
  flex: 1;
}

section {
  background: var(--octans-surface);
  border: 1px solid var(--octans-border);
  border-radius: var(--octans-radius-box);
  margin-bottom: 14px;
  overflow: hidden;
}

section > header {
  display: flex;
  align-items: center;
  padding: 8px 12px;
  border-bottom: 1px solid var(--octans-border);
}

h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}

.T {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.T th {
  text-align: left;
  font-weight: 500;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--octans-text-subdued);
  padding: 6px 12px;
  border-bottom: 1px solid var(--octans-border);
}

.T td {
  padding: 6px 12px;
  border-bottom: 1px solid var(--octans-border);
  vertical-align: middle;
}

.T tr:last-child td {
  border-bottom: 0;
}

.T tbody tr:hover td {
  background: var(--octans-surface-hover);
}

.small {
  font-size: 11px;
}

.Key {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 12px;
  margin-right: 8px;
}

.Key.pk {
  color: var(--octans-text-warning);
}

.Key.fk {
  color: var(--octans-text-info);
  cursor: pointer;
}

.Key.fk:hover {
  text-decoration: underline;
}

.Act {
  width: 40px;
  text-align: right;
}

.TrSql {
  max-width: 480px;
}

.None {
  margin: 0;
  padding: 10px 12px;
  font-size: 13px;
}

.Ddl {
  padding: 4px 0;
}
</style>
