import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { beforeEach, afterEach, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { MAX_BYTES } from '../../src/core/files.js'

let folder: string
let root: string

function put(path: string, content: string) {
  const file = join(root, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content)
}
function get(path: string) {
  return readFileSync(join(root, path), 'utf8')
}
function git(...args: string[]) {
  return execFileSync(
    'git',
    ['-c', 'core.hooksPath=.no-hooks', '-c', 'core.autocrlf=false', ...args],
    { cwd: root, encoding: 'utf8', stdio: 'pipe' },
  )
}
function cli(...args: string[]) {
  return run(args, root)
}
async function json(expected: number, ...args: string[]) {
  const { text, code } = await cli(...args, '--format', 'json')
  expect(code, text).toBe(expected)
  return JSON.parse(text)
}

const policy = JSON.stringify({
  version: 1,
  architecture: {
    layers: [
      { name: 'domain', patterns: ['src/domain/**'], forbidImportsFrom: ['ui'] },
      { name: 'ui', patterns: ['src/ui/**'] },
    ],
  },
})

it('checks the actual example and passes after presentation moves out of domain', async () => {
  cpSync(new URL('../../examples/boundary/', import.meta.url), root, { recursive: true })
  const result = await json(1, 'check')
  expect(result.findings).toMatchObject([
    { rule: 'architecture.forbidden-import', path: 'src/domain/total.ts', line: 1 },
  ])
  put(
    'src/domain/total.ts',
    'export const total=(prices:number[]) => prices.reduce((sum,price)=>sum+price,0)',
  )
  expect((await json(0, 'check')).findings).toEqual([])
})
beforeEach(() => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), 'codeguard cli & test-')))
  root = join(folder, 'project')
  mkdirSync(root)
  git('init', '-b', 'main')
})
afterEach(() => rmSync(folder, { recursive: true, force: true, maxRetries: 3 }))

it('supports nested dry runs, safe initialization, agent adapters and repeated runs', async () => {
  put('src/domain/a.ts', 'export const a=1')
  put('src/ui/a.ts', 'import "../domain/a"')
  put('AGENTS.md', 'keep local guidance')
  put('docs/ARCHITECTURE.md', 'keep manual architecture')
  const before = git('status', '--porcelain', '-uall')
  const dry = await run(['init', '--dry-run'], join(root, 'src'))
  expect(dry.text).toContain('would create codeguard.config.json')
  expect(git('status', '--porcelain', '-uall')).toBe(before)
  expect(existsSync(join(root, '.codeguard'))).toBe(false)
  const result = await json(0, 'init', '--agents', 'codex,claude,gemini,cursor,copilot')
  expect(result.modules).toBe(2)
  expect(get('AGENTS.md')).toBe('keep local guidance')
  expect(get('docs/ARCHITECTURE.md')).toBe('keep manual architecture')
  for (const path of [
    'CLAUDE.md',
    'GEMINI.md',
    '.github/copilot-instructions.md',
    '.cursor/rules/codeguard.mdc',
  ])
    expect(get(path)).toContain('.codeguard/GUIDE.md')
  const snapshot = get('docs/codeguard-map.md')
  expect(snapshot).toContain('`src/ui` (1) → `src/domain`')
  const repeated = await json(0, 'init')
  expect(repeated.actions).toHaveLength(9)
  expect(JSON.stringify(repeated.actions)).not.toContain('created')
  expect(get('docs/codeguard-map.md')).toEqual(snapshot)
  expect((await json(0, 'check')).findings).toEqual([])
  const focused = await json(0, 'context', '--focus', 'src/domain/a.ts')
  expect(focused.focus.references).toEqual([
    { from: 'src/ui/a.ts', to: 'src/domain/a.ts', line: 1 },
  ])
  await json(2, 'context', '--focus', '../escape.ts')
})

