<script setup lang="ts">
// Opens whichever dialog state.modal names. A few "modals" are really
// one-shot actions (pick a file, confirm, run) and finish here.
import { computed, defineAsyncComponent, watch } from 'vue'
import { confirmModal, toast } from '@octans/ui'
import { api, errText } from '../lib/api'
import { dataChanged, refreshSchema, state } from '../lib/store'

const views: Record<string, ReturnType<typeof defineAsyncComponent>> = {
  export: defineAsyncComponent(() => import('./ExportModal.vue')),
  importCsv: defineAsyncComponent(() => import('./ImportCsvModal.vue')),
  designer: defineAsyncComponent(() => import('./TableDesigner.vue')),
  index: defineAsyncComponent(() => import('./IndexModal.vue')),
  history: defineAsyncComponent(() => import('./HistoryModal.vue')),
  stats: defineAsyncComponent(() => import('./StatsModal.vue')),
  shortcuts: defineAsyncComponent(() => import('./ShortcutsModal.vue')),
  settings: defineAsyncComponent(() => import('./SettingsModal.vue')),
  aiExplain: defineAsyncComponent(() => import('./AiExplainModal.vue')),
}

const view = computed(() => (state.modal ? views[state.modal.kind] : null))
const close = () => { state.modal = null }

async function importSql() {
  const path = await tiny.dialog.openFile({ types: ['sql', 'txt'] })
  if (!path) return
  const ok = await confirmModal({
    title: `Run ${path.split(/[\\/]/).pop()}?`,
    content: `Every statement in the file runs against ${state.db?.name}. If the file has no transaction of its own, a failure undoes all of it.`,
    primaryActionLabel: 'Run',
  })
  if (!ok) return
  try {
    const r = await api.importSql(path)
    await refreshSchema()
    dataChanged()
    toast({ title: 'SQL file ran', content: `${Math.round(r.ms)} ms`, tone: 'success' })
  } catch (e) {
    toast({ title: 'The SQL file failed', content: errText(e), tone: 'error', duration: 10000 })
  }
}

async function saveCopy() {
  const path = await tiny.dialog.saveFile({ types: ['db', 'sqlite'], name: (state.db?.name.replace(/\.\w+$/, '') ?? 'copy') + ' copy.db' })
  if (!path) return
  try {
    await api.maintenance('vacuum_into', path)
    toast({ title: 'Saved a copy', content: path, tone: 'success', actions: [{ label: 'Show', onAction: () => void tiny.app.shell.reveal(path) }] })
  } catch (e) {
    toast({ title: 'Couldn’t save a copy', content: errText(e), tone: 'error' })
  }
}

watch(() => state.modal, (m) => {
  if (!m) return
  if (m.kind === 'importSql') { close(); void importSql() }
  else if (m.kind === 'copy') { close(); void saveCopy() }
})
</script>

<template>
  <component :is="view" v-if="view && state.modal" :key="JSON.stringify(state.modal)" v-bind="state.modal.props ?? {}" @close="close" />
</template>
