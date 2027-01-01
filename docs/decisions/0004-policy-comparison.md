# Keep approval outside the proposed change

## Status

Accepted for local implementation. Deployment requires repository maintainers to configure a protected check.

## Context

An edit can remove a boundary, lower the failure threshold, narrow the include patterns or replace the workflow that runs the check. A report based only on the proposed configuration would miss the violation.

## Decision

Evaluate the selected source snapshot with the baseline policy. Require a separately trusted commit and CLI for an authoritative CI comparison. Preserve a read-only first scan for repositories without a policy.

A generated map describes observed dependencies. Writing a map never approves a dependency. Local `check`, `context` and `review` use the policy from HEAD if present. `review --base` uses that revision instead. These are local comparisons. Commits made by an agent can move HEAD. Only `check --trusted-base <sha>` and `review --trusted-base <sha>` explicitly require the supplied baseline. Trust in the SHA comes from the caller.

Compare the complete configuration text after decoding and normalizing CRLF. A change, including formatting or deletion, raises `policy.changed` at error severity. Retain the prior policy even when the new file is invalid. A missing reference or unreadable trusted policy fails operationally. Invalid baseline JSON fails validation. With no baseline policy, local runs show a skipped policy comparison and can use local settings. `status`, `init` and `map` describe the working proposal so developers can inspect it.

## Approval process

1. Bootstrap a new policy through maintainer review of the actual dependencies, contracts, intended exemptions and test evidence. Record the accepted commit on a protected branch. Require the [trusted workflow](../../examples/ci.yml) or an equivalent independent check.
2. Propose a policy or public interface change separately. Include the old and new rule, rationale, affected callers, tests and migration plan. For a limited exception, specify exact endpoints and a reason. Preview the proposed map. The old baseline should still reject an unapproved change.
3. Have owners review the entire proposed diff, validate the proposed configuration with `codeguard status` and test it in an isolated checkout. Only a maintainer authorized outside the change may grant a documented exception to the gate for that reviewed commit. If no such procedure exists, leave the change blocked.
4. After acceptance, advance the protected baseline to the exact approved commit. Rerun the normal check on dependent work. Never choose the candidate SHA merely to obtain a pass.

## Alternatives and consequences

A same-branch policy check alone cannot detect policy bypass. Freezing inferred relationships would make ordinary refactoring noisy. External review keeps approval auditable at the cost of a separate policy-change process. Syntax checks preserve a subset of explicit interfaces. Regression tests and human review remain necessary.
