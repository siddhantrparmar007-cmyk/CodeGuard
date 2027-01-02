import { matchesGlob } from '../core/glob.js'
import type { Config } from '../config/index.js'
import type { Finding } from '../core/types.js'

export function scopeFindings(changed: ReadonlySet<string>, config: Config, scope?: string[]) {
  const findings: Finding[] = []
  for (const path of changed) {
    if (scope && !scope.some((glob) => matchesGlob(path, glob)))
      findings.push({
        path,
        rule: 'review.out-of-scope',
        severity: 'warning',
        confidence: 'potential',
        evidence: 'Changed outside the requested scope — ' + scope.join(', '),
        explanation: 'This path was outside the declared task. A move affects both locations.',
        suggestion: 'Check the requirement and justify the extra edit or separate it.',
      })
    const layers = config.architecture.layers.filter(
      (l) => l.protected && l.patterns.some((glob) => matchesGlob(path, glob)),
    )
    if (layers.length)
      findings.push({
        path,
        rule: 'review.protected-module',
        severity: 'warning',
        confidence: 'potential',
        evidence:
          'Protected module change — ' +
          layers.map((l) => l.name + (l.owner ? ' (' + l.owner + ')' : '')).join(', '),
        explanation: 'The policy marks this module for extra review.',
        suggestion: 'Ask the module owner to review the diff and verify its consumers.',
      })
  }
  return findings
}
