<script setup lang="ts">
// The menu showContextMenu() opens. Kept inside the viewport, closed by
// any click elsewhere, Escape, scrolling or the window losing focus.
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ActionList } from '@octans/ui'
import { contextMenu, hideContextMenu } from '../lib/contextMenu'

const el = ref<HTMLElement | null>(null)
const pos = ref({ left: 0, top: 0 })

watch(() => [contextMenu.open, contextMenu.x, contextMenu.y], async () => {
  if (!contextMenu.open) return
  pos.value = { left: contextMenu.x, top: contextMenu.y }
  await nextTick()
  const r = el.value?.getBoundingClientRect()
  if (!r) return
  const pad = 6
  pos.value = {
    left: Math.max(pad, Math.min(contextMenu.x, innerWidth - r.width - pad)),
    top: contextMenu.y + r.height > innerHeight - pad ? Math.max(pad, contextMenu.y - r.height) : contextMenu.y,
  }
})

function onDown(e: MouseEvent) {
  if (!contextMenu.open) return
  const t = e.target as HTMLElement
  // submenus are teleported popovers: clicks in them are not "outside"
  if (el.value?.contains(t) || t.closest('[data-popper-content], .UIElement[class*="ActionListMenu"]')) return
  hideContextMenu()
}
function onKey(e: KeyboardEvent) { if (e.key === 'Escape' && contextMenu.open) { e.stopPropagation(); hideContextMenu() } }
const close = () => hideContextMenu()

onMounted(() => {
  addEventListener('mousedown', onDown, true)
  addEventListener('keydown', onKey, true)
  addEventListener('blur', close)
  addEventListener('resize', close)
  addEventListener('wheel', close, { passive: true })
})
onBeforeUnmount(() => {
  removeEventListener('mousedown', onDown, true)
  removeEventListener('keydown', onKey, true)
  removeEventListener('blur', close)
  removeEventListener('resize', close)
  removeEventListener('wheel', close)
})
</script>

<template>
  <Teleport to="body">
    <div v-if="contextMenu.open" ref="el" class="UIElement ContextMenu"
      :style="{ left: pos.left + 'px', top: pos.top + 'px' }" @contextmenu.prevent>
      <ActionList :sections="contextMenu.sections" auto-open @close="hideContextMenu" />
    </div>
  </Teleport>
</template>

<style scoped>
.ContextMenu {
  position: fixed;
  z-index: 3000;
  min-width: 200px;
}
</style>
