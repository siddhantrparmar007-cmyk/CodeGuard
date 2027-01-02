import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import engine, { type Node, type Language } from '@vscode/tree-sitter-wasm'
import type { ParsedLanguage } from '../core/languages.js'
import type { Dependency, Inventory } from './dependencies.js'
import { cpp, php, rust } from './native.js'
import { go, java } from './packages.js'
import { python, ruby } from './scripts.js'

type LanguageName = Exclude<ParsedLanguage, 'JavaScript' | 'TypeScript'>
type Extract = (node: Node, from: string, inventory: Inventory) => Dependency[]

function relative(from: string, node: Node, inventory: Inventory, shell: boolean): Dependency {
  const line = node.startPosition.row + 1
  let path = node.text
  if (/^['"]/.test(path)) path = path.slice(1, -1)
  if (shell && /[`$*?]/.test(path)) return { line, issue: 'unsupported' }
  if (!path || /[\\\0]/.test(path) || path.startsWith('/')) return { line, issue: 'unsupported' }
  const local = posix.join(posix.dirname(from), path)
  const rootPath = posix.normalize(path)
  if (local === '..' || local.startsWith('../')) return { line, issue: 'outside' }
  if (shell && rootPath !== local && inventory.files.has(rootPath)) {
    if (inventory.files.has(local)) return { line, issue: 'unsupported' }
    return { line, target: rootPath }
  }
  return { line, target: local }
}

const bash: Extract = (root, from, inventory) => {
  const result: Dependency[] = []
  for (const cmd of root.descendantsOfType('command')) {
    const name = cmd?.childForFieldName('name')?.text
    if (!cmd || !(name === 'source' || name === '.')) continue
    const arg = cmd.childForFieldName('argument')
    if (arg && ['string', 'raw_string', 'word'].includes(arg.type))
      result.push(relative(from, arg, inventory, true))
    else result.push({ line: cmd.startPosition.row + 1, issue: 'unsupported' })
  }
  return result
}
const css: Extract = (root, from, inventory) => {
  const result: Dependency[] = []
  for (const rule of root.descendantsOfType('import_statement')) {
    if (!rule) continue
    let value = rule.firstNamedChild
    if (value?.type === 'call_expression' && value.firstNamedChild?.text === 'url')
      value = value.lastNamedChild?.firstNamedChild ?? null
    if (!value || !['string_value', 'plain_value'].includes(value.type)) {
      result.push({ line: rule.startPosition.row + 1, issue: 'unsupported' })
      continue
    }
    if (!/^["']?(?:https?:|data:|\/\/)/i.test(value.text))
      result.push(relative(from, value, inventory, false))
  }
  return result
}

// Only bundled grammars are loaded. Never resolve a grammar from the target repository.
const parsers: Record<LanguageName, [string, Extract]> = {
  Python: ['python', python],
  Ruby: ['ruby', ruby],
  Go: ['go', go],
  Java: ['java', java],
  'C#': [
    'c-sharp',
    (root, from, inventory) => {
      inventory.csharp.collect(root, from)
      return []
    },
  ],
  Rust: ['rust', rust],
  C: ['cpp', cpp],
  'C++': ['cpp', cpp],
  PHP: ['php', php],
  Bash: ['bash', bash],
  CSS: ['css', css],
}
const resolve = createRequire(import.meta.url).resolve
let ready: Promise<void> | undefined
const grammars = new Map<string, Promise<Language>>()

const functions = [
  'function_definition',
  'function_declaration',
  'method_declaration',
  'function_item',
  'method',
  'singleton_method',
]
const symbols = [
  ...functions,
  'class_definition',
  'class_declaration',
  'class_specifier',
  'struct_specifier',
  'record_declaration',
  'struct_declaration',
  'type_spec',
  'struct_item',
  'enum_item',
  'class',
]

function symbolName(node: Node) {
  // C/C++ names may be wrapped in pointer, function and qualified declarators.
  let name = node.childForFieldName('name') ?? node.childForFieldName('declarator')
  for (let i = 0; name && i < 8; i++) {
    const nested = name.childForFieldName('name') ?? name.childForFieldName('declarator')
    if (!nested) break
    name = nested
  }
  if (!name || name.endIndex - name.startIndex > 96) return
  const value = name.text
  if (/^@?[\p{L}_][\p{L}\p{N}_]*[!?=]?$/u.test(value)) return value
}

function details(root: Node, language: LanguageName, duplication: boolean) {
  const bodies: { line: number; hash: string }[] = []
  const implementations: { line: number; name: string }[] = []
  if (root.hasError || language === 'CSS') return { bodies, implementations }
  for (const node of root.descendantsOfType(symbols)) {
    if (!node) continue
    const isFunction = functions.includes(node.type)
    const body = isFunction ? node.childForFieldName('body') : null
    if (isFunction && !body) continue
    const line = node.startPosition.row + 1
    if (implementations.length < 5) {
      const name = symbolName(node)
      if (name) implementations.push({ name, line })
    }
    if (!duplication) {
      if (implementations.length === 5) break
      continue
    }
    if (!body || body.endIndex - body.startIndex < 120) continue
    const statements =
      language === 'Go' ? body.namedChildren.find((n) => n?.type === 'statement_list') : body
    if (!statements || statements.namedChildren.filter((n) => n && !n.isExtra).length < 4) continue
    const hash = createHash('sha256')
      .update(language)
      .update(body.text.replace(/\r\n/g, '\n'))
      .digest('hex')
    bodies.push({ line, hash })
  }
  return { bodies, implementations }
}

export async function parseDependencies(
  language: LanguageName,
  from: string,
  text: string,
  inventory: Inventory,
  duplication: boolean,
) {
  const [id, extract] = parsers[language]
  await (ready ??= engine.Parser.init())
  let grammar = grammars.get(id)
  if (!grammar) {
    grammar = engine.Language.load(
      resolve('@vscode/tree-sitter-wasm/wasm/tree-sitter-' + id + '.wasm'),
    )
    grammars.set(id, grammar)
  }
  const loaded = await grammar
  const parser = new engine.Parser()
  try {
    parser.setLanguage(loaded)
    const tree = parser.parse(text)
    if (!tree) throw new Error('The syntax parser did not return a tree.')
    try {
      const root = tree.rootNode
      const errorLine = root.hasError
        ? (root.descendantsOfType('ERROR')[0]?.startPosition.row ?? 0) + 1
        : undefined
      return {
        dependencies: extract(root, from, inventory),
        errorLine,
        ...details(root, language, duplication),
      }
    } finally {
      tree.delete()
    }
  } finally {
    parser.delete()
  }
}
