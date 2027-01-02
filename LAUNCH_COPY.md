# CodeGuard launch copy

## X thread

Attach the [14-second checkout GIF](assets/checkout.gif) to the first post. It animates verified CLI results. Suggested alt text follows.

> POV: a new chat forgets the pricing rule and copies the function. CodeGuard flags the duplicate and a forbidden database import. Reusing quote(prices, true) clears both findings.

### 1

```text
POV: new chat, new brain. Your agent forgot the architecture and cooked a second pricing function 💀

Now your app has two.

I built CodeGuard to catch this kind of drift while the change is still small.
```

### 2

```text
In the demo, the agent copied the discount calculation into the checkout screen and imported prices directly from the database module.

npx codeguard-agent check

Five TypeScript files. No policy file. Two things to review.
```

### 3

```text
The useful part was where to look.

Line 1 of total.ts imported src/db/prices.ts. The function on line 4 matched src/orders/quote.ts:3.

We switched the UI to quote(prices, true). The second scan found zero items. Pricing still needs a test.
```

### 4

```text
What about the next chat?

CodeGuard enable keeps the architecture memory alive: it briefs a fresh session, watches the worktree and checks edits with local hooks.

npx codeguard-agent enable
npx codeguard-agent status
```

### 5

```text
Try a read-only scan or turn on automatic mode in a Git project you trust.

npx codeguard-agent check
npx codeguard-agent enable

Local-first, no API key, Node.js 20+. The first scan gives you leads. You decide which boundaries to enforce in CI.

https://github.com/siddhantrparmar007-cmyk/CodeGuard
```

## Brag video

The [27-second brag film](assets/codeguard-brag.mp4) has a [matching poster](assets/brag.jpg). It is 1920×1080, captioned, and has no voiceover or music track. It starts with the shared problem, then shows the fix:

1. **POV: new chat.** Your agent forgot everything. It says “new session, who dis? say less.” and writes a fresh pricing function.
2. **“Bro really cooked a second copy.”** It is giving architecture drift: duplicate logic plus a UI import straight from the database.
3. **“CodeGuard remembers.”** Review finds both with file and line evidence and suggests `quote(prices, true)`.
4. **“One command. It’s lowkey automatic.”** `npx codeguard-agent enable` starts the local monitor and configures hooks where supported.
5. **“No API key. No cloud. No cap.”** Node 20+, local-first, install once, keep coding. End card: **New chat. Same rules.**

Suggested caption for a separate video post:

```text
your agent in a new chat: "new session, who dis?" 💀
writes a second pricing function and raw-dogs a database import into the UI

CodeGuard caught both in one local scan, pointed to orders/quote.ts:3, and stayed quiet after the fix.

enable once. new chat, same rules.

npx codeguard-agent enable

local-first · no API key · Node 20+
https://github.com/siddhantrparmar007-cmyk/CodeGuard
```

## Reddit

