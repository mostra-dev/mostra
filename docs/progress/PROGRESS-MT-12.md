# MT-12 progress: Mostra 1.0.2

**Status:** In progress. A maintenance unit (D152, D194) from the `main` that includes 1.0.1 (MT-11,
D193) ([specification](../design/work-packages/MT-12.md)). It owns no requirement of its own: its
evidence table has one row per item of its scope, and the checks it adds extend their owners' rows
(RV-02 and RV-04, the review layer; HY-04 and HY-05, sharing). Its scope is the GitHub milestone
`MT-12` (#392, #394) and the specification's items.

## Baseline

| | |
|---|---|
| Branch | `mt/12-release-1.0.2`, created from `origin/main` |
| Starting `HEAD` | `fd5973b8` (`origin/main`, 2026-12-10: "docs(design): D195 and MT-13, Mostra 1.1.0: the first page, fast on every install path (#404)"), which includes #395 (MT-12's specification with D194 item 4, #394) |
| `git status` | clean |
| Static jobs | `pnpm check --job format-lint --job types --job build --job boundaries --job api --job docs --job licenses --job advisories` on `fd5973b8`, 2026-12-10, after `pnpm install --frozen-lockfile`: all eight green in 174 s (format-lint 173 s, types, build and api 151 s, docs 147 s, boundaries 91 s, advisories 21 s, licenses 14 s) |
| `@mostra/react` | `vitest run` (the `unit` and `browser` projects): 140 of 140 in 16 files |
| Full baseline | The pull request's own `ci:full` runs. `main`'s last nightly (run 48355915252, 2026-12-09, on `061f5e82`) failed only by cancelled macOS legs (no runner, #210), no test failing. A full local `pnpm check` is load-bound on this Mac, as in WP-14 to MT-11 |
| Predecessors | 1.0.1 released (D193, [PROGRESS-MT-11](PROGRESS-MT-11.md) on `origin/main`); no `RECOVERY-MT-12-*.md` |
| Beside it | MT-08 and MT-09 sessions, each on its own checkout |
| Local toolchain | Node 24.22.3 (`.node-version`, through fnm), pnpm 12.22.0, macOS arm64; the checkout on the external disk `Active` |
