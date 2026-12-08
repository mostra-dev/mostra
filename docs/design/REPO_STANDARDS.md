# Mostra repository standards

**Status:** Settled (D50, D65). This is the authority for how the Mostra repository is built, checked, documented and released. [STANDARDS.md](STANDARDS.md) governs how work is done; this document specifies the machinery that makes doing it right the easy path. WP-01 bootstraps all of it before the first product code lands.

## 1. Goals

- **Agents don't repeat work.** Every recurring task has one command, one generator or one playbook.
- **Good code is the path of least resistance.** Boundaries, formats, API reports, licenses and docs are checked mechanically, so a worker learns about a mistake within seconds locally and minutes in CI.
- **Nothing waits for something it doesn't depend on.** Checks run in parallel, only for what changed, from shared caches.
- **One source of truth per fact.** Reference material (CLI help, diagnostic catalog, API reports, protocol schemas) is generated from source and never hand-copied.

## 2. Layout

```text
mostra/
  AGENTS.md  CLAUDE.md (imports AGENTS.md)  README.md  LICENSE  NOTICE  SECURITY.md
  CONTRIBUTING.md  GOVERNANCE.md  CODE_OF_CONDUCT.md
  docs/design/        the dossier (this folder) and work-packages/WP-NN.md
  docs/progress/      PROGRESS-WP-NN.md, RECOVERY-WP-NN-SESSION-N.md
  docs/research/      research reports
  docs/agents/        playbooks: add-diagnostic, add-protocol-method, add-kit-component, add-contract,
                      add-template, add-cli-command, update-dependency, handle-an-advisory, write-e2e-test, run-ci
  packages/           npm packages (§3)
  crates/             mostra-host, its codegen and reference host (D143), mostra-term-capture
  plugins/            first-party plugins (each an npm package)
  skills/mostra/      the Agent Skill (single source for harness plugins and `mostra docs guide`)
  templates/          `mostra new` templates, one per family, each a page that passes `mostra verify`
  examples/           gallery artifacts beyond the templates and the Skill's examples (none yet)
  apps/docs/          the documentation site (Astro Starlight, D187) and its Worker
  tests/              cross-package end-to-end, the access-control suite (`tests/security`, MT-08),
                      conformance runs, hygiene negative tests, fixtures
  tools/              repo tooling: generators, license audit, harness-plugin generator (tools/plugins/,
                      which builds the plugin's own repository, mostra-dev/mostra-plugin, D162),
                      release scripts
  ee/                 enterprise features of self-hosted servers, source-available under a commercial
                      license (D118); created by the first package that needs it, never imported by the core
```

Everything outside `ee/` is Apache-2.0 (D14, D118). The managed service's operating layer is not in this repository (D116).

## 3. Packages

These are package map P2 (D65): packages follow audience and process boundaries.

