<script setup lang="ts">
// The side panel for the focused cell: its whole value (the grid only shows
// the start of long text), pretty JSON, blobs as an image or hex, and edits
// that are staged like any other.
import { computed, ref, watch } from 'vue'
import { Button, SegmentedControl } from '@octans/ui'
import type { WriteValue } from '../shared/types'
import type { CellFull } from '../lib/api'
import { fmtBytes, kindOf, parseTyped, type AnyValue } from '../lib/values'

const props = defineProps<{
  column: { name: string; type?: string; notnull?: boolean; pk?: boolean | number } | null
  value: AnyValue | undefined
  /** fetches the full value when the grid only has a preview */
  load: (() => Promise<CellFull>) | null
  editable: boolean
  position?: string
}>()
const emit = defineEmits<{
  stage: [value: WriteValue]
  saveFile: []
  loadFile: []
  close: []
}>()

const full = ref<CellFull | null>(null)
const loading = ref(false)
const text = ref('')
const mode = ref<'text' | 'json' | 'hex' | 'image'>('text')
const jsonError = ref<string | null>(null)

const kind = computed(() => kindOf(props.value))
const isPreview = computed(() => {
  const v = props.value
  return !!v && typeof v === 'object' && ('$trunc' in v || '$blob' in v)
})

watch(() => [props.value, props.column?.name], async () => {
  full.value = null
  jsonError.value = null
  const v = props.value
  if (isPreview.value && props.load) {
    loading.value = true
    try { full.value = await props.load() } catch { full.value = null } finally { loading.value = false }
  }
  if (full.value?.kind === 'text') text.value = full.value.text
  else if (typeof v === 'string') text.value = v
  else if (typeof v === 'number') text.value = String(v)
  else if (v && typeof v === 'object' && '$int' in v) text.value = v.$int
  else if (v && typeof v === 'object' && '$sql' in v) text.value = v.$sql
  else text.value = ''
  const blob = full.value?.kind === 'blob' ? full.value : null
  if (blob) mode.value = blob.mime?.startsWith('image/') ? 'image' : 'hex'
  else if (looksJson(text.value)) mode.value = 'json'
  else mode.value = 'text'
  if (mode.value === 'json') prettify()
}, { immediate: true })

function looksJson(s: string) {
  const t = s.trim()
  return (t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']'))
}

function prettify() {
  try {
    text.value = JSON.stringify(JSON.parse(text.value), null, 2)
    jsonError.value = null
  } catch (e) {
    jsonError.value = (e as Error).message
  }
}

function minify() {
  try { text.value = JSON.stringify(JSON.parse(text.value)); jsonError.value = null } catch (e) { jsonError.value = (e as Error).message }
}

const blob = computed(() => (full.value?.kind === 'blob' ? full.value : null))
const imageUrl = computed(() => (blob.value?.mime?.startsWith('image/') ? `data:${blob.value.mime};base64,${blob.value.b64}` : ''))
const hexDump = computed(() => {
  const b = blob.value
  if (!b) return ''
  const bin = atob(b.b64.slice(0, 5464)) // first 4 KB
  const lines: string[] = []
  for (let off = 0; off < bin.length; off += 16) {
    const chunk = bin.slice(off, off + 16)
    const hex = [...chunk].map((ch) => ch.charCodeAt(0).toString(16).padStart(2, '0')).join(' ')
    const asc = [...chunk].map((ch) => { const c = ch.charCodeAt(0); return c >= 32 && c < 127 ? ch : '·' }).join('')
    lines.push(off.toString(16).padStart(8, '0') + '  ' + hex.padEnd(48) + ' ' + asc)
  }
  if (b.len > 4096) lines.push(`… ${fmtBytes(b.len - 4096)} more`)
  return lines.join('\n')
})

const modes = computed(() => blob.value
  ? [{ value: 'hex', label: 'Hex' }, ...(imageUrl.value ? [{ value: 'image', label: 'Image' }] : [])]
  : [{ value: 'text', label: 'Text' }, { value: 'json', label: 'JSON' }])

const sizeText = computed(() => {
  if (blob.value) return `${fmtBytes(blob.value.len)}${blob.value.mime ? ' · ' + blob.value.mime : ''}`
  if (kind.value === 'null') return 'NULL'
  const n = full.value?.kind === 'text' ? full.value.text.length : text.value.length
  return `${n.toLocaleString()} character${n === 1 ? '' : 's'}`
})

