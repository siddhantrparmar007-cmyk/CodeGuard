# Performance measurements

These are single-run observations from the reproducible benchmark in [`scripts/benchmark.mjs`](../scripts/benchmark.mjs). They are not guarantees for other machines or repository shapes. The script creates temporary Git projects containing the five checkout files plus generated TypeScript or Python modules under `packages/pkgN/`, runs the packaged CLI, checks that the duplicate and forbidden-import findings appear, and removes each project. It never scans this repository or a user project.

## Environment

- Date: 2027-01-02
- OS: Windows 11 (`win32`, release `10.0.26300`), Git Bash terminal
- Node.js: v24.18.0, Git 2.56.0.windows.2
- CPU: AMD Ryzen 7 7445HS w/ Radeon 740M Graphics
- Memory reported by the OS: 15 GiB
- CLI: CodeGuard 0.4.0 runtime code (later published as `codeguard-sid` 0.4.1), built with `pnpm build`

Reproduce from the repository root:

```sh
pnpm build
node scripts/benchmark.mjs 5 250 1000 3000
node scripts/benchmark.mjs 5 250 1000 3000 --automation
```

The script reports wall time around the CLI process (Node startup, Git calls and I/O), CPU time from `process.cpuUsage()` and peak RSS from `process.resourceUsage().maxRSS`, using an exit hook. Each size gets a fresh temporary repository and home directory.

## Static commands

Source counts are total selected source files, including the 5 checkout files and mixed Python/TypeScript generated modules at larger sizes.

| Sources | Command             | Wall ms | CPU ms | Peak MiB | Output bytes |
| ------: | ------------------- | ------: | -----: | -------: | -----------: |
|       5 | `--version`         |     799 |    843 |       94 |            6 |
|       5 | `check`             |    1766 |    906 |      100 |        1,439 |
|       5 | `context --changes` |    1789 |   1015 |      100 |        2,368 |
|       5 | `review`            |    1877 |    718 |      101 |        3,430 |
|     250 | `--version`         |     596 |    577 |       95 |            6 |
|     250 | `check`             |    1792 |   1046 |      116 |        1,443 |
|     250 | `context --changes` |    1801 |   1124 |      109 |        2,909 |
|     250 | `review`            |    1988 |   1171 |      110 |        3,434 |
|   1,000 | `--version`         |     617 |    655 |       94 |            6 |
|   1,000 | `check`             |    2581 |   1828 |      145 |        1,624 |
|   1,000 | `context --changes` |    2425 |   2108 |      146 |        4,162 |
|   1,000 | `review`            |    2557 |   2124 |      157 |        3,615 |
|   3,000 | `--version`         |     597 |    639 |       95 |            6 |
|   3,000 | `check`             |    4538 |   3030 |      276 |        1,625 |
|   3,000 | `context --changes` |    3484 |   3077 |      275 |        4,184 |
|   3,000 | `review`            |    3611 |   3218 |      222 |        3,616 |

## Before and after automatic mode

The same script, machine and generated fixtures were run against the previous 0.3.1 tarball (`--cli /tmp/cg-old/package/dist/cli.js`, sizes 5, 250 and 1,000). These are single runs. Node startup is a large share of wall time at small sizes, and run-to-run variance was not measured. Do not read a speedup claim into these numbers; 0.4.0 adds a portable glob matcher, C# indexing and context ranking.

| Sources | Command             | 0.3.1 wall ms | 0.4.0 wall ms | Difference |
| ------: | ------------------- | ------------: | ------------: | ---------: |
|       5 | `check`             |          1650 |          1766 |       +7 % |
|       5 | `context --changes` |          1627 |          1789 |      +10 % |
|       5 | `review`            |          1707 |          1877 |      +10 % |
|     250 | `check`             |          1682 |          1792 |       +7 % |
|     250 | `context --changes` |          1841 |          1801 |       −2 % |
|     250 | `review`            |          2040 |          1988 |       −3 % |
|   1,000 | `check`             |          2854 |          2581 |      −10 % |
|   1,000 | `context --changes` |          2696 |          2425 |      −10 % |
|   1,000 | `review`            |          2973 |          2557 |      −14 % |

The 1,000-file result is a small, single-run observation, not a controlled speedup measurement. The 0.3.1 CLI had no monitor, cache or hook features to compare.

## Automatic monitor

`node scripts/benchmark.mjs 5 250 1000 3000 --automation` enables monitor-only mode, waits for the initial scan, edits `src/ui/total.ts` to the duplicated/forbidden copy, waits for a new scan with both findings, restores the file and waits for a clean scan, then disables.

| Sources | enable wall ms | ready ms | Initial scan ms | Detection ms | Recovery ms | Rescan ms | Rescan CPU ms | Worker RSS MiB | Cache hits / misses / entries |
| ------: | -------------: | -------: | --------------: | -----------: | ----------: | --------: | ------------: | -------------: | ----------------------------: |
|       5 |           2632 |     2671 |             942 |         1635 |        1439 |      1131 |            62 |             92 |                     4 / 0 / 5 |
|     250 |           2964 |     3005 |            1166 |         1781 |        1528 |      1283 |           235 |            112 |                 249 / 0 / 250 |
|   1,000 |           4458 |     4495 |            1897 |         2203 |        2035 |      1713 |           734 |            178 |                 754 / 0 / 755 |
|   3,000 |           8198 |     8238 |            4147 |         3203 |        2942 |      2708 |          1563 |            255 |               2254 / 0 / 2255 |

Notes:

- **Enable and ready** include process startup, Git inventory, initialization checks and waiting for the worker's first completed scan.
- **Detection** is wall time from writing the edited file to the worker completing a scan with both findings. It includes the edit debounce (roughly 450 ms to 2.5 s), Git calls and analysis. **Recovery** measures the same path after restoring the file.
- **Cache** counts only JS/TS syntax summaries; Python files are not cached. Cache hits miss the changed file because changed files are reparsed for review, and entries are lower than total sources when Python files are present. The cache is in memory only, bounded to 16 MiB and 4,096 entries, and disappears when the worker exits.
- **RSS** is the worker's resident memory reported at scan completion, not a long-idle average. Idle CPU was not isolated in this run. The worker polls the refresh marker every 700 ms and reconciles watcher state every 30 seconds; event-driven work only runs after file changes.
- **Limits:** one machine, one OS, one package version, synthetic sources, one run per size, warm OS file caches not controlled, and no large monorepo with real framework resolution. Treat these numbers as an order-of-magnitude baseline for this fixture, not a cross-platform benchmark.
