<script setup lang="ts">
// The top bar. On macOS the window has no title bar (tinyjs.json), so this
// is what you drag, and the traffic lights sit at its left end. The open
// databases sit in it as tabs; only the active one holds a connection.
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { Icon } from '@octans/ui'
import {
  closeDatabase, closeOtherDatabases, moveOpenDb, moveToNewWindow, openModal, openPath, pickAndOpen,
  pickAndOpenInNewWindow, state, type OpenDb,
} from '../lib/store'
import { openWindow } from '../lib/windows'
import { showContextMenu } from '../lib/contextMenu'
import { fmtBytes } from '../lib/values'

const isMac = tiny.system.isMacOS()
const fullscreen = ref(false)
let off: (() => void) | undefined
onMounted(async () => {
  if (!isMac) return
  fullscreen.value = !!(await tiny.win.getState().catch(() => null))?.fullscreen
  off = tiny.win.onState((s) => { if (typeof s.fullscreen === 'boolean') fullscreen.value = s.fullscreen })
})
onBeforeUnmount(() => off?.())

const tilde = (p: string) => p.replace(/^\/Users\/[^/]+/, '~')
const isActive = (d: OpenDb) => d.path === state.db?.path

function pick(d: OpenDb) {
  if (!isActive(d)) void openPath(d.path, d.readOnly)
}

function addMenu(e: MouseEvent) {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const openPaths = new Set(state.open.map((d) => d.path))
  const recents = state.recents.filter((x) => !openPaths.has(x.path)).slice(0, 8)
  showContextMenu({ clientX: r.left, clientY: r.bottom + 4 }, [
    ...(recents.length ? [{ title: 'Recent', items: recents.map((x) => ({
      label: x.name, helpText: tilde(x.path), icon: 'mdi:database-outline',
      onAction: () => void openPath(x.path),
    })) }] : []),
    { items: [
      { label: 'Open…', icon: 'mdi:folder-open-outline', onAction: () => void pickAndOpen() },
      { label: 'Open Read-Only…', icon: 'mdi:lock-outline', onAction: () => void pickAndOpen(true) },
      { label: 'Open in New Window…', icon: 'mdi:open-in-new', onAction: () => void pickAndOpenInNewWindow() },
      { label: 'New Window', icon: 'mdi:window-restore', onAction: () => void openWindow() },
    ] },
  ])
}

function tabMenu(e: MouseEvent, d: OpenDb) {
  showContextMenu(e, [
    { items: [
      { label: 'Move to New Window', icon: 'mdi:open-in-new', onAction: () => void moveToNewWindow(d.path) },
      { label: 'Reveal in Finder', icon: 'mdi:folder-search-outline', onAction: () => void tiny.app.shell.reveal(d.path) },
      { label: 'Copy Path', icon: 'mdi:content-copy', onAction: () => void tiny.clipboard.write({ text: d.path }) },
    ] },
    { items: [
      { label: 'Close', icon: 'mdi:close', onAction: () => void closeDatabase(d.path) },
      { label: 'Close Others', disabled: state.open.length < 2, onAction: () => void closeOtherDatabases(d.path) },
    ] },
  ])
}

// drag a database tab sideways to reorder
let dragFrom = -1
function dragStart(e: DragEvent, i: number) {
  dragFrom = i
  e.dataTransfer?.setData('text/x-sqlittle-db', String(i))
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
}
function dragOver(e: DragEvent) {
  if (dragFrom >= 0) e.preventDefault()
}
function drop(e: DragEvent, i: number) {
  if (dragFrom < 0) return
  e.preventDefault()
  if (dragFrom !== i) moveOpenDb(dragFrom, i)
  dragFrom = -1
}
</script>

