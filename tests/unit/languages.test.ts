import { expect, it } from 'vitest'
import { analyze } from '../../src/analyzers/index.js'
import { parseConfig } from '../../src/config/index.js'
import { languageCoverage } from '../../src/core/languages.js'
import { staticChecks } from '../../src/reporting/report.js'

const layers = [
  { name: 'ui', patterns: ['src/ui/**'], forbidImportsFrom: ['storage'] },
  { name: 'storage', patterns: ['src/storage/**'] },
]
it('reports Bash and CSS static dependencies without interpreting shell code or fetching URLs', async () => {
  const files: Record<string, string> = {
    'src/ui/app.sh': '# source missing\n. "../storage/setup.sh"\nsource "$RUNTIME_PATH"\n',
    'src/storage/setup.sh': 'exit 1',
    'src/ui/main.css':
      '@import "../storage/style.css";\n@import url("https://example.org/fonts.css");',
    'src/storage/style.css': 'body {color:blue;}',
  }
  const graph = await analyze(
    Object.keys(files),
    (p) => files[p],
    parseConfig({ version: 1, architecture: { layers } }),
  )
  expect(graph.edges).toEqual([
    { from: 'src/ui/app.sh', to: 'src/storage/setup.sh', line: 2 },
    { from: 'src/ui/main.css', to: 'src/storage/style.css', line: 1 },
  ])
  expect(graph.findings.map((f) => f.rule)).toEqual([
    'architecture.forbidden-import',
    'resolution.unsupported',
    'architecture.forbidden-import',
  ])
  expect(JSON.stringify(graph)).not.toContain('RUNTIME_PATH')
})

it('compares substantial Python function bodies across files', async () => {
  const body =
    '\n    customers = [entry.id for entry in records if entry.active]\n    sorted_customers = sorted(customers)\n    primary = sorted_customers[0]\n    return primary'
  const graph = await analyze(
    ['a.py', 'b.py'],
    (p) => 'def ' + p[0] + '(records):' + body,
    parseConfig({ version: 1 }),
  )
  expect(graph.findings).toMatchObject([
    { rule: 'duplication.function', path: 'b.py', line: 1, confidence: 'potential' },
  ])
})

it('maps unsupported files without reading them and enforces explicit links for any stack', async () => {
  const from = 'src/ui/App.swift',
    to = 'src/storage/service.custom'
  const config = parseConfig({
    version: 1,
    mapOnly: ['**/*.custom'],
    architecture: { layers, links: [{ from, to, reason: 'Calls the service' }] },
  })
  const graph = await analyze(
    [from, to],
    () => {
      throw new Error('No content reads for map-only sources')
    },
    config,
  )
  expect(graph.edges).toEqual([{ from, to, declared: true }])
  expect(graph.findings.map((f) => f.rule)).toEqual([
    'architecture.forbidden-import',
    'analysis.map-only',
    'analysis.map-only',
  ])
  const report = staticChecks(
    config,
    graph.findings,
    true,
    languageCoverage(graph.files, true),
    false,
  )
  expect(report.find((c) => c.id === 'resolution')?.status).toBe('skipped')
  expect(report.find((c) => c.id === 'architecture')?.status).toBe('findings')
  const missing = await analyze([from], () => undefined, config)
  expect(missing.findings.some((f) => f.rule === 'analysis.stale-link')).toBe(true)
  expect(() => parseConfig({ version: 1, mapOnly: ['../**'] })).toThrow('mapOnly')
})

it('keeps excluded and unreadable non-JS targets visible as coverage issues', async () => {
  const config = parseConfig({ version: 1, exclude: ['src/storage/**'] })
  const graph = await analyze(
    ['src/ui/a.py', 'src/storage/service.py', 'other.py'],
    (path) => (path === 'src/ui/a.py' ? 'from ..storage import service' : undefined),
    config,
  )
  expect(graph.findings.map((f) => f.rule)).toEqual(['analysis.unreadable', 'resolution.excluded'])
})
