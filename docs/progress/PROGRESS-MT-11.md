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

## Decisions

- **M134** (2026-12-09T17:55Z), Mirza's answers to the session's questions:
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
- **Inside the unit:**
  - The guard also refuses an endpoint that isn't `https:`: the CLI would take such a value as no
    collector at all (`endpointOf`, D140 item 7), so a release built with it would be #383 again.
  - `server.json`'s icon is derived, not typed twice: the registry check names the plugin's own icon
    (`PLUGIN.icon`) at the address its repository serves (`assets/icon.png` on `main`), with the
    PNG's real size, so the entry and the plugin can't drift (the same rule it already keeps for the
    remote MCP server).
  - `versions.ts sync` changes only `server.json`'s version strings and keeps the formatter's layout
    (it rewrote the whole file, which with the icon's one-line `sizes` array would have failed
    `format-lint` on the next version pull request).

## What was built

| Part | Where | What it does |
|---|---|---|
| The release's telemetry endpoint | `.github/workflows/release.yml` (plan job: "A release carries the telemetry endpoint"), `tools/test/ci.test.ts` | A run that publishes stops at the plan, before anything builds, unless the endpoint every build takes is an `https:` address, with an error naming `MOSTRA_RELEASE_TELEMETRY_ENDPOINT`; the test runs the step's own script |
| The registry icon | `server.json`, `tools/registry/check.ts` (`registryIcon`), `tools/plugins/check.ts` (`pngSize` exported) | `icons`: `https://raw.githubusercontent.com/mostra-dev/mostra-plugin/main/assets/icon.png`, `image/png`, `512x512`; the docs job's registry check refuses an entry with no icon, another address, size, type or a second icon |
| Version sync | `tools/release/versions.ts` (`setServerJsonVersion`) | Moves only the version strings; writes the whole entry only when that edit would reach anything else |
| The Glama badge | `README.md` | Glama's 110 × 20 score badge ends the centred badge row, linking to the listing; the text link in "Where it runs" stays |
| The release note | `docs/releases/1.0.1.md`, `.changeset/mt11-telemetry-endpoint.md` | M134's two lines lead the GitHub release; the CLI's changelog carries the telemetry line |
| Playbook | `docs/agents/release.md`, `release-build.yml`'s input description | The endpoint is set and required; every release checks `telemetry status` from a clean home |
| Seeds | `packages/runtime/scripts/prove-seeds.ts` (`--only MT-11`) | Three: the guard, the icon rule, the sync's layout |
| Facts | `docs/design/VERIFIED_FACTS.md` (MT-11) | The registry schema's `icons`, the plugin's icon at its address, Glama's listing and badge, `vars` |

## Evidence

MT-11 owns no requirement (D152): one row per item of its scope, each checked through the real
interface (the release workflow's own step script, the registry check as the docs job runs it, the
CLI built as the release builds it, the published packages from npm on a clean home), with seeded
violations (`node packages/runtime/scripts/prove-seeds.ts --only MT-11`: all 3 red when planted and
green when restored, 2026-12-09). Its checks extend EN-05 (the release pipeline) and AX-10's
registry entry (WP-26).

