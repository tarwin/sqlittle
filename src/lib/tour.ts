// The screenshot tour (scripts/screenshots.sh): build the sample database,
// step through the app and have each screen captured. Only runs when the
// backend was started with SQLITTLE_TOUR (tour.dir answers with a folder).
// Everything is stored in memory meanwhile, so your recents, open databases,
// settings and shortcuts are left as they were.
import { nextTick } from 'vue'
import { setTheme } from '@octans/ui'
import { api } from './api'
import { activeTab, handles, openModal, openQuery, openSample, openSingleton, openTable, state } from './store'
import { setPref } from './settings'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** The folder the tour runs in, or null on a normal launch. */
export async function tourDir(): Promise<string | null> {
  return ((await tiny.api.call('tour.dir').catch(() => null)) as string | null) ?? null
}

/** Swap tiny.store for an in-memory one before anything reads it. */
export function useMemoryStore(seed: Record<string, unknown>) {
  const mem = new Map<string, unknown>(Object.entries(seed))
  const clone = <T,>(v: T): T => (v === undefined ? (null as T) : JSON.parse(JSON.stringify(v)))
  Object.assign(tiny.store, {
    get: async (k: string) => clone(mem.get(k) ?? null),
    set: async (k: string, v: unknown) => { mem.set(k, clone(v)); return true },
    delete: async (k: string) => { mem.delete(k); return true },
    all: async () => clone(Object.fromEntries(mem)),
  })
}

async function shot(name: string, settle = 600) {
  await nextTick()
  await wait(settle)
  await tiny.api.call('tour.shot', { name })
}

const tab = () => (activeTab.value ? handles.get(activeTab.value.id) : undefined)
const t = () => tab()?.tour ?? {}

async function table(name: string, opts: Parameters<typeof openTable>[1] = {}) {
  openTable(name, { pin: true, ...opts })
  await wait(1200) // first page and the row count
}

async function query(sql: string, title?: string) {
  openQuery(sql, title)
  await wait(500)
  tab()?.run?.(false)
  await wait(1200)
}

async function modal(kind: string, props: Record<string, unknown> = {}, settle = 1200) {
  openModal(kind, props)
  await shot(kind === 'designer' ? 'designer' : kind, settle)
  state.modal = null
  await wait(400)
}

/** Types into the command palette's search field. */
async function palette(q: string) {
  state.paletteOpen = true
  await wait(400)
  const input = document.querySelector<HTMLInputElement>('.Palette input, [role="dialog"] input')
  if (input) {
    input.value = q
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }
  await wait(500)
}

export async function runTour(dir: string) {
  try {
    await tiny.win.setSize(1280, 800).catch(() => {})
    await tiny.win.center().catch(() => {})
    // Light for the main set, whatever the Mac is set to; the -dark shots come last.
    setTheme('light')
    await wait(1500)

    // ── the welcome window, with a few recent databases ──
    await shot('welcome')

    await openSample()
    await wait(1500)
    state.tabs = []

    // ── browsing ──
    await table('tracks')
    await shot('browse')

    await table('listens')
    t().filter?.([{ column: 'skipped', op: '=', value: '1' }], "at >= '2024-06-01'")
    await wait(1500)
    await shot('filters')

    // ── staged edits: amber, green, struck through ──
    await table('tracks')
    const T = t()
    const col = (n: string) => (T.col?.(n) as number) ?? 0
    T.edit?.(1, col('title'), 'Save on Change (Remastered)')
    T.edit?.(3, col('plays'), '3200')
    T.deleteRow?.(5)
    tab()?.addRow?.()
    await wait(300)
    T.edit?.(0, col('album_id'), '8')
    T.edit?.(0, col('n'), '4')
    T.edit?.(0, col('title'), 'Await the Night')
    T.edit?.(0, col('seconds'), '231')
    T.select?.(0, col('title'))
    await shot('edits', 900)
    tab()?.discard?.()
    await wait(400)

    // ── the value inspector, on a JSON cell ──
    await table('listeners')
    const L = t()
    L.select?.(0, (L.col?.('prefs') as number) ?? 4)
    L.inspector?.(true)
    await wait(900)
    await shot('inspector')
    L.inspector?.(false)

    // ── structure ──
    await table('tracks', { view: 'structure' })
    await shot('structure')

    // ── the SQL editor ──
    state.tabs = []
    await query(
      'SELECT ar.name AS artist, a.title AS album, count(*) AS listens,\n' +
        '       round(avg(l.seconds_played), 1) AS avg_seconds\n' +
        'FROM listens l\n' +
        'JOIN tracks t ON t.id = l.track_id\n' +
        'JOIN albums a ON a.id = t.album_id\n' +
        'JOIN artists ar ON ar.id = a.artist_id\n' +
        'WHERE l.skipped = 0\n' +
        'GROUP BY a.id\n' +
        'ORDER BY listens DESC;\n',
      'Top albums',
    )
    await shot('query')
    t().explain?.()
    await wait(900)
    await shot('plan')

    // Ask AI isn't toured: its answers vary from run to run, and a wrong one
    // leaves an error toast over the next shots.

    // ── designing and understanding ──
    await table('tracks')
    await modal('designer', { table: 'tracks' })
    await modal('stats', { table: 'listens', column: 'listener_id' }, 2000)
    openSingleton('diagram')
    await wait(2500)
    await shot('diagram', 900)
    openSingleton('info')
    await wait(1500)
    await shot('info')

    // ── import and export ──
    const csv = `${dir}/playlists.csv`
    await api.writeTextFile(
      csv,
      'name,owner,tracks,created\n' +
        'Late Night Debugging,rubber_duck,14,2024-02-03\n' +
        'Build Is Green,byte_me,9,2024-04-17\n' +
        'Merge Conflict Mix,tabs_not_spaces,21,2024-07-29\n' +
        'Friday Deploy,yak_shaver,6,2024-10-11\n',
    )
    await modal('importCsv', { path: csv }, 1500)
    await table('tracks')
    await modal('export', { table: 'tracks' })

    // ── getting around ──
    await palette('export')
    await shot('palette')
    state.paletteOpen = false
    await wait(400)
    await modal('settings', { section: 'general' })
    openModal('settings', { section: 'keys' })
    await shot('shortcuts', 1200)
    state.modal = null
    await wait(400)

    // ── dark ──
    await setPref('density', 'regular')
    setTheme('dark')
    await table('tracks')
    await shot('browse-dark', 900)
    state.tabs = []
    await query(
      "SELECT handle, city, json_extract(prefs, '$.theme') AS theme\nFROM listeners\nORDER BY joined;\n",
      'Listeners',
    )
    await shot('query-dark')
    setTheme('system')
  } catch (e) {
    console.error('Tour stopped:', e)
  } finally {
    await tiny.api.call('tour.done').catch(() => {})
  }
}
