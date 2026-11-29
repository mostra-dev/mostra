# WP-26 progress: Templates, gallery and documentation site

**Status:** accepted by Mirza on 2026-11-29 (M116: "Excellent work! It all looks good to me -- you have my acceptance"), the gallery, the SPA review and the agent-facing prose with it (D149); the Opus review's fixes followed under his delegation (M115). Owns AU-06, AX-07, EN-03, KT-09, RS-02 and LL-06 ([specification](../design/work-packages/WP-26.md)). No `WP-26` milestone exists on GitHub, so no open issue is on it.

## Baseline

| | |
|---|---|
| Branch | `wp/26-templates-gallery-docs`, created from `origin/main` |
| Starting `HEAD` | `0e82bfb6` (`origin/main`, 2026-11-28: "docs: WP-24's closeout, Mostra 0.21.0, WP-25 and WP-26 next (#265)") |
| `git status` | clean |
| Static jobs | `pnpm check --job format-lint --job types --job build --job boundaries --job api --job docs --job licenses` on `0e82bfb6`, 2026-11-28: every job green |
| Full baseline | CI's `ci:full` run on this pull request's first commit (46148716084, green) |
| Predecessors | WP-24 ([PROGRESS-WP-24](PROGRESS-WP-24.md)) on `origin/main`; WP-25 runs beside this package (D184); no `RECOVERY-WP-26-*.md` |
| Local toolchain | Node 24.22.1 (`.node-version`), pnpm 12.14.0, macOS 26.2 arm64; the checkout is on the external volume `Active` |

## Decisions

Mirza's answers to the session's questions (**M114**, recorded with **D187**) settled the docs site and the package's open shapes before the build:

1. **D187: the docs site on a standard generator.** Astro Starlight at `docs.mostradev.com`, served by its own Cloudflare Worker (static assets), recording Mirza's change to AX-07 of 2026-11-22 (`206525bd`) with its product reasons, and correcting the lines of PRODUCT, STANDARDS, REPO_STANDARDS and D37 that still said "built with Mostra" or GitHub Pages.
2. **Deploys.** Production builds from the release's tag and deploys from a job that holds the token and calls Cloudflare's API with Node.js built-ins only, after a build job with no secret. M114 first placed it in a `docs` environment admitting `v*` tags; after the Opus review's first finding (anyone who may push can create such a tag), Mirza delegated the choice (M115) and it deploys in the release workflow's `release` environment, which only `main` reaches (D187 item 3). A preview Worker, `mostra-docs-preview`, on workers.dev with `noindex`, from a `docs-preview` environment only `main` deploys to. The GitHub Pages address becomes a redirect site: a page per known path (every diagnostic code among them) with a meta refresh, a canonical link and a visible link, and a `404.html` forwarding the rest. Mirza attaches `docs.mostradev.com` to the Worker by hand after the first deploy. (After the Opus review, production deploys in `release`: item 2 below and the review.)
3. **Ten templates**, ordered so the ones that put the most people on one page come first: `date-poll`, `panel` (Mirza's addition), `proposal` (the hosted-sharing example), `questionnaire`, `review`, `inbox`, `dashboard`, `tasks`, `demo`, `custom`. `mostra new` without `--template` is unchanged.
4. **The gallery** is the ten templates and the Skill's `decision` and `specimen`, from one data file (`apps/docs/src/gallery.ts`), also written as `/gallery.json` for the project site; its live-link field stays empty until hosted pages are published from the project's own account after the release.
5. **MCP Registry.** `mcpName: com.mostradev/mostra` in `@mostra/cli` and `server.json` at the root, kept at the release's version and checked in CI; publishing is a manual release step on the listings' day, its key in Mirza's password manager.
6. **Scope added:** a Security model page and four how-tos (an approval step in an agent, waiting for several people, a dashboard that updates itself, sharing with someone outside). The docs wear the `mostra` theme's look, with self-hosted fonts and no analytics.

Taken inside the package:

- **A template is an ordinary artifact** in `templates/<name>/` (its page, `template.json`, its `AGENTS.md` notes), verified in CI as it stands and copied into the runtime's build (`dist/templates/`); `artifact/create` copies it, giving the entry the new `id` and, when given, the title. A template's two own files are read, never copied. Compared with templates generated in code, it is the one shape where what CI verifies is what an agent gets.
- **The examples job compares on Linux only**, the baselines being Linux renders: both ARIA snapshots exactly, both screenshots with no pixel beyond `pixelmatch`'s per-pixel threshold (0.1). Measured: every template and example rendered 0.0000% different from baselines made in other runs (24 of 24 screenshots, three runs), after the dashboards stopped showing the clock time (the Opus review's findings 2 and 3); the suite prints each comparison's measured share.
- **The Worker runs before the assets** for every request: the Markdown content type, the copy to a client that asks for Markdown first, redirects (`MOVED`, and a code written in lower case), the security headers, `noindex` on the preview. Assets only (`_headers`) was the other candidate; a script is testable through its real handler.
- **The hosted service's beta label** is one switch, `remoteMcp.beta` in `tools/plugins/definition.ts`; the registry entry's description and the docs pages about the hosted service say "beta" exactly while it is on (`tools/test/registry.test.ts`), so taking it off names every place it comes off.
- **The site builds with `pnpm --filter @mostra/docs site`**, not `build`, so the packages' build task leaves it to the docs job and its own test.

