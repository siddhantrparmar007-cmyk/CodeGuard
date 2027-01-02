# CodeGuard architecture

## Overview

CodeGuard turns a Git worktree or index into a multi-language dependency graph. A fresh session can find affected files and compare observed relationships with earlier design decisions. The CLI needs no service, API key or account. Automatic mode is an explicit opt-in: `enable` starts one local background worker for the worktree and configures client hooks from private state kept outside the repository.

Three files serve different purposes. [The observed map](codeguard-map.md) is generated. [Layer rules](../codeguard.config.json) express testable constraints. This guide and the [decision records](decisions) explain the intent that imports alone cannot reveal. Automatic scans may refresh a private preview of the map, but they never approve rules, rewrite the policy or update the tracked architecture docs.

## Components and dependency direction

`src/cli.ts` starts the program. `src/cli/run.ts` coordinates modules through a list of paths and a function that reads one repository-relative file. Arrows below show allowed source dependencies. The root configuration checks these boundaries, including type imports. Tests may import production code. All imports from `src` into `tests` are forbidden.

```mermaid
flowchart TD
  CLI[CLI] --> Git[Git snapshots]
  CLI --> Analysis[Language analyzers]
  CLI --> Project[Maps and guidance]
  CLI --> Reporting[Reports]
  CLI --> Integrations[Opt-in tools and agent hooks]
  CLI --> Config[Validated config]
  Analysis & Project & Reporting & Integrations --> Config
  Config & Git --> Core[Shared types, file safety, text, glob and manifests]
  Analysis & Project & Reporting & Integrations & CLI --> Core
```

| Directory          | Responsibility                                                                                                    | Starting point |
| ------------------ | ----------------------------------------------------------------------------------------------------------------- | -------------- |
| `src/cli`          | Parse options, select snapshots, orchestrate commands, run the local worker and render output                     | `run.ts`       |
| `src/git`          | Bound Git subprocesses, select files, classify changes and locate the default hooks directory                     | `index.ts`     |
| `src/config`       | Validate a strict versioned JSON contract and populate defaults                                                   | `index.ts`     |
| `src/core`         | Share contracts, bounded reads, safe writes, metadata, glob matching, private state paths and output sanitization | `types.ts`     |
| `src/analyzers`    | Parse syntax, resolve references against the snapshot, cache JS/TS summaries and generate findings                | `index.ts`     |
| `src/project`      | Inspect project metadata, generate guidance and compare the saved map                                             | `map.ts`       |
| `src/integrations` | Run explicitly authorized tools, configure client hooks and manage the optional local pre-commit hook             | `index.ts`     |
| `src/reporting`    | Classify check outcomes, sort findings, select exit codes and render text                                         | `report.ts`    |

Automatic mode adds these modules:

- `src/cli/automation.ts` and `src/cli/state.ts` own activation, status, diagnosis and deactivation. State lives under `<home>/.codeguard/automation/<hash>/`, never in the worktree.
- `src/cli/monitor.ts` spawns and stops one detached `worker` process using `fork` with an absolute packaged entry point. `requestReview` asks that worker for a fresh scan through a refresh marker.
- `src/cli/worker.ts` holds the exclusive worker lease, checks the activation before work, and runs snapshot review, cached analysis, evaluation and context briefing. `src/cli/observe.ts` supplies native watchers plus a 30-second reconcile.
- `src/cli/feedback.ts` handles `codeguard hook --agents <client>`. It validates event routing fields and returns a compact briefing or finding summary; it never reads transcripts.
- `src/integrations/hooks.ts`, `hook-files.ts` and `hook-settings.ts` map official client hook shapes, preserve existing settings byte for byte, and store only digests and insertion ranges as ownership receipts. `commit.ts` manages the optional local `pre-commit` script.
- `src/analyzers/cache.ts` is a process-local JS/TS syntax cache. `src/analyzers/csharp.ts` adds namespace-based C# dependencies. `src/core/glob.ts` implements the policy's restricted wildcard matcher identically on Node.js 20 and later.

## Data flow

