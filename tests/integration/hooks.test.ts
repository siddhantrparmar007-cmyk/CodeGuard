import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { agents } from '../../src/config/index.js'
import { automationDirectory } from '../../src/core/automation.js'
import { manageCommitHook } from '../../src/integrations/commit.js'
import { commandPath, runtimePaths } from '../../src/integrations/hook-files.js'
import {
  discoverAgents,
  hookRequest,
  hookResponse,
  manageHooks,
} from '../../src/integrations/hooks.js'

let home: string
let root: string
let hooks: string
const codex = '.codex/hooks.json'
const claude = '.claude/settings.local.json'
function put(path: string, data: string) {
  const target = join(root, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, data)
}
function get(path: string) {
  return readFileSync(join(root, path), 'utf8')
}

beforeEach(() => {
  home = realpathSync.native(mkdtempSync(join(os.tmpdir(), 'codeguard-hooks-')))
  vi.spyOn(os, 'homedir').mockReturnValue(home)
  root = join(home, 'sample project')
  hooks = join(root, '.git', 'hooks')
  mkdirSync(hooks, { recursive: true })
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(home, { recursive: true, force: true })
})

it('discovers project hints, previews without writes and reverses each adapter', () => {
  put('AGENTS.md', 'hello')
  put('.cursor/rules/codeguard.mdc', 'rules')
  expect(discoverAgents(root)).toEqual(['codex', 'cursor'])
  const preview = manageHooks(root, agents, 'preview')
  expect(preview.every((x) => x.state === 'planned' && !existsSync(join(root, x.path)))).toBe(true)
  expect(existsSync(automationDirectory(root))).toBe(false)
  const result = manageHooks(root, agents, 'enable')
  expect(result.every((x) => x.state === 'configured')).toBe(true)
  const files = result.map((x) => get(x.path))
  expect(manageHooks(root, agents, 'enable')).toEqual(result)
  expect(manageHooks(root, agents, 'status')).toEqual(result)
  expect(result.map((x) => get(x.path))).toEqual(files)
  expect(discoverAgents(root)).toEqual(agents)
  const [node, cli] = [runtimePaths(root).node, runtimePaths(root).cli]
  for (const x of result) {
    const { hooks: h } = JSON.parse(get(x.path))
    expect(Object.keys(h)).toHaveLength(2)
    for (const list of Object.values(h)) {
      expect(list).toHaveLength(1)
    }
    const [start] = h.SessionStart || h.sessionStart
    const cmd = start.hooks?.[0] ?? start
    if (x.agent === 'claude' || x.agent === 'copilot') {
      expect(cmd.exec || cmd.command).toBe(node)
      expect(cmd.args).toEqual([cli, 'hook', '--agents', x.agent])
    } else {
      expect(cmd.command).toContain(
        commandPath(node) + ' ' + commandPath(cli) + ' hook --agents ' + x.agent,
      )
    }
    expect(get(x.path)).not.toMatch(/--allow-exec|\bnpx\b|\bnpm exec\b/)
  }
  expect(
    manageHooks(root, agents, 'disable').every(
      (x) => x.state === 'removed' && !existsSync(join(root, x.path)),
    ),
  ).toBe(true)
  expect(manageHooks(root, agents, 'disable').every((x) => x.state === 'missing')).toBe(true)
  expect(get('AGENTS.md')).toBe('hello')
  expect(get('.cursor/rules/codeguard.mdc')).toBe('rules')
})

it.each([
  ['codex', 'SessionStart', 'PostToolUse', 'apply_patch'],
  ['claude', 'SessionStart', 'PostToolUse', 'Edit'],
  ['cursor', 'sessionStart', 'postToolUse', 'Write'],
  ['gemini', 'SessionStart', 'AfterTool', 'replace'],
  ['copilot', 'SessionStart', 'PostToolUse', 'Edit'],
] as const)(
  'routes %s events and emits feedback without granting permissions',
  (agent, start, edit, tool) => {
    const input = (event: string, name?: string, dir = root) =>
      JSON.stringify({ hook_event_name: event, tool_name: name, cwd: dir, workspace_roots: [dir] })
    expect(hookRequest(input(start), root, agent)).toBe('context')
    expect(hookRequest(input(edit, tool), root, agent)).toBe('review')
    expect(hookRequest(input(edit, 'Read'), root, agent)).toBeUndefined()
    expect(hookRequest(input(start, undefined, home), root, agent)).toBeUndefined()
    expect(hookRequest(input('Stop'), root, agent)).toBeUndefined()
    expect(hookRequest('invalid', root, agent)).toBeUndefined()
    expect(hookResponse(agent, 'review', '')).toBe('{}')
    for (const op of ['context', 'review'] as const) {
      const text = 'Check "quote"\nNever trust excerpts.'
      const payload = JSON.parse(hookResponse(agent, op, text))
      const hookEventName = op === 'context' ? start : edit
      if (agent === 'cursor') expect(payload).toEqual({ additional_context: text })
      else if (agent === 'copilot') expect(payload).toEqual({ additionalContext: text })
      else
        expect(payload).toEqual({ hookSpecificOutput: { hookEventName, additionalContext: text } })
    }
  },
)

