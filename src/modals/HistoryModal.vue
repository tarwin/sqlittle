<script setup lang="ts">
// Every query run from the editor, newest first. Star the ones to keep —
// starred queries survive the 500-entry trim.
import { computed, onMounted, ref } from 'vue'
import { Icon, Modal, ModalSection, SegmentedControl, TextField } from '@octans/ui'
import { getHistory, setHistory, type HistoryEntry } from '../lib/history'
import { openQuery, state } from '../lib/store'
import { fmtMs } from '../lib/values'

const props = defineProps<{ onPick?: (sql: string, replace: boolean) => void }>()
const emit = defineEmits<{ close: [] }>()

const all = ref<HistoryEntry[]>([])
const q = ref('')
const scope = ref<'db' | 'all' | 'starred'>('db')
const sel = ref(0)
onMounted(async () => { all.value = await getHistory() })

const list = computed(() => {
  const needle = q.value.toLowerCase()
  return all.value.filter((h) =>
    (scope.value === 'all' || (scope.value === 'starred' ? h.starred : h.db === state.db?.path)) &&
    (!needle || h.sql.toLowerCase().includes(needle))).slice(0, 300)
})

async function star(h: HistoryEntry) {
  h.starred = !h.starred
  await setHistory(all.value)
}
async function remove(h: HistoryEntry) {
  all.value = all.value.filter((x) => x !== h)
  await setHistory(all.value)
}
function pick(h: HistoryEntry, how: 'insert' | 'replace' | 'tab') {
  if (how === 'tab' || !props.onPick) openQuery(h.sql)
  else props.onPick(h.sql, how === 'replace')
  emit('close')
}
function when(t: number) {
  const d = new Date(t)
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') { sel.value = Math.min(list.value.length - 1, sel.value + 1); e.preventDefault() }
  else if (e.key === 'ArrowUp') { sel.value = Math.max(0, sel.value - 1); e.preventDefault() }
  else if (e.key === 'Enter' && list.value[sel.value]) { pick(list.value[sel.value], e.metaKey ? 'tab' : 'replace'); e.preventDefault() }
}
</script>

<template>
  <Modal :visible="true" title="Query history" :dialog-style="{ width: '760px' }"
    :secondary-actions="[{ label: 'Close', onAction: () => emit('close') }]" @close="emit('close')">
    <ModalSection>
      <div class="Top" @keydown="onKey">
        <div class="Search"><TextField v-model="q" placeholder="Search history" prefix-icon="mdi:magnify" autofocus @input="sel = 0" /></div>
        <SegmentedControl v-model="scope" size="small" :options="[{ value: 'db', label: 'This database' }, { value: 'all', label: 'All' }, { value: 'starred', label: 'Starred' }]" />
      </div>
      <div class="List">
        <div v-for="(h, i) in list" :key="h.at + h.sql" class="Entry" :class="{ on: i === sel, bad: !h.ok }" @mouseenter="sel = i" @dblclick="pick(h, 'replace')">
          <button class="sl-iconbtn Star" :class="{ is: h.starred }" :title="h.starred ? 'Unstar' : 'Star'" @click="star(h)"><Icon :icon="h.starred ? 'mdi:star' : 'mdi:star-outline'" /></button>
          <pre class="mono Sql">{{ h.sql.trim() }}</pre>
          <div class="Meta subdued">
            <span>{{ when(h.at) }}</span>
            <span v-if="h.ok">{{ fmtMs(h.ms) }}</span><span v-else class="Err">failed</span>
            <span v-if="scope !== 'db'" class="ellipsis Db">{{ h.db.split(/[\\/]/).pop() }}</span>
          </div>
          <div class="Acts">
            <button v-if="onPick" class="sl-iconbtn" title="Replace the editor's text" @click="pick(h, 'replace')"><Icon icon="mdi:swap-horizontal" /></button>
            <button v-if="onPick" class="sl-iconbtn" title="Insert at the cursor" @click="pick(h, 'insert')"><Icon icon="mdi:import" /></button>
            <button class="sl-iconbtn" title="Open in a new tab" @click="pick(h, 'tab')"><Icon icon="mdi:tab-plus" /></button>
            <button class="sl-iconbtn" title="Forget" @click="remove(h)"><Icon icon="mdi:close" /></button>
          </div>
        </div>
        <p v-if="!list.length" class="subdued Empty">{{ all.length ? 'Nothing matches.' : 'Queries you run show up here.' }}</p>
      </div>
      <p class="subdued Hint">↩ replaces the editor's text · ⌘↩ opens it in a new tab · double-click works too</p>
    </ModalSection>
  </Modal>
</template>

<style scoped>
.Top { display: flex; gap: 12px; align-items: center; margin-bottom: 10px; }
.Search { flex: 1; }
.List { height: 420px; overflow: auto; border: 1px solid var(--octans-border); border-radius: var(--octans-radius-field); }
.Entry { display: grid; grid-template-columns: 28px 1fr auto; grid-template-rows: auto auto; gap: 2px 8px; padding: 8px 10px 8px 4px; border-bottom: 1px solid var(--octans-border); position: relative; }
.Entry.on { background: var(--octans-surface-hover); }
.Star { grid-row: 1 / 3; align-self: start; }
.Star.is { color: var(--octans-text-warning); }
.Sql { margin: 0; font-size: 12px; white-space: pre-wrap; max-height: 5.4em; overflow: hidden; grid-column: 2 / 4; }
.Meta { grid-column: 2; display: flex; gap: 10px; font-size: 11.5px; min-width: 0; }
.Db { max-width: 200px; }
.Err { color: var(--octans-text-error); }
.Acts { position: absolute; right: 8px; top: 6px; display: none; gap: 2px; background: var(--octans-surface); border-radius: 6px; box-shadow: var(--octans-shadow-sm); padding: 2px; }
.Entry.on .Acts { display: flex; }
.Empty { padding: 30px; text-align: center; }
.Hint { font-size: 11.5px; margin: 8px 0 0; }
</style>
