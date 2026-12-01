// Completions the SQL editor offers beyond keywords and the schema: SQLite's
// built-in functions (with a signature and a line of help) and PRAGMAs.
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete'
import { snippetCompletion } from '@codemirror/autocomplete'

type Fn = [name: string, args: string, info: string]

const FUNCTIONS: Fn[] = [
  // core
  ['abs', 'X', 'absolute value'], ['char', 'X1, X2, …', 'string from unicode code points'],
  ['coalesce', 'X, Y, …', 'first non-NULL argument'], ['concat', 'X, …', 'concatenate, NULLs as empty'],
  ['concat_ws', 'SEP, X, …', 'concatenate with a separator'], ['format', 'FORMAT, …', 'printf-style formatting'],
  ['glob', 'PATTERN, X', 'Unix glob match'], ['hex', 'X', 'upper-case hex of a blob/value'],
  ['ifnull', 'X, Y', 'X, or Y when X is NULL'], ['iif', 'COND, X, Y', 'X if COND is true, else Y'],
  ['instr', 'X, Y', 'position of Y in X (1-based), 0 if absent'], ['last_insert_rowid', '', 'rowid of the last INSERT'],
  ['length', 'X', 'characters in text, bytes in a blob'], ['like', 'PATTERN, X', 'LIKE match'],
  ['likelihood', 'X, P', 'planner hint: X is true with probability P'], ['lower', 'X', 'lower-case'],
  ['ltrim', 'X, Y', 'trim characters from the left'], ['max', 'X, Y, …', 'largest argument (or aggregate)'],
  ['min', 'X, Y, …', 'smallest argument (or aggregate)'], ['nullif', 'X, Y', 'NULL if X = Y, else X'],
  ['octet_length', 'X', 'bytes in the text encoding of X'], ['printf', 'FORMAT, …', 'alias of format()'],
  ['quote', 'X', 'X as an SQL literal'], ['random', '', 'random 64-bit integer'],
  ['randomblob', 'N', 'N random bytes'], ['replace', 'X, Y, Z', 'replace every Y in X with Z'],
  ['round', 'X, N', 'round to N decimal places'], ['rtrim', 'X, Y', 'trim characters from the right'],
  ['sign', 'X', '-1, 0 or +1'], ['soundex', 'X', 'soundex encoding'], ['substr', 'X, START, LEN', 'substring (1-based)'],
  ['substring', 'X, START, LEN', 'alias of substr()'], ['total_changes', '', 'rows changed since the database opened'],
  ['changes', '', 'rows changed by the last statement'], ['trim', 'X, Y', 'trim characters from both ends'],
  ['typeof', 'X', "storage class: 'null', 'integer', 'real', 'text' or 'blob'"], ['unhex', 'X, Y', 'blob from hex text'],
  ['unicode', 'X', 'code point of the first character'], ['upper', 'X', 'upper-case'], ['zeroblob', 'N', 'blob of N zero bytes'],
  ['sqlite_version', '', 'SQLite library version'], ['cast', 'X AS TYPE', 'convert to a type'],
  // aggregate
  ['avg', 'X', 'average of non-NULL values'], ['count', 'X', 'number of non-NULL values; count(*) counts rows'],
  ['group_concat', 'X, SEP', 'values joined by SEP'], ['string_agg', 'X, SEP', 'values joined by SEP'],
  ['sum', 'X', 'sum (NULL when no rows)'], ['total', 'X', 'sum as a float (0.0 when no rows)'],
  // date & time
  ['date', "TIME, MODIFIER, …", "YYYY-MM-DD — date('now'), date(col, '+1 day')"],
  ['time', 'TIME, MODIFIER, …', 'HH:MM:SS'], ['datetime', 'TIME, MODIFIER, …', 'YYYY-MM-DD HH:MM:SS'],
  ['julianday', 'TIME, MODIFIER, …', 'Julian day number'], ['unixepoch', 'TIME, MODIFIER, …', 'seconds since 1970'],
  ['strftime', "FORMAT, TIME, MODIFIER, …", "formatted date — strftime('%Y-%m', col)"],
  ['timediff', 'TIME1, TIME2', 'difference as ±YYYY-MM-DD HH:MM:SS.SSS'],
  // json
  ['json', 'X', 'minified, validated JSON'], ['json_array', 'X, …', 'JSON array of the arguments'],
  ['json_array_length', 'JSON, PATH', 'elements in a JSON array'], ['json_extract', 'JSON, PATH, …', "value at a path — json_extract(doc, '$.a.b')"],
  ['json_insert', 'JSON, PATH, VALUE, …', 'insert without overwriting'], ['json_object', 'LABEL, VALUE, …', 'JSON object from pairs'],
  ['json_patch', 'TARGET, PATCH', 'RFC 7396 merge patch'], ['json_remove', 'JSON, PATH, …', 'remove paths'],
  ['json_replace', 'JSON, PATH, VALUE, …', 'overwrite existing paths'], ['json_set', 'JSON, PATH, VALUE, …', 'insert or overwrite'],
  ['json_type', 'JSON, PATH', 'type of the value at a path'], ['json_valid', 'X', '1 if X is well-formed JSON'],
  ['json_quote', 'X', 'X as a JSON value'], ['json_group_array', 'X', 'aggregate into a JSON array'],
  ['json_group_object', 'NAME, VALUE', 'aggregate into a JSON object'], ['json_each', 'JSON, PATH', 'table: one row per element'],
  ['json_tree', 'JSON, PATH', 'table: one row per element, recursively'], ['jsonb', 'X', 'binary JSON'],
  ['json_pretty', 'JSON, INDENT', 'indented JSON'],
  // math
  ['acos', 'X', ''], ['asin', 'X', ''], ['atan', 'X', ''], ['atan2', 'Y, X', ''], ['ceil', 'X', 'round up'],
  ['cos', 'X', ''], ['degrees', 'X', 'radians → degrees'], ['exp', 'X', 'e^X'], ['floor', 'X', 'round down'],
  ['ln', 'X', 'natural log'], ['log', 'B, X', 'log base B (or base 10 with one argument)'], ['log10', 'X', ''], ['log2', 'X', ''],
  ['mod', 'X, Y', 'remainder'], ['pi', '', 'π'], ['pow', 'X, Y', 'X^Y'], ['power', 'X, Y', 'X^Y'], ['radians', 'X', 'degrees → radians'],
  ['sin', 'X', ''], ['sqrt', 'X', 'square root'], ['tan', 'X', ''], ['trunc', 'X', 'toward zero'],
  // window
  ['row_number', '', 'window: row number in the partition'], ['rank', '', 'window: rank with gaps'],
  ['dense_rank', '', 'window: rank without gaps'], ['percent_rank', '', 'window'], ['cume_dist', '', 'window'],
  ['ntile', 'N', 'window: bucket number 1…N'], ['lag', 'EXPR, OFFSET, DEFAULT', 'window: value from an earlier row'],
  ['lead', 'EXPR, OFFSET, DEFAULT', 'window: value from a later row'], ['first_value', 'EXPR', 'window'],
  ['last_value', 'EXPR', 'window'], ['nth_value', 'EXPR, N', 'window'],
]

