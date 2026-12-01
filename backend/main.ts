// SQLittle backend — every database operation, on txiki's built-in tjs:sqlite.
//
// One database is open per window. Calls run one at a time (serial() below),
// and each swaps in its window's connection, so everything else in this file
// can treat db / dbPath / readOnly as "the" database. The page never builds SQL from
// user values itself: it sends structured requests (rows, filters, changes)
// and this file turns them into parameterised statements. The SQL editor is
// the exception by design — it runs what you type.
import { Database } from 'tjs:sqlite';
import type {
  ApplyResult, CellValue, Change, ColumnInfo, CsvImportRequest, CsvPreview, DbInfo, DbState,
  ExportRequest, Filter, ForeignKeyInfo, IndexInfo, QueryResult, RowKey, RowsRequest, RowsResult,
  Schema, SchemaObject, StatementResult, TableInfo, WriteValue,
} from '../src/shared/types';
import { SAMPLE_SQL } from './sample';

// The calling window's connection, swapped in by serial() for each call.
let db: Database | null = null;
let dbPath: string | null = null;
let readOnly = false;

interface Conn { db: Database; path: string; readOnly: boolean }
const conns = new Map<string, Conn>();
/** a database a newly opened window should open, by window id */
const pending = new Map<string, { path: string; readOnly: boolean }>();
/** the window that was focused last: menu clicks and file drops go there */
let lastWindow = 'main';

let chain: Promise<unknown> = Promise.resolve();
/** Run fn as window `win`, after every call before it has finished. */
function serial<T>(win: string, fn: () => T | Promise<T>): Promise<T> {
  const go = async () => {
    const c = conns.get(win);
    db = c?.db ?? null; dbPath = c?.path ?? null; readOnly = c?.readOnly ?? false;
    try {
      return await fn();
    } finally {
      if (db && dbPath) conns.set(win, { db, path: dbPath, readOnly });
      else conns.delete(win);
      db = null; dbPath = null; readOnly = false;
    }
  };
  const p = chain.then(go, go);
  chain = p.catch(() => {});
  return p;
}

/** Text cells longer than this reach the grid truncated; cell() has the rest. */
const TRUNC = 2000;
/** Rows per chunk when streaming an export or a dump. */
const CHUNK = 2000;
const VIEW = 'temp."__sqlittle_q"';
/**
 * tjs:sqlite reads every INTEGER as a JS double, so 2^53+1 arrives as 2^53.
 * Selects wrap each column in big() — integers past the safe range come
 * back as text behind this prefix, and enc() turns them into { $int }.
 * Writes bind such values as text inside CAST(… AS INTEGER) for the same
 * reason (a BigInt binds as a double too).
 */
const BIG = '\u001fint:';
function big(expr: string): string {
  return `CASE WHEN typeof(${expr}) = 'integer' AND (${expr} > 9007199254740991 OR ${expr} < -9007199254740991) ` +
    `THEN char(31) || 'int:' || ${expr} ELSE ${expr} END`;
}

// ── helpers ─────────────────────────────────────────────────────────────────

function mustDb(): Database {
  if (!db) throw new Error('No database open');
  return db;
}

function mustWritable(): Database {
  const d = mustDb();
  if (readOnly) throw new Error('The database is open read-only');
  return d;
}

/** Quote an identifier for interpolation into SQL. */
function ident(name: string): string {
  return '"' + String(name).replace(/"/g, '""') + '"';
}

/** Quote a string as an SQL literal. */
function lit(s: string): string {
  return "'" + String(s).replace(/'/g, "''") + "'";
}

/**
 * Run a statement and return its rows. Values are always bound by NAME:
 * tjs:sqlite reads a lone object argument as a name→value map, so a single
 * positional blob (a Uint8Array is an object) would be misread.
 */
function all(sql: string, params?: Record<string, unknown>): any[] {
  const stmt = mustDb().prepare(sql);
  try {
    return params && Object.keys(params).length ? stmt.all(params) : stmt.all();
  } finally {
    stmt.finalize();
  }
}

function run(sql: string, params?: Record<string, unknown>): void {
  const stmt = mustDb().prepare(sql);
  try {
    if (params && Object.keys(params).length) stmt.run(params);
    else stmt.run();
  } finally {
    stmt.finalize();
  }
}

function scalar(sql: string): any {
  const r = all(sql)[0];
  return r ? r[Object.keys(r)[0]] : undefined;
}

function ms(started: number): number {
  return Math.round((performance.now() - started) * 10) / 10;
}

const HEX = '0123456789abcdef';
function toHex(bytes: Uint8Array, max = Infinity): string {
  let s = '';
  const n = Math.min(bytes.length, max);
  for (let i = 0; i < n; i++) s += HEX[bytes[i] >> 4] + HEX[bytes[i] & 15];
  return s;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function toB64(bytes: Uint8Array): string {
  const out: string[] = [];
  let chunk = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    chunk += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] +
      (b === undefined ? '=' : B64[(n >> 6) & 63]) + (c === undefined ? '=' : B64[n & 63]);
    if (chunk.length > 8192) { out.push(chunk); chunk = ''; }
  }
  out.push(chunk);
  return out.join('');
}

function fromB64(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = (B64.indexOf(clean[i]) << 18) | (B64.indexOf(clean[i + 1]) << 12) |
      ((B64.indexOf(clean[i + 2]) & 63) << 6) | (B64.indexOf(clean[i + 3]) & 63);
    out[o++] = (n >> 16) & 255;
    if (i + 2 < clean.length) out[o++] = (n >> 8) & 255;
    if (i + 3 < clean.length) out[o++] = n & 255;
  }
  return out.subarray(0, o);
}