| Item | State | Check | Command | Result |
|---|---|---|---|---|
| Release builds carry the telemetry endpoint (#383) | validated | The release's path, traced: `vars.MOSTRA_RELEASE_TELEMETRY_ENDPOINT` (set, 2026-12-08T17:39:02Z) → the plan's output → `release-build.yml`'s bundle build and package build (Turbo hashes the variable for the CLI) → tsdown's `define` in `@mostra/cli`; the CLI built that way, from a clean `MOSTRA_CONFIG_DIR`: on with the endpoint (`TZ=America/New_York`), off for `DO_NOT_TRACK=1` (`do-not-track`) and `MOSTRA_TELEMETRY=0` (`variable`), ask-first in `Europe/Berlin`; the plugin built and checked as `plugin-build` runs it, its README naming the endpoint | `MOSTRA_RELEASE_TELEMETRY_ENDPOINT=https://telemetry.mostradev.com/v1/events pnpm exec turbo run build --filter=@mostra/cli`, then `node packages/cli/dist/bin.js telemetry status --json`; `node tools/plugins/cli.ts build --out <dir> --version 1.0.1` and `check` with the variable; `vitest run test/ci.test.ts -t "telemetry endpoint"` in `tools` | `{"enabled":true,"reason":"default","askFirst":false,"endpoint":"https://telemetry.mostradev.com/v1/events",…}`; the three offs as named; plugin check green. **External, after the release:** below |
| The release refuses an empty endpoint (M134) | validated | The plan job's step, run as the release runs it: passes for an `https:` endpoint, fails with `::error::The repository variable MOSTRA_RELEASE_TELEMETRY_ENDPOINT …` for none, empty, `http:`, `https://` alone and a non-URL; it runs after the plan, on the value the builds take, only when the run publishes | `vitest run test/ci.test.ts -t "refuses to publish a release without the telemetry endpoint"` in `tools`; seed `release:` | 1 of 1; the seed (every value accepted) red, then green |
| `server.json` names Mostra's icon (D193 item 2) | validated | The registry check (the docs job's step) on the committed file: valid against the vendored `2025-12-11` schema, identical to the published one; the icon is the plugin's, at its served address, with its real size; refused with no icon, another address, size or type, two icons, and a size the schema refuses; `versions.ts sync` moves only the version strings and keeps the icon and the layout | `node tools/registry/check.ts`; `vitest run test/registry.test.ts test/versions.test.ts` in `tools`; seeds `registry:` | ✓; 15 of 15; both seeds red, then green. The icon's address answers 200 `image/png`, 512 × 512, the bytes of `tools/plugins/assets/icon.png` (VERIFIED_FACTS, MT-11) |
| The Glama badge (D193 item 4) | validated | The badge is the last of the README's centred row, Glama's score badge linking to the listing; the text link in "Where it runs" stays; both addresses answer | `curl -sSL -A Mozilla/5.0 -w '%{http_code} %{content_type}' https://glama.ai/mcp/servers/mostra-dev/mostra` and `…/badges/score.svg` | 200 `text/html`; 200 `image/svg+xml`, 110 × 20 like the row's 20 px badges (a 504 and a TLS error once at 16:37Z, transient) |
| The release note (D193 item 3) | plausible | `docs/releases/1.0.1.md` in M134's words leads the GitHub release (`notes.ts`), the changeset's line in the CLI's changelog | the version pull request's rehearsal (`notes.md` in its `release-packages` artifact); the published release | waits for the version pull request |
| Static gates on the change | validated | format-lint, types, build, boundaries, api, licenses, advisories and docs on the branch; the tools' whole suite | `pnpm check --job format-lint --job types --job build --job boundaries --job api --job docs --job licenses --job advisories`; `vitest run` in `tools` | all eight green (2026-12-09); 228 of 228 |

## Reviews (D80, D172 item 0)

- **Claude Opus 5.5**, through Claude Code's `/code-review`, run by Mirza on `9c096f1f` and posted on
  #389 (2026-12-09): five findings, two important and three nits. Each is fixed with a check that
  fails on the old code (seeds `--only MT-11`, red when planted, green when restored):

| # | Finding | What was done | Check |
|---|---|---|---|
| 1 | Important: a run that publishes only the plugin (npm done, `publish=false`, `plugin=true`) skips the guard, and the plugin's README could say "no usage data" of a CLI that sends some | The guard runs when the plan publishes the packages or the plugin | `ci.test.ts` asserts the condition beside `plugin-build`'s; seed `release: a run that publishes only the plugin…` |
| 2 | Important: the shell glob passes endpoints the CLI refuses (credentials) or reads differently (a stray space) | The step judges the value with the CLI's own `endpointOf` (`packages/cli/src/telemetry/decision.ts`, run by Node.js from the checkout), and requires `https:` and the very address the CLI will use, so a value the URL parser rewrites (`/v1 events` becomes `/v1%20events`, which the CLI *would* send to, a wrong path rather than none) is refused too; the value is never printed, so credentials can't reach the log | `ci.test.ts`: refused for none, empty, `none`, `https://`, `http:`, loopback `http:`, credentials (and the token absent from the output), a space, leading whitespace, upper-case scheme and host; seed `release: a release is published without…` |
| 3 | Nit: the icon comparison depended on key order | `isDeepStrictEqual` | `registry.test.ts`: the icon with its keys reordered passes; seed `registry: … keys in another order…` |
| 4 | Nit: `sync`'s whole-file fallback wrote a layout `format-lint` refuses | The fallback is formatted by the repository's Biome (on stdin, with its configuration); written as given only when Biome can't run, which `format-lint` then reports | `versions.test.ts`: the fallback keeps `"sizes": ["512x512"]` on one line; seed `registry: sync's whole rewrite…` |
| 5 | Nit: a missing plugin icon crashed the check | The read is caught and named as a problem | `registry.test.ts`: the icon removed from the check's root gives "the plugin's icon, can't be read" |

- **Copilot:** no review posted (its quota, as on earlier packages; not a blocker, M134).
