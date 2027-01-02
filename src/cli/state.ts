import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { agentSchema } from '../config/index.js'
import { readFileSafe, replaceFile } from '../core/files.js'
import { redact } from '../core/text.js'
import type { Finding } from '../core/types.js'
import type { makeReport } from '../reporting/report.js'

const activation = z.strictObject({
  id: z.uuid(),
  agents: z.array(agentSchema),
  preCommit: z.boolean(),
  scope: z.array(z.string()).optional(),
})
export type Activation = z.infer<typeof activation>
export type LastScan = {
  startedAt: number
  at: string
  durationMs: number
  cpuMs: number
  rssBytes: number
  sourceCount: number
  summary: ReturnType<typeof makeReport>['summary']
  cache: { hits: number; misses: number; size: number }
  findings: Finding[]
  imports: number
  declaredLinks: number
  savedMap: string
  baseline: string
  degraded: boolean
  changeCount: number
  briefing: string[]
  session: string
}
export function readState<T>(dir: string, name: string): T | undefined {
  const raw = readFileSafe(dir, name)
  if (raw === undefined) return
  try {
    return JSON.parse(raw) as T
  } catch {
    throw new Error('Unreadable local CodeGuard state. Check ' + name + '.')
  }
}

export function settings(dir: string) {
  const raw = readState<unknown>(dir, 'activation.json')
  if (raw === undefined) return
  const parsed = activation.safeParse(raw)
  if (!parsed.success)
    throw new Error('Invalid local automation settings. Disable and enable CodeGuard again.')
  return parsed.data
}

// Status and disable must still work when a local activation file is damaged.
export function activationState(dir: string) {
  try {
    return { active: settings(dir) }
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : 'Invalid local automation settings. Check activation.json.',
    }
  }
}
export function writeState(dir: string, name: string, value: unknown) {
  replaceFile(
    dir,
    name,
    JSON.stringify(value, (_key, v: unknown) => (typeof v === 'string' ? redact(v) : v)) + '\n',
  )
}
export function removeState(dir: string, name: string) {
  rmSync(join(dir, name), { force: true })
}

export function owner(dir: string) {
  const record = readState<{ pid: number; session: string }>(dir, 'worker.json')
  if (!record || !Number.isSafeInteger(record.pid) || record.pid < 1) return
  // Signal zero only checks liveness. Never signal a PID read from disk to stop a process.
  try {
    process.kill(record.pid, 0)
    return record
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
  }
}
export function lastScan(dir: string, session: string) {
  const scan = readState<LastScan>(dir, 'scan.json')
  return scan?.session === session ? scan : undefined
}
export function item(f: Finding) {
  return `${f.path}${f.line ? ':' + f.line : ''} · ${f.rule} [${f.confidence}] · ${f.evidence} → ${f.suggestion}`
}
