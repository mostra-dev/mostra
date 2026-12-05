# MT-10 progress: the supply chain and the release

**Status:** In progress. A maintenance unit beside MT-08 and MT-09 (D188), from the `main` that includes WP-26 (Mostra 0.23.0) ([specification](../design/work-packages/MT-10.md)). It owns no requirement of its own (D152): its evidence table has one row per item of its scope, and the checks it adds extend their owners' rows. Its scope is the GitHub milestone `MT-10` (Renovate's #145, #146, #121, #122, #179, #180 and #241) and the specification's items.

## Baseline

| | |
|---|---|
| Branch | `mt/10-supply-chain`, created from `origin/main` |
| Starting `HEAD` | `8d9ebcd8` (`origin/main`, 2026-12-04: "MT-09 (part 1 of 2): the launch blockers (#321)") |
| `git status` | clean |
| Static jobs | `pnpm check --job format-lint --job types --job build --job boundaries --job api --job docs --job licenses` on `8d9ebcd8`, 2026-12-04, after `pnpm install --frozen-lockfile`: all seven green (format-lint 2019 s, types, build and api 1455 s, docs 1352 s, boundaries 962 s, licenses 46 s; the checkout is on the external disk, so the times are long) |
| Full baseline | `main`'s nightly and merge-queue runs (MT-09's run 47232719758 on `0a9ca7c1`, green on every leg). A full local `pnpm check` is load-bound on this Mac, as in WP-14 to MT-09 |
| Predecessors | WP-26 done ([PROGRESS-WP-26](PROGRESS-WP-26.md) on `origin/main`, Mostra 0.23.0); no `RECOVERY-MT-10-*.md` |
| Beside it | MT-08 (`mt/08-security`, #314) and MT-09 (`mt/09-defects`, part 1 merged as #321) |
| Local toolchain | Node 24.22.1 (`.node-version`, through fnm), pnpm 12.14.0, osv-scanner 2.7.1, gitsign 0.18.0, macOS 26.2 arm64; the checkout on the external disk `Active` |

**What the repository held on 2026-12-04:**
- OpenSSF Scorecard 6.2 (v5.6.0, run 2026-12-04T08:05Z on `8d9ebcd8`): Signed-Releases 0 ("not signed or included provenance with any releases"), Vulnerabilities 0 ("50 existing vulnerabilities"), Pinned-Dependencies 9, Branch-Protection 3, Contributors 3, Code-Review 0, Maintained 0, CII-Best-Practices 0, every other check 10.
- 49 open Dependabot alerts; `osv-scanner scan source -r .` found 51 advisories in 15 packages: npm `@hono/node-server` 2.1.5, `hono` 4.13.13, `tar` 7.5.22 (20), `cross-spawn` 7.0.6, `dompurify` 3.4.16 and 3.4.18, `fast-uri` 3.1.8, `katex` 0.16.47, `launch-editor` 2.14.1, `minimatch` 10.2.3 and 10.2.6, `react-router` 8.5.0, `ws` 8.22.0, `zod` 4.6.5; crates `rustix` 1.1.5 (RUSTSEC-2026-0486) and `webpki-root-certs` 1.0.9 (RUSTSEC-2026-0383). No `osv-scanner.toml`.
- Release tags are lightweight: GitHub creates `v<version>` when the release workflow publishes the draft. The GitHub release carries the six bundles, their records and `SHA256SUMS`; each bundle's attestation lives only in GitHub's attestation store.

## Decisions

- **M121** (2026-12-04T18:57Z): Mirza's answers to the session's questions: the candidate and the next releases stay below 1.0 (0.24.0, then 0.24.x or 0.25.0), and 1.0 comes at the very end with the release notes, which wait in a scratch folder until then; two pull requests (the supply chain first, the README and the release notes after MT-08 and MT-09); the dependency updates as the session judges most robust; the README's picture and clip come from him at the end; `mostradev.com/use` will be live before the launch; he runs the review of the first pull request.
- **M122** (2026-12-05T13:53Z): the merge queue's check timeout rises to 360 minutes rather than paid Blacksmith runners ("I can't afford paid Blacksmith"); applied with `tools/github/settings.ts apply` and committed in `.github/rulesets/main.json`.
- **D191** (items 1 to 6): the scope and order, each dependency update on its own, the advisories check and `osv-scanner.toml`'s policy, keyless signed tags, the provenance on the release, and how anyone checks a release.

## What was built

| Part | Where | What it does |
|---|---|---|
| The advisories check | `tools/advisories/` (`cli.ts`, `policy.ts`, `osv-scanner.json`), `tools/check/jobs.ts`, `tools/check/matrix.ts`, `osv-scanner.toml` | `pnpm check --job advisories`, a static leg: OSV-Scanner 2.7.1 (pinned by SHA-256 per platform) over every lockfile; each advisory fixed or explained, one entry each with a reason and a review date at most 183 days away; stale, expired, duplicate or package-wide explanations fail it |
| Signed release tags | `packages/bundle/scripts/release-tag.ts`, `packages/bundle/gitsign.json`, `.github/workflows/release.yml` (`publish`, `tag`), `release-build.yml` | gitsign 0.18.0 signs `v<version>` keylessly as `release.yml` on `main`, verifies it (`git verify-tag`, `gitsign verify-tag` with the identity) and pushes it before the draft is published on it; a later job verifies it from a fresh clone; every rehearsal downloads the pinned gitsign |
| The provenance asset | `packages/bundle/scripts/provenance.ts`, `github-release.ts` (`draft`, `publish`, `provenance`, `state` by the API) | The archives' SLSA attestation as `mostra-<version>.intoto.jsonl` on the release, checked to attest exactly `SHA256SUMS`'s archives and verified offline with `gh attestation verify --bundle --signer-workflow` before publishing |
| Verifying a release | `SECURITY.md`, the release notes' footer (`notes.ts`) | How anyone verifies a tag, a bundle and an npm package |
| Dependency updates | Renovate's #241, #121, #145 and #146 (rebased on main, with the runtime's changeset); #122 carried on as #348 (on today's main, Biome left for #349), #179 as #344 (the bundles' Node.js 24.22.3 pins, RT-01's seed re-anchored) and #180 as #345 (typify and schemars held at 0.8, #343); #338 (DOMPurify, fast-uri, launch-editor, Zod overrides; Excalidraw's Sass removed from the workspace and from the kit's on-demand installs); #340 (rustix, webpki-root-certs); #347 (tar 8, the SDK's extractor ported); `cross-spawn` 7.1.0 once 7 days old | Each merged on its own with `ci:full` |
| Renovate | `renovate.json` | typify and schemars in a group of their own; Biome in one of its own (#349) |
| Scorecard's Pinned-Dependencies | `tools/deploy/test/caddy/Dockerfile`; `tools/plugins/harnesses/` (`package.json`, `package-lock.json`), `.github/workflows/harness-plugins.yml` | Caddy's images by digest; the harness check's four CLIs and its loopback registry installed with `npm ci` from a lockfile, and its registry record read from a file rather than piped into a program |
| The npm smoke tests' failure message | `packages/bundle/scripts/npm-smoke.sh`, `npm-old-node.sh` | `tail -n 20`: Git for Windows' tail refused the obsolete `tail -20` with two files, and #145's Windows arm64 leg lost the install's error |
| Dossier and playbooks | D191, M121; REPO_STANDARDS §2, §6, §9, §10; VERIFIED_FACTS (MT-10); `docs/agents/handle-an-advisory.md` (new), `release.md`; `packages/bundle/AGENTS.md` | |

## Issues filed

- #342: two browser-suite timing failures on #121 (IN-03 on Linux WebKit, AC-08 on macOS Chromium), in code MT-10 doesn't touch.
- #343: `mostra-host-codegen` to typify 0.10 and schemars 0.9, after the release.
- #220: another occurrence on #145.
- #349: Biome 2.6's new formatters and lint rules, decided one by one, after the first release.
- #346: the OpenSSF Best Practices badge (Scorecard's CII-Best-Practices), after the first release.

## Scorecard

Re-run with the Scorecard CLI 5.7.0 on the branch (`scorecard --repo=github.com/mostra-dev/mostra --commit=<sha> --checks=<check> --show-details`); the published run follows each push to `main` (`scorecard.yml`), and its report is at https://scorecard.dev/viewer/?uri=github.com/mostra-dev/mostra.

| Check | Before (2026-12-04, 5.6.0) | After | Reason, or the issue that closes it |
|---|---|---|---|
| Pinned-Dependencies | 9 | 10 on `e14bd8f7` (5.7.0) | Fixed: the harness check's tools by lockfile, its registry record from a file |
| Signed-Releases | 0 | (the candidate release) | Fixed by the signed tag and the `*.intoto.jsonl` asset from the next release on; Scorecard reads the last five releases |
| Vulnerabilities | 0 (50) | (after the dependency pull requests) | Fixed or explained in `osv-scanner.toml`, which Scorecard reads |
| Code-Review | 0 | 0 | Accepted: one maintainer merges through the merge queue, and GitHub doesn't let an author approve their own pull request; every change is reviewed by CI, CodeQL and the package's model reviews (D80) |
| Branch-Protection | 3 | 4 (5.7.0) | Accepted: what is missing is required approvals, code owners' review and approval of the last push, which one maintainer can't give; `main` is otherwise protected by its ruleset and merge queue (D79) |
| Contributors | 3 | 3 | Accepted: contributors from one organization so far |
| Maintained | 0 | 0 | Accepted: the repository is younger than 90 days, which Scorecard scores 0 whatever the activity; it clears itself |
| CII-Best-Practices | 0 | 0 | #346, after the first release |