## What was built

| Part | Where | What it does |
|---|---|---|
| Templates | `templates/<name>/` (ten), `packages/runtime/src/publish/{templates,scaffold,publisher}.ts`, `packages/protocol/src/methods/artifact/create.ts` (`ARTIFACT_TEMPLATES`) | `mostra new <dir> --template <name>` and `artifact_create`'s `template`: the template's files, the new `id`, its notes in `AGENTS.md`; an unknown name answers `MOSTRA_ARTIFACT_TEMPLATE_UNKNOWN` listing the ten |
| Templates reference | `tools/docs/templates.ts` → `docs/reference/templates.md` | `mostra docs templates`, generated, checked in the docs job |
| Examples job | `packages/cli/test/examples/examples.test.ts`, `tools/check/{jobs,matrix,ci}.ts`, `.github/workflows/ci.yml`, `tests/baselines/` | every template made with `mostra new --template` and every Skill example verified through the CLI with no error or warning, compared with the committed baselines on Linux, in two shards; mismatches kept as an artifact |
| Docs site | `apps/docs/` | Starlight over the generated references, the Skill as the guide, the templates, the gallery and the hand-written pages; a Markdown copy of every page, `llms.txt`, `llms-full.txt`, `llms-small.txt`; the build fails on any address a release links to without its page and copy, and on any link of the site's own pages that leads nowhere |
| Gallery | `apps/docs/src/gallery.ts`, `apps/docs/scripts/content.ts`, `CopyBlock.astro` | a grid and a page per entry: both captures, the prompt with a copy button, "Make one like this" pinned to the release, the source; `/gallery.json` |
| Worker and deploy | `apps/docs/worker/index.ts`, `apps/docs/scripts/deploy.ts`, the `docs (build)` and `docs` jobs of `release.yml`, `.github/workflows/docs.yml`, `tools/github/settings.ts` | production built from the release's tag and deployed in `release`; the preview and the Pages redirect site from `main`; no environment deploys from a tag |
| Pages redirect site | `apps/docs/scripts/pages.ts` | one page per known path, a forwarding `404.html` |
| `DEFAULT_DOCS_BASE` | `packages/protocol/src/diagnostics/spec.ts` and the literal links in the crates and `create-mostra` | `https://docs.mostradev.com` |
| Long-lived conformance | `packages/conformance/src/scenarios/long-lived.ts`, `fixtures.ts` (`TASKS`) | `longlived.dashboard` (J11) and `longlived.tasks` (J12) |
| MCP Registry | `server.json`, `tools/registry/`, `packages/cli/package.json` (`mcpName`), `tools/release/versions.ts` | the entry, its vendored schema and its check, kept at the release's version |
| Plugin | `tools/plugins/definition.ts`, `readme.ts` | `homepage` and `documentationUrl` on the docs site, `remoteMcp.beta` |
| Playbooks | `docs/agents/add-template.md`, `update-baselines.md`, `release.md` | adding a template, accepting baselines, the docs deploy and the registry entry |

