// Schema changes run from the UI (designer, structure view, sidebar): one
// script, one savepoint, then the schema is re-read everywhere.
import { confirmModal, promptModal, toast } from '@octans/ui'
import { api, errText } from './api'
import { closeTab, dataChanged, refreshCounts, state, tableByName } from './store'
import { ident } from './values'

export async function runDdl(sql: string, opts: { foreignKeysOff?: boolean; success?: string } = {}): Promise<boolean> {
  try {
    const db = await api.script(sql, opts.foreignKeysOff)
    state.db = db
    // tabs whose table vanished (dropped or renamed) close
    const names = new Set(db.schema.tables.map((t) => t.name))
    for (const t of [...state.tabs]) if (t.kind === 'table' && t.table && !names.has(t.table)) void closeTab(t.id, true)
    void refreshCounts()
    dataChanged()
    if (opts.success) toast({ title: opts.success, tone: 'success', duration: 2500 })
    return true
  } catch (e) {
    toast({ title: 'That didn’t work', content: errText(e), tone: 'error', duration: 9000 })
    return false
  }
}

export async function renameTable(name: string) {
  const next = await promptModal({ title: `Rename ${name}`, inputValue: name, primaryActionLabel: 'Rename' })
  if (!next || next === name) return
  if (await runDdl(`ALTER TABLE ${ident(name)} RENAME TO ${ident(String(next))}`, { success: `Renamed to ${next}` })) {
    for (const t of state.tabs) if (t.table === name) { t.table = String(next); t.title = String(next) }
  }
}

export async function dropObject(type: 'table' | 'view' | 'index' | 'trigger', name: string) {
  const isTable = type === 'table'
  const n = isTable ? state.counts[name] : null
  const ok = await confirmModal({
    title: `Drop ${type} ${name}?`,
    content: isTable ? `The table and its ${n?.toLocaleString() ?? 'all'} row${n === 1 ? '' : 's'} will be deleted, with its indexes and triggers. This can’t be undone.` : 'This can’t be undone.',
    primaryActionLabel: `Drop ${type}`,
    primaryActionType: 'destructive',
  })
  if (!ok) return
  await runDdl(`DROP ${type.toUpperCase()} ${ident(name)}`, { success: `Dropped ${name}` })
}

export async function emptyTable(name: string) {
  const n = state.counts[name]
  const ok = await confirmModal({
    title: `Delete every row in ${name}?`,
    content: `${n?.toLocaleString() ?? 'All'} row${n === 1 ? '' : 's'} will be deleted. The table itself stays.`,
    primaryActionLabel: 'Delete all rows',
    primaryActionType: 'destructive',
  })
  if (!ok) return
  await runDdl(`DELETE FROM ${ident(name)}`, { success: `Emptied ${name}` })
}

export async function renameColumn(table: string, col: string) {
  const next = await promptModal({ title: `Rename column ${col}`, inputValue: col, primaryActionLabel: 'Rename' })
  if (!next || next === col) return
  await runDdl(`ALTER TABLE ${ident(table)} RENAME COLUMN ${ident(col)} TO ${ident(String(next))}`, { success: `Renamed to ${next}` })
}

export async function dropColumn(table: string, col: string) {
  const ok = await confirmModal({
    title: `Drop column ${col}?`,
    content: `Its data in every row of ${table} will be deleted. This can’t be undone.`,
    primaryActionLabel: 'Drop column',
    primaryActionType: 'destructive',
  })
  if (!ok) return
  const t = tableByName(table)
  // SQLite refuses DROP COLUMN for indexed / key columns: the designer's rebuild handles those
  await runDdl(`ALTER TABLE ${ident(table)} DROP COLUMN ${ident(col)}`, { success: `Dropped ${col}` })
  void t
}
