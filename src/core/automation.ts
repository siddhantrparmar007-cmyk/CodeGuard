import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, realpathSync } from 'node:fs'
import os from 'node:os'
import { isAbsolute, join, relative, sep } from 'node:path'

// Metadata that authorizes a background task must never come from the checkout.
export function automationDirectory(root: string, create = false) {
  const canonical = process.platform === 'win32' ? root.toLowerCase() : root
  const key = createHash('sha256').update(canonical).digest('hex')
  let current = realpathSync.native(os.homedir())
  for (const segment of ['.codeguard', 'automation', key]) {
    current = join(current, segment)
    const local = relative(root, current)
    if (!isAbsolute(local) && local !== '..' && !local.startsWith('..' + sep)) {
      throw new Error(
        'Cannot keep private CodeGuard state inside the project. Use a separate worktree.',
      )
    }
    if (create) mkdirSync(current, { recursive: true, mode: 0o700 })
    const entry = lstatSync(current, { throwIfNoEntry: false })
    if (entry && (!entry.isDirectory() || entry.isSymbolicLink()))
      throw new Error('CodeGuard state requires regular directories outside the worktree.')
  }
  return current
}