it('separates configured violations, map drift and staged snapshots from subsequent edits', async () => {
  put('codeguard.config.json', policy)
  put('src/domain/index.ts', 'export const id=1')
  put('src/ui/index.ts', 'export const label="text"')
  await json(0, 'init')
  expect((await json(0, 'check')).summary.error).toBe(0)
  put('src/domain/index.ts', '// example\nimport "../ui/index.js"')
  const failed = await json(1, 'check')
  expect(failed.findings).toContainEqual(
    expect.objectContaining({
      rule: 'architecture.forbidden-import',
      line: 2,
      path: 'src/domain/index.ts',
    }),
  )
  expect(failed.findings).toContainEqual(expect.objectContaining({ rule: 'documentation.drift' }))
  git('add', '.')
  put('src/domain/index.ts', 'export const id=1')
  put('codeguard.config.json', '{}')
  const staged = await json(1, 'review', '--staged')
  expect(staged.mode).toBe('staged')
  expect(staged.summary.error).toBe(1)
  expect((await json(2, 'status')).configValid).toBe(false)
  put('codeguard.config.json', policy)
  expect((await json(0, 'review')).summary.error).toBe(0)
})

it('refreshes an inferred map explicitly and preserves manual edits', async () => {
  put('src/a.ts', 'export const a=1')
  await json(0, 'init')
  put('src/b.ts', 'export const b=1')
  const context = await json(0, 'context', '--changes')
  expect(context.inferred.mapState).toBe('outdated')
  expect(context.changeCount).toBeGreaterThan(1)
  expect((await cli('map', '--write')).code).toBe(0)
  expect((await json(0, 'context')).inferred.mapState).toBe('current')
  put('docs/codeguard-map.md', get('docs/codeguard-map.md') + 'human notes')
  expect((await cli('map', '--write')).code).toBe(3)
  expect(get('docs/codeguard-map.md')).toContain('human notes')
})

it('provides source-referenced context without script bodies or secrets', async () => {
  put('README.md', '# Example\n\nTracks local changes.')
  put(
    'package.json',
    JSON.stringify({ scripts: { test: 'echo HIDDEN_VALUE' }, dependencies: { react: 'latest' } }),
  )
  put('pnpm-lock.yaml', '')
  put(
    'docs/decisions/0001-storage.md',
    '# Use local storage\n\n## Status\n\nAccepted\n\n## Decision\n\nKeep all changes local.\n\nSECRET=HIDDEN_VALUE',
  )
  put('.env', 'API_KEY=HIDDEN_VALUE')
  put('src/test.js', 'const token="HIDDEN_VALUE"')
  const result = await cli('context', '--format', 'markdown')
  expect(result.text).toContain('Keep all changes local.')
  expect(result.text).toContain('README.md')
  expect(result.text).toContain('test')
  expect(result.text).not.toContain('HIDDEN_VALUE')
  const status = await json(0, 'status')
  expect(status).toMatchObject({
    initialized: false,
    lastRun: null,
    project: { packageManager: 'pnpm', scripts: ['test'] },
  })
  expect(JSON.stringify(status)).not.toContain('HIDDEN_VALUE')
})

it('rejects unsafe generated destinations before making any writes', async () => {
  const outside = join(folder, 'outside')
  mkdirSync(outside)
  symlinkSync(outside, join(root, 'docs'), process.platform === 'win32' ? 'junction' : 'dir')
  const result = await json(3, 'init')
  expect(result.error).toContain('Unsafe')
  expect(existsSync(join(root, 'codeguard.config.json'))).toBe(false)
  expect(existsSync(join(outside, 'ARCHITECTURE.md'))).toBe(false)
})

