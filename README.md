# CodeGuard

[![CodeGuard CI](https://github.com/siddhantrparmar007-cmyk/CodeGuard/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/siddhantrparmar007-cmyk/CodeGuard/actions/workflows/ci.yml)

**Keep AI coding agents aligned with your architecture across sessions.** CodeGuard shows each new agent where existing code lives, flags duplicate logic and risky rewrites, and checks changes against the rules your team approved. It runs locally without an API key.

![A 30-second checkout example. CodeGuard flags direct database access and a duplicate pricing function. Reusing the quote service clears both warnings.](assets/checkout.gif)

[Try it](#try-it-in-a-git-project) · [Checkout example](examples/checkout) · [Team setup](#enforce-rules-in-ci) · [What it can miss](docs/LIMITATIONS.md)

## Try it in a Git project

Run a read-only scan from a trusted Git project. No configuration or build step required.

```sh
npx --yes --ignore-scripts https://github.com/siddhantrparmar007-cmyk/CodeGuard/releases/download/v0.3.0/codeguard-0.3.0.tgz check
```

This downloads the [v0.3.0 GitHub release](https://github.com/siddhantrparmar007-cmyk/CodeGuard/releases/tag/v0.3.0) and its dependencies. Use Node.js 22.20+ on the 22 line, 24.8+ on the 24 line, or 26+.

Replace `check` with `init --dry-run` to preview the project map and agent instructions. For the other examples below, replace `check` with the arguments shown after `codeguard`.

<details>
<summary>Build the local package from this source tree</summary>

With Git, a supported Node.js version and pnpm 11.25.0, run these commands from the CodeGuard checkout.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
pnpm pack
```

For repeated use, install the tarball that `pnpm pack` prints with `npm install --save-dev --ignore-scripts /path/to/archive.tgz`. Run the installed CLI with `npm exec -- codeguard check`. For untrusted code, use a separate trusted installation and run `node /path/to/CodeGuard/dist/cli.js check`.

</details>

## Give this to your coding agent

Copy this block into your coding agent. Remove any agents you don't use from the setup command. Initialization preserves existing files.

```text
Use CodeGuard in this Git project. For every command below, replace
"codeguard" with this exact command so you use the pinned GitHub release
  npx --yes --ignore-scripts https://github.com/siddhantrparmar007-cmyk/CodeGuard/releases/download/v0.3.0/codeguard-0.3.0.tgz

If CodeGuard hasn't been set up yet, run
  codeguard init --agents codex,claude,gemini,cursor,copilot

Before editing, run
  codeguard context --changes

Read the relevant decisions and contracts. Find the existing implementation
and reuse it where possible. Keep the change focused. Ask before changing
architecture rules or public interfaces.

After editing, run the relevant tests and both checks
  codeguard check
  codeguard review

Tell me what changed, which tests passed, what you skipped and which
warnings need my attention.
```

| When                       | Command                                     | What you get                                                                           |
| -------------------------- | ------------------------------------------- | -------------------------------------------------------------------------------------- |
| Starting a new chat        | `codeguard context --changes`               | Purpose, decisions, live project map, recorded conventions and unfinished work         |
| Finding code to reuse      | `codeguard context --focus src/ui/total.ts` | Nearby exported functions, imports and callers with line numbers                       |
| Checking a small feature   | `codeguard review --scope "src/ui/**"`      | Unexpected edits, rewrites, export changes, weaker tests and newly added dependencies  |
| Checking the whole project | `codeguard check`                           | Duplicate functions, import cycles, unresolved local imports and configured violations |
| Before committing          | `codeguard review --staged`                 | Review of the index, independent of later worktree edits                               |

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

Run the checkout tests to confirm behavior. The [automated scenarios](tests/integration/cli.test.ts) also exercise an approved boundary, a rewritten delivery service, a renamed copy, a fresh session, a clean edit and an attempt to weaken policy.

## Enforce rules in CI

- **Guide** an agent through `.codeguard/GUIDE.md`, the live map and decision records. `init` infers directories without inventing prohibitions. Inspect `codeguard map` before `codeguard map --write`. Refreshing a map never approves a policy.
- **Investigate** potential issues with file and line evidence. Large rewrites, structural similarities and complexity need judgment. By default warnings do not fail the build.
- **Enforce** approved restrictions with a required check. The [example policy](examples/checkout/codeguard.config.json) limits UI imports, specifies the public orders file and protects the `quote` export. A direct UI-to-database import now produces `architecture.forbidden-import` and exit 1.

Run a trusted build outside the candidate checkout with an independently supplied base commit.

```sh
codeguard review --trusted-base "$BASE_SHA" --format json
```

Changing or deleting an existing policy raises `policy.changed`. The previous rules still apply. An unavailable trusted revision fails the check. Local HEAD alone can move. Protect the [workflow](examples/ci.yml) and use [separate maintainer approval](docs/decisions/0004-policy-comparison.md) for policy changes. See [configuration and exit codes](docs/CONFIGURATION.md).

## Agents, languages and safety

The shared guide supports [Codex](https://developers.openai.com/codex/guides/agents-md/) via `AGENTS.md`, [Claude Code](https://code.claude.com/docs/en/memory) via `CLAUDE.md`, [Gemini CLI](https://geminicli.com/docs/cli/gemini-md/) via `GEMINI.md`, [Cursor](https://cursor.com/docs/context/rules) via `.cursor/rules/codeguard.mdc` and [Copilot](https://docs.github.com/en/copilot/how-tos/configure-custom-instructions/add-repository-instructions) via `.github/copilot-instructions.md`. Other agents can use Markdown or JSON directly.

**JavaScript and TypeScript** have the deepest review checks. Python, Go, Java, Ruby, Rust, PHP, C, C++, Bash and CSS also support local dependency analysis. Another 31 languages and formats have directory maps. Add custom file patterns and explicit cross-service links as needed. See [language coverage](docs/LANGUAGES.md).

Static inspection runs locally and never runs project scripts. Approved commands, npm audit and Gitleaks require explicit `check --allow-exec` authorization. Read the [security model](docs/SECURITY.md) first. CodeGuard cannot prevent file edits, prove a rewrite is unnecessary or guarantee security.

[Architecture](docs/ARCHITECTURE.md) · [Capability audit](docs/CAPABILITIES.md) · [Progress](docs/PROGRESS.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)
