<script setup lang="ts">
// The workspace tabs. Table tabs opened from the sidebar are "preview" tabs
// (italic) until you edit them or double-click; drag tabs to reorder.
import { ref } from 'vue'
import { Icon } from '@octans/ui'
import { closeTab, moveTab, openQuery, state, type Tab } from '../lib/store'
import { showContextMenu } from '../lib/contextMenu'

const dragFrom = ref<number | null>(null)
const dragOver = ref<number | null>(null)

function icon(t: Tab) {
  if (t.kind === 'query') return 'mdi:code-tags'
  if (t.kind === 'info') return 'mdi:information-outline'
  if (t.kind === 'diagram') return 'mdi:graph-outline'
  return t.view === 'structure' ? 'mdi:table-cog' : 'mdi:table'
}

function menu(e: MouseEvent, t: Tab, i: number) {
  showContextMenu(e, [
    { items: [
      { label: 'Close', onAction: () => void closeTab(t.id) },
      { label: 'Close Others', disabled: state.tabs.length < 2, onAction: async () => { for (const x of state.tabs.filter((x) => x.id !== t.id)) await closeTab(x.id) } },
      { label: 'Close Tabs to the Right', disabled: i === state.tabs.length - 1, onAction: async () => { for (const x of state.tabs.slice(i + 1)) await closeTab(x.id) } },
    ] },
    t.kind === 'table' && { items: [{ label: t.pinned ? 'Keep Open (pinned)' : 'Keep Open', disabled: t.pinned, onAction: () => { t.pinned = true } }] },
    t.kind === 'query' && { items: [{ label: 'Duplicate', onAction: () => openQuery(t.sql ?? '', t.title + ' copy') }] },
  ])
}

function onDrop(i: number) {
  if (dragFrom.value !== null && dragFrom.value !== i) moveTab(dragFrom.value, i)
  dragFrom.value = dragOver.value = null
}
</script>

<template>
  <div class="Strip" @dblclick.self="openQuery()">
    <div v-for="(t, i) in state.tabs" :key="t.id" class="Tab"
      :class="{ on: t.id === state.active, preview: t.kind === 'table' && !t.pinned, over: dragOver === i && dragFrom !== i }"
      draggable="true" @dragstart="dragFrom = i" @dragover.prevent="dragOver = i" @dragleave="dragOver = null" @drop="onDrop(i)"
      @dragend="dragFrom = dragOver = null"
      @mousedown.left="state.active = t.id" @mousedown.middle.prevent="closeTab(t.id)" @dblclick="t.pinned = true"
      @contextmenu.prevent="menu($event, t, i)" :title="t.file ?? t.title">
      <Icon :icon="icon(t)" class="TIcon" />
      <span class="TTitle">{{ t.title }}</span>
      <span v-if="t.dirty" class="TDirty" :title="`${t.dirty} unsaved change${t.dirty === 1 ? '' : 's'}`">{{ t.dirty }}</span>
      <button class="TClose" title="Close (⌘W)" @mousedown.stop @click.stop="closeTab(t.id)"><Icon icon="mdi:close" /></button>
    </div>
    <button class="New" title="New query (⌘T)" @click="openQuery()"><Icon icon="mdi:plus" /></button>
  </div>
</template>

<style scoped>
.Strip {
  display: flex;
  align-items: flex-end;
  gap: 1px;
  height: calc(var(--sl-tab-h) + 5px);
  padding: 0 6px;
  background: var(--octans-surface-sunken, var(--octans-surface-app));
  border-bottom: 1px solid var(--octans-border);
  overflow-x: auto;
  overflow-y: hidden;
  flex: none;
}

.Strip::-webkit-scrollbar {
  height: 0;
}

.Tab {
  display: flex;
  align-items: center;
  gap: 6px;
  height: var(--sl-tab-h);
  padding: 0 6px 0 10px;
  max-width: 220px;
  min-width: 90px;
  font-size: 12.5px;
  color: var(--octans-text-subdued);
  border-radius: 7px 7px 0 0;
  border: 1px solid transparent;
  border-bottom: 0;
  position: relative;
  top: 1px;
  flex: none;
}

.Tab:hover {
  background: var(--octans-surface-hover);
}

.Tab.on {
  background: var(--octans-surface);
  color: var(--octans-text);
  border-color: var(--octans-border);
}

.Tab.on::after {
  content: '';
  position: absolute;
  left: 10px;
  right: 10px;
  top: 0;
  height: 2px;
  border-radius: 0 0 2px 2px;
  background: var(--octans-primary);
}

.Tab.preview .TTitle {
  font-style: italic;
}

.Tab.over {
  box-shadow: inset 2px 0 0 var(--octans-primary);
}

.TIcon {
  flex: none;
  font-size: 13px;
}

.TTitle {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
}

.TDirty {
  font-size: 10px;
  font-weight: 700;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--octans-warning);
  color: var(--octans-text-on-warning);
}

.TClose {
  flex: none;
  border: 0;
  background: transparent;
  color: inherit;
  width: 18px;
  height: 18px;
  border-radius: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  padding: 0;
}

.Tab:hover .TClose,
.Tab.on .TClose {
  opacity: 0.7;
}

.TClose:hover {
  opacity: 1 !important;
  background: var(--octans-surface-hover);
}

.New {
  align-self: center;
  border: 0;
  background: transparent;
  color: var(--octans-text-subdued);
  width: 26px;
  height: 24px;
  border-radius: 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-left: 4px;
  flex: none;
}

.New:hover {
  background: var(--octans-surface-hover);
  color: var(--octans-text);
}
</style>
