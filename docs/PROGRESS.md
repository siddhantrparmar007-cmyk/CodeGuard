# Development progress

CodeGuard 0.1.0 is a source release candidate. Development started in an empty directory on the `main` branch. The repository includes the CLI, examples, documentation and CI workflow.

## Completed phases

- 0–1. Inspected the empty directory and built a single TypeScript CLI with strict v1 configuration, a pnpm lockfile and offline tests.
- 2–3. Added safe initialization, agent guidance, live context, a reviewable directory map, JS/TS import resolution and declared layer constraints.
- 4–6. Added Git snapshot review, quality signals, explicitly authorized commands and npm audit, versioned reports, thresholds and stateless status.
- 7. Created CI, documentation, a working example and a local tarball. The repository checks its own production and test boundaries.

## Local verification

Windows, Node 24.18.0, Git 2.55.0 and pnpm 11.25.0. Frozen installation, formatting, lint, typecheck, 52 offline tests, build and CLI smoke checks passed. The self-check covered 26 source and test files with 63 resolved imports and no findings. The saved map matched. The pnpm dependency audit returned no known vulnerabilities.

Inspected the package and installed it offline in a separate Git repository. Verified dry-run, initialization, focused context, a valid check and detection of a staged forbidden import. The npm adapter was tested with offline fixtures, including a real npm invocation on an empty dependency tree.

The initial worktree review exited 1 under the warning threshold. Its three warnings covered the size of the first change set, the new CI workflow and the security guide. All three were reviewed before publication. Tests exercise staged and base comparisons in disposable Git repositories.

## Next session

Read [architecture](ARCHITECTURE.md), [ADR 1](decisions/0001-local-cli.md) and [ADR 2](decisions/0002-architecture-memory.md). Check Git status, rebuild, run `pnpm codeguard context --changes` and verify with `pnpm verify`. Keep inferred structure separate from approved policy.

Check GitHub Actions for the hosted Linux, macOS and Windows CI results. Live registry testing of the npm adapter remains pending. See [limitations](LIMITATIONS.md) before extending import resolution. Publishing a package to npm and checking package-name availability are separate from publishing the source.
