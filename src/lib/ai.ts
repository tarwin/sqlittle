// SQL from a sentence, with Apple's on-device model (tiny.macos.ai — macOS 26
// with Apple Intelligence on). Nothing leaves the computer. The model is small
// (a few billion parameters, a short context), so the prompt carries a compact
// schema, and every answer is checked by SQLite before it reaches the editor:
// EXPLAIN QUERY PLAN compiles the statement without running it, and on an
// error the model gets one more try with SQLite's message.
import { reactive } from 'vue'
import type { TableInfo } from '../shared/types'
import { api, errText } from './api'
import { schema } from './store'

export const ai = reactive({
  /** 'available' | 'unavailable' (Apple Intelligence off / downloading) | 'unsupported' */
  status: 'unsupported' as TinyAiAvailability,
})

export async function checkAi() {
  try {
    ai.status = tiny.system.isMacOS() ? await tiny.macos.ai.availability() : 'unsupported'
  } catch {
    ai.status = 'unsupported'
  }
  return ai.status
}

/** Roughly how much schema fits beside the request in the model's context. */
const SCHEMA_BUDGET = 6000

function describe(t: TableInfo, withTypes: boolean): string {
  const fk = new Map<string, string>()
  for (const f of t.fks) f.from.forEach((c, i) => fk.set(c, `${f.table}.${f.to[i] ?? 'rowid'}`))
  const cols = t.columns.filter((c) => c.hidden !== 1).map((c) => {
    let s = c.name
    if (withTypes && c.type) s += ' ' + c.type
    if (c.pk) s += ' PK'
    if (fk.has(c.name)) s += ' -> ' + fk.get(c.name)
    return s
  })
  return `${t.type === 'view' ? 'view ' : ''}${t.name}(${cols.join(', ')})`
}

/** The schema as one line per table, the tables the request names first, cut to fit. */
function schemaText(request: string): string {
  const words = request.toLowerCase()
  const tables = [...schema.value.tables].sort((a, b) => {
    const ma = words.includes(a.name.toLowerCase().replace(/s$/, '')) ? 0 : 1
    const mb = words.includes(b.name.toLowerCase().replace(/s$/, '')) ? 0 : 1
    return ma - mb
  })
  for (const withTypes of [true, false]) {
    const lines = tables.map((t) => describe(t, withTypes))
    if (lines.join('\n').length <= SCHEMA_BUDGET) return lines.join('\n')
    if (!withTypes) {
      const out: string[] = []
      let n = 0
      for (const l of lines) {
        if (n + l.length > SCHEMA_BUDGET) break
        out.push(l); n += l.length + 1
      }
      return out.join('\n') + `\n(and ${lines.length - out.length} more tables not shown)`
    }
  }
  return ''
}

const INSTRUCTIONS = [
  'You write SQL for SQLite.',
  'Reply with exactly one SQL statement inside a ```sql code block, and nothing else.',
  'Use only the tables and columns in the schema you are given; never invent names.',
  'SQLite dialect: date(), datetime() and strftime() for dates, || to join strings, LIMIT instead of TOP, no ILIKE (LIKE is case-insensitive).',
  'Prefer explicit JOINs on the foreign keys shown as "-> table.column".',
].join(' ')

/** The SQL in a reply: the first ```sql block, else the whole text, trimmed. */
export function extractSql(reply: string): string {
  const m = reply.match(/```(?:sql|sqlite)?\s*\n?([\s\S]*?)```/i)
  let sql = (m ? m[1] : reply).trim()
  if (!m) sql = sql.replace(/^(here('| i)s|sure)[^\n]*\n/i, '').trim()
  return sql.replace(/;?\s*$/, ';')
}

export interface AiResult {
  sql: string
  /** SQLite's complaint if even the retry didn't compile */
  error?: string
}

/**
 * Ask for SQL, check it, and retry once with SQLite's error if it doesn't
 * compile. Keeps whichever answer got further.
 */
async function sqlFrom(ask: string): Promise<AiResult> {
  let sql = extractSql(await tiny.macos.ai.generate(ask, { instructions: INSTRUCTIONS }))
  let error = await check(sql)
  if (error) {
    const again = `${ask}\n\nYou answered:\n${sql}\n\nSQLite rejected it with: ${error}\nFix it.`
    const second = extractSql(await tiny.macos.ai.generate(again, { instructions: INSTRUCTIONS }))
    const error2 = await check(second)
    if (!error2 || error2 !== error) { sql = second; error = error2 }
  }
  return error ? { sql, error } : { sql }
}

const schemaHead = (hint: string) => `Database schema (table(columns)):\n${schemaText(hint)}\n\n`

/**
 * A statement for `request`. With `current`, the request is a change to that
 * SQL instead. Never runs anything: the statement is only compiled.
 */
export async function generateSql(request: string, current?: string): Promise<AiResult> {
  const head = schemaHead(request + ' ' + (current ?? ''))
  return sqlFrom(current
    ? `${head}Current SQL:\n${current}\n\nRewrite the current SQL to do this: ${request}`
    : `${head}Write a query that does this: ${request}`)
}

/** A corrected version of `sql`, given the error it hit. */
export async function fixSql(sql: string, error: string): Promise<AiResult> {
  return sqlFrom(`${schemaHead(sql)}This SQL fails:\n${sql}\n\nSQLite's error: ${error}\n\nWrite the corrected statement. Keep what it is meant to do.`)
}

/** Plain-English account of what `sql` does. */
export async function explainSql(sql: string): Promise<string> {
  return (await tiny.macos.ai.generate(`${schemaHead(sql)}SQL:\n${sql}\n\nExplain what this SQL does.`, {
    instructions: [
      'You explain SQLite SQL to someone who knows their data but not much SQL.',
      'Answer in plain English: one short sentence saying what the statement does overall, then up to five short bullet points (lines starting with "- ") on how: which tables, how they are joined, filters, grouping, ordering.',
      'Say plainly if it changes or deletes data, and warn if an UPDATE or DELETE has no WHERE clause.',
      'No code blocks, no headings.',
    ].join(' '),
  })).trim()
}

/** The error SQLite gives compiling `sql`, or null if it compiles. */
export async function compileError(sql: string): Promise<string | null> {
  return check(sql)
}

/** null when SQLite compiles the statement, else its message. */
async function check(sql: string): Promise<string | null> {
  if (!sql.trim()) return 'empty answer'
  try {
    await api.explain(sql)
    return null
  } catch (e) {
    return errText(e)
  }
}
