import { posix } from 'node:path'
import { CONFIG_FILE, type Config } from '../config/index.js'
import type { Finding, Graph, Reader } from '../core/types.js'
import { isSource, resolveImport } from './resolution.js'
import { parseSource } from './syntax.js'

type Edge = Graph['edges'][number]

const gaps = {
  unreadable: 'The file is missing, unsafe to read, too large or not UTF-8.',
  complexity: 'The parser reached its nesting limit.',
  syntax: 'The TypeScript parser reported invalid syntax.',
  unsupported: 'The module reference is computed or uses an unsupported path or alias.',
  unresolved: 'No file matches this local module reference in the Git snapshot.',
  outside: 'The module reference points outside the repository.',
  excluded: 'The target is excluded or has an unsupported file type.',
}

function boundaryCheck(
  files: string[],
  { layers, exceptions }: Config['architecture'],
  findings: Finding[],
) {
  const memberships = new Map(
    files.map((file) => [
      file,
      layers.filter((layer) => layer.patterns.some((p) => posix.matchesGlob(file, p))),
    ]),
  )
  const active = new Set(
    layers.flatMap((l) => (l.forbidImportsFrom.length ? [l.name, ...l.forbidImportsFrom] : [])),
  )
  for (const matches of memberships.values()) for (const layer of matches) active.delete(layer.name)
  for (const name of active)
    findings.push({
      rule: 'architecture.empty-layer',
      path: CONFIG_FILE,
      severity: 'warning',
      confidence: 'confirmed',
      evidence: 'Layer "' + name + '" participates in a prohibition but matches no selected files.',
      explanation: 'A moved directory or stale pattern could leave this boundary unenforced.',
      suggestion: 'Compare layer patterns with the live map and check source filters.',
    })
  return ({ from, to, line }: Edge) => {
    if (exceptions.some((rule) => rule.from === from && rule.to === to)) return
    for (const source of memberships.get(from) ?? []) {
      for (const target of memberships.get(to) ?? []) {
        if (!source.forbidImportsFrom.includes(target.name)) continue
        findings.push({
          rule: 'architecture.forbidden-import',
          path: from,
          line,
          severity: 'error',
          confidence: 'confirmed',
          evidence: `${from} imports ${to}.`,
          explanation: `Layer "${source.name}" forbids imports from "${target.name}".`,
          suggestion: 'Use an allowed interface, or document and review a specific exception.',
        })
        // Overlapping patterns can match many layer pairs. Report the first
        // violated rule for this dependency rather than a cross-product.
        return
      }
    }
  }
}

function likelyEntry(path: string) {
  return /(?:^|\/)(?:pages|app|routes|tests?|__tests__)\/|(?:^|\/)(?:index|main|server|cli|app|page|layout|route)\.|\.(?:config|test|spec|d)\./.test(
    path,
  )
}

export function analyze(
  paths: string[],
  read: Reader,
  config: Config,
  changed?: ReadonlySet<string>,
): Graph {
  const { architecture, checks, include, exclude } = config
  const inventory = new Set(paths)
  const files = [...inventory]
    .filter(
      (path) =>
        isSource(path) &&
        include.some((p) => posix.matchesGlob(path, p)) &&
        !exclude.some((p) => posix.matchesGlob(path, p)),
    )
    .sort()
  const sources = new Set(files)
  const findings: Finding[] = []
  const edges: Edge[] = []
  const checkBoundary = checks.boundaries ? boundaryCheck(files, architecture, findings) : undefined
  const seen = new Map<string, { path: string; line: number }>()
  const declarations = new Map<string, ReturnType<typeof parseSource>['declarations']>()
  const consumers = new Map<string, Set<string> | null>()

  function gap(path: string, reason: keyof typeof gaps, line?: number) {
    const parsing = reason === 'unreadable' || reason === 'syntax' || reason === 'complexity'
    findings.push({
      rule: `${parsing ? 'analysis' : 'resolution'}.${reason}`,
      path,
      line,
      severity: 'warning',
      confidence: 'potential',
      evidence: gaps[reason],
      explanation: 'Dependency coverage may be incomplete at this location.',
      suggestion: parsing
        ? 'Inspect the file and its syntax, then rerun the check.'
        : 'Verify the target, configured aliases and source filters, or review this dependency manually.',
    })
  }

  // During review prefer unchanged implementations as duplication baselines.
  const order = changed
    ? [...files.filter((p) => !changed.has(p)), ...files.filter((p) => changed.has(p))]
    : files
  for (const from of order) {
    const text = read(from)
    if (text === undefined) {
      gap(from, 'unreadable')
      continue
    }
    let parsed
    try {
      parsed = parseSource(from, text, checks.duplication)
    } catch (error) {
      if (!(error instanceof RangeError)) throw error
      gap(from, 'complexity')
      continue
    }
    if (parsed.errorLine) gap(from, 'syntax', parsed.errorLine)

    for (const { line, specifier, names } of parsed.references) {
      const result = resolveImport(from, specifier, architecture.aliases, inventory, sources)
      if (result.kind === 'package') continue
      if (result.kind !== 'local') {
        if (checks.resolution) gap(from, result.kind, line)
        continue
      }
      const edge = { from, to: result.path, line }
      edges.push(edge)
      checkBoundary?.(edge)
      if (checks.unusedExports) {
        // One opaque consumer (namespace, require, barrel, dynamic import)
        // is enough to invalidate negative evidence from named imports.
        const used = consumers.get(result.path)
        if (!names?.length) consumers.set(result.path, null)
        else if (used !== null) {
          const namesUsed = used ?? new Set<string>()
          for (const name of names) namesUsed.add(name)
          consumers.set(result.path, namesUsed)
        }
      }
    }
    if (parsed.errorLine) continue
    if (checks.unusedExports && !likelyEntry(from)) declarations.set(from, parsed.declarations)
    for (const { hash, line } of parsed.bodies) {
      const match = seen.get(hash)
      if (!match) seen.set(hash, { path: from, line })
      else if (!changed || changed.has(from)) {
        findings.push({
          rule: 'duplication.function',
          path: from,
          line,
          severity: 'warning',
          confidence: 'potential',
          evidence: `Function body matches ${match.path}:${match.line} after printing without comments.`,
          explanation: 'These implementations could drift independently.',
          suggestion:
            'Compare their responsibilities and tests before deciding whether to reuse one.',
        })
      }
    }
  }

  for (const [path, exports] of declarations) {
    const used = consumers.get(path)
    if (!used) continue
    for (const { name, line } of exports) {
      if (used.has(name)) continue
      findings.push({
        rule: 'unusedExports.named',
        path,
        line,
        severity: 'info',
        confidence: 'potential',
        evidence: `Other named imports were found for this module, but none for "${name}".`,
        explanation:
          'This export may only be used internally, dynamically or by external consumers.',
        suggestion:
          'Check package exports, framework conventions and runtime consumers before changing it.',
      })
    }
  }
  return { files, edges, findings }
}
