<script setup lang="ts">
import { Modal, ModalSection } from '@octans/ui'
import { commands } from '../lib/commands'
import { openModal } from '../lib/store'

const emit = defineEmits<{ close: [] }>()
const extra = [
  { group: 'Grid', items: [
    ['Edit cell', '↩ or start typing'], ['Commit edit', '↩'], ['Newline in cell', '⌥↩'], ['Cancel edit', 'Esc'],
    ['Next cell', '⇥'], ['Extend selection', '⇧ + arrows'], ['Select all', '⌘A'], ['Copy / paste', '⌘C / ⌘V'],
    ['Set NULL', '⌫ on a selection'], ['Undo / redo staged edit', '⌘Z / ⇧⌘Z'], ['Follow foreign key', 'the → button in the cell'],
  ] },
  { group: 'Editor', items: [
    ['Run statement at cursor', '⌘↩'], ['Run everything', '⇧⌘↩'], ['Toggle comment', '⌘/'], ['Autocomplete', '⌃Space'],
    ['Find / replace', '⌘F'], ['Format', '⌥⇧F'],
  ] },
  { group: 'Tabs', items: [['Go to tab 1–8', '⌘1 … ⌘8'], ['Last tab', '⌘9'], ['Next / previous tab', '⌃⇥ / ⌃⇧⇥'], ['Close tab', '⌘W']] },
]
const groups = [...new Set(commands.filter((c) => c.hint).map((c) => c.group))].map((g) => ({
  group: g, items: commands.filter((c) => c.group === g && c.hint).map((c) => [c.label, c.hint!]),
}))
</script>

<template>
  <Modal :visible="true" title="Keyboard shortcuts" :dialog-style="{ width: '760px' }"
    :secondary-actions="[{ label: 'Customize…', onAction: () => openModal('settings', { section: 'keys' }) }, { label: 'Close', onAction: () => emit('close') }]" @close="emit('close')">
    <ModalSection>
      <div class="Cols">
        <section v-for="g in [...groups, ...extra]" :key="g.group">
          <h4>{{ g.group }}</h4>
          <div v-for="[l, k] in g.items" :key="l" class="Row"><span>{{ l }}</span><span class="sl-kbd">{{ k }}</span></div>
        </section>
      </div>
    </ModalSection>
  </Modal>
</template>

<style scoped>
.Cols { columns: 2; column-gap: 28px; }
section { break-inside: avoid; margin-bottom: 16px; }
h4 { margin: 0 0 6px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--octans-text-subdued); }
.Row { display: flex; justify-content: space-between; gap: 12px; font-size: 12.5px; padding: 3px 0; border-bottom: 1px solid var(--octans-border); }
</style>
