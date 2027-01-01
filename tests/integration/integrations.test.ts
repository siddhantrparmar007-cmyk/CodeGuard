import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { parseConfig } from '../../src/config/index.js'
import { runIntegrations } from '../../src/integrations/index.js'

vi.mock('node:child_process', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:child_process')>()
  return { ...original, execFile: vi.fn(original.execFile) }
})

vi.mock('node:fs', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs')>()
  return { ...original, existsSync: vi.fn(original.existsSync) }
})

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'codeguard checks & tools '))
})
afterEach(() => {
  vi.resetAllMocks()
  rmSync(root, { recursive: true, force: true })
})

const security = { npmAudit: true }
const audit = parseConfig({ version: 1, security })

it('requires opt-in for Gitleaks and distinguishes matches from tool errors without leaking output', async () => {
  const config = parseConfig({ version: 1, security: { gitleaks: true } })
  expect((await runIntegrations(root, config, false)).checks[0]?.status).toBe('skipped')
  expect(execFile).not.toHaveBeenCalled()
  const actual = await vi.importActual<typeof import('node:child_process')>('node:child_process')
  for (const [code, status] of [
    [0, 'passed'],
    [42, 'findings'],
    [1, 'failed'],
    [126, 'failed'],
    [-1, 'unavailable'],
  ] as const) {
    vi.mocked(execFile).mockImplementationOnce((_file, _args, options, callback) =>
      code < 0
        ? actual.execFile('codeguard-no-such-gitleaks', [], options, callback)
        : actual.execFile(
            process.execPath,
            ['-e', 'console.log("private-value");process.exitCode=' + code],
            options,
            callback,
          ),
    )
    const result = await runIntegrations(root, config, true)
    expect(vi.mocked(execFile).mock.calls.at(-1)?.[1]).toEqual(
      expect.arrayContaining(['dir', '--exit-code=42', '--redact=100', root]),
    )
    expect(result.checks[0]?.status).toBe(status)
    expect(result.findings).toHaveLength(code === 42 ? 1 : 0)
    expect(JSON.stringify(result)).not.toContain('private-value')
  }
})

it('executes nothing without explicit authorization, including configured checks', async () => {
  const configured = parseConfig({
    version: 1,
    security,
    commands: [{ id: 'lint', executable: 'node' }],
  })
  const { checks } = await runIntegrations(root, configured, false)
  expect(checks.map((check) => check.status)).toEqual(['skipped', 'skipped'])
  expect(execFile).not.toHaveBeenCalled()
})

it('runs argv directly, suppresses sensitive output and distinguishes failing from missing commands', async () => {
  const argument = 'x && echo secret-value > marker'
  const config = parseConfig({
    version: 1,
    commands: [
      {
        id: 'lint',
        executable: 'node',
        args: ['-e', 'process.exit(process.argv[1].includes("&&") ? 0 : 5)', argument],
      },
      {
        id: 'typecheck',
        executable: 'node',
        args: ['-e', 'console.error("secret-value"); process.exitCode=3'],
      },
      { id: 'missing', executable: 'codeguard-no-such-program' },
    ],
  })
  const result = await runIntegrations(root, config, true)
  expect(result.checks.map((check) => check.status)).toEqual(['passed', 'failed', 'unavailable'])
  expect(result.checks[1]?.detail).toContain('code 3')
  expect(JSON.stringify(result)).not.toContain('secret-value')
  expect(existsSync(join(root, 'marker'))).toBe(false)
})

it('enforces time and output limits on actual subprocesses', async () => {
  const config = parseConfig({
    version: 1,
    commands: [
      { id: 'slow', executable: 'node', args: ['-e', 'setTimeout(()=>{}, 10000)'], timeoutMs: 100 },
      { id: 'large', executable: 'node', args: ['-e', 'console.log("x".repeat(3*1024*1024))'] },
    ],
  })
  const { checks } = await runIntegrations(root, config, true)
  expect(checks[0]).toMatchObject({
    status: 'failed',
    detail: expect.stringContaining('timed out'),
  })
  expect(checks[1]).toMatchObject({ status: 'failed', detail: expect.stringContaining('2 MiB') })
})

it('refuses unsafe executable paths and symlinked npm inputs', async () => {
  mkdirSync(join(root, 'real'))
  writeFileSync(join(root, 'real', 'tool'), '')
  symlinkSync(join(root, 'real'), join(root, 'bin'), 'junction')
  writeFileSync(join(root, 'package.json'), '{}')
  symlinkSync(join(root, 'real'), join(root, 'npm-shrinkwrap.json'), 'junction')
  const config = parseConfig({
    version: 1,
    security,
    commands: [{ id: 'linked', executable: 'bin/tool' }],
  })
  const { checks } = await runIntegrations(root, config, true)
  expect(checks.map((check) => check.status)).toEqual(['unavailable', 'failed'])
  expect(execFile).not.toHaveBeenCalled()
})

it('fails explicitly when there is no npm lockfile', async () => {
  writeFileSync(join(root, 'package.json'), '{}')
  expect((await runIntegrations(root, audit, true)).checks[0]?.status).toBe('failed')
  expect(execFile).not.toHaveBeenCalled()
})

// Substitute a local process only at the registry boundary. Never run a real network audit.
async function scan(output: string, code: number | 'missing') {
  writeFileSync(join(root, 'package.json'), '{}')
  writeFileSync(join(root, 'package-lock.json'), '{}')
  const actual = await vi.importActual<typeof import('node:child_process')>('node:child_process')
  if (process.platform === 'win32') vi.mocked(existsSync).mockReturnValueOnce(true)
  vi.mocked(execFile).mockImplementationOnce((_file, _args, options, callback) => {
    if (code === 'missing') return actual.execFile('codeguard-no-such-npm', [], options, callback)
    return actual.execFile(
      process.execPath,
      [
        '-e',
        'console.log(process.argv[1]);process.exitCode=Number(process.argv[2])',
        output,
        String(code),
      ],
      options,
      callback,
    )
  })
  const result = await runIntegrations(root, audit, true)
  expect(vi.mocked(execFile).mock.calls.at(-1)?.[1]).toEqual(
    expect.arrayContaining([
      'audit',
      '--prefix=.',
      '--json',
      '--package-lock-only',
      '--ignore-scripts',
      '--audit-level=info',
    ]),
  )
  return result
}

function report(high: number) {
  return JSON.stringify({
    auditReportVersion: 2,
    vulnerabilities: high ? { 'secret-value': { severity: 'high' } } : {},
    metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high, critical: 0, total: high } },
  })
}

it('reports only validated npm audit results and omits raw registry output', async () => {
  expect((await scan(report(0), 0)).checks[0]?.status).toBe('passed')
  const result = await scan(report(1), 1)
  expect(result.checks[0]?.status).toBe('findings')
  expect(result.findings[0]).toMatchObject({
    path: 'package-lock.json',
    severity: 'error',
    evidence: expect.stringContaining('1 high'),
  })
  expect(JSON.stringify(result)).not.toContain('secret-value')
})

it('distinguishes missing npm, errors and inconsistent scanner reports', async () => {
  expect((await scan('', 'missing')).checks[0]?.status).toBe('unavailable')
  for (const output of ['secret-value', '{"error":"secret-value"}', report(0), report(2)]) {
    const result = await scan(output, 1)
    expect(result.checks[0]?.status).toBe('failed')
    expect(JSON.stringify(result)).not.toContain('secret-value')
    expect(result.findings).toEqual([])
  }
})
