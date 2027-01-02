import { posix } from 'node:path'
import { matchesGlob } from '../core/glob.js'
import { CONFIG_FILE, type Config } from '../config/index.js'
import type { Finding, Graph, Reader } from '../core/types.js'
import { language, supportsImports } from '../core/languages.js'
import type { Inventory } from './dependencies.js'
import { CSharpIndex } from './csharp.js'
import { parseDependencies } from './tree.js'
import { resolveImport } from './resolution.js'
import { parseSource } from './syntax.js'
import { checkContracts } from './contracts.js'
import { reviewSource } from './changes.js'
import { findCycles } from './quality.js'
import type { createAnalysisCache } from './cache.js'
export { createAnalysisCache } from './cache.js'

type Edge = Graph['edges'][number]

const gaps = {
  unreadable: 'The file is missing, unsafe to read, too large or not UTF-8.',
  complexity: 'The parser reached its nesting limit.',
  syntax: 'The source parser reported invalid or unsupported syntax.',
  unsupported: 'The module reference is computed or uses an unsupported path or alias.',
  unresolved: 'No file matches this local module reference in the Git snapshot.',
  outside: 'The module reference points outside the repository.',
  excluded: 'The target is excluded or has an unsupported file type.',
}

function looksLikeStorageAccess(
  from: string,
  to: string,
  sources: Config['architecture']['layers'],
  targets: Config['architecture']['layers'],
) {
  return (
    !sources.some((l) => l.forbidImportsFrom.length || l.allowImportsFrom) &&
    !targets.some((l) => l.publicFiles) &&
    /(^|\/)(ui|components|views|frontend)\/|\.tsx$|\.jsx$/i.test(from) &&
    /(^|\/)(database|db|persistence|prisma)(\/|\.)/i.test(to)
  )
}

function boundaryCheck(
  files: string[],
  { layers, exceptions }: Config['architecture'],
  findings: Finding[],
) {
  const memberships = new Map(
    files.map((file) => [
      file,
      layers.filter((layer) => layer.patterns.some((p) => matchesGlob(file, p))),
    ]),
  )
  const active = new Set(
    layers.flatMap((l) =>
      l.forbidImportsFrom.length || l.allowImportsFrom || l.publicFiles || l.protected
        ? [l.name, ...l.forbidImportsFrom, ...(l.allowImportsFrom ?? [])]
        : [],
    ),
  )
  for (const matches of memberships.values()) for (const layer of matches) active.delete(layer.name)
  for (const name of active)
    findings.push({
      rule: 'architecture.empty-layer',
      path: CONFIG_FILE,
      severity: 'warning',
      confidence: 'confirmed',
      evidence: 'Layer "' + name + '" participates in a rule but matches no selected files.',
      explanation: 'A moved directory or stale pattern could leave this boundary unenforced.',
      suggestion: 'Compare layer patterns with the live map and check source filters.',
    })
  return ({ from, to, line, declared }: Edge) => {
    if (exceptions.some((rule) => rule.from === from && rule.to === to)) return
    const sources = memberships.get(from) ?? []
    const targets = memberships.get(to) ?? []
    if (!declared && looksLikeStorageAccess(from, to, sources, targets)) {
      findings.push({
        rule: 'architecture.direct-storage',
        path: from,
        line,
        severity: 'warning',
        confidence: 'potential',
        evidence: `${from} imports ${to}.`,
        explanation:
          'These paths suggest a screen talks directly to storage. File names alone cannot establish a boundary.',
        suggestion: 'Look for an existing service or API before adding database access to the UI.',
      })
    }
    function violation(explanation: string, rule = 'architecture.forbidden-import') {
      findings.push({
        rule,
        path: declared ? CONFIG_FILE : from,
        line: declared ? undefined : line,
        severity: 'error',
        confidence: 'confirmed',
        evidence: declared
          ? `Declared dependency from ${from} to ${to}.`
          : `${from} imports ${to}.`,
        explanation,
        suggestion: 'Use an allowed interface, or document and review a specific exception.',
      })
    }
    for (const source of sources) {
      const denied = targets.find((target) => source.forbidImportsFrom.includes(target.name))
      if (denied) return violation(`Layer "${source.name}" forbids imports from "${denied.name}".`)
      if (
        source.allowImportsFrom &&
        !targets.some(
          (target) => target === source || source.allowImportsFrom?.includes(target.name),
        )
      )
        return violation(
          `Layer "${source.name}" only allows internal imports and these layers — ${source.allowImportsFrom.join(', ') || 'none'}.`,
        )
    }
    for (const target of targets) {
      if (
        target.publicFiles &&
        !sources.includes(target) &&
        !target.publicFiles.some((p) => matchesGlob(to, p))
      )
        return violation(
          `External callers of "${target.name}" must use ${target.publicFiles.join(', ')}.`,
          'architecture.private-import',
        )
    }
  }
}

