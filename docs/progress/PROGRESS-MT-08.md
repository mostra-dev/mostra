# MT-08 progress: the security fixes before the first release

**Status:** In progress. A maintenance unit (D152, D188) beside MT-09 and MT-10 ([specification](../design/work-packages/MT-08.md)); it owns no requirement of its own, and the checks it adds extend their owners' rows. Its scope is five private security advisories and the access-control regression suite `tests/security/`. Until the release that fixes them publishes the advisories, this report, the commits and the pull request describe each fix without the way to exploit it.

## Baseline

| | |
|---|---|
| Branch | `mt/08-security`, created from `origin/main` |
| Starting `HEAD` | `3484bc2e` (`origin/main`, 2026-11-30: "docs(design): the fixes before the first release run as three units, MT-08 to MT-10 (D188) (#284)") |
| `git status` | clean |
| Static jobs | `pnpm check --job format-lint --job types --job build --job boundaries --job api --job docs` on `3484bc2e`, 2026-11-30: `types`, `build`, `boundaries`, `api` and `docs` green; `format-lint` failed only because Cargo's `target/` filled the internal disk (clippy: "No space left on device"), then passed alone with Cargo's target directory on the external disk |
| Full baseline | CI's `ci:full` run on this pull request's first commit (below) |
| Predecessors | WP-26 ([PROGRESS-WP-26](PROGRESS-WP-26.md)) on `origin/main`, released as Mostra 0.23.0; MT-09 and MT-10 run beside this unit (D188); no `RECOVERY-MT-08-*.md` |
| Local toolchain | Node 24.22.1 (`.node-version`, through fnm), pnpm 12.14.0, macOS 26.2 arm64; `TMPDIR` and `CARGO_TARGET_DIR` on the external volume `Active` (the internal disk had 1 GiB free) |

## Decisions

- **M118** (2026-11-30T14:03:43Z): Mirza's answers to the session's question set. Every critical and high finding is fixed, with the cheap mediums and lows; the rest are filed as issues, each deferred one checked to be medium or low by its own finding. Relayed authoring runs only on a link its owner turned on locally (`--authoring`, off by default, never set by the server). The device page names the machine and the approver chooses the default. "Verified" sits only beside what the provider verified. A tally's counts move in batches of five, which the page's author may lower to one. Hosted shells grant frames no powerful features (tenant isolation). A host the operator supplies offers no sign-in. Artifact text is normalized and kept apart from the shell's words. The resource limits as proposed, with 300 new anonymous viewers an hour per address and route. The sixth advisory (medium) is filed for the next unit unless it takes under an hour. The credit reads "Found by an independent security review of Mostra commissioned by the maintainer". No deadline: quality decides.
