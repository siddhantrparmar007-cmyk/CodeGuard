import { posix } from 'node:path'

const parsed = {
  TypeScript: ['ts', 'tsx', 'mts', 'cts'],
  JavaScript: ['js', 'jsx', 'mjs', 'cjs'],
  Python: ['py', 'pyi', 'pyw'],
  Go: ['go'],
  Java: ['java'],
  'C#': ['cs', 'csx'],
  Ruby: ['rb'],
  Rust: ['rs'],
  PHP: ['php', 'phtml'],
  C: ['c', 'h'],
  'C++': ['cc', 'cpp', 'cxx', 'hpp', 'hxx', 'hh', 'ipp'],
  CSS: ['css'],
  Bash: ['sh', 'bash'],
}
const mapped = {
  Kotlin: ['kt', 'kts'],
  Swift: ['swift'],
  Dart: ['dart'],
  Scala: ['scala', 'sc'],
  Vue: ['vue'],
  Svelte: ['svelte'],
  HTML: ['htm', 'html'],
  Astro: ['astro'],
  SQL: ['sql'],
  Sass: ['sass', 'scss'],
  Less: ['less'],
  Lua: ['lua'],
  R: ['r'],
  Julia: ['jl'],
  Zig: ['zig'],
  Elixir: ['ex', 'exs'],
  Erlang: ['erl', 'hrl'],
  Haskell: ['hs'],
  OCaml: ['ml', 'mli'],
  Clojure: ['clj', 'cljs', 'cljc'],
  'F#': ['fs', 'fsi', 'fsx'],
  'Objective-C': ['m', 'mm'],
  Groovy: ['groovy'],
  Perl: ['pl', 'pm'],
  PowerShell: ['ps1', 'psm1'],
  Terraform: ['tf'],
  Solidity: ['sol'],
  Protobuf: ['proto'],
  GraphQL: ['gql', 'graphql'],
  Assembly: ['asm', 's'],
}
export type ParsedLanguage = keyof typeof parsed
export type Language = ParsedLanguage | keyof typeof mapped
const extensions = new Map<string, Language>()
for (const [name, suffixes] of Object.entries({ ...parsed, ...mapped })) {
  for (const suffix of suffixes) extensions.set('.' + suffix, name as Language)
}

export function language(path: string) {
  return extensions.get(posix.extname(path).toLowerCase())
}
export function supportsImports(name: Language): name is ParsedLanguage {
  return Object.hasOwn(parsed, name)
}

export function languageCoverage(paths: string[], includeCustom = false) {
  const counts = new Map<Language | 'Custom', number>()
  for (const path of paths) {
    const name = language(path) ?? (includeCustom ? 'Custom' : undefined)
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return [...counts.keys()].sort().map((name) => ({
    name,
    files: counts.get(name) ?? 0,
    imports: name !== 'Custom' && supportsImports(name),
  }))
}

export type Coverage = ReturnType<typeof languageCoverage>

export function coverageLabel(groups: Coverage) {
  return groups
    .map((group) => group.name + ' (' + group.files + (group.imports ? '' : ', map only') + ')')
    .join(', ')
}
