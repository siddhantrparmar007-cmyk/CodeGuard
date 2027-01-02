import { randomUUID } from 'node:crypto'
import { agents, type Agent } from '../config/index.js'
import { automationDirectory } from '../core/automation.js'
import { replaceFile } from '../core/files.js'
import { defaultHooksDirectory, trackedPaths } from '../git/index.js'
import { manageCommitHook } from '../integrations/commit.js'
import { discoverAgents, manageHooks } from '../integrations/hooks.js'
import { startMonitor, stopMonitor } from './monitor.js'
import {
  activationState,
  removeState,
  item,
  lastScan,
  owner,
  readState,
  settings,
  type Activation,
} from './state.js'

type Setup = { dryRun: boolean; preCommit: boolean; scope?: string[] }

export function selection(
  root: string,
  selected: Agent[] | undefined,
  defaults: Agent[],
  monitorOnly: boolean,
) {
  const previous = settings(automationDirectory(root))
  if (monitorOnly) {
    if (previous?.agents.length)
      throw new Error('Run codeguard disable before switching to monitor-only mode.')
    return []
  }
  const detected = selected ?? discoverAgents(root)
  return [...new Set([...(previous?.agents ?? []), ...(detected.length ? detected : defaults)])]
}

function integrations(
  root: string,
  active: Activation,
  mode: 'preview' | 'enable' | 'status' | 'disable',
) {
  const tracked = active.agents.length ? trackedPaths(root) : undefined
  const hooks = manageHooks(root, active.agents, mode, tracked)
  const commit = active.preCommit
    ? manageCommitHook(root, defaultHooksDirectory(root), mode)
    : undefined
  return { hooks, commit }
}

export async function activate(root: string, selected: Agent[], opts: Setup) {
  const dir = automationDirectory(root, !opts.dryRun)
  const previous = settings(dir)
  const activation: Activation = {
    id: previous?.id ?? randomUUID(),
    agents: selected,
    preCommit: opts.preCommit || !!previous?.preCommit,
    scope: opts.scope ?? previous?.scope,
  }
  const info = integrations(root, activation, opts.dryRun ? 'preview' : 'enable')
  if (opts.dryRun) return { enabled: !!previous, running: !!owner(dir), lastScan: null, ...info }
  replaceFile(dir, 'activation.json', JSON.stringify(activation))
  if (owner(dir)?.session === activation.id) {
    if (JSON.stringify(previous?.scope) !== JSON.stringify(activation.scope))
      replaceFile(dir, 'refresh.json', JSON.stringify(randomUUID()))
  } else await startMonitor(root, dir, activation.id)
  return automationStatus(root, info)
}

export function automationStatus(root: string, setup?: ReturnType<typeof integrations>) {
  const dir = automationDirectory(root)
  const { active, error: stateError } = activationState(dir)
  const worker = owner(dir)
  const error = readState<{ message: string; session: string }>(dir, 'error.json')
  const info =
    setup ?? (active ? integrations(root, active, 'status') : { hooks: [], commit: undefined })
  return {
    enabled: !!active || !!stateError,
    running: !!active && worker?.session === active.id,
    pid: worker?.pid,
    ...info,
    scope: active?.scope,
    lastScan: active ? (lastScan(dir, active.id) ?? null) : null,
    error: stateError ?? (active && error?.session === active.id ? error.message : undefined),
  }
}

export async function deactivate(root: string) {
  const dir = automationDirectory(root)
  const { active: previous } = activationState(dir)
  const stopped = await stopMonitor(dir)
  for (const agent of agents) removeState(dir, 'seen-' + agent + '.json')
  const removed = integrations(
    root,
    {
      id: '',
      agents: previous?.agents ?? [...agents],
      preCommit: previous?.preCommit ?? true,
    },
    'disable',
  )
  return { enabled: false, running: !stopped, lastScan: null, ...removed }
}

type Inspection = ReturnType<typeof automationStatus>
type Status = Pick<Inspection, 'hooks' | 'commit' | 'enabled' | 'running' | 'lastScan'> &
  Partial<Inspection>
export function diagnosis(a: Status) {
  return a.enabled &&
    (!a.running ||
      a.error ||
      a.lastScan?.degraded ||
      a.hooks.some((h) => h.state === 'attention' || h.state === 'missing') ||
      (a.commit && a.commit.state !== 'configured'))
    ? 1
    : 0
}
export function automationLines(a: Status, mode: string) {
  const scan = a.lastScan
  const lines = [
    mode === 'preview'
      ? 'Preview · would start a local background monitor. No changes made.'
      : mode === 'disable'
        ? a.running
          ? 'Stop requested · waiting for the current scan to finish.'
          : 'Monitoring stopped · project guidance, maps and policies preserved.'
        : a.running
          ? 'Monitoring active · local worktree · codeguard disable stops it.'
          : a.enabled
            ? 'Monitoring interrupted · run codeguard enable to restart.'
            : 'Monitoring off · preview with codeguard enable --dry-run.',
    ...a.hooks.map((h) => `${h.agent} · ${h.state} · ${h.path} · ${h.message}`),
    ...(a.commit ? ['Git · ' + a.commit.state + ' · ' + a.commit.message] : []),
    ...(a.scope ? ['Review scope · ' + a.scope.join(', ')] : []),
  ]
  if (a.hooks.length && mode !== 'disable')
    lines.push(
      'Keep machine-specific hook settings out of Git. Review permissions in each agent. Configured hooks still need client trust.',
    )
  if (a.error) lines.push(a.error + ' Earlier findings may be stale.')
  if (scan) {
    const { error, warning, info, skipped } = scan.summary
    lines.push(
      `Last local scan · ${scan.at} · ${scan.sourceCount} files · ${scan.imports} imports · ${scan.declaredLinks} declared links · saved map ${scan.savedMap}`,
      `Policy · ${scan.baseline}`,
      `${error} errors · ${warning} warnings · ${info} notes · ${skipped} skipped checks. Run codeguard review for the diff.`,
      ...scan.findings.slice(0, 3).map(item),
    )
    if (scan.degraded)
      lines.push('Some directories require periodic checks. Native file watching is limited.')
  } else if (a.running && !a.error) lines.push('First scan in progress.')
  if (mode === 'enable' || mode === 'doctor')
    lines.push(
      'Automatic scans are advisory. Only approved rules apply. Use a required trusted-base review in CI.',
    )
  return lines
}
