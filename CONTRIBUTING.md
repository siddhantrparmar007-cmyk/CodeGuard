# Contributing

Read [the agent and contributor guide](AGENTS.md), [architecture](docs/ARCHITECTURE.md) and relevant [decisions](docs/decisions) before changing a contract. Keep changes focused and add a fixture that would fail without the fix.

Use a supported Node.js version, Git and the pnpm version in `package.json`. Start with `pnpm install --frozen-lockfile --ignore-scripts`.

| Command                            | Use                                                          |
| ---------------------------------- | ------------------------------------------------------------ |
| `pnpm exec vitest run tests/unit`  | Run fast rule and contract tests                             |
| `pnpm test`                        | Run all offline tests, including temporary Git repositories  |
| `pnpm format`                      | Format source and documentation. Inspect the diff afterwards |
| `pnpm build`                       | Compile the CLI to `dist`                                    |
| `pnpm codeguard context --changes` | Read current module relationships after building             |
| `pnpm verify`                      | Run the complete local check sequence                        |
| `pnpm pack`                        | Produce a local tarball after a successful build             |

Keep scanner tests independent of network access and real credentials. When adding an adapter, test success, findings, failure, unavailability and skipped execution. Never report an unchecked scanner as passed.

For design changes, describe the problem, alternatives, affected contracts, migration and verification. Add a decision record when appropriate. Inspect `pnpm codeguard map` before `pnpm codeguard map --write`. Include the intended map diff and update the progress file. Document actual check outcomes and unverified environments in the pull request.