const PRAGMAS = [
  'analysis_limit', 'application_id', 'auto_vacuum', 'automatic_index', 'busy_timeout', 'cache_size', 'cache_spill',
  'case_sensitive_like', 'cell_size_check', 'checkpoint_fullfsync', 'collation_list', 'compile_options', 'data_version',
  'database_list', 'defer_foreign_keys', 'encoding', 'foreign_key_check', 'foreign_key_list', 'foreign_keys',
  'freelist_count', 'fullfsync', 'function_list', 'hard_heap_limit', 'ignore_check_constraints', 'incremental_vacuum',
  'index_info', 'index_list', 'index_xinfo', 'integrity_check', 'journal_mode', 'journal_size_limit', 'legacy_alter_table',
  'locking_mode', 'max_page_count', 'mmap_size', 'module_list', 'optimize', 'page_count', 'page_size', 'pragma_list',
  'query_only', 'quick_check', 'read_uncommitted', 'recursive_triggers', 'reverse_unordered_selects', 'schema_version',
  'secure_delete', 'shrink_memory', 'soft_heap_limit', 'synchronous', 'table_info', 'table_list', 'table_xinfo',
  'temp_store', 'threads', 'trusted_schema', 'user_version', 'wal_autocheckpoint', 'wal_checkpoint',
]

const fnCompletions: Completion[] = FUNCTIONS.map(([name, args, info]) => {
  // placeholders for the named arguments; "…" (more of the same) gets none
  const params = args.split(',').map((a) => a.trim()).filter((a) => a && !a.includes('…'))
  const tmpl = name === 'cast' ? 'cast(${X} AS ${TYPE})' : `${name}(${params.map((p) => '${' + p.replace(/\W/g, '') + '}').join(', ')})`
  return snippetCompletion(tmpl, { label: name, type: 'function', detail: `(${args})`, info: info || undefined, boost: -1 })
})

const pragmaCompletions: Completion[] = PRAGMAS.map((p) => ({ label: p, type: 'property', detail: 'pragma' }))

export function sqliteExtras(ctx: CompletionContext): CompletionResult | null {
  const before = ctx.state.sliceDoc(Math.max(0, ctx.pos - 40), ctx.pos)
  const pragma = /\bpragma\s+(\w*)$/i.exec(before)
  if (pragma) return { from: ctx.pos - pragma[1].length, options: pragmaCompletions, validFor: /^\w*$/ }
  const word = ctx.matchBefore(/\w+/)
  if (!word || (word.from === word.to && !ctx.explicit)) return null
  // not after a dot: that's a column of a table, the schema source's job
  if (ctx.state.sliceDoc(word.from - 1, word.from) === '.') return null
  return { from: word.from, options: fnCompletions, validFor: /^\w*$/ }
}

export const SQL_TYPES = ['INTEGER', 'TEXT', 'REAL', 'BLOB', 'NUMERIC', 'BOOLEAN', 'DATE', 'DATETIME', 'VARCHAR(255)', 'JSON', 'ANY']
