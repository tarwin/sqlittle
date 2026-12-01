// More than one window: each has its own connection in the backend (keyed by
// window id), its own database tabs and its own workspace. 'main' is the one
// tinyjs opens at launch; it alone remembers its database tabs across runs.
import { api } from './api'

export const windowId: string = tiny.win.id ?? 'main'
export const isMainWindow = windowId === 'main'

const isMac = tiny.system.isMacOS()

/** Open a new SQLittle window, empty or with a database in it. */
export async function openWindow(db?: { path: string; readOnly?: boolean }) {
  const id = 'w' + Date.now().toString(36)
  if (db) await api.setPending(id, db.path, !!db.readOnly)
  await tiny.win.open(id, {
    page: 'index.html',
    title: 'SQLittle',
    size: '1280x800',
    minSize: '860x520',
    // same as tinyjs.json's macos chrome for the main window
    chrome: isMac ? { frame: false, windowControlsPos: { x: 14, y: 16 } } : undefined,
  })
}

/** Bring another window to the front (win.open on an open id focuses it). */
export async function focusWindow(id: string) {
  await tiny.win.open(id)
}

/** Is this the window the user last had focused? (Drops and Finder opens reach every window.) */
export async function isFrontWindow(): Promise<boolean> {
  return (await api.lastWindow().catch(() => 'main')) === windowId
}

export function reportFocus() {
  void api.focused().catch(() => {})
}
