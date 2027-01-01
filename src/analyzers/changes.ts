import type { Finding, Reader } from '../core/types.js'
import { previousSource, reviewExports, surface } from './contracts.js'
import type { parseSource } from './syntax.js'

type Parsed = ReturnType<typeof parseSource>

function changedComplexity(path: string, parsed: Parsed, old: Parsed | undefined, limit: number) {
  const findings: Finding[] = []
  const prior = new Set(old?.functions.map((f) => f.hash))
  for (const fn of parsed.functions) {
    if (fn.score <= limit || prior.has(fn.hash)) continue
    findings.push({
      path,
      line: fn.line,
      rule: 'complexity.function',
      severity: 'warning',
      confidence: 'potential',
      evidence: `Changed ${fn.name} has a branch score of ${fn.score} (configured limit ${limit}).`,
      explanation: 'Many execution paths can make a function harder to test and maintain.',
      suggestion: 'Review edge cases and consider simplifying branches while preserving behavior.',
    })
  }
  return findings
}

export function reviewSource(
  path: string,
  parsed: Parsed | undefined,
  previous: Reader,
  limit: number,
) {
  const old = previousSource(path, previous, true)
  const findings: Finding[] = old ? reviewExports(path, old.source, parsed?.source) : []
  if (!parsed) return findings
  if (old) {
    const churn = replacement(old.source.text, parsed.source.text)
    if (churn) {
      const names = [...surface(old.source).keys()]
      findings.push({
        path,
        rule: 'review.rewrite',
        severity: 'warning',
        confidence: 'potential',
        evidence:
          churn +
          (names.length
            ? ' Previous exports — ' +
              names.slice(0, 10).join(', ') +
              (names.length > 10 ? ' …' : '')
            : ''),
        explanation:
          'Much of the previous implementation was replaced. Size alone cannot establish whether that was necessary.',
        suggestion:
          'Compare the change with the task and verify the previous contracts with regression tests.',
      })
    }
  }
  if (old && /(^|\/)(__tests__|tests?|specs?)\/|\.(spec|test)\.[cm]?[jt]sx?$/i.test(path)) {
    const a = old.tests,
      b = parsed.tests
    if (a.cases > b.cases || a.assertions > b.assertions || a.restricted < b.restricted)
      findings.push({
        path,
        rule: 'review.weakened-test',
        severity: 'warning',
        confidence: 'potential',
        evidence: `Test calls ${a.cases} → ${b.cases}, assertions ${a.assertions} → ${b.assertions}, skipped, focused or pending calls ${a.restricted} → ${b.restricted}.`,
        explanation: 'Fewer checks or filtered test cases can hide regressions.',
        suggestion: 'Compare the scenarios with their replacements and run the affected suite.',
      })
  }
  if (limit) findings.push(...changedComplexity(path, parsed, old, limit))
  return findings
}

// Ignore formatting, common comment lines, delimiters and moved blocks.
function replacement(before: string, after: string) {
  const lines = (s: string) =>
    s
      .split('\n')
      .map((line) => line.trim().replace(/\s+/g, ' ').replace(/;$/, ''))
      .filter((line) => /[\p{L}\p{N}_$]/u.test(line) && !/^(?:\/\/|\/\*|\*)/.test(line))
  const old = lines(before),
    next = lines(after)
  const counts = new Map<string, number>()
  for (const line of old) counts.set(line, (counts.get(line) ?? 0) + 1)
  let same = 0
  for (const line of next) {
    const n = counts.get(line) ?? 0
    if (n > 0) {
      same++
      counts.set(line, n - 1)
    }
  }
  const removed = old.length - same,
    added = next.length - same
  if (removed >= 12 && added >= 12 && removed >= 0.6 * old.length && added >= 0.6 * next.length)
    return `${removed}/${old.length} prior and ${added}/${next.length} current normalized lines unmatched.`
}
