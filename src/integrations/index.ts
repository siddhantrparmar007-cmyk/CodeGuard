import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import type { Config } from '../config/index.js'
import { fileState, regularFile } from '../core/files.js'
import type { Check, Finding } from '../core/types.js'

type Execution =
  | { status: 'exited'; code: number; stdout: string }
  | { status: 'failed' | 'unavailable'; detail: string }

const unavailable = {
  status: 'unavailable',
  detail: 'Executable unavailable. Check the installation and PATH.',
} as const

async function execute(
  root: string,
  executable: string,
  args: string[],
  timeout: number,
): Promise<Execution> {
  // Never route Windows npm.cmd through a shell. Use the CLI bundled with Node.
  if (executable === 'npm' && process.platform === 'win32') {
    const cli = join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js')
    if (!existsSync(cli)) return unavailable
    executable = 'node'
    args = [cli, ...args]
  }
  const file = executable === 'node' ? process.execPath : executable
  const options = {
    cwd: root,
    shell: false,
    windowsHide: true,
    timeout,
    killSignal: 'SIGKILL' as const,
    maxBuffer: 2 * 1024 * 1024,
  }
  // Only the audit parser consumes stdout. Raw errors can contain argv and credentials.
  try {
    if (executable.includes('/') && !regularFile(root, executable)) return unavailable
    return await new Promise<Execution>((resolve) => {
      const child = execFile(file, args, options, (error, stdout) => {
        if (!error) {
          resolve({ status: 'exited', code: 0, stdout })
        } else if (typeof error.code === 'number') {
          resolve({ status: 'exited', code: error.code, stdout })
        } else if (error.code === 'ENOENT') {
          resolve(unavailable)
        } else if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
          resolve({ status: 'failed', detail: 'Output exceeded 2 MiB.' })
        } else {
          resolve({
            status: 'failed',
            detail: error.killed ? 'Command timed out.' : 'Command failed to run.',
          })
        }
      })
      child.stdin?.end()
    })
  } catch {
    return { status: 'failed', detail: 'Could not start command.' }
  }
}

const count = z.number().int().nonnegative()
const auditReport = z.object({
  auditReportVersion: z.literal(2),
  error: z.never().optional(),
  vulnerabilities: z.record(z.string(), z.unknown()),
  metadata: z.object({
    vulnerabilities: z.object({
      info: count,
      low: count,
      moderate: count,
      high: count,
      critical: count,
      total: count,
    }),
  }),
})

function auditInputs(root: string): string | undefined {
  if (!regularFile(root, 'package.json')) return
  fileState(root, '.npmrc')
  const lock =
    fileState(root, 'npm-shrinkwrap.json') === 'file' ? 'npm-shrinkwrap.json' : 'package-lock.json'
  return regularFile(root, lock) ? lock : undefined
}

async function audit(root: string, findings: Finding[]): Promise<Check> {
  const id = 'security.npmAudit'
  let path
  try {
    path = auditInputs(root)
  } catch {
    return { id, status: 'failed', detail: 'Could not inspect npm audit inputs.' }
  }
  if (!path)
    return {
      id,
      status: 'failed',
      detail:
        'Expected regular package.json and package-lock.json or npm-shrinkwrap.json files at the root.',
    }
  const result = await execute(
    root,
    'npm',
    [
      'audit',
      '--prefix=.',
      '--json',
      '--package-lock-only',
      '--ignore-scripts',
      '--audit-level=info',
    ],
    60_000,
  )
  if (result.status !== 'exited') return { id, ...result }
  const invalid = {
    id,
    status: 'failed',
    detail:
      'npm audit failed or returned an invalid version 2 report. Check registry access and npm version.',
  } as const
  let input: unknown
  try {
    input = JSON.parse(result.stdout)
  } catch {
    return invalid
  }
  const report = auditReport.safeParse(input)
  if (!report.success) return invalid
  const { total, info, low, moderate, high, critical } = report.data.metadata.vulnerabilities
  if (
    total !== info + low + moderate + high + critical ||
    Object.keys(report.data.vulnerabilities).length !== total ||
    result.code !== (total === 0 ? 0 : 1)
  )
    return invalid
  if (!total) return { id, status: 'passed' }
  findings.push({
    rule: id,
    path,
    severity: critical + high > 0 ? 'error' : 'warning',
    confidence: 'confirmed',
    evidence: `npm audit reported ${total} affected packages (${critical} critical, ${high} high, ${moderate} moderate, ${low} low, ${info} info).`,
    explanation:
      'npm matched dependencies to advisories. Application exposure still requires review.',
    suggestion:
      'Review npm audit details locally, evaluate affected versions and test dependency updates.',
  })
  return { id, status: 'findings' }
}

// Use a distinct findings exit code. Keep raw matches and stderr out of reports.
async function secrets(root: string, findings: Finding[]): Promise<Check> {
  const id = 'security.gitleaks'
  const result = await execute(
    dirname(process.execPath),
    'gitleaks',
    ['dir', '--no-banner', '--redact=100', '--exit-code=42', '--ignore-gitleaks-allow', root],
    60_000,
  )
  if (result.status !== 'exited') return { id, ...result }
  if (result.code === 0)
    return { id, status: 'passed', detail: 'Directory scan only. Git history was not checked.' }
  if (result.code !== 42)
    return {
      id,
      status: 'failed',
      detail: 'Gitleaks failed. Check CLI version, configuration and file access.',
    }
  findings.push({
    rule: id,
    path: '.',
    severity: 'error',
    confidence: 'potential',
    evidence:
      'Gitleaks reported possible secrets in the working directory. Raw matches are withheld.',
    explanation: 'A match needs private review before these changes are shared.',
    suggestion:
      'Inspect the redacted Gitleaks report locally. Remove and rotate any exposed credentials.',
  })
  return { id, status: 'findings' }
}

export async function runIntegrations(
  root: string,
  config: Config,
  allowExec: boolean,
): Promise<{ checks: Check[]; findings: Finding[] }> {
  const checks: Check[] = []
  const findings: Finding[] = []
  const skipped = (id: string): Check => ({
    id,
    status: 'skipped',
    detail: 'Requires check --allow-exec with reviewed settings and no pending policy changes.',
  })
  for (const command of config.commands) {
    const id = 'command.' + command.id
    if (!allowExec) {
      checks.push(skipped(id))
      continue
    }
    const result = await execute(root, command.executable, command.args, command.timeoutMs)
    if (result.status !== 'exited') checks.push({ id, ...result })
    else if (result.code === 0) checks.push({ id, status: 'passed' })
    else
      checks.push({
        id,
        status: 'failed',
        detail: `Command exited with code ${result.code}. Run it locally for diagnostics.`,
      })
  }
  if (config.security.npmAudit)
    checks.push(allowExec ? await audit(root, findings) : skipped('security.npmAudit'))
  if (config.security.gitleaks)
    checks.push(allowExec ? await secrets(root, findings) : skipped('security.gitleaks'))
  return { checks, findings }
}
