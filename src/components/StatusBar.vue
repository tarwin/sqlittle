<script setup lang="ts">
import { computed } from 'vue'
import { Icon } from '@octans/ui'
import { activeTab, openSingleton, state, tables } from '../lib/store'

const total = computed(() => Object.values(state.counts).reduce<number>((s, n) => s + (n ?? 0), 0))
const dirty = computed(() => state.tabs.reduce((s, t) => s + (t.dirty ?? 0), 0))
</script>

<template>
  <footer class="Status">
    <template v-if="state.db">
      <span class="Item path mono ellipsis" :title="state.db.path">{{ state.db.path.replace(/^\/Users\/[^/]+/, '~') }}</span>
      <span class="Grow" />
      <span v-if="dirty" class="Item warn"><Icon icon="mdi:pencil-circle-outline" /> {{ dirty }} unsaved</span>
      <span v-if="state.inTransaction" class="Item info"><Icon icon="mdi:source-branch" /> transaction open</span>
      <span v-if="state.db.readOnly" class="Item warn"><Icon icon="mdi:lock-outline" /> read-only</span>
      <span class="Item">{{ tables.filter((t) => t.type !== 'view').length }} tables · {{ total.toLocaleString() }} rows</span>
      <button class="Item btn" title="Database info" @click="openSingleton('info')"><Icon icon="mdi:information-outline" /></button>
      <span v-if="activeTab?.kind === 'table'" class="Item subdued">{{ activeTab.table }}</span>
    </template>
  </footer>
</template>

<style scoped>
.Status {
  height: var(--sl-status-h);
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 10px;
  font-size: 11.5px;
  color: var(--octans-text-subdued);
  background: var(--octans-surface-sunken, var(--octans-surface-app));
  border-top: 1px solid var(--octans-border);
  flex: none;
}

.Item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

.path {
  max-width: 50%;
  display: block;
}

.Grow {
  flex: 1;
}

.warn {
  color: var(--octans-text-warning);
}

.info {
  color: var(--octans-text-info);
}

.btn {
  font: inherit;
  border: 0;
  background: transparent;
  color: inherit;
  padding: 0;
}

.btn:hover {
  color: var(--octans-text);
}
</style>
