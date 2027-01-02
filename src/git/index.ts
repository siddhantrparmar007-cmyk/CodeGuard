import { realpathSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { Change } from '../core/types.js'
import { readFileSafe } from '../core/files.js'
import { blobReader, disableFilters, git, records } from './commands.js'
import { assessChanges } from './risks.js'

export function repositoryRoot(cwd: string): string {
  const output = git(resolve(cwd), ['rev-parse', '--show-toplevel'])
  const root = new TextDecoder('utf-8', { fatal: true }).decode(output).replace(/\n$/, '')
  if (!root) throw new Error('Run CodeGuard inside a Git working tree.')
  // Windows can expose the same directory through a short (8.3) TEMP path
  // and a long Git worktree path. Resolve both through the OS before comparison.
  const canonicalRoot = realpathSync.native(root)
  const nested = relative(canonicalRoot, realpathSync.native(cwd))
  if (isAbsolute(nested) || nested === '..' || nested.startsWith('..' + sep))
    throw new Error('Git worktree does not contain the current directory.')
  return canonicalRoot
}

function worktree(root: string) {
  const tracked = records(git(root, ['ls-files', '-z', '--cached', '--deduplicate']))
  const deleted = new Set(records(git(root, ['ls-files', '-z', '--deleted'])))
  const others = records(git(root, ['ls-files', '-z', '--others', '--exclude-standard']))
  const files = [...new Set([...tracked.filter((path) => !deleted.has(path)), ...others])].sort()
  return { files, others, read: (path: string) => readFileSafe(root, path) }
}

export function workingFiles(root: string): string[] {
  return worktree(root).files
}

function indexSnapshot(root: string) {
  const blobs = new Map<string, string>()
  const files: string[] = []
  for (const record of records(git(root, ['ls-files', '-z', '--stage']))) {
    const match = /^(\d+) ([0-9a-f]+) 0\t(.+)$/s.exec(record)
    if (!match?.[2] || !match[3]) throw new Error('Resolve Git index conflicts before review.')
    files.push(match[3])
    if (match[1]?.startsWith('100')) blobs.set(match[3], match[2])
  }
  return { files, others: [], read: blobReader(root, blobs) }
}

export function revision(root: string, base?: string) {
  if (base !== undefined && (!base || /^-|[\0\r\n]/.test(base)))
    throw new Error('Invalid base revision.')
  const ref = (base ?? 'HEAD') + '^{commit}'
  const hash = git(
    root,
    ['rev-parse', '--verify', '--quiet', '--end-of-options', ref],
    undefined,
    true,
  )
    .toString()
    .trim()
  if (/^[0-9a-f]{40}$|^[0-9a-f]{64}$/.test(hash)) return hash
  if (base !== undefined)
    throw new Error('Base revision not found. Use an existing local branch or commit.')
  // Only an unborn branch can legitimately have no HEAD.
  git(root, ['symbolic-ref', '--quiet', 'HEAD'])
  return undefined
}

export function revisionSnapshot(root: string, hash: string) {
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(hash)) throw new Error('Invalid revision ID.')
  const blobs = new Map<string, string>()
  const files = new Set<string>()
  for (const row of records(git(root, ['ls-tree', '-r', '-z', '--full-tree', hash, '--']))) {
    const match = /^(\d+) (?:blob|commit) ([0-9a-f]+)\t(.+)$/s.exec(row)
    if (!match?.[2] || !match[3]) throw new Error('Cannot read the base file inventory.')
    files.add(match[3])
    if (match[1]?.startsWith('100')) blobs.set(match[3], match[2])
  }
  return { files, read: blobReader(root, blobs) }
}

const kinds = { A: 'added', M: 'modified', D: 'deleted', R: 'renamed', T: 'typechange' } as const

function diff(root: string, staged: boolean, hash: string | undefined) {
  const fields = records(
    git(root, [
      ...(staged ? [] : disableFilters(root)),
      'diff',
      '--raw',
      '-z',
      '--no-abbrev',
      '--no-ext-diff',
      '--no-textconv',
      '--ignore-submodules=all',
      '--find-renames',
      ...(staged ? ['--cached'] : []),
      ...(hash ? [hash] : []),
      '--',
    ]),
  )
  const changes = new Map<string, Change>()
  const old = new Map<string, string>()
  let i = 0
  while (i < fields.length) {
    const [from, to, before, , status] = fields[i++]?.slice(1).split(' ') ?? []
    const kind = Object.entries(kinds).find(([code]) => status?.startsWith(code))?.[1]
    const previousPath = kind === 'renamed' ? fields[i++] : undefined
    const path = fields[i++]
    if (!path || !kind || !from || !to || !before || !/^[0-9a-f]+$/.test(before)) {
      throw new Error('Unsupported Git change. Resolve any conflicts before review.')
    }
    const change: Change = { kind, path }
    if (previousPath) change.previousPath = previousPath
    if (from !== to && from.startsWith('100') && to.startsWith('100')) {
      change.modeChange = from + ' → ' + to
    }
    if (from.startsWith('100')) old.set(path, before)
    changes.set(path, change)
  }
  return { changes, old }
}

export function reviewChanges(root: string, options: { staged?: boolean; base?: string } = {}) {
  const { staged = false, base } = options
  if (staged && base !== undefined) throw new Error('Choose either --staged or --base.')
  const hash = revision(root, base)
  const { files, others, read } = staged ? indexSnapshot(root) : worktree(root)
  const { changes: byPath, old } =
    hash || staged
      ? diff(root, staged, hash)
      : { changes: new Map<string, Change>(), old: new Map<string, string>() }
  if (!hash && !staged) {
    for (const path of files) byPath.set(path, { path, kind: 'added' })
  }
  for (const path of others) {
    const restored = byPath.get(path)?.kind === 'deleted'
    byPath.set(path, { path, kind: restored ? 'modified' : 'untracked' })
  }
  const changes = [...byPath.values()].sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
  )
  const deleted = changes.flatMap((c) => (c.kind === 'deleted' ? [c.path] : (c.previousPath ?? [])))
  const previous = blobReader(root, old)
  const findings = assessChanges(changes, read, previous)
  return {
    previous,
    hash,
    changes,
    findings,
    files,
    read,
    deleted,
    mode: staged ? 'staged' : base === undefined ? 'working' : 'base',
  }
}

// git() forces a final core.hooksPath=/dev/null. Any earlier value belongs to
// the user's setup and must not be bypassed when offering a local Git hook.
export function defaultHooksDirectory(root: string) {
  const configured = records(git(root, ['config', '-z', '--get-all', 'core.hooksPath']))
  if (configured.length !== 1 || configured[0] !== '/dev/null') return
  const directory = git(root, ['rev-parse', '--absolute-git-dir']).toString().trimEnd()
  if (relative(join(root, '.git'), directory)) return
  return join(root, '.git', 'hooks')
}
export function trackedPaths(root: string) {
  return new Set(records(git(root, ['ls-files', '-z', '--cached', '--deduplicate'])))
}
