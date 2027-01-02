import { lstatSync, watch, type FSWatcher } from 'node:fs'
import { join, posix, sep } from 'node:path'
import { matchesGlob } from '../core/glob.js'
import { regularFile, relativePath } from '../core/files.js'
import { revision, workingFiles } from '../git/index.js'

// Watch regular inventory directories only. Never descend recursively into vendor trees
// or links just to subscribe to events. Reconcile periodically for missed events,
// new empty folders, branch switches and systems with native watch limits.
export function observe(root: string, trigger: () => void) {
  const handles = new Map<string, FSWatcher>()
  let inventory = new Set<string>()
  let baseline: string | undefined
  let exclude: string[] = []
  let fingerprint = ''
  let degraded = false
  let pending = new Set<string>()
  let timer: NodeJS.Timeout | undefined
  let since = 0
  function enqueue(path: string) {
    pending.add(path)
    if (!timer) since = Date.now()
    clearTimeout(timer)
    timer = setTimeout(flush, Math.max(0, Math.min(450, since + 2500 - Date.now())))
  }
  function flush() {
    timer = undefined
    const changes = pending
    pending = new Set()
    if ([...changes].some((p) => !p || inventory.has(p))) return trigger()
    // Unknown paths may be ignored or generated. Ask Git before analyzing them.
    try {
      const files = workingFiles(root)
      if (files.length !== inventory.size || files.some((p) => !inventory.has(p))) trigger()
    } catch {
      trigger()
    }
  }
  function subscribe(dir: string) {
    try {
      const handle = watch(join(root, dir), (_event, filename) => {
        if (!filename) return enqueue('')
        const path = posix.join(dir, filename.split(sep).join('/'))
        if (!relativePath(path) || exclude.some((pattern) => matchesGlob(path, pattern))) return
        enqueue(path)
      })
      handle.on('error', () => {
        handle.close()
        handles.delete(dir)
        degraded = true
      })
      handles.set(dir, handle)
    } catch {
      degraded = true
    }
  }
  function stamp(files: string[]) {
    // Only stat files whose ancestors are regular directories.
    return files
      .map((path) => {
        if (!regularFile(root, path)) return path
        const st = lstatSync(join(root, path))
        return [path, st.mtimeMs, st.ctimeMs, st.size].join('\0')
      })
      .join('\n')
  }
  function sync(files: string[], hash: string | undefined, patterns: string[]) {
    baseline = hash
    exclude = patterns
    inventory = new Set(files)
    const dirs = new Set(['.'])
    for (const path of files) {
      let dir = posix.dirname(path)
      if (dirs.has(dir) || patterns.some((p) => matchesGlob(path, p)) || !regularFile(root, path))
        continue
      while (!dirs.has(dir)) {
        dirs.add(dir)
        dir = posix.dirname(dir)
      }
    }
    for (const [dir, h] of handles) {
      if (!dirs.has(dir)) {
        h.close()
        handles.delete(dir)
      }
    }
    degraded = false
    for (const dir of dirs) if (!handles.has(dir)) subscribe(dir)
    fingerprint = stamp(files)
  }
  const reconcile = setInterval(() => {
    try {
      if (degraded || baseline !== revision(root) || fingerprint !== stamp(workingFiles(root)))
        trigger()
    } catch {
      trigger()
    }
  }, 30000)
  return {
    sync,
    degraded: () => degraded,
    close() {
      clearInterval(reconcile)
      clearTimeout(timer)
      for (const h of handles.values()) h.close()
    },
  }
}