## Evidence

| ID | State | Check | Command | Result |
|---|---|---|---|---|
| AU-06 | verified | Every template, made by `mostra new --template <name>` through the CLI in a fresh home, has its notes in `AGENTS.md`, a `CLAUDE.md` and its `id`, and passes `verify` with no error or warning; a creation cut short after its record completes a template's nested files; each template's shape, family and notes; the notes' commands parse | CI `examples` job (both shards); `vitest --project integration test/integration/publish-faults.test.ts -t template`; `test/unit/templates.test.ts`; CLI `skill.test.ts` "the templates' notes"; seeds `prove-seeds.ts --only AU-06` (three) | green on Linux (46195632051, `ci:full`); each seed red when planted, green restored, the heading's e2e seed included. Mirza's review of the templates is pending. External: the released CLI (`npx -y @mostra/cli@0.23.0 new ./panel --template panel --title …` in a fresh home, 2026-11-29) wrote the page with its id, the given title and the template's notes, and `verify` passed it with no error or warning; Mirza's review of the templates in his acceptance (M116) |
| AX-07 | verified | The site builds from the release's sources with a page and a Markdown copy at every address the release's diagnostics and `mostra docs` topics link to (253), `llms.txt` and its sets, the gallery's data at the release's version, every link of its own pages resolving; the Worker serves copies as Markdown and gives them to a client asking for Markdown, redirects, headers, `noindex` on the preview; the deploy makes Cloudflare's three calls in order with the right tokens and stops at the first refusal; the redirect site sends every known path to the same path; the registry entry at the release's version | `apps/docs` `test/site.test.ts`, `worker.test.ts`, `deploy.test.ts`, `content.test.ts`; the docs job's `docs site` and `MCP Registry entry` steps; `tools/test/registry.test.ts`; seeds `--only AX-07` (five) | green locally and in CI; each seed red when planted, green restored. The deploy itself runs with the release after acceptance (external, below). External: the GitHub Pages redirect site is live (`docs.yml` on `main`, 2026-11-29): `/mostra/errors/MOSTRA_CLI_USAGE`, `/mostra/cli`, `/mostra/guide` and `/mostra/guide/` answer 200 with a meta refresh to the same path on docs.mostradev.com, an unknown path the forwarding 404; the release's `docs (build)` built the site from `v0.23.0` (run 46313839810). External, 2026-11-29: with the token set, the release workflow run by hand on `main` (46319565237) built the site from `v0.23.0` and deployed it to `mostra-docs` (905 files), and `docs.yml` (46319568491) the preview; Mirza attached `docs.mostradev.com`. From outside: pages as HTML with their `Link` to the Markdown copy, `.md` copies as `text/markdown`, `Accept: text/markdown` answered with the copy, q-values honoured, a missing copy a 404 page, a code in lower case redirected, `llms.txt` and its sets, `gallery.json` at 0.23.0 (12 entries), no `noindex` in production and `noindex` on the preview; in Chromium eight pages render, search answers and the console stays clean; a released version's link, `mostra-dev.github.io/mostra/errors/MOSTRA_CLI_USAGE`, reaches the same page on docs.mostradev.com |
| EN-03 | verified | The examples job verifies every template and Skill example and compares both screenshots and both ARIA snapshots with the committed Linux baselines; a second CI run matched the first run's renders (determinism) | CI `examples` job, runs 46171446591 (seven entries matched baselines from run 46168945223), 46192636442 (it caught WP-19's heading change) and 46195632051 (green); `test/unit/compare.test.ts`; seeds `--only EN-03` (three) | green on Linux; the two comparison seeds red when planted and green restored on macOS; the look seed is proven on Linux only; the job green in the merge-group runs of #266 (46280215412) and #282 (46308435375), its comparison exact (24 of 24 screenshots 0.0000% across three runs) |
| KT-09 | verified | Mirza's review of the gallery for "beautiful by default" | the gallery's captures (`tests/baselines/`), the docs site's gallery pages | Mirza's review of the gallery and the templates' captures: accepted (M116, "It all looks good to me") |
| RS-02 | verified | Mirza's review of SPA-mode completeness (the review below); no SPA component marked temporary | the review below | Mirza's review of the SPA-mode review below: accepted (M116) |
| LL-06 | verified | Long-lived templates (`dashboard`, J11; `tasks`, J12) pass verify; the conformance scenarios `longlived.dashboard` (policy none: no submission, state the agent and a viewer write, kept across a new version, `state.changed` alone through a filter) and `longlived.tasks` (two named people and the agent, edits to different fields both applied, an edit to a changed field a conflict that keeps its value, every change attributed) pass against the TypeScript and Rust reference hosts; the gallery's long-lived entries; agent evaluations come with AX-08 (D184) | `vitest --project integration test/integration/kit.test.ts -t long-lived` (conformance); CI `conformance` job (Rust host); `apps/docs` `content.test.ts` "long-lived entries"; seeds `--only LL-06` (two) | green; each seed red when planted, green restored; in the merge-group runs of #266 and #282 |

