# Development progress

CodeGuard 0.2.0 is a multi-language source release candidate. [GitHub](https://github.com/siddhantrparmar007-cmyk/CodeGuard) hosts the source, examples, documentation and CI workflow on `main`.

## Completed phases

- 0–1. Inspected the empty directory and built a single TypeScript CLI with strict v1 configuration, a pnpm lockfile and offline tests.
- 2–3. Added safe initialization, agent guidance, live context, a reviewable directory map, JS/TS import resolution and declared layer constraints.
- 4–6. Added Git snapshot review, quality signals, explicitly authorized commands and npm audit, versioned reports, thresholds and stateless status.
- 7. Created CI, documentation, a working example and a local tarball. The repository checks its own production and test boundaries.
- 8. Added ten more language parsers, map-only coverage, custom path patterns, declared links and explicit coverage warnings. See [language support](LANGUAGES.md) and [ADR 3](decisions/0003-language-coverage.md).

## Local verification

Windows, Node 24.18.0, Git 2.55.0 and pnpm 11.25.0. Frozen installation, formatting, lint, typecheck, 76 offline tests, build and CLI smoke checks passed. The self-check covered 36 source and test files with 91 resolved imports and no findings. The saved map matched. The pnpm dependency audit returned no known vulnerabilities.

Installed the 0.2.0 tarball offline and inspected a standalone Git project with Python, Go, CSS, Swift and SQL. Verified two local import edges, two map-only coverage warnings, focused context and a staged forbidden Swift-to-SQL link. The npm adapter was tested with offline fixtures, including a real npm invocation on an empty dependency tree.

The initial worktree review exited 1 under the warning threshold. Its three warnings covered the size of the first change set, the new CI workflow and the security guide. All three were reviewed before publication. Tests exercise staged and base comparisons in disposable Git repositories.

## Next session

Read [architecture](ARCHITECTURE.md), [ADR 1](decisions/0001-local-cli.md) and [ADR 2](decisions/0002-architecture-memory.md). Check Git status, rebuild, run `pnpm codeguard context --changes` and verify with `pnpm verify`. Keep inferred structure separate from approved policy.

The first Windows CI run exposed a short-path mismatch in Git worktree checks. The normalization fix passed Windows, Linux and macOS. Check [GitHub Actions](https://github.com/siddhantrparmar007-cmyk/CodeGuard/actions/workflows/ci.yml) for the current commit. Live registry testing of the npm adapter remains pending. See [limitations](LIMITATIONS.md) before extending import resolution. No npm package has been published by this project.
