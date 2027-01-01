# Language coverage

The CLI runs on Node.js. The inspected project can use a different runtime, a mixture of languages or no package manager at all. CodeGuard reads Git paths and source text locally without starting a compiler toolchain or loading the application's dependencies.

## Automatic dependency analysis

An edge represents a source-level reference resolved against a Git snapshot. Exact layer exceptions, import restrictions, focus views and change review use the same paths for all parsers.

| Language                  | Supported evidence                                                                                                   | Important limits                                                                                                |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| JavaScript and TypeScript | ES imports, re-exports, type imports, literal dynamic imports and `require`, relative paths and configured aliases   | No complete bundler, package exports, workspace, or `tsconfig` resolution                                       |
| Python                    | `import`, `from`, relative levels, package initializers, conventional `src` layouts and some literal dynamic imports | No interpreter search path, installed packages or runtime module evaluation                                     |
| Go                        | Imports matching module paths from local `go.mod` files, including nested modules                                    | Expands to package source files. Build constraints, replacements and `go.work` can change the result            |
| Java                      | Named, static, nested and wildcard imports under conventional source roots                                           | Assumes matching package directories and class filenames. No classpath or implicit references                   |
| Ruby                      | Literal `require_relative` and local `require` with conventional `lib` layouts                                       | No gem or framework autoload resolution                                                                         |
| Rust                      | Conventional file modules, path attributes and local `use` paths, including grouped imports                          | No Cargo feature, re-export or symbol evaluation                                                                |
| PHP                       | Literal includes and requires, common `__DIR__` and `dirname` joins                                                  | No Composer autoload or runtime include path. Bare paths consider the root and containing directory             |
| C and C++                 | Quoted includes relative to the including file, using the C++ grammar                                                | System headers, compiler search paths and preprocessor conditions need separate review                          |
| Bash                      | Literal `source` and `.` references in `.sh` and `.bash` files                                                       | Uses the containing directory and repository root. Shell expansions and runtime working directories need review |
| CSS                       | Local string and literal `url(...)` stylesheet imports                                                               | Remote URLs are ignored. No preprocessing or bundler aliases                                                    |

Java wildcard and Go package expansion are limited to 64 files per import. The parser reports ambiguous and unsupported references where recognized. A resolved path does not establish runtime execution. External packages are generally outside this graph.

Function duplication compares sufficiently large matching bodies within a language. For JS/TS it uses TypeScript's comment-free printer. For the other programming languages it compares the source of recognized function bodies with normalized line endings, at least four named child nodes and a minimum span of 120 characters. CSS has no function comparison. Unused-export hints are specific to JS/TS. The only built-in security adapter is npm audit. Use reviewed, opt-in commands for other language toolchains.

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

CodeGuard recognizes C#, Kotlin, Swift, Dart, Scala, Vue, Svelte, HTML, Astro, SQL, Sass, Less, Lua, R, Julia, Zig, Elixir, Erlang, Haskell, OCaml, Clojure, F#, Objective-C, Groovy, Perl, PowerShell, Terraform, Solidity, Protobuf, GraphQL and assembly by extension. See [the extension list](../src/core/languages.ts). Add `mapOnly` patterns for additional file types, including extensionless source files. These patterns extend source discovery and do not turn off parsers for known languages.

The map records paths and languages for these files without reading their bodies for import analysis. A grouped `analysis.map-only` warning identifies each coverage gap. If the threshold is `warning`, this warning affects CI. With no applicable parser, automatic resolution is skipped. JSON reports list the file count and parser availability in `languages`. An `imports` value of `true` identifies a supported parser. Check the diagnostics for individual files it could not analyze.
