# CodeGuard

[![CodeGuard CI](https://github.com/siddhantrparmar007-cmyk/CodeGuard/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/siddhantrparmar007-cmyk/CodeGuard/actions/workflows/ci.yml)

CodeGuard helps an AI coding session pick up where the last one stopped. It maps dependencies across a repository, keeps architecture decisions in Git and checks changes against the boundaries you set. It runs locally without an API key.

[Architecture map](docs/codeguard-map.md) · [Example project](examples/boundary) · [Configuration](docs/CONFIGURATION.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)

Suppose an agent adds a second pricing function in the UI and imports a database client from it. CodeGuard can show the existing module and its callers, flag a matching function body and fail the build on a forbidden import. You still decide whether the behavior is correct and whether the design should change.

## Language coverage

| Coverage                                                                                 | What CodeGuard does                                                                                                                                                                        |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| JavaScript, TypeScript, Python, Go, Java, Ruby, Rust, PHP, C, C++, Bash and CSS          | Parses supported local references and checks them against the same boundary policy. Each language has [resolution limits](docs/LANGUAGES.md).                                              |
| 31 additional languages and formats, including C#, Kotlin, Swift, SQL, Vue and Terraform | Maps file locations and labels coverage as **map only**. It reports where automatic dependency analysis is unavailable.                                                                    |
| Any other stack                                                                          | Add file patterns with `mapOnly`. Use `architecture.links` to record known dependencies, including calls across services. Missing endpoints and forbidden declared links produce findings. |

For example, a Swift client may call a Python API without importing any Python files. A [declared link](docs/LANGUAGES.md#connecting-different-stacks) makes that relationship visible to the next session. CodeGuard cannot discover arbitrary runtime calls or guarantee their accuracy.

## Start here

This is a source release. Use Git and Node.js 22.20+ on the 22 line, 24.8+ on the 24 line, or 26+. Development uses pnpm 11.25.0. To build from a fresh checkout, run

```sh
git clone https://github.com/siddhantrparmar007-cmyk/CodeGuard.git
cd CodeGuard
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
pnpm codeguard context --focus src/cli/run.ts
pnpm codeguard check
```

To use it in another project, run `pnpm pack` here after building. In the target Git repository, install the local tarball as a development dependency. Replace the example path with the actual location.

```sh
pnpm add -D /path/to/CodeGuard/codeguard-0.2.0.tgz
pnpm exec codeguard init --dry-run
pnpm exec codeguard init
pnpm exec codeguard context
```

For any Git repository, including projects without a `package.json`, you can run the built CLI directly. No changes to the project's package manager are needed.

```sh
node /path/to/CodeGuard/dist/cli.js init --dry-run
node /path/to/CodeGuard/dist/cli.js init
node /path/to/CodeGuard/dist/cli.js context --changes
node /path/to/CodeGuard/dist/cli.js check
```

In the commands below, use `pnpm exec codeguard` for a local installation or the same absolute Node command for a separate checkout.

## Give the next session a reliable starting point

| When                      | Command                                         | What to inspect                                                                          |
| ------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Before editing            | `codeguard context --changes`                   | Project purpose, declared rules, decisions, live directory imports and current changes   |
| Before replacing a module | `codeguard context --focus src/domain/total.ts` | Its direct dependencies and importers with line numbers                                  |
| After editing             | `codeguard check`                               | Boundary violations, unresolved references, duplicate functions and stale map warnings   |
| Before committing         | `codeguard review --staged`                     | Indexed versions of source, configuration and docs, plus affected importers              |
| When design changes       | `codeguard map`                                 | Preview the new map. Document why, then use `codeguard map --write` and inspect the diff |
| When setting up           | `codeguard status`                              | Configuration, scripts, tooling and enabled checks. Results are stateless                |

`review` compares the current worktree with HEAD, including staged and unstaged edits and non-ignored untracked paths. `review --base main` compares the worktree directly to a named local revision. `review --staged` uses only the index. An unborn branch starts with an empty baseline. Review never stages files.

## Turn a design decision into a check

`init` proposes layer patterns from real directories. **It starts with no forbidden relationships.** Review the inferred map, name each module's responsibility in `docs/ARCHITECTURE.md` and set `forbidImportsFrom` in `codeguard.config.json`. For example, a domain module should return a numeric total and leave currency formatting to its caller.

```json
{
  "version": 1,
  "architecture": {
    "layers": [
      { "name": "domain", "patterns": ["src/domain/**"], "forbidImportsFrom": ["ui"] },
      { "name": "ui", "patterns": ["src/ui/**"] }
    ]
  }
}
```

Inspect `codeguard map`, approve the baseline with `codeguard map --write` and run `codeguard check`. Include the policy, guidance, architecture, map and decisions in Git so later sessions can read them. If a relationship changes unexpectedly, examine the diff before accepting the new map.

Illustrative excerpt from the [working example](examples/boundary)

```text
src/domain/total.ts:1  architecture.forbidden-import  [error, confirmed]
  src/domain/total.ts imports src/ui/format.ts.
  Layer "domain" forbids imports from "ui".
  → Use an allowed interface, or document and review a specific exception.
```

An intentional exception needs exact file paths and a reason. See [configuration and reports](docs/CONFIGURATION.md) for aliases, severity thresholds, script integration, JSON fields and exit codes.

## Agent guidance

`init` preserves existing files, creates `.codeguard/GUIDE.md` as shared guidance and defaults to a short `AGENTS.md`. Use `codeguard init --agents codex,claude,gemini,cursor,copilot` for all adapters. Existing files are left in place with a suggested integration instruction. A plain Markdown reader can open the guide directly.

| Adapter                                                                                                                | File and convention                                    |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| [Codex](https://developers.openai.com/codex/guides/agents-md/)                                                         | `AGENTS.md` points to the shared guide                 |
| [Claude Code](https://code.claude.com/docs/en/memory)                                                                  | `CLAUDE.md` imports `@.codeguard/GUIDE.md`             |
| [Gemini CLI](https://geminicli.com/docs/cli/gemini-md/)                                                                | `GEMINI.md` requests the shared guide                  |
| [Cursor](https://cursor.com/docs/context/rules)                                                                        | `.cursor/rules/codeguard.mdc` uses `alwaysApply: true` |
| [GitHub Copilot](https://docs.github.com/en/copilot/how-tos/configure-custom-instructions/add-repository-instructions) | `.github/copilot-instructions.md` points to the guide  |

When starting fresh, ask your agent to read the guide and architecture, run `codeguard context --changes`, inspect relevant decisions and tests, then review its changes. Instructions help orient a session. CI enforces the configured checks independently of which agent edited the code.

## Verification and CI

Use `codeguard check --require-config --format json` for automation and `codeguard context --format json` for structured project data. The [consumer workflow](examples/ci.yml) installs a locked local development dependency and runs static checks without secrets. The `--require-config` flag fails if the policy disappears. Choose `"report": { "failOn": "warning" }` to block drift warnings as well as errors. Protect changes to policy and workflows through human review.

Discovered scripts never run automatically. Configured commands and the optional npm dependency audit require `check --allow-exec`. This grants execution and potential network access. Read the [security model](docs/SECURITY.md) first. Use your own tests, typechecker and security tooling alongside CodeGuard.

## Troubleshooting

- **No source files.** Check the Git root, ignore rules, source patterns and supported extensions.
- **Imports missing from the map.** Inspect resolution diagnostics. Add explicit aliases for bundler paths. Only resolved local edges appear.
- **Map outdated.** Compare `codeguard map` with `docs/codeguard-map.md` and verify that changes are intended. Keep manual prose in `docs/ARCHITECTURE.md`. Edited snapshots are preserved.
- **Scan skipped.** Inspect the status detail. A skipped check provides no assurance. npm audit needs an npm lockfile.

## Development and roadmap

Run `pnpm verify` for formatting, lint, typechecking, offline tests, build and CodeGuard's own policy. Read [contributing](CONTRIBUTING.md), [architecture](docs/ARCHITECTURE.md), [progress](docs/PROGRESS.md) and [coverage limits](docs/LIMITATIONS.md).

Future work includes resolving workspace package exports, expanding dependency-audit adapters and adding parsers for more ecosystems. CodeGuard cannot reconstruct undocumented reasoning, guarantee agent compliance, detect all vulnerabilities or prove behavioral equivalence.

[MIT license](LICENSE)
