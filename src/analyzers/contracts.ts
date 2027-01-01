import ts from 'typescript'
import type { Config } from '../config/index.js'
import type { Finding, Reader } from '../core/types.js'
import { parseSource } from './syntax.js'

const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed })

// Compare syntax only. Do not resolve packages or print declaration text in findings.
export function surface(source: ts.SourceFile) {
  const names = new Map<string, { line: number; signature: string }>()
  const print = (n?: ts.Node) => n && printer.printNode(ts.EmitHint.Unspecified, n, source)
  function callable(n: ts.SignatureDeclaration) {
    return [
      ts.getCombinedModifierFlags(n),
      n.typeParameters?.map(print),
      n.parameters.map((p) => [
        !!p.dotDotDotToken,
        !!p.questionToken || !!p.initializer,
        print(p.type),
      ]),
      print(n.type),
    ]
  }
  function shape(n: ts.Node): unknown {
    if (ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n))
      return [n.kind, !!n.asteriskToken, callable(n)]
    if (ts.isVariableDeclaration(n) || ts.isPropertyDeclaration(n)) {
      const value = n.initializer
      return [
        n.kind,
        ts.getCombinedModifierFlags(n),
        !!ts.isPropertyDeclaration(n) && !!n.questionToken,
        print(n.type),
        value && (ts.isArrowFunction(value) || ts.isFunctionExpression(value))
          ? shape(value)
          : undefined,
      ]
    }
    if (ts.isClassDeclaration(n))
      return [
        n.kind,
        n.typeParameters?.map(print),
        n.heritageClauses?.map(print),
        n.members
          .filter(
            (m) =>
              !(ts.getCombinedModifierFlags(m) & ts.ModifierFlags.Private) &&
              !(m.name && ts.isPrivateIdentifier(m.name)) &&
              !ts.isClassStaticBlockDeclaration(m),
          )
          .map((m) => [m.kind, print(m.name), ts.isFunctionLike(m) ? callable(m) : shape(m)]),
      ]
    return print(n)
  }
  function add(name: string, node: ts.Node, signature: unknown) {
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
    const earlier = names.get(name)
    names.set(name, { line, signature: (earlier?.signature ?? '') + JSON.stringify(signature) })
  }
  function exportList(node: ts.ExportDeclaration) {
    const clause = node.exportClause
    if (clause && ts.isNamedExports(clause))
      for (const entry of clause.elements)
        add(entry.name.text, entry, [node.isTypeOnly, print(node.moduleSpecifier), print(entry)])
    else if (clause) add(clause.name.text, node, print(node))
  }
  function declaration(node: ts.Statement) {
    if (ts.isVariableStatement(node)) {
      for (const entry of node.declarationList.declarations)
        if (ts.isIdentifier(entry.name))
          add(entry.name.text, entry, [
            node.declarationList.flags & ts.NodeFlags.BlockScoped,
            shape(entry),
          ])
    } else if (
      ts.isFunctionDeclaration(node) ||
      ts.isClassDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isEnumDeclaration(node)
    ) {
      const name =
        ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Default ? 'default' : node.name?.text
      if (name) add(name, node, shape(node))
    }
  }
  for (const node of source.statements) {
    if (ts.isExportDeclaration(node)) exportList(node)
    else if (ts.isExportAssignment(node) && !node.isExportEquals)
      add('default', node, shape(node.expression))
    else if (
      ts.canHaveModifiers(node) &&
      ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    )
      declaration(node)
  }
  return names
}

export function previousSource(path: string, read: Reader, measure = false) {
  const text = read(path)
  if (text === undefined) return
  try {
    const parsed = parseSource(path, text, false, measure)
    if (!parsed.errorLine) return parsed
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
  }
}

export function checkContracts(
  config: Config,
  files: Set<string>,
  read: Reader,
  baseline?: Reader,
) {
  const findings: Finding[] = []
  function difference(name: string, path: string, hasCurrent: boolean, priorLine?: number) {
    if (!hasCurrent)
      return `Cannot verify required explicit export "${name}" in the selected source.`
    if (!priorLine) return `Cannot verify export "${name}" in the baseline.`
    return `Protected declaration "${name}" differs from the baseline at ${path}:${priorLine}.`
  }
  for (const { path, exports } of config.architecture.contracts) {
    const current = files.has(path) && previousSource(path, read)
    const before = baseline && previousSource(path, baseline)
    const now = current && surface(current.source)
    const prior = before && surface(before.source)
    for (const name of exports) {
      const next = now && now.get(name)
      const old = prior?.get(name)
      if (next && (!baseline || (old && next.signature === old.signature))) continue
      const missing = !next || !old
      findings.push({
        path,
        line: next ? next.line : old?.line,
        rule: missing ? 'contracts.missing' : 'contracts.changed',
        severity: 'error',
        confidence: 'confirmed',
        evidence: difference(name, path, !!next, old?.line),
        explanation:
          'Policy requires this export and preserves its declared interface across revisions.',
        suggestion:
          'Restore the direct export and signature or obtain separate contract approval. Check affected consumers.',
      })
    }
  }
  return findings
}

export function reviewExports(path: string, before: ts.SourceFile, after?: ts.SourceFile) {
  const findings: Finding[] = []
  const now = after && surface(after)
  for (const [name, old] of surface(before)) {
    const next = now?.get(name)
    if (next?.signature === old.signature) continue
    findings.push({
      path,
      line: next?.line ?? old.line,
      rule: next ? 'review.changed-export' : 'review.removed-export',
      severity: 'warning',
      confidence: 'potential',
      evidence: `Explicit export "${name}" ${next ? 'has a different declaration' : 'is no longer present'} (previous line ${old.line}).`,
      explanation: 'Other modules or external users may rely on this interface.',
      suggestion:
        'Check direct consumers, re-exports and compatibility tests before accepting the change.',
    })
  }
  return findings
}
