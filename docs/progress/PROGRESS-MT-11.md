# MT-11 progress: Mostra 1.0.1

**Status:** In progress. A maintenance unit (D152, D193) from the `main` that includes 1.0.0 (D192)
([specification](../design/work-packages/MT-11.md)). It owns no requirement of its own: its evidence
table has one row per item of its scope, and the checks it adds extend their owners' rows. Its
scope is the GitHub milestone `MT-11` (#383) and the specification's items.

## Baseline

| | |
|---|---|
| Branch | `mt/11-release-1.0.1`, created from `origin/main` |
| Starting `HEAD` | `061f5e82` (`origin/main`, 2026-12-09: "docs(skill): Free hosted links last 30 days (14 without a view) (#385)") |
| `git status` | clean |
| Static jobs | `pnpm check --job format-lint --job types --job build --job boundaries --job api --job docs --job licenses --job advisories` on `061f5e82`, 2026-12-09, after `pnpm install --frozen-lockfile`: all eight green (format-lint 950 s, types, build and api 851 s, docs 822 s, boundaries 787 s, advisories 30 s, licenses 24 s; the checkout is on the external disk) |
| Full baseline | The pull request's own `ci:full` run. `main`'s last nightly (run 48084098186, 2026-12-08, on `4be316f5`) was red on two checks #379 left, which 1.0.0's version pull request (#381) fixed; no nightly has run on `main` since. A full local `pnpm check` is load-bound on this Mac, as in WP-14 to MT-10 |
| Predecessors | 1.0.0 released (D192, [PROGRESS-MT-10](PROGRESS-MT-10.md) on `origin/main`); no `RECOVERY-MT-11-*.md` |
| Beside it | MT-08 and MT-09 sessions, each on its own checkout |
| Local toolchain | Node 24.22.3 (`.node-version`, through fnm), pnpm 12.22.0, macOS arm64; the checkout on the external disk `Active` |

**What 1.0.0 does, from outside** (external, 2026-12-09, a fresh `HOME` on the system disk, time
zone `Europe/Istanbul`): `npx -y @mostra/cli@1.0.0 telemetry status --json` downloads the runtime
and answers `{"enabled":false,"reason":"no-collector","askFirst":false,"queued":0,…}`: the release
was built with an empty endpoint (#383).
