import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createAnalysisCache } from '../analyzers/index.js'
import { automationDirectory } from '../core/automation.js'
import { replaceFile } from '../core/files.js'
import { repositoryRoot, reviewChanges } from '../git/index.js'
import { MAP_FILE, renderMap, summarize } from '../project/map.js'
import { projectContext } from '../project/context.js'
import { briefing } from './feedback.js'
import { observe } from './observe.js'
import { selectPolicy } from './policy.js'
import { evaluate, scan } from './scan.js'
import {
  owner,
  readState,
  removeState,
  settings,
  writeState,
  type Activation,
  type LastScan,
} from './state.js'

async function monitor(root: string, session: string) {
  const dir = automationDirectory(root)
  if (settings(dir)?.id !== session || owner(dir)) return
  // An exclusive lease also arbitrates two simultaneous agent restarts.
  const record = { pid: process.pid, session }
  writeFileSync(join(dir, 'worker.json'), JSON.stringify(record), { flag: 'wx', mode: 0o600 })
  process.on('exit', () => {
    if (owner(dir)?.pid === process.pid) removeState(dir, 'worker.json')
  })
  const cache = createAnalysisCache()
  let running = false
  let queued = false
  let failures = 0
  let retry: NodeJS.Timeout | undefined
  let request: string | undefined
  const observer = observe(root, () => void refresh())
  const poll = setInterval(() => {
    if (!active()) {
      clearTimeout(retry)
      observer.close()
      clearInterval(poll)
      return
    }
    const marker = readState<string>(dir, 'refresh.json')
    if (marker && request !== marker) {
      request = marker
      void refresh()
    }
  }, 700)
  function active() {
    if (!existsSync(join(root, '.git'))) return
    try {
      const current = settings(dir)
      return current?.id === session ? current : undefined
    } catch {
      // A damaged activation file or removed state directory stops this worker.
      return
    }
  }
  async function refresh() {
    if (running) {
      queued = true
      return
    }
    const options = active()
    if (!options) return
    running = true
    clearTimeout(retry)
    try {
      await measure(options)
      failures = 0
    } catch (error) {
      if (active()) {
        const code = (error as NodeJS.ErrnoException).code
        const reason =
          code && /^E[A-Z0-9_]{1,32}$/.test(code)
            ? code
            : error instanceof Error && error.name === 'RangeError'
              ? 'RangeError'
              : 'analysis'
        if (++failures <= 3) retry = setTimeout(() => void refresh(), 1000 * failures)
        writeState(dir, 'error.json', {
          session,
          at: new Date().toISOString(),
          message:
            'Scan failed (' +
            reason +
            '). Check Git, policy and permissions. Run codeguard review.',
        })
      }
    } finally {
      running = false
      if (queued) {
        queued = false
        setTimeout(() => void refresh(), 100)
      }
    }
  }
  async function measure(options: Activation) {
    const startedAt = Date.now()
    const started = performance.now()
    const cpu = process.cpuUsage()
    const { hits, misses } = cache
    if (repositoryRoot(root) !== root) throw new Error('Worktree moved.')
    const review = reviewChanges(root)
    const { files, read, hash } = review
    const policy = selectPolicy(root, files, read, false, hash)
    observer.sync(files, hash, policy.config.exclude)
    const snapshot = await scan(files, read, policy, review, cache)
    const { graph, changed } = snapshot
    const map = renderMap(summarize(graph), policy.config)
    const report = await evaluate(root, snapshot, map, { full: true, scope: options.scope })
    if (!active()) return
    const saved = read(MAP_FILE)?.replaceAll('\r\n', '\n')
    const rank = (path: string) => (changed?.has(path) ? 0 : 1)
    const weights = { error: 0, warning: 1, info: 2 }
    const findings = report.findings.sort(
      (a, b) => weights[a.severity] - weights[b.severity] || rank(a.path) - rank(b.path),
    )
    const { user, system } = process.cpuUsage(cpu)
    const declaredLinks = graph.edges.filter((e) => e.declared).length
    const result: LastScan = {
      startedAt,
      at: new Date().toISOString(),
      session,
      sourceCount: graph.files.length,
      cache: { hits: cache.hits - hits, misses: cache.misses - misses, size: cache.size },
      cpuMs: Math.round((user + system) / 1000),
      rssBytes: process.memoryUsage().rss,
      durationMs: Math.round(performance.now() - started),
      summary: report.summary,
      findings: findings.slice(0, 20).map((f) => ({
        ...f,
        path: f.path.slice(0, 420),
        evidence: f.evidence.slice(0, 480),
        suggestion: f.suggestion.slice(0, 400),
        explanation: f.explanation.slice(0, 320),
      })),
      imports: graph.edges.length - declaredLinks,
      declaredLinks,
      savedMap: saved === undefined ? 'missing' : map === saved ? 'current' : 'outdated',
      baseline: policy.check.detail ?? policy.check.status,
      changeCount: review.changes.length,
      briefing: briefing(
        projectContext(
          files,
          read,
          policy.config,
          policy.initialized,
          graph,
          review.changes,
          undefined,
          policy.check,
        ),
      ),
      degraded: observer.degraded(),
    }
    replaceFile(dir, 'observed.md', map)
    writeState(dir, 'scan.json', result)
    removeState(dir, 'error.json')
  }
  await refresh()
  process.send?.({ ready: true })
  if (process.connected) process.disconnect?.()
}

const [, , root, session] = process.argv
if (root && session && process.send) await monitor(root, session)
