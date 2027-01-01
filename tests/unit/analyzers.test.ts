import { describe, expect, it } from 'vitest'
import { analyze } from '../../src/analyzers/index.js'
import { parseConfig } from '../../src/config/index.js'

const layers = [
  { name: 'ui', patterns: ['src/ui/**'], forbidImportsFrom: ['data'] },
  { name: 'data', patterns: ['src/data/**'] },
]
const policy = parseConfig({ version: 1, architecture: { layers } })
const defaults = parseConfig({ version: 1 })

function scan(snapshot: Record<string, string | undefined>, config = defaults, changed?: string[]) {
  return analyze(
    Object.keys(snapshot),
    (path) => snapshot[path],
    config,
    changed && new Set(changed),
  )
}

describe('source graph and policy', () => {
  it('reports every forbidden syntax with the original line number, ignoring comments and text', async () => {
    const source = [
      '// import "../data/db"',
      'const example = "require(\'../data/db\')"',
      'import type { Db } from "../data/db.js"',
      'import "../data/db"',
      'export * from "../data/db"',
      'export type { Db } from "../data/db"',
      'const db = require("../data/db")',
      'const lazy = import(`../data/db`)',
      'import myDb = require("../data/db")',
      'type T = import("../data/db").Db',
    ]
    const { edges, findings } = await scan(
      {
        'src/ui/button.tsx': source.join('\n'),
        'src/data/db.ts': 'export type Db = string',
      },
      policy,
    )
    expect(edges.map((edge) => edge.line)).toEqual([3, 4, 5, 6, 7, 8, 9, 10])
    expect(findings).toHaveLength(edges.length)
    for (const [i, finding] of findings.entries()) {
      expect(finding).toMatchObject({
        rule: 'architecture.forbidden-import',
        severity: 'error',
        confidence: 'confirmed',
        evidence: expect.stringContaining('src/data/db.ts'),
        path: 'src/ui/button.tsx',
        line: i + 3,
        explanation: expect.stringMatching(/ui.+data/),
        suggestion: expect.any(String),
      })
    }
  })

  it('resolves root aliases by exact match then longest prefix, directory indexes and JS substitutions', async () => {
    const config = parseConfig({
      version: 1,
      architecture: {
        layers,
        aliases: { '@/*': 'src/*', '@/lib/*': 'src/data/*', '@/lib/allowed': 'src/shared' },
      },
    })
    const { edges, findings } = await scan(
      {
        'src/ui/view.jsx': [
          'import "@/lib/allowed"',
          'import "@/lib/dao.mjs"',
          'require("@/lib/access.cjs")',
          'import("../data/")',
          'import "@org/external"',
          'import "node:path"',
        ].join('\n'),
        'src/shared/index.tsx': '',
        'src/data/dao.mts': '',
        'src/data/access.cts': '',
        'src/data/index.js': '',
      },
      config,
    )
    expect(edges.map((edge) => edge.to)).toEqual([
      'src/shared/index.tsx',
      'src/data/dao.mts',
      'src/data/access.cts',
      'src/data/index.js',
    ])
    expect(findings.map((finding) => finding.line)).toEqual([2, 3, 4])
  })

  it('keeps exceptions in the graph without exempting other targets', async () => {
    const config = parseConfig({
      version: 1,
      architecture: {
        layers,
        exceptions: [
          { from: 'src/ui/a.js', to: 'src/data/public.js', reason: 'Shared API, ADR 3' },
        ],
      },
    })
    const result = await scan(
      {
        'src/ui/a.js': 'import "../data/public"; import "../data/private";',
        'src/data/public.js': '',
        'src/data/private.js': '',
      },
      config,
    )
    expect(result.edges).toHaveLength(2)
    expect(result.findings).toHaveLength(1)
    expect(result.findings[0]?.evidence).toContain('private.js')
  })

  it('distinguishes directory shorthand and files with the same base name', async () => {
    const { edges } = await scan({
      'src/ui/view.ts': 'import ".."; import "../.."',
      'src.ts': '',
      'src/index.ts': '',
      'index.ts': '',
    })
    expect(edges.map((edge) => edge.to)).toEqual(['src/index.ts', 'index.ts'])
  })

  it('enforces all matching layer memberships with one violation per import', async () => {
    const config = parseConfig({
      version: 1,
      architecture: {
        layers: [
          { name: 'all', patterns: ['src/**'] },
          ...layers,
          { name: 'view', patterns: ['src/ui/**'], forbidImportsFrom: ['data'] },
        ],
      },
    })
    const result = await scan(
      { 'src/ui/view.ts': 'import "../data/db"', 'src/data/db.ts': '' },
      config,
    )
    expect(result.findings).toMatchObject([{ rule: 'architecture.forbidden-import' }])
  })

  it('reads a filtered snapshot once per source and preserves deterministic order', async () => {
    const read: string[] = []
    const result = await analyze(
      [
        'src/data/b.cjs',
        'src/data/a.cjs',
        'src/data/b.cjs',
        'dist/b.js',
        'lib/node_modules/p/index.js',
        'README.md',
      ],
      (path) => {
        read.push(path)
        return path.endsWith('b.cjs') ? 'require("./a.cjs")' : ''
      },
      policy,
    )
    expect(read).toEqual(['src/data/a.cjs', 'src/data/b.cjs'])
    expect(result.files).toEqual(read)
    expect(result.findings).toMatchObject([
      { rule: 'architecture.empty-layer', evidence: expect.stringContaining('"ui"') },
    ])
  })

  it('warns about incomplete resolution without printing specifiers or opening other paths', async () => {
    const result = await scan({
      'src/ui/a.ts': [
        'import("./missing?secret")',
        'import(secret)',
        'require("../../../secret")',
        'import "https://secret@example.org/x"',
        'import "../../dist/secret.js"',
        'require("@/secret")',
      ].join('\n'),
      'dist/secret.js': 'ignored',
    })
    expect(result.findings.map((f) => f.rule)).toEqual([
      'resolution.unresolved',
      'resolution.unsupported',
      'resolution.outside',
      'resolution.unsupported',
      'resolution.excluded',
      'resolution.unsupported',
    ])
    expect(JSON.stringify(result)).not.toContain('secret')
    expect(result.edges).toEqual([])
  })

  it('reports incomplete syntax and unavailable source without disclosing contents', async () => {
    const result = await scan({ 'a.ts': 'const secret = ', 'b.ts': undefined })
    expect(result.findings.map((finding) => finding.rule)).toEqual([
      'analysis.syntax',
      'analysis.unreadable',
    ])
    expect(JSON.stringify(result)).not.toContain('secret')
  })

  it('contains a parser nesting failure to one file and continues the scan', async () => {
    const result = await scan({
      'a.ts': '('.repeat(50_000),
      'b.ts': 'import "./c"',
      'c.ts': '',
    })
    expect(result.findings).toMatchObject([{ rule: 'analysis.complexity', path: 'a.ts' }])
    expect(result.edges).toMatchObject([{ from: 'b.ts', to: 'c.ts' }])
  })

  it('retains resolved edges when individual checks are off', async () => {
    const config = parseConfig({
      version: 1,
      architecture: { layers },
      checks: { boundaries: false, resolution: false },
    })
    const result = await scan(
      { 'src/ui/main.js': 'require("../data"); import(plugin)', 'src/data/index.ts': '' },
      config,
    )
    expect(result.edges).toHaveLength(1)
    expect(result.findings).toEqual([])
  })
})

