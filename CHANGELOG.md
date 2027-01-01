# Changelog

## 0.3.1 · npm installation and agent setup

- Install and run CodeGuard with `npx codeguard-dev check` or `npx codeguard-dev init`. Existing projects can continue using the `codeguard` binary.
- Added a single copyable setup and review prompt. Updated the CI example to use the installed executable independently of the package name.

## [0.3.0](https://github.com/siddhantrparmar007-cmyk/CodeGuard/releases/tag/v0.3.0) · Architecture checks and Git review

- Added a short read-only first scan and immediate feedback during initialization. Existing v1 settings remain valid.
- Compare policy with Git and require a trusted revision in CI. Added module allowlists, public entry points, protected interfaces and owner review.
- Review scope, JS/TS rewrites, changed exports, test reductions, complexity and relocated code. Find structural duplicates, cycles and possible UI-to-storage coupling.
- Added source-linked engineering guidance, opt-in Gitleaks and an executable checkout example. Teams that fail on warnings should review new signals before rollout.

## 0.2.0 · multi-language source release candidate

- Added dependency extraction for Python, Go, Java, Ruby, Rust, PHP, C, C++, Bash and CSS using bundled Tree-sitter grammars.
- Added directory maps for other ecosystems, configurable file patterns, explicit links across stacks and coverage diagnostics.
- Expanded function duplication checks and Git review of build manifests. Fixed Git worktree checks on Windows paths.
- Existing v1 policies remain valid. Review new coverage warnings and compare `codeguard map` before refreshing the generated map.

## 0.1.0 · local release candidate

- Added safe initialization, shared agent guidance and live JS/TS context with focused import references.
- Added a reviewable map, declared layer constraints, resolution diagnostics, duplicate signals and opt-in unused-export hints.
- Added worktree, staged and base Git review, static checks, optional commands and npm audit.
- Added versioned JSON reports, threshold exit codes, stateless status and a cross-platform CI workflow.
