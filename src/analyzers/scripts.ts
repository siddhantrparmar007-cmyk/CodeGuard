import { posix } from 'node:path'
import type { Node } from '@vscode/tree-sitter-wasm'
import type { Dependency, Inventory } from './dependencies.js'

// Search a bounded set of local roots. Never consult interpreter settings,
// installed packages, or a process's current Python/Ruby load path.
function roots(from: string, layout: 'src' | 'lib') {
  const result = new Set(['.', layout])
  let dir = posix.dirname(from)
  for (let i = 0; dir !== '.' && i < 12; i++, dir = posix.dirname(dir)) {
    if (layout === 'src' || posix.basename(dir) === 'lib') result.add(dir)
    result.add(posix.join(dir, layout))
  }
  return [...result]
}

function dependency(line: number, matches: Set<string>, local: boolean): Dependency | undefined {
  if (matches.size > 1) return { line, issue: 'unsupported' }
  const [target] = matches
  if (target) return { line, target }
  if (local) return { line, issue: 'unresolved' }
}

function outside(path: string) {
  return path === '..' || path.startsWith('../') || posix.isAbsolute(path)
}

function pythonModule(
  line: number,
  name: string,
  member: string | undefined,
  from: string,
  search: string[],
  { files, byDirectory }: Inventory,
): Dependency | undefined {
  if (!name || name.length > 512 || (member && member.length > 512))
    return { line, issue: 'unsupported' }
  const level = name.match(/^\.+/)?.[0].length ?? 0
  const module = name.slice(level).replaceAll('.', '/')
  const bases = level ? [posix.join(posix.dirname(from), '../'.repeat(level - 1))] : search
  const first = module.split('/', 1)[0] ?? ''
  const matches = new Set<string>()
  let local = level > 0
  function collect(path: string) {
    let found = false
    for (const stem of [path, posix.join(path, '__init__')]) {
      const target = files.has(stem + '.py') ? stem + '.py' : stem + '.pyi'
      if (files.has(target)) {
        matches.add(target)
        found = true
      }
    }
    return found
  }
  for (const base of bases) {
    const path = posix.join(base, module)
    if (outside(path)) return { line, issue: 'outside' }
    const prefix = posix.join(base, first)
    local ||= byDirectory.has(prefix) || files.has(prefix + '.py')
    // A from-import can refer to a submodule or to an attribute of
    // the module itself. Prefer a concrete child when one exists.
    if (member && collect(posix.join(path, member))) continue
    collect(path)
  }
  if (member && !module) matches.delete(from)
  return dependency(line, matches, local)
}

function literal(call: Node) {
  const arg = call.childForFieldName('arguments')?.firstNamedChild
  if (arg?.type !== 'string' || arg.endIndex - arg.startIndex > 512) return
  const content = arg.namedChildren.filter(
    (n) => n?.type !== 'string_start' && n?.type !== 'string_end',
  )
  const value = content[0]
  if (content.length === 1 && value?.type === 'string_content' && !/[\\\p{Cc}]/u.test(value.text)) {
    return value.text
  }
}

export function python(root: Node, from: string, inventory: Inventory): Dependency[] {
  const results: Dependency[] = []
  const search = roots(from, 'src')
  const loaders = new Set(['__import__', 'importlib.import_module'])
  for (const node of root.descendantsOfType([
    'import_statement',
    'import_from_statement',
    'call',
  ])) {
    if (!node) continue
    const line = node.startPosition.row + 1
    if (node.type === 'call') {
      const fn = node.childForFieldName('function')
      if (!fn || fn.endIndex - fn.startIndex > 128 || !loaders.has(fn.text.replace(/\s+/gu, '')))
        continue
      const name = literal(node)
      if (!name || !/^[\p{L}\p{N}_]+(?:\.[\p{L}\p{N}_]+)*$/u.test(name)) {
        results.push({ line, issue: 'unsupported' })
      } else {
        const dep = pythonModule(line, name, undefined, from, search, inventory)
        if (dep) results.push(dep)
      }
      continue
    }
    if (node.hasError || node.endIndex - node.startIndex > 8192) {
      results.push({ line, issue: 'unsupported' })
      continue
    }
    const module = node.childForFieldName('module_name')?.text.replace(/\s+/gu, '')
    const names = node.childrenForFieldName('name')
    if (module && !names.length) names.push(null) // from package import *
    const seen = new Set<string>()
    for (const item of names) {
      const name = (item?.childForFieldName('name') ?? item)?.text.replace(/\s+/gu, '')
      const alias = item?.childForFieldName('alias')?.text
      if (!module && name === 'importlib' && alias) loaders.add(alias + '.import_module')
      if (module === 'importlib' && name === 'import_module') loaders.add(alias ?? name)
      const dep = pythonModule(
        line,
        module ?? name ?? '',
        module ? name : undefined,
        from,
        search,
        inventory,
      )
      if (!dep) continue
      const key = 'target' in dep ? dep.target : dep.issue
      if (!seen.has(key)) results.push(dep)
      seen.add(key)
    }
  }
  return results
}

export function ruby(root: Node, from: string, { files, byDirectory }: Inventory): Dependency[] {
  const results: Dependency[] = []
  const search = roots(from, 'lib')
  for (const call of root.descendantsOfType('call')) {
    if (!call) continue
    const method = call.childForFieldName('method')?.text
    if (method !== 'require_relative' && method !== 'require') continue
    const receiver = call.childForFieldName('receiver')
    if (
      receiver &&
      (receiver.endIndex - receiver.startIndex > 8 ||
        !['Kernel', '::Kernel'].includes(receiver.text))
    )
      continue
    const line = call.startPosition.row + 1
    const path = literal(call)
    if (!path || path.startsWith('~') || path.includes(':')) {
      results.push({ line, issue: 'unsupported' })
      continue
    }
    const relative = method === 'require_relative'
    const explicit = /^\.{1,2}\//.test(path)
    const bases = relative ? [posix.dirname(from)] : explicit ? ['.'] : search
    const name = path.endsWith('.rb') ? path : path + '.rb'
    if (
      posix.isAbsolute(path) ||
      outside(relative ? posix.join(posix.dirname(from), name) : posix.normalize(name))
    ) {
      results.push({ line, issue: 'outside' })
      continue
    }
    const matches = new Set<string>()
    let local = relative || explicit
    for (const base of bases) {
      const target = posix.join(base, name)
      if (files.has(target)) matches.add(target)
      if (path.includes('/'))
        local ||= byDirectory.has(posix.join(base, path.split('/', 1)[0] ?? ''))
    }
    const dep = dependency(line, matches, local)
    if (dep) results.push(dep)
  }
  return results
}
