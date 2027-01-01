import type { Config } from '../config/index.js'
import type { Change, Check, Finding } from '../core/types.js'

const weights = { error: 3, warning: 2, info: 1 }
export function exitCode(findings: Finding[], checks: Check[], threshold: Finding['severity']) {
  if (checks.some((c) => c.status === 'failed' || c.status === 'unavailable')) return 3
  return findings.some((f) => weights[f.severity] >= weights[threshold]) ? 1 : 0
}

export function staticChecks(
  config: Config,
  findings: Finding[],
  initialized: boolean,
  sourceCount: number,
  review: boolean,
): Check[] {
  const entries: [string, boolean, string?][] = [
    ['analysis', true],
    [
      'architecture',
      config.checks.boundaries,
      config.architecture.layers.some((l) => l.forbidImportsFrom.length)
        ? undefined
        : 'No prohibited imports configured.',
    ],
    ['resolution', config.checks.resolution],
    ['duplication', config.checks.duplication],
    ['unusedExports', config.checks.unusedExports],
    [
      'documentation',
      config.checks.documentation,
      initialized ? undefined : 'Run codeguard init first.',
    ],
  ]
  if (review) entries.push(['review', true])
  return entries.map(([id, enabled, reason]) => {
    if (findings.some((f) => f.rule.startsWith(id + '.'))) return { id, status: 'findings' }
    const noSources = !sourceCount && id !== 'documentation' && id !== 'review'
    const detail = !enabled
      ? 'Disabled by configuration.'
      : (reason ?? (noSources ? 'No matching sources.' : undefined))
    if (detail) return { id, status: 'skipped', detail }
    return { id, status: 'passed' }
  })
}

interface Review {
  mode: string
  changes: Change[]
  affected: string[]
}

export function makeReport(
  config: Config,
  checks: Check[],
  findings: Finding[],
  sourceCount: number,
  review?: Review,
) {
  findings.sort((a, b) => {
    if (a.path !== b.path) return a.path < b.path ? -1 : 1
    return (a.line ?? 0) - (b.line ?? 0) || (a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : 0)
  })
  const summary = {
    sources: sourceCount,
    error: 0,
    warning: 0,
    info: 0,
    skipped: checks.filter((c) => c.status === 'skipped').length,
  }
  for (const finding of findings) summary[finding.severity]++
  return {
    schemaVersion: 1,
    timestamp: new Date().toISOString(),
    command: review ? 'review' : 'check',
    ...review,
    checks,
    findings,
    summary,
    failOn: config.report.failOn,
    exitCode: exitCode(findings, checks, config.report.failOn),
    limitations: [
      'Only supported JS/TS references are analyzed. Bare packages and runtime behavior require separate verification.',
      'Potential findings require human review. Skipped checks provide no assurance.',
      ...(review
        ? [
            'Review uses static analysis only. Affected files are direct importers in the selected snapshot.',
          ]
        : []),
    ],
  }
}

export function formatReport(report: ReturnType<typeof makeReport>) {
  const { summary: s, checks, findings } = report
  const count = (n: number, label: string) => n + ' ' + label + (n === 1 ? '' : 's')
  const lines = [
    `CodeGuard ${report.command} · ${count(s.sources, 'source file')} · ${count(s.error, 'error')}, ${count(s.warning, 'warning')}, ${count(s.info, 'note')}`,
  ]
  if (report.changes) {
    lines.push(`${report.mode} · ${count(report.changes.length, 'changed path')}`)
    for (const c of report.changes)
      lines.push(`  ${c.kind}  ${c.previousPath ? c.previousPath + ' → ' : ''}${c.path}`)
    if (report.affected?.length)
      lines.push('Check direct importers — ' + report.affected.join(', '))
  }
  for (const check of checks)
    lines.push(`${check.status.padEnd(11)} ${check.id}${check.detail ? ' · ' + check.detail : ''}`)
  for (const f of findings)
    lines.push(
      '',
      `${f.path}${f.line ? ':' + f.line : ''}  ${f.rule}  [${f.severity}, ${f.confidence}]`,
      '  ' + f.evidence,
      '  ' + f.explanation,
      '  → ' + f.suggestion,
    )
  return [...lines, '', ...report.limitations]
}
