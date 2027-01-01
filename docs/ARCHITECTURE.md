# CodeGuard architecture

## Overview

CodeGuard turns a Git worktree or index into a multi-language dependency graph. A fresh session can find affected files and compare observed relationships with earlier design decisions. The CLI runs without a service, API key, background process or persistent scan cache.

Three files serve different purposes. [The observed map](codeguard-map.md) is generated. [Layer rules](../codeguard.config.json) express testable constraints. This guide and the [decision records](decisions) explain the intent that imports alone cannot reveal.

## Components and dependency direction

`src/cli.ts` starts the program. `src/cli/run.ts` coordinates modules through a list of paths and a function that reads one repository-relative file. Arrows below show allowed source dependencies. The root configuration checks these boundaries, including type imports. Tests may import production code. All imports from `src` into `tests` are forbidden.

```mermaid
flowchart TD
  CLI[CLI] --> Git[Git snapshots]
  CLI --> Analysis[Language analyzers]
  CLI --> Project[Maps and guidance]
  CLI --> Reporting[Reports]
  CLI --> Integrations[Opt-in tools]
  CLI --> Config[Validated config]
  Analysis & Project & Reporting & Integrations --> Config
  Config & Git --> Core[Shared types, file safety, text and manifests]
  Analysis & Project & Reporting & Integrations & CLI --> Core
```

| Directory          | Responsibility                                                                     | Starting point |
| ------------------ | ---------------------------------------------------------------------------------- | -------------- |
| `src/cli`          | Parse options, choose the snapshot, orchestrate commands and encode output         | `run.ts`       |
| `src/git`          | Bound Git subprocesses, select files and classify changes                          | `index.ts`     |
| `src/config`       | Validate a strict versioned JSON contract and populate defaults                    | `index.ts`     |
| `src/core`         | Share data contracts, bounded reads, safe writes, metadata and output sanitization | `types.ts`     |
| `src/analyzers`    | Parse syntax, resolve references against the snapshot and generate findings        | `index.ts`     |
| `src/project`      | Inspect project metadata, generate guidance and compare the saved map              | `map.ts`       |
| `src/integrations` | Run explicitly authorized tools and interpret results                              | `index.ts`     |
| `src/reporting`    | Classify check outcomes, sort findings, select exit codes and render text          | `report.ts`    |

## Data flow

1. Discover the working tree with Git. Use tracked and non-ignored untracked files for worktree scans. For staged review, capture indexed object IDs and read regular blobs with `git cat-file`. The CLI selects a separate revision reader for baseline policy and protected interfaces. See [ADR 4](decisions/0004-policy-comparison.md).
2. Classify each selected path with `src/core/languages.ts`. Parse JS/TS with TypeScript and other [supported languages](LANGUAGES.md) with packaged Tree-sitter grammars. Resolve dependencies against the snapshot. Declared links carry a separate flag and no source line. Map-only files contribute paths and coverage warnings. See [ADR 3](decisions/0003-language-coverage.md).
3. For `context` and `map`, aggregate observed edges by directory. Root files group under `.`. Group conventional source roots such as `src`, `packages`, `services` and `internal` by their first subdirectory. Java uses full package directories. Other paths group by top-level directory. The representative file is a navigation hint. Keep declared relationships in a separate section.
4. For `check`, compare the map, evaluate selected rules and optionally invoke trusted integrations. For `review`, compare old and new JS/TS syntax, interface shapes, tests and normalized lines. Include findings on changed files and their direct importers. A removal can redirect imports, so also inspect all boundary and resolution findings. Protected contracts always apply. A policy edit or explicit trusted comparison includes all static findings. Scope and ownership signals never narrow enforcement.
5. Render deterministic findings with one-based lines. The process exit code follows the report. Only `init` and explicit `map --write` write project files in the built-in workflow. Authorized external processes have their own side effects.

## Contracts and extension points

`src/cli/policy.ts` selects which rules apply. `src/git` supplies working, staged and revision readers. `src/analyzers/contracts.ts` compares explicit declarations. `changes.ts` inspects changed functions, exports and tests. `quality.ts` calculates structural hashes, counts branching and finds example cycles in JS/TS. The analyzer cannot modify source, approve a policy or execute project commands. The project layer formats bounded references for fresh sessions. Only the integrations layer can run configured tools.

The CLI, [configuration and report v1](CONFIGURATION.md) are the public interface. Internal TypeScript modules carry no compatibility promise. Keep the `Reader` and `Graph` contracts independent of Git and the host filesystem. A future language analyzer can consume these inputs and emit the same evidence. A new scanner belongs in `src/integrations` with an explicit opt-in, time and output limits, a documented data flow and tests for each outcome.

[ADR 1](decisions/0001-local-cli.md) explains the execution model. [ADR 2](decisions/0002-architecture-memory.md) defines how to change the baseline. Static imports cannot prove design intent, security or behavioral equivalence. See [limitations](LIMITATIONS.md) and [security](SECURITY.md).
