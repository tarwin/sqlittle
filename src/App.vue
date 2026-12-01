<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, watch } from 'vue'
import { SaveBar, Splitter, UiProvider, setTheme, toast, useSaveBar } from '@octans/ui'
import { api } from './lib/api'
import {
  activeHandle, activeTab, forgetRecent, loadOpenDbs, loadRecents, onRecentsChanged, openModal, openPath, openQuery, state,
} from './lib/store'
import { isFrontWindow, isMainWindow, reportFocus } from './lib/windows'
import { commands, menuBar, menuIds, runCommand, ui } from './lib/commands'
import { commandForEvent, loadBindings, onBindingsChanged } from './lib/keys'
import { loadPrefs, prefs, stepZoom } from './lib/settings'
import { checkAi } from './lib/ai'
import { cycleTab } from './lib/store'
import TitleBar from './components/TitleBar.vue'
import Sidebar from './components/Sidebar.vue'
import TabStrip from './components/TabStrip.vue'
import StatusBar from './components/StatusBar.vue'
import Welcome from './components/Welcome.vue'
import ContextMenu from './components/ContextMenu.vue'
import TableTab from './components/TableTab.vue'
import QueryTab from './components/QueryTab.vue'
import InfoTab from './components/InfoTab.vue'
import ModalHost from './modals/ModalHost.vue'
import CommandPalette from './components/CommandPalette.vue'

const DiagramTab = defineAsyncComponent(() => import('./components/DiagramTab.vue'))

/** ids in the menu bar: their shortcuts work through it, the rest through onKey */
let inMenu = new Set<string>()
async function syncMenu() {
  const m = menuBar(ui.theme)
  inMenu = menuIds(m)
  await tiny.menu.set(m).catch(() => {})
}
onRecentsChanged(syncMenu)
onBindingsChanged(() => void syncMenu())

// The save bar follows the active tab's staged edits.
const dirty = computed(() => activeTab.value?.dirty ?? 0)
const saveState = computed(() => (dirty.value ? 'changed' : 'unchanged'))
useSaveBar({
  onSave: () => void activeHandle()?.save?.(),
  onDiscard: () => activeHandle()?.discard?.(),
})

function onMenu(id: string) {
  if (id.startsWith('recent:')) {
    const r = state.recents[Number(id.slice(7))]
    if (r) void openPath(r.path)
    return
  }
  if (id === 'recent-clear') {
    for (const r of [...state.recents]) void forgetRecent(r.path)
    return
  }
  if (id === 'check-updates') return // the backend handles it
  runCommand(id)
}

async function onFiles(paths: string[]) {
  // Drops and Finder opens reach every window: only the front one acts.
  if (!(await isFrontWindow())) return
  const db = paths.find((p) => !/\.(csv|tsv|txt|sql)$/i.test(p))
  const csv = paths.find((p) => /\.(csv|tsv|txt)$/i.test(p))
  const sql = paths.find((p) => /\.sql$/i.test(p))
  if (db) await openPath(db)
  else if (csv && state.db) openModal('importCsv', { path: csv })
  else if (sql && state.db) {
    const text = await api.readTextFile(sql)
    openQuery(text, sql.split(/[\\/]/).pop(), sql)
  } else if (!state.db) {
    toast({ title: 'Open a database first', content: 'Then drop CSV or SQL files to import them.', tone: 'info' })
  }
}

function onKey(e: KeyboardEvent) {
  // a shortcut given to a command that has no menu item (Settings › Keyboard)
  // ⌘= / ⌘− are View menu keys; ⌘+ (shift held) doesn't match ⌘=, so catch it here
  if ((tiny.system.isMacOS() ? e.metaKey : e.ctrlKey) && !e.altKey && e.key === '+') {
    e.preventDefault()
    void stepZoom(1)
    return
  }
  const bound = commandForEvent(e, inMenu)
  if (bound) {
    e.preventDefault()
    runCommand(bound.id)
    return
  }
  const mod = e.metaKey || e.ctrlKey
  // ⌘1…⌘9 pick a tab, ⌘9 the last one
  if (mod && !e.shiftKey && !e.altKey && /^[1-9]$/.test(e.key) && state.tabs.length) {
    e.preventDefault()
    const i = e.key === '9' ? state.tabs.length - 1 : Number(e.key) - 1
    if (state.tabs[i]) state.active = state.tabs[i].id
  } else if ((e.ctrlKey && e.key === 'Tab') || (e.metaKey && e.shiftKey && (e.key === ']' || e.key === '}'))) {
    e.preventDefault(); cycleTab(1)
  } else if ((e.ctrlKey && e.shiftKey && e.key === 'Tab') || (e.metaKey && e.shiftKey && (e.key === '[' || e.key === '{'))) {
    e.preventDefault(); cycleTab(-1)
  }
}

