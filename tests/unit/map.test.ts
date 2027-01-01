import { expect, it } from 'vitest'
import { parseConfig } from '../../src/config/index.js'
import { projectContext } from '../../src/project/context.js'
import { generatedMap, proposeLayers, renderMap } from '../../src/project/map.js'

it('surfaces documented intent and counts distinct importers for reuse', () => {
  const graph = {
    files: ['a.ts', 'b.ts', 'c.ts'],
    findings: [],
    edges: [
      { from: 'a.ts', to: 'b.ts', line: 1 },
      { from: 'a.ts', to: 'b.ts', line: 2 },
      { from: 'c.ts', to: 'b.ts', line: 1 },
    ],
  }
  const ctx = projectContext(
    graph.files,
    (p) =>
      p === 'docs/ARCHITECTURE.md' ? '## Overview\n\nKeep calculation rules together.' : undefined,
    parseConfig({ version: 1 }),
    true,
    graph,
  )
  expect(ctx.declared.overview).toBe('Keep calculation rules together.')
  expect(ctx.inferred.sharedFiles).toEqual([{ path: 'b.ts', importers: 2 }])
})

it('detects drift even beyond the map display limits, independent of checkout line endings', () => {
  const config = parseConfig({ version: 1 })
  const group = {
    name: 'src',
    languages: ['TypeScript'],
    files: 1,
    entry: 'src/a.ts',
    imports: Array.from({ length: 13 }, (_, i) => 'lib' + i),
  }
  const before = renderMap([group], config)
  expect(generatedMap(before.replaceAll('\n', '\r\n'))).toBe(true)
  group.imports.push('other')
  const after = renderMap([group], config)
  expect(after).not.toBe(before)
  expect(generatedMap(after + 'human notes')).toBe(false)
  expect(proposeLayers([group])[0]?.patterns).toEqual(['src/*'])
})

it('distinguishes a disabled policy from an enforced one with no violations', () => {
  const architecture = { layers: [{ name: 'x', patterns: ['x/**'], forbidImportsFrom: ['x'] }] }
  const enabled = parseConfig({ version: 1, architecture })
  const disabled = parseConfig({ version: 1, architecture, checks: { boundaries: false } })
  const ctx = projectContext([], () => undefined, disabled, true, {
    files: [],
    findings: [],
    edges: [],
  })
  expect(ctx.declared.boundaryChecks).toBe('disabled')
  expect(ctx.inferred.violations).toBeNull()
  expect(renderMap([], enabled)).not.toBe(renderMap([], disabled))
})
