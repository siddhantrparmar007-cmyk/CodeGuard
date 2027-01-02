# Development progress

## Current work

CodeGuard 0.4.1 renames the npm package to `codeguard-sid` and rebuilds the launch content around one focused checkout flow.

- **Package `codeguard-sid`.** The executable stays `codeguard`, and `codeguard-sid` is an alias so `npx codeguard-sid` resolves the matching binary. npm has no rename operation, so 0.4.1 ships as a new package. Version 0.4.0 was published briefly as `codeguard-agent`; the old name is deprecated and unpublished (see release verification below).
- **Focused brag film.** The 25.2-second, 1920×1080, silent, captioned film follows one flow with real CLI output on screen: a new chat writes a second pricing function and a database import; `npx codeguard-sid check --require-config` reports 2 errors and 1 warning with exact lines; `quote(prices, true)` clears the scan to 0 errors and 0 warnings; `npx codeguard-sid enable` starts the local monitor and hooks; the SessionStart briefing on the next chat shows the pricing decision and exact locations.
- **Copy and GIF.** README, site hero, launch copy and CHANGELOG lead with the problem and the same one flow. The GIF end card and footer use `codeguard-sid` and were regenerated from the same deterministic frames.
- **Research.** The content rules came from launch videos and README demos of successful developer tools (tldraw, Linear, Cursor, Resend, Supabase, Bun, Astro, Bruno, PostHog, Appwrite): one takeaway, proof in the first seconds, one input → action → result flow, real product UI as the main subject, muted-first captions, and one short CTA at the end.

## Previous release: 0.4.0

CodeGuard 0.4.0 is released: committed as `cb22daa`, pushed to `main`, tagged `v0.4.0` and published to npm as `codeguard-agent@0.4.0` (latest). `pnpm verify` passes formatting, ESLint with zero warnings, typechecking, 127 tests in 16 files, build and the repository's own configured check.

The 0.4.0 release focuses on **install once, keep coding**:

- **One-command automatic mode.** `codeguard enable` detects the project and agent hints, generates the guide and map without overwriting existing files, starts one local background worker for the worktree, configures official local hooks for selected clients, and optionally installs a local `pre-commit` hook. `status`, `doctor` and `disable` inspect, diagnose and stop it. Private state stays under `<home>/.codeguard/automation/<hash>/`; hooks and the worker never write the tracked map, policy or architecture docs. See [automation](AUTOMATION.md), [compatibility](AGENT_COMPATIBILITY.md) and [ADR 5](decisions/0005-automatic-mode.md).
- **Node.js 20+.** The policy's restricted glob matcher now lives in `src/core/glob.ts` and gives identical case-sensitive behavior on every runtime. `engines.node` is `>=20.0.0`. CI adds a packaged-CLI matrix for Node 20.0.0, 22.0.0 and 24.0.0.
- **Clean npm name.** The package is renamed from `codeguard-dev` to `codeguard-agent`; the executable remains `codeguard`. The older `codeguard-dev@0.3.1` stays on npm. `@codeguard/cli` is not owned by this account, and `codeguard-ai` and `codeguard-cli` are already registered to other packages, so `codeguard-agent` was selected as the clean available unscoped name.
- **Language and context improvements.** C# joins automatic dependency analysis (13 parsed languages, 30 map-only formats). `context --query` ranks existing declarations using terms and bounded source prefixes. Non-JS implementation labels say declaration instead of export. The automated monitor caches JS/TS syntax summaries in memory while recomputing edges, policy and findings.
- **Useful media.** The GitHub checkout GIF is now a 14-second, 20 fps, 3.59 MB POV animation with the problem, the CodeGuard findings, the fix and the command. A separate 27.4-second, 1920×1080 brag video ([`assets/codeguard-brag.mp4`](../assets/codeguard-brag.mp4), [poster](../assets/brag.jpg)) starts with the relatable new-chat failure and ends on the automatic setup. It is captioned without voiceover or music because the sound service was unavailable.
- **Fresh documentation.** Added [performance measurements](PERFORMANCE.md), [duplicate evaluation](EVALUATION.md), [agent compatibility](AGENT_COMPATIBILITY.md), [product audit](PRODUCT.md), [beta kit](BETA.md) and ADR 5. Updated the README, site, automation guide, configuration, limitations, launch copy and product notes for the new flow and package name.

### Verification for 0.4.0

Windows 11, Node 24.18.0, Git 2.56.0.windows.2, pnpm 11.25.0.

