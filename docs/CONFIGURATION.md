# Configuration and reports

## Policy version 1

Place `codeguard.config.json` at the Git root. The smallest valid policy is `{"version":1}`. All other fields are optional. Unknown fields, duplicate layer names, undeclared layer references, missing exception reasons, duplicate command IDs and invalid paths fail validation. Validation errors identify the field. Use JSON without comments.

By default, `check` can inspect an uninitialized repository using static defaults. In CI use `check --require-config` to exit with code 2 if the policy file is missing.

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
    "unusedExports": false,
    "documentation": true
  },
  "report": { "failOn": "error", "format": "text" },
  "commands": [],
  "security": { "npmAudit": false },
  "agents": ["codex"]
}
```

| Field                     | Contract and defaults                                                                                                                                                                                                                           |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`, `root`         | Version must be 1. Only the Git root (`.`) is supported. Limit scope with `include`.                                                                                                                                                            |
| `include`                 | One or more positive patterns. Defaults to `["**/*"]`.                                                                                                                                                                                          |
| `mapOnly`                 | Up to 100 extra patterns for adding custom types to the directory map. Existing parsers still apply to known types. The include and exclude filters still apply.                                                                                |
| `exclude`                 | Overrides the default list when present. By default ignore descendants of `node_modules`, `dist`, `build`, `coverage`, `out`, `.next`, `vendor`, `__pycache__`, `venv`, `target` and `obj` at any depth. Exclusion wins.                        |
| `architecture.layers`     | Up to 100 named layers, each with 1–100 patterns and an optional `forbidImportsFrom` list. A matching source must obey all matching layers. The first violation per import is reported. An active layer matching zero files triggers a warning. |
| `architecture.links`      | Up to 1,000 declared pairs of exact paths with `from`, `to` and a 1–300 character `reason`. Both endpoints must be in scope. See [language coverage](LANGUAGES.md).                                                                             |
| `architecture.aliases`    | JS/TS only. Exact mapping or one trailing `*` on both sides. Exact wins, then longest prefix. Targets start at the Git root.                                                                                                                    |
| `architecture.exceptions` | At most 500 exact source and resolved target pairs with a 1–300 character reason. The edge remains visible in the graph.                                                                                                                        |
| `checks`                  | Boolean controls with defaults shown above. Syntax and unreadable-file diagnostics remain visible. Documentation comparison requires initialization.                                                                                            |
| `report`                  | `failOn` accepts `error`, `warning` or `info`. Default `error`. `format` accepts `text` or `json` for check and review. An explicit CLI format takes priority.                                                                                  |
| `commands`                | Up to 20 command objects. See below.                                                                                                                                                                                                            |
| `security.npmAudit`       | Default false. Requires explicit execution permission and an npm lockfile.                                                                                                                                                                      |
| `agents`                  | Up to five identifiers from `codex`, `claude`, `gemini`, `cursor` and `copilot`. Defaults to `["codex"]`. An empty list keeps shared Markdown only. `init --agents` overrides the selection for that invocation.                                |

Use forward slashes and case-sensitive repository-relative paths without `./`, `..`, drive letters or `.git` segments. Paths in the policy are at most 256 characters. Patterns use [Node's POSIX glob matcher](https://nodejs.org/api/path.html#pathmatchesglobpath-pattern). Use `*` within a segment, `**` for recursive matching and `?` for a single character. Specify dot-prefixed paths explicitly. Braces, brackets, negation, parentheses and more than 16 stars are rejected. Layer and command IDs use up to 64 ASCII letters, digits, underscores, hyphens or dots, with no leading dot.

## Approved commands

Add an array like the following under `commands` after inspecting the executable, arguments and project. Arguments are passed literally. The executable must be a program name or repository-relative path. The default timeout is 60,000 ms and the accepted range is 1–600,000 ms. Each command accepts up to 128 arguments of 4,096 characters each.

```json
[
  {
    "id": "typecheck",
    "executable": "node",
    "args": ["node_modules/typescript/bin/tsc", "--noEmit"],
    "timeoutMs": 60000
  }
]
```

Only `codeguard check --allow-exec` runs configured commands and the enabled audit. The flag authorizes **every configured integration** for this invocation. No scanner is installed by CodeGuard. See [execution risks](SECURITY.md) before enabling it.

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

Errors before a full report use `schemaVersion`, `exitCode` and `error`. Invalid policy also sets `configValid: false`. Request JSON explicitly when handling invalid input. `context` returns `project`, `references`, `declared` and `inferred` sections, optionally `focus` or `changes`. `status` is stateless and returns `lastRun: null`. `init` lists proposed, created or preserved files. `map` prints Markdown only.