it('warns about oversized sources and never executes repository scripts by default', async () => {
  put('src/huge.ts', 'x'.repeat(MAX_BYTES + 1))
  put('package.json', JSON.stringify({ scripts: { test: 'node fail.js' } }))
  put(
    'codeguard.config.json',
    JSON.stringify({
      version: 1,
      report: { failOn: 'warning' },
      checks: { documentation: false },
      commands: [
        {
          id: 'test',
          executable: 'node',
          args: ['-e', 'require("fs").writeFileSync("unexpected","x")'],
        },
      ],
      security: { npmAudit: true },
    }),
  )
  const result = await json(1, 'check')
  expect(result.findings[0].rule).toBe('analysis.unreadable')
  expect(result.checks).toContainEqual(
    expect.objectContaining({ id: 'command.test', status: 'skipped' }),
  )
  expect(result.checks).toContainEqual(
    expect.objectContaining({ id: 'security.npmAudit', status: 'skipped' }),
  )
  expect(existsSync(join(root, 'unexpected'))).toBe(false)
})

it('returns structured errors for invalid flags, missing bases and invalid configuration', async () => {
  expect((await json(2, 'review', '--staged', '--base', 'main')).error).toContain('Choose')
  expect((await json(3, 'review', '--base', 'missing')).error).toContain('not found')
  expect((await json(2, 'init', '--agents', 'unknown')).error).toContain('Valid agents')
  expect((await json(2, 'check', '--require-config')).error).toContain(
    'Missing codeguard.config.json',
  )
  put('codeguard.config.json', '{')
  expect((await json(2, 'check')).error).toContain('invalid JSON')
})

it('includes an unchanged importer when an added file redirects its dependency', async () => {
  const config = JSON.parse(policy)
  config.architecture.exceptions = [
    { from: 'src/domain/main.ts', to: 'src/ui/widget/index.ts', reason: 'Allowed facade' },
  ]
  config.checks = { documentation: false }
  put('codeguard.config.json', JSON.stringify(config))
  put('src/domain/main.ts', 'import "../ui/widget"')
  put('src/ui/widget/index.ts', 'export {}')
  baseline()
  put('src/ui/widget.ts', 'export {}')
  const result = await json(1, 'review', '--base', 'main')
  expect(result.affected).toEqual(['src/domain/main.ts'])
  expect(result.findings).toContainEqual(
    expect.objectContaining({ path: 'src/domain/main.ts', rule: 'architecture.forbidden-import' }),
  )
})

it('uses the selected Git snapshot across languages and surfaces partial coverage', async () => {
  put('src/domain/api.py', 'from ..ui import widget')
  put('src/ui/widget.py', 'def widget(): pass')
  put('src/ui/view.ts', 'export const label = "button"')
  put('src/ui/App.kt', 'class App')
  put('pyproject.toml', '[project]')
  put('codeguard.config.json', policy)
  await json(0, 'init')
  git('add', '.')
  put('src/domain/api.py', 'pass')
  const staged = await json(1, 'review', '--staged')
  expect(staged.findings).toContainEqual(
    expect.objectContaining({
      path: 'src/domain/api.py',
      line: 1,
      rule: 'architecture.forbidden-import',
    }),
  )
  const ctx = await json(0, 'context', '--focus', 'src/domain/api.py')
  expect(ctx.inferred.mapState).toBe('outdated')
  expect(ctx.project.manifests).toContain('pyproject.toml')
  expect(ctx.inferred.languages).toContainEqual({ name: 'Kotlin', files: 1, imports: false })
  expect(ctx.focus.referenceCount).toBe(0)
  const report = await json(0, 'check')
  expect(report.summary.error).toBe(0)
  expect(report.findings).toContainEqual(expect.objectContaining({ rule: 'analysis.map-only' }))
})

function baseline() {
  git('add', '.')
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    '-c',
    'commit.gpgSign=false',
    'commit',
    '-m',
    'fixture',
  )
}

function checkout() {
  cpSync(new URL('../../examples/checkout/', import.meta.url), root, { recursive: true })
  baseline()
}
const ui = 'src/ui/total.ts'
const orders = 'src/orders/quote.ts'
const configFile = 'codeguard.config.json'
const violation = "import { prices } from '../db/prices.js'\nexport const total = prices.length"

