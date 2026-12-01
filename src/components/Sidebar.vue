<script setup lang="ts">
// The schema tree: tables, views, indexes and triggers, filterable, with
// row counts. Tables expand to their columns; right-click for actions.
import { computed, ref } from 'vue'
import { Icon } from '@octans/ui'
import type { TableInfo } from '../shared/types'
import { activeTab, openModal, openQuery, openSingleton, openTable, refreshSchema, schema, state } from '../lib/store'
import { dropObject, emptyTable, renameTable } from '../lib/ddl'
import { showContextMenu } from '../lib/contextMenu'
import { fmtCount, niceIdent } from '../lib/values'

const filter = ref('')
const expanded = ref(new Set<string>())
const collapsed = ref(new Set<string>(['index', 'trigger']))

const match = (name: string) => !filter.value || name.toLowerCase().includes(filter.value.toLowerCase())

const groups = computed(() => {
  const t = schema.value.tables
  const objs = schema.value.objects
  return [
    { key: 'table', title: 'Tables', icon: 'mdi:table', items: t.filter((x) => x.type !== 'view' && match(x.name)) },
    { key: 'view', title: 'Views', icon: 'mdi:eye-outline', items: t.filter((x) => x.type === 'view' && match(x.name)) },
    { key: 'index', title: 'Indexes', icon: 'mdi:lightning-bolt-outline', items: objs.filter((o) => o.type === 'index' && o.sql && match(o.name)) },
    { key: 'trigger', title: 'Triggers', icon: 'mdi:flash-outline', items: objs.filter((o) => o.type === 'trigger' && match(o.name)) },
  ]
})

function toggle(set: Set<string>, key: string) {
  const next = new Set(set)
  if (next.has(key)) next.delete(key); else next.add(key)
  return next
}

const isActive = (name: string) => activeTab.value?.kind === 'table' && activeTab.value.table === name

function tableMenu(e: MouseEvent, t: TableInfo) {
  const ro = !!state.db?.readOnly
  const isTable = t.type !== 'view'
  showContextMenu(e, [
    { items: [
      { label: 'Open', icon: 'mdi:table', onAction: () => openTable(t.name, { pin: true }) },
      { label: 'Open Structure', icon: 'mdi:table-cog', onAction: () => openTable(t.name, { view: 'structure', pin: true }) },
      { label: 'New Query', icon: 'mdi:code-tags', onAction: () => openQuery(`SELECT *\nFROM ${niceIdent(t.name)}\nLIMIT 100;\n`, t.name) },
    ] },
    { items: [
      { label: 'Copy Name', icon: 'mdi:content-copy', onAction: () => void tiny.clipboard.write({ text: t.name }) },
      { label: 'Copy CREATE Statement', onAction: () => void tiny.clipboard.write({ text: (t.sql ?? '') + ';' }) },
      { label: 'Copy SELECT', onAction: () => void tiny.clipboard.write({ text: `SELECT ${t.columns.filter((c) => c.hidden !== 1).map((c) => niceIdent(c.name)).join(', ')}\nFROM ${niceIdent(t.name)};` }) },
    ] },
    { items: [
      { label: 'Export…', icon: 'mdi:export', onAction: () => openModal('export', { table: t.name }) },
      ...(isTable && !ro ? [{ label: 'Import CSV into Table…', icon: 'mdi:import', onAction: () => openModal('importCsv', { table: t.name }) }] : []),
    ] },
    !ro && { items: [
      ...(isTable ? [
        { label: 'Edit Table…', icon: 'mdi:table-edit', onAction: () => openModal('designer', { table: t.name }) },
        { label: 'Rename…', icon: 'mdi:rename-outline', onAction: () => void renameTable(t.name) },
        { label: 'Empty Table…', icon: 'mdi:eraser', onAction: () => void emptyTable(t.name) },
      ] : []),
      { label: isTable ? 'Drop Table…' : 'Drop View…', icon: 'mdi:delete-outline', onAction: () => void dropObject(isTable ? 'table' : 'view', t.name) },
    ] },
  ])
}

function objMenu(e: MouseEvent, type: 'index' | 'trigger', name: string, sql: string | null) {
  showContextMenu(e, [
    { items: [
      { label: 'Copy CREATE Statement', icon: 'mdi:content-copy', onAction: () => void tiny.clipboard.write({ text: (sql ?? '') + ';' }) },
      { label: 'Open in Query', icon: 'mdi:code-tags', onAction: () => openQuery((sql ?? '') + ';\n', name) },
    ] },
    !state.db?.readOnly && { items: [
      { label: `Drop ${type === 'index' ? 'Index' : 'Trigger'}…`, icon: 'mdi:delete-outline', onAction: () => void dropObject(type, name) },
    ] },
  ])
}

