import { analyze, type createAnalysisCache } from '../analyzers/index.js'
import { CONFIG_FILE } from '../config/index.js'
import { languageCoverage } from '../core/languages.js'
import type { Reader } from '../core/types.js'
import type { reviewChanges } from '../git/index.js'
import { runIntegrations } from '../integrations/index.js'
import { ARCH_FILE, MAP_FILE, documentationFindings } from '../project/map.js'
import { makeReport, staticChecks } from '../reporting/report.js'
import type { selectPolicy } from './policy.js'
import { scopeFindings } from './scope.js'

export async function scan(
  files: string[],
  read: Reader,
  policy: ReturnType<typeof selectPolicy>,
  review?: ReturnType<typeof reviewChanges>,
  cache?: ReturnType<typeof createAnalysisCache>,
) {
  const { config } = policy
  const changed = review
    ? new Set([...review.deleted, ...review.changes.map((c) => c.path)])
    : undefined
  const graph = await analyze(
    files,
    read,
    config,
    changed,
    policy.baseline,
    review?.previous,
    cache,
  )

  return { changed, graph, review, read, policy }
}

export async function evaluate(
  root: string,
  snapshot: Awaited<ReturnType<typeof scan>>,
  map: string,
  options: { full?: boolean; scope?: string[]; execute?: boolean },
) {
  const { graph, changed, read, review, policy } = snapshot
  const { config, initialized } = policy
  // Adding or deleting a module can redirect an unchanged import.
  const affected = new Set(
    graph.edges
      .filter((edge) => changed?.has(edge.to) && !changed.has(edge.from))
      .map((edge) => edge.from),
  )
  const fullScan =
    !changed ||
    changed.has(CONFIG_FILE) ||
    review?.changes.some((c) => /(^|\/)go\.mod$/.test(c.path))
  const findings = graph.findings.filter(
    (f) =>
      fullScan ||
      options.full ||
      f.rule.startsWith('contracts.') ||
      f.path === CONFIG_FILE ||
      f.rule === 'analysis.map-only' ||
      changed?.has(f.path) ||
      affected.has(f.path) ||
      (review?.deleted.length && /^(architecture|resolution)\./.test(f.rule)),
  )
  if (config.checks.documentation && initialized) {
    findings.push(...documentationFindings(map, read(MAP_FILE), read(ARCH_FILE) !== undefined))
  }
  findings.push(...policy.findings)
  if (review && changed)
    findings.push(...review.findings, ...scopeFindings(changed, config, options.scope))
  const languages = languageCoverage(graph.files, true)
  const checks = staticChecks(config, findings, initialized, languages, !!review)
  checks.unshift(policy.check)
  const external = await runIntegrations(root, config, !!options.execute && !policy.findings.length)
  checks.push(...external.checks)
  findings.push(...external.findings)
  const report = makeReport(
    config,
    checks,
    findings,
    graph.files.length,
    review
      ? { mode: review.mode, changes: review.changes, affected: [...affected].sort() }
      : undefined,
    languages,
  )

  return report
}
