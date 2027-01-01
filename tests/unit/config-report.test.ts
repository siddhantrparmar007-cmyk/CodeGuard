import { expect, it } from 'vitest'
import { ConfigError, loadConfig, parseConfig } from '../../src/config/index.js'
import { decodeText, relativePath } from '../../src/core/files.js'
import { prose, redact } from '../../src/core/text.js'
import type { Finding } from '../../src/core/types.js'
import { exitCode, formatReport, makeReport } from '../../src/reporting/report.js'

it('defaults to static checks and disables executable integrations', () => {
  const config = loadConfig(undefined, false)
  expect(config.root).toBe('.')
  expect(config.commands).toEqual([])
  expect(config.security.npmAudit).toBe(false)
  expect(config.checks).toMatchObject({
    boundaries: true,
    documentation: true,
    unusedExports: false,
  })
  expect(() => loadConfig(undefined, true)).toThrow(ConfigError)
  expect(() => loadConfig('{"version":', true)).toThrow('invalid JSON')
})

it.each([
  [{ version: 2 }, 'version'],
  [{ root: '..' }, 'root'],
  [{ checks: { typo: true } }, 'typo'],
  [{ include: ['src/../**'] }, 'include.0'],
  [{ exclude: ['**/{a,b}/**'] }, 'exclude.0'],
  [{ commands: [{ id: 'script', executable: '/usr/bin/x' }] }, 'executable'],
  [
    {
      commands: [
        { id: 'x', executable: 'node' },
        { id: 'x', executable: 'node' },
      ],
    },
    'unique',
  ],
  [{ architecture: { aliases: { '@/*': '../../*' } } }, 'aliases'],
  [{ architecture: { aliases: { '@/*': 'src' } } }, 'wildcards'],
  [
    { architecture: { layers: [{ name: 'x', patterns: ['x/**'], forbidImportsFrom: ['y'] }] } },
    'forbidImportsFrom.0',
  ],
  [{ architecture: { exceptions: [{ from: 'a.ts', to: 'b.ts', reason: ' ' }] } }, 'reason'],
] as const)('rejects invalid policy with a field-specific message (%j)', (input, field) => {
  expect(() => parseConfig(Object.assign({ version: 1 }, input))).toThrow(field)
})

it('treats repository paths, binary data and terminal output as untrusted', () => {
  for (const path of [
    '',
    '..',
    'a/../b',
    '.git/config',
    '\\\\host\\share',
    'c:/test',
    'a:b',
    '/x',
    'a\nb',
    './x',
  ])
    expect(relativePath(path)).toBe(false)
  expect(relativePath('src/a & b;$(test).js')).toBe(true)
  expect(decodeText(Buffer.from([0xff]))).toBeUndefined()
  expect(decodeText(Buffer.from([0]))).toBeUndefined()
  expect(decodeText(Buffer.from('\uFEFFhello'))).toBe('hello')
  expect(redact('\u001b[31m password=example-value')).toBe(' [31m [redacted]')
  expect(prose('API_KEY=hidden')).toBeUndefined()
  expect(prose('Plain docs')).toBe('Plain docs')
})

const warning: Finding = {
  rule: 'test.warning',
  severity: 'warning',
  confidence: 'potential',
  path: 'z.ts',
  line: 4,
  evidence: 'Matching body',
  explanation: 'Possible duplication',
  suggestion: 'Compare the two functions',
}

it('orders findings, renders evidence, and prioritizes operational errors', () => {
  const report = makeReport(
    parseConfig({ version: 1 }),
    [{ id: 'a', status: 'skipped' }],
    [warning, { ...warning, path: 'a.ts' }],
    3,
  )
  expect(report.findings[0]?.path).toBe('a.ts')
  expect(report.summary).toMatchObject({ warning: 2, skipped: 1 })
  expect(report.exitCode).toBe(0)
  expect(exitCode([warning], [], 'warning')).toBe(1)
  expect(exitCode([warning], [{ id: 'test', status: 'unavailable' }], 'info')).toBe(3)
  expect(exitCode([], [{ id: 'test', status: 'failed' }], 'info')).toBe(3)
  expect(formatReport(report).join('\n')).toContain('z.ts:4')
  expect(formatReport(report)).toContain('  → Compare the two functions')
})