function sectionMenu(e: MouseEvent, key: string) {
  if (state.db?.readOnly) return
  const items = key === 'table'
    ? [{ label: 'New Table…', icon: 'mdi:table-plus', onAction: () => openModal('designer', {}) },
       { label: 'Import CSV as Table…', icon: 'mdi:import', onAction: () => openModal('importCsv', {}) }]
    : key === 'view'
      ? [{ label: 'New View…', icon: 'mdi:eye-plus-outline', onAction: () => openQuery('CREATE VIEW new_view AS\nSELECT …;\n', 'New view') }]
      : key === 'index'
        ? [{ label: 'New Index…', icon: 'mdi:plus', onAction: () => openModal('index', {}) }]
        : [{ label: 'New Trigger…', icon: 'mdi:plus', onAction: () => openQuery(`CREATE TRIGGER new_trigger\nAFTER INSERT ON ${schema.value.tables[0]?.name ?? 'table_name'}\nBEGIN\n  -- …\nEND;\n`, 'New trigger') }]
  showContextMenu(e, [{ items: [...items, { label: 'Refresh', icon: 'mdi:refresh', onAction: () => void refreshSchema() }] }])
}

function colIcon(t: TableInfo, name: string, pk: number) {
  if (pk) return 'mdi:key-variant'
  if (t.fks.some((f) => f.from.includes(name))) return 'mdi:link-variant'
  return 'mdi:circle-small'
}

function onDragStart(e: DragEvent, text: string) {
  e.dataTransfer?.setData('text/plain', niceIdent(text))
}
</script>

<template>
  <nav class="Sidebar">
    <div class="Filter">
      <Icon icon="mdi:magnify" class="FIcon" />
      <input v-model="filter" class="FInput" placeholder="Filter" spellcheck="false" @keydown.escape="filter = ''" />
    </div>
    <div class="Tree">
      <template v-for="g in groups" :key="g.key">
        <div v-if="g.items.length || (!filter && g.key === 'table')" class="Group">
          <div class="GHead" @click="collapsed = toggle(collapsed, g.key)" @contextmenu.prevent="sectionMenu($event, g.key)">
            <Icon :icon="collapsed.has(g.key) ? 'mdi:chevron-right' : 'mdi:chevron-down'" class="Chev" />
            <span>{{ g.title }}</span>
            <span class="GCount">{{ g.items.length }}</span>
            <button v-if="g.key === 'table' && !state.db?.readOnly" class="GAdd" title="New table" @click.stop="openModal('designer', {})"><Icon icon="mdi:plus" /></button>
          </div>
          <template v-if="!collapsed.has(g.key)">
            <template v-if="g.key === 'table' || g.key === 'view'">
              <div v-for="t in (g.items as TableInfo[])" :key="t.name">
                <div class="Item" :class="{ on: isActive(t.name) }" draggable="true" @dragstart="onDragStart($event, t.name)"
                  @click="openTable(t.name)" @dblclick="openTable(t.name, { pin: true })" @contextmenu.prevent="tableMenu($event, t)">
                  <button class="Twisty" @click.stop="expanded = toggle(expanded, t.name)">
                    <Icon :icon="expanded.has(t.name) ? 'mdi:chevron-down' : 'mdi:chevron-right'" />
                  </button>
                  <Icon :icon="t.type === 'view' ? 'mdi:eye-outline' : t.type === 'virtual' ? 'mdi:table-network' : 'mdi:table'" class="IIcon" />
                  <span class="IName ellipsis">{{ t.name }}</span>
                  <span class="ICount tabular">{{ fmtCount(state.counts[t.name]) }}</span>
                </div>
                <div v-if="expanded.has(t.name)" class="Cols">
                  <div v-for="c in t.columns.filter((x) => x.hidden !== 1)" :key="c.name" class="Col" draggable="true"
                    @dragstart="onDragStart($event, c.name)" :title="`${c.name} ${c.type}${c.notnull ? ' NOT NULL' : ''}${c.dflt !== null ? ' DEFAULT ' + c.dflt : ''}`">
                    <Icon :icon="colIcon(t, c.name, c.pk)" :class="{ pk: c.pk, fk: !c.pk && colIcon(t, c.name, c.pk) === 'mdi:link-variant' }" class="CIcon" />
                    <span class="ellipsis">{{ c.name }}</span>
                    <span class="CType">{{ c.type.toLowerCase() }}</span>
                  </div>
                </div>
              </div>
              <div v-if="g.key === 'table' && !g.items.length" class="Hint subdued">No tables yet.</div>
            </template>
            <template v-else>
              <div v-for="o in (g.items as { name: string; tbl_name: string; sql: string | null }[])" :key="o.name" class="Item"
                @click="openTable(o.tbl_name, { view: 'structure' })" @contextmenu.prevent="objMenu($event, g.key as 'index' | 'trigger', o.name, o.sql)">
                <span class="Twisty" />
                <Icon :icon="g.icon" class="IIcon" />
                <span class="IName ellipsis">{{ o.name }}</span>
                <span class="ICount ellipsis">{{ o.tbl_name }}</span>
              </div>
            </template>
          </template>
        </div>
      </template>
      <div v-if="filter && groups.every((g) => !g.items.length)" class="Hint subdued">Nothing matches “{{ filter }}”.</div>
    </div>
    <div class="Foot">
      <button class="sl-iconbtn" title="New query (⌘T)" @click="openQuery()"><Icon icon="mdi:code-tags" /> Query</button>
      <button class="sl-iconbtn" title="Database info & maintenance" @click="openSingleton('info')"><Icon icon="mdi:information-outline" /></button>
      <button class="sl-iconbtn" title="Diagram" @click="openSingleton('diagram')"><Icon icon="mdi:graph-outline" /></button>
      <span class="spacer" />
      <button class="sl-iconbtn" title="Refresh schema" @click="refreshSchema"><Icon icon="mdi:refresh" /></button>
    </div>
  </nav>
