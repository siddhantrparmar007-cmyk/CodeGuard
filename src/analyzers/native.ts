import { posix } from 'node:path'
import type { Node } from '@vscode/tree-sitter-wasm'
import type { Dependency, Inventory } from './dependencies.js'

function literal(node: Node | null) {
  if (
    !node ||
    node.endIndex - node.startIndex > 4096 ||
    node.hasError ||
    !['string_literal', 'string', 'encapsed_string'].includes(node.type)
  )
    return
  if (node.namedChildCount !== 1 || node.firstNamedChild?.type !== 'string_content') return
  return node.firstNamedChild.text
}

function local(
  files: Inventory['files'],
  dir: string,
  path: string | undefined,
  line: number,
): Dependency {
  if (!path || /[\\:\p{Cc}]/u.test(path)) return { line, issue: 'unsupported' }
  const target = posix.join(dir, path)
  if (path.startsWith('/') || target === '..' || target.startsWith('../'))
    return { line, issue: 'outside' }
  return files.has(target) ? { line, target } : { line, issue: 'unresolved' }
}

export function cpp(root: Node, from: string, { files }: Inventory): Dependency[] {
  const results: Dependency[] = []
  for (const node of root.descendantsOfType('preproc_include')) {
    if (!node) continue
    const path = node.childForFieldName('path')
    if (path?.type === 'system_lib_string') continue
    results.push(local(files, posix.dirname(from), literal(path), node.startPosition.row + 1))
  }
  return results
}

function phpInclude(node: Node, dir: string, files: Inventory['files']): Dependency {
  const line = node.startPosition.row + 1
  let value = node.lastNamedChild
  let remaining = 32
  while (value?.type === 'parenthesized_expression' && remaining-- > 0) value = value.lastNamedChild
  if (value?.type === 'binary_expression' && value.childForFieldName('operator')?.text === '.') {
    const left = value.childForFieldName('left')
    const suffix = literal(value.childForFieldName('right'))
    if (left && left.endIndex - left.startIndex <= 128 && suffix?.startsWith('/')) {
      if (left.type === 'name' && left.text.toUpperCase() === '__DIR__')
        return local(files, dir, '.' + suffix, line)
      if (left.type === 'function_call_expression') {
        const base = /^dirname\s*\(\s*__(FILE|DIR)__\s*\)$/i.exec(left.text)?.[1]
        if (base)
          return local(files, dir, (base.toUpperCase() === 'DIR' ? '..' : '.') + suffix, line)
      }
    }
    return { line, issue: 'unsupported' }
  }
  // PHP's runtime working directory is unknown. Consider the repository
  // root and the including file's directory, rejecting conflicting matches.
  const path = literal(value)
  const nearby = local(files, dir, path, line)
  const atRoot = local(files, '.', path, line)
  if ('target' in atRoot) {
    if ('target' in nearby && atRoot.target !== nearby.target) return { line, issue: 'unsupported' }
    return atRoot
  }
  return nearby
}

export function php(root: Node, from: string, { files }: Inventory): Dependency[] {
  const results: Dependency[] = []
  const types = [
    'include_expression',
    'include_once_expression',
    'require_expression',
    'require_once_expression',
  ]
  for (const node of root.descendantsOfType(types)) {
    if (node) results.push(phpInclude(node, posix.dirname(from), files))
  }
  return results
}

// Rust module files can live at either foo.rs or foo/mod.rs. Never guess
// which file to enforce when a snapshot contains both layouts.
function moduleFile(files: Inventory['files'], stem: string, line: number): Dependency | undefined {
  const file = stem + '.rs'
  const index = posix.join(stem, 'mod.rs')
  if (files.has(file) && files.has(index)) return { line, issue: 'unsupported' }
  if (files.has(file)) return { line, target: file }
  if (files.has(index)) return { line, target: index }
}

function crateDirectory(files: Inventory['files'], dir: string) {
  for (let i = 0; i < 64; i++) {
    if (
      posix.basename(dir) === 'src' ||
      files.has(posix.join(dir, 'lib.rs')) ||
      files.has(posix.join(dir, 'main.rs'))
    )
      return dir
    if (dir === '.') return '.'
    dir = posix.dirname(dir)
  }
}

