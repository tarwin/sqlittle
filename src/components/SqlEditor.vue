<script setup lang="ts">
// CodeMirror 6 for SQL: SQLite dialect, completion of tables, columns
// (aliases included), functions and pragmas, and colours drawn from the
// Octans theme tokens so light and dark both just work.
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { EditorState, Compartment, StateEffect, StateField, type Extension } from '@codemirror/state'
import {
  EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection,
  dropCursor, rectangularSelection, crosshairCursor, placeholder as cmPlaceholder, Decoration, type DecorationSet,
} from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab, toggleComment } from '@codemirror/commands'
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete'
import { bracketMatching, indentOnInput, syntaxHighlighting, HighlightStyle, foldGutter, foldKeymap } from '@codemirror/language'
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search'
import { keywordCompletionSource, schemaCompletionSource, SQLite, type SQLNamespace } from '@codemirror/lang-sql'
import type { CompletionContext, CompletionSource } from '@codemirror/autocomplete'
import { tags as t } from '@lezer/highlight'
import { sqliteExtras } from '../lib/sqlCompletions'

const props = withDefaults(defineProps<{
  modelValue: string
  readonly?: boolean
  schema?: SQLNamespace
  placeholder?: string
  /** compact: no gutters, for showing a CREATE statement */
  compact?: boolean
  wrap?: boolean
}>(), { readonly: false, compact: false, wrap: false })

const emit = defineEmits<{
  'update:modelValue': [value: string]
  run: [mode: 'current' | 'all']
  cursor: [pos: number, line: number, col: number]
  format: []
}>()

const host = ref<HTMLElement | null>(null)
let view: EditorView | null = null
const langConf = new Compartment()
const readConf = new Compartment()
const wrapConf = new Compartment()

// a red underline over the statement that failed
const setError = StateEffect.define<{ from: number; to: number } | null>()
const errorMark = Decoration.mark({ class: 'cm-sl-error' })
const errorField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes)
    for (const e of tr.effects) {
      if (e.is(setError)) {
        deco = e.value && e.value.to > e.value.from
          ? Decoration.set([errorMark.range(Math.min(e.value.from, tr.state.doc.length), Math.min(e.value.to, tr.state.doc.length))])
          : Decoration.none
      }
    }
    if (tr.docChanged) deco = Decoration.none
    return deco
  },
  provide: (f) => EditorView.decorations.from(f),
})

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: 'var(--sl-syn-keyword)', fontWeight: '600' },
  { tag: [t.string, t.special(t.string)], color: 'var(--sl-syn-string)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--sl-syn-number)' },
  { tag: [t.lineComment, t.blockComment, t.comment], color: 'var(--sl-syn-comment)', fontStyle: 'italic' },
  { tag: [t.typeName, t.standard(t.name)], color: 'var(--sl-syn-type)' },
  { tag: [t.function(t.variableName), t.function(t.name)], color: 'var(--sl-syn-fn)' },
  { tag: [t.special(t.name), t.quote], color: 'var(--sl-syn-ident)' },
  { tag: [t.operator, t.punctuation, t.bracket], color: 'var(--sl-syn-punct)' },
  { tag: t.variableName, color: 'var(--octans-text)' },
  { tag: t.propertyName, color: 'var(--sl-syn-prop)' },
])

const theme = EditorView.theme({
  '&': {
    height: '100%',
    fontSize: '13px',
    color: 'var(--octans-text)',
    backgroundColor: 'var(--octans-surface)',
  },
  '.cm-scroller': { fontFamily: 'var(--octans-font-mono)', lineHeight: '1.55' },
  '.cm-content': { caretColor: 'var(--octans-text-primary)', padding: '8px 0' },
  '&.cm-focused': { outline: 'none' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--octans-text-primary)', borderLeftWidth: '2px' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection':
    { backgroundColor: 'color-mix(in srgb, var(--octans-primary) 22%, transparent) !important' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--octans-surface-hover) 70%, transparent)' },
  '.cm-gutters': {
    backgroundColor: 'var(--octans-surface)', color: 'var(--octans-text-disabled)', border: 'none',
    borderRight: '1px solid var(--octans-border)',
  },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--octans-text-subdued)' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 10px 0 12px', minWidth: '32px' },
  '.cm-matchingBracket': { backgroundColor: 'color-mix(in srgb, var(--octans-primary) 25%, transparent)', outline: 'none' },
  '.cm-selectionMatch': { backgroundColor: 'color-mix(in srgb, var(--octans-warning) 22%, transparent)' },
  '.cm-placeholder': { color: 'var(--octans-text-disabled)' },
  '.cm-sl-error': { textDecoration: 'underline wavy var(--octans-text-error)', textUnderlineOffset: '3px' },
  '.cm-tooltip': {
    backgroundColor: 'var(--octans-surface-raised, var(--octans-surface))', color: 'var(--octans-text)',
    border: '1px solid var(--octans-border)', borderRadius: '8px', boxShadow: 'var(--octans-shadow-md)', overflow: 'hidden',
  },
  '.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--octans-font-mono)', fontSize: '12.5px', maxHeight: '18em' },
  '.cm-tooltip-autocomplete > ul > li': { padding: '2px 8px !important' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--octans-primary)', color: 'var(--octans-text-on-primary)' },
  '.cm-completionDetail': { opacity: '0.65', fontStyle: 'normal', marginLeft: '8px' },
  '.cm-completionInfo': { padding: '6px 10px', fontFamily: 'var(--octans-font)', fontSize: '12px', maxWidth: '320px' },
  '.cm-completionIcon': { opacity: '0.7', width: '1.2em' },
  '.cm-panels': { backgroundColor: 'var(--octans-surface-sunken, var(--octans-surface))', color: 'var(--octans-text)' },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--octans-border)' },
  '.cm-panel.cm-search input, .cm-panel.cm-search button': { fontFamily: 'inherit', fontSize: '12px' },
  '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--octans-warning) 35%, transparent)' },
  '.cm-foldGutter .cm-gutterElement': { padding: '0 4px', cursor: 'pointer' },
})

