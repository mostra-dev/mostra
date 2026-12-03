# MT-09 progress: the defects before the first release

**Status:** In progress. A maintenance unit beside MT-08 and MT-10 (D188), from the `main` that includes WP-26 (Mostra 0.23.0) ([specification](../design/work-packages/MT-09.md)). It owns no requirement of its own (D152): its evidence table has one row per item of its scope, and the checks it adds extend their owners' rows. Its scope is the GitHub milestone `MT-09`.

## Baseline

| | |
|---|---|
| Branch | `mt/09-defects`, created from `origin/main` |
| Starting `HEAD` | `3484bc2e` (`origin/main`, 2026-11-30: "docs(design): the fixes before the first release run as three units, MT-08 to MT-10 (D188) (#284)") |
| `git status` | clean |
| Static jobs | `pnpm check --job format-lint --job types --job build --job boundaries --job api --job docs --job licenses` on `3484bc2e`, 2026-12-03, after `pnpm install --frozen-lockfile`: all seven green (format-lint 216 s, types, build and api 182 s, docs 177 s, boundaries 117 s, licenses 13 s) |
| Full baseline | `main`'s nightly run 47021380945 on `3484bc2e` (every job but `rust` on Linux and Windows arm64, where `cargo deny` refused the yanked `pin-project-lite` 0.2.17; this unit's first commit takes 0.2.19, M120). A full local `pnpm check` is load-bound on this Mac, as in WP-14 to WP-20 |
| Predecessors | WP-26 done ([PROGRESS-WP-26](PROGRESS-WP-26.md) on `origin/main`, Mostra 0.23.0); no `RECOVERY-MT-09-*.md` |
| Beside it | MT-08 (`mt/08-security`, in another checkout) and MT-10 |
| Local toolchain | Node 24.22.1 (`.node-version`, through fnm), pnpm 12.14.0, macOS 26.2 arm64; the checkout on the external disk `Active` (APFS, `noowners`) |

## Decisions