1. Discover the working tree with Git. Use tracked and non-ignored untracked files for worktree scans. For staged review, capture indexed object IDs and read regular blobs with `git cat-file`. The CLI selects a separate revision reader for baseline policy and protected interfaces. See [ADR 4](decisions/0004-policy-comparison.md).
2. Classify each selected path with `src/core/languages.ts`. Parse JS/TS with TypeScript and other [supported languages](LANGUAGES.md) with packaged Tree-sitter grammars. Resolve dependencies against the snapshot. Declared links carry a separate flag and no source line. Map-only files contribute paths and coverage warnings. See [ADR 3](decisions/0003-language-coverage.md).
3. For `context` and `map`, aggregate observed edges by directory. Root files group under `.`. Group conventional source roots such as `src`, `packages`, `services` and `internal` by their first subdirectory. Java uses full package directories. Other paths group by top-level directory. The representative file is a navigation hint. Keep declared relationships in a separate section. `context --query` ranks existing declarations using terms from the query and bounded source prefixes; it returns paths and declaration names only.
4. For `check`, compare the map, evaluate selected rules and optionally invoke trusted integrations. For `review`, compare old and new JS/TS syntax, interface shapes, tests and normalized lines. Include findings on changed files and their direct importers. A removal can redirect imports, so also inspect all boundary and resolution findings. Protected contracts always apply. A policy edit or explicit trusted comparison includes all static findings. Scope and ownership signals never narrow enforcement.
5. For automatic mode, `enable` runs the initialization steps, writes the activation record, configures selected client hooks and the optional pre-commit hook, then forks the worker. The worker takes the lease, runs an initial scan, then reruns on debounced file events, refresh markers from hooks, and the 30-second reconcile. JS/TS summaries are reused only when the path, content hash and duplication setting match; edges, policy decisions, changed-file review and findings are always rebuilt. Scan results and a private map preview are written atomically to the state directory. The worker exits when the activation is removed or the Git root disappears. `disable` removes the activation, waits for the worker and restores only settings files whose bytes still match CodeGuard's installation. See [ADR 5](decisions/0005-automatic-mode.md).
6. Render deterministic findings with one-based lines. The process exit code follows the report. Only `init`, `enable`, `map --write` and the explicit hook settings handlers write project files in the built-in workflow. Authorized external processes have their own side effects. Hook commands always emit valid JSON, even on internal failure.

## Contracts and extension points

`src/cli/policy.ts` selects which rules apply. `src/git` supplies working, staged and revision readers. `src/analyzers/contracts.ts` compares explicit declarations. `changes.ts` inspects changed functions, exports and tests. `quality.ts` calculates structural hashes, counts branching and finds example cycles in JS/TS. The analyzer cannot modify source, approve a policy or execute project commands. The project layer formats bounded references for fresh sessions. Only the integrations layer can run configured tools; agent hook installation is separate from execution authorization.

The CLI, [configuration and report v1](CONFIGURATION.md) are the public interface. `enable`, `doctor`, `disable`, `status` and `hook` add JSON fields under existing `schemaVersion: 1` envelopes; `status` gained an `automation` object while `lastRun` stays `null`. Hook stdout follows each client's documented shape. Private state files are internal and can be replaced when older than the installed CLI; damage is reported and `disable` cleans up. Internal TypeScript modules carry no compatibility promise. Keep the `Reader` and `Graph` contracts independent of Git and the host filesystem. A future language analyzer can consume these inputs and emit the same evidence. A new scanner belongs in `src/integrations` with an explicit opt-in, time and output limits, a documented data flow and tests for each outcome. A new client hook belongs in the table in `src/integrations/hooks.ts` with fixture tests for routing, response shape, byte-preserving merge and removal.

[ADR 1](decisions/0001-local-cli.md) explains the execution model. [ADR 2](decisions/0002-architecture-memory.md) defines how to change the baseline. [ADR 5](decisions/0005-automatic-mode.md) defines the automatic worker and hook trust boundary. Static imports cannot prove design intent, security or behavioral equivalence. See [limitations](LIMITATIONS.md) and [security](SECURITY.md).