<template>
  <header class="TitleBar" :class="{ lights: isMac && !fullscreen }" data-tiny-drag>
    <div v-if="state.open.length" class="DbTabs">
      <div
        v-for="(d, i) in state.open"
        :key="d.path"
        class="DbTab"
        :class="{ on: isActive(d) }"
        :title="tilde(d.path)"
        data-tiny-nodrag
        draggable="true"
        @click="pick(d)"
        @auxclick.prevent="$event.button === 1 && closeDatabase(d.path)"
        @contextmenu.prevent="tabMenu($event, d)"
        @dragstart="dragStart($event, i)"
        @dragover="dragOver"
        @drop="drop($event, i)"
        @dragend="dragFrom = -1"
      >
        <Icon :icon="d.readOnly ? 'mdi:database-lock-outline' : 'mdi:database'" class="DbIcon" />
        <span class="DbName">{{ d.name }}</span>
        <span v-if="isActive(d) && state.db" class="DbSize">{{ fmtBytes(state.db.size) }}</span>
        <button class="X" title="Close database (⇧⌘W)" @click.stop="closeDatabase(d.path)"><Icon icon="mdi:close" /></button>
      </div>
    </div>
    <span v-else class="AppName">SQLittle</span>
    <button class="sl-iconbtn Add" data-tiny-nodrag title="Open a database" @click="addMenu"><Icon icon="mdi:plus" /></button>
    <span class="Grow" />
    <template v-if="state.db">
      <button class="sl-iconbtn" data-tiny-nodrag title="Command palette (⌘K)" @click="state.paletteOpen = true">
        <Icon icon="mdi:magnify" /> <span class="Hint">Search tables, commands…</span> <span class="sl-kbd">⌘K</span>
      </button>
      <button class="sl-iconbtn" data-tiny-nodrag title="New table" :disabled="state.db.readOnly" @click="openModal('designer', {})"><Icon icon="mdi:table-plus" /></button>
      <button class="sl-iconbtn" data-tiny-nodrag title="Import…" :disabled="state.db.readOnly" @click="openModal('importCsv', {})"><Icon icon="mdi:import" /></button>
      <button class="sl-iconbtn" data-tiny-nodrag :class="{ 'is-on': state.sidebar }" title="Toggle sidebar (⌘\)" @click="state.sidebar = !state.sidebar"><Icon icon="mdi:dock-left" /></button>
    </template>
  </header>
</template>

<style scoped>
.TitleBar {
  height: var(--sl-titlebar-h);
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 10px;
  background: var(--octans-surface-sunken, var(--octans-surface-app));
  border-bottom: 1px solid var(--octans-border);
  flex: none;
}

.TitleBar.lights {
  /* room for the traffic lights, in screen points whatever the zoom */
  padding-left: calc(84px / var(--sl-zoom));
}

.AppName {
  font-weight: 600;
  color: var(--octans-text-subdued);
}

.DbTabs {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  overflow: hidden;
  flex: 0 1 auto;
}

.DbTab {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 4px 0 10px;
  border: 1px solid transparent;
  border-radius: 8px;
  color: var(--octans-text-subdued);
  max-width: 240px;
  min-width: 90px;
  flex: 0 1 auto;
  cursor: default;
  user-select: none;
}

.DbTab:hover {
  background: var(--octans-surface-hover);
}

.DbTab.on {
  color: var(--octans-text);
  background: var(--octans-surface);
  border-color: var(--octans-border);
}

.DbIcon {
  flex: none;
}

.DbTab.on .DbIcon {
  color: var(--octans-text-primary);
}

.DbName {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.DbSize {
  font-size: 11.5px;
  color: var(--octans-text-subdued);
  white-space: nowrap;
}

.X {
  font: inherit;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  flex: none;
  padding: 0;
  border: 0;
  border-radius: 5px;
  background: none;
  color: var(--octans-text-subdued);
  opacity: 0;
}

.DbTab:hover .X,
.DbTab.on .X {
  opacity: 1;
}

.X:hover {
  background: var(--octans-surface-hover);
  color: var(--octans-text);
}

.Add {
  flex: none;
}

.Grow {
  flex: 1;
}

.Hint {
  font-size: 12px;
  margin-right: 8px;
}
</style>