- **M119** (2026-12-03T14:05:49Z): Mirza started the unit with the assignment prompt and its specification.
- **M120** (2026-12-03T14:43:01Z): Mirza's answers to the session's questions: two pull requests (the launch blockers first: #318, #183, #232, #287, #288, #289); the yanked crate bumped first; the issues added to the milestone after the specification taken in as he set out; #232's shape with four conditions; #222's 8 s that never delays the first paint; #270, #271 and `MOSTRA_SUBMIT_ONCE_SHARED` as proposed; the prose in one batch, the MCP instructions and `artifact_open`'s and `artifact_wait`'s descriptions first; D190 for this unit.
- **D190** (items 1 to 4 so far): the scope and order, a link for one person naming them on the roster (#183), one person's link inline as a card (#318), and shared state across a share (#232).

## What was built

| Part | Where | What it does |
|---|---|---|
| The yanked crate | `Cargo.lock` | `pin-project-lite` 0.2.19 (`cargo deny` green) |
| A link for one person (#183) | `packages/mcp/src/tools.ts`, `packages/runtime/src/interaction/wait.ts`, `packages/protocol/src/diagnostics/codes/team.ts` | `artifact_open` with `viewer` mints through `roster/add`; `submitted:all` on an artifact nobody is expected to answer is `MOSTRA_TEAM_ROSTER_EMPTY` |
| One person's link inline (#318) | `packages/mcp/src/loader.ts`, `packages/protocol/src/mcp-apps.ts` | A card with the person's link to copy, and "Show the page here" through the owner's own link (`McpAppHandles.preview`) |
| Shared state across a share (#232) | `packages/protocol/src/methods/hosted/{push,release}.ts`, `share/start.ts`; `packages/runtime/src/{interaction/fields.ts,server/hosted.ts,link/manager.ts,share/index.ts,ledger/migrations.ts}`; `packages/cli/src/commands/sharing.ts` | The state carried with the first push, handed back by `hosted/release` in one hosted transaction, one home at a time (`MOSTRA_REMOTE_STATE_ELSEWHERE`), refused when it can't be carried (`MOSTRA_REMOTE_STATE_NOT_CARRIED`), `--keep-hosted-state`; ledger migration 21 |
| Links only this computer opens (#287, #297) | `packages/cli/src/commands/{shared,authoring,team,viewing}.ts`, `packages/protocol/src/diagnostics/codes/share.ts` | `publish`, `roster add` and `open --viewer` warn (`MOSTRA_SHARE_LINKS_LOCAL`), naming the idle exit while no login service runs; `roster add` names the share command instead of "send" |
| Error events without an error (#288) | `packages/verify/src/{recorder,observe}.ts` | Named by message and place; the ResizeObserver loop notice a hint |
| A page opening (#289) | `packages/shell/{index.html,src/chrome.tsx,src/viewer.tsx,src/shell.tsx,src/shell.css,src/words.ts}` | "Opening the page…" with a spinner over the frame from the shell document's first paint until the page is ready (pictures: `docs/progress/evidence/mt-09/`) |
| Dossier | D190, M119, M120; INTERFACES §12 and §18.2; DATA_MODEL §7.2; FAILURE_MODEL §11.2; VERIFIED_FACTS (MT-09); the runtime's `AGENTS.md` | |

## Evidence

MT-09 owns no requirement (D152): one row per item of its scope, each checked through the real interface (a real `mostra-runtime server` and real owner daemons, the CLI's built binary, the MCP server over a real daemon, Playwright against the real gateway and shell), with seeded violations (`node packages/runtime/scripts/prove-seeds.ts --only MT-09 --name "<issue>"`) red when planted and green when restored. Its checks extend the rows of MC-02 (the MCP tools), CO-01 and CO-02 (the roster and its waits), RM-02 (sharing to a server), AX-04 (verify) and SH-02 (the shell).

### The launch blockers (the first pull request)

| Item | State | Check | Command | Result |
|---|---|---|---|---|
| #318: one person's link inline | verified | The loader shows a link made for one person as a card (whose link, the link to copy, "Show the page here"), never opening the person's link; "Show the page here" opens the owner's own link; the tool's answer says whose link it is and, for a loopback link, that it opens only on this computer | `vitest run` in `packages/mcp` (`apps.test.ts`, `server.test.ts`); seeds `#318`, `#287: a link on this computer's own address…`, and MC-02's three re-anchored | 68 of 68; 5 seeds red, then green |
| #183: people named on the roster, and waits for them | verified | Through a real daemon: `artifact_wait` with `submitted:all` on an artifact nobody is expected to answer is refused with `MOSTRA_TEAM_ROSTER_EMPTY`; `artifact_open` with `viewer` twice names two people (`mostra roster get`), the same `ref` again gives the same link, and `submitted:all` is satisfied once both submitted, with `roster.completed` naming both | `vitest --project integration test/integration/mcp.test.ts` in `packages/cli`; `vitest --project unit team.test.ts` in `packages/runtime`; seeds `#183` | passes; 2 seeds red, then green |
| #232: shared state across a share | verified | Through the CLI, a real `mostra-runtime server` and a home signed in by the device grant: `share --cloud` keeps the revision and values `state get` showed; a change while shared lands on the hosted copy; a `state set` raced against `share stop` is either in the home after the stop or refused with `MOSTRA_REMOTE_STATE_ELSEWHERE`, never lost; after the stop the home reads and writes its own state with the server down; a second share carries the newer state, revision and all; its link expires and the state stays hosted; `share stop <artifact>` hands it back then. Unit: an exact replace and a deletion with its event, a snapshot behind the home's taking a new revision, the refusals while hosted and after the hand-back, viewers' drafts untouched. The remote and remote-access groups pass with it | `vitest --project integration test/integration/share-state.test.ts` in `packages/cli`; `vitest --project unit share-state.test.ts` in `packages/runtime`; `MOSTRA_TEST_GROUP=remote` and `remote-access` integration groups; seeds `#232` | passes; 6 seeds red, then green; remote 82 tests (with one fix found by it: a seed the server refuses no longer marks the version refused for good), remote-access 104 |
| #287 and #297: links only this computer opens | verified | `mostra publish`, `mostra roster add` and `mostra open --viewer` warn with `MOSTRA_SHARE_LINKS_LOCAL` (stderr and `--json`'s `warnings`), saying the links stop after 30 idle minutes while no login service runs and naming `mostra daemon install`; `roster add` no longer says "Send each person their own link" and names `mostra share <artifact> --cloud --respondent ada,ben`; the owner's own link opened here gets no warning | `vitest --project integration test/integration/share-state.test.ts -t "links only this computer opens"` in `packages/cli`; seeds `#287`, `#297` | passes; 3 seeds red, then green |
| #288: an error event with no error | verified | A page whose `ResizeObserver` grows the box it observes passes `verify` with a hint naming the loop, and no diagnostic reads "null"; an error event dispatched with no error object is a page error named by its message | `MOSTRA_TEST_GROUP=verify vitest --project integration test/integration/verify.test.ts -t "#288"` in `packages/runtime`; seeds `#288` | passes; 2 seeds red, then green |
| #289: a page opening | verified | With the page's own scripts held back 4 s, the shell's document carries the sign before its scripts run, it fades in within 300 ms, says "Opening the page…", stays until the shell is ready and is gone after it, with the page's field there; Chromium, Firefox and WebKit. Pictures in light and dark | `MOSTRA_E2E_BROWSER=<engine> playwright test specs/client.spec.ts -g "#289"` in `tests/e2e`; seeds `#289` | passes in three engines; 3 seeds red, then green (Chromium) |

## Reviews (D80, D172 item 0)

### The launch blockers' pull request (#321)

- **Claude Opus (Claude Code review)**, run by Mirza on `747045a1` with the prompt in `temp/mt09/opus-review-prompt.md` (part 1 of 2 named in it), posted on #321: ten findings, seven of them "normal", two nits and one pre-existing. Each is fixed with a check that fails on the old code and a seed planted where the fix holds (`prove-seeds.ts --only MT-09 --name "review"`: all seven, and the re-anchored #297 seed, red when planted and green when restored), or answered:

| # | Finding | What was done | Check, and its seed |
|---|---|---|---|
| 1 | `share --cloud --keep-hosted-state` after a stop sends no seed, so the hand-back stays and neither home takes writes | Keeping the hosted state sends the hosted copy's own state back as the seed: hosting resumes with nothing changed and the hand-back ends (D190 item 4) | `share-state.test.ts` "when a share goes wrong" (a write after `--keep-hosted-state` lands, the hosted values kept); seed "review 1" |
| 2 | A share whose `view/url` fails after `host()` leaves the state moved with no share | `mint` ends the hosting it began and brings the state home when the link can't be minted; should that fail, the artifact stays hosted and reachable until `share stop` of it | the same test (an operator's `limits` refusing `link`: the share refused, the home then takes a write with the server down); seed "review 2" |
| 3 | `artifact_open` with `viewer` and `open: true` on a hosted artifact asks this home to launch the server's token | A token this home doesn't know (a hosted personal link) opens as itself through the browser port's private page, so D140's reason holds: never on a command line | `packages/mcp/test/server.test.ts` "finding 3"; seed "review 3" |
| 4 | Against a server older than this release, `release` returns false and hosting stays, refusing the home's local writes | Answered: with an older server the state's one home stays the hosted copy, as every share before this release kept it; `mostra state` and server code keep acting there, nothing is lost, and the stop revokes the link as before. Taking the state home without the server's one transaction could drop writes made through links still open, which #232 forbids. The refusal's message now names where the state lives, that `mostra share stop <artifact>` brings it home, and that an older server keeps it until it is updated | the message in `refuseElsewhere`; D190 item 4 and FAILURE_MODEL §11.2 |
| 5 | `share stop <artifact>` fails when a server it is still hosted on can't be reached | Bringing home the state of an artifact no active share holds is best effort: the asked shares stop, and an unreachable server keeps the state, reachable and consistent, until a later stop of the artifact | the same test (`share stop <artifact>` with the server down answers ok; once it is back, a second stop hands the state home); seed "review 5" |
| 6 | `roster/add` reuses a person's link that expires sooner than asked | A link is reused only while it lives at least as long from now as asked (a minute's slack), or never expires when no lifetime is asked (D190 item 8) | `runtime/test/integration/team.test.ts` "re-added respondent" (`30d` after `7d` mints anew, `1d` after `30d` keeps it); seed "review 6" |
| 7 | `refuseElsewhere` counts a hosting row with no route (a share that never finished), which nothing forwards to | Such rows, left by a process stopped mid-share or a release before this one, are dropped at start with their first push (D190 item 4) | the same test (an unfinished row planted in a stopped daemon's ledger; the home takes a write after the restart); seed "review 7" |
| 8 | The loopback check is written three times and disagrees with the runtime's about `*.localhost` | One rule, `isLoopbackHost` and `isLoopbackUrl` in `@mostra/protocol`, used by the runtime, the CLI and the MCP tools; the loader's script, which runs alone, writes the same rule out | `packages/protocol/test/hygiene.test.ts` "own addresses"; seed "review 8" |
| 9 | `localLinksWarning` spawns `mostra-runtime service status` on every local publish | The daemon reports it itself: `instance/status` gains `idleExits` (no `--always-on`, no login service), read over the open session | `share-state.test.ts` "links only this computer opens" ("30 idle minutes" from `idleExits`); the #297 seed re-anchored on it |
| 10 | Pre-existing: an artifact shared to two servers has two homes for its state | Answered and filed as #322 (D165 allows several servers; since #321 the second server starts from the first's state rather than empty, and nothing else changed) | #322 |

- **Copilot** posted no review on #321 (a draft pull request).