## SPA-mode review (RS-02)

Checked across the codebase on 2026-11-28 (D19: SPA is permanent and first-class; RSC is additive later):

- **One render mode, complete.** `RenderMode` (`packages/runtime/src/builder/index.ts`) has `spa` as its only implementation, with `build`, `serverEntry`, `dev` and capabilities; the manifest's `mode` accepts only `"spa"` (`packages/protocol/src/manifest.ts`), so `mode: "rsc"` fails closed at parse instead of building something else.
- **Every delivery target works in SPA mode:** the full page (shell and frame), `pages/` routing with history, hash and memory modes per target (AU-09), server functions and durable action runs (D54), live sources, `window.storage`, the `static`, `html`, `snapshot` and `bundle` exports and the MCP App (WP-17, WP-24), web demos (D185), review overlays, teams and the remote server.
- **Nothing is marked temporary or weakened for RSC.** A search of every package's source for "temporary", "for now", "TODO", "FIXME", "rsc" and "server components" finds only file-writing temporaries and the serializer's refusal of React elements, which D19 assigns to the `rsc` mode on purpose (`packages/protocol/src/serializer.ts`).
- **The five seams stand** as WP-08 proved them (RS-01).

## Untested boundaries

- **The zone's HSTS**: on docs.mostradev.com Cloudflare's edge sends the zone's own `Strict-Transport-Security` (`max-age=15552000`) in place of the Worker's (`max-age=31536000; includeSubDomains`, as the preview shows); the zone's policy governs, which is intended.
- **The MCP Registry entry** is validated against the registry's schema, not published: publishing waits for the listings' day and the DNS record (Mirza).
- **Baselines on macOS and Windows:** the examples job compares on Linux only; elsewhere the suite checks `verify` alone.

## Found while building

