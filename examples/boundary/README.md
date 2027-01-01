# Example of a forbidden dependency

This folder contains a small intentionally failing project. Copy it into a new directory outside the CodeGuard checkout. From that copy run

```sh
git init
node /path/to/CodeGuard/dist/cli.js check
```

The expected exit code is 1. The domain imports a UI formatter in `src/domain/total.ts` on line 1. To fix it, remove that import, return the numeric sum and call `formatCurrency` from UI code. Run the check again and expect exit 0. See the integration test in `tests/integration/cli.test.ts` for a verified reproduction.

The example disables documentation checks to isolate this rule. In a real project run `init` and enable them after reviewing the generated map.