**Editorial drafts for the author.** Write each post in your own words using experience you can verify. Check the [community requirements](#posting-notes) before sharing anything.

### r/cursor

**Title** — What goes in a Cursor rule when the code it points to keeps moving?

I built a local CLI called CodeGuard, and I had to decide how much of a project map to put in an always-on Cursor rule.

Take a checkout screen. “Use the orders service for pricing” is likely to stay true for a while. “The discount function is on line 3 of quote.ts” could be out of date after the next import.

I kept `.cursor/rules/codeguard.mdc` short. It points to a shared guide and the architecture notes. When a task touches `src/ui/total.ts`, a separate command reads the current files and lists direct imports, importers and nearby exports with line numbers. `codeguard enable` can also install Cursor’s local session-start and post-edit hooks.

There's a catch. Once the screen stops importing the quote service, a list of direct imports alone can't tell you it should be using it. That's why I also keep a written decision about where pricing belongs.

For people using Cursor on a growing codebase, what's one instruction you still want in every chat, even when you can look up the code on demand?

### r/ClaudeAI

**Title** — What would you want Claude Code to recover after compaction before editing a public function?

I wrote the Claude Code integration for CodeGuard, a free local tool. The part I wanted to get right was the first request after a long session. If the task is “add a member discount,” what does Claude need to know before touching the checkout code?

My `CLAUDE.md` adapter imports `@.codeguard/GUIDE.md`. The guide asks for a fresh look at the relevant files. `codeguard enable` can also add local `SessionStart` and `PostToolUse` hooks. In the checkout example, the handoff includes three facts I can actually check.

- An earlier decision puts pricing in the orders service.
- The existing `quote` export is at `src/orders/quote.ts:3`. Opening it shows the member flag.
- The project stores prices in integer cents.

That gives me a concrete first request for Claude Code. “Show me the existing caller and the pricing decision. Can you make this change without altering the public signature?”

The handoff test checks what the CLI returns and what the simulated hook returns. It doesn't measure whether Claude follows the instruction. How would you test that second part across fresh sessions?

### r/vibecoding

**Title** — If the discount changes tomorrow, how many files would I have to edit?

I made a five-file checkout example while building CodeGuard because I wanted a simple way to explain a problem with starting over in a new AI chat.

Say members get 10% off. A $10 cart should come to $9. I can copy the calculation into the checkout screen and still get $9. Now imagine the discount changes to 15% and someone updates only the order service.

Here's how I checked for the second copy. I used the TypeScript parser to pull out function bodies, printed them without comments and compared the results. The screen's calculation matched the one in the orders service. The screen was also importing database code directly.

The smaller edit was to pass `true` to the existing `quote` function. There's one place to change the rate, and I can test the checkout with the member flag both on and off. Enabling CodeGuard keeps a local watcher and agent hooks around so the next chat gets the same context without me remembering a command.

What would you look for in a diff to catch that kind of mistake when the first example still gives the right answer?

## Show HN

**Author brief only. Write the submission title and first comment personally from scratch.** Hacker News excludes generated submissions and generated or AI-edited comments. [HN guidelines](https://news.ycombinator.com/newsguidelines.html)

**Working title concept** — Show HN: CodeGuard – A repo map and Git diff checks for AI coding agents

**Submission URL** — [Source, runnable CLI and example](https://github.com/siddhantrparmar007-cmyk/CodeGuard)

### Technical notes for the first comment

**Personal motivation.** I built CodeGuard around a problem with handing a codebase to a new agent session. The repository can show that the UI imports the database. How would the next agent know whether that was a deliberate design choice or a shortcut from the last session?

**Why another tool?** I still want a spec for the intended change and tests for the price a customer sees. Neither tells me that an agent added a second copy of the pricing function. An import rule can flag the dependency, but I also want the next session to see where the original function lives and why it belongs there. CodeGuard uses one inventory of the Git worktree for both jobs.

**Mechanism.** I separated the observed import graph from the policy. For JS and TypeScript, the CLI parses source with TypeScript and resolves local imports against a Git file inventory. Staged review reads indexed blobs, so a later edit in the working tree can't change what the staged scan sees. Automatic mode adds one opt-in local worker per worktree and merges official client hooks while preserving existing settings.

**Example.** The GIF uses a modified copy of five checkout files with no policy. The UI imports storage directly and duplicates the discount calculation. Both findings are hints. The full example in Git includes a rule forbidding that import, so reintroducing it there produces a policy error.

**Trust boundary.** What if the same patch deletes the rule? In CI, a trusted copy of the CLI can run `codeguard review --trusted-base <sha>` with an independently approved commit. The check reports `policy.changed` and still applies the previous rules. That depends on protecting both the workflow and the choice of SHA.

**Trying it and testing limits.** A first scan takes `npx codeguard-agent check` in a trusted Git project; `npx codeguard-agent enable` turns on the local monitor and agent hooks. Static analysis can miss runtime imports, and two matching functions can have good reasons to evolve separately. I'd be interested in how teams review a deliberate change to a protected interface while keeping the old rule in force for everyone else.

## Posting notes

These notes stay out of the posts. Recheck the live rules before publishing.

The [27-second brag film](assets/codeguard-brag.mp4) has a [matching poster](assets/brag.jpg) and the [14-second GIF](assets/checkout.gif) covers the checkout flow. The [36-second launch film](assets/codeguard-launch.mp4) and its [poster](assets/launch.jpg) remain available. For a separate demo post, use this short caption.

> An AI chat ends. The discount it wrote in two places sticks around.
>
> Here's a five-file checkout, two warnings and the edit that cleared them. Install once with `npx codeguard-agent enable`, or try a read-only scan with `npx codeguard-agent check`.
>
> https://siddhantrparmar007-cmyk.github.io/CodeGuard/

- **X.** Use one connected thread and attach the GIF once. All five drafts fit the standard character limit. [Thread instructions](https://help.x.com/en/using-x/create-a-thread), [GIF instructions](https://help.x.com/en/using-x/posting-gifs-and-pictures), [character counting](https://docs.x.com/fundamentals/counting-characters)
- **r/cursor.** Supply substantial original human input, search recent discussions and choose the correct flair. Self-promotion must stay within 10% of activity across Reddit. [Community rules](https://www.reddit.com/r/cursor/about/rules.json)
- **r/ClaudeAI.** The project rule calls for over 100 OP karma on the feed, suitable flair, free access and a concrete explanation of Claude's role. The repository verifies a Claude-specific adapter. It does not establish that Claude helped build the project. Only share a showcase if you can meet the rule truthfully. [Community rules](https://www.reddit.com/r/ClaudeAI/about/rules.json)
- **r/vibecoding.** Seek approval through the [moderators' X community](https://x.com/i/communities/1898129646782497027) before introducing a developer tool. Wait for their confirmation. Keep AI assistance minimal, write the post personally and explain the build process. [Community rules](https://www.reddit.com/r/vibecoding/about/rules.json)
- **Show HN.** Link directly to the runnable project. Submit only work you personally contributed to and can discuss. Avoid soliciting votes or replies. [Show HN guidance](https://news.ycombinator.com/showhn.html)

### Product evidence

[Checkout source](examples/checkout/src) · [Agent adapters](src/project/init.ts) · [Context output](src/project/context.ts) · [Checkout tests](tests/integration/cli.test.ts) · [Automatic mode](docs/AUTOMATION.md) · [Agent compatibility](docs/AGENT_COMPATIBILITY.md) · [Policy comparison](docs/decisions/0004-policy-comparison.md) · [Limitations](docs/LIMITATIONS.md)