function notAfterDot(src: CompletionSource): CompletionSource {
  return (ctx: CompletionContext) => {
    const w = ctx.matchBefore(/\w*/)
    if (w && ctx.state.sliceDoc(w.from - 1, w.from) === '.') return null
    return src(ctx)
  }
}

function lang(): Extension {
  return [
    // sql() would add these two too, but its keyword source also fires after
    // "table." — wrap it so a dot means columns only
    SQLite.language,
    SQLite.language.data.of({ autocomplete: schemaCompletionSource({ dialect: SQLite, schema: props.schema }) }),
    SQLite.language.data.of({ autocomplete: notAfterDot(keywordCompletionSource(SQLite, true)) }),
    SQLite.language.data.of({ autocomplete: sqliteExtras }),
  ]
}

function build(): EditorState {
  const runKeys = keymap.of([
    { key: 'Mod-Enter', preventDefault: true, run: () => { emit('run', 'current'); return true } },
    { key: 'Shift-Mod-Enter', preventDefault: true, run: () => { emit('run', 'all'); return true } },
    { key: 'Mod-/', run: toggleComment },
    { key: 'Shift-Alt-f', preventDefault: true, run: () => { emit('format'); return true } },
  ])
  const ext: Extension[] = [
    runKeys,
    history(),
    drawSelection(),
    dropCursor(),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    highlightSelectionMatches(),
    rectangularSelection(),
    crosshairCursor(),
    autocompletion({ activateOnTyping: true, icons: true, closeOnBlur: true }),
    keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap, indentWithTab]),
    syntaxHighlighting(highlight),
    theme,
    errorField,
    langConf.of(lang()),
    readConf.of([EditorState.readOnly.of(props.readonly), EditorView.editable.of(!props.readonly)]),
    wrapConf.of(props.wrap ? EditorView.lineWrapping : []),
    EditorView.updateListener.of((u) => {
      if (u.docChanged) emit('update:modelValue', u.state.doc.toString())
      if (u.selectionSet || u.docChanged) {
        const pos = u.state.selection.main.head
        const line = u.state.doc.lineAt(pos)
        emit('cursor', pos, line.number, pos - line.from + 1)
      }
    }),
  ]
  if (!props.compact) ext.push(lineNumbers(), highlightActiveLine(), highlightActiveLineGutter(), foldGutter())
  if (props.placeholder) ext.push(cmPlaceholder(props.placeholder))
  return EditorState.create({ doc: props.modelValue, extensions: ext })
}

onMounted(() => {
  view = new EditorView({ state: build(), parent: host.value! })
})
onBeforeUnmount(() => { view?.destroy(); view = null })

watch(() => props.modelValue, (v) => {
  if (view && v !== view.state.doc.toString()) {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: v } })
  }
})
watch(() => props.schema, () => view?.dispatch({ effects: langConf.reconfigure(lang()) }))
watch(() => props.readonly, (ro) => view?.dispatch({ effects: readConf.reconfigure([EditorState.readOnly.of(ro), EditorView.editable.of(!ro)]) }))
watch(() => props.wrap, (w) => view?.dispatch({ effects: wrapConf.reconfigure(w ? EditorView.lineWrapping : []) }))

defineExpose({
  focus: () => view?.focus(),
  /** the selected text and where it starts, or null when the selection is empty */
  selection(): { text: string; from: number } | null {
    if (!view) return null
    const s = view.state.selection.main
    return s.empty ? null : { text: view.state.sliceDoc(s.from, s.to), from: s.from }
  },
  cursor: () => view?.state.selection.main.head ?? 0,
  markError(from: number, to: number) { view?.dispatch({ effects: setError.of({ from, to }) }) },
  clearError() { view?.dispatch({ effects: setError.of(null) }) },
  insert(text: string) {
    if (!view) return
    const s = view.state.selection.main
    view.dispatch({ changes: { from: s.from, to: s.to, insert: text }, selection: { anchor: s.from + text.length } })
    view.focus()
  },
  replaceAll(text: string) {
    if (!view) return
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } })
  },
  replaceRange(from: number, to: number, text: string) {
    view?.dispatch({ changes: { from, to, insert: text } })
  },
  select(from: number, to: number) {
    view?.dispatch({ selection: { anchor: from, head: to }, scrollIntoView: true })
    view?.focus()
  },
  /** the document position under a point on screen (a right-click) */
  posAt: (x: number, y: number) => view?.posAtCoords({ x, y }) ?? null,
  /** the selection's range, empty or not */
  range: () => {
    const s = view?.state.selection.main
    return s ? { from: s.from, to: s.to } : { from: 0, to: 0 }
  },
  selectAll() {
    if (!view) return
    view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } })
    view.focus()
  },
})
</script>

<template>
  <div ref="host" class="SqlEditor" :class="{ compact }" />
</template>

<style scoped>
.SqlEditor {
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.SqlEditor.compact {
  height: auto;
}
</style>
