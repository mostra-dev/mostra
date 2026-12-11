# MT-12 progress: Mostra 1.0.2

**Status:** In progress. A maintenance unit (D152, D194) from the `main` that includes 1.0.1 (MT-11,
D193) ([specification](../design/work-packages/MT-12.md)). It owns no requirement of its own: its
evidence table has one row per item of its scope, and the checks it adds extend their owners' rows
(RV-02 and RV-04, the review layer; HY-04 and HY-05, sharing). Its scope is the GitHub milestone
`MT-12` (#392, #394) and the specification's items.

## Baseline

| | |
|---|---|
| Branch | `mt/12-release-1.0.2`, created from `origin/main` |
| Starting `HEAD` | `fd5973b8` (`origin/main`, 2026-12-10: "docs(design): D195 and MT-13, Mostra 1.1.0: the first page, fast on every install path (#404)"), which includes #395 (MT-12's specification with D194 item 4, #394) |
| `git status` | clean |
| Static jobs | `pnpm check --job format-lint --job types --job build --job boundaries --job api --job docs --job licenses --job advisories` on `fd5973b8`, 2026-12-10, after `pnpm install --frozen-lockfile`: all eight green in 174 s (format-lint 173 s, types, build and api 151 s, docs 147 s, boundaries 91 s, advisories 21 s, licenses 14 s) |
| `@mostra/react` | `vitest run` (the `unit` and `browser` projects): 140 of 140 in 16 files |
| Full baseline | The pull request's own `ci:full` runs. `main`'s last nightly (run 48355915252, 2026-12-09, on `061f5e82`) failed only by cancelled macOS legs (no runner, #210), no test failing. A full local `pnpm check` is load-bound on this Mac, as in WP-14 to MT-11 |
| Predecessors | 1.0.1 released (D193, [PROGRESS-MT-11](PROGRESS-MT-11.md) on `origin/main`); no `RECOVERY-MT-12-*.md` |
| Beside it | MT-08 and MT-09 sessions, each on its own checkout |
| Local toolchain | Node 24.22.3 (`.node-version`, through fnm), pnpm 12.22.0, macOS arm64; the checkout on the external disk `Active` |

## Decisions

- **M140** (2026-12-10T18:17Z; numbered after #406 took M139), Mirza's answers to the session's questions, recorded as D194 items
  6 to 10: `format: 2` on every new anchor and the strict reading for an anchor with none of
  `format`, `context` or `stable`; no pin among repeated words whose surrounding text doesn't
  agree; the thread line "Its place wasn't found on this version of the page." and no Show for that
  thread; quick-tunnel shares set up again at a restart as the same person, a later share
  continuing an ended link's person only under five conditions, two warning codes in his words; the
  amendment that 1.0.2 may add warning codes and optional fields; the notes with two more lines.
- **Inside the unit:**
  - **The page's text without whitespace.** The shared text index keeps every character but
    whitespace, and quotes are compared without theirs: an element's quote was read through
    `innerText`, which puts a break between blocks that `textContent` runs together ("Question 3
    Yes No" against "Question 3YesNo"). Selected words are still described exactly as 1.0.1 did,
    read from around the selection only (1,000 random selections on generated pages agree).
  - **"Agrees" means half a side.** Among repeated words a place counts only where at least half
    of one recorded side of the surrounding text agrees: a few characters agree anywhere by chance
    ("keeps" before the same words in two sentences, found by `older-anchors.test.tsx`), and a
    whole side would lose WP-20's case of words moved to a new paragraph.
  - **An element's quote takes its own surroundings.** Earlier writers took the prefix and suffix
    from the words' first place in the page, another element's when the words repeat; that is also
    why an older click anchor needs its words to stand once in the page.
  - **Placed elements are observed by their border box.** `track.test.tsx` found that a
    ResizeObserver on the content box misses an element whose padding grows.
  - **A restored share is a new share row, recorded before the ended one stops.** The new link is
    minted a second short of the ended one's remaining lifetime and recorded with its share in one
    transaction; only then does the ended share stop with `restart`. A first version stopped the
    ended share first and then set the new token's expiry to the ended one's exactly, which the
    token trigger refuses ("a token never changes its grant") whenever the two differ by a
    millisecond: about one restart in four left the person with no link (found by looping
    `share.test.ts` with the supervisor logs kept; 10 of 10 runs clean after the fix, and the test
    now asserts no try failed).
  - **A hand-over gives nothing more than asked.** The link a restart set up again is returned only
    to a share naming no `scopes` or `ttl`: a request for a view-only link must never get back one
    that can answer.
  - **A link several people opened has no person to continue.** Where a host's identity port names
    each opener, several people may open one link (a bearer token); `personOf` answers no one then
    (`share-people.test.ts`).
  - **A tab switched by attributes alone.** The tracker checks, on a change, that an anchor's tab or
    section is still shown before re-reading its box: a kept-mounted panel hidden with `visibility`
    keeps a box (`track.test.tsx`).
  - **Measuring the page at rest.** The end-to-end spec measures the page's own renderer
    (`ProcessTime`), not every renderer process of the browser, and holds script, layout and style
    at rest under 0.1 s in 10 s on every platform (they were exactly 0 in every run).
  - **The size budget.** The lazily loaded review agent counts with `@mostra/react`'s entry (D183
    item 16): 75 → 77 kB with Zod, 52 → 54 kB without (D194 item 9).

## What was built

| Part | Where | What it does |
|---|---|---|
| The page's text, once per change | `packages/react/src/review/text.ts` | One read of the page's text per change of it (`childList`, `characterData`), shared by every anchor: no whitespace, one start offset per text node, a character's place found by reading its node alone; pending observer records taken on every read; `reviewWork` counts reads, resolves and searches |
| The tracker | `packages/react/src/review/agent.ts` (`trackAnchors`) | An anchor is looked for when tracking starts and again only when the text changes; a miss stays a miss until then; scroll and resize re-read the boxes of places found (an element, or words' range); attributes, loads, fonts, transitions and placed elements' border boxes re-read them and look again for places found hidden; no timer |
| Selected words | `anchors.ts` (`describeSelection`, `quoteOfRange`, `surroundingsOf`) | The quote, prefix and suffix read from around the selection, exactly as 1.0.1's whole-page fold gave them; the Comment button offered as the pointer comes up (`watchSelections`), the 150 ms settle kept for selections made without a pointer |
| Older anchors | `anchors.ts` (`olderFormat`, `quotePlaces`, `agreeing`, `findQuote`, `selectionRange`) | `format: 2` on every new anchor (and the shell's and an opaque frame's); no format, context or stable: placed only where the words stand once with all their surrounding text, never by path or box; repeated words need half a side of agreement; an element's quote takes its own surroundings |
| The anchor's format | `packages/protocol/src/review.ts` (`ReviewAnchor.format`), its schemas, the crate's wire types | An optional integer; later formats pass through |
| The thread line | `packages/shell/src/review.tsx`, `words.ts` (`notFound`) | "Its place wasn't found on this version of the page." (and "; the picture shows where it was." beside a picture) where the page reports no place and there is no tab or section to show; no Show for that thread |
| Restarts and re-shares | `packages/runtime/src/share/index.ts` (`reshare`, `handOver`), `share/people.ts` | A quick-tunnel share set up again at a restart, its link bound to the person; returned by the next share once; a later share continuing an ended link's person under `continuable()`'s conditions, else naming each earlier person out of sight |
| Warnings | `packages/protocol/src/diagnostics/codes/share.ts`, `docs/reference/errors/` | `MOSTRA_SHARE_VISITOR_CONTINUED`, `MOSTRA_SHARE_VISITOR_HIDDEN` (warnings, `host`) |
| Tests | `packages/react/test/browser/track.test.tsx`, `selection.test.tsx`, `older-anchors.test.tsx`, `anchors.test.tsx`; `tests/e2e/specs/review-long.spec.ts` (fixture `review-long`), `review-tabs.spec.ts` (fixture `review-stable`); `packages/runtime/test/integration/share.test.ts` | The budget counted, selections against 1.0.1's algorithm, 0.23.0's own anchors, the CPU at rest and the Comment button in Chromium, a pin kept across a version that adds a tab and a component, restarts and re-shares through a real daemon |
| Seeds | `packages/runtime/scripts/prove-seeds.ts` (`--only MT-12`) | 28, each red when planted and green when restored; WP-20's and MT-09's four review seeds re-anchored |
| Notes and docs | `docs/releases/1.0.2.md`, three changesets, `skills/mostra/references/sharing.md`, `apps/docs/.../share-outside.md`, FAILURE_MODEL, INTERFACES, VERIFIED_FACTS, D194 items 6 to 10, both packages' `AGENTS.md` | |

## Evidence

MT-12 owns no requirement (D152): one row per item of its scope, each checked through the real
interface (a real browser, the real gateway, shell and daemon, the published package). Its checks
extend RV-02 and RV-04 (the review layer) and HY-05 (public shares). Seeds: `node
packages/runtime/scripts/prove-seeds.ts --only MT-12`, 28 red when planted and green when restored
(2026-12-10 and, for the review's eight, 2026-12-11; the three end-to-end ones with `MOSTRA_E2E_BROWSER=chromium`); WP-20's and MT-09's
four review seeds re-anchored and proved again.

**The numbers of D194 item 1** (`review-long.spec.ts`, Chromium; this Mac, load average 13 to 17
from other sessions; `numbers.json` in the test's output):

| | 1.0.1's review code | 1.0.2's |
|---|---|---|
| Renderer CPU at rest, 10 s, 20 comments, words on the page | 0.9% | under 1% (3.3% in a run measured before the panel's 20 pictures had drawn; the spec now waits 3 s) |
| Renderer CPU at rest, 10 s, 8 of the 20 passages changed | 80% (main thread 100% busy) | 0.4% (main thread 0.5%) |
| A trivial script call into the frame, 8 changed | 172 s | 0.1 s |
| The shell ready after a reload, 8 changed | 23 s | 1.4 to 2 s |
| The Comment button after the pointer comes up, CPU slowed 4 times | never (the page was frozen; the test timed out) | 70, 88, 168 ms (worst of 3: 168 on a loaded machine) |

| Item | State | Check | Command | Result |
|---|---|---|---|---|
| No work at rest on long pages (#392, D194 item 1) | validated | The tracker on a 300,000-character page with 20 selection anchors, 8 words gone: one read of the text and 20 resolves when tracking starts, then 5 s at rest with no read, resolve, search or report; scroll and an attribute change re-read boxes with no search; a text change is one read and one resolve per anchor and finds a miss again; a pin follows an element whose border box grows and, through its `load`, an image above it, with no timer | `vitest run --project browser test/browser/track.test.tsx` in `packages/react`; seeds `#392:` (8) | 4 of 4 (a tab switched by attributes alone included); 8 seeds red, then green |
| Selections read from around them (D194 item 1) | validated | 1,000 random selections (40 seeded pages of blocks, inline elements, scripts, styles and every kind of whitespace, boundaries at nodes and elements) give the quote, prefix and suffix 1.0.1's whole-page fold gave; on a 2,000-paragraph page a selection reads none of the page's whole text | `vitest run --project browser test/browser/selection.test.tsx`; seed `#392: selecting words…` | 2 of 2 (1,000 compared); seed red, then green |
| The renderer idle and the Comment button prompt, end to end (D194 item 1) | validated | The real daemon, gateway and shell in Chromium: 20 comments by selection, their pictures taken, 10 s at rest; the page published again with 8 passages changed, reloaded, 10 s at rest; a script call; the button three times with the CPU slowed four times; under 5% on Linux CI (`process.platform === "linux"`) | `MOSTRA_E2E_BROWSER=chromium npx playwright test specs/review-long.spec.ts` (`MOSTRA_E2E_MEASURE=1` holds the bound on macOS) | green; the numbers above. Before: red at 80% CPU (the old dist checked out and built) |
| Older comments never pinned elsewhere (D194 items 2, 6, 7) | validated | 0.23.0's own anchors (made by its `anchors.ts` on a Base UI-like tabbed page, recorded in the test) resolved with each of four tabs shown: each lands only on its own place or nowhere (1.0.1 put three on other tabs' words); a structural path through another tab's `Yes` is ignored; a 1.0.2 anchor whose `format` was dropped never lands on a question's `Yes`; a new anchor keeps its pin through an edit 50 characters away and takes none when its sentence is gone and its words stand in two other places; a click anchor's quote takes its own surroundings | `vitest run --project browser test/browser/older-anchors.test.tsx test/browser/anchors.test.tsx`; seeds `D194 item 2:` (5) | 15 of 15; 5 seeds red, then green |
| "Its place wasn't found" (D194 item 7) | validated | End to end: after the page is published again with 8 passages changed, those 8 cards (and only those) say "Its place wasn't found on this version of the page; the picture shows where it was." and show their number without a Show button | `review-long.spec.ts` (Chromium); seed `a thread whose place isn't found says nothing of it` | green; seed red, then green |
| Stable anchors across versions (D194 item 3) | validated | End to end in Chromium, Firefox and WebKit: words selected in "Round 1", the page published again with a tab before it and a component above the paragraph; after a reload the one pin stands on the same words and the card says nothing of a lost place; `review-tabs` (#250, #257) still green | `MOSTRA_E2E_BROWSER=<engine> npx playwright test specs/review-tabs.spec.ts specs/review.spec.ts specs/review-surfaces.spec.ts`; seed `D194 item 3:` | 11 of 11 in each engine; seed (a tab found by its place) red, then green |
| A restart keeps the person (#394, D194 items 4, 8) | validated | Through a real daemon and the test tunnels: a person writes an answer on a public link; the daemon restarts; the ended share stops with `restart`, a new one serves at a new address no later than the old expiry; the next share returns it with `MOSTRA_SHARE_VISITOR_CONTINUED` and opens the person's draft; a further share is a new person, with no warning of its own. A link whose tunnel dies is continued by the next share; after its owner stops it, the next share is a new person and names `--viewer link:<token>` in `MOSTRA_SHARE_VISITOR_HIDDEN`, which gives the person their answer back; of two people's ended links none is continued and both are named | `vitest run test/integration/share.test.ts` in `packages/runtime`, the restart test ten times in a row with no failed try; `vitest run --project unit test/unit/share-people.test.ts`; seeds `#394:` (5) | 29 of 29, 10 of 10, 1 of 1; 5 seeds red, then green |
| The surface stays additive (D194 item 9) | validated | `ReviewAnchor.format` (optional) and two warning codes in the API report, each with a changeset; schemas and the crate's wire types regenerated; the review agent's budget 77 / 54 kB | `pnpm check --job api --job build --job docs`; `cargo run -p mostra-host-codegen -- write` | green |
| Mostra 1.0.2 (D194 items 5, 9, 10) | unverified | The notes and changesets; the release after acceptance | `docs/releases/1.0.2.md` | waits for acceptance |
| Static gates and CI | validated | The branch's static jobs locally; the pull request's `ci:full` run on `23acba88` (the branch with `main`'s #406 merged): every leg on Linux, macOS, Windows x64 and arm64, the six-platform release rehearsal, `review-long` on Linux Chromium under its CPU and work bounds | `pnpm check --job format-lint --job types --job build --job boundaries --job api --job docs --job licenses --job advisories`; run 48664863665 | all eight green, 2026-12-10; 100 jobs green and one failure, #280's live-burst flake on `unit (windows-arm64)` (in code MT-12 doesn't touch; sighting recorded), green when re-run; `ci-ok` and CodeQL pass |

## Reviews (D80, D172 item 0)

- **The session's own review of the full diff** found and fixed, each with a test red on the old
  code and a seed:
  - a restart's new link recorded after the ended share stopped, and its expiry set by an update
    the token trigger refuses: one restart in four left the person with no link (`share.test.ts`,
    now asserting no try failed; 10 of 10 runs clean);
  - the link set up again handed to a share that asked for fewer scopes or another lifetime;
  - a link several people opened continued as the last of them (`share-people.test.ts`);
  - a place in a tab switched by attributes alone kept its pin (`track.test.tsx`);
  - the conformance kit's viewer writing its anchor without `format`, so its crop found no place
    (`ports.capture`, standalone).
- **Claude Opus 5.5** (D172 item 0), run by the maintainer and posted on #405 (2026-12-11T00:09Z):
  seven findings, four important, one older than MT-12, two nits. Each is fixed with a test red on
  the code the review read, and a seed (`prove-seeds.ts --only MT-12 --name "#405 review"`, all
  red when planted and green when restored):

| # | Finding | What was done | Check |
|---|---|---|---|
| 1 | Important: a link a restart set up again is never continued when it ends too: the ended one, recorded as stopping after its successor started, stays "waiting" beside it | A link another share's plan continues no longer waits (`continuable`) | `share.test.ts` "… finding 1": restart, the restored link's tunnel dies, the next share continues the person with their answer |
| 2 | Important: words drawn in upper case (`text-transform`) or after a hidden child lose their pin: the quote came from `innerText`, the reader compared the text nodes | The quote is read from the element's text nodes, as the reader reads the page; the page's text and quotes are compared without case (lower case kept character for character, so offsets hold), so quotes written in upper case before 1.0.2 match | `review-405.test.tsx` "finding 2" (a new quote reads "Plan summary"; an older "PLAN SUMMARY" is placed); two seeds |
| 3 | Important: an element with no text hidden when tracking starts never gets its pin when shown, until the text changes | A review ID, field or path naming an element hidden now gives a hidden place, which an attribute's change looks for again | "finding 3": a field in a `hidden` section, shown by the attribute alone |
| 4 | Important: a hidden copy of the words wins over the shown one | A shown place wins; a hidden one only when none is shown | "finding 4": a menu for phones hidden before the one shown |
| 5 | Older than MT-12: a served frame that finds no words falls back to the stored box | No box when the frame answered no place, unless the anchor names nothing (as on the page) | "finding 5", with an unanswering frame keeping its box as the control |
| 6 | Nit: a quote cut at 160 characters took its suffix from after the whole element | The suffix is read from after the cut | "finding 6": a long first paragraph whose first words repeat later |
| 7 | Nit: a plain share could be handed a link set up again from a view-only one | Handed over only when it carries every scope | `share.test.ts` "… finding 7" |
- **Copilot:** none requested (its quota, as on earlier packages).

## Untested boundaries

- **The numbers on a real person's machine at four times slower:** measured on this Mac under load
  (load average 7 to 17 from other sessions) and asserted on CI's Linux Chromium; CI keeps the
  numbers only when the test fails.
- **Real tunnels:** the restart and re-share checks use the runtime's test tunnels
  (`MOSTRA_TEST_TUNNELS`); a real `cloudflared` after a real daemon restart is the release's
  external check.
- **Comments made by 0.23.0 on Mirza's own pages:** checked with anchors 0.23.0's code wrote on a
  test page; his pages' threads are seen after the release, once republished.
- **A restore that keeps failing:** its giving up after the recovery's tries (about 110 s) isn't
  run in a test; each failing try now leaves the ended share as it was.
- **Firefox and WebKit's CPU at rest:** the long-page spec runs in Chromium only, whose DevTools
  measure the renderer; the other engines run the review suites' behaviour.
