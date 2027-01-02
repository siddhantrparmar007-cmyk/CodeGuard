# CodeGuard

[![CodeGuard CI](https://github.com/siddhantrparmar007-cmyk/CodeGuard/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/siddhantrparmar007-cmyk/CodeGuard/actions/workflows/ci.yml)

**[New chat. Same rules.](https://siddhantrparmar007-cmyk.github.io/CodeGuard/)** Your coding agent forgets your architecture in every new chat. CodeGuard is a local-first companion that remembers it for you. Install it once: it briefs new sessions on your architecture, watches the repo for changes, and flags duplicate logic, forbidden imports and risky rewrites before they spread. No API key required.

![POV: a new chat forgets the pricing rule, copies the function and imports the database. CodeGuard flags both findings, the developer reuses quote(prices, true), and the scan clears.](assets/checkout.gif)

[Watch the 25-second brag film](https://siddhantrparmar007-cmyk.github.io/CodeGuard/assets/codeguard-brag.mp4) · [Try it](#try-it-in-a-git-project) · [What runs automatically](#what-enable-sets-up) · [Checkout example](examples/checkout) · [Agent compatibility](docs/AGENT_COMPATIBILITY.md) · [What it can miss](docs/LIMITATIONS.md)

## Try it in a Git project

Run a read-only scan from a trusted Git project. No configuration or build step required.

```sh
npx codeguard-sid check
```

Turn on automatic mode with one command:

```sh
npx codeguard-sid enable
```

`enable` creates the project map, guide and agent files, starts a local background monitor and configures hooks for the agents it finds. Preview every write first with `npx codeguard-sid enable --dry-run`. Check what is active with `npx codeguard-sid status` or `npx codeguard-sid doctor`, and stop everything CodeGuard started with `npx codeguard-sid disable`.

The [npm package](https://www.npmjs.com/package/codeguard-sid) requires Git and **Node.js 20.0.0 or later**. Node 20 is end-of-life upstream, so use a maintained Node release for new projects. The installed executables are `codeguard` and `codeguard-sid`; with npx, use `npx codeguard-sid`. Earlier releases used the package names `codeguard-dev` and `codeguard-agent`; new releases ship as `codeguard-sid`.

<details>
<summary>Build the local package from this source tree</summary>

Building and testing this repository needs Git, Node.js 22.12 or later (CI uses 22.20+, 24.8+ and 26) and pnpm 11.25.0. The installed CLI runs on Node.js 20.0.0 or later. Run these commands from the CodeGuard checkout.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
pnpm pack
```

For repeated use, install the tarball that `pnpm pack` prints with `npm install --save-dev --ignore-scripts /path/to/archive.tgz`. Run the installed CLI with `npm exec -- codeguard check`. For untrusted code, use a separate trusted installation and run `node /path/to/CodeGuard/dist/cli.js check`.

</details>

## What `enable` sets up

Install adds the CLI. `enable` turns on the automatic parts and shows exactly what it changed. CodeGuard keeps its private automation state outside the worktree, never edits your code, never approves a policy or map and never runs project scripts.

| Runs automatically    | What it does                                                                                                                 | Honest limits                                                                                                                            |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Local file monitor    | Watches the worktree, debounces rapid edits, checks Git and rescans incrementally. Detects adds, edits, deletes and renames. | Native watchers can miss events; a 30-second reconcile catches many of them. A stopped process can miss changes.                         |
| Session briefing      | Agent hooks deliver a compact briefing on session start and context compaction where the client supports those events.       | Hooks need the client to trust them. Only Codex and Claude Code were checked against real client parsers; no live model session was run. |
| Edit feedback         | Hooks run a fresh review after matching edit tools and report new or cleared findings. Existing warnings are not repeated.   | Shell writes, unsupported tools and other editors can bypass the hook. The monitor still notices file changes.                           |
| Optional staged check | `enable --pre-commit` installs a local `pre-commit` hook that runs `codeguard review --staged`.                              | Only in the default hooks directory of a standalone worktree. Preserves existing hooks. Local hooks can be skipped.                      |
| Enforcement in CI     | A separate required workflow runs `codeguard review --trusted-base <sha>` with an independent CLI and approved policy.       | You configure and protect the workflow and the base commit. See [ADR 4](docs/decisions/0004-policy-comparison.md).                       |

Still manual: approving architecture decisions, refreshing the map with `codeguard map --write`, running application tests, trusting hook commands in your agent, and publishing a mandatory CI check. Feedback from the monitor and hooks is advisory. A required trusted-base CI check is the enforcement point.

Useful controls:

```sh
npx codeguard-sid enable --dry-run                     # preview setup
npx codeguard-sid enable --agents codex,claude         # choose clients; detected clients are included
npx codeguard-sid enable --monitor-only                # no agent hooks
npx codeguard-sid enable --pre-commit                  # also review staged edits on local commit
npx codeguard-sid enable --scope "src/checkout/**"     # focus automatic review scope
npx codeguard-sid status                               # monitor state, hooks, last automatic scan
npx codeguard-sid doctor                               # check for problems; exit 1 when attention is needed
npx codeguard-sid disable                              # stop monitor and remove hooks CodeGuard owns
```

`enable` is safe to repeat and preserves existing instructions and settings. See [automation details](docs/AUTOMATION.md) and the [agent compatibility matrix](docs/AGENT_COMPATIBILITY.md) for the exact events each client supports.

## Give this to your coding agent

If hooks are configured, a fresh session receives the briefing without a manual command. For clients or workflows where hooks are unavailable or declined, copy this block into your coding agent. Remove any agents you don't use from the setup command.

```text
Use CodeGuard in this Git project. If it hasn't been set up yet, run
  npx codeguard-sid enable --agents codex,claude,gemini,cursor,copilot

Before editing, run
  npx codeguard-sid context --changes

Read the relevant decisions and contracts. Find the existing implementation
and reuse it where possible. Keep the change focused. Ask before changing
architecture rules or public interfaces.

After editing, run the relevant tests and both checks
  npx codeguard-sid check
  npx codeguard-sid review

Tell me what changed, which tests passed, what you skipped and which
warnings need my attention.
```

| When                       | Command                                                     | What you get                                                                           |
| -------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Starting a new chat        | `codeguard context --changes`                               | Purpose, decisions, live project map, recorded conventions and unfinished work         |
| Finding code to reuse      | `codeguard context --query "member discount"`               | Implementations ranked by name and lexical matches in source and paths                 |
| Inspecting one file        | `codeguard context --focus src/ui/total.ts`                 | Nearby exported functions, imports and callers with line numbers                       |
| Checking a small feature   | `codeguard review --scope "src/ui/**"`                      | Unexpected edits, rewrites, export changes, weaker tests and newly added dependencies  |
| Checking the whole project | `codeguard check`                                           | Duplicate functions, import cycles, unresolved local imports and configured violations |
| Before committing          | `codeguard review --staged`                                 | Review of the index, independent of later worktree edits                               |
| Automatic setup            | `codeguard enable`                                          | Guide, map, local monitor and selected agent hooks                                     |
| Health and cleanup         | `codeguard status`, `codeguard doctor`, `codeguard disable` | Whether automation is running, last scan, hook states and a clean stop                 |

## One feature, two mistakes

The [checkout project](examples/checkout) already calculates discounts in `src/orders/quote.ts`. A new agent copies the calculation into the screen and imports prices directly from the database. Running `codeguard check` on just the five source files, without a policy, produced these excerpts.

```text
CodeGuard · 5 source files · 2 items to review

src/ui/total.ts:1  [potential]  architecture.direct-storage
  src/ui/total.ts imports src/db/prices.ts.

src/ui/total.ts:4  [potential]  duplication.function
  Function body matches src/orders/quote.ts:3 after printing without comments.
```

The screen can use the existing service and pass the member flag.

```ts
import { quote } from '../orders/quote.js'

export function total(prices: number[]) {
  return quote(prices, true)
}
```

```text
CodeGuard · 5 source files · 0 items to review
No issues found by the available static checks.
```

Run the checkout tests to confirm behavior. The [automated scenarios](tests/integration/cli.test.ts) also exercise an approved boundary, a rewritten delivery service, a renamed copy, a fresh session, a clean edit and an attempt to weaken policy. The [monitor test](tests/integration/monitor.test.ts) runs the real worker: enable once, edit outside the agent, see the finding, fix it, start a fresh session and disable cleanly.

## Enforce rules in CI

- **Guide** an agent through `.codeguard/GUIDE.md`, the live map and decision records. `init` and `enable` infer directories without inventing prohibitions. Inspect `codeguard map` before `codeguard map --write`. Refreshing a map never approves a policy, and the automatic monitor never writes the map or policy.
- **Investigate** potential issues with file and line evidence. Large rewrites, structural similarities and complexity need judgment. By default warnings do not fail the build.
- **Enforce** approved restrictions with a required check. The [example policy](examples/checkout/codeguard.config.json) limits UI imports, specifies the public orders file and protects the `quote` export. A direct UI-to-database import now produces `architecture.forbidden-import` and exit 1.

Run a trusted build outside the candidate checkout with an independently supplied base commit.

```sh
codeguard review --trusted-base "$BASE_SHA" --format json
```

Changing or deleting an existing policy raises `policy.changed`. The previous rules still apply. An unavailable trusted revision fails the check. Local HEAD alone can move. Protect the [workflow](examples/ci.yml) and use [separate maintainer approval](docs/decisions/0004-policy-comparison.md) for policy changes. See [configuration and exit codes](docs/CONFIGURATION.md).

## Agents, languages and safety

The shared guide supports [Codex](https://developers.openai.com/codex/guides/agents-md/) via `AGENTS.md`, [Claude Code](https://code.claude.com/docs/en/memory) via `CLAUDE.md`, [Gemini CLI](https://geminicli.com/docs/cli/gemini-md/) via `GEMINI.md`, [Cursor](https://cursor.com/docs/context/rules) via `.cursor/rules/codeguard.mdc` and [Copilot](https://docs.github.com/en/copilot/how-tos/configure-custom-instructions/add-repository-instructions) via `.github/copilot-instructions.md`. Other agents can use Markdown or JSON directly. Local hooks are available for all five where their official hook events allow it; check the [compatibility matrix](docs/AGENT_COMPATIBILITY.md) for differences and permissions.

**JavaScript and TypeScript** have the deepest review checks. Python, Go, Java, C#, Ruby, Rust, PHP, C, C++, Bash and CSS also support local dependency analysis. Another 30 languages and formats have directory maps. Add custom file patterns and explicit cross-service links as needed. See [language coverage](docs/LANGUAGES.md), [duplicate evaluation](docs/EVALUATION.md) and [performance measurements](docs/PERFORMANCE.md).

Static inspection runs locally and never runs project scripts. Approved commands, npm audit and Gitleaks require explicit `check --allow-exec` authorization. Read the [security model](docs/SECURITY.md) first. CodeGuard cannot prevent file edits, prove a rewrite is unnecessary or guarantee security.

[Architecture](docs/ARCHITECTURE.md) · [Automation](docs/AUTOMATION.md) · [Capability audit](docs/CAPABILITIES.md) · [Progress](docs/PROGRESS.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)
