import { fork } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { dirname } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { lastScan, owner, readState, removeState, settings, writeState } from './state.js'

export async function startMonitor(root: string, dir: string, session: string) {
  if (owner(dir)?.session === session) return
  if (readState(dir, 'worker.json') && !owner(dir)) removeState(dir, 'worker.json')
  if (settings(dir)?.id !== session) return
  // Use an absolute, packaged entry point. No shell, package manager or user script.
  const child = fork(new URL('./worker.js', import.meta.url), [root, session], {
    cwd: dirname(process.execPath),
    detached: true,
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    execArgv: [],
  })
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(done, 20000)
    let finished = false
    function done() {
      if (finished) return
      finished = true
      clearTimeout(timer)
      child.channel?.unref()
      child.unref()
      if (owner(dir)?.session === session) resolve()
      else reject(new Error('Monitor did not start. Run codeguard doctor and retry enable.'))
    }
    child.once('message', done)
    child.once('error', done)
    child.once('exit', done)
  })
}

export async function stopMonitor(dir: string) {
  // The worker checks this consent file independently, including during scans.
  removeState(dir, 'activation.json')
  for (let i = 0; i < 80 && owner(dir); i++) await wait(100)
  if (owner(dir)) return false
  for (const name of ['worker.json', 'refresh.json', 'scan.json', 'error.json', 'observed.md'])
    removeState(dir, name)
  return true
}

export async function requestReview(dir: string, session: string) {
  const before = Date.now()
  writeState(dir, 'refresh.json', randomUUID())
  for (let i = 0; i < 80; i++) {
    await wait(100)
    if (settings(dir)?.id !== session || !owner(dir)) return
    const latest = lastScan(dir, session)
    if (latest && latest.startedAt >= before) return latest
  }
}
