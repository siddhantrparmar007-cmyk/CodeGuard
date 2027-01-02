import { expect, it } from 'vitest'
import { analyze } from '../../src/analyzers/index.js'
import { parseConfig } from '../../src/config/index.js'

// The label captures intended reuse. A shared syntax tree cannot establish intent.
const businessRule = `{
  const selected = rows.filter(row => row.active)
  const subtotal = selected.reduce((sum, row) => sum + row.price, 0)
  const amount = subtotal * 0.9
  const cents = roundCents(amount)
  return cents
}`
const endpoint = `{
  const payload = serialize(request)
  const user = credentials.currentUser()
  const headers = getHeaders(user)
  const message = attachContext(payload, user)
  return send("/orders", message, headers)
}`
const tiny = '{ return rows.length }'
const python =
  '\n    selected = [row.price for row in rows if row.active]\n    subtotal = sum(selected)\n    discounted = subtotal * 0.9\n    return round(discounted)'
const padded = `
    first = rows[0]
    # This fixture intentionally has long comments.
    # It does not contain a substantial calculation.
    # Counting these as statements would be misleading.
    return first`
const go = `{
  activeItems := onlyActive(records)
  subtotal := sumPrices(activeItems)
  discounted := subtotal * 90
  return roundCents(discounted)
}`
const pairs: [string, string, string, string, boolean][] = [
  ['Copy in a second checkout', 'ts', businessRule, businessRule, true],
  [
    'Copy with a comment',
    'ts',
    businessRule,
    businessRule.replace('const cents', '/* temporary */ const cents'),
    true,
  ],
  ['Renamed variable', 'ts', businessRule, businessRule.replaceAll('selected', 'valid'), true],
  ['Changed numeric rate', 'js', businessRule, businessRule.replace('0.9', '0.8'), true],
  ['Same Python calculation', 'py', python, python, true],
  ['Same Go calculation', 'go', go, go, true],
  ['Same route via helper alias', 'ts', endpoint, endpoint.replace('serialize', 'encode'), true],
  [
    'Independent shipping and tax teams with identical rules',
    'ts',
    businessRule,
    businessRule,
    false,
  ],
  ['Separate API routes', 'ts', endpoint, endpoint.replace('/orders', '/invoices'), false],
  [
    'Separate conversion helpers',
    'ts',
    businessRule,
    businessRule.replace('roundCents', 'convertCurrency'),
    false,
  ],
  [
    'Different data fields',
    'ts',
    businessRule,
    businessRule.replace('row.price', 'row.stock'),
    false,
  ],
  ['Different arithmetic', 'ts', businessRule, businessRule.replace('*', '+'), false],
  ['Trivial getters', 'ts', tiny, tiny, false],
  ['Python with comments padding two statements', 'py', padded, padded, false],
]

function source(ext: string, name: string, body: string) {
  if (ext === 'py') return 'def ' + name + '(rows):' + body
  if (ext === 'go') return 'package orders\nfunc ' + name + '(records []item) int ' + body
  return 'function ' + name + '(rows) ' + body
}

it('measures duplicate flags against the reuse labels, including hard negative and missed alias cases', async () => {
  const config = parseConfig({ version: 1 })
  const misses: string[] = []
  const falseAlarms: string[] = []
  for (const [label, ext, before, after, positive] of pairs) {
    const file = 'copy.' + ext
    const original = 'original.' + ext
    const graph = await analyze(
      [original, file],
      (p) => (p === file ? source(ext, 'copy', after) : source(ext, 'original', before)),
      config,
      new Set([file]),
    )
    expect(
      graph.findings.filter((f) => !f.rule.startsWith('duplication.')),
      label,
    ).toEqual([])
    const result = graph.findings[0]
    if (result) {
      expect(result.confidence).toBe('potential')
      expect(result.evidence).toContain(original + ':')
      expect(result.suggestion).toContain(original + ':')
      if (!positive) falseAlarms.push(label)
    } else if (positive) misses.push(label)
  }
  expect(misses).toEqual(['Same route via helper alias'])
  expect(falseAlarms).toEqual(['Independent shipping and tax teams with identical rules'])
})
