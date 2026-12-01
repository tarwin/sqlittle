// Keyboard shortcuts: each command's default `key` (commands.ts), overridden by
// whatever the user set in Settings. A binding is stored normalised —
// modifiers in the order ctrl, alt, shift, then the key: 'k', 'shift+s',
// 'alt+shift+f', 'ctrl+k'. ⌘ (Ctrl off macOS) is always implied, the same as a
// tinyjs menu `key`.
import { reactive } from 'vue'
import { commands, type Command } from './commands'
import { notifyOtherWindows } from './settings'

const isMac = tiny.system.isMacOS()

const defaults: Record<string, string> = {}
/** commands whose shortcut lives elsewhere (CodeMirror, the tab keys) — shown, not editable */
const fixed = new Set<string>()
for (const c of commands) {
  defaults[c.id] = c.key ? normalize(c.key) : ''
  if (!c.key && c.hint) fixed.add(c.id)
}

export const keyState = reactive({
  /** id → binding the user chose; '' means "no shortcut" */
  custom: {} as Record<string, string>,
})

/** Turn a tinyjs menu key ('S', 'alt+shift+f') into the stored form. */
export function normalize(key: string): string {
  const parts = key.split('+')
  let k = parts.pop() ?? ''
  const mods = new Set(parts.map((p) => p.toLowerCase()).map((p) => (p === 'opt' || p === 'option' ? 'alt' : p === 'control' ? 'ctrl' : p)))
  if (k.length === 1 && k !== k.toLowerCase()) { mods.add('shift'); k = k.toLowerCase() }
  return [...['ctrl', 'alt', 'shift'].filter((m) => mods.has(m)), k].join('+')
}

/** The stored form back to a tinyjs menu key. */
export function toMenuKey(b: string): string | undefined {
  if (!b) return undefined
  const parts = b.split('+')
  const k = parts.pop()!
  // a lone shift on a letter is the classic uppercase form, which every tinyjs version knows
  if (parts.length === 1 && parts[0] === 'shift' && /^[a-z]$/.test(k)) return k.toUpperCase()
  return [...parts, k].join('+')
}

const SYM: Record<string, string> = { ctrl: '⌃', alt: '⌥', shift: '⇧' }
const WORD: Record<string, string> = { ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift' }

/** How a binding reads: ⌥⇧⌘F on a Mac, Ctrl+Alt+Shift+F elsewhere. */
export function hintFor(b: string): string {
  if (!b) return ''
  const parts = b.split('+')
  const k = parts.pop()!
  const key = k.length === 1 ? k.toUpperCase() : k
  if (isMac) return parts.map((p) => SYM[p]).join('') + '⌘' + key
  return ['Ctrl', ...parts.filter((p) => p !== 'ctrl').map((p) => WORD[p]), key].join('+')
}

const CODE_KEYS: Record<string, string> = {
  Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']',
  Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`',
}

/**
 * The binding a key press makes, or null if it can't be one: ⌘ (Ctrl off
 * macOS) must be held, plus a letter, a digit or common punctuation. Read
 * from e.code so ⌥ and ⇧ don't turn 'p' into 'π' or '1' into '!'.
 */
export function bindingFromEvent(e: KeyboardEvent): string | null {
  if (isMac ? !e.metaKey : !e.ctrlKey) return null
  let k: string | undefined
  if (/^Key[A-Z]$/.test(e.code)) k = e.code.slice(3).toLowerCase()
  else if (/^Digit\d$/.test(e.code)) k = e.code.slice(5)
  else k = CODE_KEYS[e.code]
  if (!k) return null
  const mods = [isMac && e.ctrlKey && 'ctrl', e.altKey && 'alt', e.shiftKey && 'shift'].filter(Boolean)
  return [...mods, k].join('+')
}

/** Shortcuts the system or the page already owns. */
const RESERVED: Record<string, string> = {
  q: 'Quit', h: 'Hide', m: 'Minimize', c: 'Copy', v: 'Paste', x: 'Cut', a: 'Select All', z: 'Undo',
  'shift+z': 'Redo', ',': '', '1': 'Go to tab 1', '2': 'Go to tab 2', '3': 'Go to tab 3', '4': 'Go to tab 4',
  '5': 'Go to tab 5', '6': 'Go to tab 6', '7': 'Go to tab 7', '8': 'Go to tab 8', '9': 'Last tab',
  'shift+[': 'Previous tab', 'shift+]': 'Next tab', '/': 'Toggle comment (editor)',
}
export function reservedBy(b: string, forId: string): string | null {
  if (b === ',' && forId === 'settings') return null
  const r = RESERVED[b]
  return r === undefined ? null : r || 'Settings'
}

export const isFixed = (id: string) => fixed.has(id)
export const defaultBinding = (id: string) => defaults[id] ?? ''
export function bindingOf(id: string): string {
  return id in keyState.custom ? keyState.custom[id] : defaultBinding(id)
}
/** The command already using a binding, if any. */
export function commandWith(b: string, except?: string): Command | undefined {
  if (!b) return undefined
  return commands.find((c) => c.id !== except && !fixed.has(c.id) && bindingOf(c.id) === b)
}

let changed: (() => void) | null = null
/** App wires this to rebuilding the menu bar. */
export function onBindingsChanged(fn: () => void) { changed = fn }

/** Write the effective bindings into the commands (menu key + palette hint). */
function apply() {
  for (const c of commands) {
    if (fixed.has(c.id)) continue
    const b = bindingOf(c.id)
    c.key = toMenuKey(b)
    c.hint = b ? hintFor(b) : undefined
  }
  changed?.()
}

export async function loadBindings() {
  const v = (await tiny.store.get('keys').catch(() => null)) as Record<string, string> | null
  keyState.custom = v && typeof v === 'object' ? { ...v } : {}
  apply()
}

async function save() {
  await tiny.store.set('keys', { ...keyState.custom })
  apply()
  notifyOtherWindows()
}

/** Bind a command; anything else using the same keys loses them. */
export async function setBinding(id: string, b: string) {
  const other = commandWith(b, id)
  if (other) keyState.custom[other.id] = ''
  if (b === defaultBinding(id)) delete keyState.custom[id]
  else keyState.custom[id] = b
  await save()
  return other
}

export async function resetBinding(id: string) {
  delete keyState.custom[id]
  // the default may now clash with something the user bound to it
  const b = defaultBinding(id)
  const other = commandWith(b, id)
  if (other && other.id in keyState.custom) delete keyState.custom[other.id]
  await save()
}

export async function resetAllBindings() {
  keyState.custom = {}
  await save()
}

/** Commands bound to keys that aren't in the menu bar run from the page's keydown. */
export function commandForEvent(e: KeyboardEvent, menuIds: Set<string>): Command | undefined {
  const b = bindingFromEvent(e)
  if (!b) return undefined
  return commands.find((c) => !menuIds.has(c.id) && !fixed.has(c.id) && bindingOf(c.id) === b)
}
