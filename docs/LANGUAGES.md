# Language coverage

The CLI runs on Node.js. The inspected project can use a different runtime, a mixture of languages or no package manager at all. CodeGuard reads Git paths and source text locally without starting a compiler toolchain or loading the application's dependencies.

## Automatic dependency analysis

An edge represents a source-level reference resolved against a Git snapshot. Exact layer exceptions, import restrictions, focus views and change review use the same paths for all 13 supported languages. A further 30 languages and formats have directory mapping.

| Language                  | Supported evidence                                                                                                   | Important limits                                                                                                |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| JavaScript and TypeScript | ES imports, re-exports, type imports, literal dynamic imports and `require`, relative paths and configured aliases   | No complete bundler, package exports, workspace, or `tsconfig` resolution                                       |
| Python                    | `import`, `from`, relative levels, package initializers, conventional `src` layouts and some literal dynamic imports | No interpreter search path, installed packages or runtime module evaluation                                     |
| Go                        | Imports matching module paths from local `go.mod` files, including nested modules                                    | Expands to package source files. Build constraints, replacements and `go.work` can change the result            |
| Java                      | Named, static, nested and wildcard imports under conventional source roots                                           | Assumes matching package directories and class filenames. No classpath or implicit references                   |
| C#                        | Namespace, static and alias `using` directives in `.cs` and `.csx`, including nested and file-scoped namespaces      | Uses local type declarations. No project, assembly or generated-code resolution                                 |
| Ruby                      | Literal `require_relative` and local `require` with conventional `lib` layouts                                       | No gem or framework autoload resolution                                                                         |
| Rust                      | Conventional file modules, path attributes and local `use` paths, including grouped imports                          | No Cargo feature, re-export or symbol evaluation                                                                |
| PHP                       | Literal includes and requires, common `__DIR__` and `dirname` joins                                                  | No Composer autoload or runtime include path. Bare paths consider the root and containing directory             |
| C and C++                 | Quoted includes relative to the including file, using the C++ grammar                                                | System headers, compiler search paths and preprocessor conditions need separate review                          |
| Bash                      | Literal `source` and `.` references in `.sh` and `.bash` files                                                       | Uses the containing directory and repository root. Shell expansions and runtime working directories need review |
| CSS                       | Local string and literal `url(...)` stylesheet imports                                                               | Remote URLs are ignored. No preprocessing or bundler aliases                                                    |

Java wildcard, C# and Go package expansion are limited to 64 files per import. The parser reports ambiguous and unsupported references where recognized. A resolved path does not establish runtime execution. External packages are generally outside this graph.

For C#, a `using Shop.Payments` can point to **every** included file declaring top-level types in that namespace. A using directive alone cannot establish which types are actually referenced. A `global using` contributes edges from the declaring file only. The index skips files with syntax errors, considers local names before outer names and ignores unmatched external names. Inspect ambiguous aliases, generated partial types, implicit imports and build-specific references manually. See the [C# fixtures](../tests/unit/declarations.test.ts).

## What the checks cover

| Capability                                            | JavaScript and TypeScript | Python, Go, Java, C#, Ruby, Rust, PHP, C, C++ and Bash | CSS                   | Map-only files |
| ----------------------------------------------------- | ------------------------- | ------------------------------------------------------ | --------------------- | -------------- |
| Directory map and declared links                      | Yes                       | Yes                                                    | Yes                   | Yes            |
| Focused local imports and import restrictions         | Observed and declared     | Observed and declared                                  | Observed and declared | Declared only  |
| Reuse candidates in context                           | Recognized exports        | Named declarations                                     | No                    | No             |
| Duplicate bodies                                      | Printed and structural    | Exact body with normalized line endings                | No                    | No             |
| Changed signatures, complexity and test-count signals | Syntax-based              | No                                                     | No                    | No             |

`codeguard context --changes` prioritizes implementations in changed files and their direct neighbors. With `--focus path/to/file`, candidates are restricted to that file and its neighbors. The context samples at most 12 implementations. The Tree-sitter index keeps up to five recognized declarations per file. A method or class can be private, local or unsuitable for reuse. Inspect the source and its callers.

JS/TS duplication uses TypeScript's comment-free printer plus a structural comparison for substantial bodies. Other programming languages compare recognized function bodies within a language, requiring at least four named child nodes excluding comments and a minimum span of 120 characters. Go counts statements inside a statement list. Formatting and comments inside those bodies can still affect matching. See [measured examples](EVALUATION.md).

Unused-export hints are specific to JS/TS. npm audit and Gitleaks require [explicit execution permission](SECURITY.md). Use reviewed, opt-in commands for other language toolchains.

## Connecting different stacks

A mobile frontend can call an HTTP endpoint without an import. After verifying that relationship, declare it in `codeguard.config.json`. For example, this policy allows the client to call the API while forbidding the client from depending directly on the database schema.

```json
{
  "version": 1,
  "mapOnly": ["contracts/**/*.schema"],
  "architecture": {
    "layers": [
      { "name": "mobile", "patterns": ["mobile/**"], "forbidImportsFrom": ["database"] },
      { "name": "api", "patterns": ["server/**"] },
      { "name": "database", "patterns": ["db/**"] }
    ],
    "links": [
      {
        "from": "mobile/Orders.swift",
        "to": "server/orders.py",
        "reason": "Orders screen calls the orders HTTP endpoint."
      },
      {
        "from": "server/orders.py",
        "to": "db/orders.sql",
        "reason": "Orders handler reads from the orders view."
      }
    ]
  }
}
```

Run `codeguard context --focus mobile/Orders.swift` to inspect the relationship. The map lists declared dependencies separately from observed imports. Each endpoint must exist and be included in the selected snapshot. A missing endpoint produces `analysis.stale-link`. Changing the first target to `db/orders.sql` triggers `architecture.forbidden-import`. CodeGuard cannot discover an undeclared HTTP call or check the runtime contract.

## Map-only coverage

CodeGuard recognizes Kotlin, Swift, Dart, Scala, Vue, Svelte, HTML, Astro, SQL, Sass, Less, Lua, R, Julia, Zig, Elixir, Erlang, Haskell, OCaml, Clojure, F#, Objective-C, Groovy, Perl, PowerShell, Terraform, Solidity, Protobuf, GraphQL and assembly by extension. See [the extension list](../src/core/languages.ts). Add `mapOnly` patterns for additional file types, including extensionless source files. These patterns extend source discovery and do not turn off parsers for known languages.

The map records paths and languages for these files without reading their bodies for import analysis. A grouped `analysis.map-only` warning identifies each coverage gap. If the threshold is `warning`, this warning affects CI. With no applicable parser, automatic resolution is skipped. JSON reports list the file count and parser availability in `languages`. An `imports` value of `true` identifies a supported parser. Check the diagnostics for individual files it could not analyze.
