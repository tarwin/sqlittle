// Every query run from the editor, newest first, kept in the app's store.
export interface HistoryEntry {
  sql: string
  db: string
  ok: boolean
  ms: number
  at: number
  starred?: boolean
}

const KEY = 'history'
const MAX = 500

export async function getHistory(): Promise<HistoryEntry[]> {
  const h = (await tiny.store.get(KEY)) as HistoryEntry[] | null
  return Array.isArray(h) ? h : []
}

export async function addHistory(e: HistoryEntry) {
  const h = await getHistory()
  // running the same thing again moves it to the top instead of duplicating it
  const prev = h.find((x) => x.sql === e.sql)
  const rest = h.filter((x) => x.sql !== e.sql)
  const starred = rest.filter((x) => x.starred)
  const plain = rest.filter((x) => !x.starred).slice(0, MAX - starred.length - 1)
  await tiny.store.set(KEY, [{ ...e, starred: prev?.starred }, ...starred, ...plain].sort((a, b) => b.at - a.at))
}

export async function setHistory(h: HistoryEntry[]) {
  await tiny.store.set(KEY, h)
}