</template>

<style scoped>
.Sidebar {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--octans-surface-sunken, var(--octans-surface-app));
  border-right: 1px solid var(--octans-border);
  min-width: 0;
}

.Filter {
  position: relative;
  padding: 8px 8px 4px;
}

.FIcon {
  position: absolute;
  left: 16px;
  top: 15px;
  color: var(--octans-text-subdued);
  font-size: 14px;
}

.FInput {
  font: inherit;
  font-size: 12.5px;
  color: var(--octans-text);
  width: 100%;
  height: 28px;
  padding: 0 8px 0 26px;
  border: 1px solid var(--octans-border);
  border-radius: var(--octans-radius-field);
  background: var(--octans-surface);
  outline: none;
}

.FInput:focus {
  border-color: var(--octans-border-focus);
  box-shadow: 0 0 0 2px var(--octans-focus-ring, transparent);
}

.Tree {
  flex: 1;
  overflow: auto;
  padding: 2px 0 10px;
  font-size: 13px;
}

.GHead {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 8px 10px 3px 6px;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--octans-text-subdued);
}

.Chev {
  font-size: 14px;
}

.GCount {
  margin-left: 6px;
  font-weight: 400;
  opacity: 0.8;
}

.GAdd {
  margin-left: auto;
  border: 0;
  background: transparent;
  color: var(--octans-text-subdued);
  padding: 0 2px;
  border-radius: 4px;
  display: inline-flex;
  font-size: 15px;
}

.GAdd:hover {
  background: var(--octans-surface-hover);
  color: var(--octans-text);
}

.Item {
  display: flex;
  align-items: center;
  gap: 4px;
  height: var(--sl-item-h);
  margin: 0 6px;
  padding: 0 8px 0 2px;
  border-radius: var(--octans-radius-field);
}

.Item:hover {
  background: var(--octans-surface-hover);
}

.Item.on {
  background: var(--octans-surface-selected);
  color: var(--octans-text-primary);
}

.Twisty {
  width: 16px;
  height: 16px;
  flex: none;
  border: 0;
  background: transparent;
  color: var(--octans-text-subdued);
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  opacity: 0.7;
}

.IIcon {
  flex: none;
  font-size: 14px;
  color: var(--octans-text-subdued);
}

.Item.on .IIcon {
  color: var(--octans-text-primary);
}

.IName {
  flex: 1;
  min-width: 0;
}

.ICount {
  font-size: 11px;
  color: var(--octans-text-subdued);
  max-width: 80px;
}

.Cols {
  margin: 0 6px 4px 30px;
  border-left: 1px solid var(--octans-border);
}

.Col {
  display: flex;
  align-items: center;
  gap: 4px;
  height: var(--sl-col-h);
  padding: 0 6px 0 6px;
  font-size: 12px;
}

.Col:hover {
  background: var(--octans-surface-hover);
}

.CIcon {
  flex: none;
  font-size: 12px;
  color: var(--octans-text-disabled);
}

.CIcon.pk {
  color: var(--octans-text-warning);
}

.CIcon.fk {
  color: var(--octans-text-info);
}

.CType {
  margin-left: auto;
  font-size: 10.5px;
  color: var(--octans-text-subdued);
  font-family: var(--octans-font-mono);
  padding-left: 6px;
  white-space: nowrap;
}

.Hint {
  padding: 6px 16px;
  font-size: 12px;
}

.Foot {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 6px;
  border-top: 1px solid var(--octans-border);
}

.Foot .spacer {
  flex: 1;
}
</style>
