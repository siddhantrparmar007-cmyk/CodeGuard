# Configuration and reports

## Policy version 1

Place `codeguard.config.json` at the Git root. The smallest valid policy is `{"version":1}`. All other fields are optional. Unknown fields, duplicate layer names, undeclared layer references, missing exception reasons, duplicate command IDs and invalid paths fail validation. Validation errors identify the field. Use JSON without comments.

`check` can inspect a project before initialization. `check --require-config` exits 2 if no policy is available. For CI, use `review --trusted-base <approved-sha>` with a trusted build. See [approval and bootstrap](decisions/0004-policy-comparison.md).

```json
{
  "version": 1,
  "root": ".",
  "include": ["src/**", "tests/**"],
  "architecture": {
    "layers": [
      {
        "name": "domain",
        "patterns": ["src/domain/**"],
        "forbidImportsFrom": ["ui"]
      },
      { "name": "ui", "patterns": ["src/ui/**"] }
    ],
    "aliases": { "@/*": "src/*" },
    "exceptions": [
      {
        "from": "src/domain/legacy.ts",
        "to": "src/ui/types.ts",
        "reason": "Legacy types move to shared contracts in the next migration. See ADR 4."
      }
    ]
  },
  "checks": {
    "boundaries": true,
    "resolution": true,
    "duplication": true,
    "cycles": true,
    "maxComplexity": 15,
    "unusedExports": false,
    "documentation": true
  },
  "report": { "failOn": "error", "format": "text" },
  "commands": [],
  "security": { "npmAudit": false, "gitleaks": false },
  "agents": ["codex"]
}
```

| Field                     | Contract and defaults                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`, `root`         | Version must be 1. Only the Git root (`.`) is supported. Limit scope with `include`.                                                                                                                                                                                                                                                                                            |
| `include`                 | One or more positive patterns. Defaults to `["**/*"]`.                                                                                                                                                                                                                                                                                                                          |
| `mapOnly`                 | Up to 100 extra patterns for adding custom types to the directory map. Existing parsers still apply to known types. The include and exclude filters still apply.                                                                                                                                                                                                                |
| `exclude`                 | Overrides the default list when present. By default ignore descendants of `node_modules`, `dist`, `build`, `coverage`, `out`, `.next`, `vendor`, `__pycache__`, `venv`, `target` and `obj` at any depth. Exclusion wins.                                                                                                                                                        |
| `architecture.layers`     | Up to 100 named layers, each with 1–100 patterns and an optional `forbidImportsFrom` list. A matching source must obey all matching layers. The first violation per import is reported. An active layer matching zero files triggers a warning.                                                                                                                                 |
| `architecture.links`      | Up to 1,000 declared pairs of exact paths with `from`, `to` and a 1–300 character `reason`. Both endpoints must be in scope. See [language coverage](LANGUAGES.md).                                                                                                                                                                                                             |
| `architecture.aliases`    | JS/TS only. Exact mapping or one trailing `*` on both sides. Exact wins, then longest prefix. Targets start at the Git root.                                                                                                                                                                                                                                                    |
| `architecture.exceptions` | At most 500 exact source and resolved target pairs with a 1–300 character reason. The edge remains visible in the graph.                                                                                                                                                                                                                                                        |
| `checks`                  | Boolean switches and the numeric complexity limit use the defaults above. Syntax and unreadable-file diagnostics remain visible. Documentation comparison requires initialization.                                                                                                                                                                                              |
| `report`                  | `failOn` accepts `error`, `warning` or `info`. Default `error`. `format` accepts `text` or `json` for check and review. An explicit CLI format takes priority.                                                                                                                                                                                                                  |
| `commands`                | Up to 20 command objects. See below.                                                                                                                                                                                                                                                                                                                                            |
| `security.npmAudit`       | Default false. Requires explicit execution permission and an npm lockfile.                                                                                                                                                                                                                                                                                                      |
| `agents`                  | Up to five identifiers from `codex`, `claude`, `gemini`, `cursor` and `copilot`. Defaults to `["codex"]`. An empty list keeps shared Markdown only. `init --agents` overrides the selection for that invocation. `enable` merges existing activation agents with explicitly selected or discovered clients, then falls back to this list; `--monitor-only` configures no hooks. |

Use forward slashes and repository-relative paths without `./`, `..`, drive letters or `.git` segments. Paths in the policy are at most 256 characters. CodeGuard uses the same case-sensitive matcher on Node.js 20 and later, including on Windows. Check the capitalization of existing Windows patterns when upgrading.

Use `*` within a segment, `**` as a whole segment for recursive matching and `?` for a single character. For example, `src/**/total.ts` matches both `src/total.ts` and `src/ui/total.ts`. Specify dot-prefixed segments explicitly. Braces, brackets, negation, parentheses and more than 16 stars are rejected. Layer and command IDs use up to 64 ASCII letters, digits, underscores, hyphens or dots, with no leading dot.

## Team rules and scope

See [the checkout policy](../examples/checkout/codeguard.config.json) for an executable example. The following fields are optional.

- `allowImportsFrom` on a layer allows its own files and paths matching at least one listed layer. An empty list allows only internal imports. Unclassified local targets fail an active allowlist. Explicit prohibitions win. Every matching source layer must allow the edge. These checks apply to resolved local edges and declared links.
- `publicFiles` lists repository-relative globs for paths other layers may import. An internal file remains private even if a caller can import the layer. `architecture.exceptions` bypasses an exact file pair. `checks.boundaries` controls these dependency rules and the path-based UI/storage hint.
- `owner` and `responsibility` describe each layer. `protected: true` requests owner review on edits and moves. It cannot authenticate the author.
- `architecture.contracts` takes up to 100 objects with an exact JS/TS `path` and `exports` containing 1–100 explicit names, including `default`. Missing or unverifiable declarations are errors. With a baseline, a changed protected signature is an error too. Contract checks operate independently of the boundary switch.
- `guidance.conventions` and `guidance.verification` are arrays of up to 12 short text lines each. Use simple prose and commands such as `pnpm verify`. Context applies the prose safety filter and never executes these entries. Include a short paragraph under `## Current work` in `docs/PROGRESS.md`.
- `checks.cycles` enables JS/TS cycle reports. `checks.maxComplexity` sets a changed-function warning threshold from 1 to 1,000. Set it to 0 to disable. `checks.duplication` controls exact and structural comparison. See [heuristics](LIMITATIONS.md).
- `security.gitleaks` enables the optional directory scanner. Both security adapters default to false.