- `pnpm verify` passed: Prettier check, ESLint, `tsc --noEmit`, 127 tests across 16 files, build and `codeguard check --require-config`. The configured scan covers the repository's source and test files. The generated map was refreshed with explicit review after source changes.
- The packed `codeguard-agent@0.4.0` tarball was installed outside the repository and exercised under **Node 20.0.0, 20.19.6, 22.0.0 and 24.18.0** on Windows: version, `context --changes`, `enable --agents claude`, `hook --agents claude` with a SessionStart payload (returned `quote.ts:3` and the pricing decision), `doctor`, and `disable` (worker stopped and owned `.claude/settings.local.json` removed). These cover one OS and one package layout. For commit `cb22daa`, the `verify` job passed on Ubuntu (Node `^22.20.0`), macOS (`26.x`) and Windows (`^24.8.0`), and the `runtime` job packed and exercised the CLI on Ubuntu with Node 20.0.0, 22.0.0 and 24.0.0.
- The monitor integration test runs the real worker in a disposable Git project: preview writes nothing, repeated enable keeps one pid, external edits trigger duplicate and forbidden-import findings, session hook returns the pricing decision, repeated hook output is suppressed, the repair clears warnings, renames and deletes are observed, ignored files do not change source counts, tracked policy is unchanged, and a damaged `activation.json` is reported by `status` while `disable` still removes owned hooks. The product hook sequence was not exercised with a live model session.
- Benchmark: `node scripts/benchmark.mjs 5 250 1000 3000` and `--automation` were run on this machine; 3,000 synthetic sources took 4.5 s for `check` with 276 MiB peak RSS, and the monitor detected an edit in 1.6–3.2 s across sizes. A same-machine comparison with 0.3.1 showed +7 to +10 % wall time at 5 files and −2 to −14 % at 1,000 files in single runs; not a controlled speedup claim. Full tables: [PERFORMANCE.md](PERFORMANCE.md).
- Duplicate corpus: 14 synthetic labeled pairs, 6 true positives, 1 known miss (helper alias rename) and 1 known false alarm (identical rule bodies owned by unrelated teams). No thresholds were changed. See [EVALUATION.md](EVALUATION.md).
- Media: the GIF was generated from deterministic browser frames and checked at four key frames; the brag video was rendered and inspected at representative times, then exported. Both were added to the site workflow.
- Site: previewed in the local browser from a folder assembled like the Pages workflow, at 1440×900 and 390×844. Every referenced media file returned 200, the brag dialog opened and loaded the 27.4 s, 1920×1080 video without errors, and the 390 px width had no horizontal overflow. The GIF frame motion was not watched during this preview.
- Release: `npm publish` completed after browser two-factor approval. `npm view codeguard-agent` reports `0.4.0` as `latest` with `engines.node >=20.0.0`, `npx --yes codeguard-agent@0.4.0 --version` returned `0.4.0`, the `CodeGuard CI` and `Publish the CodeGuard site` runs for `cb22daa` passed, and the live site served the new page title and `codeguard-brag.mp4`, `checkout.gif` and `brag.jpg`.

### Not done in this session

- No GitHub Release object was created for `v0.4.0`; the tag exists on the remote.
- Live agent sessions with real Codex, Claude Code, Gemini CLI, Cursor and Copilot clients were not run. Earlier parser-level checks (Codex CLI 0.166.0 hook listing and Claude Code 2.1.358 plugin manifest) are recorded in [AGENT_COMPATIBILITY.md](AGENT_COMPATIBILITY.md) and were not repeated here. Gemini, Cursor and Copilot have fixture and documentation coverage only.
- The new GIF and brag video use the current Windows browser fonts. No audio track was generated; the sound service returned the same unavailable message on a later retry.
- Live Gitleaks, live npm audit registry responses and the beta study remain pending.

## Completed phases

- 0–1. Inspected the empty directory and built a single TypeScript CLI with strict v1 configuration, a pnpm lockfile and offline tests.
- 2–3. Added safe initialization, agent guidance, live context, a reviewable directory map, JS/TS import resolution and declared layer constraints.
- 4–6. Added Git snapshot review, quality signals, explicitly authorized commands and npm audit, versioned reports, thresholds and stateless status.
- 7. Created CI, documentation, a working example and a local tarball. The repository checks its own production and test boundaries.
- 8. Added ten more language parsers, map-only coverage, custom path patterns, declared links and explicit coverage warnings. See [language support](LANGUAGES.md) and [ADR 3](decisions/0003-language-coverage.md).
- 9. [Audited the baseline](CAPABILITIES.md), then added independent policy comparison, allowlists, public files, protected exports and owner guidance. See [ADR 4](decisions/0004-policy-comparison.md).
- 10. Added scope and JS/TS review for rewrites, changed exports, moves, test reductions and complexity. Added structural duplication, cycle and possible UI-to-database warnings. Extended context with implementation locations, conventions, contracts, exception reasons and work in progress.
- 11. Added opt-in Gitleaks, isolated trusted CI example, short first scan, initialization findings, the checkout fixture and an animated walkthrough based on CLI output.
- 12. Added the orange checkout animation, 36-second launch video, static site and agent automation examples. The Pages workflow publishes the site and its media on changes to main.
- 13. Added Node.js 20 compatibility through a restricted glob matcher, the packaged-CLI runtime matrix, and C# dependency analysis with fixtures.
- 14. Added one-command `enable`, `status`, `doctor` and `disable`; private per-worktree state; a detached single worker with native watch, debounce, Git verification, 30-second reconcile and crash/lease recovery; JS/TS syntax caching; and safe hook installation/removal for five clients.
- 15. Hardened damaged-state reporting and cleanup, made hook failures emit valid empty JSON, and added the optional standalone pre-commit hook.
- 16. Added the labeled duplicate corpus and detailed finding explanations, context query ranking, and performance benchmarks with before/after runs.
- 17. Renamed the npm package to `codeguard-agent`, rewrote README and docs for automatic mode and Node 20+, and recorded ADR 5, performance, evaluation and compatibility details.
- 18. Replaced the GitHub GIF with the relatable animated POV story and added the 27-second captioned brag video with poster to the site and launch copy.

## Local verification

### 0.4.0

See [Verification for 0.4.0](#verification-for-040) above. No existing policy rule or JSON `schemaVersion` changed; `status` adds `automation` while keeping `lastRun: null`.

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

Read [architecture](ARCHITECTURE.md), [automation](AUTOMATION.md), [ADR 4](decisions/0004-policy-comparison.md) and [ADR 5](decisions/0005-automatic-mode.md). Check Git status, rebuild, run `pnpm codeguard context --changes` and verify with `pnpm verify`.

Release steps are complete for 0.4.0: commit `cb22daa`, tag `v0.4.0`, npm `codeguard-agent@0.4.0` and the Pages deployment. Next: test live sessions with each supported client using `enable --dry-run`, trust prompts, a session-start briefing, an edit finding, a repair and `disable`. Optionally create a GitHub Release for `v0.4.0`. Do not strengthen marketing claims beyond what those checks show.
