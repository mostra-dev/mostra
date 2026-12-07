# MT-08 progress: the security fixes before the first release

**Status:** Done. Accepted by Mirza on 2026-12-06 (12:21:56Z: "Accepted!"), with its words (00:39:14Z) and after the independent review's fixes; merged to `main` through the merge queue as `b1b0287` (#314). It ships in the release that carries MT-08, MT-09 and MT-10 (MT-10's, 0.24.0), which publishes its five advisories (Publication, below). A maintenance unit (D152, D188) beside MT-09 and MT-10 ([specification](../design/work-packages/MT-08.md)); it owns no requirement of its own, and the checks it adds extend their owners' rows. Its scope was five private security advisories and the access-control regression suite `tests/security/`. Until the release publishes the advisories, this report, the commits and the pull request describe each fix without the way to exploit it.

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

- **M118** (2026-11-30): Mirza's answers to the session's question set (14:03:43Z), his correction of the second (15:11:20Z) and a note on it (15:44:33Z), recorded as D189. Every critical and high finding fixed, with the cheap mediums and lows; the rest filed, each checked to be medium or low by its own finding. A chat app's pages are built only on a machine whose owner allowed it (`--authoring`, never set by the server); after the correction, a machine an operator runs builds a chat app's pages that run nothing of their own, so a person with only a chat app keeps making pages and nothing a page brings runs on shared infrastructure ("an extra step, not a lost feature"); per the note, a page that needs no machine is no problem whatever the person's machine is doing. The device page names the machine and the approver ticks the default. "Verified" only beside what the provider verified. Tally counts in batches of five, which an author may lower to one, the owner seeing every answer. Hosted frames get no powerful features (tenant isolation). A host the operator supplies offers no sign-in. Page text normalized and kept apart from the shell's words. The bounds as proposed, with 300 new anonymous viewers an hour. The sixth advisory filed. The credit "Found by an independent security review of Mostra commissioned by the maintainer". No deadline.
- **2026-12-06T00:39:14Z**: Mirza accepted the unit's words (`temp/mt08/words-for-review.md`, every string the diff adds for people and agents, D149) and delegated what to do about an event the operator refuses for good. Decided: set it aside in the release (D189 item 11), since an anonymous visitor's oversized answer would otherwise stop its page's home's events for good; an outage still keeps everything waiting.
- **2026-12-06T12:21:56Z**: Mirza accepted the unit; at 22:25:33Z he approved carrying the closeout through to the end without waiting on him.
- **Delegated** (M118's "I trust you to make the most robust … decision"): the authoring modes and their routing (D189 item 2), what `browser` mode refuses and the egress guard (item 3), the operating layer's side written as a request (mostra-cloud#86, for CP-07), `bindingFrameBytes` at 32 MiB rather than 16 (item 11: a relayed result batch may be 16 MiB before its envelope, D131).

## What was built

| Part | Where | What it does |
|---|---|---|
| Authoring modes and routing (the critical) | `link/manager.ts`, `link/author.ts`, `server/authoring.ts`, `server/mcp.ts`, `publish/page-code.ts`, `deps/index.ts`, `verify/egress.ts`, `net/`; ledger migration 22, directory migration 8 | `full`, `browser`, `off` per link, kept by the instance; a page built where it was made, a new one on the person's chosen machine or an operator's; `browser` refuses what runs code before it builds; verify's and crops' browser behind an egress guard |
| Relay scoping | `link/relay.ts`, `actions/index.ts`, `server/relay.ts` | Calls, cancels and reconciles only for the asking server's artifacts; latest version's rule; waiting runs judged again; no stack to viewers |
| Sign-in and device linking | `server/auth.ts`, `api.ts`, `pages.ts`, `authorize.ts`, `oauth-clients.ts`, `index.ts`, `hosted-pages.ts` | Two-step device page, indexed codes and their bounds; bounded `state`; no redirect for self-named clients' early errors; general metadata refusals; no page sign-in on operator hosts |
| Bounds | `server/bounds.ts`, `config.ts`, `readers.ts`, `sweep.ts`, `hosted.ts`, `operator.ts`, `api.ts`, `interaction/fields.ts`, `interaction/review.ts`, `review/index.ts`, `interaction/ephemeral.ts`, `gateway/routes.ts` | Every bound a setting with a default and a named refusal; slow readers dropped; files collected; per-home event order; draft events as digests, read with values by their own page |
| Page access | `gateway/capabilities.ts`, `gateway/routes.ts`, `gateway/browser.ts`, `gateway/app.ts`, `interaction/tally.ts`, `live/index.ts`, `publish/publisher.ts` | Wrong secrets per address and route; quarantine on every session route; tallies in batches; `mostra run --into-existing` |
| The shell | `packages/shell/src/{viewer,chrome,model,focus,words}.ts(x)`, `shell.css`, `gateway/worker.ts`, `gateway/http.ts`, `protocol/src/bridge.ts` | No powerful features for hosted frames; worker signs frame navigations only; checked Submit labels, "From the page"; dialogs hold the keyboard; the bridge's budget; twenty blockers listed; the sender line's handle |
| The access-control suite | `tests/security/` (`@mostra/security`), `tests/e2e/specs/isolation.spec.ts` | 24 properties against real servers, run by `hygiene`; the link's secret in no URL or `Referer` |
| Diagnostics | `@mostra/protocol` | `MOSTRA_REMOTE_AUTHORING_OFF`, `MOSTRA_REMOTE_PAGE_RUNS_CODE`, `MOSTRA_REMOTE_STORAGE_FULL`, `MOSTRA_ARTIFACT_EXISTS`, with their pages |
| Dossier and docs | D189, M118; INTERFACES §5, §9, §18; DATA_MODEL §7; FAILURE_MODEL §11.3; REPO_STANDARDS; VERIFIED_FACTS (MT-08); `SECURITY.md`; the docs site's security model; the self-hosting page; the Skill; three `AGENTS.md`; `.changeset/mt08-security.md` | |
| The operating layer's side | mostra-cloud#86 (`docs/requests/MT-08-OPERATOR-SIDE.md`) | What CP-07 does: chat-app authoring back on the owner host, its egress firewall, the reviewer's sign-in, the events feed, the cell's bounds, invitation mail |

## Evidence

MT-08 owns no requirement (D152): one row per advisory finding, each closed through the real interface (a real `mostra-runtime server` with its fake providers and the fixture operator module, real owner daemons, pages through the real front, gateway and shell, the shell in real browsers), with a test red on the old code: its seeds (`node packages/runtime/scripts/prove-seeds.ts --only MT-08 --name "<finding>:"`) are red when planted and green when restored. Its checks extend RM-03's, MC-04's, HY-01's, HY-08's, HY-09's, RM-07's, RM-08's, RM-09's and AC-03's rows.

| Item | State | Check | Command | Result |
|---|---|---|---|---|
| AJ-03 (critical): authoring on an operator's machine | verified | An operator-keyed machine builds, verifies and publishes a page that runs nothing of its own; refuses server code before any of it runs, a live source, a stylesheet loading code, a demo build, a package outside the kit and the four templates that run code; builds nothing from outside the page's own files (a file the build reads as CSS by a bare name or a script's query too; images and scripts that merely hold an at-rule's characters build; a stylesheet's import, URL, scanned source or composed file, a script's imports, references and globs, a module's asset URL, a `tsconfig.json` or `package.json`, in any spelling, every template and Skill example still taken); verify's browser reaches nothing of the machine's network; a key-linked machine is never the default | `vitest --project integration authoring.test.ts`; `page-code.test.ts`, `egress.test.ts`, `authoring-route.test.ts` (unit); `operator.test.ts` | 10 + 12 + 3 + 4 pass; 14 seeds red, then green |
| AJ-39 (medium): demo builds | verified | A demo build on a `browser` machine is refused before it runs | `authoring.test.ts -t "demo build"` | pass; in AJ-03's seeds |
| AJ-40 (high): authoring on a person's machine | verified | A machine whose owner didn't turn authoring on refuses every authoring step, whatever a server claims (a played hostile server); `--authoring` turns it on; a chat app's consent names the machine that builds its pages, only when one does | `owner-guard.test.ts`; `authoring.test.ts -t "chosen machine\|consent"` | pass; 2 seeds red, then green |
| AJ-41 (medium): a relayed call into another artifact | verified | A call naming another artifact's version is refused; the hosted artifact's own runs | `owner-guard.test.ts -t AJ-41` | pass; seed red, then green |
| AJ-42 (medium): authoring paths | verified | A link inside the workspace to a directory not made yet writes nothing outside it | `owner-author.test.ts -t AJ-42` (unit) | pass; seed red, then green |
| AJ-43 (low): relay cancel, reconcile, checks | verified | One linked server reads, cancels and starts none of another's runs; an unknown function is refused before recording | `owner-guard.test.ts -t AJ-43` | pass; 3 seeds red, then green. Residual filed: #333 |
| AJ-65 (medium): a bundle over an existing artifact | verified | Refused with `MOSTRA_ARTIFACT_EXISTS` unless `--into-existing` | `bundle.test.ts -t AJ-65`; CLI `contract.test.ts` | pass; seed red, then green |
| AJ-11 (high): live keys | verified | Only declared keys reach the owner; a view follows at most `liveKeysPerView` | `relay.test.ts -t AJ-11`; `ephemeral.test.ts` | pass; 2 seeds red, then green |
| AJ-56 (high): drafts | verified | A write past `draftBytesPerArtifact` is 507 naming it, a shrinking write never; events keep digests, the page reads values | `storage-bounds.test.ts -t AJ-56` | pass; 3 seeds red, then green |
| AJ-57 (high): ledger growth | verified | Past `ledgerBytesPerHome` what stores is 507, the page still opens | `storage-bounds.test.ts -t AJ-57` | pass; seed red, then green |
| AJ-60 (high): unread answers | verified | An unread answer drops its connection after `slowReaderSeconds`; one address's unread bytes bounded | `storage-bounds.test.ts -t AJ-60`; `readers.test.ts` | pass; 3 seeds red, then green |
| AJ-36 (high): comments | verified | Past `threadsPerArtifact` or `commentBytesPerArtifact`, 507 naming them | `storage-bounds.test.ts -t AJ-36` | pass; 2 seeds red, then green |
| AJ-37 (high): crops | verified | A crop past `cropBytes`, or not a whole PNG, isn't kept | `storage-bounds.test.ts -t AJ-37`; `cropper.test.ts` | pass; 4 seeds red, then green |
| AJ-38 (medium): crop renders | verified | Bounded with threads (AJ-36): one crop per thread | as AJ-36 | in AJ-36's seeds |
| AJ-59 (high): MCP batches | verified | A batch is refused before any `limits` call or dispatch | `mcp-bounds.test.ts -t AJ-59` | pass; seed red, then green |
| AJ-09 (high): push rounds | verified | A later round of a version with other files is refused while its push is under way; once that push was left (ten minutes), a rebuilt output of the version pushes afresh; `limits` hears each round's `outputDigest` | `binding.test.ts -t AJ-09`; `operator.test.ts -t "names the version being pushed"` | pass; 3 seeds red, then green |
| AJ-14 (high): anonymous views | verified | Past `newAnonymousViewers`, visitors from one address are metered as one | `storage-bounds.test.ts -t AJ-14` | pass; seed red, then green |
| AJ-22 (medium): unreferenced files | verified | A removed page's files are collected once no home names them; an upload of bytes the server holds leaves the stored file as it is (Windows refuses replacing one being read) and no copy beside it | `storage-bounds.test.ts -t AJ-22`; `binding.test.ts -t RM-03` | pass; 2 seeds red, then green |
| AJ-44 (high): the event feed | verified | One home's refused event holds back only that home; an event the operator refuses five times while taking others, or refuses for good (`OperatorRefusal`), is set aside and holds back nothing, is tried no more, and is listed and sent again through the handle | `storage-bounds.test.ts -t AJ-44` | pass, 2 tests, and `operator-events.test.ts` (unit: 600 events of one home behind its refused first hold back no other home's); 5 seeds red, then green |
| AJ-62 (medium): abandoned listens | verified | A listen stream its client left ends | `mcp-bounds.test.ts -t AJ-62` | pass; seed red, then green |
| AJ-63 (medium): bindings and MCP concurrency | verified | Past `bindingsPerAccount` 429, twelve dials at once included; a message past `bindingFrameBytes` closes 1009; `mcpRequestsPerAccount` at once | `binding.test.ts -t AJ-63`; `mcp-bounds.test.ts -t AJ-63` | pass; 4 seeds red, then green |
| AJ-06 (high): a label top-level | verified | A label opened in a tab of its own serves nothing; no popup escapes the sandbox | `isolation.spec.ts` (Chromium, Firefox, WebKit) | pass; seed red, then green |
| AJ-07 (high): fullscreen | verified | The hosted frame's fullscreen is refused; `Permissions-Policy` says so | `isolation.spec.ts` | pass; seed red, then green |
| AJ-08 (high): shared grants | verified | Location and the other powerful features refused to the hosted frame | `isolation.spec.ts` | pass; seed red, then green |
| AJ-48 (high): the sender line | verified | "Verified" only beside a provider's handle; Google without a mark | `signin-facts.test.ts`; shell `sender.test.ts` | pass; 3 seeds red, then green |
| AJ-49 (medium): focus | verified | What a person types into the report stays in the shell while the page takes focus | `isolation.spec.ts -g AJ-49` | pass in three engines (WebKit residual #332); seed red, then green |
| AJ-50 (medium): page text in the trusted zone | verified | Submit labels checked after NFKC; the confirmation under "From the page" | `isolation.spec.ts -g AJ-50`; shell `page-words.test.ts` | pass; 6 seeds red, then green |
| AJ-51 (medium): bridge floods | verified | The report opens during a flood; what the frame sends past the shell's budget is read in a later second, unread until then and in order, up to its bound, so a slow device loses none of a page's messages and a flood costs nothing it holds back | `isolation.spec.ts -g AJ-51`; protocol `bridge.test.ts -t budget` | pass; 3 seeds red, then green |
| AJ-53 (low): sandbox tokens, problem panel | verified | No custom-protocol navigation; twenty blockers listed | `isolation.spec.ts` | pass; 2 seeds red, then green. The rest filed: #329 |
| AJ-52 (medium): the suffix list | blocked | The operator's step | filed: #328 | external |
| AJ-04 (high): lockout | verified | Wrong secrets from one address hold back only it, an IPv6 client by its /64 (the new-viewer pool of AJ-14 keyed the same way) | `page-access.test.ts -t AJ-04` | pass, 2 tests; 2 seeds red, then green |
| AJ-05 (high): quarantine of open pages | verified | An open page takes no answer once taken down | `page-access.test.ts -t AJ-05` | pass; seed red, then green |
| AJ-45 (high): tally | verified | Viewers' counts move only at a batch's end; the owner's every answer; a tally kept before the upgrade shows its counts at its revision | `tally.test.ts`, `tally-upgrade.test.ts` (unit); `hosted.test.ts` | pass; 3 seeds red, then green |
| AJ-23 (medium): version-chosen policy | verified | An older version's looser rule doesn't outlive the newer | `page-access.test.ts -t AJ-23` | pass; seed red, then green |
| AJ-24 (medium): runs after a pause | verified | A waiting run paused since never reaches the owner | `page-access.test.ts -t AJ-24` | pass; seed red, then green |
| AJ-25 (medium): stacks | verified | A page reads a failed run's message, never the stack | `page-access.test.ts -t AJ-25` | pass; seed red, then green |
| AJ-18 (high, runtime half): invitation sender | verified | The operator receives the sender's verified handle, never the name as verified | `signin-facts.test.ts -t invitation` | pass; in AJ-48's seeds. The mail is the operator's (mostra-cloud#86) |
| AJ-46 (low), AJ-47 (low) | unverified | Filed: #327; AJ-47 kept in its private advisory until the release | | |
| AJ-17 (high): device phishing | verified | The machine named before linking; default only on the person's tick | `signin-guards.test.ts -t AJ-17` | pass; 2 seeds red, then green |
| AJ-12 (high): device-code flood | verified | Creation bounded per address and server-wide; codes found by index | `signin-guards.test.ts -t AJ-12` | pass; seed red, then green |
| AJ-27 (medium): user-code guessing | verified | Wrong codes bounded per address and account; a right one never counted | `signin-guards.test.ts -t AJ-27` | pass; seed red, then green |
| AJ-15 (medium): open redirect | verified | No redirect to a self-named client before the person acted | `signin-guards.test.ts -t AJ-15` | pass; 2 seeds red, then green |
| AJ-58 (high): unbounded state | verified | `state` over 512 bytes refused, nothing kept | `signin-guards.test.ts -t AJ-58` | pass; seed red, then green |
| AJ-34 (low): development page | verified | Served for the development provider alone | `signin-guards.test.ts -t AJ-34` | pass; seed red, then green |
| AJ-16 (medium): resolver answers | verified | A refusal says nothing of the resolver | `signin-guards.test.ts -t AJ-16` | pass; seed red, then green |
| AJ-28 (medium): custom domains | verified | No page sign-in on an operator's host | `operator.test.ts -t AJ-28` | pass; 2 seeds red, then green |
| AJ-55 (low), AJ-64 (low) | unverified | AJ-55 is the operator's; AJ-64 filed: #330 | | |
| The access-control suite | verified | 24 properties, each named for what it holds, against real servers; the link's secret in no URL or `Referer` (e2e) | `pnpm --filter @mostra/security test:hygiene`; `isolation.spec.ts -g secret` | 24 pass; 5 seeds red, then green; a cross-account property is held by each home's own ledger (a guard) |

## Candidate checks

- **CI with `ci:full`** on `5259a553` (run 47566832406; `origin/main` with Mostra 0.23.1 merged in at `e3526f59`): every job green on every leg the first time, 97 of 97 (Linux, macOS, Windows x64 and arm64, every engine's e2e, examples, conformance, rust, the six-platform release rehearsal; `tests/security`'s 24 cases in the `hygiene` legs); the retry twins skipped, none needed.
- **After the independent review's fixes**, on `3ad81e04` (run 47601981033, `ci:full`): every job green on every leg the first time again, 97 of 97.
- **After merging `main` again** (MT-09's second part and MT-10's fixes, `c7e6a268`; the verify browser's switches, the operator handle and the size budgets kept from both sides, both browser-switch seeds re-anchored): run 47630919949 (`ci:full`), every job green on every leg the first time, 97 of 97; locally the runtime's unit suite (546), the `remote`, `remote-access`, `extensions` and `conformance` groups (92, 123, 90, 20), `tests/security` (24), and the protocol, shell, verify and CLI units passed.
- **Locally**, on the merged head: `pnpm check --job format-lint --job types --job build --job boundaries --job api --job docs` green; `prove-seeds.ts --anchors` plants all 1,236 seeds, and every MT-08 seed is red when planted and green when restored; `evidence_matrix.py --check` and `wp_specs.py --check` pass.
- **The CI runs before it** found the defects listed under the session's review (the bridge's budget, verify's settle, the unread-answer watch, the AJ-60 client, two size budgets, two integration groups' deadlines) and three cases in code MT-08 doesn't change that passed on their next run: React's live-burst turns (AC-08, Windows arm64, recorded on #280), the inbox's double click (AC-03, Linux WebKit) and a frame-reload case (Windows arm64).

## Reviews (D80, D172 item 0)

- **The session's own review** of its diff found, and fixed with tests and seeds red on the old code:
  - a `browser`-only page drawn in verify behind the egress guard could still send UDP to the machine's own network with WebRTC, which no HTTP proxy carries (a STUN request reached a loopback port, 13 packets): the verify browser's WebRTC now uses only connections through a context's proxy (`authoring.test.ts -t WebRTC`, seed);
  - a `browser`-only page could still name a file outside its own in a stylesheet's `@import` (Tailwind's and Vite's own resolvers read it, past the module-resolution guard), which loaded a JavaScript module from another directory on the operator's machine; likewise a stylesheet's `url()`, Tailwind's `source(…)`, a CSS module's `composes`, a script's imports, triple-slash references (which the type check reads) and `import.meta.glob` patterns, a module's `new URL(…, import.meta.url)`, and a `tsconfig.json`'s or `package.json`'s paths. Each is refused before the build, in every spelling CSS, JavaScript and JSON allow, and every template and Skill example still passes (`page-code.ts`, `page-code.test.ts`, `authoring.test.ts`, 8 seeds);
  - the hosted draft events' digests (AJ-56) reached the page and the shell too, whose required-answer check and every version's runtime read values: a page now reads its own draft's events with the values its draft holds (`withDraftValues`, found by CI's hosted sign-out and keyboard surfaces);
  - the "From the page" quote scrolled without being reachable by keyboard (axe `scrollable-region-focusable` at 390 px);
  - the bridge's budget (AJ-51) dropped what the frame sent past it, which on a slow device (a Windows Firefox runner) dropped the page's own readiness: the shell never got ready. What waits is now read in later seconds, in order, up to `BRIDGE_HELD_MAX`, and isn't read until then: a first version that looked at each held message's method made the browser build every flooded message's data (CI's AJ-51 case). A page's load is read at once, from a bucket of `BRIDGE_SHELL_BURST_MS` (1 s) that fills at the budget, so only a sustained flood waits (`bridge.test.ts`, 3 seeds);
  - verify's quiescence wait judged a page the moment its last server answer arrived, before the page drew it (the answer clears `pending` at once, the page draws it at its next animation frame): a template dashboard's screenshot showed "Loading" while its ARIA snapshot a moment later had the values, on every CI run after the merge with MT-09. The wait now also needs 200 ms since the last request or server work ended (`packages/verify` `settle.test.ts`, seed);
  - the unread-answer watch took its first look at a fresh answer as a stalled one, so at an address whose other answers had stalled, a reader that was reading could lose its answer to the address's bound; and the tests' HTTP client waited forever on an answer the server cut off (the AJ-60 case timed out on Linux once). An answer now counts toward its address's bound only once it is seen stalled, and the client fails a cut-off answer as a browser does (`readers.test.ts`, the AJ-60 integration case with a colleague reading beside the stalled answers, 2 seeds);
  - two integration groups ran past their deadlines with MT-08's suites (Linux `remote-access`, 660 s; `windows-remote`): `authoring.test.ts` and `storage-bounds.test.ts` run in `extensions` and `conformance` on macOS and Linux, `windows-gateway` and `windows-workers` on Windows.
- **CodeQL** on #314: one alert after the review's fixes, `js/file-system-race` in `page-code.ts` (a file's type and size judged by `lstat`, then read by its path). Fixed at its root: each file is opened once and judged and read through its handle (`fstat`, then `readFile` on it).
- **The independent review** (Mirza's, on `932eeade`, posted on #314 on 2026-12-06): eight findings, seven important and one minor, each fixed with a test red on the old code and a seed:

| # | Finding | What was done | Check |
|---|---|---|---|
| 1 | `browser` mode read every file for `@\\`, so an image, a font or an email regex refused an ordinary page | Only the files the build reads as CSS are read for `@plugin`/`@config`, as CSS reads them (comments gone, escapes decoded) | `page-code.test.ts` "only hold"; `authoring.test.ts` "merely hold"; 2 seeds |
| 2 | A bare `@import "x.txt"` wasn't read as a stylesheet, though the build resolves it relative to the stylesheet first | Any page file a stylesheet imports by any name (bare, `./`, `@/`), and any a script imports as CSS by its query (Vite tests the whole request), is read as a stylesheet | `page-code.test.ts` "bare name", "by its query"; `authoring.test.ts`; 2 seeds, one older seed re-anchored |
| 3 | The hosted client was its raw address, so wrong secrets and new viewers spread over an IPv6 /64 | The hosted client is its key (`ipv6Prefix`) | `page-access.test.ts` "by its /64"; seed |
| 4 | The dispatcher read the 500 oldest events across homes, so one home with 500 waiting hid every other's | Each delivery records its line; each line's oldest due one is read through an index (directory migration 8) | `operator-events.test.ts` (unit, 600 events); seed; HO-09's and CO-01's seeds re-anchored |
| 5 | Bindings dialled together all passed `bindingsPerAccount` | A slot is reserved in the same turn as the check | `binding.test.ts` "arrive together"; seed |
| 6 | Ledger migration 22 left existing tallies with nothing shown, the revision going back | The migration fills `tally_shown` from `tally` | `tally-upgrade.test.ts`; seed |
| 7 | A left push held its version's output until the home closed, so a rebuilt output couldn't be pushed | The hold lasts while the push is under way (ten minutes since its last round); `limits` hears `outputDigest` | `binding.test.ts` "start afresh"; `operator.test.ts`; 2 seeds, two older re-anchored |
| 8 (minor) | An upload renamed over a file already stored, which Windows refuses while it's read, leaving its copy | A stored file holds the same bytes and stays; the copy goes either way | `binding.test.ts` RM-03 (the stored file's inode unchanged, no copy left); seed |

## Agent-facing and viewer-facing words for review (D149)

- Diagnostics: `MOSTRA_REMOTE_AUTHORING_OFF`, `MOSTRA_REMOTE_PAGE_RUNS_CODE`, `MOSTRA_REMOTE_STORAGE_FULL`, `MOSTRA_ARTIFACT_EXISTS` (titles, hints, pages), and `MOSTRA_REMOTE_NO_INSTANCE`'s fix.
- The API origin's pages (`API_PAGE_WORDS`): the device page's warning for a code that came in a link, "Link this machine?", who asked and when, the box for chat apps and its note, the consent page's line naming the machine that builds.
- The shell: the sender line's "signed in with GitHub as @ada" and "signed in with Google", "From the page", "From the page's owner", "and N more".
- CLI help: `mostra login --default`, `--authoring`; `mostra run --into-existing`.
- The Skill: `references/mcp.md` (building a chat app's pages, the three diagnostics), `sharing.md` (`--authoring --default`, `run --into-existing`), `answers.md` (`batch`).
- `SECURITY.md`'s scope, the docs site's security model, the self-hosting page's `bounds`, the `AGENTS.md` of the runtime, shell, protocol and `tests/security`, and the changeset's release notes.

## Untested boundaries

- **The operating layer's side**: re-opening chat-app authoring on the owner host, its egress firewall and the reviewer's sign-in are CP-07's (mostra-cloud#86); the open runtime holds on its own, checked here against a fixture operator module.
- **WebKit's keyboard**: a key typed as a page takes focus can be lost from the report, never reaching the page (#332).
- **Build-time reads by native code**: Rolldown and Tailwind's Rust scanner read files themselves; a `browser`-only page's references are refused before the build, so they are given none outside the page, but no OS-level confinement stands behind that check.
- **Verify under heavy load**: with other work holding this machine's load average near 30, three `browser`-only authoring suites at once fail their first verify, every time: once with `MOSTRA_RUNTIME_NOT_READY` (the page not ready within verify's 120 s), once passing in 236 s but past the test's 300 s. Measured again with the same three runs not proxied through the egress guard (a temporary build), at the same load: all three builds timed out first (`MOSTRA_BUILD_TIMEOUT`, 180 s). So the load, not the guard, is the cause; the guard carried 94 requests per run, refused none, its slowest 2.7 s, and it logs what it carried for each run (`verify.egress_carried`). CI's legs, and this machine unloaded, pass these cases.

## Deviations

- `bindingFrameBytes` defaults to 32 MiB, not M118's 16 (D189 item 11).
- Two size budgets rise (D189 item 13): `@mostra/protocol`'s whole entry to 78 kB, and `@mostra/react`'s without zod to 50 kB (52 kB on `main` once MT-09's second part added its own; measured on the merged build at 77.7 and 51.5 kB).
- A commit pushed with its hooks skipped (`1756aa44`, subject type `wip`) is a recorded exception in `tools/commits/cli.ts`: history is append-only.
- `pin-project-lite` moved off its yanked 0.2.17, as MT-09 does, so `cargo-deny` passes on this branch alone.
- Mediums and lows filed rather than fixed: #327 to #333 on "After the first release"; AJ-47 and the sixth advisory stay in their private advisories until the release, then are filed.
- The lockfile: the merge queue's text merge left `tests/security`'s importer on `ws` 8.22.0, which MT-10 had moved past, and the queue's install refused it (`ERR_PNPM_LOCKFILE_MISSING_DEPENDENCY`). The branch's lockfile was made `main`'s with that one importer added at `main`'s catalog versions (`7e60b090`), and the queue merged it.

## Publication

- **The code** is on `main` (`b1b0287`, #314). Its changeset (`.changeset/mt08-security.md`, minor for `@mostra/protocol`, `runtime`, `shell`, `cli` and `verify`) goes out in the release that carries MT-08, MT-09 and MT-10, which is MT-10's (D188): this unit cuts no release of its own.
- **The advisories.** Each of the five drafts now holds, above a line "Internal record (remove before publishing)", its public text (impact, patches, workarounds, credit, no exploit detail and nothing of the operating layer), its affected packages (`@mostra/cli`, `@mostra/runtime`, and `@mostra/shell` for the shell's) and its patched version, 0.24.0. MT-10's specification (`tools/design/wp_specs.py`, regenerated) carries the steps once the release is out: confirm the version, remove the internal record, publish each, link them from the release notes, file what stayed private (AJ-47, and the sixth draft, GHSA-2hq5-7v2g-pmp4, closed in favour of its issue), and label mostra-cloud#62 `mostra-ready`.
- **The operating layer's side**: the request mostra-cloud#86 (`docs/requests/MT-08-OPERATOR-SIDE.md`), ready for CP-07; mostra-cloud#62 has a comment naming #314 and what changed for the owner host.
- **The docs site** changes (its security model page) deploy with the release, from its tag (D187).

## Issues at the closeout

| Issue | State | What was done |
|---|---|---|
| #327 to #333 | Open, "After the first release" | The mediums and lows filed with their reasons (AJ-46, AJ-52, AJ-53's arming and history, AJ-64, a never-issued route's 404, WebKit's keyboard, `artifact_create`'s absolute path) |
| #280 | Open, no milestone | Two more Windows sightings of AC-08's live burst (the React client, which MT-08 doesn't change), recorded there |
| mostra-cloud#62, #86 | Open | Commented; the request ready for CP-07 |

The `MT-08` milestone held no issue.

## Commits and publication

- **Range:** `3484bc2e..b1b02875` on `main`: the signed-off commits of `mt/08-security` (last `7e60b090`, with three merges of `main`) and the merge commit `b1b0287` (#314).
- **CI:** #314's last pull-request runs green (47630919949 on `c7e6a268`, `ci:full`, 97 of 97 the first time; 47649470557 on `c73eb247`, green on its second attempt after AC-08's Windows sighting, #280); its merge-queue run 47699231677 green, after 47688341416 refused the lockfile (Deviations).
- **Remaining dirty paths:** none in the repository. Outside it: the git-ignored `temp/mt08/` (the review prompt, words, advisory texts, CI logs, scratch), `/Volumes/Active/mt08/` (logs, scratch homes, Playwright's Firefox and WebKit, Cargo's target) and the mostra-cloud worktree `/Volumes/Active/mt08/cloud-req` (branch `requests/mt-08`, #86). Mostra HQ was not written to (D127).

## Next

MT-09 (its third part, #357) and MT-10 (the supply chain, the README, the release notes and this unit's advisories) continue beside each other; then WP-25 (first-party plugins), and the phase closeout (D184), each from `docs/design/work-packages/PROMPT.md` with its `WORK PACKAGE` line.
