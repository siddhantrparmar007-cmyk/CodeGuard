import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MAX_BYTES } from '../../src/core/files.js'
import { repositoryRoot, reviewChanges, workingFiles } from '../../src/git/index.js'

let root: string

function git(...args: string[]) {
  return execFileSync(
    'git',
    [
      '-c',
      'core.hooksPath=.no-hooks',
      '-c',
      'commit.gpgSign=false',
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.invalid',
      ...args,
    ],
    { cwd: root, encoding: 'utf8', stdio: 'pipe' },
  ).trim()
}

function put(path: string, text: string | Buffer) {
  writeFileSync(join(root, path), text)
}

beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'codeguard review-')))
  git('init', '-b', 'main')
  git('config', 'core.autocrlf', 'false')
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true, maxRetries: 3 })
})

it('resolves the root and distinguishes an empty branch, staged additions, ignored and untracked files', () => {
  mkdirSync(join(root, 'nested'))
  expect(repositoryRoot(join(root, 'nested'))).toBe(root)
  expect(reviewChanges(root).changes).toEqual([])
  expect(reviewChanges(root, { staged: true }).changes).toEqual([])
  put('.gitignore', 'ignored.ts\n')
  put('ignored.ts', 'ignored')
  put('src.ts', 'index')
  git('add', 'src.ts')
  put('src.ts', 'working')
  put('extra.ts', 'untracked')
  const working = reviewChanges(root)
  expect(working.changes).toEqual([
    { path: '.gitignore', kind: 'untracked' },
    { path: 'extra.ts', kind: 'untracked' },
    { path: 'src.ts', kind: 'added' },
  ])
  expect(working.read('src.ts')).toBe('working')
  expect(working.files).toEqual(workingFiles(root))
  const staged = reviewChanges(root, { staged: true })
  expect(staged.changes).toEqual([{ path: 'src.ts', kind: 'added' }])
  expect(staged.files).toEqual(['src.ts'])
  expect(staged.read('src.ts')).toBe('index')
  expect(staged.read('extra.ts')).toBeUndefined()
})

it('reviews an index snapshot, even after worktree edits, and preserves Git state', () => {
  put('original.ts', 'const x = 1')
  put('unit.test.ts', 'test')
  put('package.json', '{"dependencies":{"existing":"1"}}')
  put('launch.sh', '#!/bin/sh')
  git('add', '.')
  git('commit', '-m', 'base')
  const name = 'name ; $(echo 1) & x.ts'
  git('mv', 'original.ts', name)
  git('rm', 'unit.test.ts')
  git('update-index', '--chmod=+x', 'launch.sh')
  put(
    'package.json',
    '{"scripts":false,"description":null,"dependencies":{"existing":"2","one":"SECRET"},"peerDependencies":{"two":"2"}}',
  )
  git('add', 'package.json')
  put(name, 'changed again')
  put('package.json', '{"dependencies":{"existing":"3"}}')
  put('more.ts', 'untracked')
  const index = readFileSync(join(root, '.git/index'))
  const staged = reviewChanges(root, { staged: true })
  expect(staged.changes).toContainEqual({
    kind: 'renamed',
    previousPath: 'original.ts',
    path: name,
  })
  expect(staged.deleted).toEqual(['original.ts', 'unit.test.ts'])
  expect(staged.read(name)).toBe('const x = 1')
  expect(staged.files).not.toContain('more.ts')
  expect(staged.findings.map((f) => f.rule)).toEqual(
    expect.arrayContaining([
      'review.mode',
      'review.dependencies',
      'review.deleted-test',
      'review.configuration',
    ]),
  )
  expect(staged.findings.find((f) => f.rule === 'review.dependencies')?.evidence).toMatch(/^2 /)
  expect(JSON.stringify(staged)).not.toContain('SECRET')
  expect(reviewChanges(root).findings.map((f) => f.rule)).not.toContain('review.dependencies')
  expect(readFileSync(join(root, '.git/index')).equals(index)).toBe(true)
})

it('compares a local base in detached HEAD, includes worktree deletions, and rejects bad revisions', () => {
  put('auth.ts', 'first')
  put('index.ts', 'base')
  git('add', '.')
  git('commit', '-m', 'base')
  git('switch', '--detach')
  put('auth.ts', 'second')
  git('commit', '-am', 'change')
  expect(reviewChanges(root).changes).toEqual([])
  unlinkSync(join(root, 'index.ts'))
  const review = reviewChanges(root, { base: 'main' })
  expect(review.changes).toEqual([
    { path: 'auth.ts', kind: 'modified' },
    { path: 'index.ts', kind: 'deleted' },
  ])
  expect(review.files).toEqual(['auth.ts'])
  expect(review.findings.map((f) => f.rule)).toEqual(['review.sensitive', 'review.entry-point'])
  expect(() => reviewChanges(root, { base: 'missing' })).toThrow(/not found/)
  expect(() => reviewChanges(root, { base: '--output=unexpected' })).toThrow(/Invalid base/)
  expect(() => reviewChanges(root, { base: 'main', staged: true })).toThrow(/either/)
  expect(existsSync(join(root, 'unexpected'))).toBe(false)
})

it('suppresses clean filters, external diff helpers and text conversion', () => {
  put('src.ts', 'one')
  git('add', '.')
  git('commit', '-m', 'base')
  put('src.ts', 'two')
  put('.gitattributes', '*.ts filter=test diff=test\n')
  git('config', 'filter.test.clean', 'echo ran > marker; cat')
  git('config', 'filter.test.required', 'true')
  git('config', 'diff.test.textconv', 'echo ran > marker; cat')
  git('config', 'diff.external', 'echo ran > marker; cat')
  expect(reviewChanges(root).changes).toContainEqual({ kind: 'modified', path: 'src.ts' })
  expect(existsSync(join(root, 'marker'))).toBe(false)
})

it('reads bounded UTF-8 staged text and skips binary, symlink and oversized blobs', () => {
  put('a.ts', '\uFEFFπ\n')
  put('b.ts', Buffer.from([0xff]))
  put('c.ts', '\u0000binary')
  put('d.ts', 'x'.repeat(MAX_BYTES + 1))
  put('e.ts', '')
  put('package.json', '{"SECRET":')
  git('add', '.')
  git('update-index', '--add', '--cacheinfo', '120000,' + git('rev-parse', ':a.ts') + ',link.ts')
  const staged = reviewChanges(root, { staged: true })
  expect(staged.read('a.ts')).toBe('π\n')
  for (const name of ['b.ts', 'c.ts', 'd.ts', 'link.ts', '../outside'])
    expect(staged.read(name)).toBeUndefined()
  expect(staged.read('e.ts')).toBe('')
  expect(staged.findings.map((f) => f.rule)).toContain('review.manifest-unreadable')
  expect(JSON.stringify(staged)).not.toContain('SECRET')
})

it('reports unavailable Git separately from a repository error', () => {
  for (const key of Object.keys(process.env)) {
    if (key.toLowerCase() === 'path') vi.stubEnv(key, root)
  }
  expect(() => repositoryRoot(root)).toThrow(/Git unavailable/)
})