function likelyEntry(path: string) {
  return /(?:^|\/)(?:pages|app|routes|tests?|__tests__)\/|(?:^|\/)(?:index|main|server|cli|app|page|layout|route)\.|\.(?:config|test|spec|d)\./.test(
    path,
  )
}

export async function analyze(
  paths: string[],
  read: Reader,
  config: Config,
  changed?: ReadonlySet<string>,
  baseline?: Reader,
  previous?: Reader,
  cache?: ReturnType<typeof createAnalysisCache>,
): Promise<Graph> {
  const { architecture, checks, include, exclude } = config
  const inventory = new Set(paths)
  const files = [...inventory]
    .filter(
      (path) =>
        (language(path) || config.mapOnly.some((p) => matchesGlob(path, p))) &&
        include.some((p) => matchesGlob(path, p)) &&
        !exclude.some((p) => matchesGlob(path, p)),
    )
    .sort()
  const sources = new Set(files)
  const findings: Finding[] = []
  const edges: Edge[] = []
  const checkBoundary = checks.boundaries ? boundaryCheck(files, architecture, findings) : undefined
  const byDirectory = new Map<string, string[]>()
  for (const path of inventory) {
    const dir = posix.dirname(path)
    const group = byDirectory.get(dir) ?? []
    group.push(path)
    byDirectory.set(dir, group)
  }
  const snapshot: Inventory = { files: inventory, read, byDirectory, csharp: new CSharpIndex() }
  const mapped = new Map<string, string[]>()
  function connect(edge: Edge) {
    edges.push(edge)
    checkBoundary?.(edge)
  }
  for (const { from, to } of architecture.links) {
    if (sources.has(from) && sources.has(to)) connect({ from, to, declared: true })
    else
      findings.push({
        path: CONFIG_FILE,
        rule: 'analysis.stale-link',
        severity: 'warning',
        confidence: 'confirmed',
        evidence: `Declared link ${from} → ${to} has a missing or excluded endpoint.`,
        explanation: 'Both paths must be included in the selected snapshot.',
        suggestion: 'Check the paths, inclusion rules and mapOnly patterns.',
      })
  }
  const seen = new Map<string, { path: string; line: number }>()
  const structures = new Map<string, { path: string; line: number }>()
  const declarations = new Map<string, ReturnType<typeof parseSource>['declarations']>()
  const implementations: NonNullable<Graph['implementations']> = []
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

  function compareBodies(
    from: string,
    bodies: { line: number; hash: string; structure?: string }[],
    method: string,
  ) {
    for (const { hash, line, structure } of bodies) {
      const exact = seen.get(hash)
      const similar = structure && structures.get(structure)
      const match = exact || similar
      if (!exact) seen.set(hash, { path: from, line })
      if (structure && !similar) structures.set(structure, { path: from, line })
      if (match && (!changed || changed.has(from))) {
        findings.push({
          rule: exact ? 'duplication.function' : 'duplication.near',
          path: from,
          line,
          severity: 'warning',
          confidence: 'potential',
          evidence: `Function body matches ${match.path}:${match.line} ${exact ? method : 'after normalizing identifier patterns and numeric literals'}.`,
          explanation:
            'Two copies of one rule can diverge. Similar code can also serve different purposes.',
          suggestion: `Inspect ${match.path}:${match.line} and its tests. Reuse it only if the inputs, behavior and ownership agree.`,
        })
      }
    }
  }
  // During review prefer unchanged implementations as duplication baselines.
  const order = changed
    ? [...files.filter((p) => !changed.has(p)), ...files.filter((p) => changed.has(p))]
    : files
  for (const from of order) {
    const lang = language(from)
    if (!lang || !supportsImports(lang)) {
      const label = lang ?? 'Custom'
      const list = mapped.get(label) ?? []
      list.push(from)
      mapped.set(label, list)
      continue
    }
    const text = read(from)
    if (text === undefined) {
      gap(from, 'unreadable')
      continue
    }
    let parsed
    let inspected: ReturnType<typeof parseSource> | undefined
    try {
      if (lang !== 'JavaScript' && lang !== 'TypeScript') {
        const {
          dependencies,
          errorLine,
          bodies,
          implementations: names,
        } = await parseDependencies(lang, from, text, snapshot, checks.duplication)
        if (errorLine) gap(from, 'syntax', errorLine)
        else compareBodies(from, bodies, 'after normalizing line endings')
        for (const entry of names) implementations.push({ path: from, ...entry })
        for (const ref of dependencies) {
          if ('target' in ref && sources.has(ref.target))
            connect({ from, to: ref.target, line: ref.line })
          else if (checks.resolution)
            gap(
              from,
              'issue' in ref ? ref.issue : inventory.has(ref.target) ? 'excluded' : 'unresolved',
              ref.line,
            )
        }
        continue
      }
      if (previous && changed?.has(from))
        inspected = parseSource(from, text, checks.duplication, true)
      parsed =
        inspected ??
        cache?.parse(from, text, checks.duplication) ??
        parseSource(from, text, checks.duplication)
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
      connect({ from, to: result.path, line })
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
    for (const entry of parsed.declarations.slice(0, 5))
      implementations.push({ path: from, ...entry })
    if (previous && inspected)
      findings.push(...reviewSource(from, inspected, previous, checks.maxComplexity))
    if (checks.unusedExports && !likelyEntry(from)) declarations.set(from, parsed.declarations)
    compareBodies(from, parsed.bodies, 'after printing without comments')
  }

  for (const { from, line, to } of snapshot.csharp.resolve()) {
    if (to) connect({ from, line, to })
    else if (checks.resolution) gap(from, 'unsupported', line)
  }
  for (const [label, paths] of mapped)
    findings.push({
      path: paths[0] ?? CONFIG_FILE,
      rule: 'analysis.map-only',
      severity: 'warning',
      confidence: 'confirmed',
      evidence: `${label} · ${paths.length} files mapped without automatic dependency extraction.`,
      explanation: 'Only explicitly declared links can be checked for these sources.',
      suggestion:
        'Review dependencies manually, declare cross-module links or run a trusted language-specific checker.',
    })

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
  if (previous && changed)
    for (const path of changed) {
      if (
        !inventory.has(path) &&
        (language(path) === 'JavaScript' || language(path) === 'TypeScript') &&
        include.some((p) => matchesGlob(path, p)) &&
        !exclude.some((p) => matchesGlob(path, p))
      )
        findings.push(...reviewSource(path, undefined, previous, checks.maxComplexity))
    }
  findings.push(...checkContracts(config, sources, read, baseline))
  if (checks.cycles) findings.push(...findCycles(edges, changed))
  return { files, edges, findings, implementations }
}
