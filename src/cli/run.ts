import { readFileSync } from 'node:fs'
import { analyze } from '../analyzers/index.js'
import { CONFIG_FILE, ConfigError } from '../config/index.js'
import { readFileSafe } from '../core/files.js'
import { redact } from '../core/text.js'
import { languageCoverage } from '../core/languages.js'
import type { Reader } from '../core/types.js'
import { repositoryRoot, reviewChanges, revision, workingFiles } from '../git/index.js'
import { runIntegrations } from '../integrations/index.js'
import { projectContext, contextMarkdown } from '../project/context.js'
import { initialize, saveMap } from '../project/init.js'
import { enabledChecks, inspectProject } from '../project/inspect.js'
import { ARCH_FILE, MAP_FILE, documentationFindings, renderMap, summarize } from '../project/map.js'
import { formatReport, makeReport, staticChecks, quickReport } from '../reporting/report.js'
import { help, options, UsageError } from './options.js'
import { selectPolicy } from './policy.js'
import { scopeFindings } from './scope.js'

function output(json: boolean, data: unknown, lines: string[], code = 0) {
  const text = json
    ? JSON.stringify(
        data,
        (_key, value: unknown) => (typeof value === 'string' ? redact(value) : value),
        2,
      )
    : lines.map(redact).join('\n')
  return { text, code }
}

export async function run(args: string[], cwd: string) {
  let json =
    args.includes('--format=json') ||
    args.some((a, i) => a === '--format' && args[i + 1] === 'json')
  try {
    const parsed = options(args)
    if (parsed.command === 'help') return { text: help, code: 0 }
    if (parsed.command === 'version') {
      const pkg: unknown = JSON.parse(
        readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
      )
      if (!pkg || typeof pkg !== 'object' || !('version' in pkg) || typeof pkg.version !== 'string')
        throw new Error('Missing CodeGuard package version.')
      return { text: pkg.version, code: 0 }
    }
    const { command, values, selected } = parsed
    const root = repositoryRoot(cwd)
    const trusted = values['trusted-base']
    const review =
      command === 'review' || values.changes
        ? reviewChanges(root, { staged: values.staged, base: trusted ?? values.base })
        : undefined
    const files = review?.files ?? workingFiles(root)
    const read: Reader = review?.read ?? ((p) => readFileSafe(root, p))
    const hash =
      review?.hash ??
      (command === 'check' || command === 'context' ? revision(root, trusted) : undefined)
    const policy = selectPolicy(root, files, read, !!values.staged, hash, trusted !== undefined)
    const { initialized, config } = policy
    if (values['require-config'] && !initialized)
      throw new ConfigError(
        'Missing ' + CONFIG_FILE + '. Restore the policy or run codeguard init.',
      )
    json =
      (values.format ?? (['check', 'review'].includes(command) ? config.report.format : 'text')) ===
      'json'
    if (command === 'status' || command === 'init') {
      const project = inspectProject(files, read)
      const overview = [
        `Project · ${project.technologies.join(', ') || 'no recognized source language'}${project.packageManager === 'unknown' ? '' : ' · ' + project.packageManager}`,
        ...(project.manifests.length ? ['Project files · ' + project.manifests.join(', ')] : []),
        'Script names · ' + (project.scripts.join(', ') || 'none detected'),
        'Tooling · ' + (project.tooling.join(', ') || 'none detected'),
        ...project.warnings,
      ]
      if (command === 'status') {
        const checks = enabledChecks(config)
        const history =
          'No stored results. Checks are stateless. Run codeguard check for current findings.'
        return output(
          json,
          {
            schemaVersion: 1,
            initialized,
            configValid: initialized ? true : null,
            project,
            checks,
            lastRun: null,
            history,
          },
          [
            initialized
              ? 'CodeGuard initialized · configuration valid'
              : 'CodeGuard uninitialized · using defaults',
            ...overview,
            'Enabled checks · ' + (checks.join(', ') || 'none'),
            history,
          ],
        )
      }
      const graph = await analyze(files, read, config)
      const modules = summarize(graph)
      const result = initialize(root, config, modules, selected, !!values['dry-run'])
      return output(
        json,
        {
          schemaVersion: 1,
          dryRun: !!values['dry-run'],
          project,
          modules: modules.length,
          findings: graph.findings,
          ...result,
        },
        [
          ...overview,
          `Inferred ${modules.length} source directories. Review coverage with codeguard check.`,
          ...graph.findings
            .slice(0, 3)
            .map((f) => `${f.path}${f.line ? ':' + f.line : ''} · ${f.evidence} → ${f.suggestion}`),
          `${graph.findings.length} static findings. Run codeguard check for the full report.`,
          ...result.actions.map((a) => a.action + ' ' + a.path),
          ...result.guidance,
        ],
      )
    }

    const changed = review
      ? new Set([...review.deleted, ...review.changes.map((c) => c.path)])
      : undefined
    const graph = await analyze(files, read, config, changed, policy.baseline, review?.previous)
    if (command === 'context') {
      const focus = values.focus?.replaceAll('\\', '/')
      if (focus !== undefined && !graph.files.includes(focus))
        throw new UsageError(
          'Use a repository-relative path to an included source file for --focus.',
        )
      const context = projectContext(
        files,
        read,
        config,
        initialized,
        graph,
        review?.changes,
        focus,
        policy.check,
      )
      return output(json, context, contextMarkdown(context))
    }
    const map = renderMap(summarize(graph), config)
    if (command === 'map') {
      if (!values.write) return { text: map.trimEnd(), code: 0 }
      if (!initialized) throw new UsageError('Run codeguard init before saving a map.')
      saveMap(root, map)
      return { text: 'Updated ' + MAP_FILE + '. Review the diff before committing.', code: 0 }
    }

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
        trusted !== undefined ||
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
      findings.push(...review.findings, ...scopeFindings(changed, config, values.scope))
    const languages = languageCoverage(graph.files, true)
    const checks = staticChecks(config, findings, initialized, languages, !!review)
    checks.unshift(policy.check)
    const external = await runIntegrations(
      root,
      config,
      command === 'check' && !!values['allow-exec'] && !policy.findings.length,
    )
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
    return output(
      json,
      report,
      !initialized && !review ? quickReport(report) : formatReport(report),
      report.exitCode,
    )
  } catch (error) {
    const code = error instanceof ConfigError || error instanceof UsageError ? 2 : 3
    const message =
      error instanceof Error && !('code' in error)
        ? error.message
        : 'Operation failed. Check file permissions and repository access.'
    return output(
      json,
      {
        schemaVersion: 1,
        exitCode: code,
        error: message,
        ...(error instanceof ConfigError ? { configValid: false } : {}),
      },
      ['CodeGuard · ' + message],
      code,
    )
  }
}