- **The site's own Markdown links can't be checked as files** (`tools/docs/links.ts` failed on `/remote-servers`): the site's pages are left to the build, which now checks every link of every built page.
- **Starlight's head named `/quickstart.html.md`** as a page's copy (Astro's address of a page built to its own file ends in `.html`): caught by the site test, fixed in `Head.astro` and the Worker.
- **WP-19's #242 left a page with no `h1`**: inside the kit's `Page`, a questionnaire titles itself as a section (`h2`), so a page whose `Page` has no title (the questionnaire template, the Skill's decision example) lost its one top-level heading. The examples job caught it after the merge with `main`, through the ARIA baselines; the page context now holds only under the `Page`'s own title (`@mostra/kit`, patch), with an e2e case and a seed (`--name "demotes the questionnaire"`).
- **The site's Content Security Policy blocked search**: Pagefind compiles WebAssembly, which `script-src` refuses without `'wasm-unsafe-eval'` (found by searching the built site through the real Worker in Chromium; every page then loaded with no console error and the copy button filled the clipboard).
- **`upload-artifact` skipped `tests/baselines/.actual`** as a hidden folder (`include-hidden-files`).
- **The demo template's phone frame overflowed a phone's width**: a grid's automatic column grew with the frame it scales; the column is now `minmax(0,1fr)`.
- **The dashboards showed the clock time** their data loaded, which differed every run; they now say how long ago it loaded ("Updated just now"), the same on every run, and the comparison is exact (the Opus review's findings 2 and 3).
- **The decision's number**: WP-19 merged first with D186 and M110 to M113, so this package's decision is D187 and Mirza's answers M114, every reference renumbered in the merge.
- **A conformance scenario's group** is letters only (`longlived.`), as the kit's ID test requires.
- **The AX-06 seed's anchor** (`files: [...SCAFFOLD_PATHS]`) moved with the scaffold; re-anchored where the files are chosen.

## Review

- **The Claude Opus review** of the final diff (D172 item 0, approved by Mirza in M114), run by Mirza and posted on #266 on 2026-11-29 with ten findings (one P1, two P2, seven P3). Each is fixed, with a test that fails on the old code and a seed planted where the fix holds (each red when planted, green restored), or answered:

| Finding | Severity | What was done | Test, and its seed |
|---|---|---|---|
| 1. Anyone who may push can create a `v*` tag, which the `docs` environment admitted, and a run at a tag uses the tag's own workflow, so it could read the Cloudflare token and deploy anything | P1 | Mirza delegated the choice (M115). Production builds from the release's tag and deploys in the release workflow's `release` environment, which only `main` reaches, as npm's publishing does; `docs.yml` keeps only the preview and the Pages redirect site from `main`; no environment deploys from a tag, the `docs` environment is retired, and `settings.ts verify` reports any environment beyond those listed. D187 items 3 and 4 amended, VERIFIED_FACTS corrected | `tools/test/docs-deploy.test.ts` (where the token can be read: which jobs, environments, triggers, steps); three seeds (a tag trigger, a tag policy, an install beside the token) |
| 2. Blanking every clock time in the ARIA snapshots hid real content (the proposal's slots, the invite's time) | P2 | The ARIA snapshots compare exactly; nothing a page shows changes between runs (finding 3) | `test/unit/compare.test.ts` "a changed time or heading is a change"; seed "the ARIA comparison blanks every time" |
| 3. The dashboards showed the clock time their data loaded, so their screenshots changed every run, held only by the pixel tolerance | P2 | A live page says how long ago it loaded ("Updated just now", "3 min ago", ticking each minute; the time in `dateTime`), the same on every run under verify; the suite prints every screenshot's measured difference, from which the bound is set | the examples job; the two dashboards re-rendered on Linux; `compare.test.ts`; seed "the comparison tolerates any change" |
| 4. The dashboard how-to's `mostra gc --compact-events` lacks the `--before` it needs | P3 | `mostra gc --compact-events --before <cursor>`, with where a cursor comes from. The docs pages' command check parses commands but can't see a rule one flag sets for another, which only the command's run knows | the docs pages' command check |
| 5. The release's dispatch named the tag by its short name, which a branch can shadow | P3 | Gone with finding 1: the release builds from `refs/tags/v<version>` itself and dispatches nothing | `docs-deploy.test.ts` "built from the release's own tag" |
| 6. The preview's token, set on an environment `main` deploys to, can deploy production's Worker too | P3 | Answered in D187 item 4: Cloudflare can't limit a token to one Worker; both tokens now rest on the same protection, reviewed merges to `main` | `docs-deploy.test.ts` (both environments only `main`) |
| 7. The beta switch's comment named a test that doesn't exist, and the sidebar's "(beta)" was outside the test | P3 | The comment names `tools/test/registry.test.ts`, whose list now includes the sidebar | `registry.test.ts`; seed "the sidebar drops the hosted service's beta label" |
| 8. GitHub Pages may answer `/mostra/guide` with the script-only 404, where `guide/` is also a folder | P3 | Every path is written as a file and as a folder's `index.html` | `content.test.ts` "answers as a folder too"; seed "the redirect site answers a folder with the script-only 404" |
| 9. The Worker ignored Accept's q-values, and labelled a missing copy's 404 page as Markdown | P3 | Q-values weighed (a named type before a wildcard at equal weight, Markdown only when named); the Markdown type, and the HTML page's `Link`, only on a found response | `worker.test.ts` two cases; two seeds |
| 10. A broken sentence in `release.yml`'s comment, and `ArtifactCreateParams.title`'s default unchanged for templates | P3 | The comment went with finding 1's rewrite; `title` says a template keeps its own | API report unchanged (a comment) |
- **Copilot** posted no review on #266.
- **CodeQL** opened three threads on #266, each fixed at its root and resolved (`9a656911`): alert 106, comments stripped from the generated references in one pass could leave a `<!--` (now removed until none is left, with a test of the nested case); alert 105, the test's extraction of the 404 page's script matched `<script>` in one case only (it isn't HTML filtering; now any case); alert 107, `server.json` checked and then read (now one read, a missing file answered from its `ENOENT`). After the review's fixes it opened two more: alert 108, the loop of replacements it couldn't see through (now an index-based cut, repeated until no opener is left, with tests of an unclosed and a joined opener), and alert 109, a test's `replace` of one line end (now `replaceAll`).

## CI

- **The baseline** (46148716084, `ci:full`, on the first commit): green.
- **The examples job's first runs** failed only for want of baselines (46168945223), then rendered them; a second run (46171446591) matched the first run's renders for every entry it compared, the demo's re-render excepted after its fix.
- **After the merge with `main`** (WP-19, 46192636442): the examples job caught WP-19's #242 heading change on the questionnaire template and the Skill's decision example (fixed in the kit, above) and its new specimen section (baselines accepted after review).
- **The candidate** (46195632051 on `98401466`, `ci:full`): green on every job and leg, 98 passed and 7 skipped, Windows arm64 and the six-platform release rehearsal included.
- **After the merge with WP-19's closeout and the Opus review's fixes** (46266641195 on `6c1e194c`, `ci:full`): green on every job and leg on its second attempt; the first met #279 (filed), WP-20's `review.spec.ts` waiting 5 s for the shell's `ready` after a reload on Windows x64 Chromium, in code this package doesn't touch. The dashboards' renders matched to four decimals across two runs before their baselines were taken.

## Deviations

- **Ten templates, not nine families**: `panel` added (M114); `prototype or review` is `review`, `inbox or actions` is `inbox`, the team (roster) form is `date-poll` (and `panel`), the hosted-sharing example is `proposal`.
- **The docs site is not built with Mostra** (D187, recorded; PRODUCT, STANDARDS and REPO_STANDARDS corrected).
- **The examples' baselines compare on Linux only**, where they were made; elsewhere the suite checks `verify` alone.

## Issues at the closeout

| Issue | State | What was done |
|---|---|---|
| #279 | Filed, no milestone | WP-20's `review.spec.ts` waits 5 s for the shell's `ready` after a reload; met once on Windows x64 Chromium (run 46266641195) |
| #280 | Filed, no milestone | The live burst's event-loop turns test (AC-08) saw 1 turn in 252 ms once on Windows x64 (run 46273938443) |
| #281 | Filed, no milestone | A SIGKILLed instance's named pipe still answers at once on Windows; met on arm64 (`main`'s nightly 46260866880) and x64 (#282's run 46291550964) |
| #283 | Filed, no milestone | `operator-relay.test.ts`'s test server answered `failed` at start on Linux, its stderr lost (#282's merge group 46302114334) |
| #95, #197 | Open, no milestone | Sightings recorded: a lost navigation on Windows arm64 (`surfaces.spec.ts`), macOS `core` at its deadline |

None is in code this package changed; each stays on no milestone for the next package that touches its code (D155 item 7). Every one was met in a run whose other legs passed, and passed on its re-run.

## Commits and publication

- **Range:** `0e82bfb6..bee65a15` on `main`: the branch `wp/26-templates-gallery-docs` (102 signed-off commits, the last `5bb2c7e7`, with two merges of `origin/main`) and its merge commit `bee65a15` (#266); then the version pull request #282 (`a54bf4f9`).
- **CI:** #266's final head green on every job and leg (46273938443, `ci:full`, its second attempt after #280); its merge-group run 46280215412 green; #282's run 46291550964 green on its second attempt (after #281 and #197), its third merge-group run 46308435375 green (the first met a runner's apt mirror, the second #283 and #95).
- **Publication:** Mostra 0.23.0 by the `Release` workflow (run 46313839810 on `a54bf4f9`, 2026-11-29): the immutable GitHub release `v0.23.0` with the six bundles, their records, `SHA256SUMS` and attestations (13 assets); every package of the release group on npm at 0.23.0 with provenance (`npm view @mostra/cli@0.23.0` names an SLSA provenance attestation and `mcpName: com.mostradev/mostra`); the crate `mostra-host` 0.23.0 on crates.io; the server image `ghcr.io/mostra-dev/mostra-server:0.23.0`; the harness plugin's tag `v0.23.0` in `mostra-dev/mostra-plugin`; the docs site built from the tag (`docs (build)`); its deploy waited for the token and ran by hand on `main` once it was set (46319565237), and `docs.mostradev.com` serves it. The GitHub Pages redirect site deployed from `main` (`docs.yml`, run 46291037143).
- **From outside** (2026-11-29, this Mac, a fresh home on the internal disk, `npx -y @mostra/cli@0.23.0`): `--version` says 0.23.0; `new ./panel --template panel --title …` writes the template with its id, title and notes; `verify` passes it with no error or warning; `docs templates` prints the templates' reference.
- **Repository settings:** the environments `release` and `docs-preview` deploy only from `main`, `github-pages` from `main`; `CLOUDFLARE_ACCOUNT_ID` set on `release` and `docs-preview`; `CLOUDFLARE_API_TOKEN` set by Mirza on both; the `docs` environment (tags `v*`) deleted, and `node tools/github/settings.ts verify` passes.
- **Remaining dirty paths:** none in the repository. Outside it: the session's scratch on the external disk (`/Volumes/Active/wp26-scratch`: CI logs, downloaded renders, review texts) and `/tmp/w26`, `/tmp/w26out` (local homes). Mostra HQ was not written to (D127).

## Next

WP-25, First-party plugins (`docs/design/work-packages/WP-25.md`), then the maintenance unit MT-08 (`MT-08.md`), after which the phase closeout follows (D184). Each in a fresh session from `docs/design/work-packages/PROMPT.md` with its `WORK PACKAGE` line. Mirza's open step from this package: on the listings' day, the MCP Registry's DNS record and publish (`docs/agents/release.md`).
