# Keep observed imports separate from design intent

## Status

Accepted

## Context

A new dependency could represent an approved migration, a temporary exception or accidental drift. Regenerating a policy on every scan would normalize all three.

## Decision

Generate a reviewable directory map, keep layer prohibitions explicit and record design reasons in human-maintained Markdown. Only an explicit refresh can update a generated map.

## Alternatives considered

Freezing every edge would flag normal internal edits. Inferring forbidden relationships from directory names alone would invent rules. A prose-only guide would offer no executable boundary checks.

## Consequences

New projects start with no prohibited relationships. Developers decide which directions to enforce. A missing or changed map generates evidence for review. Automated checks cannot determine whether a new design is justified. If the map format changes, update the generator, tests and example, inspect the diff and document the migration.
