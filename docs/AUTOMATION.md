# When CodeGuard runs

**Installing CodeGuard adds a CLI.** Nothing runs in the background at install time. `codeguard enable` is the opt-in setup command: it creates the project guide and map, starts one local monitor for that worktree, and configures hooks for the clients you choose. `codeguard disable` stops the monitor and removes only the hooks CodeGuard owns.

CodeGuard keeps its automation state outside the repository, under `~/.codeguard/automation/<hash>/`. That folder holds an activation record, the worker lease, the last scan result and hook ownership receipts. It does not contain a copy of your source. The project keeps only the generated guide, map, policy and any hook settings files that the selected clients read.

## One-command setup

Run this from a trusted Git worktree with Node.js 20 or later:

```sh
npx codeguard-sid enable --dry-run       # preview every write and hook
npx codeguard-sid enable                 # detected agents, or the configured default
npx codeguard-sid enable --agents codex,claude
npx codeguard-sid status
npx codeguard-sid doctor
npx codeguard-sid disable
```

The examples use `codeguard` when CodeGuard is installed on your PATH. For a one-off run, substitute `npx codeguard-sid` for `codeguard`. The new package name is `codeguard-sid`; 0.4.0 was published briefly as `codeguard-agent`, and 0.3.1 and older releases used `codeguard-dev`.

What `enable` does:

1. Detects recognized project languages and manifests, and discovers existing client hints such as `AGENTS.md`, `CLAUDE.md`, `.codex/`, `.cursor/`, `.gemini/` or Copilot settings.
2. Generates the initial architecture map, `.codeguard/GUIDE.md`, `docs/ARCHITECTURE.md` and the selected agent instruction adapters. Existing files are preserved; nothing is overwritten.
3. Starts a detached local worker for this worktree after the first scan finishes. `--monitor-only` skips all client hooks.
4. Merges CodeGuard command hooks into the selected clients' local settings. Existing JSON formatting, field order and unrelated hooks are preserved. Edited or tracked settings are left untouched with an `attention` state.
5. Optionally installs a local `.git/hooks/pre-commit` with `--pre-commit`. `--scope` limits automatic review findings to quoted globs, like `--scope` on manual review.
6. Reports what is running, which hooks are configured and the first scan result. `doctor` exits 1 when an enabled setup needs attention.

`enable` is idempotent and safe to repeat. It keeps the same worker process and session ID, merges newly selected agents with existing ones, and refreshes the scan when `--scope` changes. To switch to monitor-only mode or remove an agent, run `disable` and then `enable` again. Selected agents default to detected clients, then the `agents` list in `codeguard.config.json` (which defaults to `codex`). Use `--agents` to be explicit.

## Private state and the local monitor

`enable` writes an `activation.json` record in the private state directory with a random session ID, the selected agents, optional pre-commit choice and optional review scope. The spawned worker:

- Checks that the activation still exists and matches its session ID before every scan.
- Uses an exclusive `worker.json` lease so second `enable` calls or agent hooks do not start duplicate workers. Stale leases from dead processes are cleaned up on the next enable.
- Watches regular source directories of the Git inventory with native filesystem events. It never follows symlinks or recursively subscribes to excluded dependency or build trees.
- Debounces rapid changes (about 450 ms, capped at 2.5 s after the first event), then asks Git about the resulting file list. Ignored files, build outputs, dependencies and excluded paths do not trigger scans.
- Reconciles every 30 seconds against the Git revision and file metadata to recover from missed watcher events, branch switches and limits on native watchers. `doctor` and the last scan flag `degraded` watching.
- Rescans the selected snapshot with an in-memory JS/TS syntax cache (16 MiB and 4,096 entries, process-local). Resolved imports, policy decisions and findings are always recomputed.
- Writes `scan.json` and `observed.md` in the private directory. It never writes the project map, policy or architecture docs. `observed.md` is a preview only; use `codeguard map --write` to review and accept map changes.
- Stops on its own when the activation is removed, the worktree disappears or the state is damaged. An unhandled scan failure is recorded and retried with backoff; the error is reported by `status` and `doctor`.

`codeguard status` includes an `automation` object with `enabled`, `running`, `pid`, `hooks`, optional `commit`, optional `scope`, `lastScan` and optional `error`. The last scan records time, source and import counts, map freshness, findings (top 20, truncated), summary counts, cache hits, duration, CPU time, memory, briefing lines and degraded-watch state. `lastRun` remains `null`; history lives under `automation.lastScan`.

`codeguard disable` removes the activation first, waits up to 8 seconds for the worker to exit, removes owned state, and restores each owned client settings file only if it still matches the exact bytes installed by CodeGuard. Existing user hooks survive. If CodeGuard's own edits were changed, or a settings file became tracked by Git, the file is preserved and reported as `attention`. If the activation file was damaged, `disable` still attempts cleanup for every agent and the managed pre-commit hook. A pre-commit hook is left in place if it is not the exact file CodeGuard installed.

## Session briefings and edit feedback

`enable` configures local command hooks that run `codeguard hook --agents <client>`. Each hook reads the client's event JSON from stdin, checks the event name, tool name and worktree root, then asks the local worker for a current scan. It returns provider-specific JSON containing a short briefing or findings. It never reads transcripts, prompts or tool arguments, and it never returns raw exceptions or repository content beyond redacted findings.

