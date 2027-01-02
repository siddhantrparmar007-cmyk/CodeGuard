# Changelog

## 0.4.1 · package renamed to `codeguard-sid`

- **Package renamed to `codeguard-sid`.** The executable stays `codeguard`, and `codeguard-sid` is an alias. The short-lived `codeguard-agent` name from 0.4.0 is removed. `codeguard-dev@0.3.1` stays available.
- **Focused brag film and copy.** The brag video now follows one flow: a new chat writes a second pricing function, CodeGuard finds the drift, the fix reuses `quote(prices, true)`, and one command briefs the next chat. It uses real CLI output. The README, site and launch copy lead with the same story.
- Existing configuration and `schemaVersion: 1` reports remain valid.

## 0.4.0 · automatic mode, Node 20 and a clean package name

- **Package renamed to `codeguard-agent`.** The executable remains `codeguard`. Existing `codeguard-dev@0.3.1` installs stay available; `codeguard-ai`, `codeguard-cli` and the `@codeguard` scope were not available to this account.
- **One-command setup.** `codeguard enable` detects the project and agent hints, creates the guide and map without overwriting existing files, starts one local background worker for the worktree, configures official local hooks for Codex, Claude Code, Cursor, Gemini CLI and GitHub Copilot, and optionally installs a local `pre-commit` hook. `status`, `doctor` and `disable` inspect, diagnose and cleanly stop automation. `--dry-run`, `--agents`, `--monitor-only`, `--pre-commit` and `--scope` control setup.
- **Local monitor.** Native file watching with debounce, Git verification of new paths, 30-second reconciliation, crash/retry handling, an exclusive worker lease, damaged-state recovery and a process-local JS/TS syntax cache. Automatic scans never write the tracked map, policy or architecture docs and never run project scripts.
- **Session and edit feedback.** `codeguard hook --agents <client>` returns compact architecture briefings on session start/compaction and fresh findings after matching edits, with duplicate suppression and cleared-warning notices. Hook settings are merged byte for byte, tracked files are preserved, and `disable` restores only owned changes. Hook failures always emit valid empty JSON.
- **Node.js 20.0.0+.** Replaced `path.matchesGlob` with a built-in restricted glob matcher with case-sensitive behavior on every OS. Added a packaged-CLI CI matrix for Node 20.0.0, 22.0.0 and 24.0.0.
- **Languages and context.** Added C# namespace/static/alias `using` dependency analysis (13 parsed languages, 30 map-only formats). Added `context --query` lexical ranking, declaration labels for non-JS languages, and clearer duplicate finding evidence and suggestions.
- **Verification and docs.** Added a reproducible benchmark with before/after runs, a 14-pair labeled duplicate evaluation, agent compatibility notes, beta kit, product audit, ADR 5 for automatic mode, and an updated README and landing page. Replaced the GitHub GIF with a 14-second POV animation and added a 27-second captioned brag video.
- Existing configuration and `schemaVersion: 1` reports remain valid. `status` now includes `automation`; `lastRun` stays `null`. Warnings from local automation remain advisory; trusted-base CI review is still the enforcement point.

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
