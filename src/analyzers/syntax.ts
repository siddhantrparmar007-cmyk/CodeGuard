import { createHash } from 'node:crypto'
import ts from 'typescript'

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

export function parseSource(path: string, text: string, checkDuplication: boolean) {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest)
  const line = (offset: number) => source.getLineAndCharacterOfPosition(offset).line + 1
  const error = firstError(source)
  const references: Reference[] = []
  const bodies: { hash: string; line: number }[] = []
  const declarations: { name: string; line: number }[] = []

  function record(node: ts.Node, argument: ts.Node | undefined, names?: string[]) {
    references.push({
      line: line(node.getStart(source)),
      specifier: argument && ts.isStringLiteralLike(argument) ? argument.text : undefined,
      names,
    })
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
      if (
        callee.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(callee) && callee.text === 'require')
      ) {
        record(node, node.arguments[0])
      }
    }

    if (
      checkDuplication &&
      (ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isMethodDeclaration(node) ||
        ts.isArrowFunction(node))
    ) {
      const body = node.body
      if (body && ts.isBlock(body) && body.statements.length >= 4) {
        const printed = printer.printNode(ts.EmitHint.Unspecified, body, source)
        if (printed.length >= 120) {
          bodies.push({
            hash: createHash('sha256').update(printed).digest('hex'),
            line: line(node.getStart(source)),
          })
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)

  for (const node of source.statements) {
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
    references,
    declarations,
    bodies,
    errorLine: error === undefined ? undefined : line(error),
  }
}
