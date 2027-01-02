import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { expect, it } from 'vitest'

it('enables once, observes external edits, recovers sessions and disables without changing policy', async () => {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'codeguard-monitor-')))
  const root = join(base, 'test project'),
    home = join(base, 'home')
  const cli = resolve('dist/cli.js')
  mkdirSync(home)
  cpSync(resolve('examples/checkout'), root, { recursive: true })
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(home, 'none'),
  }
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, env, stdio: 'pipe' })
  function invoke(args: string[], input?: string) {
    const r = spawnSync(process.execPath, [cli, ...args, ...(input ? [] : ['--format', 'json'])], {
      cwd: root,
      env,
      input,
      encoding: 'utf8',
      timeout: 35000,
    })
    expect(r.status, r.stdout + ' ' + r.stderr).toBe(0)
    return JSON.parse(r.stdout)
  }
  function hook(event: string) {
    return invoke(
      ['hook', '--agents', 'claude'],
      JSON.stringify({ cwd: root, hook_event_name: event, tool_name: 'Edit' }),
    )
  }
  async function until(isReady: (report: ReturnType<typeof invoke>) => boolean) {
    for (let i = 0; i < 12; i++) {
      await wait(250)
      const scan = invoke(['status']).automation.lastScan
      if (scan && isReady(scan)) return scan
    }
    throw new Error('Expected a new automatic report')
  }
  const read = (p: string) => readFileSync(join(root, p), 'utf8')
  const put = (p: string, v: string) => writeFileSync(join(root, p), v)
  const file = 'src/ui/total.ts',
    map = 'docs/codeguard-map.md'
  const original = read(file),
    policy = read('codeguard.config.json')
  const start = ['enable', '--agents', 'claude']
  try {
    git('init', '-q')
    put('.gitignore', 'ignored/\n')
    git('add', '.')
    git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'base')
    expect(invoke([...start, '--dry-run']).automation.running).toBe(false)
    expect(existsSync(join(root, map))).toBe(false)
    const first = invoke(start).automation
    expect(first).toMatchObject({
      running: true,
      lastScan: { sourceCount: 5, savedMap: 'current' },
    })
    const saved = read(map)
    expect(invoke(start).automation.pid).toBe(first.pid)
    const context = hook('SessionStart').hookSpecificOutput.additionalContext
    expect(context).toContain('0001-pricing.md')
    expect(context).toContain('quote.ts:3')
    expect(invoke(['context', '--query', 'member discount']).inferred.implementations[0].path).toBe(
      'src/orders/quote.ts',
    )
    mkdirSync(join(root, 'ignored'))
    put('ignored/copy.ts', read('src/orders/quote.ts'))
    for (let i = 0; i < 9; i++) put(file, original + '\n'.repeat(i))
    put(
      file,
      "import '../db/prices.js'\n" +
        read('src/orders/quote.ts')
          .replace('./round.js', '../orders/round.js')
          .replace('function quote', 'function total'),
    )
    const report = await until((scan) => scan.summary.error > 0)
    expect(report.sourceCount).toBe(5)
    expect(report.savedMap).toBe('outdated')
    expect(report.findings).toContainEqual(
      expect.objectContaining({ rule: 'architecture.forbidden-import' }),
    )
    expect(report.findings).toContainEqual(
      expect.objectContaining({
        rule: 'duplication.function',
        evidence: expect.stringContaining('quote.ts:3'),
      }),
    )
    expect(hook('PostToolUse').hookSpecificOutput.additionalContext).toContain('quote.ts:3')
    expect(hook('PostToolUse')).toEqual({})
    put(file, original.replace('false', 'true'))
    expect(hook('PostToolUse').hookSpecificOutput.additionalContext).toContain('cleared')
    put('src/ui/other.ts', 'export const enabled=true')
    await until((s) => s.sourceCount === 6)
    renameSync(join(root, 'src/ui/other.ts'), join(root, 'src/ui/moved.ts'))
    await until((s) => s.briefing.join(' ').includes('moved.ts'))
    rmSync(join(root, 'src/ui/moved.ts'))
    await until((s) => s.sourceCount === 5)
    expect(read(map)).toBe(saved)
    expect(read('codeguard.config.json')).toBe(policy)
    expect(hook('SessionStart').hookSpecificOutput.additionalContext).toContain('quote.ts:3')
    const canonical = process.platform === 'win32' ? root.toLowerCase() : root
    const state = join(
      home,
      '.codeguard',
      'automation',
      createHash('sha256').update(canonical).digest('hex'),
    )
    writeFileSync(join(state, 'activation.json'), 'broken')
    expect(invoke(['status']).automation).toMatchObject({
      enabled: true,
      running: false,
      error: expect.stringContaining('activation.json'),
    })
    expect(hook('SessionStart')).toEqual({})
    expect(invoke(['disable']).automation.running).toBe(false)
    expect(existsSync(join(root, '.claude/settings.local.json'))).toBe(false)
    put('codeguard.config.json', 'broken')
    expect(invoke(['disable']).automation.running).toBe(false)
    expect(hook('SessionStart')).toEqual({})
    expect(read('codeguard.config.json')).toBe('broken')
  } finally {
    try {
      invoke(['disable'])
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 3 })
    }
  }
}, 150000)