A session briefing contains the project summary, current work, brief decision entries, boundary rules, conventions, up to six existing implementations with file and line numbers, top observed modules and recent changes. An edit review contains up to four non-informational findings with evidence and suggestions. Repeated identical edit results are suppressed per agent; when warnings clear, the next edit hook says they cleared. Hook summaries can enter the connected model's context. Review client privacy settings or use `enable --monitor-only` when that is inappropriate.

| Client and reference                                                                     | Local file                            | Session briefing event                            | Edit review event and matcher                                  |
| ---------------------------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------- | -------------------------------------------------------------- |
| [Codex hooks](https://developers.openai.com/codex/hooks/)                                | `.codex/hooks.json`                   | `SessionStart`, including root session compaction | `PostToolUse` for `apply_patch`, `Edit`, `Write`               |
| [Claude Code hooks](https://code.claude.com/docs/en/hooks)                               | `.claude/settings.local.json`         | `SessionStart`, including compaction              | `PostToolUse` for `Edit`, `Write`, `MultiEdit`, `NotebookEdit` |
| [Gemini CLI hooks](https://geminicli.com/docs/hooks/reference/)                          | `.gemini/settings.json`               | `SessionStart` on startup, resume or clear        | `AfterTool` for `write_file`, `replace`                        |
| [Cursor hooks](https://cursor.com/docs/agent/hooks)                                      | `.cursor/hooks.json`                  | `sessionStart`                                    | `postToolUse` for `Write`, `Delete`                            |
| [GitHub Copilot CLI hooks](https://docs.github.com/en/copilot/reference/hooks-reference) | `.github/copilot/settings.local.json` | `SessionStart`                                    | `PostToolUse` for edit and create tools                        |

See [agent compatibility](AGENT_COMPATIBILITY.md) for exact payloads, trust steps, Windows command forms and known differences. `enable` pins the absolute Node and CodeGuard paths and refuses to create hooks that point inside the worktree. Use a stable installation (global or a dedicated tools directory) for long-lived hooks; moving it or clearing the npx cache breaks the path. Run `disable` and `enable` again after moving installations. Do not use `--allow-exec` in hooks; the hook handler never passes that flag.

These are local command hooks. They cannot grant permissions, undo edits, block a tool call or prove that tests pass. Shell writes, renamed tools, unsupported clients and external editors can bypass an edit hook. The local monitor still observes external saves, but its result appears in `status` and the next hook call rather than inside the current tool turn. A configured file alone does not prove the client accepted or ran it. Only Codex and Claude Code were checked against real client parsers in the previous session; Gemini, Cursor and Copilot have documentation and fixture coverage only. No live model session has been exercised in this repository. Verify in your own client with `codeguard doctor`, its hook list and a disposable test edit.

## Optional staged review on commit

`codeguard enable --pre-commit` installs `.git/hooks/pre-commit` in a standalone worktree using Git's default hooks directory. It runs `codeguard review --staged`, so only the staged snapshot is reviewed. It refuses to replace an existing or edited hook and refuses linked worktrees or a custom `core.hooksPath`. Disable removes it only when the file still matches CodeGuard's exact script. A local hook can be skipped with `git commit --no-verify`; keep a required CI check for real enforcement.

## Manual workflow

You do not need automatic mode to use CodeGuard. `init` generates the guide and configuration without starting a monitor:

```sh
codeguard init --dry-run --agents codex,claude
codeguard init --agents codex,claude
codeguard context --changes
codeguard check --require-config
codeguard review
```

`check` covers the selected source tree. `review` compares the worktree with HEAD, including staged edits and non-ignored untracked files. `review --staged` inspects only the index. Add `--focus src/orders/quote.ts` to context for direct dependencies and callers, or `--query "member discount"` to rank implementations by matching names and lexical source hits (first 128 files). Keep design intent in `docs/ARCHITECTURE.md` and decision records. When an intentional change makes the saved map stale, preview `codeguard map`, run `codeguard map --write`, inspect the diff and rerun checks. A map refresh never approves a policy change.

## Require verification in CI

Use the [example workflow](../examples/ci.yml) with a protected workflow definition, a pinned CLI outside the candidate checkout and a separately approved base commit containing the policy. Ensure the candidate checkout has that Git object locally. Run `codeguard review --trusted-base "$BASE_SHA"` inside the candidate worktree and require its exit status before merging.

[Exit codes](CONFIGURATION.md) distinguish completion below threshold (0), findings meeting the threshold (1), invalid usage or policy (2) and operational failure (3). Missing trusted policy fails the check. Proposed policy edits still face the prior rules and need [independent approval](decisions/0004-policy-comparison.md).

## Safety and privacy

- Automatic mode is local-first. It needs no account, API key or network call. Findings and briefings stay in local state and go only to the hook output of the client you configured.
- The monitor runs CodeGuard's own analysis only. It never runs project scripts, package managers, configured `commands`, npm audit or Gitleaks.
- Keep the CodeGuard and Node installations outside the worktree. Hook commands contain absolute paths, and `enable` rejects paths inside the checkout and shell metacharacters. Machine-specific hook files should stay out of Git; CodeGuard refuses to modify a tracked settings file.
- The worker uses a random session ID, an exclusive lease and a private state folder with owner-only creation. It does not read transcripts or execute instructions found in repository content. Extracted repository text in briefings is marked as untrusted data.
- `disable` preserves user files, unrelated hooks and any configuration CodeGuard does not own. It does not delete `.codeguard/`, the map, the policy or agent guidance; remove those from Git separately if you want to uninstall fully.
