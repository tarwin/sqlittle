// Types shared by the backend (backend/main.ts, bundled by esbuild) and the
// page. Type-only: nothing here may carry runtime code the backend can't run.

/**
 * A cell value as it crosses the bridge. JSON can't carry blobs or bigints,
 * and a 10 MB text cell shouldn't ride along with every page of rows, so
 * those travel as tagged objects:
 *
 * - `$blob` — a BLOB: `hex` is a preview of the first bytes, `len` the size.
 *   The full bytes come from `cell()`.
 * - `$int` — an integer outside JS's safe range, as decimal text.
 * - `$trunc` — a TEXT longer than the grid wants: `text` is the start.
 */
export type CellValue =
  | null
  | number
  | string
  | { $blob: true; hex: string; len: number; mime?: string }
  | { $int: string }
  | { $trunc: true; text: string; len: number }

/**
 * A value the page sends back for writing. Besides the plain JSON kinds:
 * `$int` for big integers, `$b64` for blob bytes, `$file` for "read this
 * file into the cell as a blob" (read when the change is applied, so a
 * large file never crosses the bridge), and `$sql` for a raw expression such
 * as `CURRENT_TIMESTAMP`.
 */
export type WriteValue =
  | null
  | number
  | string
  | { $int: string }
  | { $b64: string }
  | { $file: string }
  | { $sql: string }

export interface ColumnInfo {
  cid: number
  name: string
  type: string
  notnull: boolean
  dflt: string | null
  /** 1-based position in the primary key, 0 when not part of it. */
  pk: number
  /** 0 normal, 1 hidden (virtual table), 2 generated virtual, 3 generated stored. */
  hidden: number
}

export interface IndexInfo {
  name: string
  unique: boolean
  /** 'c' CREATE INDEX, 'u' UNIQUE constraint, 'pk' PRIMARY KEY. */
  origin: string
  partial: boolean
  columns: string[]
  sql: string | null
}

export interface ForeignKeyInfo {
  id: number
  table: string
  from: string[]
  to: string[]
  onUpdate: string
  onDelete: string
}

export interface TableInfo {
  name: string
  type: 'table' | 'view' | 'virtual'
  withoutRowid: boolean
  strict: boolean
  /** The rowid alias to select, or null when rows are keyed by primary key. */
  rowidName: string | null
  columns: ColumnInfo[]
  indexes: IndexInfo[]
  fks: ForeignKeyInfo[]
  triggers: { name: string; sql: string | null }[]
  sql: string | null
}

export interface SchemaObject {
  type: 'table' | 'view' | 'index' | 'trigger'
  name: string
  tbl_name: string
  sql: string | null
}

export interface Schema {
  tables: TableInfo[]
  objects: SchemaObject[]
}

export interface DbState {
  path: string
  name: string
  readOnly: boolean
  size: number
  schema: Schema
}

/** One condition in the grid's filter bar. */
export interface Filter {
  column: string
  op: FilterOp
  value?: string
}
export type FilterOp =
  | '=' | '!=' | '<' | '>' | '<=' | '>='
  | 'contains' | 'not contains' | 'starts' | 'ends'
  | 'like' | 'not like' | 'in' | 'not in'
  | 'null' | 'not null' | 'empty' | 'not empty'

export interface Sort {
  column: string
  desc: boolean
}

export interface RowsRequest {
  table: string
  limit: number
  offset: number
  sort?: Sort[]
  filters?: Filter[]
  /** A raw SQL expression ANDed on, e.g. `price > 10 AND genre = 'Rock'`. */
  where?: string
  /** Text searched for in every column. */
  search?: string
  withCount?: boolean
}

/** How a row is found again for update/delete: by rowid, or by primary key values. */
export type RowKey = { rowid: number | string } | { pk: Record<string, WriteValue> }

export interface RowsResult {
  columns: string[]
  rows: CellValue[][]
  keys: (RowKey | null)[]
  total?: number
  ms: number
}

export type Change =
  | { op: 'update'; key: RowKey; values: Record<string, WriteValue> }
  | { op: 'insert'; values: Record<string, WriteValue> }
  | { op: 'delete'; key: RowKey }

export interface ApplyResult {
  applied: number
  ms: number
}

export interface StatementResult {
  sql: string
  /** 'rows' — a result set; 'ok' — ran without returning rows. */
  kind: 'rows' | 'ok' | 'error' | 'skipped'
  columns?: string[]
  rows?: CellValue[][]
  /** More rows exist past `rows` (fetch them with queryPage). */
  more?: boolean
  /** Whether queryPage can fetch more pages (a SELECT the view trick took). */
  pageable?: boolean
  changes?: number
  lastInsertRowid?: number | string
  ms?: number
  error?: string
}

export interface QueryResult {
  results: StatementResult[]
  schemaChanged: boolean
  inTransaction: boolean
}

export interface DbInfo {
  sqliteVersion: string
  path: string
  size: number
  walSize: number
  pageSize: number
  pageCount: number
  freelistCount: number
  journalMode: string
  encoding: string
  userVersion: number
  applicationId: number
  foreignKeys: boolean
  autoVacuum: string
  synchronous: number
  cacheSize: number
  compileOptions: string[]
  inTransaction: boolean
}

export type ExportFormat = 'csv' | 'tsv' | 'json' | 'jsonl' | 'sql' | 'markdown' | 'html'

export interface ExportRequest {
  path: string
  format: ExportFormat
  /** Export a table's rows (honouring the same filter/sort the grid uses)… */
  table?: string
  rows?: Omit<RowsRequest, 'limit' | 'offset' | 'withCount'>
  /** …or the result of a SELECT. */
  sql?: string
  header?: boolean
  /** Table name written into INSERT statements for format 'sql'. */
  sqlTable?: string
  nullText?: string
}

export interface CsvPreview {
  delimiter: string
  header: string[]
  rows: string[][]
  totalRows: number
  types: string[]
}

export interface CsvImportRequest {
  path: string
  table: string
  create: boolean
  delimiter: string
  header: boolean
  /** Column names (and types, when creating) in file order; null = skip that column. */
  columns: ({ name: string; type: string } | null)[]
  emptyAsNull: boolean
}
