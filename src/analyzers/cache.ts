import { createHash } from 'node:crypto'
import { parseSource } from './syntax.js'

type Syntax = Pick<
  ReturnType<typeof parseSource>,
  'references' | 'declarations' | 'bodies' | 'errorLine'
>
interface Entry {
  key: string
  cost: number
  syntax: Syntax
}

// Optional and process-local. Retain only JS/TS summaries, never compiler trees,
// resolved targets, policy decisions or findings from an earlier snapshot.
export function createAnalysisCache() {
  const entries = new Map<string, Entry>()
  const budget = 16 * 1024 * 1024
  let total = 0
  return {
    hits: 0,
    misses: 0,
    get size() {
      return entries.size
    },
    parse(path: string, text: string, duplication: boolean): Syntax {
      const key = Number(duplication) + createHash('sha256').update(text, 'utf16le').digest('hex')
      const existing = entries.get(path)
      if (existing) {
        entries.delete(path)
        if (existing.key === key) {
          this.hits++
          entries.set(path, existing)
          return existing.syntax
        }
        total -= existing.cost
      }
      this.misses++
      const { references, declarations, bodies, errorLine } = parseSource(path, text, duplication)
      const syntax = { references, declarations, bodies, errorLine }
      // Bound both entry count and the approximate cost of source-backed strings and records.
      const cost =
        2 * (path.length + text.length) +
        256 * (references.length + declarations.length + bodies.length)
      if (cost > budget) return syntax
      while (entries.size >= 4096 || total + cost > budget) {
        const oldest = entries.entries().next().value
        if (!oldest) break
        total -= oldest[1].cost
        entries.delete(oldest[0])
      }
      total += cost
      entries.set(path, { key, cost, syntax })
      return syntax
    },
  }
}
