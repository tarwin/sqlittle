<script setup lang="ts">
// Settings…: general preferences and keyboard shortcuts. Every change saves
// at once (no OK button), and the menu bar picks up new shortcuts live.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Checkbox, Icon, Modal, ModalSection, SegmentedControl, TextField } from '@octans/ui'
import { commands, setThemePref } from '../lib/commands'
import {
  bindingFromEvent, bindingOf, defaultBinding, hintFor, isFixed, keyState, reservedBy, resetAllBindings,
  resetBinding, setBinding,
} from '../lib/keys'
import { DENSITY_OPTIONS, ZOOM_OPTIONS, prefs, setPref, type Density } from '../lib/settings'

const props = defineProps<{ section?: 'general' | 'keys' }>()
const emit = defineEmits<{ close: [] }>()

const section = ref<'general' | 'keys'>(props.section ?? 'general')
const sections = [{ value: 'general', label: 'General' }, { value: 'keys', label: 'Keyboard Shortcuts' }]

// ── general ──
const theme = ref<'system' | 'light' | 'dark'>('system')
onMounted(async () => {
  const t = await tiny.store.get('theme').catch(() => null)
  theme.value = t === 'light' || t === 'dark' ? t : 'system'
})
const themes = [{ value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]
const densityHelp = computed(() => DENSITY_OPTIONS.find((o) => o.value === prefs.density)?.help ?? '')
const densityOptions = DENSITY_OPTIONS.map(({ label, value, icon }) => ({ label, value, icon }))

function pickTheme(v: string) {
  theme.value = v as typeof theme.value
  void setThemePref(theme.value)
}

// ── shortcuts ──
const filter = ref('')
const recording = ref<string | null>(null)
const note = ref<{ id: string; text: string; tone: 'info' | 'warn' } | null>(null)

const groups = computed(() => {
  void keyState.custom // re-render when bindings change
  const q = filter.value.trim().toLowerCase()
  const list = commands.filter((c) => {
    if (!q) return true
    const b = bindingOf(c.id)
    return c.label.toLowerCase().includes(q) || c.group.toLowerCase().includes(q) ||
      (b && hintFor(b).toLowerCase().includes(q)) || (isFixed(c.id) && c.hint?.toLowerCase().includes(q))
  })
  return [...new Set(list.map((c) => c.group))].map((g) => ({ group: g, items: list.filter((c) => c.group === g) }))
})
const customCount = computed(() => Object.keys(keyState.custom).length)
const isCustom = (id: string) => id in keyState.custom

function startRecording(id: string) {
  recording.value = recording.value === id ? null : id
  note.value = null
}

const MODIFIER_KEYS = new Set(['Meta', 'Control', 'Alt', 'Shift', 'CapsLock', 'Fn'])

// Capture phase, on window: runs before the menu bar's key equivalents, the
// modal's Escape and the app's own shortcuts — preventDefault keeps the
// pressed shortcut from also running its command.
async function onKey(e: KeyboardEvent) {
  const id = recording.value
  if (!id) return
  e.preventDefault()
  e.stopImmediatePropagation()
  if (MODIFIER_KEYS.has(e.key)) return
  const plain = !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey
  if (plain && e.key === 'Escape') { recording.value = null; return }
  if (plain && (e.key === 'Backspace' || e.key === 'Delete')) {
    recording.value = null
    await setBinding(id, '')
    return
  }
  const b = bindingFromEvent(e)
  if (!b) {
    note.value = { id, text: `Hold ${tiny.system.isMacOS() ? '⌘' : 'Ctrl'} with a letter, a digit or punctuation. Esc cancels, ⌫ removes the shortcut.`, tone: 'warn' }
    return
  }
  const reserved = reservedBy(b, id)
  if (reserved) {
    note.value = { id, text: `${hintFor(b)} is ${reserved}. Try another.`, tone: 'warn' }
    return
  }
  recording.value = null
  const stolen = await setBinding(id, b)
  note.value = stolen ? { id, text: `${hintFor(b)} was ${stolen.label}; that has no shortcut now.`, tone: 'info' } : null
}
onMounted(() => addEventListener('keydown', onKey, true))
onBeforeUnmount(() => removeEventListener('keydown', onKey, true))
</script>

<template>
  <Modal :visible="true" title="Settings" :dialog-style="{ width: '720px' }"
    :secondary-actions="[{ label: 'Done', onAction: () => emit('close') }]" @close="emit('close')">
    <ModalSection>
      <SegmentedControl v-model="section" :options="sections" full-width />
    </ModalSection>

    <ModalSection v-if="section === 'general'">
      <div class="Prefs">
        <section>
          <h3>Theme</h3>
          <SegmentedControl :model-value="theme" :options="themes" full-width @update:model-value="pickTheme($event as string)" />
        </section>
        <section>
          <h3>Density</h3>
          <SegmentedControl :model-value="prefs.density" :options="densityOptions" full-width
            @update:model-value="setPref('density', $event as Density)" />
          <p class="Hint">{{ densityHelp }}</p>
          <!-- a few fake grid rows that follow the density, so the choice shows here -->
          <div class="Sample" aria-hidden="true">
            <div v-for="n in 3" :key="n" class="SampleRow">
              <span class="SId" /><span class="SText" :style="{ width: 64 - n * 11 + '%' }" /><span class="SNum" />
            </div>
          </div>
        </section>
        <section>
          <h3>Size</h3>
          <SegmentedControl :model-value="prefs.zoom" :options="ZOOM_OPTIONS" full-width
            @update:model-value="setPref('zoom', $event as number)" />
          <p class="Hint">Makes text and everything else bigger or smaller. ⌘+ and ⌘− step through these; ⌘0 goes back to 100%.</p>
        </section>
        <section>
          <h3>At launch</h3>
          <Checkbox :model-value="prefs.reopenAtLaunch" label="Reopen the databases that were open when you quit"
            @update:model-value="setPref('reopenAtLaunch', !!$event)" />
        </section>
      </div>
    </ModalSection>

    <ModalSection v-else>
      <div class="KeysHead">
        <TextField v-model="filter" placeholder="Search commands or keys" class="Filter" />
        <button class="sl-iconbtn" :disabled="!customCount" @click="resetAllBindings(); note = null">
          <Icon icon="mdi:restore" /> Reset all
        </button>
      </div>
      <div class="Keys">
        <section v-for="g in groups" :key="g.group">
          <h4>{{ g.group }}</h4>
          <template v-for="c in g.items" :key="c.id">
            <div class="Row" :class="{ rec: recording === c.id }">
              <span class="Name">{{ c.label }}</span>
              <span v-if="isFixed(c.id)" class="sl-kbd Fixed" title="Built into the editor or tab bar">{{ c.hint }}</span>
              <template v-else>
                <button v-if="isCustom(c.id)" class="Mini" :title="defaultBinding(c.id) ? 'Back to ' + hintFor(defaultBinding(c.id)) : 'Back to no shortcut'"
                  @click="resetBinding(c.id); note = null"><Icon icon="mdi:restore" /></button>
                <button class="Key" :class="{ none: !bindingOf(c.id), custom: isCustom(c.id) }" @click="startRecording(c.id)">
                  {{ recording === c.id ? 'Press keys…' : bindingOf(c.id) ? hintFor(bindingOf(c.id)) : 'Add' }}
                </button>
              </template>
            </div>
            <div v-if="note && note.id === c.id" class="Note" :class="note.tone">{{ note.text }}</div>
          </template>
        </section>
        <p v-if="!groups.length" class="Empty">No commands match.</p>
      </div>
    </ModalSection>
  </Modal>
</template>

<style scoped>
.Prefs { display: flex; flex-direction: column; gap: 20px; max-height: max(200px, calc(100vh - 330px)); overflow: auto; padding-right: 4px; }
h3 { margin: 0 0 8px; font-size: 13px; font-weight: 600; }
.Hint { margin: 6px 0 0; font-size: 12px; color: var(--octans-text-subdued); }
.Sample { margin-top: 10px; border: 1px solid var(--octans-border); border-radius: 8px; overflow: hidden; }
.SampleRow { display: flex; align-items: center; gap: 12px; height: var(--sl-row-h); padding: 0 calc(var(--sl-cell-x) + 6px); border-bottom: 1px solid var(--octans-border); }
.SampleRow:last-child { border-bottom: 0; }
.SampleRow > span { height: 8px; border-radius: 4px; background: var(--octans-border); }
.SId { width: 28px; }
.SText { flex: none; }
.SNum { width: 52px; margin-left: auto; }
.KeysHead { display: flex; gap: 8px; align-items: center; margin-bottom: 10px; }
.Filter { flex: 1; }
.Keys { max-height: max(160px, calc(100vh - 450px)); overflow: auto; padding-right: 4px; }
section { margin-bottom: 14px; }
h4 { margin: 0 0 4px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--octans-text-subdued); }
.Row { display: flex; align-items: center; gap: 6px; font-size: 12.5px; padding: 3px 4px; border-bottom: 1px solid var(--octans-border); border-radius: 4px; }
.Row.rec { background: var(--octans-surface-hover); }
.Name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.Key {
  font: inherit; font-size: 12px; min-width: 76px; height: 24px; padding: 0 8px;
  border: 1px solid var(--octans-border); border-radius: 6px; background: var(--octans-surface); color: var(--octans-text);
}
.Key:hover { background: var(--octans-surface-hover); }
.Key.none { color: var(--octans-text-subdued); border-style: dashed; }
.Key.custom { border-color: var(--octans-border-primary, var(--octans-text-primary)); }
.Row.rec .Key { border-color: var(--octans-text-primary); color: var(--octans-text-primary); }
.Fixed { opacity: 0.7; }
.Mini { display: grid; place-items: center; width: 22px; height: 22px; padding: 0; border: 0; border-radius: 5px; background: none; color: var(--octans-text-subdued); }
.Mini:hover { background: var(--octans-surface-hover); color: var(--octans-text); }
.Note { font-size: 12px; padding: 4px 6px 6px; }
.Note.warn { color: var(--octans-text-warning); }
.Note.info { color: var(--octans-text-subdued); }
.Empty { color: var(--octans-text-subdued); font-size: 12.5px; }
</style>
