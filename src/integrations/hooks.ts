import { isAbsolute, relative } from 'node:path'
import { agents, type Agent } from '../config/index.js'
import { fileState, readFileSafe, regularFile } from '../core/files.js'
import {
  commandPath,
  editSettings,
  ownership,
  runtimePaths,
  type HookMode,
  type HookResult,
} from './hook-files.js'
import { addSettings } from './hook-settings.js'

const targets = {
  codex: {
    path: '.codex/hooks.json',
    hints: ['AGENTS.md', '.codex/config.toml'],
    edit: 'apply_patch|Edit|Write',
  },
  claude: {
    path: '.claude/settings.local.json',
    hints: ['CLAUDE.md', '.claude/settings.json'],
    edit: 'Edit|Write|MultiEdit|NotebookEdit',
  },
  gemini: { path: '.gemini/settings.json', hints: ['GEMINI.md'], edit: 'write_file|replace' },
  cursor: {
    path: '.cursor/hooks.json',
    hints: ['.cursor/rules/codeguard.mdc', '.cursorrules'],
    edit: 'Write|Delete',
  },
  copilot: {
    path: '.github/copilot/settings.local.json',
    hints: ['.github/copilot-instructions.md', '.github/copilot/settings.json'],
    edit: 'Edit|Write|edit|create|str_replace_editor|apply_patch',
  },
}

export function discoverAgents(root: string) {
  return agents.filter((a) =>
    [targets[a].path, ...targets[a].hints].some((p) => regularFile(root, p)),
  )
}

type Operation = 'context' | 'review'
function eventName(agent: Agent, operation: Operation) {
  if (agent === 'cursor') return operation === 'context' ? 'sessionStart' : 'postToolUse'
  if (operation === 'context') return 'SessionStart'
  return agent === 'gemini' ? 'AfterTool' : 'PostToolUse'
}

function matcher(agent: Agent) {
  return '^(' + targets[agent].edit + ')$'
}

// Only read event routing data. Never inspect a transcript, prompt or tool arguments.
export function hookRequest(raw: string, root: string, agent: Agent): Operation | undefined {
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    return
  }
  if (!data || typeof data !== 'object') return
  // Copilot CLI also reads Claude's local settings. Do not process its PascalCase
  // payload twice. Copilot supplies a timestamp instead of the Claude transcript field.
  if (agent === 'claude' && typeof data.timestamp === 'string' && !('transcript_path' in data))
    return
  const sameRoot = (p: unknown) =>
    typeof p === 'string' && isAbsolute(p) && relative(root, p) === ''
  if (agent === 'cursor') {
    if (!Array.isArray(data.workspace_roots) || !data.workspace_roots.some(sameRoot)) return
  } else if (!sameRoot(data.cwd)) return
  if (data.hook_event_name === eventName(agent, 'context')) return 'context'
  if (
    data.hook_event_name === eventName(agent, 'review') &&
    typeof data.tool_name === 'string' &&
    new RegExp(matcher(agent)).test(data.tool_name)
  )
    return 'review'
}

export function hookResponse(agent: Agent, operation: Operation, text: string) {
  if (!text) return '{}'
  if (agent === 'cursor') return JSON.stringify({ additional_context: text })
  if (agent === 'copilot') return JSON.stringify({ additionalContext: text })
  return JSON.stringify({
    hookSpecificOutput: { hookEventName: eventName(agent, operation), additionalContext: text },
  })
}

function handler(root: string, agent: Agent) {
  const { node, cli } = runtimePaths(root)
  const args = [cli, 'hook', '--agents', agent]
  if (agent === 'claude') return { type: 'command', command: node, args, timeout: 30 }
  if (agent === 'copilot') return { type: 'command', exec: node, args, timeoutSec: 30 }
  const prefix = process.platform === 'win32' ? '& ' : ''
  const command = prefix + commandPath(node) + ' ' + commandPath(cli) + ' hook --agents ' + agent
  return { type: 'command', command, timeout: agent === 'gemini' ? 30000 : 30 }
}

function definition(root: string, agent: Agent) {
  const action = handler(root, agent)
  const direct = agent === 'cursor' || agent === 'copilot'
  const entry = direct ? action : { hooks: [action] }
  return {
    versioned: agent === 'cursor',
    hooks: {
      [eventName(agent, 'context')]: [entry],
      [eventName(agent, 'review')]: [{ ...entry, matcher: matcher(agent) }],
    },
  }
}

export type HookStatus = HookResult & { agent: Agent }
function manageOne(
  root: string,
  agent: Agent,
  mode: HookMode,
  tracked: ReadonlySet<string>,
): HookStatus {
  const path = targets[agent].path
  const result = (state: HookResult['state'], message: string) => ({ agent, path, state, message })
  const attention = (message: string) => result('attention', message)
  try {
    const owner = ownership(root, agent)
    const exists = fileState(root, path) === 'file'
    const current = exists ? readFileSafe(root, path) : undefined
    if (exists && current === undefined)
      return attention('Settings are unreadable. No change made.')
    if (mode === 'disable' && !owner.owned) return result('missing', 'No managed hooks.')
    // A case-insensitive checkout can resolve a differently cased tracked file.
    for (const name of tracked) {
      if (name.toLowerCase() === path.toLowerCase())
        return attention('Machine-specific hooks must stay out of Git. Preserved the tracked file.')
    }
    if (mode === 'disable') {
      if (current !== undefined) editSettings(root, path, current, owner.restore(current))
      owner.forget()
      return result('removed', 'Removed local hooks. Restart this client.')
    }
    const configured =
      agent === 'codex'
        ? 'Review and trust the commands in /hooks.'
        : 'Restart and verify this client.'
    const ready = () => result('configured', configured + ' Keep this file out of Git.')
    if (current !== undefined && owner.owned) {
      const original = owner.restore(current)
      if (addSettings(original, definition(root, agent)).body !== current) {
        return attention('The installation path changed. Disable and enable again.')
      }
      return ready()
    }
    if (mode === 'status') return result('missing', 'No managed hooks.')
    const plan = addSettings(current, definition(root, agent))
    if (mode === 'preview')
      return result(
        'planned',
        'Would configure session context and edit review. Keep this file out of Git.',
      )
    if (owner.owned) owner.forget()
    owner.save(plan.body, current, plan.edits)
    try {
      editSettings(root, path, current, plan.body)
    } catch (error) {
      owner.forget()
      throw error
    }
    return ready()
  } catch {
    return attention(
      'Preserved settings. Check edited files, permissions, JSON format and the external CLI installation.',
    )
  }
}

export function manageHooks(
  root: string,
  selected: readonly Agent[],
  mode: HookMode,
  tracked: ReadonlySet<string> = new Set(),
) {
  return Array.from(new Set(selected), (agent) => manageOne(root, agent, mode, tracked))
}
