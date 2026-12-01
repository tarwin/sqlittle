<script setup lang="ts">
// Explain with AI: what a statement does, in plain English, from the
// on-device model. Can be dropped into the editor as a comment.
import { computed, onMounted, ref } from 'vue'
import { Modal, ModalSection, Spinner } from '@octans/ui'
import { errText } from '../lib/api'
import { explainSql } from '../lib/ai'

const props = defineProps<{ sql: string; onInsert?: (comment: string) => void }>()
const emit = defineEmits<{ close: [] }>()

const text = ref('')
const error = ref('')
const busy = ref(true)

onMounted(async () => {
  try {
    text.value = await explainSql(props.sql)
  } catch (e) {
    error.value = errText(e)
  } finally {
    busy.value = false
  }
})

/** The reply as a sentence or two and a bullet list. */
const parts = computed(() => {
  const lines = text.value.split('\n').map((l) => l.trim()).filter(Boolean)
  return {
    intro: lines.filter((l) => !/^[-*•]\s/.test(l)),
    bullets: lines.filter((l) => /^[-*•]\s/.test(l)).map((l) => l.replace(/^[-*•]\s+/, '').replace(/\*\*/g, '')),
  }
})

function asComment() {
  return text.value.split('\n').map((l) => '-- ' + l.trim()).filter((l) => l !== '-- ').join('\n') + '\n'
}

const actions = computed(() => [
  { label: 'Copy', disabled: !text.value, onAction: () => void tiny.clipboard.write({ text: text.value }) },
  ...(props.onInsert ? [{ label: 'Insert as Comment', disabled: !text.value, onAction: () => { props.onInsert!(asComment()); emit('close') } }] : []),
  { label: 'Close', onAction: () => emit('close') },
])
</script>

<template>
  <Modal :visible="true" title="What this SQL does" :dialog-style="{ width: '620px' }" :secondary-actions="actions" @close="emit('close')">
    <ModalSection>
      <pre class="Sql">{{ sql.length > 600 ? sql.slice(0, 600) + '…' : sql }}</pre>
      <div v-if="busy" class="Busy"><Spinner size="small" /> Asking the on-device model…</div>
      <p v-else-if="error" class="Err">Couldn’t explain it: {{ error }}</p>
      <div v-else class="Answer">
        <p v-for="(l, i) in parts.intro" :key="'i' + i">{{ l }}</p>
        <ul v-if="parts.bullets.length"><li v-for="(b, i) in parts.bullets" :key="'b' + i">{{ b }}</li></ul>
        <p class="Note">Written by Apple’s on-device model, which can be wrong.</p>
      </div>
    </ModalSection>
  </Modal>
</template>

<style scoped>
.Sql {
  margin: 0 0 14px;
  padding: 8px 10px;
  max-height: 160px;
  overflow: auto;
  font-family: var(--octans-font-mono);
  font-size: 12px;
  white-space: pre-wrap;
  background: var(--octans-surface-sunken, var(--octans-surface-hover));
  border-radius: 6px;
}
.Busy { display: flex; align-items: center; gap: 8px; color: var(--octans-text-subdued); font-size: 13px; }
.Err { color: var(--octans-text-error); font-size: 13px; }
.Answer { font-size: 13.5px; line-height: 1.5; max-height: max(160px, calc(100vh - 420px)); overflow: auto; }
.Answer p { margin: 0 0 8px; }
.Answer ul { margin: 0 0 8px; padding-left: 20px; }
.Answer li { margin: 2px 0; }
.Note { color: var(--octans-text-subdued); font-size: 12px; }
</style>