async function loadTheme() {
  const saved = await tiny.store.get('theme')
  ui.theme = saved === 'light' || saved === 'dark' ? saved : 'system'
  setTheme(ui.theme)
}

// Coming to the front: claim the menu, and catch up on what other windows
// changed meanwhile (theme, recents — the menu bar is shared by all).
async function onFocus() {
  reportFocus()
  // checkAi too: the model may have finished downloading meanwhile
  await Promise.all([loadTheme(), loadRecents(), loadPrefs(), checkAi()])
  await loadBindings() // rebuilds the menu
}

onMounted(async () => {
  await Promise.all([loadTheme(), loadRecents(), loadPrefs(), checkAi()])
  await loadBindings() // rebuilds the menu
  // The backend sends menu clicks to the focused window only.
  tiny.api.on('sl-menu', (e: { id: string }) => onMenu(e.id))
  // another window changed a setting, the theme or a shortcut
  tiny.api.on('sl-prefs', () => void (async () => {
    await Promise.all([loadTheme(), loadPrefs()])
    await loadBindings() // rebuilds the menu
  })())
  addEventListener('focus', () => void onFocus())
  // Belt and braces, in case a window becomes key without a focus event:
  // the first click after a blur claims the menu too.
  let front = document.hasFocus()
  addEventListener('blur', () => { front = false })
  addEventListener('pointerdown', () => { if (!front) { front = true; reportFocus() } }, true)
  if (document.hasFocus()) reportFocus()
  tiny.app.onOpenFiles((paths) => void onFiles(paths))
  tiny.win.onDrop((paths) => void onFiles(paths))
  addEventListener('keydown', onKey)
  void tiny.win.setMinSize(860, 520).catch(() => {})

  // A window opened for a database (Open in New Window, Move to New Window)
  const pending = await api.claimPending().catch(() => null)
  // after a reload (dev HMR, or the page restarting) pick up the open database
  const cur = await api.current().catch(() => null)
  const last = isMainWindow && (prefs.reopenAtLaunch || cur) ? await loadOpenDbs() : null
  if (pending) await openPath(pending.path, pending.readOnly)
  else if (cur && !state.db) await openPath(cur.path, cur.readOnly, { asked: true })
  else if (last && !state.db) await openPath(last.path, last.readOnly, { asked: true })
})

watch(() => state.db?.readOnly, () => void syncMenu())
watch(() => prefs.density, () => void syncMenu()) // the View › Density tick
void commands
</script>

<template>
  <UiProvider>
    <div class="App">
      <TitleBar />
      <Welcome v-if="!state.db" class="Main" />
      <div v-else class="Main Work">
        <Splitter :size="240" :min="160" :max="480" collapsible :collapsed="!state.sidebar" storage-key="sl-sidebar"
          label="Resize the sidebar" class="Outer" @update:collapsed="state.sidebar = !$event">
          <template #start><Sidebar /></template>
          <template #end>
            <div class="Workspace">
              <TabStrip />
              <div class="Panes">
                <template v-for="t in state.tabs" :key="t.id">
                  <div v-show="t.id === state.active" class="Pane">
                    <TableTab v-if="t.kind === 'table'" :tab="t" />
                    <QueryTab v-else-if="t.kind === 'query'" :tab="t" />
                    <InfoTab v-else-if="t.kind === 'info'" />
                    <DiagramTab v-else-if="t.kind === 'diagram'" :active="t.id === state.active" />
                  </div>
                </template>
                <div v-if="!state.tabs.length" class="NoTabs subdued">
                  <p>Pick a table on the left, or</p>
                  <button class="sl-iconbtn" @click="openQuery()">open a new query (⌘T)</button>
                </div>
              </div>
            </div>
          </template>
        </Splitter>
      </div>
      <StatusBar />
      <SaveBar :state="saveState" :confirm-discard="true"
        :translations="{ unsavedChanges: `${dirty} unsaved change${dirty === 1 ? '' : 's'} in ${activeTab?.title ?? ''}` }" />
    </div>
    <ContextMenu />
    <ModalHost />
    <CommandPalette />
  </UiProvider>
</template>

<style scoped>
.App {
  height: 100vh;
  display: flex;
  flex-direction: column;
  position: relative;
  overflow: hidden;
}

.Main {
  flex: 1;
  min-height: 0;
}

.Work {
  display: flex;
}

.Outer {
  flex: 1;
  min-width: 0;
}

.Workspace {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-width: 0;
  background: var(--octans-surface);
}

.Panes {
  flex: 1;
  min-height: 0;
  position: relative;
}

.Pane {
  position: absolute;
  inset: 0;
}

.NoTabs {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}
</style>
