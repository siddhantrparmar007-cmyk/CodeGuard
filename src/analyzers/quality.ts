import { createHash } from 'node:crypto'
import ts from 'typescript'
import type { Finding, Graph } from '../core/types.js'

export function structuralHash(body: ts.Block) {
  const ids = new Map<string, number>()
  const hash = createHash('sha256')
  let nodes = 0
  function visit(node: ts.Node, parent?: ts.Node) {
    nodes++
    hash.update('(' + node.kind)
    if (ts.isIdentifier(node)) {
      // Different helpers, data fields and string keys can change what otherwise
      // identical code does. Normalize renamed variables, keep these anchors.
      if (
        parent &&
        (((ts.isPropertyAccessExpression(parent) || ts.isPropertyAssignment(parent)) &&
          parent.name === node) ||
          ((ts.isCallExpression(parent) || ts.isNewExpression(parent)) &&
            parent.expression === node))
      )
        hash.update('.' + node.text)
      else {
        if (!ids.has(node.text)) ids.set(node.text, ids.size)
        hash.update('#' + ids.get(node.text))
      }
    }
    if (
      ts.isStringLiteralLike(node) ||
      ts.isRegularExpressionLiteral(node) ||
      ts.isTemplateLiteralToken(node)
    ) {
      hash.update(':' + node.text.length + ':' + node.text)
    }
    if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node))
      hash.update('op' + node.operator)
    ts.forEachChild(node, (child) => visit(child, node))
    hash.update(')')
  }
  visit(body)
  return nodes >= 32 ? hash.digest('hex') : undefined
}

export function complexity(body: ts.ConciseBody) {
  let score = 1
  function visit(node: ts.Node) {
    if (ts.isFunctionLike(node)) return
    if (
      ts.isIfStatement(node) ||
      ts.isIterationStatement(node, false) ||
      ts.isCaseClause(node) ||
      ts.isCatchClause(node) ||
      ts.isConditionalExpression(node) ||
      (ts.isBinaryExpression(node) &&
        [
          ts.SyntaxKind.AmpersandAmpersandToken,
          ts.SyntaxKind.BarBarToken,
          ts.SyntaxKind.QuestionQuestionToken,
        ].includes(node.operatorToken.kind))
    )
      score++
    ts.forEachChild(node, visit)
  }
  visit(body)
  return score
}

function scriptImports(edges: Graph['edges']) {
  const outgoing = new Map<string, Graph['edges']>()
  for (const edge of edges) {
    // Parent module references in languages such as Rust need different semantics.
    if (!/\.[cm]?[jt]sx?$/i.test(edge.from) || !/\.[cm]?[jt]sx?$/i.test(edge.to)) continue
    const list = outgoing.get(edge.from) ?? []
    list.push(edge)
    outgoing.set(edge.from, list)
  }
  return outgoing
}

// Iterative DFS avoids blowing the JS stack on a long chain of imports.
export function findCycles(edges: Graph['edges'], changed?: ReadonlySet<string>) {
  const outgoing = scriptImports(edges)
  const findings: Finding[] = []
  const visited = new Set<string>()
  const active = new Map<string, number>()
  const stack: { path: string; next: number }[] = []
  function enter(path: string) {
    visited.add(path)
    active.set(path, stack.length)
    stack.push({ path, next: 0 })
  }
  const reported = new Set<string>()
  for (const start of outgoing.keys()) {
    if (visited.has(start)) continue
    enter(start)
    while (stack.length) {
      const current = stack.at(-1)
      if (!current) break
      const edge = outgoing.get(current.path)?.[current.next++]
      if (!edge) {
        active.delete(current.path)
        stack.pop()
        continue
      }
      if (!visited.has(edge.to)) {
        enter(edge.to)
        continue
      }
      const index = active.get(edge.to)
      if (index === undefined || reported.has(edge.to)) continue
      const paths = stack.slice(index).map((n) => n.path)
      const owner = changed ? paths.find((path) => changed.has(path)) : undefined
      const path = owner ?? edge.from
      reported.add(edge.to)
      const target = paths[paths.indexOf(path) + 1] ?? edge.to
      const line = outgoing.get(path)?.find((e) => e.to === target)?.line
      const route = paths.length > 24 ? [...paths.slice(0, 12), '…', ...paths.slice(-12)] : paths
      findings.push({
        path,
        line,
        rule: 'cycles.dependency',
        severity: 'warning',
        confidence: 'potential',
        evidence: [...route, edge.to].join(' → '),
        explanation:
          'A dependency leads back to its starting file. Type-only or lazy imports can be harmless.',
        suggestion:
          'Check initialization order. Move shared logic to a dependency both sides can use if necessary.',
      })
    }
  }
  return findings
}
