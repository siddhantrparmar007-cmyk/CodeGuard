import { posix } from 'node:path'
import type { Node } from '@vscode/tree-sitter-wasm'
import type { Dependency, Inventory } from './dependencies.js'

// Index paths once per Git snapshot. No filesystem or build-tool lookups.
const goIndexes = new WeakMap<Inventory, ReturnType<typeof indexGo>>()
const javaIndexes = new WeakMap<Inventory, ReturnType<typeof indexJava>>()

function expand(paths: readonly string[], from: string, line: number): Dependency[] {
  // Bound fan-out for both Go packages and Java on-demand imports.
  if (paths.length > 64) return [{ line, issue: 'unsupported' }]
  return paths.filter((target) => target !== from).map((target) => ({ line, target }))
}

function indexGo({ files, read, byDirectory }: Inventory) {
  const modules = new Map<string, string | null>()
  const roots = new Map<string, string | undefined>()
  const packages = new Map<string, string[]>()
  for (const path of files) {
    if (posix.basename(path) !== 'go.mod') continue
    const dir = posix.dirname(path)
    const text = read(path)
    const name = text?.match(/^[ \t]*module[ \t]+(?:"([^"\r\n]+)"|([^\s"]+))[ \t]*(?:\/\/.*)?$/m)
    const prefix = name?.[1] ?? name?.[2]
    roots.set(dir, prefix)
    if (prefix) modules.set(prefix, modules.has(prefix) ? null : dir)
  }
  for (const [dir, paths] of byDirectory) {
    const sources = paths.filter((path) => {
      const name = posix.basename(path)
      return name.endsWith('.go') && !name.endsWith('_test.go') && !/^[._]/.test(name)
    })
    if (sources.length) packages.set(dir, sources.sort())
  }
  return { modules, roots, packages }
}

function goPackage(
  path: string,
  from: string,
  line: number,
  index: ReturnType<typeof indexGo>,
): Dependency[] {
  if (path.startsWith('/') || /^\.\.(\/|$)/.test(posix.join(posix.dirname(from), path)))
    return [{ line, issue: 'outside' }]
  const parts = path.split('/')
  if (parts.some((part) => !part || part === '.' || part === '..' || /[\\:\s]/.test(part)))
    return [{ line, issue: 'unsupported' }]
  // Match module path segments, never arbitrary string prefixes.
  let prefix = path
  while (!index.modules.has(prefix)) {
    const slash = prefix.lastIndexOf('/')
    if (slash < 0) return index.packages.has(path) ? [{ line, issue: 'unsupported' }] : []
    prefix = prefix.slice(0, slash)
  }
  let dir = index.modules.get(prefix)
  if (!dir) return [{ line, issue: 'unsupported' }]
  for (const part of parts.slice(prefix.split('/').length)) {
    dir = posix.join(dir, part)
    if (index.roots.has(dir)) return [{ line, issue: 'unsupported' }]
  }
  const targets = index.packages.get(dir)
  return targets ? expand(targets, from, line) : [{ line, issue: 'unresolved' }]
}

export function go(root: Node, from: string, inventory: Inventory): Dependency[] {
  const index = goIndexes.get(inventory) ?? indexGo(inventory)
  goIndexes.set(inventory, index)
  const result: Dependency[] = []
  let dir = posix.dirname(from)
  while (dir !== '.' && !index.roots.has(dir)) dir = posix.dirname(dir)
  // A broken or unsafe local manifest makes external and local paths indistinguishable.
  let unknownModule = !index.roots.get(dir)
  for (const spec of root.descendantsOfType('import_spec')) {
    if (!spec) continue
    const line = spec.startPosition.row + 1
    const path = spec.childForFieldName('path')?.text.slice(1, -1)
    if (spec.hasError || !path || path.length > 1024) result.push({ line, issue: 'unsupported' })
    else {
      const matches = goPackage(path, from, line, index)
      if (unknownModule && !matches.length && path.includes('/')) {
        result.push({ line, issue: 'unsupported' })
        unknownModule = false
      } else result.push(...matches)
    }
  }
  return result
}

function indexJava({ files }: Inventory) {
  const classes = new Map<string, string | null>()
  const packages = new Map<string, string[]>()
  const ambiguous = new Set<string>()
  const namespaces = new Set<string>()
  for (const path of files) {
    if (!path.endsWith('.java') || /(?:^|\/)(?:package|module)-info\.java$/.test(path)) continue
    const name = path.replace(/^(?:.*\/)?src\/(?:(?:main|test)\/java\/)?/, '').slice(0, -5)
    const dir = posix.dirname(name)
    if (classes.has(name)) ambiguous.add(dir)
    classes.set(name, classes.has(name) ? null : path)
    const group = packages.get(dir) ?? []
    group.push(path)
    packages.set(dir, group)
    namespaces.add(dir.split('/').slice(0, 2).join('/'))
  }
  for (const group of packages.values()) group.sort()
  return { classes, packages, namespaces, ambiguous }
}

export function java(root: Node, from: string, inventory: Inventory): Dependency[] {
  const index = javaIndexes.get(inventory) ?? indexJava(inventory)
  javaIndexes.set(inventory, index)
  const result: Dependency[] = []
  for (const decl of root.namedChildren) {
    if (decl?.type !== 'import_declaration') continue
    const line = decl.startPosition.row + 1
    if (decl.endIndex - decl.startIndex > 1024 || decl.hasError) {
      result.push({ line, issue: 'unsupported' })
      continue
    }
    const parts = decl.descendantsOfType('identifier').map((part) => part?.text)
    const children = decl.children
    const wildcard = children.some((child) => child?.type === 'asterisk')
    const member = children.some((child) => child?.type === 'static')
    if (member && !wildcard) parts.pop()
    const name = parts.join('/')
    const group = wildcard && !member ? index.packages.get(name) : undefined
    if (group) {
      if (index.ambiguous.has(name) || index.classes.has(name))
        result.push({ line, issue: 'unsupported' })
      else result.push(...expand(group, from, line))
      continue
    }
    // A static member or nested type belongs to its enclosing source file.
    let owner = name
    while (owner !== '.' && !index.classes.has(owner)) owner = posix.dirname(owner)
    const target = index.classes.get(owner)
    if (target === null) result.push({ line, issue: 'unsupported' })
    else if (target) result.push({ line, target })
    else if (
      index.packages.has(posix.dirname(name)) ||
      index.namespaces.has(parts.slice(0, 2).join('/'))
    )
      result.push({ line, issue: 'unresolved' })
  }
  return result
}