/** Recognise a few common blob payloads by their magic bytes. */
function sniff(b: Uint8Array): string | undefined {
  const s = (sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);
  if (s([0x89, 0x50, 0x4e, 0x47])) return 'image/png';
  if (s([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (s([0x47, 0x49, 0x46, 0x38])) return 'image/gif';
  if (s([0x52, 0x49, 0x46, 0x46]) && s([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  if (s([0x25, 0x50, 0x44, 0x46])) return 'application/pdf';
  if (s([0x50, 0x4b, 0x03, 0x04])) return 'application/zip';
  if (s([0x1f, 0x8b])) return 'application/gzip';
  if (s([0x53, 0x51, 0x4c, 0x69, 0x74, 0x65])) return 'application/x-sqlite3';
  if (b[0] === 0x7b || b[0] === 0x5b) return 'application/json';
  return undefined;
}

/** A raw SQLite value → what crosses the bridge to the grid. */
function enc(v: unknown, truncate = true): CellValue {
  if (v === null || v === undefined) return null;
  if (typeof v === 'bigint') {
    return v >= BigInt(Number.MIN_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(v) : { $int: v.toString() };
  }
  if (typeof v === 'number') return Number.isFinite(v) ? v : String(v);
  if (typeof v === 'string') {
    if (v.startsWith(BIG)) return { $int: v.slice(BIG.length) };
    return truncate && v.length > TRUNC ? { $trunc: true, text: v.slice(0, TRUNC), len: v.length } : v;
  }
  if (v instanceof Uint8Array) {
    return { $blob: true, hex: toHex(v, 48), len: v.byteLength, mime: sniff(v) };
  }
  return String(v);
}

/** Undo big()'s text wrapping for raw use (exports, keys): back to a BigInt. */
function unbig(v: unknown): unknown {
  return typeof v === 'string' && v.startsWith(BIG) ? BigInt(v.slice(BIG.length)) : v;
}

/** What the page sent → a value to bind. `$file` must be resolved first (see resolveFiles). */
function dec(w: WriteValue): unknown {
  if (w === null || typeof w === 'number' || typeof w === 'string') return w;
  if ('$int' in w) return w.$int; // as text: callers wrap the placeholder in CAST(… AS INTEGER)
  if ('$b64' in w) return fromB64(w.$b64);
  if ('$file' in w) throw new Error('unresolved file value');
  return null;
}

/** Read every `$file` value up front — file reads are async, transactions are not. */
async function resolveFiles(values: Record<string, WriteValue>): Promise<Record<string, WriteValue | Uint8Array>> {
  const out: Record<string, WriteValue | Uint8Array> = {};
  for (const [k, v] of Object.entries(values)) {
    out[k] = v && typeof v === 'object' && '$file' in v ? await tjs.readFile(v.$file) : v;
  }
  return out;
}

/** A value as an SQL literal, for INSERT statements in exports and dumps. */
function sqlLiteral(v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : (v > 0 ? '9e999' : '-9e999');
  if (v instanceof Uint8Array) return "X'" + toHex(v) + "'";
  return lit(String(v));
}

/** Leading comments and whitespace removed, for sniffing a statement's verb. */
function stripLead(sql: string): string {
  let s = sql;
  for (;;) {
    const t = s.replace(/^\s+/, '');
    if (t.startsWith('--')) { const nl = t.indexOf('\n'); s = nl < 0 ? '' : t.slice(nl + 1); continue; }
    if (t.startsWith('/*')) { const e = t.indexOf('*/'); s = e < 0 ? '' : t.slice(e + 2); continue; }
    return t;
  }
}

function verb(sql: string): string {
  return (stripLead(sql).match(/^[A-Za-z]+/)?.[0] ?? '').toUpperCase();
}

/** Drop a trailing semicolon and anything after it that is only comments/whitespace. */
function trimStatement(sql: string): string {
  return sql.replace(/;\s*$/, '').replace(/\s+$/, '');
}

// ── schema ──────────────────────────────────────────────────────────────────

function columnsOf(table: string): ColumnInfo[] {
  let rows: any[];
  try { rows = all(`PRAGMA table_xinfo(${ident(table)})`); } catch { rows = all(`PRAGMA table_info(${ident(table)})`); }
  return rows.map((c) => ({
    cid: Number(c.cid), name: c.name, type: c.type ?? '', notnull: !!Number(c.notnull),
    dflt: c.dflt_value ?? null, pk: Number(c.pk), hidden: Number(c.hidden ?? 0),
  }));
}

function indexesOf(table: string, sqlByName: Map<string, string | null>): IndexInfo[] {
  try {
    return all(`PRAGMA index_list(${ident(table)})`).map((ix) => ({
      name: ix.name,
      unique: !!Number(ix.unique),
      origin: ix.origin,
      partial: !!Number(ix.partial),
      columns: all(`PRAGMA index_info(${ident(ix.name)})`).map((c) => c.name ?? '(expression)'),
      sql: sqlByName.get(ix.name) ?? null,
    }));
  } catch { return []; }
}

function fksOf(table: string): ForeignKeyInfo[] {
  try {
    const rows = all(`PRAGMA foreign_key_list(${ident(table)})`);
    const byId = new Map<number, ForeignKeyInfo>();
    for (const r of rows) {
      const id = Number(r.id);
      let fk = byId.get(id);
      if (!fk) { fk = { id, table: r.table, from: [], to: [], onUpdate: r.on_update, onDelete: r.on_delete }; byId.set(id, fk); }
      fk.from.push(r.from);
      fk.to.push(r.to ?? '');
    }
    return [...byId.values()];
  } catch { return []; }
}

function readSchema(): Schema {
  const objects: SchemaObject[] = all(
    "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE type IN ('table','view','index','trigger') ORDER BY name COLLATE NOCASE",
  );
  const sqlByName = new Map(objects.map((o) => [o.name, o.sql]));
  const tables: TableInfo[] = [];
  for (const o of objects) {
    if (o.type !== 'table' && o.type !== 'view') continue;
    const sql = o.sql ?? '';
    const virtual = /^\s*CREATE\s+VIRTUAL\s+TABLE/i.test(sql);
    const tail = sql.slice(sql.lastIndexOf(')') + 1); // table options live after the column list
    const withoutRowid = /\bWITHOUT\s+ROWID\b/i.test(tail);
    const strict = /\bSTRICT\b/i.test(tail);
    const columns = columnsOf(o.name);
    let rowidName: string | null = null;
    if (o.type === 'table' && !withoutRowid) {
      const names = new Set(columns.map((c) => c.name.toLowerCase()));
      rowidName = ['rowid', '_rowid_', 'oid'].find((n) => !names.has(n)) ?? null;
    }
    tables.push({
      name: o.name,
      type: o.type === 'view' ? 'view' : virtual ? 'virtual' : 'table',
      withoutRowid,
      strict,
      rowidName,
      columns,
      indexes: o.type === 'table' ? indexesOf(o.name, sqlByName) : [],
      fks: o.type === 'table' ? fksOf(o.name) : [],
      triggers: objects.filter((t) => t.type === 'trigger' && t.tbl_name === o.name).map((t) => ({ name: t.name, sql: t.sql })),
      sql: o.sql,
    });
  }
  return { tables, objects };
}

function tableInfo(name: string): TableInfo {
  const t = readSchema().tables.find((x) => x.name === name);
  if (!t) throw new Error('No such table: ' + name);
  return t;
}

async function fileSize(path: string): Promise<number> {
  try { return (await tjs.stat(path)).size; } catch { return 0; }
}

async function state(): Promise<DbState | null> {
  if (!db || !dbPath) return null;
  return {
    path: dbPath,
    name: dbPath.split(/[\\/]/).pop() ?? dbPath,
    readOnly,
    size: await fileSize(dbPath),
    schema: readSchema(),
  };
}

// ── row reads ───────────────────────────────────────────────────────────────

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => '\\' + c);
}

/** A filter value as typed → a bind value: numeric-looking text binds as a number. */
function filterValue(s: string | undefined): string | number {
  const t = (s ?? '').trim();
  return /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t) && t.length < 16 ? Number(t) : (s ?? '');
}

function buildWhere(req: Pick<RowsRequest, 'filters' | 'where' | 'search'>, columns: ColumnInfo[]) {
  const parts: string[] = [];
  const params: Record<string, unknown> = {};
  let n = 0;
  const p = (v: unknown) => { const k = '$w' + n++; params[k] = v; return k; };
  const known = new Set(columns.map((c) => c.name));
  for (const f of req.filters ?? []) {
    if (!known.has(f.column)) continue;
    const c = ident(f.column);
    const asText = `CAST(${c} AS TEXT)`;
    const v = f.value ?? '';
    switch (f.op as Filter['op']) {
      case '=': case '!=': case '<': case '>': case '<=': case '>=':
        parts.push(`${c} ${f.op} ${p(filterValue(v))}`); break;
      case 'contains': parts.push(`${asText} LIKE ${p('%' + escapeLike(v) + '%')} ESCAPE '\\'`); break;
      case 'not contains': parts.push(`(${c} IS NULL OR ${asText} NOT LIKE ${p('%' + escapeLike(v) + '%')} ESCAPE '\\')`); break;
      case 'starts': parts.push(`${asText} LIKE ${p(escapeLike(v) + '%')} ESCAPE '\\'`); break;
      case 'ends': parts.push(`${asText} LIKE ${p('%' + escapeLike(v))} ESCAPE '\\'`); break;
      case 'like': parts.push(`${c} LIKE ${p(v)}`); break;
      case 'not like': parts.push(`${c} NOT LIKE ${p(v)}`); break;
      case 'in': case 'not in': {
        const items = v.split(',').map((x) => x.trim()).filter((x) => x !== '');
        if (!items.length) break;
        parts.push(`${c} ${f.op === 'in' ? 'IN' : 'NOT IN'} (${items.map((x) => p(filterValue(x))).join(', ')})`);
        break;
      }
      case 'null': parts.push(`${c} IS NULL`); break;
      case 'not null': parts.push(`${c} IS NOT NULL`); break;
      case 'empty': parts.push(`(${c} IS NULL OR ${c} = '')`); break;
      case 'not empty': parts.push(`(${c} IS NOT NULL AND ${c} <> '')`); break;
    }
  }
  if (req.search && req.search.trim()) {
    const k = p('%' + escapeLike(req.search.trim()) + '%');
    const ors = columns.map((c) => `CAST(${ident(c.name)} AS TEXT) LIKE ${k} ESCAPE '\\'`);
    if (ors.length) parts.push('(' + ors.join(' OR ') + ')');
  }
  if (req.where && req.where.trim()) parts.push('(' + req.where.trim() + ')');
  return { sql: parts.length ? ' WHERE ' + parts.join(' AND ') : '', params };
}

/** The SELECT a grid page / export of a table runs, with stable aliases c0, c1, … */
function tableSelect(t: TableInfo, req: Omit<RowsRequest, 'limit' | 'offset'>) {
  const cols = t.columns.filter((c) => c.hidden !== 1);
  const pkCols = cols.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk);
  const list = cols.map((c, i) => `${big(ident(c.name))} AS c${i}`);
  if (t.rowidName) list.unshift(`${big(t.rowidName)} AS "__rid"`);
  const where = buildWhere(req, cols);
  const known = new Set(cols.map((c) => c.name));
  const order = (req.sort ?? []).filter((s) => known.has(s.column))
    .map((s) => `${ident(s.column)} ${s.desc ? 'DESC' : 'ASC'}`);
  // a stable tiebreak, so LIMIT/OFFSET pages never repeat or skip rows
  if (t.rowidName) order.push(t.rowidName);
  else if (pkCols.length) order.push(...pkCols.map((c) => ident(c.name)));
  const sql = `SELECT ${list.join(', ') || '*'} FROM ${ident(t.name)}${where.sql}` +
    (order.length ? ' ORDER BY ' + order.join(', ') : '');
  return { sql, params: where.params, cols, pkCols, where };
}

function keyOf(t: TableInfo, pkCols: ColumnInfo[], cols: ColumnInfo[], r: any): RowKey | null {
  if (t.type === 'view') return null;
  if (t.rowidName) {
    const v = unbig(r.__rid);
    return { rowid: typeof v === 'bigint' ? v.toString() : (v as number) };
  }
  if (!pkCols.length) return null;
  const pk: Record<string, WriteValue> = {};
  for (const c of pkCols) {
    const v = unbig(r['c' + cols.indexOf(c)]);
    pk[c.name] = typeof v === 'bigint' ? { $int: v.toString() } : v instanceof Uint8Array ? { $b64: toB64(v) } : (v as WriteValue);
  }
  return { pk };
}

function rows(req: RowsRequest): RowsResult {
  const started = performance.now();
  const t = tableInfo(req.table);
  const q = tableSelect(t, req);
  const limit = Math.max(1, Math.min(+req.limit || 200, 5000));
  const raw = all(`${q.sql} LIMIT ${limit} OFFSET ${Math.max(0, +req.offset || 0)}`, q.params);
  const result: RowsResult = {
    columns: q.cols.map((c) => c.name),
    rows: raw.map((r) => q.cols.map((_, i) => enc(r['c' + i]))),
    keys: raw.map((r) => keyOf(t, q.pkCols, q.cols, r)),
    ms: 0,
  };
  if (req.withCount) {
    result.total = Number(all(`SELECT count(*) AS n FROM ${ident(t.name)}${q.where.sql}`, q.where.params)[0].n);
  }
  result.ms = ms(started);
  return result;
}

/** The WHERE clause that finds one row by its key. */
function keyWhere(key: RowKey, params: Record<string, unknown>, t: TableInfo): string {
  if ('rowid' in key) {
    if (!t.rowidName) throw new Error('Table has no rowid');
    params.$key = key.rowid;
    return typeof key.rowid === 'string' ? `${t.rowidName} = CAST($key AS INTEGER)` : `${t.rowidName} = $key`;
  }
  const parts: string[] = [];
  let i = 0;
  for (const [col, v] of Object.entries(key.pk)) {
    if (v === null) { parts.push(`${ident(col)} IS NULL`); continue; }
    const k = '$k' + i++;
    params[k] = dec(v);
    parts.push(`${ident(col)} = ${typeof v === 'object' && '$int' in v ? `CAST(${k} AS INTEGER)` : k}`);
  }
  if (!parts.length) throw new Error('Row has no key');
  return parts.join(' AND ');
}

// ── the SQL editor ──────────────────────────────────────────────────────────

/**
 * Run a SELECT through a temporary view. The view tells us the column names
 * even when no rows come back, and renames duplicates ("id", "id:1") so rows
 * keyed by name don't lose a column. Returns null when the statement can't
 * be a view (parameters, PRAGMA functions, …) — the caller runs it directly.
 */
function selectViaView(sql: string, offset: number, limit: number) {
  const d = mustDb();
  try {
    d.exec(`DROP VIEW IF EXISTS ${VIEW}`);
    d.exec(`CREATE TEMP VIEW "__sqlittle_q" AS ${trimStatement(sql)}`);
  } catch {
    return null;
  }
  try {
    const columns: string[] = all(`PRAGMA temp.table_info("__sqlittle_q")`).map((c) => c.name);
    const list = columns.map((c, i) => `${big(ident(c))} AS c${i}`).join(', ');
    const raw = all(`SELECT ${list || '*'} FROM ${VIEW} LIMIT ${limit + 1} OFFSET ${offset}`);
    const more = raw.length > limit;
    if (more) raw.pop();
    return { columns, rows: raw.map((r) => columns.map((_, i) => enc(r['c' + i]))), more };
  } finally {
    try { d.exec(`DROP VIEW IF EXISTS ${VIEW}`); } catch { /* ignore */ }
  }
}

function runStatement(sql: string, limit: number): StatementResult {
  const started = performance.now();
  const v = verb(sql);
  if (v === 'SELECT' || v === 'WITH' || v === 'VALUES') {
    const r = selectViaView(sql, 0, limit);
    if (r) return { sql, kind: 'rows', ...r, pageable: true, ms: ms(started) };
  }
  const before = Number(scalar('SELECT total_changes()'));
  const raw = all(sql);
  const took = ms(started);
  if (raw.length || v === 'SELECT' || v === 'PRAGMA' || v === 'EXPLAIN' || /\bRETURNING\b/i.test(sql)) {
    const columns = raw.length ? Object.keys(raw[0]) : [];
    const shown = raw.slice(0, limit);
    return {
      sql, kind: 'rows', columns, ms: took,
      rows: shown.map((r) => columns.map((c) => enc(r[c]))),
      more: raw.length > limit,
      pageable: false,
      changes: Number(scalar('SELECT total_changes()')) - before,
    };
  }
  const res: StatementResult = { sql, kind: 'ok', ms: took, changes: Number(scalar('SELECT total_changes()')) - before };
  if (v === 'INSERT' || v === 'REPLACE') {
    const id = scalar('SELECT last_insert_rowid()');
    res.lastInsertRowid = typeof id === 'bigint' ? id.toString() : id;
  }
  return res;
}

function runQuery(statements: string[], limit: number): QueryResult {
  const d = mustDb();
  const schemaBefore = scalar('PRAGMA main.schema_version');
  const results: StatementResult[] = [];
  let failed = false;
  for (const sql of statements) {
    if (failed) { results.push({ sql, kind: 'skipped' }); continue; }
    const started = performance.now();
    try {
      results.push(runStatement(sql, limit));
    } catch (e) {
      failed = true;
      results.push({ sql, kind: 'error', error: errText(e), ms: ms(started) });
    }
  }
  let schemaChanged = false;
  try { schemaChanged = scalar('PRAGMA main.schema_version') !== schemaBefore; } catch { /* closed by ATTACH games */ }
  return { results, schemaChanged, inTransaction: d.inTransaction };
}

function errText(e: unknown): string {
  return String((e as Error)?.message ?? e).replace(/^Error:\s*/, '');
}

// ── exports ─────────────────────────────────────────────────────────────────

/** Streams text into a file in chunks, so a big export never sits in one string. */
class Writer {
  private enc = new TextEncoder();
  private buf: string[] = [];
  private size = 0;
  private pos = 0;
  constructor(private fh: any) {}
  static async open(path: string) { return new Writer(await tjs.open(path, 'w')); }
  async write(s: string) {
    this.buf.push(s);
    this.size += s.length;
    if (this.size > 1 << 20) await this.flush();
  }
  async flush() {
    if (!this.buf.length) return;
    const bytes = this.enc.encode(this.buf.join(''));
    this.buf = []; this.size = 0;
    let off = 0;
    while (off < bytes.length) {
      const n = await this.fh.write(bytes.subarray(off), this.pos);
      off += n; this.pos += n;
    }
  }
  async close() { await this.flush(); await this.fh.close(); }
}

/** Yields raw rows (arrays) in chunks: a table with the grid's filters, or a SELECT. */
function* rawChunks(req: ExportRequest): Generator<{ columns: string[]; rows: unknown[][] }> {
  if (req.table) {
    const t = tableInfo(req.table);
    const q = tableSelect(t, { table: t.name, ...(req.rows ?? {}) });
    const columns = q.cols.map((c) => c.name);
    for (let off = 0; ; off += CHUNK) {
      const raw = all(`${q.sql} LIMIT ${CHUNK} OFFSET ${off}`, q.params);
      yield { columns, rows: raw.map((r) => q.cols.map((_, i) => unbig(r['c' + i]))) };
      if (raw.length < CHUNK) return;
    }
  }
  if (!req.sql) throw new Error('Nothing to export');
  const d = mustDb();
  let viaView = true;
  try {
    d.exec(`DROP VIEW IF EXISTS ${VIEW}`);
    d.exec(`CREATE TEMP VIEW "__sqlittle_q" AS ${trimStatement(req.sql)}`);
  } catch { viaView = false; }
  if (!viaView) {
    const raw = all(req.sql);
    const columns = raw.length ? Object.keys(raw[0]) : [];
    yield { columns, rows: raw.map((r) => columns.map((c) => r[c])) };
    return;
  }
  try {
    const columns: string[] = all(`PRAGMA temp.table_info("__sqlittle_q")`).map((c) => c.name);
    const list = columns.map((c, i) => `${big(ident(c))} AS c${i}`).join(', ');
    for (let off = 0; ; off += CHUNK) {
      const raw = all(`SELECT ${list} FROM ${VIEW} LIMIT ${CHUNK} OFFSET ${off}`);
      yield { columns, rows: raw.map((r) => columns.map((_, i) => unbig(r['c' + i]))) };
      if (raw.length < CHUNK) return;
    }
  } finally {
    try { d.exec(`DROP VIEW IF EXISTS ${VIEW}`); } catch { /* ignore */ }
  }
}

function textOf(v: unknown, nullText: string): string {
  if (v === null || v === undefined) return nullText;
  if (v instanceof Uint8Array) return toHex(v);
  return String(v);
}

function csvField(s: string, delim: string): string {
  return /["\r\n]/.test(s) || s.includes(delim) || /^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function jsonValue(v: unknown): string {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'null';
  if (v instanceof Uint8Array) return JSON.stringify(toB64(v));
  return JSON.stringify(String(v));
}

function htmlEsc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
}

async function exportData(req: ExportRequest): Promise<{ rows: number; path: string }> {
  const w = await Writer.open(req.path);
  const nullText = req.nullText ?? '';
  const header = req.header !== false;
  let count = 0;
  let first = true;
  try {
    for (const chunk of rawChunks(req)) {
      const { columns } = chunk;
      if (first) {
        first = false;
        if ((req.format === 'csv' || req.format === 'tsv') && header) {
          const d = req.format === 'csv' ? ',' : '\t';
          await w.write(columns.map((c) => csvField(c, d)).join(d) + '\r\n');
        } else if (req.format === 'json') await w.write('[\n');
        else if (req.format === 'markdown') {
          await w.write('| ' + columns.map((c) => c.replace(/\|/g, '\\|')).join(' | ') + ' |\n');
          await w.write('|' + columns.map(() => ' --- ').join('|') + '|\n');
        } else if (req.format === 'html') {
          await w.write('<table>\n<thead><tr>' + columns.map((c) => `<th>${htmlEsc(c)}</th>`).join('') + '</tr></thead>\n<tbody>\n');
        }
      }
      for (const r of chunk.rows) {
        switch (req.format) {
          case 'csv': case 'tsv': {
            const d = req.format === 'csv' ? ',' : '\t';
            await w.write(r.map((v) => csvField(textOf(v, nullText), d)).join(d) + '\r\n');
            break;
          }
          case 'json': case 'jsonl': {
            const obj = '{' + columns.map((c, i) => JSON.stringify(c) + ':' + jsonValue(r[i])).join(',') + '}';
            await w.write(req.format === 'json' ? (count ? ',\n  ' : '  ') + obj : obj + '\n');
            break;
          }
          case 'sql': {
            const tbl = req.sqlTable || req.table || 'export';
            await w.write(`INSERT INTO ${ident(tbl)} (${columns.map(ident).join(', ')}) VALUES (${r.map(sqlLiteral).join(', ')});\n`);
            break;
          }
          case 'markdown':
            await w.write('| ' + r.map((v) => textOf(v, nullText).replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>')).join(' | ') + ' |\n');
            break;
          case 'html':
            await w.write('<tr>' + r.map((v) => `<td>${htmlEsc(textOf(v, nullText))}</td>`).join('') + '</tr>\n');
            break;
        }
        count++;
      }
    }
    if (req.format === 'json') await w.write(count ? '\n]\n' : ']\n');
    if (req.format === 'html') await w.write('</tbody>\n</table>\n');
  } finally {
    await w.close();
  }
  return { rows: count, path: req.path };
}

/** A full SQL dump: schema, then data, then indexes/triggers/views — like `sqlite3 .dump`. */
async function dump(path: string, only?: string[]): Promise<{ path: string; tables: number }> {
  const schema = readSchema();
  const w = await Writer.open(path);
  const want = (name: string) => !only || only.includes(name);
  const virtuals = schema.tables.filter((t) => t.type === 'virtual').map((t) => t.name + '_');
  const isShadow = (name: string) => virtuals.some((p) => name.startsWith(p));
  let n = 0;
  try {
    await w.write(`-- SQLittle dump of ${dbPath?.split(/[\\/]/).pop()}\n-- ${new Date().toISOString()}\nPRAGMA foreign_keys=OFF;\nBEGIN TRANSACTION;\n`);
    for (const t of schema.tables) {
      if (t.type === 'view' || !want(t.name) || isShadow(t.name) || !t.sql) continue;
      if (t.name === 'sqlite_sequence') continue;
      n++;
      await w.write(`${t.sql};\n`);
      const cols = t.columns.filter((c) => c.hidden === 0);
      const names = cols.map((c) => ident(c.name)).join(', ');
      const order = t.rowidName ? ` ORDER BY ${t.rowidName}` : '';
      for (let off = 0; ; off += CHUNK) {
        const raw = all(`SELECT ${cols.map((c, i) => `${big(ident(c.name))} AS c${i}`).join(', ')} FROM ${ident(t.name)}${order} LIMIT ${CHUNK} OFFSET ${off}`);
        for (const r of raw) {
          await w.write(`INSERT INTO ${ident(t.name)} (${names}) VALUES (${cols.map((_, i) => sqlLiteral(unbig(r['c' + i]))).join(', ')});\n`);
        }
        if (raw.length < CHUNK) break;
      }
    }
    if (schema.tables.some((t) => t.name === 'sqlite_sequence') && !only) {
      await w.write('DELETE FROM sqlite_sequence;\n');
      for (const r of all('SELECT name, seq FROM sqlite_sequence')) {
        await w.write(`INSERT INTO sqlite_sequence (name, seq) VALUES (${sqlLiteral(r.name)}, ${sqlLiteral(r.seq)});\n`);
      }
    }
    for (const o of schema.objects) {
      if (!o.sql || o.type === 'table') continue;
      if (!want(o.tbl_name) && !want(o.name)) continue;
      if (isShadow(o.tbl_name)) continue;
      await w.write(`${o.sql};\n`);
    }
    await w.write('COMMIT;\n');
  } finally {
    await w.close();
  }
  return { path, tables: n };
}

// ── CSV import ──────────────────────────────────────────────────────────────

function parseCsv(text: string, delim: string, maxRows = Infinity): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let field = '';
  let i = 0;
  let quoted = false;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"' && field === '') { quoted = true; i++; continue; }
    if (c === delim) { row.push(field); field = ''; i++; continue; }
    if (c === '\r' || c === '\n') {
      row.push(field); field = '';
      out.push(row); row = [];
      if (out.length >= maxRows) return out;
      i += c === '\r' && text[i + 1] === '\n' ? 2 : 1;
      continue;
    }
    field += c; i++;
  }
  if (field !== '' || row.length) { row.push(field); out.push(row); }
  return out;
}

function detectDelimiter(text: string): string {
  const line = text.slice(0, 4096).split(/\r?\n/)[0] ?? '';
  let best = ',', bestN = -1;
  for (const d of [',', '\t', ';', '|']) {
    let inQ = false, k = 0;
    for (const ch of line) { if (ch === '"') inQ = !inQ; else if (ch === d && !inQ) k++; }
    if (k > bestN) { best = d; bestN = k; }
  }
  return best;
}

function guessType(values: string[]): string {
  const vs = values.filter((v) => v !== '');
  if (!vs.length) return 'TEXT';
  if (vs.every((v) => /^-?\d{1,18}$/.test(v))) return 'INTEGER';
  if (vs.every((v) => /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(v))) return 'REAL';
  return 'TEXT';
}

async function readText(path: string): Promise<string> {
  const bytes = await tjs.readFile(path);
  let text = new TextDecoder().decode(bytes);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return text;
}

async function csvPreview(path: string, delimiter?: string): Promise<CsvPreview> {
  const text = await readText(path);
  const delim = delimiter || detectDelimiter(text);
  const rowsAll = parseCsv(text, delim);
  const header = rowsAll[0] ?? [];
  const body = rowsAll.slice(1);
  const width = Math.max(header.length, ...body.slice(0, 200).map((r) => r.length));
  const types = Array.from({ length: width }, (_, i) => guessType(body.slice(0, 500).map((r) => r[i] ?? '')));
  return { delimiter: delim, header, rows: body.slice(0, 50), totalRows: body.length, types };
}

async function importCsv(req: CsvImportRequest): Promise<{ rows: number; ms: number }> {
  const d = mustWritable();
  const started = performance.now();
  const text = await readText(req.path);
  const all_ = parseCsv(text, req.delimiter);
  const body = req.header ? all_.slice(1) : all_;
  const picks = req.columns.map((c, i) => (c ? { ...c, i } : null)).filter((c): c is { name: string; type: string; i: number } => !!c);
  if (!picks.length) throw new Error('No columns chosen');
  const go = d.transaction(() => {
    if (req.create) {
      d.exec(`CREATE TABLE ${ident(req.table)} (${picks.map((c) => `${ident(c.name)} ${c.type || ''}`.trim()).join(', ')})`);
    }
    const stmt = d.prepare(`INSERT INTO ${ident(req.table)} (${picks.map((c) => ident(c.name)).join(', ')}) VALUES (${picks.map((_, i) => '$v' + i).join(', ')})`);
    try {
      let n = 0;
      for (const r of body) {
        if (r.length === 1 && r[0] === '' && picks.length > 1) continue; // blank line
        const params: Record<string, unknown> = {};
        picks.forEach((c, i) => {
          const v = r[c.i] ?? '';
          params['$v' + i] = v === '' && req.emptyAsNull ? null : v;
        });
        stmt.run(params);
        n++;
      }
      return n;
    } finally {
      stmt.finalize();
    }
  });
  const n = go();
  return { rows: n, ms: ms(started) };
}

// ── info & maintenance ──────────────────────────────────────────────────────

async function info(): Promise<DbInfo> {
  const d = mustDb();
  const p = (name: string) => scalar(`PRAGMA ${name}`);
  return {
    sqliteVersion: scalar('SELECT sqlite_version()'),
    path: dbPath!,
    size: await fileSize(dbPath!),
    walSize: await fileSize(dbPath + '-wal'),
    pageSize: Number(p('page_size')),
    pageCount: Number(p('page_count')),
    freelistCount: Number(p('freelist_count')),
    journalMode: String(p('journal_mode')),
    encoding: String(p('encoding')),
    userVersion: Number(p('user_version')),
    applicationId: Number(p('application_id')),
    foreignKeys: !!Number(p('foreign_keys')),
    autoVacuum: ['none', 'full', 'incremental'][Number(p('auto_vacuum'))] ?? String(p('auto_vacuum')),
    synchronous: Number(p('synchronous')),
    cacheSize: Number(p('cache_size')),
    compileOptions: all('PRAGMA compile_options').map((r) => r.compile_options),
    inTransaction: d.inTransaction,
  };
}

const PRAGMAS: Record<string, (v: string) => string> = {
  journal_mode: (v) => { if (!/^(delete|truncate|persist|memory|wal|off)$/i.test(v)) throw new Error('bad journal_mode'); return v; },
  foreign_keys: (v) => (v === 'true' || v === '1' || v === 'on' ? 'ON' : 'OFF'),
  user_version: (v) => String(parseInt(v, 10) | 0),
  application_id: (v) => String(parseInt(v, 10) | 0),
  auto_vacuum: (v) => { if (!/^(none|full|incremental|[012])$/i.test(v)) throw new Error('bad auto_vacuum'); return v; },
  synchronous: (v) => { if (!/^(off|normal|full|extra|[0-3])$/i.test(v)) throw new Error('bad synchronous'); return v; },
  cache_size: (v) => String(parseInt(v, 10) | 0),
};

function errorRows(rows: any[]): { columns: string[]; rows: CellValue[][] } {
  const columns = rows.length ? Object.keys(rows[0]) : [];
  return { columns, rows: rows.map((r) => columns.map((c) => enc(r[c]))) };
}

// ── api ─────────────────────────────────────────────────────────────────────

function closeDb() {
  if (db) { try { db.close(); } catch { /* already closed */ } }
  db = null; dbPath = null; readOnly = false;
}

export const api: Record<string, TinyApiHandler> = {
  open: async ({ path, readOnly: ro = false }: { path: string; readOnly?: boolean }) => {
    const st = await tjs.stat(path); // throws if missing
    if (!st.isFile) throw new Error('Not a file: ' + path);
    const next = ro ? new Database(path, { create: false, readOnly: true }) : new Database(path, { create: false, readOnly: false });
    try {
      // a file that isn't SQLite opens fine and fails on first read — fail now
      next.prepare('SELECT count(*) FROM sqlite_master').all();
    } catch (e) {
      try { next.close(); } catch { /* ignore */ }
      throw new Error('Not a SQLite database (' + errText(e) + ')');
    }
    closeDb();
    db = next; dbPath = path; readOnly = ro;
    return state();
  },

  create: async ({ path }: { path: string }) => {
    try { await tjs.stat(path); await tjs.remove(path); } catch { /* new file */ }
    const next = new Database(path);
    next.exec('PRAGMA user_version = 0'); // touch, so the file exists with a header
    closeDb();
    db = next; dbPath = path; readOnly = false;
    return state();
  },

  /** Build the sample database in the app's data folder (fresh each time) and open it. */
  createSample: async (_p: unknown, app: any) => {
    const dir = (await app.paths()).data;
    const path = dir + '/SQLittle Sample.db';
    try { await tjs.remove(path); } catch { /* first time */ }
    const next = new Database(path);
    try {
      next.exec(SAMPLE_SQL);
    } catch (e) {
      next.close();
      throw e;
    }
    closeDb();
    db = next; dbPath = path; readOnly = false;
    return state();
  },

  current: async () => state(),

  // ── windows ──
  /** The page reports focus, so menu clicks and drops find the right window. */
  focused: async (_p: unknown, _app: unknown, meta: TinyApiMeta) => { lastWindow = meta.window; return true; },
  lastWindow: async () => lastWindow,
  /** Settings changed in one window: the others reload them. */
  prefsChanged: async (_p: unknown, app: any, meta: TinyApiMeta) => {
    const open: string[] = await app.windows().catch(() => []);
    for (const w of open) if (w !== meta.window) app.window(w).push('sl-prefs', {});
    return true;
  },
  /** Which other window has this database open, if any. */
  owner: async ({ path }: { path: string }, _app: unknown, meta: TinyApiMeta) => {
    for (const [win, c] of conns) if (win !== meta.window && c.path === path) return win;
    return null;
  },
  /** Leave a database for a window that is about to open. */
  setPending: async ({ window, path, readOnly: ro = false }: { window: string; path: string; readOnly?: boolean }) => {
    pending.set(window, { path, readOnly: ro });
    return true;
  },
  /** A new window asks what it was opened for. */
  claimPending: async (_p: unknown, _app: unknown, meta: TinyApiMeta) => {
    const p = pending.get(meta.window) ?? null;
    pending.delete(meta.window);
    return p;
  },
  state: async () => state(),
  schema: async () => readSchema(),
  close: async () => { closeDb(); return true; },

  /** Row counts for every table and view, done separately because they can be slow. */
  counts: async () => {
    const out: Record<string, number | null> = {};
    for (const t of readSchema().tables) {
      try { out[t.name] = Number(scalar(`SELECT count(*) FROM ${ident(t.name)}`)); } catch { out[t.name] = null; }
    }
    return out;
  },

  rows: async (req: RowsRequest) => rows(req),

  /** One cell, whole: the grid only ever got a preview of long text and blobs. */
  cell: async ({ table, key, column }: { table: string; key: RowKey; column: string }) => {
    const t = tableInfo(table);
    const params: Record<string, unknown> = {};
    const r = all(`SELECT ${big(ident(column))} AS v FROM ${ident(t.name)} WHERE ${keyWhere(key, params, t)}`, params)[0];
    if (!r) throw new Error('Row not found — it may have been changed or deleted');
    if (typeof r.v === 'string' && r.v.startsWith(BIG)) return { kind: 'number', value: enc(r.v) };
    const v = r.v;
    if (v instanceof Uint8Array) return { kind: 'blob', b64: toB64(v), len: v.byteLength, mime: sniff(v) };
    if (v === null || v === undefined) return { kind: 'null' };
    if (typeof v === 'string') return { kind: 'text', text: v };
    return { kind: 'number', value: enc(v) };
  },

  saveCell: async ({ table, key, column, path }: { table: string; key: RowKey; column: string; path: string }) => {
    const t = tableInfo(table);
    const params: Record<string, unknown> = {};
    const r = all(`SELECT ${ident(column)} AS v FROM ${ident(t.name)} WHERE ${keyWhere(key, params, t)}`, params)[0];
    if (!r) throw new Error('Row not found');
    const v = r.v;
    await tjs.writeFile(path, v instanceof Uint8Array ? v : new TextEncoder().encode(v === null ? '' : String(v)));
    return true;
  },

  fileSize: async ({ path }: { path: string }) => fileSize(path),

  /** Write staged grid edits in one transaction: all of them, or none. */
  apply: async ({ table, changes }: { table: string; changes: Change[] }): Promise<ApplyResult> => {
    const d = mustWritable();
    const started = performance.now();
    const t = tableInfo(table);
    if (t.type === 'view') throw new Error('Views are read-only');
    type Resolved = Change & { values: Record<string, WriteValue | Uint8Array> };
    const prepared: Resolved[] = [];
    for (const c of changes) prepared.push({ ...c, values: 'values' in c ? await resolveFiles(c.values) : {} } as Resolved);
    let at = 0;
    const go = d.transaction(() => {
      for (const c of prepared) {
        const params: Record<string, unknown> = {};
        let n = 0;
        const val = (v: WriteValue | Uint8Array) => {
          if (v instanceof Uint8Array) { const k = '$v' + n++; params[k] = v; return k; }
          if (v && typeof v === 'object' && '$sql' in v) return '(' + v.$sql + ')';
          const k = '$v' + n++; params[k] = dec(v as WriteValue);
          return v && typeof v === 'object' && '$int' in v ? `CAST(${k} AS INTEGER)` : k;
        };
        if (c.op === 'update') {
          const sets = Object.entries(c.values).map(([col, v]) => `${ident(col)} = ${val(v)}`);
          if (!sets.length) { at++; continue; }
          run(`UPDATE ${ident(t.name)} SET ${sets.join(', ')} WHERE ${keyWhere(c.key, params, t)}`, params);
        } else if (c.op === 'insert') {
          const cols = Object.keys(c.values);
          run(cols.length
            ? `INSERT INTO ${ident(t.name)} (${cols.map(ident).join(', ')}) VALUES (${cols.map((k) => val(c.values[k])).join(', ')})`
            : `INSERT INTO ${ident(t.name)} DEFAULT VALUES`, params);
        } else {
          run(`DELETE FROM ${ident(t.name)} WHERE ${keyWhere(c.key, params, t)}`, params);
        }
        at++;
      }
    });
    try {
      go();
    } catch (e) {
      const c = changes[at];
      throw new Error(`Change ${at + 1} of ${changes.length} (${c?.op ?? '?'}) failed, nothing was saved: ${errText(e)}`);
    }
    return { applied: changes.length, ms: ms(started) };
  },

  query: async ({ statements, limit = 1000 }: { statements: string[]; limit?: number }) =>
    runQuery(statements, Math.max(1, Math.min(limit, 100000))),

  queryPage: async ({ sql, offset, limit = 1000 }: { sql: string; offset: number; limit?: number }) => {
    const r = selectViaView(sql, offset, limit);
    if (!r) throw new Error('This statement cannot be paged');
    return r;
  },

  /** A whole script, e.g. a table rebuild: in one savepoint, optionally with foreign keys off. */
  script: async ({ sql, foreignKeysOff = false }: { sql: string; foreignKeysOff?: boolean }) => {
    const d = mustWritable();
    const fkWas = !!Number(scalar('PRAGMA foreign_keys'));
    if (foreignKeysOff && fkWas) d.exec('PRAGMA foreign_keys = OFF'); // a no-op inside a transaction, so first
    try {
      d.exec('SAVEPOINT sqlittle_script');
      try {
        d.exec(sql);
        if (foreignKeysOff) {
          const bad = all('PRAGMA foreign_key_check');
          if (bad.length && fkWas) throw new Error(`Foreign key check failed (${bad.length} row${bad.length > 1 ? 's' : ''}, first in ${bad[0].table})`);
        }
        d.exec('RELEASE sqlittle_script');
      } catch (e) {
        try { d.exec('ROLLBACK TO sqlittle_script'); d.exec('RELEASE sqlittle_script'); } catch { /* ignore */ }
        throw new Error(errText(e));
      }
    } finally {
      if (foreignKeysOff && fkWas) d.exec('PRAGMA foreign_keys = ON');
    }
    return state();
  },

  explain: async ({ sql }: { sql: string }) => {
    const raw = all('EXPLAIN QUERY PLAN ' + trimStatement(sql));
    return raw.map((r) => ({ id: Number(r.id), parent: Number(r.parent), detail: String(r.detail) }));
  },

  info: async () => info(),

  setPragma: async ({ name, value }: { name: string; value: string }) => {
    const check = PRAGMAS[name];
    if (!check) throw new Error('Not an editable pragma: ' + name);
    mustWritable().exec(`PRAGMA ${name} = ${check(String(value))}`);
    return info();
  },

  maintenance: async ({ op, path }: { op: string; path?: string }) => {
    const started = performance.now();
    switch (op) {
      case 'integrity_check': case 'quick_check': {
        const r = all(`PRAGMA ${op}`);
        return { ok: r.length === 1 && r[0][Object.keys(r[0])[0]] === 'ok', ...errorRows(r), ms: ms(started) };
      }
      case 'foreign_key_check': {
        const r = all('PRAGMA foreign_key_check');
        return { ok: r.length === 0, ...errorRows(r), ms: ms(started) };
      }
      case 'vacuum': mustWritable().exec('VACUUM'); break;
      case 'analyze': mustWritable().exec('ANALYZE'); break;
      case 'optimize': mustWritable().exec('PRAGMA optimize'); break;
      case 'reindex': mustWritable().exec('REINDEX'); break;
      case 'checkpoint': mustDb().exec('PRAGMA wal_checkpoint(TRUNCATE)'); break;
      case 'vacuum_into': {
        if (!path) throw new Error('No path');
        try { await tjs.stat(path); await tjs.remove(path); } catch { /* new file */ }
        mustDb().exec(`VACUUM INTO ${lit(path)}`);
        break;
      }
      default: throw new Error('Unknown operation: ' + op);
    }
    return { ok: true, ms: ms(started), size: await fileSize(dbPath!) };
  },

  export: async (req: ExportRequest) => exportData(req),
  dump: async ({ path, tables }: { path: string; tables?: string[] }) => dump(path, tables),

  csvPreview: async ({ path, delimiter }: { path: string; delimiter?: string }) => csvPreview(path, delimiter),
  importCsv: async (req: CsvImportRequest) => importCsv(req),

  /** Run a .sql file: in one savepoint unless it manages its own transaction. */
  importSql: async ({ path }: { path: string }) => {
    const d = mustWritable();
    const started = performance.now();
    const text = await readText(path);
    if (/^\s*BEGIN\b/im.test(text)) {
      d.exec(text);
    } else {
      d.exec('SAVEPOINT sqlittle_import');
      try { d.exec(text); d.exec('RELEASE sqlittle_import'); } catch (e) {
        try { d.exec('ROLLBACK TO sqlittle_import'); d.exec('RELEASE sqlittle_import'); } catch { /* ignore */ }
        throw new Error(errText(e));
      }
    }
    return { ms: ms(started) };
  },

  readTextFile: async ({ path }: { path: string }) => readText(path),
  writeTextFile: async ({ path, text }: { path: string; text: string }) => { await tjs.writeFile(path, text); return true; },

  /** Commit/rollback a transaction the SQL editor left open. */
  endTransaction: async ({ commit }: { commit: boolean }) => {
    const d = mustDb();
    if (d.inTransaction) d.exec(commit ? 'COMMIT' : 'ROLLBACK');
    return d.inTransaction;
  },

  exists: async ({ path }: { path: string }) => { try { await tjs.stat(path); return true; } catch { return false; } },
};

// Every call goes through serial(), as the window that made it.
for (const [name, h] of Object.entries(api)) {
  api[name] = (params, app, meta) => serial(meta?.window ?? 'main', () => h(params, app, meta));
}

// ── screenshot tour (scripts/screenshots.sh) ───────────────────────────────
// With SQLITTLE_TOUR set to a folder, the page builds the sample and steps
// through the app (src/lib/tour.ts), on an in-memory store so your recents
// and settings are left alone. For each picture it calls tour.shot: this
// writes shot.json and waits for the script to capture the window and answer
// with done-<seq>. Added after the serial() wrapping: a shot waits seconds.
const TOUR_DIR: string | null = (tjs.env as Record<string, string | undefined>).SQLITTLE_TOUR || null;
let tourSeq = 0;
const tourWait = (ms: number) => new Promise((r) => setTimeout(r, ms));
Object.assign(api, {
  'tour.dir': async (_p: unknown, _app: unknown, meta: TinyApiMeta) => (meta?.window === 'main' || !meta?.window ? TOUR_DIR : null),
  'tour.shot': async ({ name }: { name: string }) => {
    if (!TOUR_DIR) throw new Error('Not on a tour.');
    const seq = ++tourSeq;
    await tjs.writeFile(`${TOUR_DIR}/shot.json`, JSON.stringify({ seq, name: String(name) }));
    for (let i = 0; i < 300; i++) {
      try { await tjs.stat(`${TOUR_DIR}/done-${seq}`); return true; } catch { await tourWait(100); }
    }
    throw new Error(`No capture for ${name}.`);
  },
  'tour.done': async () => {
    if (TOUR_DIR) await tjs.writeFile(`${TOUR_DIR}/finished`, '');
    return true;
  },
} satisfies Record<string, TinyApiHandler>);

export function init(app: TinyApp) {
  void app;
}

/** A menu click reaches every window, so the backend hands it to the focused one. */
export async function onMenu(id: string, app: any) {
  if (id === 'check-updates') return checkForUpdates(app);
  const open: string[] = await app.windows().catch(() => ['main']);
  app.window(open.includes(lastWindow) ? lastWindow : 'main').push('sl-menu', { id });
}

export function onWindowClosed(id: string) {
  pending.delete(id);
  if (lastWindow === id) lastWindow = 'main';
  void serial(id, () => closeDb());
}

// ── self-update (uniform across the examples) ──────────────────────────────
// The runtime does the real work (sha256 + signature verified, swap +
// relaunch). "Check for Updates…" runs this; the daily background check
// just taps you on the shoulder via a notification.
async function checkForUpdates(app: any) {
  try {
    const r = await app.update.check();
    if (r && r.available) {
      app.notify('Updating…', 'v' + r.latest + ' is downloading — the app will relaunch.');
      await app.update.install();
    } else {
      app.notify("You're up to date", 'v' + ((r && r.current) || '') + ' is the latest.');
    }
  } catch (e: any) {
    app.notify('Update check failed', String((e && e.message) || e));
  }
}

export function onUpdateAvailable(info: any, app: any) {
  app.notify('Update available', 'v' + info.latest + ' is ready — use "Check for Updates…" to install.');
}
