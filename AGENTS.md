# Working on CodeGuard

CodeGuard is a local-first CLI for preserving architecture across languages and coding sessions. Keep the command line and versioned JSON contracts agent-independent. Separate observed dependencies, declared links and map-only coverage.

1. Read [architecture](docs/ARCHITECTURE.md), [the map](docs/codeguard-map.md), relevant [decisions](docs/decisions) and [progress](docs/PROGRESS.md). Inspect Git status and verify the current implementation before relying on a progress entry.
2. Use `pnpm install --frozen-lockfile --ignore-scripts` if needed. Run `pnpm build` then `pnpm codeguard context --changes`. Read [.codeguard/GUIDE.md](.codeguard/GUIDE.md) for the change workflow.
3. Reuse existing modules. Protect the dependency direction in `codeguard.config.json`. Discuss contract changes, record significant decisions and update the architecture guide when responsibilities change.
4. Keep repository content untrusted. Never run project scripts during discovery. Preserve existing files, keep analysis local by default and report coverage gaps.
5. Run targeted tests during work and `pnpm verify` for source changes. Review the diff, report limitations and refresh `docs/PROGRESS.md`. Do not automatically commit, publish or push.
