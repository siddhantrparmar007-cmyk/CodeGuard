import type { Node } from '@vscode/tree-sitter-wasm'

const declarations = [
  'class_declaration',
  'struct_declaration',
  'record_declaration',
  'interface_declaration',
  'enum_declaration',
  'delegate_declaration',
]
type Files = Map<string, Set<string>>
interface Using {
  from: string
  line: number
  name: string | undefined
  scope: string
  kind: 'type' | 'namespace' | 'alias'
}

function add(index: Files, key: string, file: string) {
  const files = index.get(key) ?? new Set()
  files.add(file)
  index.set(key, files)
}

function qualifiedName(node: Node | null) {
  if (!node || node.endIndex - node.startIndex > 512) return
  const value = node.text.replace(/\s+/gu, '')
  if (/^(?:global::)?@?[\p{L}_][\p{L}\p{N}_]*(?:\.@?[\p{L}_][\p{L}\p{N}_]*)*$/u.test(value))
    return value.replaceAll('@', '')
}

// Namespace and type names in C# need not correspond to directories or basenames.
// Only parse selected files. Defer the joins until their trees have been released.
export class CSharpIndex {
  private readonly namespaces: Files = new Map()
  private readonly types: Files = new Map()
  private readonly imports: Using[] = []

  collect(root: Node, from: string, scope = '') {
    if (root.hasError) return
    for (const node of root.namedChildren) {
      if (!node) continue
      const name = qualifiedName(node.childForFieldName('name'))
      if (node.type === 'using_directive') {
        this.imports.push({
          from,
          line: node.startPosition.row + 1,
          scope,
          name: qualifiedName(node.namedChildren.filter((child) => !child?.isExtra).at(-1) ?? null),
          kind: node.children.some((child) => child?.type === 'static')
            ? 'type'
            : node.childForFieldName('name')
              ? 'alias'
              : 'namespace',
        })
      } else if (name && declarations.includes(node.type)) {
        add(this.types, scope + name, from)
        if (scope) add(this.namespaces, scope.slice(0, -1), from)
      } else if (node.type === 'file_scoped_namespace_declaration') {
        if (!name) return
        scope = name + '.'
      } else if (
        node.type === 'namespace_declaration' &&
        name &&
        scope.length + name.length <= 512
      ) {
        const body = node.childForFieldName('body')
        if (body) this.collect(body, from, scope + name + '.')
      }
    }
  }

  private matches({ name, scope, kind }: Using) {
    if (!name) return null
    const absolute = name.startsWith('global::')
    let prefix = absolute ? '' : scope
    const key = absolute ? name.slice(8) : name
    for (;;) {
      const types = kind === 'namespace' ? undefined : this.types.get(prefix + key)
      const namespace = kind === 'type' ? undefined : this.namespaces.get(prefix + key)
      if (types && namespace) return null
      if (types || namespace) return types ?? namespace
      if (!prefix) return
      prefix = prefix.slice(0, prefix.lastIndexOf('.', prefix.length - 2) + 1)
    }
  }

  *resolve() {
    for (const use of this.imports) {
      const { from, line } = use
      const matches = this.matches(use)
      if (matches === undefined) continue // External or unavailable in this snapshot.
      if (!matches || matches.size > 64) yield { from, line, to: undefined }
      else for (const to of [...matches].sort()) if (to !== from) yield { from, line, to }
    }
  }
}
