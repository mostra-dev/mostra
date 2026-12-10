# MT-11 progress: Mostra 1.0.1

**Status:** Done. Accepted by Mirza (M136, 2026-12-09T19:17Z: "you have my acceptance") after his
Claude Opus review, whose five findings were then fixed; merged as `761ae9ea` (#389), released as
Mostra 1.0.1 from the version pull request #396 (`4f9946d7`), and checked from outside. A
maintenance unit (D152, D193) from the `main` that includes 1.0.0 (D192)
([specification](../design/work-packages/MT-11.md)). It owns no requirement of its own: its evidence
table has one row per item of its scope, and the checks it adds extend their owners' rows (EN-05,
the release pipeline; AX-10's registry entry, WP-26). Its scope was the GitHub milestone `MT-11`
(#383, and #390, found and fixed here) and the specification's items.

## Baseline

| | |
|---|---|
| Branch | `mt/11-release-1.0.1`, created from `origin/main` |
| Starting `HEAD` | `061f5e82` (`origin/main`, 2026-12-09: "docs(skill): Free hosted links last 30 days (14 without a view) (#385)") |
| `git status` | clean |
| Static jobs | `pnpm check --job format-lint --job types --job build --job boundaries --job api --job docs --job licenses --job advisories` on `061f5e82`, 2026-12-09, after `pnpm install --frozen-lockfile`: all eight green (format-lint 950 s, types, build and api 851 s, docs 822 s, boundaries 787 s, advisories 30 s, licenses 24 s; the checkout is on the external disk) |
| Full baseline | The pull request's own `ci:full` runs. `main`'s last nightly (run 48084098186, 2026-12-08, on `4be316f5`) was red on two checks #379 left, which 1.0.0's version pull request (#381) fixed; no nightly had run on `main` since. A full local `pnpm check` is load-bound on this Mac, as in WP-14 to MT-10 |
| Predecessors | 1.0.0 released (D192, [PROGRESS-MT-10](PROGRESS-MT-10.md) on `origin/main`); no `RECOVERY-MT-11-*.md` |
| Beside it | MT-08 and MT-09 sessions, each on its own checkout |
| Local toolchain | Node 24.22.3 (`.node-version`, through fnm), pnpm 12.22.0, macOS arm64; the checkout on the external disk `Active` |

**What 1.0.0 did, from outside** (external, 2026-12-09, a fresh `HOME` on the system disk, time
zone `Europe/Istanbul`): `npx -y @mostra/cli@1.0.0 telemetry status --json` downloaded the runtime
and answered `{"enabled":false,"reason":"no-collector","askFirst":false,"queued":0,…}`: the release
was built with an empty endpoint (#383).

## Decisions

- **M135** (2026-12-09T17:55Z), Mirza's answers to the session's questions (the session called it
  M134 until #393 took that number on `main` for MT-12):
  1. The release note as `docs/releases/1.0.1.md` (which `notes.ts` puts first) in his wording: the
     regions as the docs and the privacy page name them ("the EU, the EEA, the UK, Switzerland and
     nearby countries"), embedded use named and listed (`mostra mcp` without `--embedded` does send
     `mcp.session`), and that earlier releases sent nothing; one patch changeset on `@mostra/cli`.
  2. The release plan fails when the variable is empty, naming `MOSTRA_RELEASE_TELEMETRY_ENDPOINT`,
     only in runs that publish (pull requests and local builds without it still pass), with a
     workflow test.
  3. One model review, Claude Opus 5.5 (D172 item 0), which he runs, not a multi-agent one;
     Copilot's quota is no blocker.
  4. The CI proposal starts from #385's real cause: `cargo deny`'s advisories (the yanked serde
     1.0.229), fixed by #387, not the tool install.
- **M136** (2026-12-09T19:17Z): "The review is posted, and you have my acceptance", with the
  review's findings to assess and address and everything else (merge, release, closeout) to carry
  out.
- **D193 items 5 and 6** record the release's refusal of a missing endpoint and the notes, review
  and proposal (M135, M136).
- **Inside the unit:**
  - The check judges the variable by the CLI's own rule (`endpointOf`) and requires `https:` and the
    exact address the CLI will use: the CLI would take anything else as no collector, or send
    elsewhere than the variable says. It never prints the value, so credentials put there can't
    reach the log. A run that publishes only the plugin checks it too, since the plugin's README
    discloses it (the review's finding 1).
  - `server.json`'s icon is derived, not typed twice: the registry check names the plugin's own icon
    (`PLUGIN.icon`) at the address its repository serves (`assets/icon.png` on `main`), with the
    PNG's real size, so the entry and the plugin can't drift (the rule it already keeps for the
    remote MCP server).
  - `versions.ts sync` changes only `server.json`'s version strings and keeps the formatter's layout;
    a whole rewrite, when that edit would reach anything else, goes through the repository's Biome.
    It rewrote the whole file before, which with the icon's one-line `sizes` array would have failed
    `format-lint` on the version pull request (and 1.0.1's sync kept the icon and the layout).
  - The `starved` job reads GitHub's lists in smaller pages when a page of 100 keeps answering 5xx
    (#390): it blocked #389's `ci-ok` twice, after re-runs had made the run heavy.
  - New advisories during the release (css-what 7.0.0, published 2026-12-10, reached only by the
    docs site's build) were explained under D191's policy in their own pull request (#397), not
    fixed across a major.

## What was built

| Part | Where | What it does |
|---|---|---|
| The release's telemetry endpoint | `.github/workflows/release.yml` (plan job: "A release carries the telemetry endpoint"), `tools/test/ci.test.ts` | A run that publishes the packages or the plugin stops at the plan, before anything builds, unless the endpoint every build takes is an `https:` address the CLI (`endpointOf`) sends to as written; the error names `MOSTRA_RELEASE_TELEMETRY_ENDPOINT` and never the value; the test runs the step's own script |
| The registry icon | `server.json`, `tools/registry/check.ts` (`registryIcon`), `tools/plugins/check.ts` (`pngSize` exported) | `icons`: `https://raw.githubusercontent.com/mostra-dev/mostra-plugin/main/assets/icon.png`, `image/png`, `512x512`; the docs job's registry check refuses an entry with no icon, another address, size or type, or a second icon, compares by value, and names an unreadable plugin icon as a problem |
| Version sync | `tools/release/versions.ts` (`setServerJsonVersion`, `formattedJson`) | Moves only the version strings; a whole rewrite goes through Biome |
| The Glama badge | `README.md` | Glama's 110 × 20 score badge ends the centred badge row, linking to the listing; the text link in "Where it runs" stays |
| The release note | `docs/releases/1.0.1.md`, `.changeset/mt11-telemetry-endpoint.md` | M135's two lines lead the GitHub release; the CLI's changelog carries the telemetry line |
| The starved job's lists | `tools/check/starved.ts` (`listAll`, `PAGE_SIZES`, `ServerError`), `tools/test/starved.test.ts` | Pages of 100, then 50, then 25 when GitHub keeps answering a page with 5xx (#390) |
| Advisories | `osv-scanner.toml` (#397) | css-what 7.0.0's three advisories explained: svgo's, for the docs site's own SVGs at build time; fixed only in css-what 8.1.0, outside svgo 4.1.0's and css-select 6's ranges; review 2027-03-10 |
| Playbook | `docs/agents/release.md`, `release-build.yml`'s input description | The endpoint is set and required; every release checks `telemetry status` from a clean home |
| Seeds | `packages/runtime/scripts/prove-seeds.ts` (`--only MT-11`) | Seven: the endpoint check (any value; plugin-only runs), the icon rule (no icon; key order), the sync (layout; whole rewrite), the starved job's page sizes |
| Dossier | D193 items 5 and 6, M135, M136; VERIFIED_FACTS (MT-11); the dossier README's next unit | |

## Evidence

MT-11 owns no requirement (D152): one row per item of its scope, each checked through the real
interface (the release workflow's own step script and its real run, the registry check as the docs
job runs it, the published packages from npm on a clean home), with seeded violations
(`node packages/runtime/scripts/prove-seeds.ts --only MT-11`: all 7 red when planted and green when
restored, 2026-12-09). Its checks extend EN-05 (the release pipeline) and AX-10's registry entry
(WP-26).

| Item | State | Check | Command | Result |
|---|---|---|---|---|
| Release builds carry the telemetry endpoint (#383) | verified | **External:** the published 1.0.1 from npm on a clean `HOME` (system disk): on with the endpoint; off for `DO_NOT_TRACK=1` and `MOSTRA_TELEMETRY=0`; asking first in an ask-first zone; on in this machine's own zone. Before the release, the path traced (`vars.MOSTRA_RELEASE_TELEMETRY_ENDPOINT` → the plan → `release-build.yml`'s bundle and package builds, Turbo hashing the variable → tsdown's `define`) and the CLI built that way checked the same; the plugin built and checked as `plugin-build` runs it | `TZ=America/New_York npx -y @mostra/cli@1.0.1 telemetry status --json`, then with `DO_NOT_TRACK=1`, `MOSTRA_TELEMETRY=0`, `TZ=Europe/Berlin`, and no `TZ` (fresh `MOSTRA_CONFIG_DIR` each), 2026-12-10 | `{"enabled":true,"reason":"default","askFirst":false,"endpoint":"https://telemetry.mostradev.com/v1/events",…}`; `do-not-track`; `variable`; `"askFirst":true`, off; on. Text: "Telemetry is on by default here. Turn it off: mostra telemetry off" |
| Embedded use still sends nothing (D119, D148) | verified | **External:** the published `mostra mcp --embedded`, as harness plugins start it, with `MOSTRA_TELEMETRY=1` and a loopback fake collector as `MOSTRA_TELEMETRY_ENDPOINT`, initialized by a client (`claude-code`) and listing its tools; the same without `--embedded` as the control | `node embedded-check.mjs <home>` (the session's scratch script: `npx -y @mostra/cli@1.0.1 mcp [--embedded]` over stdio), 2026-12-10 | embedded: 0 requests, no install ID or queue written; without `--embedded`: one request carrying `cli.first_run`, `mcp.session`, `cli.command` |
| The release refuses a missing endpoint (D193 item 5) | verified | The plan job's step, run as the release runs it: passes for the endpoint; refuses none, empty, `none`, `https://`, `http:`, loopback `http:`, credentials (and never prints them), a space, leading whitespace, an upper-case scheme and host; runs after the plan, on the value the builds take, when the run publishes the packages or the plugin. **The real release:** run 48459334036's plan printed "The telemetry endpoint of this release: https://telemetry.mostradev.com/v1/events" | `vitest run test/ci.test.ts -t "refuses to publish a release without the telemetry endpoint"` in `tools`; seeds `release:` | 1 of 1; both seeds red, then green; the release run green in all 27 jobs |
| `server.json` names Mostra's icon (D193 item 2) | verified | The registry check on the committed file (valid against the vendored `2025-12-11` schema, the published one's twin): the plugin's icon, at its served address, with its size; refused with no icon, another address, size or type, two icons, a size the schema refuses; a reordered icon accepted; an unreadable plugin icon named. 1.0.1's `versions.ts sync` kept the icon and the layout, and the version pull request's docs job passed the check at 1.0.1. **External:** the icon's address answers 200 `image/png`, 512 × 512, the bytes of `tools/plugins/assets/icon.png` | `node tools/registry/check.ts`; `vitest run test/registry.test.ts test/versions.test.ts` in `tools`; seeds `registry:`; `curl` | ✓; 15 of 15; four seeds red, then green; #396's `server.json` diff is the two version strings. Publishing the entry to the MCP Registry is the maintainer's, after the release (MT-11's specification) |
| The Glama badge (D193 item 4) | verified | The last badge of the README's centred row on `main`, Glama's score badge linking to the listing, the text link kept; **external:** both addresses answer | `curl -sSL -A Mozilla/5.0 -w '%{http_code} %{content_type}'` on the listing and `…/badges/score.svg` | 200 `text/html`; 200 `image/svg+xml`, 110 × 20 like the row's 20 px badges (a 504 and a TLS error once at 16:37Z on 2026-12-09, transient) |
| The release note (D193 items 3 and 6) | verified | **External:** the GitHub release `v1.0.1` opens with M135's two lines (`docs/releases/1.0.1.md`), then each package's changelog; the CLI's changelog carries the changeset's line; the version pull request's rehearsal made the same `notes.md` | `gh release view v1.0.1`; the `release-packages` artifact of run 48448213868 | as written |
| Mostra 1.0.1 published (EN-05) | verified | **External** (docs/agents/release.md step 7): the release immutable and latest with 14 assets; `darwin-arm64` checks against `SHA256SUMS` and verifies offline against `mostra-1.0.1.intoto.jsonl` with `--cert-identity` (`release.yml` on `main`); `v1.0.1` an annotated tag that `gitsign verify-tag` with the identity validates from a fresh clone; npm `@mostra/cli@1.0.1` with SLSA provenance and `mcpName`; `npm audit signatures` in a fresh project; crates.io `mostra-host` 1.0.1; the plugin's tag; the docs at 1.0.1; `npm create mostra@1.0.1`, `verify` and `publish` on a clean home | `gh release view`; `shasum -a 256 -c SHA256SUMS --ignore-missing`; `gh attestation verify … --bundle …`; `gitsign verify-tag v1.0.1 --certificate-identity … --certificate-oidc-issuer …`; `npm view @mostra/cli@1.0.1`; `npm audit signatures`; crates.io's API; `git ls-remote …/mostra-plugin v1.0.1`; `curl …/gallery.json`, `curl -sI …/cli.md` | immutable, 14 assets; OK; exit 0; `Validated Certificate claims: true`; `https://slsa.dev/provenance/v1`, `com.mostradev/mostra`; 12 verified registry signatures, 11 verified attestations; 1.0.1; `0856efd4`; `"version":"1.0.1"`, `text/markdown`; verify `pass`, published `ver_RPV3617HWAE44RPGBCMBS8RF0N` |
| The starved job's lists (#390) | validated | `listAll` reads a list in pages of 100, then 50, then 25 when GitHub keeps answering a page with 5xx; fails as before when every size fails or on anything else | `vitest run test/starved.test.ts` in `tools`; seed `ci:` | 18 of 18; the seed (pages of 100 only) red, then green. #389's `ci-ok` passed on `3fcd173d` through the retried starved leg |
| The CI proposal (after the release) | validated | Written from the plan's real output and #385's job log: a references-only change plans 8 packages and about 45 machines because `RUN_BY` maps `skills/mostra/references/` to the runtime; #385's red was `cargo deny`'s yank check, the tools pinned and installed in about 1 s | `node` over `affectedPackages` and `ciMatrix` (the session's probe), 2026-12-09; job 148240278329's log | §The CI proposal; nothing changed until the maintainer accepts it |
| Static gates and CI | verified | The branch's static jobs and the tools' suite locally; #389's `ci:full` run (87 jobs) on `3fcd173d`, its flakes re-run (below); #396's `ci:full` run on `f306e735`, its release rehearsal included | `pnpm check --job format-lint --job types --job build --job boundaries --job api --job docs --job licenses --job advisories`; `vitest run` in `tools`; runs 48411245804, 48431159571 and 48448213868 | green; 228 of 228 before the review's fixes; green after re-runs |

## Reviews (D80, D172 item 0)

- **Claude Opus 5.5**, through Claude Code's `/code-review`, run by Mirza on `9c096f1f` and posted on
  #389 (2026-12-09): five findings, two important and three nits. Each is fixed with a check that
  fails on the old code (seeds `--only MT-11`, red when planted, green when restored):

| # | Finding | What was done | Check |
|---|---|---|---|
| 1 | Important: a run that publishes only the plugin (npm done, `publish=false`, `plugin=true`) skips the check, and the plugin's README could say "no usage data" of a CLI that sends some | The check runs when the plan publishes the packages or the plugin | `ci.test.ts` asserts the condition beside `plugin-build`'s; seed `release: a run that publishes only the plugin…` |
| 2 | Important: the shell glob passes endpoints the CLI refuses (credentials) or reads differently (a stray space) | The step judges the value with the CLI's own `endpointOf` (`packages/cli/src/telemetry/decision.ts`, run by Node.js from the checkout), and requires `https:` and the very address the CLI will use, so a value the URL parser rewrites (`/v1 events` becomes `/v1%20events`, which the CLI *would* send to, a wrong path rather than none) is refused too; the value is never printed, so credentials can't reach the log | `ci.test.ts`: refused for none, empty, `none`, `https://`, `http:`, loopback `http:`, credentials (the token absent from the output), a space, leading whitespace, upper-case scheme and host; seed `release: a release is published without…` |
| 3 | Nit: the icon comparison depended on key order | `isDeepStrictEqual` | `registry.test.ts`: the icon with its keys reordered passes; seed `registry: … keys in another order…` |
| 4 | Nit: `sync`'s whole-file fallback wrote a layout `format-lint` refuses | The fallback is formatted by the repository's Biome (on stdin, with its configuration); written as given only when Biome can't run, which `format-lint` then reports | `versions.test.ts`: the fallback keeps `"sizes": ["512x512"]` on one line; seed `registry: sync's whole rewrite…` |
| 5 | Nit: a missing plugin icon crashed the check | The read is caught and named as a problem | `registry.test.ts`: the icon removed from the check's root gives "the plugin's icon, can't be read" |

- **Copilot:** no review ("insufficient remaining quota", as on earlier packages; not a blocker,
  M135).

## Issues filed and met

- **#390** (filed and fixed here): the `starved` job failed when GitHub answered a heavy run's page
  of 100 jobs with 502 every time.
- **#391** (filed): `signout.spec.ts`'s server lost its port to another process on Linux WebKit
  (EADDRINUSE on a port from `freePort()`, inside Linux's ephemeral range); for the next package
  that touches MT-06's spec.
- **#397** (merged): css-what's three advisories of 2026-12-10, explained.
- Occurrences added: **#197** (macOS `core`, then `extensions`, at the 10-minute deadline), **#275**
  (Windows arm64 Chromium's demos spec: all five demo builds failing with `Cannot find module
  '…\apps\vite\bin\vite.js'` in two of four runs, so no longer "once"), **#277** (the SDK's Windows
  bundle rename's EPERM on arm64), **#280** (the live burst's event-loop turns on Windows x64 and
  arm64), and #210's starved macOS legs, each retried by the `starved` job.

## The CI proposal

A proposal only (MT-11's specification); nothing changes until the maintainer accepts it.

**1. A Markdown change to the Skill's references runs nearly everything.** `tools/check/plan.ts`
maps `skills/mostra/references/` to `@mostra/cli` and `@mostra/runtime` (`RUN_BY`), and then adds
every package that depends on them. On a pull request, a change to `references/walkthrough.md` alone
(#379, #385) plans 8 packages and about 45 machines: 13 integration, 14 Windows and 9 e2e legs, plus
rust, conformance and examples. A change to `SKILL.md` alone runs about 40; `README.md`, one. Three
checks read the Skill's Markdown: the CLI's `skill.test.ts`, its contract test (`docs guide/…`),
and the reference code samples verified by the runtime's `verify.test.ts` (one test). The examples
job verifies the Skill's examples, and the docs job builds the plugin from the Skill. #379 left two
of these checks red, so they are needed; the other ~38 machines aren't.
- *A, run only the docs checks for Markdown under `skills/**/references/`:* about 1 machine. But it
  skips the three checks, so #379's breakage would have merged. Not recommended.
- *B, treat the Skill's Markdown as owned only by the CLI, and move the samples check into the
  examples job:*
  - `skills/mostra/**` affects `@mostra/cli` alone, not its dependents. This is like `OWN_ONLY` for
    `tools/design/` (#102): the bundle and e2e ship the CLI's code, which a Markdown change can't
    break.
  - The samples check moves from the runtime's integration suite to the `examples` job, which
    already runs `mostra verify` on the Skill's examples through the real CLI on Linux. The plan
    runs `examples` whenever `skills/mostra/**` changes.
  - A references-only change runs static, the CLI's unit tests, its `clients` group and the two
    examples shards: about 8 machines instead of about 45.
  - Trade-offs: the samples are verified on Linux only, as the examples are, and a runtime change
    still runs them. EN-07's plan seeds need new anchors. It is a small unit of work.
- *C, keep it:* correct, but each such change waits for macOS slots across about 45 machines.

Recommendation: **B**.

**2. The Rust job went red without a code change (#385).** The tool install worked:
`taiki-e/install-action` installed the pinned `cargo-nextest@0.9.146` and `cargo-deny@0.20.2` from
prebuilt binaries in about 1 s, so it needs neither a pin nor a retry. The failure was
`cargo deny --locked check` → `advisories FAILED`, because serde 1.0.229 in `Cargo.lock` had been
yanked (`deny.toml`: `yanked = "deny"`); #387 moved it. The job ran only because of item 1, since
the crate's tests spawn the runtime. cargo-deny's advisory and yank checks read crates.io and
RustSec as they are on the day, so any pull request that runs Rust can go red for a publisher's
action. D191 solved the same for OSV with its own `advisories` job (a lockfile change, every full
run, and daily on `main`).
- *A, move `cargo deny check advisories` (yanks included) into the `advisories` job; the rust job
  keeps `bans licenses sources`, which depend only on the commit:* a yank turns `main`'s daily check
  and any `Cargo.lock` pull request red, never an unrelated one. Trade-off: it is found within a
  day, and a yanked version still builds from `Cargo.lock` meanwhile.
- *B, a retry or a harder pin:* the failure is deterministic until `Cargo.lock` moves, so this
  doesn't help.
- *C, `yanked = "warn"`:* loses the signal.

Recommendation: **A**, together with item 1's B.

## Commits and publication

- **Range:** `061f5e82..4f9946d7` on `main`: #389 (`761ae9ea`, the unit: `8ff220b4..3fcd173d`, 11
  commits), #393 (MT-12's specification, another session's), #397 (`8a47fa75`, the css-what
  explanations), #396 (`4f9946d7`, `chore(release): Mostra 1.0.1`). This closeout lands through its
  own pull request.
- **Merges while the queue is off** (M128): each merged by hand once a green run covered the
  `main` it merged into, but #389, which merged with `main` ahead by #393 (MT-12's specification:
  `DECISIONS.md`, `WORK_PACKAGES.md`, `MT-12.md`, `tools/design/wp_specs.py`), none of whose files
  #389 touched. Marking #389 ready for review started a second full run that superseded the
  first's `ci-ok`; it was re-run at pull-request scope (green) rather than the same full run twice.
- **Published:** [`v1.0.1`](https://github.com/mostra-dev/mostra/releases/tag/v1.0.1) (release run
  48459334036, green in all 27 jobs, 2026-12-10): immutable, the latest, 14 assets, on a signed
  annotated tag; npm's 15 packages of the group at 1.0.1 with provenance; crates.io `mostra-host`
  1.0.1; the plugin's repository tagged `v1.0.1` (its README naming the endpoint); the server image
  `1.0.1`; `docs.mostradev.com` at 1.0.1. #383 and #390 closed with evidence.
- **Not done here, by design:** publishing `server.json` (with its icon) to the MCP Registry is the
  maintainer's, after the release (MT-11's specification).
- **Remaining dirty paths:** none in the repository. Outside it: the session's scratch files (the
  plan probe, the embedded check, the downloaded release assets) in its scratch folder.

## Untested boundaries

- **Sending to the real collector:** the checks read `telemetry status` from the published build and
  sent events only to a loopback fake; whether the collector stores them is the operating layer's
  (outside this repository). The plain `mcp` control proves the published build posts.
- **The ask-first question at a terminal:** read as `askFirst: true` through `--json`, not answered
  interactively on the published build (WP-10 tests it in process).
- **Windows and Linux from npm:** the published build's telemetry was checked on macOS; the
  release's own smoke tests ran on all six platforms (with `DO_NOT_TRACK=1`), and the endpoint is
  one value baked into every platform's build.
- **The MCP Registry showing the icon:** waits for the maintainer's republish.

## Deviations

- **Beyond the specification, accepted or required:** the release's endpoint check (M135, D193 item
  5); the registry check deriving the icon and the sync keeping the file's layout (both needed for
  the icon to survive a release); #390's fix (it blocked `ci-ok`); #397 (new advisories blocked the
  version pull request).
- **The specification's premise on #385** ("the Rust job's tool-install step failed") was corrected
  by the job's log: `cargo deny`'s yank check failed (M135 item 4).

## Open issues and the next unit

- Open, for the packages that touch their code: #391 (MT-06's sign-out spec), #275, #277, #280,
  #197, #210, and the earlier ones MT-10 listed.
- **#378:** the merge queue back on after the launch (the maintainer's).
- **The CI proposal** above waits for the maintainer.
- **Next:** the maintenance unit MT-12 (Mostra 1.0.2, D194), then WP-25 (first-party plugins), with
  the phase closeout after it (D184).
