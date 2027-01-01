# Run a local TypeScript CLI over Git snapshots

## Status

Accepted

## Context

Coding agents can lose conversational history. A tool that only reads one editor's state would give different answers in CI and in other agents. Project build scripts and plugins may execute arbitrary code.

## Decision

Use a single Node.js CLI, a strict JSON policy and the TypeScript parser against an explicit inventory and reader. Make staged review read the index, including its configuration. Keep external execution opt-in for each run.

## Alternatives considered

A hosted analyzer would require sharing project data. Loading the application's compiler or bundler would improve fidelity but widen the execution boundary. Line matching misses syntax and cannot reliably distinguish imports from comments.

## Consequences

Static checks work offline, independent of an agent. Resolution is narrower than a complete build. New syntax and aliases need fixtures. CI and agent sessions can use the same policy and report format.