describe('quality signals', () => {
  it('uses the unchanged implementation as the baseline, even when the copy sorts first', async () => {
    const body = `{
      const entries = records.filter((record) => record.visible)
      const ordered = entries.sort(byDate)
      const titles = ordered.map((record) => record.title)
      return titles.join(", ")
    }`
    const { findings } = await scan(
      {
        'a.ts': 'const duplicate = () => ' + body,
        'z.ts': '\nfunction original() ' + body,
      },
      defaults,
      ['a.ts'],
    )
    expect(findings).toMatchObject([
      {
        rule: 'duplication.function',
        path: 'a.ts',
        line: 1,
        evidence: expect.stringContaining('z.ts:2'),
        confidence: 'potential',
      },
    ])
    expect(JSON.stringify(findings)).not.toContain('records')
  })

  it('ignores matching short boilerplate and never executes code', async () => {
    const fixture = 'throw new Error(); function getValue() { return 1 }'
    expect((await scan({ 'a.js': fixture, 'b.js': fixture })).findings).toEqual([])
  })

  it('only suggests possibly unused declarations for modules with known named consumers', async () => {
    const config = parseConfig({ version: 1, checks: { unusedExports: true } })
    const moduleText = 'export class Used {}\nexport function candidate() {}'
    const snapshot = {
      'src/main.ts': 'import { Used as Alias } from "./service"; import { Used } from "./index"',
      'src/service.ts': moduleText,
      'src/index.ts': moduleText,
      'src/standalone.ts': moduleText,
    }
    expect((await scan(snapshot, config)).findings).toMatchObject([
      {
        rule: 'unusedExports.named',
        confidence: 'potential',
        path: 'src/service.ts',
        line: 2,
      },
    ])
    for (const reference of [
      'import * as s from "./service"',
      'import("./service")',
      'export * from "./service"',
    ]) {
      expect((await scan({ ...snapshot, 'src/api.ts': reference }, config)).findings).toEqual([])
    }
  })
})
