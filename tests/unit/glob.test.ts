import { posix } from 'node:path'
import { expect, it } from 'vitest'
import { matchesGlob } from '../../src/core/glob.js'

it('matches supported positive globs and requires explicit hidden path segments', () => {
  const files = [
    'root.ts',
    'src',
    'src/ui/a.ts',
    'src/ui/admin/ab.ts',
    'src/ui/v2/report.test.ts',
    'src/foo+bar.js',
    'src/.hidden/a.ts',
    '.github/workflows/ci.yml',
    '.env',
    'packages/api/node_modules/example/dist/client.js',
  ]
  const patterns = [
    '*',
    '**',
    '**/*',
    'src/**',
    'src/**/a?.ts',
    'src/ui/?.ts',
    'src/*/a*.ts',
    'src/**/*.test.*',
    'src/**/ui/**/admin/**',
    'src/foo+bar.js',
    'src/**/.hidden/**',
    '.github/**/*',
    '**/.env',
    '**/node_modules/**',
  ]
  for (const file of files) {
    for (const pattern of patterns) {
      expect(matchesGlob(file, pattern), `${file} against ${pattern}`).toBe(
        posix.matchesGlob(file, pattern),
      )
    }
  }
})

it('keeps repository paths case-sensitive and treats punctuation literally on every platform', () => {
  expect(matchesGlob('src/Admin/a.ts', 'src/a*/**')).toBe(false)
  expect(matchesGlob('src/fooXts', 'src/*.ts')).toBe(false)
  expect(matchesGlob('src/foo+bar.js', 'src/foo+*.js')).toBe(true)
  expect(matchesGlob('src/foo+bar.js', 'src/foo+*.JS')).toBe(false)
  expect(matchesGlob('src/nested/b.ts', 'src/*.ts')).toBe(false)
  expect(matchesGlob('ui/a.ts', 'ui/**/a.ts')).toBe(true)
})

it('handles repeated wildcard runs and long paths without unbounded recursion', () => {
  expect(matchesGlob('a'.repeat(3000), '*a'.repeat(16) + 'z')).toBe(false)
  expect(matchesGlob('x/'.repeat(2000) + 'end.ts', '**/x/**/end.ts')).toBe(true)
  expect(matchesGlob('x/'.repeat(2000) + '.end.ts', '**/x/**/end.ts')).toBe(false)
})
