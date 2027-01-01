import type { Config } from '../config/index.js'
import type { Change, Check, Finding } from '../core/types.js'
import { coverageLabel, type Coverage } from '../core/languages.js'

const weights = { error: 3, warning: 2, info: 1 }
export function exitCode(findings: Finding[], checks: Check[], threshold: Finding['severity']) {
  if (checks.some((c) => c.status === 'failed' || c.status === 'unavailable')) return 3
  return findings.some((f) => weights[f.severity] >= weights[threshold]) ? 1 : 0
}

export function staticChecks(
  config: Config,
  findings: Finding[],
  initialized: boolean,
  languages: Coverage,
  review: boolean,
): Check[] {
  const supportsJs = languages.some((l) => l.name === 'TypeScript' || l.name === 'JavaScript')
  const jsOnly = supportsJs ? undefined : 'Available for JavaScript and TypeScript only.'
  const hasParser = languages.some((l) => l.imports)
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
    [
      'duplication',
      config.checks.duplication,
      languages.some((l) => l.imports && l.name !== 'CSS')
        ? undefined
        : 'No sources with supported functions.',
    ],
    ['unusedExports', config.checks.unusedExports, jsOnly],
    [
      'documentation',
      config.checks.documentation,
      initialized ? undefined : 'Run codeguard init first.',
    ],
  ]
  if (review) entries.push(['review', true])
  return entries.map(([id, enabled, reason]) => {
    if (findings.some((f) => f.rule.startsWith(id + '.'))) return { id, status: 'findings' }
    const noSources =
      !hasParser &&
      id !== 'documentation' &&
      id !== 'review' &&
      !(id === 'architecture' && config.architecture.links.length)
    const detail = !enabled
      ? 'Disabled by configuration.'
      : (reason ?? (noSources ? 'No source files with an import parser.' : undefined))
    if (detail) return { id, status: 'skipped', detail }
    const partial =
      languages.some((l) => !l.imports) && (id === 'architecture' || id === 'resolution')
    return {
      id,
      status: 'passed',
      ...(partial ? { detail: 'Partial coverage. Map-only files need explicit links.' } : {}),
    }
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
  languages: Coverage = [],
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
    languages,
    ...review,
    checks,
    findings,
    summary,
    failOn: config.report.failOn,
    exitCode: exitCode(findings, checks, config.report.failOn),
    limitations: [
      'Static references only. External dependencies and runtime behavior require separate verification.',
      ...(languages.some((l) => l.name !== 'TypeScript' && l.name !== 'JavaScript')
        ? [
            'Unused-export hints are limited to JS/TS. Map-only files and CSS have no function comparison.',
          ]
        : []),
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
  if (report.languages.length) lines.push('Source coverage · ' + coverageLabel(report.languages))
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
