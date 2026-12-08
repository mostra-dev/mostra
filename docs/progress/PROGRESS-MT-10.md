# MT-10 progress: the supply chain and the release

**Status:** Done. Accepted by Mirza (M129, 2026-12-08T00:40Z: "you have my acceptance"), with his picture and his call on the Glama link (2026-12-08T08:52Z); part 1 merged as `0bc1c072` (#334), part 2 as `6bf0d43c` (#377); released as the candidates 0.24.0 and 0.24.1 (below). A maintenance unit beside MT-08 and MT-09 (D188), from the `main` that includes WP-26 (Mostra 0.23.0) ([specification](../design/work-packages/MT-10.md)). It owns no requirement of its own (D152): its evidence table has one row per item of its scope, and the checks it adds extend their owners' rows. Its scope is the GitHub milestone `MT-10` (Renovate's #145, #146, #121, #122, #179, #180 and #241) and the specification's items.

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

- **M122** (2026-12-04T18:57Z): Mirza's answers to the session's questions: the candidate and the next releases stay below 1.0 (0.24.0, then 0.24.x or 0.25.0), and 1.0 comes at the very end with the release notes, which wait in a scratch folder until then; two pull requests (the supply chain first, the README and the release notes after MT-08 and MT-09); the dependency updates as the session judges most robust; the README's picture and clip come from him at the end; `mostradev.com/use` will be live before the launch; he runs the review of the first pull request.
- The IDs: MT-09 took M121 on `main` first, so MT-10's answers are M122 and M123; it took M124 to M126 too, so MT-10's later ones are M127 to M129.
- **M123** (2026-12-05T13:53Z): the merge queue's check timeout rises to 360 minutes rather than paid Blacksmith runners ("I can't afford paid Blacksmith"); applied with `tools/github/settings.ts apply` and committed in `.github/rulesets/main.json`.
- **M127** (2026-12-07T18:40Z): the README's opening line and a link to the Glama listing (the link waits for the listing, 2026-12-08).
- **M128** (2026-12-07T23:21Z): the merge queue off until the launch.
- **M129** (2026-12-08T00:40Z): "you have my acceptance", the package carried to its end while he is away.
- **D191** (items 1 to 10): the scope and order, each dependency update on its own, the advisories check and `osv-scanner.toml`'s policy, keyless signed tags, the provenance on the release, and how anyone checks a release.

## What was built

| Part | Where | What it does |
|---|---|---|
| The advisories check | `tools/advisories/` (`cli.ts`, `policy.ts`, `osv-scanner.json`), `tools/check/jobs.ts`, `tools/check/matrix.ts`, `osv-scanner.toml` | `pnpm check --job advisories`, a static leg: OSV-Scanner 2.7.1 (pinned by SHA-256 per platform) over every lockfile; each advisory fixed or explained, one entry each with a reason and a review date at most 183 days away; stale, expired, duplicate or package-wide explanations fail it |
| Signed release tags | `packages/bundle/scripts/release-tag.ts`, `packages/bundle/gitsign.json`, `.github/workflows/release.yml` (`publish`, `tag`), `release-build.yml` | gitsign 0.18.0 signs `v<version>` keylessly as `release.yml` on `main`, verifies it (`git verify-tag`, `gitsign verify-tag` with the identity) and pushes it before the draft is published on it; a later job verifies it from a fresh clone; every rehearsal downloads the pinned gitsign |
| The provenance asset | `packages/bundle/scripts/provenance.ts`, `github-release.ts` (`draft`, `publish`, `provenance`, `state` by the API) | The archives' SLSA attestation as `mostra-<version>.intoto.jsonl` on the release, checked to attest exactly `SHA256SUMS`'s archives and verified offline with `gh attestation verify --bundle --cert-identity` (exactly `release.yml` on `main`) before publishing |
| Verifying a release | `SECURITY.md`, the release notes' footer (`notes.ts`) | How anyone verifies a tag, a bundle and an npm package |
| Dependency updates | Renovate's #241, #121, #145 and #146 (rebased on main, with the runtime's changeset); #122 carried on as #348 (on today's main, Biome left for #349, Playwright held at 1.64.1 for #353), #179 as #344 (the bundles' Node.js 24.22.3 pins, RT-01's seed re-anchored) and #180 as #345 (typify and schemars held at 0.8, #343); #338 (DOMPurify, fast-uri, launch-editor, Zod overrides; Excalidraw's Sass removed from the workspace and from the kit's on-demand installs); #340 (rustix, webpki-root-certs); #347 (tar 8, the SDK's extractor ported); #352 (`cross-spawn` 7.1.1, which also fixes GHSA-w3gc-668g-rf8f, published 2026-12-04 against 7.1.0) | Each merged on its own with `ci:full` |
| Renovate | `renovate.json` | typify and schemars in a group of their own; Biome in one of its own (#349) |
| Scorecard's Pinned-Dependencies | `tools/deploy/test/caddy/Dockerfile`; `tools/plugins/harnesses/` (`package.json`, `package-lock.json`), `.github/workflows/harness-plugins.yml` | Caddy's images by digest; the harness check's four CLIs and its loopback registry installed with `npm ci` from a lockfile, and its registry record read from a file rather than piped into a program |
| The npm smoke tests' failure message | `packages/bundle/scripts/npm-smoke.sh`, `npm-old-node.sh` | `tail -n 20`: Git for Windows' tail refused the obsolete `tail -20` with two files, and #145's Windows arm64 leg lost the install's error |
| One pinned download | `packages/bundle/scripts/pinned-download.ts` | Node.js for the bundles, gitsign and OSV-Scanner fetched alike: retried with the body, time-limited, checked before written (the review of #334) |
| The advisories check every day | `.github/workflows/advisories.yml`, `tools/advisories/explained.ts` | The check on `main` daily, since CI's nightly may skip for days; dependency review allows exactly the GHSA IDs the policy reads |
| Dossier and playbooks | D191, M122; REPO_STANDARDS §2, §6, §9, §10; VERIFIED_FACTS (MT-10); `docs/agents/handle-an-advisory.md` (new), `release.md`; `packages/bundle/AGENTS.md` | |

## Issues filed

- #342: two browser-suite timing failures on #121 (IN-03 on Linux WebKit, AC-08 on macOS Chromium), in code MT-10 doesn't touch.
- #343: `mostra-host-codegen` to typify 0.10 and schemars 0.9, after the release.
- #220: another occurrence on #145.
- #349: Biome 2.6's new formatters and lint rules, decided one by one, after the first release.
- #346: the OpenSSF Best Practices badge (Scorecard's CII-Best-Practices), after the first release.
- #350: the release smoke test's daemon didn't start within 30 s after the bundle was moved (Windows x64, #146).
- #353: Playwright 1.65.1's Firefox crashed the review suite and its WebKit failed the hosted pages' navigations on every platform (#348); Playwright, `@playwright/test` and `playwright-core` stay at 1.64.1 until it is understood.
- #354: `mostra dev`'s restarted live producer didn't reach the page in time once (Windows arm64, #345).
- #355, #358, #366: the macOS WebKit demos spec, the dashboard screenshot's first live value, and AJ-57's storage-bound case reset once on macOS; #342, #95 and #281 gained occurrences.
- #360: minimatch 11.0.10 once 7 days old; done in #370.
- #365: every macOS browser leg in two parts, since WebKit and Firefox took up to 36 of their jobs' 35 minutes with MT-08's isolation suites.
- #368: serde_json 1.0.157 for RUSTSEC-2026-0649 and RUSTSEC-2026-0650, published on 2026-12-07 (merged; in 0.24.0).
- #369: the publish job's release listing passed Node.js's 1 MiB output limit and stopped 0.24.0 before anything was published; fixed, and 0.24.0 finished from its draft (below).
- #371 (AJ-47's two lows) and #372 (a keyed action's first press), which MT-08 kept private until the release; the sixth draft, GHSA-2hq5-7v2g-pmp4, closed in favour of #372.
- #375: the release plan read npm through its CDN's copy, so a push to `main` minutes after 0.24.1 (#365's merge) planned to finish a whole release and failed closed at the dry run (run 47994412140, nothing published); the plan now reads the registry itself with a cache-busting query and fails when it can't. CodeQL's `js/incomplete-sanitization` on it fixed (`replaceAll`); its `js/file-access-to-http` (a fixed host, names from the committed changeset config) dismissed as a false positive with that reason.
- #376: MT-09's authoring-wait case ("asks once and waits once") failed once on a loaded Linux runner (on #370), for the next package touching that code.
- A private draft advisory, GHSA-86mp-3wc8-hr7j (low): on WebKit, under load, one key typed into the hosted shell's report can still reach a page stealing focus (MT-08's AJ-49 case fails about one run in three there; reproduced locally 1 of 12 under CPU load). GHSA-fqr2-hqcj-8hhh's public text says the shell "takes the keyboard back at once", which holds.

**GHSA-w3gc-668g-rf8f and Mostra's own `cmd.exe` path.** The advisory (cross-spawn's batch-file detection bypassed by a command that isn't a plain program name) was checked against `packages/runtime/src/platform/tools.ts`'s `programCommand`, which runs a demo's build script through `cmd.exe`: it decides by the file it resolved itself, with the child's own `PATHEXT`, so a quoted command or one with a space resolves to nothing and is refused, and the build line is the artifact author's own (D05). Nothing to change.

## The candidate releases, 0.24.0 and 0.24.1, and MT-08's advisories

- **Released** from #367 (the version pull request, `3cfeae3f`), finished by #369 (`4a2e5ffc`): [release run 47955928032](https://github.com/mostra-dev/mostra/actions/runs/47955928032), green in every job, published 2026-12-08T01:15:49Z. The first run (47943781230) stopped at its draft step before anything was published (#369), and the next push to `main` finished it as `docs/agents/release.md` says for a draft: the bundles rebuilt from the new commit replaced the draft's.
- The GitHub release [`v0.24.0`](https://github.com/mostra-dev/mostra/releases/tag/v0.24.0): immutable, 14 assets (six bundles, their records, `SHA256SUMS`, `mostra-0.24.0.intoto.jsonl`), on the annotated tag signed by `release.yml` on `main` (Evidence). npm: the 15 packages of the group at 0.24.0 with provenance; crates.io: `mostra-host` 0.24.0; the plugin's repository tagged `v0.24.0`; `docs.mostradev.com` serves 0.24.0 (`cli.md` as `text/markdown`, `gallery.json` names 0.24.0); the server image pushed and attested.
- **MT-08's five advisories published** (2026-12-08T01:22Z), each confirmed to name 0.24.0 as its patched version and with its internal record removed first: [GHSA-qw9w-vphm-j6mh](https://github.com/mostra-dev/mostra/security/advisories/GHSA-qw9w-vphm-j6mh) (critical), [GHSA-89cc-wqg4-rr6q](https://github.com/mostra-dev/mostra/security/advisories/GHSA-89cc-wqg4-rr6q), [GHSA-fqr2-hqcj-8hhh](https://github.com/mostra-dev/mostra/security/advisories/GHSA-fqr2-hqcj-8hhh), [GHSA-3w94-v9xg-3fp3](https://github.com/mostra-dev/mostra/security/advisories/GHSA-3w94-v9xg-3fp3), [GHSA-wgr5-3488-7gc3](https://github.com/mostra-dev/mostra/security/advisories/GHSA-wgr5-3488-7gc3). The internal records are kept outside the repository with the session's scratch files. What MT-08 kept private is filed: #371, #372 (Issues filed). mostra-cloud#62 is commented with the release and labelled `mostra-ready`.
- **0.24.1** carries MT-09's parts 3 and 4 (#357, #361): the version pull request #373 (`05a65e4f`), [release run 47990977553](https://github.com/mostra-dev/mostra/actions/runs/47990977553), green in every job. Checked from outside as 0.24.0 was: the annotated tag `v0.24.1` verifies with `gitsign verify-tag` and the identity (`Validated Certificate claims: true`), the immutable release holds 14 assets, `linux-x64` checks against `SHA256SUMS` and verifies offline against `mostra-0.24.1.intoto.jsonl` with `--cert-identity`, and npm's `latest`, crates.io's `mostra-host`, the plugin's tag and the docs' `gallery.json` all name 0.24.1. #373 merged with `main` ahead of its tested tree by MT-09's closeout (#374), two Markdown files the version change doesn't touch.
- **Merges while the queue is off:** each pull request merged only once its own green run included the `main` it merged into, but two: #373 (above) and #365, which GitHub's auto-merge (enabled while the queue was on) merged at 05:27Z with `main` ahead by #373 and #374, which touch none of its files; auto-merge was then turned off on MT-10's pull requests, and each since merged by hand after that check.
- **The merge queue is off on `main` until the launch** (M128, below): only that rule; required `ci-ok`, code scanning, pull requests, review threads and the protection against force-pushes and deletion stay. The committed `.github/rulesets/main.json` keeps the queue, so `node tools/github/settings.ts apply` restores it.

## Scorecard

**7.5 of 10 on `4a2e5ffc`** (the published run, 2026-12-08T00:41Z, Scorecard 5.7.0), from 6.2 on 2026-12-04. Re-run with the Scorecard CLI 5.7.0 on the branch (`scorecard --repo=github.com/mostra-dev/mostra --commit=<sha> --checks=<check> --show-details`); the published run follows each push to `main` (`scorecard.yml`), and its report is at https://scorecard.dev/viewer/?uri=github.com/mostra-dev/mostra.

| Check | Before (2026-12-04, 5.6.0) | After | Reason, or the issue that closes it |
|---|---|---|---|
| Pinned-Dependencies | 9 | 10 on `e14bd8f7` (5.7.0) | Fixed: the harness check's tools by lockfile, its registry record from a file |
| Signed-Releases | 0 | 10 (5.7.0, 2026-12-08, after 0.24.0) | Fixed: "provenance for release artifact: mostra-0.24.0.intoto.jsonl", and the last five releases immutable |
| Vulnerabilities | 0 (50) | 8 (5.7.0, 2026-12-08: 2 counted) | Accepted: the two it counts are minimatch's GHSA-g3hv-75wg-m249 and GHSA-c859-jr93-m5j4 in `tools/plugins/harnesses/package-lock.json` (Verdaccio's 10.2.6), explained in the root `osv-scanner.toml`, which OSV-Scanner applies only to lockfiles beside it when no `--config` is given, as Scorecard runs it. Taking minimatch 11 there was tried and breaks Verdaccio 6.11.1 (`minimatch.makeRe is not a function`), so it stays until Verdaccio moves; the same IDs in the root lockfile, and every other explanation, Scorecard honours |
| Code-Review | 0 | 0 | Accepted: one maintainer merges pull requests, and GitHub doesn't let an author approve their own pull request; every change is reviewed by CI, CodeQL and the package's model reviews (D80) |
| Branch-Protection | 3 | 4 (5.7.0) | Accepted: what is missing is required approvals, code owners' review and approval of the last push, which one maintainer can't give; `main` is otherwise protected by its ruleset and merge queue (D79) |
| Contributors | 3 | 3 | Accepted: contributors from one organization so far |
| Maintained | 0 | 0 | Accepted: the repository is younger than 90 days, which Scorecard scores 0 whatever the activity; it clears itself |
| CII-Best-Practices | 0 | 0 | #346, after the first release |

## Evidence

MT-10 owns no requirement (D152): one row per item of its scope, each checked through the real interface (the advisories check as `pnpm check` and CI run it, the release scripts on a scratch repository with a bare `origin`, real releases' archives and attestations, OSV's API, GitHub's dependency review and merge queue), with seeded violations (`node packages/runtime/scripts/prove-seeds.ts --only MT-10`: all 13 red when planted and green when restored, 2026-12-06). Its checks extend EN-05 (the release pipeline) and EN-06 (the supply-chain gates).

| Item | State | Check | Command | Result |
|---|---|---|---|---|
| Renovate's updates, the hono advisories first | verified | Each as its own pull request with `ci:full`, through the merge queue, which ran every affected job on every leg: #241, #121, #145 (`@hono/node-server`), #146 (hono, with the v1 MCP SDK's Hono overridden), #344 (#179), #345 (#180), #348 (#122, Playwright held for #353) | `gh pr checks <n>`; the merge queue's runs | all merged, 2026-12-05 to 2026-12-06; the queue's failures on the way were each a filed flake (#95, #281, #342, #355, #358), re-run green |
| The advisories Renovate doesn't open | verified | #338 (DOMPurify, fast-uri, launch-editor, Zod; Sass removed), #340 (rustix, webpki-root-certs), #347 (tar 8, the SDK's extractor ported; a real 0.23.0 archive extracted whole), #352 (cross-spawn 7.1.2, which also fixes GHSA-w3gc-668g-rf8f, published 2026-12-04) | as above | all merged |
| Every remaining advisory explained, OSV-Scanner in CI | validated | `pnpm check --job advisories` red on an advisory neither fixed nor explained, green once explained by ID or alias, red on a run-out or stale explanation, never runs other bytes than its pin; the policy's negative rules; dependency review allows exactly the IDs the policy reads; daily on `main` (`advisories.yml`) | `vitest run test/advisories.test.ts` in `tools`; seeds `advisories:` and `pinned download:` | 10 of 10; 8 seeds red, then green. On `main` with #334 (2026-12-06): 6 advisories known, every one fixed or explained (4 explanations; minimatch's GHSA-3924-r96c-gp9w until its fix is 7 days old on 2026-12-07) |
| Signed release tags (gitsign, keyless) | validated | `release-tag.ts` signs an annotated tag at the release's commit, verifies it with `git verify-tag` and `gitsign verify-tag` (identity and issuer) and pushes it; verifies a re-run's tag; refuses a lightweight tag, another identity, a forged signature, and a tag at another commit before anything is attested or drafted; against a stand-in gitsign. The real gitsign verified gitsign's own signed tag and refused another identity | `vitest run test/release-tag.test.ts` in `tools`; seeds `signed tag:` | 5 of 5; 3 seeds red, then green. **External, the candidate 0.24.0** (release run 47955928032, 2026-12-08): the publish job signed `v0.24.0` at `4a2e5ffc` through Fulcio and Rekor, verified it and pushed it before publishing; the later `tag (verify-tag)` job verified it from a fresh clone ("an annotated tag signed by …/release.yml@refs/heads/main …, in Rekor"); from a fresh clone here, `gitsign verify-tag` with the identity reports `Validated Certificate claims: true` and exits 0, with `ci.yml@refs/heads/main` exits 1, and `git verify-tag` (gitsign as the x509 program) validates the signature and the Rekor entry |
| The provenance on the release (`*.intoto.jsonl`) | validated | `provenance.ts` writes the attestation of exactly `SHA256SUMS`'s archives as one JSON line and refuses other digests, other archives, a statement that isn't SLSA provenance and one with no signature; 0.23.0's real `linux-arm64` archive verifies offline against it with `--cert-identity` (`release.yml` on `main`) and is refused for another workflow or ref | `vitest run test/provenance.test.ts` in `tools`; `gh attestation verify … --bundle mostra-0.23.0.intoto.jsonl --cert-identity …`; seeds `provenance:` | 3 of 3; 2 seeds red, then green; the real archive passes, others exit 1. **External, 0.24.0:** the release carries 14 assets, `mostra-0.24.0.intoto.jsonl` among them, published and immutable; `darwin-arm64` checks against `SHA256SUMS` and verifies against the asset offline and against GitHub online with `--cert-identity` (exit 0), and is refused for `ci.yml` (exit 1) |
| `SECURITY.md`'s section on verifying a release | validated | Each command run as written: `gitsign verify-tag` with the identity (gitsign's own tag), `gh attestation verify` with `--cert-identity` online and offline (0.23.0), `npm audit signatures` and `npm view @mostra/cli dist.attestations` | by hand, 2026-12-04, 2026-12-05 and on 0.24.0 (2026-12-08) | as written: on 0.24.0 the tag, the bundle (online and offline) and npm (`npm audit signatures` in a fresh project with `@mostra/cli`, `@mostra/react` and `create-mostra` 0.24.0: 17 verified registry signatures, 16 verified attestations; `npm view @mostra/cli@0.24.0 dist.attestations` names SLSA provenance v1) |
| OpenSSF Scorecard re-run and read | validated | Scorecard 5.7.0 on the branch; each check below 10 with a reason or an issue (§Scorecard) | `scorecard --repo=github.com/mostra-dev/mostra --commit=<sha>` | 6.2 to 7.5: Pinned-Dependencies 9 to 10, Signed-Releases 0 to 10, Vulnerabilities 0 to 8 (two explained advisories in a lockfile Scorecard reads without the root config) |
| The README | validated | Every command and sample from a test in CI: the "`await` a human" section run as written by `tests/e2e/specs/readme.spec.ts` (a real daemon and `mostra-runtime server`, `npm create mostra`, `verify`, `publish`, `login` by the device page, `share --cloud --respondent`, three people answering in the browser, `wait --until submitted:all`, `results` holding the sample); every `mostra …` line parsed by the CLI's own parser; the install commands rows of the plugin's install table; every relative link and anchor present; every docs address a page of the site's build. Seeded red: the publish line dropped, the per-viewer policy dropped, a key added to the results sample | `MOSTRA_E2E_BROWSER=chromium playwright test specs/readme.spec.ts` in `tests/e2e`; `vitest run test/unit/readme.test.ts` in `packages/cli`; `vitest run test/readme.test.ts` in `tools`; #377's CI (run 48014094254) | e2e green on every leg (Linux Chromium ran the README flow, 13 min leg); 3 seeds red, then green. The picture is the maintainer's clip (`docs/assets/readme-answer.webp`, animated WebP from his GIF, 880 px, 215 frames, 2.8 MB); the Glama link follows once the maintainer's listing answers (it was 404 on 2026-12-08) |
| The release notes | plausible | Written after MT-08 and MT-09 merged, from their changesets, for someone meeting Mostra for the first time: what it is, how to try it, what's in it, what changed for earlier users (shared state, active time, the advisories with their links, the operators' requests), and the signed releases | `temp/mt10/release-notes-1.0.md` (outside the repository, M122) | waits for 1.0, when they become the GitHub release's notes; 0.24.0's and 0.24.1's notes are the changesets' (`notes.ts`) |
| MT-10's decision entry | validated | D191 items 1 to 10, M122, M123, M127 to M129 | `python3 tools/design/wp_specs.py --check`; the docs job | accepted with the package (pending) |