it('A · blocks direct database imports and private entry points, allowing a reasoned exception', async () => {
  checkout()
  put(ui, violation)
  put('src/ui/details.ts', "import '../orders/round.js'")
  put('src/ui/legacy.ts', "import '../orders/round.js'")
  put('src/ui/other.ts', "import '../misc.js'")
  put('src/misc.ts', 'export {}')
  const report = await json(1, 'check', '--trusted-base', 'HEAD')
  expect(report.findings).toMatchObject([
    { path: 'src/ui/details.ts', rule: 'architecture.private-import' },
    { path: 'src/ui/other.ts', rule: 'architecture.forbidden-import' },
    {
      path: ui,
      line: 1,
      rule: 'architecture.forbidden-import',
      confidence: 'confirmed',
      evidence: expect.stringContaining('src/db/prices.ts'),
    },
  ])
})

it('B · identifies a substantial rewrite and its exported API without assuming intent', async () => {
  checkout()
  const path = 'src/orders/delivery.ts'
  put(
    path,
    `export function delivery(country: string, weight: number, urgent: boolean): number {
    const zones = new Map([
      ['IN', 300],
      ['NP', 600],
    ])
    if (weight > 10) throw Error('Too heavy')
    const floor = zones.get(country) ?? 1400
    const blocks = Math.ceil(weight)
    const surcharge = blocks * 100
    const amount = floor + surcharge
    const fee = urgent ? 250 : 50
    const tax = amount * 0.05
    const charge = amount + fee + tax
    const rounded = Math.round(charge)
    return rounded
  }`,
  )
  const review = await json(0, 'review', '--base', 'main', '--scope', 'src/ui/**')
  expect(review.findings).toContainEqual(
    expect.objectContaining({
      path,
      rule: 'review.rewrite',
      confidence: 'potential',
      evidence: expect.stringMatching(/normalized lines.*delivery/),
    }),
  )
  expect(review.findings).toContainEqual(expect.objectContaining({ rule: 'review.out-of-scope' }))
})

it('C · links a renamed copy to the existing business function', async () => {
  checkout()
  put(
    'src/orders/estimate.ts',
    get(orders).replace('quote', 'estimate').replaceAll('subtotal', 'amount').replace('0.9', '0.8'),
  )
  const report = await json(0, 'review')
  expect(report.findings).toMatchObject([
    {
      path: 'src/orders/estimate.ts',
      line: 3,
      rule: 'duplication.near',
      evidence: expect.stringContaining(orders + ':3'),
    },
  ])
})

it('D · gives a fresh agent focused instructions, decision evidence and existing code', async () => {
  checkout()
  const { text } = await cli('context', '--changes', '--focus', ui)
  for (const term of [
    'Calculate quotes',
    '0001-pricing.md',
    'Keep persistence out',
    'Orders team',
    'Temporary legacy',
    'integer cents',
    'codeguard check',
    'Add a member discount',
    orders + ':3',
    'Preserve',
  ])
    expect(text).toContain(term)
})

it('E · accepts a small scoped edit without noisy signals', async () => {
  checkout()
  put(ui, get(ui).replace('false', 'true'))
  const result = await json(
    0,
    'review',
    '--scope',
    ui,
    '--scope',
    'tests/**',
    '--trusted-base',
    'main',
  )
  expect(result.findings).toEqual([])
  expect(result.checks).toContainEqual(expect.objectContaining({ id: 'policy', status: 'passed' }))
  expect((await json(0, 'check')).findings).toEqual([])
})