function rustName(node: Node) {
  const name = node.childForFieldName('name')
  if (name && name.endIndex - name.startIndex <= 256) return name.text.replace(/^r#/, '')
}

function scope(node: Node, directory: string) {
  const names: string[] = []
  let parent = node.parent
  for (let i = 0; parent && i < 64; i++) {
    if (parent.type === 'mod_item') {
      const name = rustName(parent)
      if (!name) return
      names.unshift(name)
    }
    parent = parent.parent
  }
  if (!parent) return posix.join(directory, ...names)
}

function declaredModule(
  node: Node,
  dir: string,
  pathBase: string,
  files: Inventory['files'],
  line: number,
): Dependency {
  let previous = node.previousNamedSibling
  let remaining = 64
  while (
    previous?.type === 'attribute_item' ||
    previous?.type === 'line_comment' ||
    previous?.type === 'block_comment'
  ) {
    if (--remaining < 0) return { line, issue: 'unsupported' }
    const attribute = previous.firstNamedChild
    if (attribute?.firstNamedChild?.text === 'path') {
      return local(files, pathBase, literal(attribute.childForFieldName('value')), line)
    }
    previous = previous.previousNamedSibling
  }
  const name = rustName(node)
  if (!name) return { line, issue: 'unsupported' }
  return moduleFile(files, posix.join(dir, name), line) ?? { line, issue: 'unresolved' }
}

function resolveUse(
  parts: string[],
  dir: string,
  crate: string,
  files: Inventory['files'],
  line: number,
): Dependency | undefined {
  const [first] = parts
  const local = first === 'crate' || first === 'self' || first === 'super'
  if (first === 'crate') dir = crate
  if (first === 'crate' || first === 'self') parts.shift()
  while (parts[0] === 'super') {
    if (dir === crate || dir === '.') return { line, issue: 'outside' }
    dir = posix.dirname(dir)
    parts.shift()
  }
  if (parts.at(-1) === 'self') parts.pop()
  if (!parts.length) {
    if (dir !== crate) return moduleFile(files, dir, line)
    const roots = ['lib.rs', 'main.rs'].map((p) => posix.join(crate, p)).filter((p) => files.has(p))
    if (roots.length > 1) return { line, issue: 'unsupported' }
    return roots[0] ? { line, target: roots[0] } : undefined
  }
  // The trailing segments may name items (functions, types, etc.) instead
  // of modules. Resolve the longest file-backed module prefix.
  while (parts.length) {
    const result = moduleFile(files, posix.join(dir, ...parts), line)
    if (result) return result
    parts.pop()
  }
  if (local) return { line, issue: 'unresolved' }
}

function useTargets(
  node: Node,
  dir: string,
  crate: string,
  files: Inventory['files'],
  line: number,
) {
  const targets = new Map<string, Dependency>()
  let remaining = 512
  function visit(item: Node | null, prefix: string[], depth: number) {
    if (!item || depth > 32 || --remaining < 0 || item.hasError) {
      targets.set('!unsupported', { line, issue: 'unsupported' })
      return
    }
    if (item.type === 'use_list') {
      for (const child of item.namedChildren) {
        if (child?.type !== 'line_comment' && child?.type !== 'block_comment')
          visit(child, prefix, depth + 1)
        if (remaining < 0) break
      }
      return
    }
    const path =
      item.type === 'use_wildcard'
        ? item.firstNamedChild
        : item.type === 'scoped_use_list' || item.type === 'use_as_clause'
          ? item.childForFieldName('path')
          : item
    const text = path?.text ?? ''
    if (text.startsWith('::')) return
    const parts = [
      ...prefix,
      ...text
        .split('::')
        .filter(Boolean)
        .map((s) => s.trim().replace(/^r#/, '')),
    ]
    if (
      parts.length > 32 ||
      parts.join('/').length > 1024 ||
      parts.some((p) => !/^[\p{ID_Start}_][\p{ID_Continue}]*$/u.test(p))
    ) {
      targets.set('!unsupported', { line, issue: 'unsupported' })
      return
    }
    if (item.type === 'scoped_use_list')
      return visit(item.childForFieldName('list'), parts, depth + 1)
    const dependency = resolveUse(parts, dir, crate, files, line)
    if (dependency)
      targets.set('target' in dependency ? dependency.target : '!' + dependency.issue, dependency)
  }
  visit(node.childForFieldName('argument'), [], 0)
  return targets.values()
}

export function rust(root: Node, from: string, { files }: Inventory): Dependency[] {
  const results: Dependency[] = []
  const parent = posix.dirname(from)
  const crate = crateDirectory(files, parent)
  const directory = ['lib.rs', 'main.rs', 'mod.rs'].includes(posix.basename(from))
    ? parent
    : from.slice(0, -3)
  for (const node of root.descendantsOfType(['mod_item', 'use_declaration'])) {
    if (!node || node.childForFieldName('body')) continue
    const line = node.startPosition.row + 1
    const dir = scope(node, directory)
    if (!dir || !crate || node.endIndex - node.startIndex > 16384) {
      results.push({ line, issue: 'unsupported' })
    } else if (node.type === 'mod_item') {
      results.push(declaredModule(node, dir, dir === directory ? parent : dir, files, line))
    } else {
      for (const result of useTargets(node, dir, crate, files, line)) {
        if (!('target' in result) || result.target !== from) results.push(result)
      }
    }
  }
  return results
}