## Reviews (D80, D172 item 0)

### Part 1 (#334)

- **Claude Code's Ultrareview**, run by Mirza on `6f25228b`, posted on #334 on 2026-12-05: nine findings, two "normal" and seven nits. Each is fixed with a check that fails on the old code where one can, or answered:

| # | Finding | What was done | Check |
|---|---|---|---|
| 1 | SECURITY.md's `gh attestation verify` (and the release notes' footer) accepts an attestation from any workflow at any ref of the repository | SECURITY.md, the notes' footer, the publish job and the release playbook pass `--cert-identity` with `release.yml@refs/heads/main` exactly (`--signer-workflow` matches the path at any ref) | 0.23.0's archive: passes online and offline; the same workflow at another ref, and `ci.yml` on `main`, exit 1 (VERIFIED_FACTS, MT-10) |
| 2 | The OSV cases' fixed `effectiveUntil` (2027-03-01) turns them red from 2027-03-02, since OSV-Scanner judges it by the real clock | The cases date their explanations from the real day (90 days on; the run-out case one day past) | `tools/test/advisories.test.ts`, 10 of 10 |
| 3 | With the signed tag pushed and the release unpublished, a later push to `main` attests again and replaces the draft's assets before `sign` refuses | `release-tag.ts check --target` runs before anything is attested or drafted; `draft` refuses a tag at another commit before replacing anything | `tools/test/release-tag.test.ts` "checks before anything is made" (a free tag and one at this commit pass, one elsewhere fails naming it) |
| 4 | The `sed` behind dependency review's `allow-ghsas` accepts fewer forms than the policy | `tools/advisories/explained.ts` prints the list with the policy's own parser (`explainedGhsas`), nothing when the file breaks the policy | `advisories.test.ts` "the advisories dependency review allows" (the tight form with a comment is listed; the old `sed` lists only the first of the two) |
| 5 | The pinned downloads retry only the headers: a body cut off throws out of the loop; no time limit | One helper, `packages/bundle/scripts/pinned-download.ts`: one try covers the answer and its body, with a time limit | `tools/test/pinned-download.test.ts` "fetches again a body cut off part-way" (red on the old shape, green on the fix) |
| 6 | The advisories job counts on CI's nightly, which skips for up to 5½ days while `main` doesn't move | `advisories.yml` runs the check on `main` every day | the workflow (rehearsed by hand once #334 is on `main`) |
| 7 | `publish()` calls `draft()` again, uploading the 14 assets twice | `publish` checks the draft's assets and uploads nothing | the candidate release's run |
| 8 | Three copies of the pinned download, already diverging | The same helper for Node.js (`build.ts`), gitsign and OSV-Scanner (its command line, since the tools' TypeScript project can't import the bundle's) | `pinned-download.test.ts`: a 503 is retried, a 404 isn't, other bytes write nothing; the advisories and release-tag suites pass through it |
| 9 | Comments and `verify()` still assume a tag exists only once the release is published | Comments corrected; `verify` judges publication by the release alone | inspection; the candidate release's run |

- **Copilot** reviewed nothing on #334: its quota is used up, as on earlier packages.
- **CodeQL** flagged "file data in outbound network request" at `release-tag.ts` and `tools/advisories/cli.ts` (the pinned version from a committed JSON file in a URL to a fixed host): the same false positive WP-11 dismissed for the bundle's Node.js download; both now go through `pinned-download.ts`.

## Commits and publication

- **Range:** `8d9ebcd8..6bf0d43c` on `main`: part 1 (#334, `0bc1c072`), the dependency pull requests (#241, #121, #338, #340, #145, #347, #345, #146, #344, #348, #352, #368, #370), the release scripts' fixes (#369, #375), the macOS legs in parts (#365), the version pull requests (#367 for 0.24.0, #373 for 0.24.1) and part 2 (#377, `6bf0d43c`). This closeout lands through its own pull request.
- **Published:** [`v0.24.0`](https://github.com/mostra-dev/mostra/releases/tag/v0.24.0) and [`v0.24.1`](https://github.com/mostra-dev/mostra/releases/tag/v0.24.1), each on a signed annotated tag with its provenance asset; npm, crates.io, the plugin's repository and `docs.mostradev.com` at 0.24.1; MT-08's five advisories (above). Part 2's merge published nothing new (release run 48054142310: `none`, released in full).
- **The 1.0 release notes** wait outside the repository, in this checkout's `temp/mt10/release-notes-1.0.md`, for 1.0 (M122).
- **Remaining dirty paths:** none in the repository. Outside it: scratch files, the advisories' internal records and the candidates' downloads in the session's scratch folder.

## Untested boundaries

- **A tag signed under the merge queue:** both candidates were released while the queue was off (M128); nothing in the signing depends on it.
- **Glama:** the README's link to the listing waits for the listing (a one-line follow-up); `glama.json` is in place for claiming it.
- **AJ-49 on WebKit:** the private draft GHSA-86mp-3wc8-hr7j (Issues filed) stays open for the package that next touches the shell's chrome.
- **Scorecard's Vulnerabilities (8):** the harness lockfile's minimatch, explained in the root `osv-scanner.toml` but not read there by Scorecard; it clears when Verdaccio takes minimatch 11.

## Open issues and the next unit

- **#378:** turn the merge queue back on after the launch (`node tools/github/settings.ts apply`).
- After the first release: #343 (the code generator's typify and schemars), #346 (the Best Practices badge), #349 (Biome 2.6), #353 (Playwright 1.65), #371 and #372 (MT-08's held-back findings); flakes #342, #350, #354, #355, #358, #366 and #376 for the packages that touch their code.
- **Next:** WP-25 (first-party plugins, without the Remotion and GSAP adapters), then the phase closeout (D184); 1.0 with its release notes when the maintainer calls it (M122).