| Package | Audience | May depend on | Must not depend on |
|---|---|---|---|
| `@mostra/protocol` | everything | zod | anything with I/O |
| `@mostra/react` | artifact authors (browser) | protocol, react | Node built-ins, runtime, worker |
| `@mostra/server` | artifact authors (worker) | protocol | runtime, react |
| `@mostra/kit` | artifact authors | react, protocol, themes, kit libraries | runtime, worker, Node built-ins |
| `@mostra/runtime` | runtime bundle and the remote server's container image | protocol, themes (the server's own pages, UX-01), hono, better-sqlite3, vite (in builder entry only), mcp (in the `server` module, for the remote MCP endpoint, D165, and the `link` module, for the owner's side of its authoring, D167 item 16), openid-client (in the `server` module, D167 item 11), plugin-mcp-app (carried, never imported: its directory is located and its code runs only in plugin children, D175 item 3) | react, kit, worker internals |
| `@mostra/worker` | runtime bundle | protocol, server | runtime |
| `@mostra/verify` | runtime bundle | protocol, playwright, axe-core | runtime internals |
| `@mostra/themes` | everything visual: the shell, the server's pages, the kit, operators (UX-01) | nothing: its themes are data, its faces and marks files | anything with I/O |
| `@mostra/shell` | runtime bundle | react, protocol, kit, themes | runtime |
| `@mostra/warm` (unpublished) | runtime bundle: the warm set artifacts resolve (D91) | react, the kit and the other warm packages, as dependencies only; it has no code | runtime, worker |
| `@mostra/bundle` (unpublished) | the runtime bundle's assembler (D142): what a bundle carries, its Node.js pins, the assembler, smoke tests and release scripts | the packages a bundle carries, as dependencies only | |
| `@mostra/pty-host` | runtime bundle | node-pty, protocol | runtime |
| `@mostra/sdk` | JavaScript hosts | protocol | runtime internals (spawns it) |
| `@mostra/mcp` | MCP clients, through `mostra mcp` and the remote server (D164): the tools, resources and HTTP handler, independent of any transport | protocol, the v2 MCP SDK (`@modelcontextprotocol/server`), zod, diff | runtime internals, cli |
| `@mostra/cli` | agents, people | protocol, sdk, mcp | runtime internals |
| `create-mostra` | people | cli | |
| `@mostra/conformance` | host authors | protocol, sdk | runtime internals |
| `@mostra/plugin-mcp-app` (`plugins/mcp-app/`) | every home, as Mostra's bundled exporter (D175 items 2, 3), and anyone who installs it | contract-exporter, protocol, themes, rolldown (the version Vite pins) | runtime, react, anything with a server |
| `@mostra/contract-*` | plugin authors | nothing (D172 item 1: a plugin's page gets no Zod, and a contract's version moves only with the contract) | everything |
| crate `mostra-host` | Rust hosts | serde, tokio, and the crates its HTTP download, TLS, archives and digests need (D143) | anything of Mostra but the published protocol schema |
| crate `mostra-host-codegen` (unpublished) | the crate's wire types: typify over the draft-07 bundle, `write` and `check` (D143) | typify, schemars, syn | |
| crate `mostra-host-reference` (unpublished) | the conformance kit's Rust reference host (D143) | `mostra-host`, tokio | |
| crate `mostra-win` (unpublished) | the runtime on Windows (D150): owner-only access lists, the control pipe and its client, the child gate with Job Objects, process identity; `mostra-win-service`, the login service's windowless launcher (D151); and `mostra-launch`, the bundle's launchers (D153); shipped in the Windows bundles' `bin\` (WP-W3) | windows-sys, serde_json | anything of Mostra |
| crate `mostra-term-capture` | ratatui authors | ratatui, serde | |
| `ee/*` (D118) | operators of self-hosted servers | the core's public packages | nothing in the core may depend on `ee/` |

Inside `@mostra/runtime` the modules are deep and owned: `ledger`, `interaction`, `gateway`, `addressing`, `registry`, `publish`, `deps`, `processes`, `live`, `actions` (calls and action runs), `workers` (the launchers and the worker pool), `secrets` (the home's store and the secrets port), `service` (idle exit and the login service; WP-08 added these four), `verify` (the pipeline, its sandbox, the type check and the runner child's client; WP-09), `gc` (the reference rules, collected versions and the collection of everything else nothing references; WP-10), `dev` (`mostra dev`'s sessions: the source's mirror, the dev server child and the sandbox it previews in; WP-10), `share`, `demos` (web demos' builds, their checks and cache; WP-24, D185), `exports` (the `static`, `html` and `snapshot` export classes; WP-24), `plugins` (plugin installs, their checks, licenses and contributions, and the `plugin/*` methods; WP-16, D172), `packs` (shadcn registry items and `pack/add`; WP-16), `link` (the owner's side of a remote server: sign-in, the network binding, the sync cursor and the relay; WP-29, D165), `server` (the remote server: its front, hosted homes, directory ledger, authorization server and remote MCP endpoint; WP-29 and WP-30, D165), `protocol-server`, `builder` (child entry), `home` (the platform gate, resolution, permissions, the runtime directory and acquisition, D85), `net` (which addresses a connection may reach: the metadata-document fetch's and verify's egress guard; MT-08, D189), `platform` (every difference between POSIX and Windows: home defaults, owner-only directories, the control endpoint, process identity, the child gate and reaping, file operations; WP-W1, D150) and `instance`, the composition root, which assembles the others and holds no policy of its own (D85). Each module has one public `index.ts`, and dependency-cruiser forbids imports into another module's internals. The package's binary, `mostra-runtime host|daemon`, is the runtime bundle's entry point (D85).

## 4. Toolchain

These are pinned through pnpm catalogs, and versions are re-verified when a WP touches them (VERIFIED_FACTS).

| Concern | Choice |
|---|---|
| Runtime | Node 24 LTS now, 26 LTS after 2026-10-28 (D48); `.node-version` and `engines` |
| Packages | pnpm 12 workspaces with catalogs; `pnpm-workspace.yaml` lists packages, plugins, apps, templates, examples |
| Tasks | Turborepo with remote-compatible caching (local cache in CI through `actions/cache`) |
| Builds | tsdown for libraries; Vite 8 for the shell and docs |
| Types | TypeScript 7 `tsc -b` with project references; `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `isolatedDeclarations`; a pinned TypeScript 6 (`tools/ts6`) for tools that need the JavaScript compiler API: typescript-eslint and dependency-cruiser, and the system typings of API Extractor, which analyzes with its own bundled TypeScript (VERIFIED_FACTS, WP-01) |
| Format and lint | Biome (format and lint), ESLint only for `react-hooks`; `cargo fmt`, `clippy -D warnings` |
| Tests | Vitest 5 (unit, and browser mode through Playwright); Playwright Test for end-to-end in Chromium, Firefox and WebKit; `cargo nextest` |
| Boundaries and hygiene | dependency-cruiser (§3 rules), knip (unused files, exports, dependencies), size-limit (`@mostra/react` and `@mostra/kit` entry budgets) |
| API surface | API Extractor reports (`*.api.md`, committed), publint, are-the-types-wrong |
| Licenses | `tools/license-audit` over the resolved dependency tree (OSI-only core, `pnpr/` excluded, D20, D26; `ee/` audited apart from the core, which never reaches it, D118) and, with `--bundle`, over each assembled runtime bundle on its own platform (D142); the api gate's packing check proves no published core tarball contains anything of `ee/` (EN-09); `cargo-deny` |
| Editors | `.editorconfig`; VS Code workspace settings and recommended extensions (Biome, ESLint, rust-analyzer, Playwright) so the language servers work across project references |

## 5. Local workflow

- `pnpm check` runs every CI gate through Turborepo, in parallel and cached. The browser suites (`e2e`) start once the other task jobs are done: CI runs each job on its own machine, and on one machine three browsers beside the real-process suites time out (found in WP-07's and WP-08's baselines). `pnpm check --affected` limits it to packages changed since `origin/main`. CI runs the same tasks, so "green locally" means "green in CI" except for cross-platform legs.
- `pnpm fix` applies Biome, ESLint and lint autofixes.
- `pnpm gen <playbook>` runs a generator (new package, diagnostic code, protocol method, kit component, contract, template), so new things start in the right shape.
- **lefthook:**
  - `pre-commit` formats and lints staged files (seconds);
  - `commit-msg` checks the commit format and the `Signed-off-by` trailer;
  - `pre-push` runs `pnpm check --affected --fast` (types, unit tests and boundaries for changed packages).

## 6. CI (GitHub Actions)

- All actions are pinned by SHA. Permissions default to `contents: read`. Concurrency groups cancel superseded runs on the same ref.
- **When CI runs** (D152, `docs/agents/run-ci.md`). `ci.yml` runs on pull requests (opened, pushed to, reopened, marked ready), in the merge queue, nightly on `main` and by hand; never on a push to `main`, whose commits all passed the merge queue. A bot's draft pull request (Renovate opens drafts) runs nothing until it is marked ready for review. A pull request runs the jobs its change affects on Linux, macOS and Windows x64; the label `ci:full` runs everything on every leg; the merge queue runs the affected jobs on every leg, Windows arm64 and the six-platform release rehearsal included, and gates the merge; the nightly run checks everything, skipping a commit whose nightly run passed less than 5½ days before (so both cache stores are read inside their 7-day eviction, D155).
- **Plan job.** It computes the affected packages with the same code as `pnpm check --affected` (`tools/check/plan.ts`), chooses the runners and emits every job's legs (`tools/check/ci.ts`, `tools/check/matrix.ts`), so a job no change needs takes no runner. Every other job depends only on it, and its summary shows the scope, the runners and each leg. Every package lists `@mostra/tools`, so a change to the tools affects them all, except a change to the dossier's generators (`tools/design/`), which no package consumes: it affects only the tools, whose own tests and the docs job check it.
- **Runners** (D152). Linux jobs run on Blacksmith (`blacksmith-2vcpu-ubuntu-2604` for the static checks, `blacksmith-4vcpu-ubuntu-2604` for the rest) while Blacksmith's usage over the last 31 days is under 90% of its free monthly allowance, and on GitHub's `ubuntu-latest` otherwise. Every doubt chooses GitHub: a fork's pull request (no secrets), Blacksmith's status page reporting anything but up or unreadable, its usage unreadable, or the repository variable `CI_RUNNERS` set to `github` (`blacksmith` overrides the budget). The choice runs in the plan job before anything of the repository is installed (`.github/actions/runners`, Blacksmith's CLI pinned by version and SHA-256). macOS and Windows jobs, the release's bundle builds and smoke tests, and publishing always run on GitHub's runners: npm's trusted publishing accepts only GitHub-hosted ones, and Windows behavior is proven on GitHub's images.

| Job | Runs when | Notes |
|---|---|---|
| static | always | format-lint (Biome, ESLint for hooks, repository lint, `cargo fmt`, clippy), types (`tsc -b`), build (tsdown, Vite, size budgets), boundaries (dependency-cruiser, knip, the host-neutral audit and the seed anchors: every seeded violation of `prove-seeds.ts` still finds what it plants into), api (API Extractor diff, publint, attw, wire-schema compatibility; a changed report needs a changeset), licenses (when the lockfile or a manifest changed), advisories (OSV-Scanner over every lockfile, each advisory fixed or explained in `osv-scanner.toml`, when a lockfile, a manifest or that file changed, in every full run, and every day on `main` through `advisories.yml`, since CI's nightly skips while its last pass covers `main`, D191), docs (generated references, the harness plugins built from `skills/` and checked against every harness's rules, the MCP Registry's `server.json`, the evidence matrix, WP specifications, links, and the docs site's build, which fails on any address a release links to without its page) and commits (Conventional Commits with DCO; not in the merge queue, whose merge commits GitHub writes), each as the change needs it, on one machine sharing one Turborepo run |
| unit | affected | Vitest |
| windows | when unit, integration or hygiene runs | the unit, hygiene and integration jobs on `windows-latest` and, in the merge queue and full runs, `windows-11-arm`, for the packages that run on Windows (`WINDOWS_PACKAGES` in `tools/check/jobs.ts`, every package with suites since WP-W3), with the helper built by Cargo and a second local user for the access checks (WP-W1, D150). The integration suites run in Windows groups of their own, one machine each, which partition every runtime suite (`windows`, `windows-publish`, `windows-gateway` with the firewall on and audited, `windows-workers`, `windows-verify` (since WP-18 `verify.test.ts` alone, the secrets suite in `windows-publish` and `mostra dev`'s in `windows-extensions`), `windows-verify-failures` (with the kit through verify, WP-18), from WP-29 `windows-remote` (its anonymous-volume suite in `windows-extensions` since WP-18) and from WP-16 `windows-extensions`) plus the clients' (`windows-clients`: the CLI's, the SDK's and `create-mostra`'s, D153; and since WP-18 `windows-conformance`, the TypeScript reference host's, #225, with its standalone, unscripted and broken modes in `windows-conformance-adapters` since WP-20), and from WP-19 `windows-kit`, the kit's on-demand libraries (real installs from a local mirror of the workspace's copies, and pages drawn with WebGL in verify); a unit test fails on a suite in none or two (WP-W2, D151). From WP-W3 on every package keeps these legs green |
| windows-seeds (`windows-seeds.yml`) | by hand (`workflow_dispatch`) | a requirement's seeded violations (`prove-seeds.ts --only`) on a Windows runner, x64 or arm64, for the seeds only Windows can run (WP-W1) |
| e2e | runtime, react, shell, kit affected | Playwright as a matrix, one engine per machine (`MOSTRA_E2E_BROWSER`): Chromium, Firefox and WebKit on Linux; WebKit on macOS in pull requests and all three there in the merge queue and full runs, each engine on macOS in two parts since MT-10 (with MT-08's isolation suites WebKit and Firefox took up to 36 of their jobs' 35 minutes); Chromium and Firefox on Windows x64, and Chromium on Windows arm64 in the merge queue and full runs, Firefox and Chromium on x64 in two parts each (Chromium's one reached the job's 25 minutes with WP-19's kit suites) and Chromium on arm64 in five (its second of two neared the job's 25 minutes with WP-18's kit suite, its third of three reached them with WP-20's review suites, and a part of four with WP-19's kit suites; each part takes whole spec files, dealt by their measured length in `tests/e2e/support/parts.ts`, since Playwright's own split by test count put every long suite in the last part), each part a machine, since Windows runs one test at a time (`MOSTRA_E2E_SHARD`; Playwright's Windows browsers are x64 builds, emulated on arm64; WebKit, whose Windows port no viewer uses, stays on macOS and Linux; D151, M38). Each leg has 25 minutes, macOS's 35, since its runners' times vary most (WebKit took 8.6 to 23 minutes on one suite in one day). A failed leg keeps its traces and each daemon's supervisor log and ledger, never its keys or secrets (#39) |
| integration | runtime, protocol, CLI, SDK or create-mostra affected | suites through real Mostra processes (sockets, process groups, start times) on macOS and Linux (D86), in groups of suites, one machine each (`MOSTRA_TEST_GROUP`: `core`, `remote` (the remote server, the binding, the owner's link, hosting and the relay, WP-29; and the binding's heartbeat suite since WP-18; WP-24's demos suite, out of `extensions`, which neared its deadline on macOS; on Windows it runs in `windows-workers`), `remote-access` (sign-in, OAuth, the operator's ports, remote MCP and the hosted pages' rules, WP-30 and MT-03; split from `remote` when it neared its deadline on macOS; with `mostra dev`'s suite since WP-18), `extensions` (plugins and packs, WP-16; the app channel and the MCP App exporter, and on macOS and Linux the dependency suite, rebalanced out of `core`, WP-17, #197; and the kit through verify from WP-18 to WP-19), `verify` (`mostra dev`'s suite in `remote-access` since WP-18, every build now carrying its theme), `verify-failures` with the publish-fault and worker-lifecycle suites, MT-08's authoring and storage-bounds suites in `extensions` and `conformance` (on Windows `windows-gateway` and `windows-workers`), the remote groups having no room for them, partitioning the runtime's files in `packages/runtime/vitest.config.ts` so the groups take about as long, `clients` for the CLI's, the SDK's and `create-mostra`'s suites, and `conformance` for the conformance kit's TypeScript reference host, apart from them since beside the CLI's suites it ran `clients` past its deadline on macOS (WP-18), with the kit through verify since WP-19 (it reached the deadline in `extensions`, then in `kit`, on macOS), its other modes in `conformance-adapters` since WP-20's review ports brought Windows arm64 past its deadline, and from WP-19 `kit`, the kit's on-demand libraries (with the sharing suite since MT-09, out of `core`, which reached its deadline on macOS), deferred to the merge queue on a pull request's macOS legs like the other platform-neutral groups; a unit test fails on a suite in none or two); suites run one file at a time, so a group nearing the target is rebalanced or split. A failed leg keeps its test homes' supervisor logs as an artifact; a run still going at its deadline (`pnpm check --deadline`, before the step's and the job's limits) lists every process, keeps the logs of the homes still on disk and fails, since a job cancelled for its own limit keeps nothing (#55) |
| hygiene | runtime affected | negative tests (bad Host, bad Origin, missing token, CSRF, revoked token), and the access-control suite against real remote servers (`tests/security`, MT-08, D189) |
| conformance | runtime, protocol, sdk, shell, conformance or crates affected | the kit against the Rust reference host, its standalone mode and its broken mode with its baseline, on macOS, Linux and Windows (D143, D153; Windows x64 on pull requests, arm64 in the queue); the TypeScript reference host's runs are in `integration`'s `conformance` group. A pull request takes at most five macOS legs (WebKit's two e2e parts, then integration, rust, conformance, in that order); the rest run in the merge queue (D152 item 5) |
| examples | examples, templates, kit, runtime affected | `mostra verify` on every template (made with `mostra new --template`) and every Skill example, on Linux in two shards; both screenshots compared within a pixel tolerance, and both ARIA snapshots exactly, with the baselines committed in `tests/baselines/`, which the gallery shows; a mismatch keeps the renders and their differences as an artifact (`docs/agents/update-baselines.md`) |
| rust | crates affected | `cargo nextest` on macOS, Linux and Windows (x64 on pull requests, arm64 in the queue, with a second local user for the crate's pipe-owner check, D153); `cargo-deny` |
| release (`release-build.yml`, called by CI) | a package changed (linux-x64 only), or anything a bundle or a release reads changed, in the merge queue and in full runs (all six platforms) | the runtime bundles built, audited and smoke-tested with no Node.js (new, verify, publish, a submission through the bundle's browser, `wait` and `results`, the bundle moved and published again; on Windows with long paths off, D153), every package packed and its publish dry-run, the npm path smoke-tested on Node.js 22 (Linux, macOS and Windows) and refused on Node.js 20; the version rehearsed is the pending changesets' or, with none pending, the next patch (#69). `release.yml` runs the same workflow on `main` only for a version that is due, then publishes (§9) |
| dependency review | pull requests that aren't drafts | GitHub's dependency review: no new dependency with a moderate or worse advisory or a denied license |
| supply-chain | pull requests that aren't a bot's drafts, `main` | CodeQL (also weekly), OpenSSF Scorecard (weekly and on `main`) |

- **Target:** under 10 minutes wall-clock for a typical pull request (D50). GitHub's free plan runs 20 jobs at once and at most 5 macOS jobs; Blacksmith's jobs count against neither. The plan's summary and the job timestamps show where a run waited (`docs/agents/run-ci.md`).
- **Caches** (the pnpm store, Turborepo, each Playwright browser and, on Linux, the apt packages its engine needs, cargo, Vitest) are keyed by the OS image and the inputs they depend on: the pnpm store by the lockfile, a browser by its Playwright version, never by the whole lockfile. Only runs on `main` (the nightly run, or one by hand there) save the pnpm store, the browsers, Turbo's per-job caches and cargo's, so pull requests and merge groups never evict them (a test of `ci.yml` holds it); a pull request restores the newest one `main` saved, and a changed lockfile installs only the difference. On Blacksmith the same cache actions use Blacksmith's colocated store, which GitHub's runners never read, so a run on `main` whose Linux legs run on Blacksmith runs each of them on GitHub's runners too: both stores stay warm, and the fallback to GitHub's runners is checked every night (D155, #86).
- **Merging** (D79, D152). `main` requires a merge queue (merge commits, every required check green on the pull request merged with `main` and whatever is ahead of it), so no branch has to be brought up to date and run again by hand, and `main` never gets a combination that wasn't checked.
- **Required checks** on `main`: `ci-ok`, green only when every job the plan listed passed, a leg GitHub gave no runner counting once the run's own retry of it passed (`tools/check/starved.ts`, #210, D179), and CodeQL's code scanning.

## 7. Commits, branches and pull requests

- **Branches.** One branch per WP (`wp/NN-short-name`), based on the accepted predecessor. Mostra never rewrites history, resets, cleans or force-pushes (STANDARDS).
- **Commits.** Conventional Commits with the package as scope (`feat(runtime): …`, `fix(react): …`, `docs(design): …`). The subject is factual and imperative. Each commit is one coherent change and carries `Signed-off-by` (DCO, checked in CI).
- **Changesets.** Every user-visible change to a published package carries a changeset. A breaking change to a published package's public surface takes a new major version, since 1.0.0 (STANDARDS versioning, D192).
- **The pull request template** lists:
  - the WP and the requirement IDs touched;
  - the evidence: checks run and their results, what was not run and why;
  - screenshots for visible changes;
  - API report changes;
  - agent-facing prose changes, which need Mirza's review (STANDARDS prose).
- **Merging.** Merge commits, never squash or rebase merges, so commit history stays the record. CODEOWNERS covers `docs/design/`, `packages/protocol/` and agent-facing prose.

## 8. Documentation for workers and users

- **Root `AGENTS.md`:** commands, the package map with links, invariants and the module that owns each, the WP workflow, labels, D49 working agreements (fast-worker for summaries only, ask Mirza freely, install tools freely, request named-slice compactions), where each kind of doc lives, and the rule to read more when in doubt.
- **Per package:**
  - an `AGENTS.md` (purpose, the invariants it owns, its public interface file, tests to run, gotchas);
  - a `README.md` for humans;
  - TSDoc on every public export.
- **Playbooks** in `docs/agents/` for every recurring task, each ending in a checkable completion criterion.
- **WP specifications** list their required reading, erring towards more.
- **Generated references:** the CLI help, the diagnostic catalog (one docs page per code), API reports, protocol schemas and `llms.txt` are all generated in CI from source.
- **The docs site** (AX-07) is built with a standard static docs generator and served at `docs.mostradev.com` by its own Cloudflare Worker, deployed by the release workflow on each release tag, so the docs describe what people can install; a preview from `main` is built but not listed. The base URL stays configurable (D37). The earlier address on GitHub Pages keeps redirecting every path to the same path on the new one, so links in released versions keep working.

## 9. Releases

- **One version per release** (D142 item 7): every published package but the extension contracts is one Changesets `fixed` group, so a release names one runtime bundle per platform. Each contract keeps its own version (D172 item 1): `tools/release/versions.ts sync` writes it into the contract's `VERSION` and into `@mostra/protocol/plugin`'s table of implemented versions, and the release publishes a contract only at a version npm doesn't hold.
- **The version pull request** (`changeset version`) is opened by the session that finishes an accepted package (`docs/agents/release.md`). Its merge to `main` runs `.github/workflows/release.yml` (D67, D142 item 9). For a version that is due, the run builds a bundle per platform on its own runner (macOS arm64 and x64, Linux x64 and arm64, Windows x64 and arm64, D146, D153), audits and smoke-tests each with no Node.js, packs every package and dry-runs its publish, and smoke-tests the npm path. For a version with no changeset pending and no published release, it then publishes in the protected `release` environment (only `main` deploys there, one run at a time), in this order:
  - a GitHub artifact attestation of the bundles, written into the release's assets too as `mostra-<version>.intoto.jsonl` and checked against each archive; the GitHub release made as a draft with the bundles, their asset records, `SHA256SUMS` and that provenance; its tag `v` plus the version signed keylessly with gitsign and verified (an annotated tag whose certificate names `release.yml` on `main`, D191), and the release published on that tag (immutable) and checked from outside before anything goes to npm; a `tag` job verifies the tag again from a fresh clone;
  - npm with trusted publishing, direct, provenance, tokens disallowed per package, from exactly the tarballs the smoke tests used;
  - crates.io with `rust-lang/crates-io-auth-action`, once a crate is publishable (WP-12);
  - the harness plugin, built from the release's tag and pushed to its own repository `mostra-dev/mostra-plugin` as a commit tagged `v<version>`, with a deploy key that writes only there (D162);
  - the docs site (WP-26, D187): built from the release's tag with no secret, then deployed in the protected `release` environment to its Cloudflare Worker by a job that installs nothing and runs Node.js built-ins only, checking the built tree's digest; a push to `main` deploys the unlisted preview and the GitHub Pages redirect site (`docs.yml`).

  Pull requests and the merge queue rehearse all of it but the publish (§6, `release-build.yml`), so a version pull request merges only after its own rehearsal passed. A release that failed after it was published is finished by the next run (re-run or push), from the release's own tag and archives, never a new build (`docs/agents/release.md`, D142 item 9).
- **One-time account steps** are Mirza's, before the first release: `tools/release/npm-setup.sh` publishes a placeholder for each new package (npm configures trusted publishing only for a package that exists), configures its trusted publisher and sets "Require two-factor authentication and disallow tokens"; each configuration must publish within 2 days. A crate's first release needs one crates.io token (VERIFIED_FACTS, WP-11), then its trusted publisher (WP-12).
- **Authority.** Accepting a WP authorizes its publication (D36). The worker asks only when something is genuinely uncertain.

## 10. Supply chain

- **Renovate:** a minimum release age of 7 days for npm and crates, grouped updates per catalog, with the churn guidance (D48) updated in the same pull request when a major changes. It opens draft pull requests, security updates included, which run no CI until marked ready, and rebases only on a conflict (D152, `docs/agents/run-ci.md`).
- **New dependencies:** each one is reviewed for maintenance, license and install scripts, recorded in the pull request, and checked by the license audit.
- **Advisories** (D191): every advisory OSV knows for a locked version is fixed (a fixed release, by its own pull request) or explained in `osv-scanner.toml`, one `[[IgnoredVulns]]` entry per advisory with its reason and a review date at most six months away; the `advisories` job holds the file to that (`docs/agents/handle-an-advisory.md`).
- **Security process:** `SECURITY.md` with private vulnerability reporting enabled, secret scanning and push protection on, and how anyone verifies a release's tag, bundles and npm packages (D191).
- **Telemetry** (D119). Only the standalone CLI sends anonymous usage telemetry, with a first-run notice and an opt-out (a setting, an environment variable or `DO_NOT_TRACK=1`). Embedded use never sends any: the SDK, the Rust crate, host-spawned instances and every home a host configures send nothing (H-16). The endpoint is configurable and disabled in development builds; the event list is public (WP-10).