`review --scope 'src/ui/**' --scope 'tests/**'` marks other changed paths for review. `enable --scope` stores the same globs for automatic review findings. Use actual paths or up to 100 quoted globs. Both ends of a rename count. The flag never excludes files from policy checks. `review --staged` compares the index against HEAD. `review --base main` and `review --trusted-base <sha>` compare the worktree directly to that revision, including non-ignored untracked files. Choose one comparison mode. `context --query` accepts up to 240 characters with at least one word of three letters or digits and ranks declarations by lexical matches in names, paths and bounded source prefixes.

## Approved commands

Add an array like the following under `commands` after inspecting the executable, arguments and project. Arguments are passed literally. The executable must be a program name or repository-relative path. The default timeout is 60,000 ms and the accepted range is 1–600,000 ms. Each command accepts up to 128 arguments of 4,096 characters each.

```json
[
  {
    "id": "typecheck",
    "executable": "node",
    "args": ["node_modules/typescript/bin/tsc", "--noEmit"],
    "timeoutMs": 60000
  },
  { "id": "lint", "executable": "node", "args": ["node_modules/eslint/bin/eslint.js", "src"] },
  { "id": "tests", "executable": "node", "args": ["--test"] }
]
```

Only `codeguard check --allow-exec` runs configured commands and enabled scanners. The flag authorizes **every configured integration** for this invocation. A pending policy change suppresses execution. `--trusted-base` cannot be combined with execution. No scanner is installed by CodeGuard. See [execution risks](SECURITY.md) before enabling it.

## Reports

`check --format json` and `review --format json` write one JSON object to stdout. Text reports use no terminal color. The top-level contract is `schemaVersion: 1`.

