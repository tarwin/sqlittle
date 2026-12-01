// Splits SQL text into statements, keeping each one's place in the text so
// the editor can run "the statement under the cursor" and underline the one
// that failed. Semicolons inside strings, quoted names, comments and
// CREATE TRIGGER … BEGIN … END bodies don't split.

export interface Statement {
  text: string
  /** Offsets into the source, trimmed of surrounding whitespace. */
  from: number
  to: number
}

export function splitSql(src: string): Statement[] {
  const out: Statement[] = []
  let start = 0
  let i = 0
  const n = src.length
  // trigger bodies: depth counts BEGIN/CASE … END
  let depth = 0
  let words: string[] = []
  let isTrigger = false

  const push = (end: number) => {
    const raw = src.slice(start, end)
    const lead = raw.length - raw.trimStart().length
    const text = raw.trim()
    if (text && !isOnlyComments(text)) out.push({ text, from: start + lead, to: start + lead + text.length })
    start = end + 1
    depth = 0
    words = []
    isTrigger = false
  }

  while (i < n) {
    const c = src[i]
    const d = src[i + 1]
    if (c === '-' && d === '-') {
      const nl = src.indexOf('\n', i)
      i = nl < 0 ? n : nl + 1
      continue
    }
    if (c === '/' && d === '*') {
      const e = src.indexOf('*/', i + 2)
      i = e < 0 ? n : e + 2
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      i++
      while (i < n) {
        if (src[i] === c) {
          if (src[i + 1] === c) { i += 2; continue }
          break
        }
        i++
      }
      i++
      continue
    }
    if (c === '[') {
      const e = src.indexOf(']', i)
      i = e < 0 ? n : e + 1
      continue
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1
      while (j < n && /[A-Za-z0-9_$]/.test(src[j])) j++
      const w = src.slice(i, j).toUpperCase()
      if (words.length < 4) {
        words.push(w)
        if (words[0] === 'CREATE' && (w === 'TRIGGER')) isTrigger = true
      }
      if (isTrigger) {
        if (w === 'BEGIN' || w === 'CASE') depth++
        else if (w === 'END' && depth > 0) depth--
      }
      i = j
      continue
    }
    if (c === ';' && depth === 0) {
      push(i)
      i++
      continue
    }
    i++
  }
  push(n)
  return out
}

function isOnlyComments(s: string): boolean {
  return s.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '').trim() === ''
}

/** The statement containing (or just before) a cursor offset. */
export function statementAt(stmts: Statement[], pos: number): Statement | undefined {
  let best: Statement | undefined
  for (const s of stmts) {
    if (pos >= s.from && pos <= s.to + 1) return s
    if (s.to < pos) best = s
  }
  return best ?? stmts[0]
}
