# CodeGuard

[![CodeGuard CI](https://github.com/siddhantrparmar007-cmyk/CodeGuard/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/siddhantrparmar007-cmyk/CodeGuard/actions/workflows/ci.yml)

**[New chat. Same rules.](https://siddhantrparmar007-cmyk.github.io/CodeGuard/)** CodeGuard gives your coding agent a fresh map of the repo and the decisions behind it. Its local CLI flags duplicate logic, reviews Git changes for risky rewrites and checks the boundaries your team approved. No API key required.

![CodeGuard flags a database import and a copied pricing function in checkout. A developer reuses the quote service and reruns the scan. Both warnings clear.](assets/checkout.gif)

[Watch the 36-second demo](https://siddhantrparmar007-cmyk.github.io/CodeGuard/assets/codeguard-launch.mp4) · [Try it](#try-it-in-a-git-project) · [Checkout example](examples/checkout) · [Automate checks](docs/AUTOMATION.md) · [What it can miss](docs/LIMITATIONS.md)

## Try it in a Git project

Run a read-only scan from a trusted Git project. No configuration or build step required.

```sh
npx codeguard-dev check
```

To save the project map and set up your agent, run

```sh
npx codeguard-dev init
```

Use `init --dry-run` to preview all writes. The [npm package](https://www.npmjs.com/package/codeguard-dev) requires Git and Node.js 22.20+ on the 22 line, 24.8+ on the 24 line, or 26+. The examples use `codeguard` for the installed CLI. With npx, replace it with `npx codeguard-dev`.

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

**CodeGuard runs on demand.** Setup writes project guidance. There is no background watcher or built-in `/codeguard` command. For automatic feedback, [configure Codex or Claude Code hooks](docs/AUTOMATION.md) to refresh context at session start and review matching edits. Use a [required CI check](#enforce-rules-in-ci) to enforce approved rules before merging.

Copy this block into your coding agent. Remove any agents you don't use from the setup command. Initialization preserves existing files.

```text
Use CodeGuard in this Git project. If it hasn't been set up yet, run
  npx codeguard-dev init --agents codex,claude,gemini,cursor,copilot

Before editing, run
  npx codeguard-dev context --changes

Read the relevant decisions and contracts. Find the existing implementation
and reuse it where possible. Keep the change focused. Ask before changing
architecture rules or public interfaces.

After editing, run the relevant tests and both checks
  npx codeguard-dev check
  npx codeguard-dev review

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
