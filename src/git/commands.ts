import { spawnSync } from 'node:child_process'
import { dirname } from 'node:path'
import { decodeText, MAX_BYTES } from '../core/files.js'
import { language, supportsImports } from '../core/languages.js'

const maxOutput = 32 * 1024 * 1024

export function git(root: string, args: string[], input?: string, allowMissing = false): Buffer {
  const result = spawnSync(
    'git',
    [
      '--no-pager',
      '--no-optional-locks',
      '--no-replace-objects',
      '-c',
      'core.fsmonitor=false',
      '-c',
      'core.hooksPath=/dev/null',
      '-C',
      root,
      ...args,
    ],
    {
      // On Windows executable lookup can search the child cwd before PATH.
      cwd: dirname(process.execPath),
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_NO_LAZY_FETCH: '1',
        GIT_ALLOW_PROTOCOL: '',
      },
      input,
      shell: false,
      windowsHide: true,
      timeout: 15_000,
      maxBuffer: maxOutput,
    },
  )
  if (result.error && 'code' in result.error && result.error.code === 'ENOENT') {
    throw new Error('Git unavailable. Install Git and check PATH.')
  }
  if (result.error)
    throw new Error('Git execution failed. Check permissions, timeout and output limits.')
  if (allowMissing && result.status === 1) return Buffer.alloc(0)
  if (result.status !== 0) {
    // Git stderr can include arbitrary repository data.
    throw new Error(
      'Git command failed. Check the working tree, repository access and local objects.',
    )
  }
  return result.stdout
}

export function records(data: Buffer): string[] {
  if (!data.length) return []
  if (data.at(-1) !== 0) throw new Error('Incomplete Git output.')
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
    .decode(data.subarray(0, -1))
    .split('\0')
}

// --no-ext-diff and --no-textconv alone still allow clean and process filters
// when Git compares files in the working tree. Override each known filter.
export function disableFilters(root: string): string[] {
  const keys = records(
    git(
      root,
      [
        'config',
        '--name-only',
        '-z',
        '--get-regexp',
        '^filter\\..*\\.(clean|smudge|process|required)$',
      ],
      undefined,
      true,
    ),
  )
  return [...new Set(keys)].flatMap((key) => {
    if (!/^filter\.[\w./-]+\.(clean|smudge|process|required)$/.test(key)) {
      throw new Error('Unsupported Git filter name. Cannot safely inspect the working tree.')
    }
    return ['-c', key + (key.endsWith('.required') ? '=false' : '=')]
  })
}

/** Read the captured index by object id, never by a user-controlled revision or file path. */
export function blobReader(root: string, blobs: Map<string, string>) {
  // Batch adjacent source files to amortize process startup during staged scans.
  const source = [...blobs.keys()].filter((path) => {
    const name = language(path)
    return name && supportsImports(name)
  })
  const positions = new Map(source.map((path, index) => [path, index]))
  let cache = new Map<string, string | undefined>()
  return (path: string): string | undefined => {
    const oid = blobs.get(path)
    if (!oid) return undefined
    if (!cache.has(oid)) {
      const position = positions.get(path)
      const ids =
        position === undefined
          ? [oid]
          : source.slice(position, position + 16).flatMap((name) => blobs.get(name) ?? [])
      cache = readBlobs(root, ids)
    }
    return cache.get(oid)
  }
}

function readBlobs(root: string, ids: string[]) {
  const sizes = git(root, ['cat-file', '--batch-check'], ids.join('\n') + '\n')
    .toString()
    .trim()
    .split('\n')
  const result = new Map<string, string | undefined>()
  const small = ids.filter((id, index) => {
    const [name, type, size] = sizes[index]?.split(' ') ?? []
    if (name !== id || type !== 'blob' || !size || !/^\d+$/.test(size)) {
      throw new Error('Missing or invalid Git blob.')
    }
    result.set(id, undefined)
    return Number(size) <= MAX_BYTES
  })
  if (!small.length) return result
  const bytes = git(root, ['cat-file', '--batch'], small.join('\n') + '\n')
  let offset = 0
  for (const id of small) {
    const end = bytes.indexOf(10, offset)
    const [name, type, size] = bytes.toString('ascii', offset, end).split(' ')
    offset = end + 1
    const next = offset + Number(size)
    if (end < 0 || name !== id || type !== 'blob' || bytes[next] !== 10) {
      throw new Error('Invalid Git blob data.')
    }
    result.set(id, decodeText(bytes.subarray(offset, next)))
    offset = next + 1
  }
  return result
}
