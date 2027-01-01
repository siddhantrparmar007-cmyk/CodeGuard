# Extend one dependency graph across languages

## Status

Accepted

## Context

An architecture can span a frontend, a Python service, a Go worker and data contracts. A JS/TS-only map leaves those relationships out of a new session's context. Running a project toolchain to discover dependencies can execute untrusted code.

## Decision

Keep the TypeScript parser for JS/TS. Use bundled Tree-sitter WebAssembly grammars for additional languages, and represent verified cross-stack relationships as explicitly declared links.

Use a fixed registry of language names and grammars supplied by CodeGuard. Resolve local paths against the same Git snapshot used by review. Each adapter emits source locations and targets or coverage issues. Map-only files remain visible and their limitations are reported.

## Alternatives considered

Running compilers or package managers would require installing and trusting each toolchain. A generic text search would mistake strings and comments for imports. Replacing the existing TypeScript parser would risk breaking working resolution and quality checks.

## Consequences

The package includes a larger dependency, and analysis now waits for grammar initialization. Parsers and syntax trees are released after each file. Compiled grammars can be reused in the process. Static resolution remains partial, especially for generated code, build settings and runtime requests.

Existing v1 configurations remain usable. Review the new map, confirm layer patterns, record known links and regenerate the baseline explicitly. Test both staged and working snapshots when adding a language.
