import { parseArgs } from 'node:util'
import { agents, agentSchema, patterns, type Agent } from '../config/index.js'

export const help = `CodeGuard · catch risky edits across AI coding sessions

Usage  codeguard <command> [options]

  enable   [--dry-run] [--agents codex,claude | --monitor-only] [--pre-commit] [--scope <glob>]...
  doctor                                     Diagnose local monitoring and agent settings
  disable                                    Stop monitoring and remove owned hooks
  init     [--dry-run] [--agents codex,claude,gemini,cursor,copilot]
  context  [--changes] [--query "member discount"] [--focus path/to/file.ts] [--format markdown|json]
  map      [--write]                         Preview or refresh docs/codeguard-map.md
  check    [--require-config] [--allow-exec | --trusted-base <revision>]
  review   [--staged | --base <revision> | --trusted-base <revision>] [--scope <glob>]...
  status                                     Inspect project, last automatic scan and hook configuration

enable starts a local background monitor and sets up selected agent hooks.
Preview with enable --dry-run. Review and approve hook commands in your agent.
Start with codeguard check. No config or API key needed.
Use --trusted-base in CI to require that revision's policy. Review defaults to HEAD.
Use --format json for machine-readable output (except map).
--allow-exec authorizes configured commands, Gitleaks and npm audit registry access.
Inspect configuration, executable paths and the repository first.`

const flags = {
  enable: ['agents', 'dry-run', 'monitor-only', 'pre-commit', 'scope'],
  disable: [],
  doctor: [],
  hook: ['agents'],
  init: ['dry-run', 'agents'],
  context: ['changes', 'focus', 'query'],
  check: ['allow-exec', 'require-config', 'trusted-base'],
  review: ['staged', 'base', 'trusted-base', 'scope'],
  status: [],
  map: ['write'],
} as const

export class UsageError extends Error {}

export function options(args: string[]) {
  let parsed
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
        'monitor-only': { type: 'boolean' },
        'pre-commit': { type: 'boolean' },
        'dry-run': { type: 'boolean' },
        'allow-exec': { type: 'boolean' },
        'require-config': { type: 'boolean' },
        agents: { type: 'string' },
        changes: { type: 'boolean' },
        focus: { type: 'string' },
        query: { type: 'string' },
        staged: { type: 'boolean' },
        base: { type: 'string' },
        'trusted-base': { type: 'string' },
        scope: { type: 'string', multiple: true },
        format: { type: 'string' },
        write: { type: 'boolean' },
      },
    })
  } catch {
    throw new UsageError('Invalid arguments. Run codeguard --help for options.')
  }
  const { values, positionals } = parsed
  const [command] = positionals
  if (values.help || args.length === 0) return { command: 'help' } as const
  if (values.version) return { command: 'version' } as const
  if (!command || positionals.length !== 1 || !Object.hasOwn(flags, command))
    throw new UsageError('Expected one command. Run codeguard --help.')
  const valid = new Set<string>(flags[command as keyof typeof flags])
  if (command !== 'map') valid.add('format')
  if (Object.keys(values).some((k) => !valid.has(k)))
    throw new UsageError('Option not supported for this command. Run codeguard --help.')
  if (values.staged && values.base !== undefined) throw new UsageError('Choose --staged or --base.')
  if (
    values['trusted-base'] !== undefined &&
    (values.staged || values.base !== undefined || values['allow-exec'])
  )
    throw new UsageError(
      'Use --trusted-base alone for a static comparison with the specified commit.',
    )
  if (
    values.query !== undefined &&
    (!/[\p{L}\p{N}]{3}/u.test(values.query) || values.query.length > 240)
  )
    throw new UsageError(
      'Use up to 240 characters with at least one word of three letters or digits.',
    )
  if (values.scope && !patterns.safeParse(values.scope).success)
    throw new UsageError(
      'Use repository-relative file globs for --scope. Repeat the flag for each pattern.',
    )
  if (
    values.format !== undefined &&
    !['json', command === 'context' ? 'markdown' : 'text'].includes(values.format)
  )
    throw new UsageError('Unsupported format. Run codeguard --help.')
  let selected: Agent[] | undefined
  if (values.agents !== undefined) {
    const result = agentSchema.array().safeParse(values.agents.split(','))
    if (!result.success) throw new UsageError('Valid agents are ' + agents.join(', ') + '.')
    selected = [...new Set(result.data)]
  }
  if (values['monitor-only'] && selected)
    throw new UsageError('Choose either --agents or --monitor-only.')
  if (command === 'hook' && (selected?.length !== 1 || values.format))
    throw new UsageError('Hook input needs one agent.')
  return { command: command as keyof typeof flags, values, selected }
}