it('F · applies the prior policy even when the change disables checks, excludes source or deletes policy', async () => {
  checkout()
  const original = get(configFile)
  put(ui, violation)
  put(
    configFile,
    JSON.stringify({ version: 1, exclude: ['src/**'], checks: { boundaries: false } }),
  )
  git('add', '.')
  put(configFile, original)
  const staged = await json(1, 'review', '--staged')
  for (const rule of ['policy.changed', 'architecture.forbidden-import'])
    expect(staged.findings).toContainEqual(expect.objectContaining({ rule, severity: 'error' }))
  unlinkSync(join(root, configFile))
  expect((await json(1, 'check')).findings).toContainEqual(
    expect.objectContaining({ rule: 'policy.changed' }),
  )
  put(configFile, '{"version":1}')
  baseline()
  const report = await json(1, 'review', '--trusted-base', 'HEAD~1')
  expect(report.summary.error).toBe(2)
  expect(report.checks[0].detail).toContain('Trusted revision')
})

it('fails closed when trusted policy is unavailable and rejects unsafe combinations', async () => {
  put('a.ts', 'export {}')
  baseline()
  expect((await json(3, 'review', '--trusted-base', 'HEAD')).error).toContain('unavailable')
  await json(3, 'check', '--trusted-base', 'missing')
  await json(2, 'check', '--trusted-base', 'main', '--allow-exec')
  await json(2, 'review', '--scope', '../outside')
  expect((await json(0, 'check')).checks[0]).toMatchObject({ id: 'policy', status: 'skipped' })
})

it('protects signatures, catches removed exports, checks renamed paths and preserves staged contents', async () => {
  checkout()
  put(orders, get(orders).replace('member: boolean', 'member: string'))
  git('add', orders)
  put(orders, get(orders).replace('export function quote', 'function quote'))
  const result = await json(1, 'review', '--staged')
  expect(result.findings).toContainEqual(
    expect.objectContaining({ rule: 'contracts.changed', path: orders, line: 3 }),
  )
  const edited = await json(1, 'review')
  for (const rule of ['contracts.missing', 'review.removed-export'])
    expect(edited.findings).toContainEqual(expect.objectContaining({ rule }))
  git('mv', 'src/orders/delivery.ts', 'src/db/delivery.ts')
  const moved = await json(1, 'review', '--staged', '--scope', 'src/db/**', '--scope', orders)
  for (const rule of ['review.recreated', 'review.protected-module', 'review.out-of-scope'])
    expect(moved.findings).toContainEqual(expect.objectContaining({ rule }))
})

it('offers a read-only first scan without JSON setup, then previews findings in init', async () => {
  put(ui, violation)
  put('src/db/prices.ts', 'export const prices=[]')
  put('src/all.ts', "import './more.js'")
  put('src/more.ts', "import './all.js'")
  const before = git('status', '--porcelain', '-uall')
  const result = await cli('check')
  expect(result.code).toBe(0)
  expect(result.text).toContain('architecture.direct-storage')
  expect(result.text).toContain('cycles.dependency')
  expect(result.text).toContain('codeguard init')
  expect(git('status', '--porcelain', '-uall')).toBe(before)
  const init = await json(0, 'init', '--dry-run')
  expect(init.findings).toHaveLength(2)
})

it('keeps review static and blocks all integrations when policy changes, even with explicit execution', async () => {
  const config = {
    version: 1,
    checks: { documentation: false },
    commands: [
      {
        id: 'test',
        executable: 'node',
        args: ['-e', 'require("fs").writeFileSync("unexpected","1")'],
      },
    ],
    security: { gitleaks: true },
  }
  put(configFile, JSON.stringify(config))
  baseline()
  const reviewed = await json(0, 'review', '--trusted-base', 'main')
  put(configFile, JSON.stringify({ ...config, commands: [] }))
  const blocked = await json(1, 'check', '--allow-exec')
  for (const report of [reviewed, blocked]) {
    for (const id of ['command.test', 'security.gitleaks'])
      expect(report.checks).toContainEqual(expect.objectContaining({ id, status: 'skipped' }))
  }
  expect(existsSync(join(root, 'unexpected'))).toBe(false)
})
