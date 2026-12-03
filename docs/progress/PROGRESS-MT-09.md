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
