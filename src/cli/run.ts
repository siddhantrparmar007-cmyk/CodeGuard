import { readFileSync } from 'node:fs'
import { analyze } from '../analyzers/index.js'
import { CONFIG_FILE, ConfigError, loadConfig } from '../config/index.js'
import { fileState, readFileSafe } from '../core/files.js'
import { redact } from '../core/text.js'
import { languageCoverage } from '../core/languages.js'
import type { Reader } from '../core/types.js'
import { repositoryRoot, reviewChanges, workingFiles } from '../git/index.js'
import { runIntegrations } from '../integrations/index.js'
import { projectContext, contextMarkdown } from '../project/context.js'
import { initialize, saveMap } from '../project/init.js'
import { enabledChecks, inspectProject } from '../project/inspect.js'
import { ARCH_FILE, MAP_FILE, documentationFindings, renderMap, summarize } from '../project/map.js'
import { formatReport, makeReport, staticChecks } from '../reporting/report.js'
import { help, options, UsageError } from './options.js'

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

function configured(root: string, staged: boolean, files: string[], read: Reader) {
  let initialized
  try {
    initialized = staged ? files.includes(CONFIG_FILE) : fileState(root, CONFIG_FILE) === 'file'
  } catch {
    throw new ConfigError(
      'Cannot read ' + CONFIG_FILE + '. Check permissions and remove unsafe links.',
    )
  }
  const config = loadConfig(initialized ? read(CONFIG_FILE) : undefined, initialized)
  return { initialized, config }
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
    const review = command === 'review' || values.changes ? reviewChanges(root, values) : undefined
    const files = review?.files ?? workingFiles(root)
    const read: Reader = review?.read ?? ((p) => readFileSafe(root, p))
    const { initialized, config } = configured(root, !!values.staged, files, read)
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
          ...result,
        },
        [
          ...overview,
          `Inferred ${modules.length} source directories. Review coverage with codeguard check.`,
          ...result.actions.map((a) => a.action + ' ' + a.path),
          ...result.guidance,
        ],
      )
    }

    const changed = review ? new Set(review.changes.map((c) => c.path)) : undefined
    const graph = await analyze(files, read, config, changed)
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
        f.path === CONFIG_FILE ||
        f.rule === 'analysis.map-only' ||
        changed?.has(f.path) ||
        affected.has(f.path) ||
        (review?.deleted.length && /^(architecture|resolution)\./.test(f.rule)),
    )
    if (config.checks.documentation && initialized) {
      findings.push(...documentationFindings(map, read(MAP_FILE), read(ARCH_FILE) !== undefined))
    }
    if (review) findings.push(...review.findings)
    const languages = languageCoverage(graph.files, true)
    const checks = staticChecks(config, findings, initialized, languages, !!review)
    if (!review) {
      const external = await runIntegrations(root, config, !!values['allow-exec'])
      checks.push(...external.checks)
      findings.push(...external.findings)
    }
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
    return output(json, report, formatReport(report), report.exitCode)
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
