# MT-09 progress: the defects before the first release

**Status:** In progress. A maintenance unit beside MT-08 and MT-10 (D188), from the `main` that includes WP-26 (Mostra 0.23.0) ([specification](../design/work-packages/MT-09.md)). It owns no requirement of its own (D152): its evidence table has one row per item of its scope, and the checks it adds extend their owners' rows. Its scope is the GitHub milestone `MT-09`.

## Baseline

| | |
|---|---|
| Branch | `mt/09-defects`, created from `origin/main` |
| Starting `HEAD` | `3484bc2e` (`origin/main`, 2026-11-30: "docs(design): the fixes before the first release run as three units, MT-08 to MT-10 (D188) (#284)") |
| `git status` | clean |
| Static jobs | `pnpm check --job format-lint --job types --job build --job boundaries --job api --job docs --job licenses` on `3484bc2e`, 2026-12-03, after `pnpm install --frozen-lockfile`: all seven green (format-lint 216 s, types, build and api 182 s, docs 177 s, boundaries 117 s, licenses 13 s) |
| Full baseline | CI's `ci:full` run on this pull request's first commit (a full local `pnpm check` is load-bound on this Mac, as in WP-14 to WP-20) |
| Predecessors | WP-26 done ([PROGRESS-WP-26](PROGRESS-WP-26.md) on `origin/main`, Mostra 0.23.0); no `RECOVERY-MT-09-*.md` |
| Beside it | MT-08 (`mt/08-security`, in another checkout) and MT-10 |
| Local toolchain | Node 24.22.1 (`.node-version`, through fnm), pnpm 12.14.0, macOS 26.2 arm64; the checkout on the external disk `Active` (APFS, `noowners`) |