function stageText() {
  if (mode.value === 'json' && text.value.trim()) {
    try { JSON.parse(text.value) } catch (e) { jsonError.value = (e as Error).message; return }
  }
  emit('stage', parseTyped(text.value, props.column ? { type: props.column.type ?? '' } : undefined))
}
</script>

<template>
  <aside class="Inspector">
    <header class="IHead">
      <div class="ITitle">
        <strong class="ellipsis">{{ column?.name ?? 'No cell' }}</strong>
        <span v-if="column?.type" class="subdued mono">{{ column.type.toLowerCase() }}</span>
      </div>
      <button class="sl-iconbtn" title="Close the inspector" @click="emit('close')">✕</button>
    </header>
    <template v-if="column">
      <div class="IMeta">
        <span class="subdued">{{ position }}</span>
        <span class="spacer" />
        <span class="subdued">{{ loading ? 'Loading…' : sizeText }}</span>
      </div>
      <div class="IModes" v-if="kind !== 'null' || editable">
        <SegmentedControl v-model="mode" size="small" :options="modes" />
        <span class="spacer" />
        <template v-if="mode === 'json'">
          <button class="sl-iconbtn" title="Pretty-print" @click="prettify">{ }</button>
          <button class="sl-iconbtn" title="Minify" @click="minify">{…}</button>
        </template>
      </div>

      <div class="IBody">
        <img v-if="mode === 'image' && imageUrl" :src="imageUrl" class="IImage" alt="" />
        <pre v-else-if="mode === 'hex'" class="IHex mono">{{ hexDump || (loading ? '' : 'No data') }}</pre>
        <textarea v-else v-model="text" class="IText mono" spellcheck="false" :readonly="!editable"
          :placeholder="kind === 'null' ? 'NULL' : ''" @keydown.meta.enter.prevent="editable && stageText()" />
      </div>
      <div v-if="jsonError && mode === 'json'" class="IError">{{ jsonError }}</div>

      <footer class="IActions">
        <template v-if="editable">
          <Button size="small" type="primary" :disabled="mode === 'hex' || mode === 'image'" @click="stageText">Apply</Button>
          <Button size="small" :disabled="column.notnull || kind === 'null'" @click="emit('stage', null)">Set NULL</Button>
          <Button size="small" icon="mdi:file-upload-outline" @click="emit('loadFile')">Load file…</Button>
        </template>
        <Button size="small" icon="mdi:content-save-outline" :disabled="kind === 'null'" @click="emit('saveFile')">Save…</Button>
      </footer>
      <p v-if="editable" class="IHint subdued">⌘↩ applies. Changes are staged until you save.</p>
    </template>
    <div v-else class="IEmpty subdued">Select a cell to see its whole value.</div>
  </aside>
</template>

<style scoped>
.Inspector {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--octans-surface);
  border-left: 1px solid var(--octans-border);
  min-width: 0;
}

.IHead {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--octans-border);
}

.ITitle {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex: 1;
  min-width: 0;
}

.IMeta,
.IModes {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px 0;
  font-size: 12px;
}

.spacer {
  flex: 1;
}

.IBody {
  flex: 1;
  min-height: 0;
  padding: 8px 10px;
  display: flex;
}

.IText,
.IHex {
  flex: 1;
  width: 100%;
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  padding: 8px;
  border: 1px solid var(--octans-border-input, var(--octans-border));
  border-radius: var(--octans-radius-field);
  background: var(--octans-surface-sunken, var(--octans-surface));
  color: var(--octans-text);
  resize: none;
  outline: none;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  user-select: text;
}

.IHex {
  white-space: pre;
  font-size: 11px;
}

.IText:focus {
  border-color: var(--octans-border-focus);
}

.IImage {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  margin: auto;
  background: repeating-conic-gradient(var(--octans-surface-hover) 0% 25%, transparent 0% 50%) 50% / 16px 16px;
}

.IError {
  margin: 0 10px;
  font-size: 12px;
  color: var(--octans-text-error);
}

.IActions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 8px 10px 4px;
}

.IHint {
  margin: 0;
  padding: 0 10px 8px;
  font-size: 11px;
}

.IEmpty {
  padding: 24px;
  text-align: center;
}
</style>
