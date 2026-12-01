// Cell values: how they look in the grid, how typed text becomes a value to
// write, and how they copy out as text, SQL, JSON …
import type { CellValue, ColumnInfo, WriteValue } from '../shared/types'

/** Anything a grid cell may hold: what came from disk, or a staged edit. */
export type AnyValue = CellValue | WriteValue

export function isNull(v: AnyValue | undefined): boolean {
  return v === null || v === undefined
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`
  const u = ['KB', 'MB', 'GB', 'TB']
  let i = -1
  do { n /= 1024; i++ } while (n >= 1024 && i < u.length - 1)
  return `${n < 10 ? n.toFixed(1) : Math.round(n)} ${u[i]}`
}

export function fmtCount(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—'
  return n.toLocaleString()
}

export function fmtMs(ms: number | undefined): string {
  if (ms === undefined) return ''
  if (ms < 1) return '<1 ms'
  if (ms < 1000) return `${Math.round(ms)} ms`
  return `${(ms / 1000).toFixed(2)} s`
}

export type CellKind = 'null' | 'number' | 'text' | 'blob' | 'expr' | 'file'

export function kindOf(v: AnyValue | undefined): CellKind {
  if (v === null || v === undefined) return 'null'
  if (typeof v === 'number') return 'number'
  if (typeof v === 'string') return 'text'
  if ('$int' in v) return 'number'
  if ('$blob' in v || '$b64' in v) return 'blob'
  if ('$sql' in v) return 'expr'
  if ('$file' in v) return 'file'
  return 'text'
}

function b64Len(s: string): number {
  const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0
  return Math.floor((s.length * 3) / 4) - pad
}

/** One-line text for a grid cell. */
export function display(v: AnyValue | undefined): string {
  if (v === null || v === undefined) return 'NULL'
  if (typeof v === 'number') return String(v)
  if (typeof v === 'string') return v.length > 300 ? v.slice(0, 300) : v
  if ('$int' in v) return v.$int
  if ('$trunc' in v) return v.text.slice(0, 300)
  if ('$blob' in v) return `BLOB ${fmtBytes(v.len)}${v.mime ? ' · ' + v.mime.split('/')[1] : ''}`
  if ('$b64' in v) return `BLOB ${fmtBytes(b64Len(v.$b64))}`
  if ('$file' in v) return `⇪ ${v.$file.split(/[\\/]/).pop()}`
  if ('$sql' in v) return v.$sql
  return String(v)
}

/** The complete text of a value as far as the page knows it (blobs as hex preview). */
export function fullText(v: AnyValue | undefined, nullText = ''): string {
  if (v === null || v === undefined) return nullText
  if (typeof v === 'number') return String(v)
  if (typeof v === 'string') return v
  if ('$int' in v) return v.$int
  if ('$trunc' in v) return v.text
  if ('$blob' in v) return v.hex + (v.len > v.hex.length / 2 ? '…' : '')
  if ('$b64' in v) return v.$b64
  if ('$file' in v) return v.$file
  if ('$sql' in v) return v.$sql
  return String(v)
}

/** The SQLite type affinity a declared column type gets (§3.1 of the datatype docs). */
export function affinity(declared: string): 'INTEGER' | 'TEXT' | 'BLOB' | 'REAL' | 'NUMERIC' {
  const t = declared.toUpperCase()
  if (t.includes('INT')) return 'INTEGER'
  if (/CHAR|CLOB|TEXT/.test(t)) return 'TEXT'
  if (t === '' || t.includes('BLOB')) return 'BLOB'
  if (/REAL|FLOA|DOUB/.test(t)) return 'REAL'
  return 'NUMERIC'
}

const NUMERIC = /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i

/** Text typed into a cell → the value to write, guided by the column's affinity. */
export function parseTyped(text: string, col?: Pick<ColumnInfo, 'type'>): WriteValue {
  const aff = affinity(col?.type ?? '')
  if (aff === 'TEXT') return text
  const t = text.trim()
  if (NUMERIC.test(t)) {
    if (/^-?\d+$/.test(t) && !Number.isSafeInteger(Number(t))) return { $int: t }
    if (/^-?\d+$/.test(t) && t.length > 1 && /^-?0\d/.test(t)) return text // keep leading zeros
    return Number(t)
  }
  return text
}

export function sameValue(a: AnyValue | undefined, b: AnyValue | undefined): boolean {
  if (isNull(a) && isNull(b)) return true
  if (isNull(a) || isNull(b)) return false
  if (typeof a !== 'object' || typeof b !== 'object') return a === b
  return JSON.stringify(a) === JSON.stringify(b)
}

/** A value as an SQL literal (for "Copy as INSERT" and SQL previews). */
export function sqlLiteral(v: AnyValue | undefined): string {
  if (v === null || v === undefined) return 'NULL'
  if (typeof v === 'number') return String(v)
  if (typeof v === 'string') return "'" + v.replace(/'/g, "''") + "'"
  if ('$int' in v) return v.$int
  if ('$trunc' in v) return "'" + v.text.replace(/'/g, "''") + "'"
  if ('$blob' in v) return `X'${v.hex}'`
  if ('$sql' in v) return v.$sql
  return 'NULL'
}

export function ident(name: string): string {
  return '"' + String(name).replace(/"/g, '""') + '"'
}

/** A bare identifier where that's legal, quoted otherwise — for SQL people will read. */
export function niceIdent(name: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !RESERVED.has(name.toUpperCase()) ? name : ident(name)
}

export function jsonValue(v: AnyValue | undefined): unknown {
  if (v === null || v === undefined) return null
  if (typeof v === 'number' || typeof v === 'string') return v
  if ('$int' in v) return v.$int
  if ('$trunc' in v) return v.text
  if ('$blob' in v) return v.hex
  return fullText(v)
}

function csvField(s: string, d: string): string {
  return /["\r\n]/.test(s) || s.includes(d) ? '"' + s.replace(/"/g, '""') + '"' : s
}

export type CopyFormat = 'tsv' | 'csv' | 'json' | 'sql' | 'markdown' | 'values'

/** Rows of cells → text for the clipboard. */
export function rowsToText(
  format: CopyFormat, columns: string[], rows: AnyValue[][], opts: { header?: boolean; table?: string } = {},
): string {
  switch (format) {
    case 'tsv':
    case 'csv': {
      const d = format === 'csv' ? ',' : '\t'
      const lines = rows.map((r) => r.map((v) => {
        const t = fullText(v, format === 'tsv' ? 'NULL' : '')
        return format === 'csv' ? csvField(t, d) : t.replace(/\t/g, ' ').replace(/\r?\n/g, ' ')
      }).join(d))
      if (opts.header) lines.unshift(columns.map((c) => (format === 'csv' ? csvField(c, d) : c)).join(d))
      return lines.join('\n')
    }
    case 'json':
      return JSON.stringify(rows.map((r) => Object.fromEntries(columns.map((c, i) => [c, jsonValue(r[i])]))), null, 2)
    case 'sql': {
      const t = niceIdent(opts.table ?? 'table_name')
      const cols = columns.map(niceIdent).join(', ')
      return rows.map((r) => `INSERT INTO ${t} (${cols}) VALUES (${r.map(sqlLiteral).join(', ')});`).join('\n')
    }
    case 'values':
      return rows.map((r) => r.map(sqlLiteral).join(', ')).join('\n')
    case 'markdown': {
      const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
      return [
        '| ' + columns.map(esc).join(' | ') + ' |',
        '|' + columns.map(() => ' --- ').join('|') + '|',
        ...rows.map((r) => '| ' + r.map((v) => esc(fullText(v, 'NULL'))).join(' | ') + ' |'),
      ].join('\n')
    }
  }
}

/** Clipboard text (TSV from a spreadsheet, or one value) → a grid of strings. */
export function parseClipboardGrid(text: string): string[][] {
  const t = text.replace(/\r\n/g, '\n').replace(/\n$/, '')
  if (!t.includes('\t') && !t.includes('\n')) return [[t]]
  return t.split('\n').map((line) => line.split('\t'))
}

export const RESERVED = new Set(('ABORT ACTION ADD AFTER ALL ALTER ALWAYS ANALYZE AND AS ASC ATTACH AUTOINCREMENT BEFORE BEGIN ' +
  'BETWEEN BY CASCADE CASE CAST CHECK COLLATE COLUMN COMMIT CONFLICT CONSTRAINT CREATE CROSS CURRENT CURRENT_DATE ' +
  'CURRENT_TIME CURRENT_TIMESTAMP DATABASE DEFAULT DEFERRABLE DEFERRED DELETE DESC DETACH DISTINCT DO DROP EACH ELSE ' +
  'END ESCAPE EXCEPT EXCLUDE EXCLUSIVE EXISTS EXPLAIN FAIL FILTER FIRST FOLLOWING FOR FOREIGN FROM FULL GENERATED GLOB ' +
  'GROUP GROUPS HAVING IF IGNORE IMMEDIATE IN INDEX INDEXED INITIALLY INNER INSERT INSTEAD INTERSECT INTO IS ISNULL ' +
  'JOIN KEY LAST LEFT LIKE LIMIT MATCH MATERIALIZED NATURAL NO NOT NOTHING NOTNULL NULL NULLS OF OFFSET ON OR ORDER ' +
  'OTHERS OUTER OVER PARTITION PLAN PRAGMA PRECEDING PRIMARY QUERY RAISE RANGE RECURSIVE REFERENCES REGEXP REINDEX ' +
  'RELEASE RENAME REPLACE RESTRICT RETURNING RIGHT ROLLBACK ROW ROWS SAVEPOINT SELECT SET TABLE TEMP TEMPORARY THEN ' +
  'TIES TO TRANSACTION TRIGGER UNBOUNDED UNION UNIQUE UPDATE USING VACUUM VALUES VIEW VIRTUAL WHEN WHERE WINDOW WITH ' +
  'WITHOUT').split(' '))

/**
 * A grid filter as SQL someone can read and run: the same tests the backend
 * builds (buildWhere in backend/main.ts), with the values written in.
 */
export function filterSql(f: { column: string; op: string; value?: string }): string | null {
  const c = niceIdent(f.column)
  const v = f.value ?? ''
  const t = v.trim()
  const val = (x: string) => {
    const y = x.trim()
    return /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(y) && y.length < 16 ? y : sqlLiteral(x)
  }
  // LIKE (which compares as text anyway) with the value taken literally:
  // escape % and _ only when it has them
  const like = (pre: string, post: string, not = false) => {
    const esc = /[%_\\]/.test(v)
    const body = esc ? v.replace(/[\\%_]/g, (m) => '\\' + m) : v
    return `${c} ${not ? 'NOT LIKE' : 'LIKE'} ${sqlLiteral(pre + body + post)}${esc ? " ESCAPE '\\'" : ''}`
  }
  switch (f.op) {
    case '=': case '!=': case '<': case '>': case '<=': case '>=': return `${c} ${f.op} ${val(v)}`
    case 'contains': return like('%', '%')
    case 'not contains': return `(${c} IS NULL OR ${like('%', '%', true)})`
    case 'starts': return like('', '%')
    case 'ends': return like('%', '')
    case 'like': return `${c} LIKE ${sqlLiteral(v)}`
    case 'not like': return `${c} NOT LIKE ${sqlLiteral(v)}`
    case 'in': case 'not in': {
      const items = v.split(',').map((x) => x.trim()).filter((x) => x !== '')
      return items.length ? `${c} ${f.op === 'in' ? 'IN' : 'NOT IN'} (${items.map(val).join(', ')})` : null
    }
    case 'null': return `${c} IS NULL`
    case 'not null': return `${c} IS NOT NULL`
    case 'empty': return `(${c} IS NULL OR ${c} = '')`
    case 'not empty': return `(${c} IS NOT NULL AND ${c} <> '')`
  }
  return t ? `${c} ${f.op} ${val(v)}` : null
}
