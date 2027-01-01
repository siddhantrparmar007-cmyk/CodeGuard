# Development progress

## Current work

The [landing page](https://siddhantrparmar007-cmyk.github.io/CodeGuard/) and the [checkout demo](../assets/checkout.gif) show how a developer can reuse the existing quote service. The [automation guide](AUTOMATION.md) covers manual checks, optional Codex and Claude Code hooks, and required CI. The CLI, initialization behavior and schema are unchanged.

CodeGuard 0.3.1 packages the CLI for npm as codeguard-dev. The executable remains codeguard. The README includes setup, context and review in a single copyable agent prompt.

Run `npx codeguard-dev check` for a read-only scan or `npx codeguard-dev init` to create the map and agent guidance. The earlier [GitHub release](https://github.com/siddhantrparmar007-cmyk/CodeGuard/releases/tag/v0.3.0) remains available.

Verified that `npx` resolves the package binary, generates all five agent adapters and runs `context --changes`, `check` and `review` on a disposable five-file Git project. The updated CI example uses the npm-installed binary in a trusted checkout.

## Completed phases

- 0–1. Inspected the empty directory and built a single TypeScript CLI with strict v1 configuration, a pnpm lockfile and offline tests.
- 2–3. Added safe initialization, agent guidance, live context, a reviewable directory map, JS/TS import resolution and declared layer constraints.
- 4–6. Added Git snapshot review, quality signals, explicitly authorized commands and npm audit, versioned reports, thresholds and stateless status.
- 7. Created CI, documentation, a working example and a local tarball. The repository checks its own production and test boundaries.
- 8. Added ten more language parsers, map-only coverage, custom path patterns, declared links and explicit coverage warnings. See [language support](LANGUAGES.md) and [ADR 3](decisions/0003-language-coverage.md).
- 9. [Audited the baseline](CAPABILITIES.md), then added independent policy comparison, allowlists, public files, protected exports and owner guidance. See [ADR 4](decisions/0004-policy-comparison.md).
- 10. Added scope and JS/TS review for rewrites, changed exports, moves, test reductions and complexity. Added structural duplication, cycle and possible UI-to-database warnings. Extended context with implementation locations, conventions, contracts, exception reasons and work in progress.
- 11. Added opt-in Gitleaks, isolated trusted CI example, short first scan, initialization findings, the checkout fixture and an animated walkthrough based on CLI output.
- 12. Added the orange checkout animation, 36-second launch video, static site and agent automation examples. The Pages workflow publishes the site and its four public assets on changes to main.

## Local verification

### 0.3.1 launch materials

Reproduced the two potential findings without a policy on five checkout source files. Reusing `quote(prices, true)` returned zero items. Separately verified that focused context in the documented example includes the pricing decision and `src/orders/quote.ts:3`. Checked the optional hook example with simulated events. Live agent sessions were not exercised.

On Windows, `pnpm verify` passed 93 tests in 11 files and the configured scan found zero issues in 42 source files. Checked landing page layout between 320 and 1440 CSS pixels, command copying and the reduced-motion text view. Tested the 36-second H.264/AAC film at phone and desktop widths with an HTTP server supporting range requests. The 14.4-second GIF has 360 frames at 25 fps.

Staged and trusted-base review against `0e38cac` each flagged the new Pages workflow once under `review.sensitive`. Reviewed its main-branch condition, pinned actions, explicit file list and deployment permissions. The workflow has read-only access to repository contents. No CodeGuard policy changed.

### 0.3.0

Windows, Node 24.18.0, Git 2.55.0 and pnpm 11.25.0. `pnpm verify` passed formatting, ESLint with zero warnings allowed, typechecking, 93 tests in 11 files, build and `codeguard check --require-config`. The self-check reported zero errors, warnings and notes across 42 files. Context found 113 resolved imports in 10 groups, a current map and zero coverage warnings. All [six checkout scenarios](CAPABILITIES.md#evidence-after-implementation) passed. The read-only five-file example reported two signals before reusing the service and zero afterward.

`node dist/cli.js review --trusted-base HEAD --format json` against `125c858` returned 1 under this repository's warning threshold. Zero errors, 16 warnings and two configuration notes. The warnings cover the large patch, the security guide, four index files, four changed internal TypeScript exports and six changed functions above the branch threshold. Reviewed the internal call sites and split complex new helpers. The existing analyzer, traversal, option parsing, CLI, change classification and context rendering functions remain candidates for focused simplification. The CLI and JSON format stay at schema v1. No threshold was relaxed.

Tested the tarball with explicit `npx --package` in a separate Git project. The registry name `codeguard` belongs to a different package. Use the [GitHub release command](../README.md#try-it-in-a-git-project). Scanner states were exercised through offline subprocess fixtures. Live Gitleaks and live npm advisories remain unverified. Check the [workflow runs](https://github.com/siddhantrparmar007-cmyk/CodeGuard/actions/workflows/ci.yml) for platform results.

### 0.2.0 baseline

Windows, Node 24.18.0, Git 2.55.0 and pnpm 11.25.0. Frozen installation, formatting, lint, typecheck, 76 offline tests, build and CLI smoke checks passed. The self-check covered 36 source and test files with 91 resolved imports and no findings. The saved map matched. The pnpm dependency audit returned no known vulnerabilities.

Installed the 0.2.0 tarball offline and inspected a standalone Git project with Python, Go, CSS, Swift and SQL. Verified two local import edges, two map-only coverage warnings, focused context and a staged forbidden Swift-to-SQL link. The npm adapter was tested with offline fixtures, including a real npm invocation on an empty dependency tree.

The initial worktree review exited 1 under the warning threshold. Its three warnings covered the size of the first change set, the new CI workflow and the security guide. All three were reviewed before publication. Tests exercise staged and base comparisons in disposable Git repositories.

## Next session

Read [architecture](ARCHITECTURE.md), [ADR 2](decisions/0002-architecture-memory.md) and [ADR 4](decisions/0004-policy-comparison.md). Check Git status, rebuild, run `pnpm codeguard context --changes` and verify with `pnpm verify`. Review pending signals before release. Keep inferred structure separate from approved policy.

The first Windows CI run exposed a short-path mismatch in Git worktree checks. The normalization fix passed Windows, Linux and macOS. Check [GitHub Actions](https://github.com/siddhantrparmar007-cmyk/CodeGuard/actions/workflows/ci.yml) for the current commit. Live registry testing of the npm audit adapter remains pending. See [limitations](LIMITATIONS.md) before extending import resolution.
