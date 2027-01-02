import { readFileSync } from 'node:fs'
import { CONFIG_FILE, ConfigError } from '../config/index.js'
import { readFileSafe } from '../core/files.js'
import { redact } from '../core/text.js'
import type { Reader } from '../core/types.js'
import { repositoryRoot, reviewChanges, revision, workingFiles } from '../git/index.js'
import { projectContext, contextMarkdown } from '../project/context.js'
import { initialize, saveMap } from '../project/init.js'
import { enabledChecks, inspectProject } from '../project/inspect.js'
import { MAP_FILE, renderMap, summarize } from '../project/map.js'
import {
  activate,
  automationLines,
  automationStatus,
  deactivate,
  diagnosis,
  selection,
} from './automation.js'
import { handleHook } from './feedback.js'
import { formatReport, quickReport } from '../reporting/report.js'
import { help, options, UsageError } from './options.js'
import { selectPolicy } from './policy.js'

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
  let hook = false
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
    hook = command === 'hook'
    const root = repositoryRoot(cwd)
    if (command === 'hook' && selected?.[0]) return await handleHook(root, selected[0])
    if (command === 'disable') {
      const automation = await deactivate(root)
      return output(
        json,
        { schemaVersion: 1, automation },
        automationLines(automation, 'disable'),
        automation.running ? 3 : 0,
      )
    }
    if (command === 'doctor') {
      const automation = automationStatus(root)
      return output(
        json,
        { schemaVersion: 1, automation },
        automationLines(automation, 'doctor'),
        diagnosis(automation),
      )
    }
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
    if (command === 'status' || command === 'init' || command === 'enable') {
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
        const automation = automationStatus(root)
        const history = automation.enabled
          ? 'See automation.lastScan for local monitor results.'
          : 'No stored results. Checks are stateless. Run codeguard check for current findings.'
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
            automation,
          },
          [
            initialized
              ? 'CodeGuard initialized · configuration valid'
              : 'CodeGuard uninitialized · using defaults',
            ...overview,
            'Enabled checks · ' + (checks.join(', ') || 'none'),
            ...automationLines(automation, 'status'),
          ],
        )
      }
      const { analyze } = await import('../analyzers/index.js')
      const graph = await analyze(files, read, config)
      const modules = summarize(graph)
      const dryRun = !!values['dry-run']
      const chosen =
        command === 'enable'
          ? selection(root, selected, config.agents, !!values['monitor-only'])
          : selected
      const result = initialize(root, config, modules, chosen, dryRun)
      if (command === 'enable' && chosen) {
        const automation = await activate(root, chosen, {
          dryRun,
          preCommit: !!values['pre-commit'],
          scope: values.scope,
        })
        return output(
          json,
          {
            schemaVersion: 1,
            dryRun,
            project,
            modules: modules.length,
            findings: graph.findings,
            actions: result.actions,
            automation,
          },
          [
            ...overview.slice(0, 1),
            ...result.actions.map((a) => a.action + ' ' + a.path),
            ...automationLines(automation, dryRun ? 'preview' : 'enable'),
            'Review the generated guide and policy. External scanners and project scripts stay off.',
          ],
          dryRun ? 0 : diagnosis(automation),
        )
      }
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

    const { scan, evaluate } = await import('./scan.js')
    const snapshot = await scan(files, read, policy, review)
    const { graph } = snapshot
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
        values.query,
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

    const report = await evaluate(root, snapshot, map, {
      full: trusted !== undefined,
      scope: values.scope,
      execute: command === 'check' && !!values['allow-exec'],
    })
    return output(
      json,
      report,
      !initialized && !review ? quickReport(report) : formatReport(report),
      report.exitCode,
    )
  } catch (error) {
    // Agent hooks must always receive valid JSON, even outside a Git worktree.
    if (hook) return { text: '{}', code: 0 }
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
