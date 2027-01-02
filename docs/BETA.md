# CodeGuard voluntary beta

The question is whether people get useful feedback in a second coding session without having to remember a command. This is a protocol for 10–20 independent developers. No participants, survey answers or retention figures are assumed.

## Before joining

Take part only if you want to. You can skip any question or stop at any time. Use the public checkout example first. Only try an actual project if you have permission to use both CodeGuard and the selected agent there. Agent hooks can put repository information in that agent's context. Check its privacy settings. No access to your private repo is needed for this study.

Keep notes locally. Share only answers you choose. Leave out source, prompts containing project details, logs, tokens, account names, absolute paths and screenshots of private code. Use invented examples when something needs reproducing.

## Install the candidate

Use Git and a [supported Node version](PRODUCT.md#why-the-node-versions-matter). Test a specific reviewed candidate. A maintainer can run `pnpm build` and `pnpm pack` in a trusted CodeGuard checkout and provide the resulting tarball. Do not assume the registry's latest release includes these features.

In a new, empty tools directory **outside** the project, use the actual path to the tarball. npm may download its dependencies.

```sh
npm install --ignore-scripts --save-exact "/absolute/path/to/the-reviewed-package.tgz"
npm ls --depth=0
```

Use the package name printed by npm in place of `PACKAGE`. Verify the version with `node node_modules/PACKAGE/dist/cli.js --version`. Copy the contents of `node_modules/PACKAGE/examples/checkout/` into an empty sibling directory. Initialize a Git repo there and commit the example as the starting point. Keep all edits in that copy. In the commands below replace `codeguard` with `node /absolute/path/to/tools/node_modules/PACKAGE/dist/cli.js` unless the same reviewed version is already on PATH.

## Five-minute exercise

Start a timer at setup. The times below are a suggested pace. Record how long the steps actually take, including where you get stuck.

1. **Minute 1.** Choose one installed [agent](AGENT_COMPATIBILITY.md). For Codex, run `codeguard enable --dry-run --agents codex`. Review the proposed files and commands. If you agree, run `codeguard enable --agents codex`. For a watcher-only trial, use `--monitor-only` instead of `--agents codex`. Check `codeguard doctor`. Complete any client trust step yourself.
2. **Minute 2.** Start a fresh session in the example and ask “Where should I add a member discount, and which decision says so?” Check for `src/orders/quote.ts` and `docs/decisions/0001-pricing.md`. Record whether an actual hook ran. Correct answers alone cannot establish that the hook ran.
3. **Minute 3.** In your editor, copy `src/orders/quote.ts` to `src/orders/estimate.ts` and rename only the function to `estimate`. Add `import '../db/prices.js'` above the imports in `src/ui/total.ts`. Save. Before running a manual check, inspect `codeguard status` for a new automatic result. Record the delay and whether the client itself showed anything. Look for the pricing match and the policy violation. A duplicate is a lead to review. This example explicitly forbids the UI import.
4. **Minute 4.** Remove only the trial copy and the added import. Ask the agent “Use the existing discount flag for a member checkout. Keep the public API unchanged.” Check whether the latest scan clears both findings. Confirm the change calls `quote(prices, true)`. Ask what should be tested for nonmembers.
5. **Minute 5.** Open another chat and ask “Find the original pricing rule and explain the current change.” Record whether you had to intervene. Run `codeguard disable`, then `codeguard status`. Check that the monitor stopped and any pre-existing settings survived. Initialization files can remain. Keep the tools directory until you disable every worktree that uses it.

If activation fails, record the first failed step. A manual `codeguard context --changes` or `codeguard review` can help diagnose the problem. Count this separately from automatic feedback. An agent approval prompt, a missing hook and a failed CLI command are different outcomes.

## Trial in a real project

After the example, opt in separately in a trusted project. Ask for a small feature using an existing helper, then ask a new session to explain what changed and what tests should run. Try one edit from a terminal or editor. Avoid planting mistakes in real code. Record valid warnings, ones that interrupted you unnecessarily and mistakes you expected CodeGuard to catch. Disable the integration whenever you want.

### Agent compatibility checklist

Record **passed**, **failed**, **unsupported** or **untested** per row and client. Use only the agent name and version, OS family, Node major, CodeGuard version, language family and rough project size.

- [ ] Setup, repeat setup and client trust steps completed.
- [ ] A session-start event delivered current context without a manual prompt to use CodeGuard.
- [ ] Context refreshed after compaction, where the client supports it.
- [ ] An agent edit triggered useful feedback.
- [ ] An external save appeared in the monitor's latest result.
- [ ] Both findings cleared after the repair and didn't repeat on unrelated edits.
- [ ] Existing instructions and settings survived disabling.

### Questionnaire and interview

1. Which step took longest? Did you finish setup without help?
2. What did you expect CodeGuard to do in the background? What did you actually see?
3. In your own words, why did it flag the copy? Which finding would stop a merge under this policy?
4. Did a finding change your next edit? How long after setup did the first useful finding appear?
5. How many findings were actionable, distracting or unclear? Was a mistake missed?
6. Did you use CodeGuard again the following day? A week later? Why did you keep it or switch it off?

For a short follow-up, ask the developer to describe the last time an alert changed their mind, a case where they ignored it and one task they still do manually. Ask for an invented reproduction instead of a screen share. Use the [issue](../.github/ISSUE_TEMPLATE/feedback.md) or [false-positive](../.github/ISSUE_TEMPLATE/false-positive.md) template when useful. Posting a public issue is optional.

## How to report results

With consent, assign a random participant code. Agree on a short deletion date before collecting answers. Use one row per person. Collect day-one and day-seven answers by voluntary self-report, without telemetry or tracking identifiers. Report the sample size and missing answers for every measure.

| Measure             | Calculation                                                                                                                                                                                                |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Setup success       | Participants with working activation divided by all attempts, including failed installs                                                                                                                    |
| Agent delivery      | Confirmed hook deliveries divided by supported agent trials. Report watcher-only trials separately.                                                                                                        |
| First useful result | Median elapsed time to a finding the developer says helped. Show how many saw none. Separate the seeded exercise from genuine projects.                                                                    |
| Comprehension       | Participants who distinguished a hint from an approved-rule violation divided by those answering question 3                                                                                                |
| Interruptions       | Counts of actionable, distracting and unclear findings. Keep uncertain classifications separate.                                                                                                           |
| Day 1 and day 7     | For each day, count people reporting use on a real task over all successfully activated participants whose follow-up date has passed. Show nonresponses separately. Also give the ratio among respondents. |

Keep self-reports, scripted benchmarks and client test results separate. A small opt-in sample cannot establish demand across all developers.
