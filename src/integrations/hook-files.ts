import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { automationDirectory } from '../core/automation.js'
import { createFile, fileState, MAX_BYTES, readFileSafe } from '../core/files.js'

export type HookMode = 'enable' | 'preview' | 'status' | 'disable'
type State = 'missing' | 'planned' | 'configured' | 'attention' | 'removed'
export type HookResult = { path: string; state: State; message: string }

// Never resolve a bare executable, checkout script or package-manager shim in a hook.
export function runtimePaths(root: string) {
  const node = realpathSync.native(process.execPath)
  const cli = join(fileURLToPath(new URL('../../', import.meta.url)), 'dist', 'cli.js')
  for (const file of [node, cli]) {
    const path = relative(root, file)
    if (!isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep)) {
      throw new Error('Install CodeGuard and Node outside the worktree before enabling hooks.')
    }
  }
  return { node, cli }
}

export function commandPath(path: string) {
  const value = process.platform === 'win32' ? path.replaceAll('\\', '/') : path
  if (!/^[\p{L}\p{N} _./:@+()-]+$/u.test(value)) {
    throw new Error('The installation path contains characters unsafe for a hook command.')
  }
  return '"' + value + '"'
}

function digest(text: string) {
  return createHash('sha256').update(text).digest('hex')
}

// Keep fingerprints and splice coordinates only. Agent settings may contain secrets.
export function ownership(root: string, name: string) {
  const directory = automationDirectory(root)
  const path = 'hook-' + name + '.json'
  const record = fileState(directory, path) === 'file' ? readFileSafe(directory, path) : undefined
  const data = record && JSON.parse(record)
  return {
    owned: Boolean(data),
    matches: (body: string) => data?.installed === digest(body),
    save(installed: string, original?: string, edits: Addition[] = []) {
      automationDirectory(root, true)
      createFile(
        directory,
        path,
        JSON.stringify({
          installed: digest(installed),
          original: original === undefined ? null : digest(original),
          ranges: edits.map(({ at, value }) => [at, value.length]),
        }),
      )
    },
    restore(body: string) {
      if (!data || data.installed !== digest(body)) throw new Error('Hook settings changed.')
      if (data.original === null) return undefined
      for (const [at, count] of data.ranges) body = body.slice(0, at) + body.slice(at + count)
      if (digest(body) !== data.original) throw new Error('Could not verify previous settings.')
      return body
    },
    forget() {
      unlinkSync(join(directory, path))
    },
  }
}

export type Addition = { at: number; value: string }

// Replacing a personal settings file with default permissions can expose its contents.
export function editSettings(
  root: string,
  path: string,
  original: string | undefined,
  updated?: string,
) {
  if (updated !== undefined && Buffer.byteLength(updated) > MAX_BYTES)
    throw new Error('Settings too large.')
  if (original === undefined) {
    if (updated !== undefined) createFile(root, path, updated)
    return
  }
  const file = join(root, path)
  const info = lstatSync(file)
  if (
    info.nlink !== 1 ||
    info.size !== Buffer.byteLength(original) ||
    readFileSafe(root, path) !== original
  )
    throw new Error('Cannot safely edit settings.')
  if (updated === undefined) return unlinkSync(file)
  const temp = file + '.' + randomUUID() + '.tmp'
  writeFileSync(temp, updated, { flag: 'wx', mode: info.mode & 0o600 })
  try {
    renameSync(temp, file)
  } catch (error) {
    unlinkSync(temp)
    throw error
  }
}
