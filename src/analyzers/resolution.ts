import { posix } from 'node:path'

const extensions = ['.ts', '.tsx', '.d.ts', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs']
const substitutions = new Map([
  ['.js', ['.ts', '.tsx', '.d.ts', '.js', '.jsx']],
  ['.jsx', ['.tsx', '.d.ts', '.jsx']],
  ['.cjs', ['.cts', '.d.cts', '.cjs']],
  ['.mjs', ['.mts', '.d.mts', '.mjs']],
])

export function isSource(path: string) {
  return extensions.includes(posix.extname(path))
}

function aliasTarget(specifier: string, aliases: Record<string, string>) {
  if (Object.hasOwn(aliases, specifier)) return aliases[specifier]
  let longest = 0
  let target: string | undefined
  for (const [pattern, replacement] of Object.entries(aliases)) {
    if (!pattern.endsWith('*') || pattern.length <= longest) continue
    const prefix = pattern.slice(0, -1)
    if (specifier.startsWith(prefix)) {
      longest = pattern.length
      target = replacement.slice(0, -1) + specifier.slice(prefix.length)
    }
  }
  return target
}

type Resolution =
  | { kind: 'local'; path: string }
  | { kind: 'package' | 'unresolved' | 'unsupported' | 'outside' | 'excluded' }

// Resolve only against the supplied Git snapshot. The compiler's ordinary host
// could otherwise consult the working tree during staged review.
export function resolveImport(
  from: string,
  specifier: string | undefined,
  aliases: Record<string, string>,
  inventory: ReadonlySet<string>,
  sources: ReadonlySet<string>,
): Resolution {
  if (!specifier || specifier.includes('\\') || specifier.includes('\0')) {
    return { kind: 'unsupported' }
  }
  const relative = /^\.{1,2}(?:\/|$)/.test(specifier)
  const target = relative
    ? posix.join(posix.dirname(from), specifier)
    : aliasTarget(specifier, aliases)
  if (target === undefined) {
    if (specifier.startsWith('node:')) return { kind: 'package' }
    return { kind: /^(?:[~@]?\/|#)|:/.test(specifier) ? 'unsupported' : 'package' }
  }
  const path = posix.normalize(target)
  if (path === '..' || path.startsWith('../') || path.startsWith('/')) {
    return { kind: 'outside' }
  }

  const extension = posix.extname(path)
  const replacements = substitutions.get(extension)
  const candidates: string[] = []
  const directory = /(?:^|\/)\.{1,2}$|\/$/.test(specifier)
  if (!directory) {
    if (replacements) {
      for (const suffix of replacements) candidates.push(path.slice(0, -extension.length) + suffix)
    } else {
      candidates.push(path)
      if (!isSource(path)) for (const suffix of extensions) candidates.push(path + suffix)
    }
  }
  if (directory || !isSource(path)) {
    for (const suffix of extensions) candidates.push(posix.join(path, 'index' + suffix))
  }
  const found = candidates.find((file) => inventory.has(file))
  if (!found) return { kind: 'unresolved' }
  if (!sources.has(found)) return { kind: 'excluded' }
  return { kind: 'local', path: found }
}