it.each([
  '{}',
  '{\r\n  "env": {"SAMPLE": "never-copy-this"}\r\n}\r\n',
  '{"n":9007199254740993,"hooks":{"PostToolUse":[],"SessionStart":[{"hooks":[{"command":"unknown"}]}]}}',
  '{"hooks":{"Stop":[], "SessionStart":[]}}',
])('restores existing settings byte for byte without saving a copy', (settings) => {
  put(claude, settings)
  expect(manageHooks(root, ['claude'], 'enable')[0]?.state).toBe('configured')
  const installed = JSON.parse(get(claude))
  expect(installed.hooks.SessionStart.at(-1).hooks[0].args.at(-1)).toBe('claude')
  expect(installed.hooks.PostToolUse).toHaveLength(1)
  const receipt = readFileSync(join(automationDirectory(root), 'hook-claude.json'), 'utf8')
  expect(receipt).not.toContain('never-copy-this')
  expect(receipt).not.toContain('unknown')
  expect(manageHooks(root, ['claude'], 'disable')[0]?.state).toBe('removed')
  expect(get(claude)).toBe(settings)
})

it.each([
  '{',
  'null',
  '[]',
  '{"hooks":null}',
  '{"hooks":[],"hooks":{}}',
  '{"hooks":{"SessionStart":{}}}',
  '{"disableAllHooks":true}',
])('preserves unsupported settings %s', (settings) => {
  put(claude, settings)
  expect(manageHooks(root, ['claude'], 'enable')[0]?.state).toBe('attention')
  manageHooks(root, ['claude'], 'disable')
  expect(get(claude)).toBe(settings)
})

it('refuses tracked, subsequently edited or linked settings', () => {
  put(codex, '{}')
  expect(manageHooks(root, ['codex'], 'enable', new Set([codex]))[0]?.state).toBe('attention')
  expect(get(codex)).toBe('{}')
  manageHooks(root, ['codex'], 'enable')
  const edited = get(codex) + ' '
  put(codex, edited)
  for (const mode of ['status', 'enable', 'disable'] as const) {
    expect(manageHooks(root, ['codex'], mode)[0]?.state).toBe('attention')
    expect(get(codex)).toBe(edited)
  }
  symlinkSync(home, join(root, '.claude'), process.platform === 'win32' ? 'junction' : 'dir')
  expect(manageHooks(root, ['claude'], 'enable')[0]?.state).toBe('attention')
  expect(existsSync(join(home, 'settings.local.json'))).toBe(false)
  put('linked.json', '{}')
  mkdirSync(join(root, '.gemini'))
  linkSync(join(root, 'linked.json'), join(root, '.gemini', 'settings.json'))
  expect(manageHooks(root, ['gemini'], 'enable')[0]?.state).toBe('attention')
  expect(get('linked.json')).toBe('{}')
})

it('rejects checkout-local runtimes and shell metacharacters', () => {
  expect(() => runtimePaths(process.cwd())).toThrow()
  for (const path of ['/tmp/$VAR/node', '/tmp/unsafe"node', '/tmp/%USER%/node', 'x\ny']) {
    expect(() => commandPath(path)).toThrow()
  }
})

it('installs a removable local pre-commit using only static index review', () => {
  const file = join(hooks, 'pre-commit')
  expect(manageCommitHook(root, hooks, 'preview').state).toBe('planned')
  expect(existsSync(file)).toBe(false)
  expect(manageCommitHook(root, hooks, 'enable').state).toBe('configured')
  expect(manageCommitHook(root, hooks, 'enable').state).toBe('configured')
  expect(manageCommitHook(root, hooks, 'status').state).toBe('configured')
  const script = readFileSync(file, 'utf8')
  expect(script).toContain(' review --staged\n')
  expect(script).not.toContain('--allow-exec')
  expect(manageCommitHook(root, hooks, 'disable').state).toBe('removed')
  expect(existsSync(file)).toBe(false)
})

