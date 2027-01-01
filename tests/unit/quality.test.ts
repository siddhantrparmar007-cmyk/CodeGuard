import { expect, it } from 'vitest'
import { analyze } from '../../src/analyzers/index.js'
import { parseConfig } from '../../src/config/index.js'
import { assessChanges } from '../../src/git/risks.js'

async function compare(before: string, after: string, path = 'pricing.ts', limit = 2) {
  return (
    await analyze(
      [path],
      () => after,
      parseConfig({ version: 1, checks: { maxComplexity: limit } }),
      new Set([path]),
      undefined,
      () => before,
    )
  ).findings
}

it('counts branching inside changed functions, ignoring untouched functions and nested callbacks', async () => {
  const existing = 'function fees(n){if (n>0 && n<5) return 3; return 1}'
  expect(await compare(existing, existing + '\nconst flag=true')).toEqual([])
  const updated = existing.replace('return 3', 'return 4')
  expect(await compare(existing, updated)).toMatchObject([
    {
      path: 'pricing.ts',
      line: 1,
      rule: 'complexity.function',
      evidence: expect.stringContaining('fees has a branch score of 3'),
    },
  ])
  expect(await compare(existing, updated, 'pricing.ts', 0)).toEqual([])
  expect(await compare('', 'function wrapper() { if (ok) return xs.map(x=> x ? 1 : 2) }')).toEqual(
    [],
  )
})
it('signals weaker test registration and assertions without matching prose', async () => {
  const normal = "test('delivery',()=>{expect(total).toBe(3)})"
  const weaker = "// expect()\ntest.skip('delivery',()=>{})"
  expect(await compare(normal, weaker, 'shipping.test.js')).toMatchObject([
    { rule: 'review.weakened-test', evidence: expect.stringContaining('assertions 1 → 0') },
  ])
  expect(await compare(weaker, normal, 'shipping.test.js')).toEqual([])
})
it('reports an actual cycle path and shows the changed endpoint', async () => {
  const files = new Map([
    ['a.ts', "import './b'"],
    ['b.ts', "\nimport './c'"],
    ['c.ts', "import './a'"],
  ])
  const graph = await analyze(
    [...files.keys()],
    (p) => files.get(p),
    parseConfig({ version: 1 }),
    new Set(['b.ts']),
  )
  expect(graph.findings).toMatchObject([
    {
      path: 'b.ts',
      line: 2,
      rule: 'cycles.dependency',
      evidence: expect.stringMatching(/b.ts → c.ts/),
    },
  ])
  const disabled = await analyze(
    [...files.keys()],
    (p) => files.get(p),
    parseConfig({ version: 1, checks: { cycles: false } }),
  )
  expect(disabled.findings).toEqual([])
})
it('compares explicit signatures, ignores function implementations and fails closed on missing contracts', async () => {
  const path = 'api.ts'
  const config = parseConfig({
    version: 1,
    architecture: { contracts: [{ path, exports: ['quote', 'Invoice', 'default'] }] },
  })
  const old =
    'export const quote=(n:number)=>n*2; export interface Invoice { total:number }; export default class Shop { price():number {return 2} }'
  async function inspect(text?: string) {
    return (
      await analyze(
        [path],
        () => text,
        config,
        undefined,
        () => old,
      )
    ).findings.filter((f) => f.rule.startsWith('contracts.'))
  }
  expect(await inspect(old.replace('n*2', 'n+2').replace('return 2', 'return 1'))).toEqual([])
  expect(await inspect(old.replaceAll('number', 'string'))).toHaveLength(3)
  expect(await inspect('export * from "./impl"')).toHaveLength(3)
  expect(await inspect()).toHaveLength(3)
})
it('recognizes deleted and recreated source and names new dependencies without versions', () => {
  const text =
    'export function price(cart){\nconst items = cart.filter(row=>row.active)\nconst prices = items.map(item=>item.amount)\nreturn prices.reduce((a,b)=>a+b,0)\n}'
  const result = assessChanges(
    [
      { kind: 'deleted', path: 'old.ts' },
      { kind: 'untracked', path: 'new.ts' },
      { kind: 'modified', path: 'package.json' },
    ],
    (p) => (p === 'package.json' ? '{"dependencies":{"added":"HIDDEN"}}' : text),
    (p) => (p === 'package.json' ? '{}' : text),
  )
  expect(result).toContainEqual(
    expect.objectContaining({
      path: 'new.ts',
      rule: 'review.recreated',
      evidence: expect.stringContaining('old.ts'),
    }),
  )
  expect(result).toContainEqual(
    expect.objectContaining({
      rule: 'review.dependencies',
      evidence: expect.stringContaining('added'),
    }),
  )
  expect(JSON.stringify(result)).not.toContain('HIDDEN')
})
it('rejects unknown allowlist layers and globs in protected file paths', () => {
  expect(() =>
    parseConfig({
      version: 1,
      architecture: { layers: [{ name: 'ui', patterns: ['ui/**'], allowImportsFrom: ['ghost'] }] },
    }),
  ).toThrow('allowImportsFrom')
  expect(() =>
    parseConfig({ version: 1, architecture: { contracts: [{ path: '*.ts', exports: ['main'] }] } }),
  ).toThrow('contracts')
})
