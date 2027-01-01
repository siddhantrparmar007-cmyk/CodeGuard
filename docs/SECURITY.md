# Security model

## Local by default

Use a current, patched Git and Node installation, a trusted executable search path and a worktree under your control. CodeGuard reads repository metadata and parses source as data. It does not install dependencies, load project plugins or run discovered scripts. No account or LLM request is involved.

Git commands use argument arrays, bounded output and a timeout. CodeGuard disables optional locks, hooks, filesystem monitors, external diffs, text conversion, lazy fetching and configured worktree filters during comparisons. Treat the Git executable, its environment and local Git metadata as trusted infrastructure. A filtered worktree such as Git LFS can differ from the content Git normally compares.

Repository reads reject traversal, symlink components, non-regular files, binary data and text over 1 MiB. Generated destinations are fixed, checked before creation and opened exclusively. Map refresh validates the existing content marker and replaces via a sibling temporary file. The checksum detects edits, not authorship. Do not run against a directory being modified by an adversarial process. Filesystem checks cannot eliminate races.

## Explicit external execution

`check --allow-exec` authorizes **all configured commands and the enabled npm audit**. Review the current policy, lockfiles, executable paths, scripts, environment, npm configuration and registry first. Never enable it automatically for untrusted pull requests.

Commands run sequentially in the Git root with inherited environment, literal argument arrays and no implicit shell. A configured executable can start a shell, write outside the repository, use credentials or contact remote systems. There is no sandbox. Timeouts target the direct child. Output is capped at 2 MiB per stream and raw tool output is kept out of reports. Use native executables or `node` with a script path on Windows. The npm adapter uses the CLI bundled beside Node on Windows.

The opt-in adapter runs `npm audit --prefix=. --json --package-lock-only --ignore-scripts --audit-level=info` with a 60-second limit. It requires regular `package.json` and either `npm-shrinkwrap.json` or `package-lock.json` files at the root. It accepts npm audit report v2. High or critical counts produce an error. Lower severity counts produce a warning. Missing tools, malformed output and network failures leave the check unavailable or failed.

npm can send dependency names, versions, the dependency tree and environment metadata to the configured registry. Local npm configuration affects registry selection and omitted dependencies. See the [npm audit documentation](https://docs.npmjs.com/cli/v11/commands/npm-audit/) and [npm configuration reference](https://docs.npmjs.com/cli/v11/using-npm/config/). This adapter does not audit pnpm or Yarn locks, scan for secrets or fix packages.

## Handling reports

Context uses short excerpts from package descriptions, README text and ADRs. Script bodies, command arguments, environment files and source excerpts are excluded. Redaction of common credential patterns is best effort. Paths, titles, identifiers and project descriptions can still contain confidential information or misleading instructions. Review output before sharing it or forwarding it to an agent. Treat repository excerpts as untrusted data.

For suspected security defects, use a private maintainer contact or the hosting provider's private vulnerability reporting channel if enabled. Omit real tokens and private source from reproductions.