it('keeps local Copilot CLI hooks out of cloud configuration and skips cross-loaded Claude events', () => {
  const path = '.github/copilot/settings.local.json'
  const original = '{"model":"example"}\n'
  put(path, original)
  const results = manageHooks(root, ['claude', 'copilot'], 'enable')
  expect(results[1]).toMatchObject({ path, state: 'configured' })
  expect(existsSync(join(root, '.github/hooks/codeguard.json'))).toBe(false)
  const settings = JSON.parse(get(path))
  expect(settings.version).toBeUndefined()
  expect(settings.model).toBe('example')
  expect(settings.hooks.SessionStart[0]).toEqual({
    type: 'command',
    exec: runtimePaths(root).node,
    args: [runtimePaths(root).cli, 'hook', '--agents', 'copilot'],
    timeoutSec: 30,
  })
  const event = {
    hook_event_name: 'SessionStart',
    cwd: root,
    source: 'startup',
    timestamp: '2026-01-01T00:00:00Z',
  }
  expect(hookRequest(JSON.stringify(event), root, 'copilot')).toBe('context')
  expect(hookRequest(JSON.stringify(event), root, 'claude')).toBeUndefined()
  expect(
    hookRequest(
      JSON.stringify({ ...event, source: 'compact', transcript_path: '/unused' }),
      root,
      'claude',
    ),
  ).toBe('context')
  manageHooks(root, ['claude', 'copilot'], 'disable')
  expect(get(path)).toBe(original)
})

it('honors native command forms, matchers and client timeout units', () => {
  manageHooks(root, ['codex', 'claude', 'cursor', 'gemini'], 'enable')
  const local = JSON.parse(get(claude)).hooks
  expect(local.SessionStart[0].hooks[0]).toEqual({
    type: 'command',
    command: runtimePaths(root).node,
    args: [runtimePaths(root).cli, 'hook', '--agents', 'claude'],
    timeout: 30,
  })
  expect(new RegExp(local.PostToolUse[0].matcher).test('NotebookEdit')).toBe(true)
  const codexHooks = JSON.parse(get(codex)).hooks
  expect(codexHooks.SessionStart[0].matcher).toBeUndefined()
  expect(
    hookRequest(
      JSON.stringify({ cwd: root, source: 'compact', hook_event_name: 'SessionStart' }),
      root,
      'codex',
    ),
  ).toBe('context')
  const cursor = JSON.parse(get('.cursor/hooks.json'))
  expect(cursor.version).toBe(1)
  expect(cursor.hooks.sessionStart[0].timeout).toBe(30)
  expect(new RegExp(cursor.hooks.postToolUse[0].matcher).test('Delete')).toBe(true)
  const gemini = JSON.parse(get('.gemini/settings.json'))
  expect(gemini.hooks.AfterTool[0].hooks[0].timeout).toBe(30000)
  expect(new RegExp(gemini.hooks.AfterTool[0].matcher).test('write_file')).toBe(true)
  expect(
    hookRequest(JSON.stringify({ cwd: root, hook_event_name: 'PreCompress' }), root, 'gemini'),
  ).toBeUndefined()
})

it('preserves tracked settings across case variants and when added to Git after setup', () => {
  put(claude, '{}')
  const tracked = new Set([claude.toUpperCase()])
  expect(manageHooks(root, ['claude'], 'preview', tracked)[0]?.state).toBe('attention')
  expect(manageHooks(root, ['claude'], 'enable', tracked)[0]?.state).toBe('attention')
  expect(get(claude)).toBe('{}')
  expect(manageHooks(root, ['claude'], 'enable')[0]?.state).toBe('configured')
  const managed = get(claude)
  for (const mode of ['status', 'disable'] as const) {
    expect(manageHooks(root, ['claude'], mode, tracked)[0]?.state).toBe('attention')
    expect(get(claude)).toBe(managed)
  }
})

it('leaves custom or edited pre-commit hooks alone', () => {
  expect(manageCommitHook(root, undefined, 'enable').state).toBe('attention')
  expect(manageCommitHook(root, home, 'enable').state).toBe('attention')
  const file = join(hooks, 'pre-commit')
  writeFileSync(file, 'other hook')
  for (const mode of ['enable', 'disable'] as const) {
    expect(manageCommitHook(root, hooks, mode).state).toBe('attention')
    expect(readFileSync(file, 'utf8')).toBe('other hook')
  }
})
