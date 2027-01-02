import { expect, it } from 'vitest'
import { analyze, createAnalysisCache } from '../../src/analyzers/index.js'
import { parseConfig } from '../../src/config/index.js'
import { languageCoverage } from '../../src/core/languages.js'
import { contextMarkdown, projectContext } from '../../src/project/context.js'

const defaults = parseConfig({ version: 1 })

it('indexes declarations in the actual parsed file, without treating them as exports', async () => {
  const files = {
    'price.py': 'class Price:\n    def quote(self):\n        pass',
    'price.rb': 'class Price\n  def quote\n    true\n  end\nend',
    'price.php': '<?php class Price { public function quote(){return 1;} }',
    'price.go': 'package checkout\ntype Price struct{}\nfunc (p Price) quote() int {return 1}\n',
    'Price.java': 'public class Price { public int quote(){return 1;} }',
    'Price.cs': 'namespace Checkout; public class Price { public int quote(){return 1;} }',
    'price.rs': 'struct Price; impl Price { fn quote(&self) {} }',
    'price.cc': 'class Price { int quote(){ return 1; } };',
    'price.c': 'int quote(void){ return 1; }',
    'price.sh': 'quote() { echo hi; }',
    'price.ts': 'export const quote = (n: number) => n',
    'bad.py': 'def invalid(:\n   return 1',
    'notes.py': '# def fake():\nprint("def fake():")',
  }
  const read = (path: string) => files[path as keyof typeof files]
  const paths = Object.keys(files)
  const config = parseConfig({ version: 1, checks: { duplication: false } })
  const graph = await analyze(paths, read, config)
  for (const path of paths.slice(0, 11)) {
    expect(graph.implementations, path).toContainEqual(
      expect.objectContaining({ name: 'quote', path }),
    )
  }
  expect(graph.implementations?.some((i) => ['invalid', 'fake'].includes(i.name))).toBe(false)
  const ctx = projectContext(paths, read, config, true, graph, undefined, 'price.py')
  expect(ctx.inferred.implementations).toEqual([
    { path: 'price.py', line: 1, name: 'Price' },
    { path: 'price.py', line: 2, name: 'quote' },
  ])
  expect(contextMarkdown(ctx).join('\n')).toContain('Existing declaration `quote` · `price.py:2`')
})

it('prioritizes changes and neighbors over unrelated names in large sessions', async () => {
  const files = new Map<string, string>()
  for (let i = 0; i < 15; i++) files.set('a' + i + '.ts', 'export function example(){}')
  files.set('orders.py', 'def discount(): pass')
  files.set('screen.py', 'from orders import discount\ndef total(): return discount()')
  const paths = [...files.keys()]
  const read = (p: string) => files.get(p)
  const graph = await analyze(paths, read, defaults)
  const { inferred } = projectContext(paths, read, defaults, true, graph, [
    { path: 'screen.py', kind: 'modified' },
  ])
  expect(inferred.implementations).toHaveLength(12)
  expect(inferred.implementations.slice(0, 2).map((i) => i.name)).toEqual(['total', 'discount'])
})

it('resolves C# directives by declared namespace and type across nonmatching directories', async () => {
  const files = new Map([
    [
      'ui/Cart.cs',
      'using Shop.Payments;\nusing static global::Shop.Payments.Billing;\nusing Q = Shop.Payments.Price;\n// using Shop.Secrets;\nclass Cart {}',
    ],
    ['core/service.cs', 'namespace Shop {namespace Payments { public static class Billing {} }}'],
    ['core/quote.cs', 'namespace Shop.Payments; public record Price(int Value);'],
    ['core/key.cs', 'namespace Shop.Secrets; class Token {}'],
    ['ui/Demo.csx', 'global using System;\nusing Shop.Secrets;\nConsole.WriteLine(1);'],
  ])
  const config = parseConfig({
    version: 1,
    architecture: {
      layers: [
        { name: 'ui', patterns: ['ui/**'], forbidImportsFrom: ['core'] },
        { name: 'core', patterns: ['core/**'] },
      ],
    },
  })
  const graph = await analyze(
    [...files.keys()],
    (p) => files.get(p),
    config,
    new Set(['core/quote.cs']),
  )
  expect(languageCoverage(graph.files)).toEqual([{ name: 'C#', files: 5, imports: true }])
  expect(graph.edges).toEqual([
    { from: 'ui/Cart.cs', to: 'core/quote.cs', line: 1 },
    { from: 'ui/Cart.cs', to: 'core/service.cs', line: 1 },
    { from: 'ui/Cart.cs', to: 'core/service.cs', line: 2 },
    { from: 'ui/Cart.cs', to: 'core/quote.cs', line: 3 },
    { from: 'ui/Demo.csx', to: 'core/key.cs', line: 2 },
  ])
  expect(graph.findings.map((f) => f.rule)).toEqual(Array(5).fill('architecture.forbidden-import'))
})

it('limits C# namespace expansion, reports ambiguity and resolves nested using directives', async () => {
  const files = new Map([
    [
      'ui.cs',
      'namespace Shop {using Local; using Vendor; }\nnamespace App { using Huge; using Both = Shop.Local.Type; }',
    ],
    ['a.cs', 'namespace Shop.Local; class Type {}'],
    ['b.cs', 'namespace Shop.Local.Type; class Other {}'],
  ])
  for (let i = 0; i < 65; i++) files.set('big' + i + '.cs', 'namespace Huge; class Big' + i + ' {}')
  const graph = await analyze([...files.keys()], (p) => files.get(p), defaults)
  expect(graph.edges).toEqual([{ from: 'ui.cs', to: 'a.cs', line: 1 }])
  expect(graph.findings.map((f) => f.rule)).toEqual([
    'resolution.unsupported',
    'resolution.unsupported',
  ])
})

it('reuses JS/TS syntax across scans while resolving changed paths, rules and contents again', async () => {
  const files = new Map([
    ['ui.ts', "import './orders'"],
    ['orders.ts', 'export function quote() {}'],
  ])
  const cache = createAnalysisCache()
  async function compare(config = defaults, previous?: string) {
    const paths = [...files.keys()]
    const args = [
      paths,
      (p: string) => files.get(p),
      config,
      previous ? new Set(['ui.ts']) : undefined,
      undefined,
      previous ? () => previous : undefined,
    ] as const
    const cached = await analyze(...args, cache)
    expect(cached).toEqual(await analyze(...args))
    return cached
  }
  await compare()
  expect(cache).toMatchObject({ hits: 0, misses: 2, size: 2 })
  files.delete('orders.ts')
  expect((await compare()).findings[0]?.rule).toBe('resolution.unresolved')
  files.set('orders.js', 'export class Quote {}')
  expect((await compare()).edges[0]?.to).toBe('orders.js')
  expect(cache).toMatchObject({ hits: 2, misses: 3 })
  files.set('ui.ts', 'export const quote = () => 0')
  await compare()
  expect(cache).toMatchObject({ hits: 3, misses: 4 })
  await compare(parseConfig({ version: 1, checks: { duplication: false } }))
  expect(cache).toMatchObject({ hits: 3, misses: 6 })
  await compare(defaults, 'export function prior() {}')
})
