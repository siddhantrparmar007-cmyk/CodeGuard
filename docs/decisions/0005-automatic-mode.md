# Keep automatic mode opt-in and local

## Status

Accepted

## Context

Manual context and review commands depend on the developer or agent remembering to run them. The earlier integration guide required hand-written hook wrappers, and a wrapper can be configured wrongly or point into a candidate checkout. A background daemon installed at package-install time would be a hidden service and would keep running in projects the user never enabled. Automatically accepting detected imports into the map or policy would erase the distinction between observed and approved architecture.

## Decision

Keep npm installation side-effect free. Add one explicit command, `codeguard enable`, that generates the initial project files, configures local hooks for selected supported clients, optionally installs a local pre-commit hook, and starts **one detached worker per worktree**.

Store activation, worker lease, last scan, ownership receipts and a map preview in a private directory outside the checkout: `<home>/.codeguard/automation/<hash-of-canonical-root>/`. Hook metadata can cause a client to execute a command, so it must not come from repository content. Refuse state paths inside the worktree. Use `activation.json` as the worker's consent record; the worker checks it before every scan and exits when it disappears.

Run the worker with `fork` from the installed CLI, without a shell or package manager. Use a random session ID and an exclusive `worker.json` lease to prevent duplicate workers. Observe regular inventory directories with native filesystem events, debounce rapid edits, verify new or removed paths with Git, and reconcile every 30 seconds against the Git revision and file metadata. Reuse only in-memory JS/TS syntax summaries keyed by path, content hash and setting; never cache resolved policy decisions or findings across snapshots. Never let the worker write the tracked map, policy or architecture docs.

Install only official local hook shapes. Pin absolute Node and CLI paths outside the worktree, reject shell metacharacters, and never resolve `npx`, repository binaries or `--allow-exec` from a hook. Merge settings by inserting bytes into the original JSON, preserving spelling, order, whitespace and large integers. Store only digests and insertion ranges, never a copy of user settings. Undo only when the file still matches CodeGuard's installed digest; otherwise preserve it and report `attention`. Refuse tracked settings files and edited pre-commit hooks.

`disable` removes activation first, waits for the worker to exit, restores owned settings and removes only owned files. Damaged activation state must not prevent cleanup.

## Alternatives considered

- **Always-on daemon installed by npm.** Rejected: hidden background services, unclear ownership and privacy, and surprise behavior in projects that only ran `check`.
- **A file-watching dependency such as chokidar.** Rejected: native `fs.watch` plus Git verification and periodic reconciliation cover the required behavior without another runtime dependency.
- **Polling only.** Rejected as the primary trigger because it adds latency and idle CPU; kept as a 30-second fallback for missed watcher events and portability limits.
- **Auto-refresh the tracked map or policy on each scan.** Rejected by ADR 2 and ADR 4; observed dependencies must stay separate from approved design.
- **Manage a custom `core.hooksPath` or linked worktrees.** Rejected for the local pre-commit convenience; it would touch shared Git configuration. A required CI check remains the enforceable path.
- **A project-local hook wrapper or `npx` command.** Rejected because a candidate checkout could change the executable. `enable` requires the Node and CodeGuard installation outside the worktree.

## Consequences

Each worktree has private per-user state; moving the installation or clearing the npx cache breaks pinned hook paths until disable and enable run again. The first `enable` waits for the initial scan; large repositories can take longer. Native watchers may miss events on network drives or under platform limits, so degraded watching and latency rely on the 30-second reconcile. Shell writes and unsupported tools can bypass edit hooks, although the monitor still observes file changes. Client trust approval is outside CodeGuard, and live model sessions remain unverified. `disable` preserves user hooks and project guidance, and never deletes policy or docs. Exit codes are unchanged: local feedback is advisory, and trusted-base CI review is the only enforcement mechanism.
