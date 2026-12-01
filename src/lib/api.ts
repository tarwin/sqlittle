// Typed front door to the backend (backend/main.ts). Keep the names in sync.
import type {
  ApplyResult, CellValue, Change, CsvImportRequest, CsvPreview, DbInfo, DbState, ExportRequest,
  QueryResult, RowKey, RowsRequest, RowsResult, Schema,
} from '../shared/types'

/** The message of whatever a backend call threw, without the "Error: " noise. */
export function errText(e: unknown): string {
  const m = (e as { message?: string })?.message ?? String(e)
  return m.replace(/^(Error:\s*)+/, '')
}

function call<T>(method: string, params?: unknown): Promise<T> {
  return tiny.api.call(method, params) as Promise<T>
}

export type CellFull =
  | { kind: 'null' }
  | { kind: 'text'; text: string }
  | { kind: 'number'; value: CellValue }
  | { kind: 'blob'; b64: string; len: number; mime?: string }

export interface MaintenanceResult {
  ok: boolean
  ms: number
  size?: number
  columns?: string[]
  rows?: CellValue[][]
}

export const api = {
  open: (path: string, readOnly = false) => call<DbState>('open', { path, readOnly }),
  create: (path: string) => call<DbState>('create', { path }),
  createSample: () => call<DbState>('createSample'),
  current: () => call<DbState | null>('current'),
  state: () => call<DbState | null>('state'),
  schema: () => call<Schema>('schema'),
  close: () => call<boolean>('close'),
  counts: () => call<Record<string, number | null>>('counts'),
  rows: (req: RowsRequest) => call<RowsResult>('rows', req),
  cell: (table: string, key: RowKey, column: string) => call<CellFull>('cell', { table, key, column }),
  saveCell: (table: string, key: RowKey, column: string, path: string) =>
    call<boolean>('saveCell', { table, key, column, path }),
  fileSize: (path: string) => call<number>('fileSize', { path }),
  apply: (table: string, changes: Change[]) => call<ApplyResult>('apply', { table, changes }),
  query: (statements: string[], limit?: number) => call<QueryResult>('query', { statements, limit }),
  queryPage: (sql: string, offset: number, limit?: number) =>
    call<{ columns: string[]; rows: CellValue[][]; more: boolean }>('queryPage', { sql, offset, limit }),
  script: (sql: string, foreignKeysOff = false) => call<DbState>('script', { sql, foreignKeysOff }),
  explain: (sql: string) => call<{ id: number; parent: number; detail: string }[]>('explain', { sql }),
  info: () => call<DbInfo>('info'),
  setPragma: (name: string, value: string) => call<DbInfo>('setPragma', { name, value }),
  maintenance: (op: string, path?: string) => call<MaintenanceResult>('maintenance', { op, path }),
  export: (req: ExportRequest) => call<{ rows: number; path: string }>('export', req),
  dump: (path: string, tables?: string[]) => call<{ path: string; tables: number }>('dump', { path, tables }),
  csvPreview: (path: string, delimiter?: string) => call<CsvPreview>('csvPreview', { path, delimiter }),
  importCsv: (req: CsvImportRequest) => call<{ rows: number; ms: number }>('importCsv', req),
  importSql: (path: string) => call<{ ms: number }>('importSql', { path }),
  readTextFile: (path: string) => call<string>('readTextFile', { path }),
  writeTextFile: (path: string, text: string) => call<boolean>('writeTextFile', { path, text }),
  endTransaction: (commit: boolean) => call<boolean>('endTransaction', { commit }),
  exists: (path: string) => call<boolean>('exists', { path }),
  // windows
  focused: () => call<boolean>('focused'),
  lastWindow: () => call<string>('lastWindow'),
  prefsChanged: () => call<boolean>('prefsChanged'),
  owner: (path: string) => call<string | null>('owner', { path }),
  setPending: (window: string, path: string, readOnly = false) => call<boolean>('setPending', { window, path, readOnly }),
  claimPending: () => call<{ path: string; readOnly: boolean } | null>('claimPending'),
}
