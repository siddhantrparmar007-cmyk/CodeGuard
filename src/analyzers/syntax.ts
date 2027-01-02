import { createHash } from 'node:crypto'
import ts from 'typescript'
import { complexity, structuralHash } from './quality.js'

interface Reference {
  line: number
  specifier: string | undefined
  names?: string[]
}

const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed })

// An isolated compiler host gives us syntax diagnostics without asking TypeScript
// to read tsconfig, package manifests, imports or library declarations from disk.
function firstError(source: ts.SourceFile) {
  const options = { allowJs: true, noLib: true, noResolve: true, types: [] }
  const program = ts.createProgram([source.fileName], options, {
    getSourceFile: () => source,
    getDefaultLibFileName: () => '',
    writeFile: () => {
      throw new Error('Unexpected TypeScript emit')
    },
    getCurrentDirectory: () => '/',
    getDirectories: () => [],
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    fileExists: (name) => name === source.fileName,
    readFile: () => undefined,
  })
  return program.getSyntacticDiagnostics(source)[0]?.start
}

export function parseSource(
  path: string,
  text: string,
  checkDuplication: boolean,
  measure = false,
) {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest)
  const line = (offset: number) => source.getLineAndCharacterOfPosition(offset).line + 1
  const error = firstError(source)
  const references: Reference[] = []
  const bodies: { hash: string; line: number; structure?: string }[] = []
  const functions: { hash: string; line: number; name: string; score: number }[] = []
  const tests = { cases: 0, assertions: 0, restricted: 0 }
  const declarations: { name: string; line: number }[] = []

  function record(node: ts.Node, argument: ts.Node | undefined, names?: string[]) {
    references.push({
      line: line(node.getStart(source)),
      specifier: argument && ts.isStringLiteralLike(argument) ? argument.text : undefined,
      names,
    })
  }

  function countTestCalls(callee: ts.Expression) {
    if (ts.isIdentifier(callee)) {
      if (['it', 'test'].includes(callee.text)) tests.cases++
      if (['expect', 'assert'].includes(callee.text)) tests.assertions++
      if (['xit', 'xtest', 'fit', 'fdescribe', 'xdescribe'].includes(callee.text))
        tests.restricted++
    } else if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)) {
      if (callee.expression.text === 'assert') tests.assertions++
      if (
        ['it', 'test', 'describe'].includes(callee.expression.text) &&
        ['skip', 'todo', 'only'].includes(callee.name.text)
      )
        tests.restricted++
    }
  }

  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node)) {
      const bindings = node.importClause?.namedBindings
      const names =
        bindings && ts.isNamedImports(bindings)
          ? bindings.elements.map((element) => (element.propertyName ?? element.name).text)
          : undefined
      record(node, node.moduleSpecifier, names)
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      record(node, node.moduleSpecifier)
    } else if (ts.isExternalModuleReference(node)) {
      record(node, node.expression)
    } else if (ts.isImportTypeNode(node)) {
      record(node, ts.isLiteralTypeNode(node.argument) ? node.argument.literal : undefined)
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression
      if (measure) countTestCalls(callee)
      if (
        callee.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(callee) && callee.text === 'require')
      ) {
        record(node, node.arguments[0])
      }
    }

    if (
      (checkDuplication || measure) &&
      (ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isMethodDeclaration(node) ||
        ts.isArrowFunction(node))
    ) {
      const body = node.body
      if (body && measure) {
        functions.push({
          hash: createHash('sha256').update(body.getText(source)).digest('hex'),
          line: line(node.getStart(source)),
          name: node.name && ts.isIdentifier(node.name) ? node.name.text : 'function',
          score: complexity(body),
        })
      }
      if (checkDuplication && body && ts.isBlock(body) && body.statements.length >= 4) {
        const printed = printer.printNode(ts.EmitHint.Unspecified, body, source)
        if (printed.length >= 120) {
          bodies.push({
            hash: createHash('sha256').update(printed).digest('hex'),
            structure: structuralHash(body),
            line: line(node.getStart(source)),
          })
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)

  for (const node of source.statements) {
    if (
      ts.isVariableStatement(node) &&
      node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    ) {
      for (const binding of node.declarationList.declarations) {
        const fn = binding.initializer
        if (
          fn &&
          ts.isIdentifier(binding.name) &&
          (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn) || ts.isClassExpression(fn))
        )
          declarations.push({ name: binding.name.text, line: line(binding.getStart(source)) })
      }
      continue
    }
    if (!(ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) || !node.name) continue
    if (ts.isFunctionDeclaration(node) && !node.body) continue
    const flags = ts.getCombinedModifierFlags(node)
    if (
      flags & ts.ModifierFlags.Export &&
      !(flags & (ts.ModifierFlags.Default | ts.ModifierFlags.Ambient))
    ) {
      declarations.push({ name: node.name.text, line: line(node.getStart(source)) })
    }
  }
  return {
    source,
    functions,
    tests,
    references,
    declarations,
    bodies,
    errorLine: error === undefined ? undefined : line(error),
  }
}
