import { isUtf8 } from 'node:buffer'
import {
  closeSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

export const MAX_BYTES = 1024 * 1024

export function relativePath(path: string) {
  return (
    !/[\\:\p{Cc}]/u.test(path) &&
    path
      .split('/')
      .every(
        (part) =>
          part !== '' &&
          part !== '.' &&
          part !== '..' &&
          !/^\.git$/i.test(part) &&
          (process.platform !== 'win32' ||
            (!/[ .]$/.test(part) && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part))),
      )
  )
}

// Inspect each ancestor before descending so neither discovery nor generation follows links.
function inspect(root: string, path: string, createParents = false) {
  if (!relativePath(path)) return 'unsafe'
  let current = root
  const parts = path.split('/')
  for (const [index, part] of parts.entries()) {
    current = join(current, part)
    const stat = lstatSync(current, { throwIfNoEntry: false })
    if (!stat) {
      if (!createParents || index === parts.length - 1) return 'missing'
      mkdirSync(current)
      continue
    }
    if (stat.isSymbolicLink()) return 'unsafe'
    if (index === parts.length - 1) return stat.isFile() ? 'file' : 'unsafe'
    if (!stat.isDirectory()) return 'unsafe'
  }
  return 'unsafe'
}

export function regularFile(root: string, relative: string): boolean {
  return inspect(root, relative) === 'file'
}

export function readFileSafe(root: string, relative: string): string | undefined {
  if (!regularFile(root, relative)) return undefined
  const fd = openSync(join(root, relative), 'r')
  try {
    const { size } = fstatSync(fd)
    if (size > MAX_BYTES) return undefined
    const buffer = Buffer.alloc(size)
    let offset = 0
    while (offset < size) {
      const bytes = readSync(fd, buffer, offset, size - offset, null)
      if (!bytes) return undefined
      offset += bytes
    }
    return decodeText(buffer)
  } finally {
    closeSync(fd)
  }
}

export function decodeText(buffer: Buffer): string | undefined {
  if (buffer.includes(0) || !isUtf8(buffer)) return undefined
  return buffer.toString('utf8').replace(/^\uFEFF/, '')
}

export function fileState(root: string, relative: string) {
  const state = inspect(root, relative)
  if (state === 'unsafe')
    throw new Error(
      `Unsafe path or symbolic link at ${relative}. Use regular files and directories.`,
    )
  return state
}

export function createFile(root: string, relative: string, content: string) {
  if (inspect(root, relative, true) !== 'missing')
    throw new Error(`Refusing to overwrite ${relative}.`)
  writeFileSync(join(root, relative), content, { flag: 'wx' })
}

// The caller has checked ownership and explicitly requested an update.
export function replaceFile(root: string, relative: string, content: string) {
  if (fileState(root, relative) === 'missing') return createFile(root, relative, content)
  const path = join(root, relative)
  const tmp = path + '.' + randomUUID() + '.tmp'
  writeFileSync(tmp, content, { flag: 'wx' })
  try {
    renameSync(tmp, path)
  } catch (error) {
    unlinkSync(tmp)
    throw error
  }
}
