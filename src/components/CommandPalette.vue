<script setup lang="ts">
// ⌘K: jump to a table, column or saved tab, or run any command.
import { computed, nextTick, ref, watch } from 'vue'
import { Icon } from '@octans/ui'
import { commands } from '../lib/commands'
import { openTable, state, tables } from '../lib/store'

interface Hit { key: string; label: string; detail?: string; icon: string; hint?: string; run: () => void; score: number }

const q = ref('')
const sel = ref(0)
const input = ref<HTMLInputElement>()
const list = ref<HTMLElement>()

watch(() => state.paletteOpen, async (o) => {
  if (!o) return
  q.value = ''
  sel.value = 0
  await nextTick()
  input.value?.focus()
})

/** subsequence match, rewarding prefixes and word starts */
function score(text: string, needle: string): number {
  if (!needle) return 1
  const t = text.toLowerCase()
  const i = t.indexOf(needle)
  if (i === 0) return 100 - t.length / 100
  if (i > 0) return (/[\s_.\-]/.test(t[i - 1]) ? 80 : 60) - t.length / 100
  let p = 0
  for (const ch of needle) { p = t.indexOf(ch, p); if (p < 0) return 0; p++ }
  return 20 - t.length / 100
}

const hits = computed<Hit[]>(() => {
  const n = q.value.trim().toLowerCase()
  const out: Hit[] = []
  for (const t of state.tabs) {
    const s = score(t.title, n)
    if (s && n) out.push({ key: 'tab:' + t.id, label: t.title, detail: 'open tab', icon: 'mdi:tab', score: s + 5, run: () => { state.active = t.id } })
  }
  for (const t of tables.value) {
    const s = score(t.name, n)
    if (s) out.push({ key: 't:' + t.name, label: t.name, detail: t.type === 'view' ? 'view' : `${(state.counts[t.name] ?? 0).toLocaleString()} rows`, icon: t.type === 'view' ? 'mdi:eye-outline' : 'mdi:table', score: s + 10, run: () => openTable(t.name, { pin: true }) })
    if (n.length >= 2) for (const c of t.columns) {
      const cs = score(c.name, n)
      if (cs >= 60) out.push({ key: `c:${t.name}.${c.name}`, label: c.name, detail: `column of ${t.name}`, icon: 'mdi:table-column', score: cs - 15, run: () => openTable(t.name, { view: 'structure', pin: true }) })
    }
  }
  for (const c of commands) {
    if (c.when && !c.when()) continue
    const s = score(c.label, n) || score(c.group + ' ' + c.label, n) * 0.8
    if (s) out.push({ key: 'cmd:' + c.id, label: c.label, detail: c.group, icon: c.icon ?? 'mdi:console-line', hint: c.hint, score: n ? s : 0, run: () => void c.run() })
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 60)
})

watch(hits, () => { sel.value = 0 })

function close() { state.paletteOpen = false }
function go(h: Hit | undefined) {
  if (!h) return
  close()
  h.run()
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') sel.value = Math.min(hits.value.length - 1, sel.value + 1)
  else if (e.key === 'ArrowUp') sel.value = Math.max(0, sel.value - 1)
  else if (e.key === 'Enter') go(hits.value[sel.value])
  else if (e.key === 'Escape') close()
  else return
  e.preventDefault()
  nextTick(() => list.value?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }))
}
</script>

<template>
  <Teleport to="body">
    <div v-if="state.paletteOpen" class="Scrim" @mousedown.self="close">
      <div class="Palette" role="dialog" aria-label="Command palette">
        <div class="In">
          <Icon icon="mdi:magnify" class="Mag" />
          <input ref="input" v-model="q" placeholder="Go to a table or column, or run a command…" spellcheck="false" @keydown="onKey" @blur="close" />
        </div>
        <div ref="list" class="List" @mousedown.prevent>
          <div v-for="(h, i) in hits" :key="h.key" class="Hit" :class="{ on: i === sel }" @mousemove="sel = i" @click="go(h)">
            <Icon :icon="h.icon" class="HIcon" />
            <span class="ellipsis">{{ h.label }}</span>
            <span class="subdued Detail ellipsis">{{ h.detail }}</span>
            <span v-if="h.hint" class="sl-kbd">{{ h.hint }}</span>
          </div>
          <p v-if="!hits.length" class="subdued Empty">Nothing matches.</p>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.Scrim { position: fixed; inset: 0; z-index: 900; background: rgba(0, 0, 0, 0.12); display: flex; justify-content: center; align-items: flex-start; padding-top: 12vh; }
.Palette { width: 600px; max-width: 92vw; background: var(--octans-surface-raised, var(--octans-surface)); border: 1px solid var(--octans-border); border-radius: 12px; box-shadow: var(--octans-shadow-md), 0 24px 60px rgba(0, 0, 0, 0.25); overflow: hidden; }
.In { display: flex; align-items: center; gap: 8px; padding: 0 14px; border-bottom: 1px solid var(--octans-border); }
.Mag { color: var(--octans-text-subdued); font-size: 18px; }
.In input { flex: 1; font: inherit; font-size: 15px; height: 48px; border: 0; outline: none; background: transparent; color: var(--octans-text); }
.List { max-height: 380px; overflow: auto; padding: 6px; }
.Hit { display: flex; align-items: center; gap: 10px; height: 34px; padding: 0 10px; border-radius: 7px; font-size: 13px; }
.Hit.on { background: var(--octans-surface-selected); }
.HIcon { color: var(--octans-text-subdued); flex: none; }
.Hit.on .HIcon { color: var(--octans-text-primary); }
.Detail { margin-left: auto; font-size: 12px; padding-left: 10px; max-width: 45%; }
.Empty { padding: 20px; text-align: center; }
</style>