| Key                                 | Meaning                                                                                                                                                                                             |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `timestamp`, `command`              | UTC ISO timestamp and command name.                                                                                                                                                                 |
| `languages[]`                       | Name, selected file count and automatic import parser availability. Map-only sources have `imports: false`.                                                                                         |
| `checks[]`                          | `id`, `status` and optional `detail`. Status is `passed`, `findings`, `skipped`, `unavailable` or `failed`.                                                                                         |
| `findings[]`                        | `rule`, `severity`, `confidence`, `path`, optional one-based `line`, `evidence`, `explanation` and `suggestion`. Ordered by path, line and rule.                                                    |
| `summary`                           | Counts for `sources`, `error`, `warning`, `info` and `skipped`.                                                                                                                                     |
| `failOn`, `exitCode`, `limitations` | Effective threshold, process result and coverage notes.                                                                                                                                             |
| `mode`, `changes[]`, `affected[]`   | Review only. Mode is `working`, `staged` or `base`. Each change has `kind` and `path`, optionally `previousPath` or `modeChange`. Affected paths are unchanged direct importers of changed targets. |

A confirmed finding describes an observed fact. Potential findings need judgment. Informational observations provide context. Confidence and severity are independent. A confirmed change in a dependency list does not establish a regression.

| Exit | Meaning                                                                                                                             |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Completed without findings at or above the threshold. Skipped checks provide no coverage and do not change the exit code.           |
| 1    | At least one finding met the policy threshold.                                                                                      |
| 2    | Invalid arguments or policy.                                                                                                        |
| 3    | Operational error, failed command, invalid scanner response or unavailable required tool. Takes precedence over a policy violation. |

Errors before a full report use `schemaVersion`, `exitCode` and `error`. Invalid policy also sets `configValid: false`. Request JSON explicitly when handling invalid input. `context` returns `project`, `references`, `declared` and `inferred` sections, optionally `focus` or `changes`. `map` prints Markdown only.

### Automatic mode and setup outputs

These commands extend the `schemaVersion: 1` envelope. Private files under `<home>/.codeguard/automation/<hash>/` are internal state, not a supported contract.

| Command   | JSON fields and exit behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status`  | Adds `automation` alongside `initialized`, `configValid`, `project`, `checks`, `lastRun: null` and `history`. `lastRun` stays `null` and `status` remains stateless for checks; `automation` reports `enabled`, `running`, `pid`, `hooks` (agent, path, state, message), optional `commit`, optional `scope`, `lastScan` and optional `error`. `lastScan` contains time, counts, summary, up to 20 truncated findings, cache hit/miss/entry counts, duration, CPU ms, RSS bytes, imports, declared links, saved-map state, baseline status, changed count, briefing lines, degraded-watch flag and worker session. Exit 0 after a readable status response, including an `automation.error`; damaged local state is reported in that field. |
| `enable`  | Same project, module, finding and initialization fields as `init`, plus `dryRun` and `automation`. Non-dry output exits 1 when the new setup needs attention (for example a hook setting preserved for manual review or an error); `--dry-run` exits 0 and writes nothing. Invalid policy or arguments exit 2.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `disable` | Returns `{ schemaVersion, automation }` with `enabled: false`, owned hook results and `running`. Exits 0 when the worker stopped; exits 3 if it did not stop within about 8 seconds (the activation is already removed, so it exits soon). Existing guidance, maps and policies are preserved.                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `doctor`  | Returns `{ schemaVersion, automation }` without writing. Exits 1 when automation is enabled and monitoring is stopped, an error exists, watching is degraded, or an owned hook or pre-commit needs attention. Exits 0 otherwise.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `hook`    | Reads one client event JSON object from stdin. Requires `--agents <single client>`; rejects other options. Writes only the client's response JSON (`hookSpecificOutput.additionalContext` for Codex, Claude Code and Gemini; `additional_context` for Cursor; `additionalContext` for Copilot) or `{}`. Always exits 0 and emits `{}` on invalid input, missing automation or local failure. Never returns raw exception text.                                                                                                                                                                                                                                                                                                              |

`init` lists proposed, created or preserved files. `map` prints Markdown only. `enable --dry-run` previews proposed hooks without creating the private state directory.
