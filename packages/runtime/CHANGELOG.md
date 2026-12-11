# @mostra/runtime

## 1.0.3

### Patch Changes

- [#416](https://github.com/mostra-dev/mostra/pull/416) [`530f6d1`](https://github.com/mostra-dev/mostra/commit/530f6d12a504894fc650479099296a00a05b682b) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A share made with `--ttl` after a restart gives the person back. Mostra 1.0.2 set a public quick-tunnel link up again after a restart, as the same person, but handed it only to a share asking for nothing else: `mostra share <page> --public --ttl 1d` made a new person, a stranger to their comments and answers, and said nothing. Now that share gets a link of the lifetime it asks for, bound to the same person, with `MOSTRA_SHARE_VISITOR_CONTINUED`, and the link set up again, whose address no one was given, ends.
- Updated dependencies []:
  - @mostra/mcp@1.0.3
  - @mostra/protocol@1.0.3
  - @mostra/themes@1.0.3
  - @mostra/plugin-mcp-app@1.0.3

## 1.0.2

### Patch Changes

- [#405](https://github.com/mostra-dev/mostra/pull/405) [`17e3ce1`](https://github.com/mostra-dev/mostra/commit/17e3ce1155d932090fe8f5ded4f57b49224ddd44) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A restart no longer hides a person's own comments and answers from them. A public link through a Cloudflare quick tunnel is set up again after a restart at a new address, as the same person, and the next `mostra share` of the page returns it (`MOSTRA_SHARE_VISITOR_CONTINUED`). A link that ended by a restart or its tunnel and couldn't be set up again is continued by the next public share of the page when it was the page's last link, the only one waiting, its time hasn't run out and someone opened it. A share that would leave an earlier link's person's comments or unsent answers out of sight says so and names the `--viewer` reference that keeps them (`MOSTRA_SHARE_VISITOR_HIDDEN`).
- Updated dependencies [[`bf5da6b`](https://github.com/mostra-dev/mostra/commit/bf5da6b57a2159fec0408689b4c647567672af97), [`17e3ce1`](https://github.com/mostra-dev/mostra/commit/17e3ce1155d932090fe8f5ded4f57b49224ddd44)]:
  - @mostra/protocol@1.0.2
  - @mostra/mcp@1.0.2
  - @mostra/plugin-mcp-app@1.0.2
  - @mostra/themes@1.0.2

## 1.0.1

### Patch Changes

- Updated dependencies []:
  - @mostra/mcp@1.0.1
  - @mostra/protocol@1.0.1
  - @mostra/themes@1.0.1
  - @mostra/plugin-mcp-app@1.0.1

## 1.0.0

### Patch Changes

- Updated dependencies []:
  - @mostra/mcp@1.0.0
  - @mostra/protocol@1.0.0
  - @mostra/themes@1.0.0
  - @mostra/plugin-mcp-app@1.0.0

## 0.24.1

### Patch Changes

- [#361](https://github.com/mostra-dev/mostra/pull/361) [`3612cb5`](https://github.com/mostra-dev/mostra/commit/3612cb52f6aa4fdbf0f2e0fd99680f4a326b514e) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A remote server's operator can tell a chat app's request to build a page that a machine for it is starting: a new optional operator port, `authoring.prepare`, is asked when a request finds no machine connected, and its answer makes the request wait for the machine (at most `relay.authoringWaitMs`, 30 seconds by default) or refuses it as busy. A request that gets no machine that way is refused with the new `MOSTRA_REMOTE_AUTHORING_BUSY`, which carries how long to wait (`retryAfterMs`) instead of advice to link a computer. A server whose operator implements nothing behaves as before.

- [#361](https://github.com/mostra-dev/mostra/pull/361) [`73f085c`](https://github.com/mostra-dev/mostra/commit/73f085cb732e098d013a195c1d08614f6a82e2c7) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - An identity provider can name its own sign-in button: `IdentityProvider.button` (from an operator module) and `button` on an `identityProviders` entry (1 to 64 characters, at least one of them visible, with no control, format or line separator characters, else the server stops with `MOSTRA_REMOTE_CONFIG_INVALID` naming the key; an operator module's button the page can't show is logged and left out) make the button read exactly those words ("Log in with your Acme account") in place of "Continue with" and the provider's label, which stays its name everywhere else. The sign-in page no longer says that the server never sees your password.

- [#361](https://github.com/mostra-dev/mostra/pull/361) [`404f401`](https://github.com/mostra-dev/mostra/commit/404f401e0d4ef0a0ad38d08fd50c3d80325e0d2e) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `verify`'s smoke test ends when the page is still: a control its own interaction removed (a questionnaire's "Add a comment" button, which becomes the box it opens) no longer holds the smoke test for a minute, so a questionnaire's smoke test takes seconds, and the box it reveals is used too. The verdict's `smoke.settleTimeouts` counts interactions whose wait for the page reached its limit, and a page that never settles after any of them gets the hint `MOSTRA_SMOKE_SLOW_SETTLE`, naming what held it.
- Updated dependencies [[`3612cb5`](https://github.com/mostra-dev/mostra/commit/3612cb52f6aa4fdbf0f2e0fd99680f4a326b514e), [`73f085c`](https://github.com/mostra-dev/mostra/commit/73f085cb732e098d013a195c1d08614f6a82e2c7), [`404f401`](https://github.com/mostra-dev/mostra/commit/404f401e0d4ef0a0ad38d08fd50c3d80325e0d2e)]:
  - @mostra/protocol@0.24.1
  - @mostra/mcp@0.24.1
  - @mostra/plugin-mcp-app@0.24.1
  - @mostra/themes@0.24.1

## 0.24.0

### Minor Changes

- Security fixes before the first release, from an independent security review of Mostra commissioned by the maintainer. The advisories are published with this release. Everything is additive within the host protocol's revision and `OPERATOR_REVISION` `2026-11-08`.
  
  - **What runs on a machine is its owner's choice.** A linked machine takes a chat app's authoring only when its owner turned it on with `mostra login <server> --authoring`; the server can't turn it on. A machine an operator links with its key (`remote/link`) builds only pages that run nothing of their own outside a browser, and refuses one that brings server functions, actions, live sources, demo builds, plugins, packages outside the kit, build-time stylesheet code or a reference to a file outside the page with `MOSTRA_REMOTE_PAGE_RUNS_CODE`; its verify browser reaches only the public internet. A chat app's authoring goes to the machine that holds the page. `remote/status` reports each link's `authoring`. `mostra run <bundle>` adds a version to an artifact the home already has only with `--into-existing` (`MOSTRA_ARTIFACT_EXISTS` otherwise). A linked server reaches only the runs, versions and directories that are its own.
  - **The remote server bounds what it holds.** A setting with a documented default bounds each of: a page's drafts, a hosted home's ledger, new anonymous viewers per address, review threads, comments and crops, live keys a view follows, an account's bindings and their message size, MCP requests in flight, OAuth `state`, device codes, wrong secrets per address, and the unsent bytes of a reader that stopped reading (`bounds` in the server's configuration). A refusal names its limit (`MOSTRA_REMOTE_STORAGE_FULL` for storage). MCP batches are refused; a crop is stored only as a whole PNG; version files no home references are collected after a day; hosted draft events keep a digest, not the value; one home's refused operator event no longer holds back another's, and an event or meter batch the operator refuses for good (an `OperatorRefusal`, or refused while it takes others) is set aside, listed and sent again through the server handle's `setAside` and `redeliver`.
  - **The trusted chrome can't be imitated or covered.** On a hosted page the frame gets no fullscreen, camera, microphone, location, display capture, clipboard read or payment (and the answers say so in `Permissions-Policy`), no popup escapes its sandbox, and a label opened in a tab of its own serves nothing. The sender line marks only what the provider verified ("signed in with GitHub as @ada"). A Submit label can't read as the shell's words through hidden or look-alike characters, and a page's confirmation shows under "From the page". The shell keeps the keyboard while a person types into its dialogs, spends a bounded share of each second on what the frame sends (the rest waits, in order), and lists twenty blockers by name. `verify` judges a page once its last server answer is drawn, and its browser's WebRTC uses only connections through a page's proxy.
  - **A page's access rules hold.** Wrong secrets are counted per address, so they never lock a link out for others. A page taken down stops taking answers, runs and calls on pages already open; a pause, a revoked link or a takedown also stops runs that waited for the owner. The latest version's action rules apply whatever version a viewer opened. A tally shows viewers its counts in steps of five answers (`batch`, down to 1), the owner every answer. A failed relayed run's stack stays on the owner's machine.
  - **Sign-in and device linking can't be turned against a person.** The device page names the machine and when it asked, and the person approving chooses whether it takes their chat apps' authoring. User codes are rate-limited and found by an index. Early sign-in errors of apps that name themselves show a page rather than redirect. A metadata document's refusal names no address. The development provider's page exists only for a development provider. A host an operator supplies offers no page sign-in.

### Patch Changes

- A hosted home's `home.activeSeconds` counts the time it works: from a request that carries work (a push, an authoring call, a relayed run, a view, a submission, a state change) until its idle window (`homes.idleCloseMinutes`) passes with no other, and while it serves an open page. An owner that is connected and idle adds nothing after that window: the binding's heartbeat keeps the connection, not the home, and counts neither as work nor as `relay.messages`. Operators who read active time see it drop for idle connected owners; the counter's name is unchanged ([#251](https://github.com/mostra-dev/mostra/issues/251)).

- `mostra share --public` finds `cloudflared` on the PATH of the command that asks, not only on the PATH Mostra's background process started with ([#319](https://github.com/mostra-dev/mostra/issues/319)). When it can't find it, the message names every directory it looked in and the way round it (`MOSTRA_CLOUDFLARED`, then `mostra daemon restart`). `share/start` gains `searchPath`.

- `verify` works with its browser on an external disk on macOS ([#106](https://github.com/mostra-dev/mostra/issues/106)). The system's privacy control for removable volumes kept the browser's separate GPU process from reading its own files there, so every page ended `MOSTRA_RUNTIME_NOT_READY` or `MOSTRA_VERIFY_CRASHED`; on macOS the verify browser now draws in its own process, which reads them, with the same pixels.

- What an agent learns without the Agent Skill: the MCP server's instructions and the `artifact_create`, `artifact_publish` descriptions, the help of `mostra new`, `verify`, `publish`, `share` and `wait` (a new "Before you run it" section, and `notes` in `--help --json`), and the `AGENTS.md` that `mostra new` writes now say who answers a page (one person, or one answer from each with `scope: "per-viewer"`, or rounds with `epochs`), how to wait for several people (`submitted:all`), to verify before publishing, and to build from the kit's parts in the page's theme. The scaffolded `AGENTS.md` names the Skill as `npx skills add mostra-dev/mostra-plugin`, as everywhere else ([#308](https://github.com/mostra-dev/mostra/issues/308)).

- A page that takes one answer in total says so where more than one person can reach it. When a page whose submission is `once` for the whole artifact gains a second person (the roster's second entry, a second personal link from `open --new --viewer`, `artifact_open` with `viewer` or `share --respondent`) or a public link, `roster add`, `open`, `share` and `publish` warn with `MOSTRA_SUBMIT_ONCE_SHARED`: the first answer closes it for everyone. The warning names the two fixes (`scope: "per-viewer"`, or `epochs`) and reaches the MCP tools' results too. `verify` hints `MOSTRA_SUBMIT_ONCE_UNSCOPED` for `submission: { policy: "once" }` with no scope. The default stays; `scope: "per-artifact"` says one answer in total is meant, and ends the warning. The results of `roster/add`, `view/url`, `share/start` and `artifact/publish` gain `warnings`, and the templates for one person (`questionnaire`, `proposal`, `review`, `demo`) name their scope.

- A comment on one option of a radio or checkbox group comes back on that option, and a comment on an element around a field comes back on that element, never a larger one (`ReviewAnchor.stable` gains `value`, `index` and `up`); a closed `details`' own summary keeps its pin. A field mounted twice goes by every mount's rules (a later mount's `required` or message now blocks a submit), and two forms that declare one answer keep their own validation. A page whose browser store opens at once replays what a closed tab left once. A hosted home's active time counts a page held open the whole time, whatever the metering window, and never the server's own errands or a request its open refused. The one-answer warning never turns a call that succeeded into an error.

- Comments work inside tabs and other parts of a page that can be hidden ([#250](https://github.com/mostra-dev/mostra/issues/250)). A comment's anchor keeps the tab, `details` or named part it was made in and the field it points at, and never a path through an ID React or a component library generated. While its tab isn't shown, the comment draws no pin, and its thread says where it is ("In the tab “Round 1”"). Showing the comment chooses that tab again. Its crop is taken with that tab open, and a place the page no longer shows fails with its reason rather than picturing another place. Comments made before this release keep their anchor; one whose words are gone shows no pin instead of one where they stood.
  
  The Comment button beside selected words stays readable on hover and while pressed, in both themes, and stays where it first appears, so the first click opens the comment box ([#257](https://github.com/mostra-dev/mostra/issues/257)). Pressing it no longer moves it, and it appears once the selection is made rather than following the words while they are still being dragged over.

- A remote server's public `/health` answers only `{"status":"ok"}` ([#270](https://github.com/mostra-dev/mostra/issues/270)). How many hosted homes are open is the operator's to read through its handle, `ServerHandle.openHomes()`. **Operators:** a deployment's own tests and monitors that read `homes` from `/health` switch to `openHomes()` when they take this release.
  
  A limit's refusal can name its numbers ([#271](https://github.com/mostra-dev/mostra/issues/271)): an operator's `limits` refusal may carry `limit: { name, unit, limit, used, requested }`, and the server then adds them to the message in units a person reads ("The storage limit is 50 MB; 48.2 MB is used, and this needs 3.1 MB more.") and to the diagnostic's new `limit` field, which reaches the CLI's JSON and the MCP tools' results.

- The shell no longer ships or serves a source map ([#269](https://github.com/mostra-dev/mostra/issues/269)): its build makes none, and neither a local instance nor a remote server serves a `.map` file of the shell, whatever a build left beside its scripts.

- `verify` no longer reports `MOSTRA_REGRESSION_FIELD_REMOVED` for a shared field (`scope: "artifact"`) the source still uses, as it did for every one, wherever it was used ([#260](https://github.com/mostra-dev/mostra/issues/260)); a field really removed from the source still is reported.

- The gateway and the remote server run on Hono 4.13.16 and @hono/node-server 2.1.6, which fix five Hono advisories (GHSA-3gg2-335m-rxc6, GHSA-46wx-v44x-9hh2, GHSA-4h7h-rv7c-7m2v, GHSA-4m76-xfj5-7975, GHSA-h7mg-cq63-vhpq) and two of its Node.js adapter (GHSA-jpvv-r467-5p4w, GHSA-qv5m-9pm6-hqp3).

- Third-party minor and patch releases: ws 8.23.0 (fixes GHSA-37g9-w4hg-h9qr) under the remote server's binding, React Router 8.5.2 (fixes GHSA-2rq8-3rm6-2w8f and GHSA-qhgm-jj2j-75wj) in the warm set pages use, axe-core 4.14.1 in verify's accessibility check, and Vite 8.3.8, Rolldown 1.3.3, Tailwind CSS 4.3.5 and the kit's libraries at their latest patches. The published type declarations keep a number written in hexadecimal as written (`WAIT_MAX_MS = 0x7fffffff`, the same value).

- The runtime bundles ship Node.js 24.22.3, a security release of the 24 LTS line (2026-11-10), pinned from its signed SHA-256 list.

- [#368](https://github.com/mostra-dev/mostra/pull/368) [`df9c6fa`](https://github.com/mostra-dev/mostra/commit/df9c6fac9f7262711cf19081ac4daea6c8cead78) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The Windows runtime bundles' helpers (`mostra-win`) are built with serde_json 1.0.157, which fixes RUSTSEC-2026-0649 (a `RawValue` deserialized from a map skipped JSON validation) and RUSTSEC-2026-0650 (parsing a `Value` from untrusted input could overflow the stack). The published `mostra-host` crate's range already admits it: `cargo update -p serde_json` takes it.

- The runtime bundle's warm set takes DOMPurify 3.5.0 (through Mermaid) and fast-uri 3.1.9 (through react-hook-form's resolvers), the releases that fix their published advisories.
- Updated dependencies [`49ef398`, `49ef398`, `49ef398`, `49ef398`, `49ef398`, `49ef398`, `49ef398`, `49ef398`, `49ef398`]:
  - @mostra/protocol@0.24.0
  - @mostra/mcp@0.24.0
  - @mostra/plugin-mcp-app@0.24.0
  - @mostra/themes@0.24.0

## 0.23.1

### Patch Changes

- [#321](https://github.com/mostra-dev/mostra/pull/321) [`8b6edc5`](https://github.com/mostra-dev/mostra/commit/8b6edc540d8046fde3dc735067bd9911c9adcf00) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra verify` names an error event that carries no error object by its message and place, instead of reporting "null" ([#288](https://github.com/mostra-dev/mostra/issues/288)), and takes the browser's own "ResizeObserver loop completed with undelivered notifications" notice as a hint (`MOSTRA_CONSOLE_WARNING`), since it breaks nothing, so a page that scales an element to its container passes.

- [#321](https://github.com/mostra-dev/mostra/pull/321) [`e782eaf`](https://github.com/mostra-dev/mostra/commit/e782eafe8370b43b1517dcb62319804d7346bfb8) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A page that opens slowly (a cold first load) shows "Opening the page…" with a quiet spinner over its frame within the first second, in the shell's light or dark, until the page says it is ready, instead of a blank white frame ([#289](https://github.com/mostra-dev/mostra/issues/289)).

- [#321](https://github.com/mostra-dev/mostra/pull/321) [`676583b`](https://github.com/mostra-dev/mostra/commit/676583b0d5ec1da0501257a7d9850e42a0ee0bc8) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - After the review of the launch blockers: `share --cloud --keep-hosted-state` takes up hosting where a share was stopped, keeping the hosted copy's state; a share whose link the server refuses changes nothing; `share stop <artifact>` stops its shares even when a server it was hosted on can't be reached, keeping the state there until a later stop; a share left unfinished by a stopped process no longer holds the home's writes. `artifact_open` with `viewer` and `open: true` opens a hosted artifact's personal link. A person's link is reused only while it lives as long as asked (`roster add --ttl`, `artifact_open`). `instance/status` reports `idleExits`, and `@mostra/protocol` exports `isLoopbackHost` and `isLoopbackUrl`, the one rule for this computer's own addresses.

- [#321](https://github.com/mostra-dev/mostra/pull/321) [`f602154`](https://github.com/mostra-dev/mostra/commit/f6021540785fae73a0f35b706c18a71e390b4156) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra share --cloud` now carries the artifact's shared state (its fields with `scope: "artifact"` and their revision) to the hosted copy, so `mostra state get` and every viewer see the same values before and after the share, and `mostra share stop` brings the hosted state back into the home, with nothing written meanwhile lost ([#232](https://github.com/mostra-dev/mostra/issues/232)). While an artifact is shared, its shared state changes only on the hosted copy: its owner's own local pages are told it lives there (`MOSTRA_REMOTE_STATE_ELSEWHERE`), and a hosted page left open after the share stopped is told its changes aren't kept. When the state can't be carried (a server older than this release, or a hosted copy holding newer state it never handed back), the share is refused with `MOSTRA_REMOTE_STATE_NOT_CARRIED` and nothing changes; `--keep-hosted-state` keeps what the hosted copy holds. A share whose link expired keeps the state on the server until `mostra share stop`. Shares made before this release started their hosted copy empty: their state is whatever the hosted copy holds, and stopping them brings that home. Server operators: this release adds ledger migration 21 and the `hosted/release` method; update the server before the owners who share to it.

- [#321](https://github.com/mostra-dev/mostra/pull/321) [`d232ecd`](https://github.com/mostra-dev/mostra/commit/d232ecdc62c63519092dea902aefc76d5356775c) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A link `artifact_open` makes for one person (`viewer`) now names them as an expected respondent, through the roster, so a page's respondent tracker shows them and `artifact_wait` with `until: "submitted:all"` returns once everyone you made a link for has submitted ([#183](https://github.com/mostra-dev/mostra/issues/183)). Asking again for the same person gives their link again. In a chat app, the inline view of such a link is a card saying whose link it is, with the link to copy and a button that shows the page as you see it, instead of a refusal ([#318](https://github.com/mostra-dev/mostra/issues/318)); the tool's answer says whose the link is and, for a link on this computer's own address, that it opens only here. `wait --until submitted:all` on an artifact with nobody expected is refused at once with `MOSTRA_TEAM_ROSTER_EMPTY`, naming `submitted:<N>`, instead of waiting until it times out.
- Updated dependencies [[`2cc4049`](https://github.com/mostra-dev/mostra/commit/2cc4049eae374faa893c8cd3a516a654bb72c538), [`676583b`](https://github.com/mostra-dev/mostra/commit/676583b0d5ec1da0501257a7d9850e42a0ee0bc8), [`f602154`](https://github.com/mostra-dev/mostra/commit/f6021540785fae73a0f35b706c18a71e390b4156), [`d232ecd`](https://github.com/mostra-dev/mostra/commit/d232ecdc62c63519092dea902aefc76d5356775c)]:
  - @mostra/protocol@0.23.1
  - @mostra/mcp@0.23.1
  - @mostra/plugin-mcp-app@0.23.1
  - @mostra/themes@0.23.1

## 0.23.0

### Minor Changes

- [#266](https://github.com/mostra-dev/mostra/pull/266) [`923577c`](https://github.com/mostra-dev/mostra/commit/923577c4a66de6992f6950e0b440b2eab5b67d8c) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra new <dir> --template <name>` starts a page from one of ten templates, each of which passes `mostra verify` as it is: `date-poll`, `panel`, `proposal`, `questionnaire`, `review`, `inbox`, `dashboard`, `tasks`, `demo` and `custom`. The `AGENTS.md` it writes carries the template's own notes, `mostra docs templates` lists them and what each is for, and `artifact_create` takes the same names (`ARTIFACT_TEMPLATES` in `@mostra/protocol`). Diagnostics now link to the docs site at `https://docs.mostradev.com` (`DEFAULT_DOCS_BASE`); links earlier releases made keep working. `@mostra/cli` names its MCP Registry entry (`mcpName`: `com.mostradev/mostra`). The conformance kit adds `longlived.dashboard` and `longlived.tasks`, the long-lived scenarios of a dashboard kept open all week and a team's board.

### Patch Changes

- Updated dependencies [[`923577c`](https://github.com/mostra-dev/mostra/commit/923577c4a66de6992f6950e0b440b2eab5b67d8c)]:
  - @mostra/protocol@0.23.0
  - @mostra/mcp@0.23.0
  - @mostra/plugin-mcp-app@0.23.0
  - @mostra/themes@0.23.0

## 0.22.0

### Minor Changes

- [#255](https://github.com/mostra-dev/mostra/pull/255) [`0ec0391`](https://github.com/mostra-dev/mostra/commit/0ec0391726c91a17a4b78be8ad2b3a2519dacf93) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The kit wraps every library of its default set, each a module that reads the page's theme and takes `className`: `@mostra/kit/charts` (bar, line, area and donut charts on Recharts), `/echarts`, `/data-table` (TanStack Table 9), `/mermaid`, `/flow` (React Flow 13), `/code` (Shiki, and a CodeMirror editor that saves as a field), `/math` (KaTeX), and, installed on demand at the kit's pins, `/map` (MapLibre and deck.gl on a world outline that needs no tile server), `/scene` (react-three-fiber) and `/whiteboard` (Excalidraw, saved as a field). `@mostra/kit/team` shows who is here, their cursors, who has answered and who changed a shared field, from the team hooks. A questionnaire inside a `Page` titles itself as a section, and a lone button in a `Page` keeps its own width ([#242](https://github.com/mostra-dev/mostra/issues/242)). Verify reads the editor's and the whiteboard's fields, type-checks a kit module's on-demand libraries against the installed ones, and leaves an input inside `data-mostra-transient` (a table's search) unjudged.

- [#255](https://github.com/mostra-dev/mostra/pull/255) [`25aa8ed`](https://github.com/mostra-dev/mostra/commit/25aa8ed8c33f58f5c1c016fca75ce6b363d54e84) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The kit draws data that keeps arriving: `@mostra/kit/live-chart` (`LiveChart`, uPlot over a live source in append mode or the page's own points, in the theme's series colours) and `@mostra/kit/tokens` (`useTokens`, the page's theme as resolved colours a canvas library can take, kept current with its light or dark). A live source in append mode costs the page constant time per value. A slow device keeps up with a fast live source: applying a burst of values gives the page's event loop turns, the page renews its interest in its sources 20 seconds after each read even while it takes in a burst, and a ring it already holds is renewed by its newest value alone instead of being read again whole. The runtime stores a producer's burst of values in a few transactions rather than one for each value, so a burst no longer holds the instance up on a slow disk. A kit module's on-demand libraries install with the artifact at the versions the kit pins.

### Patch Changes

- [#255](https://github.com/mostra-dev/mostra/pull/255) [`6d988da`](https://github.com/mostra-dev/mostra/commit/6d988dafd12b02f7b66fcae2ed18cf786e9e31da) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra add` of an item of shadcn's `base-nova` or `radix-nova` style, by URL or through a `components.json` that names the style, now writes it as shadcn's own CLI does: its icon placeholders become the icons of the library `components.json` names (lucide by default), and its style markers become their classes ([#219](https://github.com/mostra-dev/mostra/issues/219)).
- Updated dependencies []:
  - @mostra/mcp@0.22.0
  - @mostra/protocol@0.22.0
  - @mostra/themes@0.22.0
  - @mostra/plugin-mcp-app@0.22.0

## 0.21.0

### Minor Changes

- [#253](https://github.com/mostra-dev/mostra/pull/253) [`b6384f2`](https://github.com/mostra-dev/mostra/commit/b6384f2a200c1c552a2f94e79466a0899580db50) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Web demos and exports (WP-24, D185). A page shows a front end the project builds, a Vite app, a
  Next.js static export or any build that writes static files, as a demo: the manifest's `demos` name
  its source folder, build command and output folder; Mostra builds it at verify and publish (and with
  `mostra demo build`), checks its output, keeps it with the version and serves it on the artifact's
  own origin under `/_mostra/demos/<name>/`, with deep links and the review agent; `<WebDemo>` from
  `@mostra/kit/demo` shows it in a phone, tablet or browser frame. A demo works the same locally,
  through a share, on a remote server and in every export, and a failed build fails verify with its
  log. `mostra export --as static | html | snapshot` writes the page's front end as a folder that opens
  from disk and on any static host (`--base` for a subpath), one HTML file, or a snapshot of its
  answers and state (`--submission`, `--no-shared-state`); every export names what it loses and what
  needs a network, never carries server code or secrets, and `--strict` makes its warnings an error.
  Controls that need the server show themselves unavailable in an export: `useAction().available`,
  `useLive().frozen` and `ActionButton` from `@mostra/kit/action`.

### Patch Changes

- Updated dependencies [[`b6384f2`](https://github.com/mostra-dev/mostra/commit/b6384f2a200c1c552a2f94e79466a0899580db50)]:
  - @mostra/protocol@0.21.0
  - @mostra/plugin-mcp-app@0.21.0
  - @mostra/mcp@0.21.0
  - @mostra/themes@0.21.0

## 0.20.0

### Minor Changes

- [#244](https://github.com/mostra-dev/mostra/pull/244) [`4540c0c`](https://github.com/mostra-dev/mostra/commit/4540c0c335822da6e1cb757db1e1e7bdc9a29b23) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A hosted page's comments get their crops: the hosted home asks the artifact's owner instance (`port/relay.author`'s `review/crop`), which renders the crop with its host's `capture` port or its verify runner from the answers sent, keeps it in its own home and returns it; a crop waits while the owner is away.

- [#244](https://github.com/mostra-dev/mostra/pull/244) [`c06fa31`](https://github.com/mostra-dev/mostra/commit/c06fa31bed473eddc348b3cc0bc638c0f7a1ff47) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - An operator's `policy.link` may ask for `performance: { report: true }` ([#167](https://github.com/mostra-dev/mostra/issues/167)): each hosted page then sends one report of how long it took to be ready and how many errors it raised, which the server counts as `page.loads` and `page.errors` for the `metering` port and keeps nowhere. A page's `mostra/ready` carries its error count.

- [#244](https://github.com/mostra-dev/mostra/pull/244) [`12b5b07`](https://github.com/mostra-dev/mostra/commit/12b5b0796ee09e6aa50e0410679c049f9df71795) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The review layer (WP-20): comments pinned on any content in the shell's overlay, with replies, resolve and reopen, mentions, every anchor layer and a crop of each place; review sets in `@mostra/kit/review` (gallery, focus, synchronized compare with a difference view, and the trusted Choose); `registerAnchorProvider` and `useReviewSurface` in `@mostra/react`; `mostra review export`; and the `reviews` and `capture` host ports.

- [#244](https://github.com/mostra-dev/mostra/pull/244) [`bd0834e`](https://github.com/mostra-dev/mostra/commit/bd0834e6c8ee9a1a0930c57d458733e5c2662c11) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A server's own pages show Mostra's wordmark at the top where the server calls itself Mostra (its default), and an operator's own name set in the display face as a mark; the consent page says "An app calling itself …" before a name nobody checked, in place of a parenthesis after it.

### Patch Changes

- Updated dependencies [[`4540c0c`](https://github.com/mostra-dev/mostra/commit/4540c0c335822da6e1cb757db1e1e7bdc9a29b23), [`c06fa31`](https://github.com/mostra-dev/mostra/commit/c06fa31bed473eddc348b3cc0bc638c0f7a1ff47), [`b4d39b0`](https://github.com/mostra-dev/mostra/commit/b4d39b033760a8b80ee615f0d46b04ad09d61ee9), [`3c8737c`](https://github.com/mostra-dev/mostra/commit/3c8737c3ff4ac1ed846ce2ca146b91afc5ea7ce0), [`8720320`](https://github.com/mostra-dev/mostra/commit/87203205993c53e10f5d61167751d6725b2bc849), [`bd0834e`](https://github.com/mostra-dev/mostra/commit/bd0834e6c8ee9a1a0930c57d458733e5c2662c11)]:
  - @mostra/protocol@0.20.0
  - @mostra/themes@0.20.0
  - @mostra/mcp@0.20.0
  - @mostra/plugin-mcp-app@0.20.0

## 0.19.1

### Patch Changes

- Updated dependencies []:
  - @mostra/mcp@0.19.1
  - @mostra/protocol@0.19.1
  - @mostra/themes@0.19.1
  - @mostra/plugin-mcp-app@0.19.1

## 0.19.0

### Minor Changes

- [#215](https://github.com/mostra-dev/mostra/pull/215) [`837f993`](https://github.com/mostra-dev/mostra/commit/837f99365ce1c2de2c05095841a68d4942116982) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Writing with the kit (WP-18, D181). `mostra theme list` and `mostra theme show` (host methods `theme/list` and `theme/show`) show the themes a page can wear and what each sets; `mostra verify --theme <stack>` tries another look for one run, and the verdict names the theme a page was built in. Verify's lint names churned APIs with their fix (`MOSTRA_LINT_API_CHANGED`: `framer-motion`, `react-router-dom`, `reactflow`, TanStack Table 8, Zod 3's string formats, Mermaid's deprecated calls, Tailwind 3's classes and directives, shadcn's old `cn` helper), the other base's idiom (`MOSTRA_KIT_WRONG_BASE`, from the type check's TS2322) and Tailwind CSS that Tailwind never reads (`MOSTRA_KIT_CSS_UNPROCESSED`); `mostra verify --fix` writes those fixes and verifies again. `mostra new` writes the theme into the manifest. Verify no longer calls a radio already holding its value unbound ([#158](https://github.com/mostra-dev/mostra/issues/158)). `mostra add <name>` asks the instance which bare names are the kit's items (`pack/kit`), so a command naming only npm packages reaches `deps/add` with its result as before; a home's default stack (`HomeConfig.look.theme`) names built-in themes and `"host"` only, and `mostra dev` and `theme/show` build the stack publish builds. Verify names an unbound editable element again.

- [#215](https://github.com/mostra-dev/mostra/pull/215) [`837f993`](https://github.com/mostra-dev/mostra/commit/837f99365ce1c2de2c05095841a68d4942116982) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A field may name its options (`useField(id, initial, { options: [{ value, label, recommended }] })`), and results name each answer by the label the viewer saw and say whether they took the recommended one (WP-18). The shell tells a page the person's light or dark, and a host's look (`HomeConfig.look`) reaches only a page whose stack names `"host"`, in the shell and inline in an MCP Apps host alike; the MCP App exporter keeps the page's theme. A field's options count toward its draft's 16 MiB and take at most 64 KiB (`FIELD_OPTIONS_MAX_BYTES`); a page with more saves the answer without them and says so on its console.

- [#215](https://github.com/mostra-dev/mostra/pull/215) [`837f993`](https://github.com/mostra-dev/mostra/commit/837f99365ce1c2de2c05095841a68d4942116982) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The kit (WP-18, D181). `@mostra/kit` is new: shadcn 4.23.0's components for both bases (Base UI, the default, and Radix with `kit: { base: "radix" }`), restyled onto the themes' tokens, which `@/components/ui/<name>` imports with nothing installed and `mostra add <name>` copies for editing; `@mostra/kit/layout` (`Page`, `Section`, `Figures`, `Figure`); and `@mostra/kit/questionnaire`, whose every answer is a field. Every page wears a theme stack (`kit: { theme: "studio" | "arcata" | [...] }`): `@mostra/themes` ships Studio, now an editorial look, and Arcata, the brand's flat, round other half, both in light and dark, plus `frame`, UX-01's look, which the shell and a server's pages keep. A stack takes plugins' themes, the artifact's own CSS layers and `"host"`, and a theme is data with a JSON schema (`theme.schema.json`). A theme layer's faces, name and CSS are checked as CSS takes them, so a plugin's theme can add no rule and load nothing; `@/` keeps its query (`?raw`, `?url`) and works in stylesheets too.

### Patch Changes

- [#209](https://github.com/mostra-dev/mostra/pull/209) [`41f37bb`](https://github.com/mostra-dev/mostra/commit/41f37bb54f06133a1646adceba5b657512617ade) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra dev` no longer leaves a page blank when its dev server restarts while the page loads ([#164](https://github.com/mostra-dev/mostra/issues/164)). A restart (after `mostra add` changed the packages, or the manifest changed) switches the session to a new dev server and then stops the old one, which cut the module requests the old one was still answering; the preview answered them with a 502 and the page, missing a module, never rendered until it was loaded again by hand. The preview now sends such a request again to the dev server that replaced the old one, for a GET or a HEAD only and at most three times, and the dev session logs why each restart happened (`dev.restarted`: packages, manifest, the files), as the preview logs each request it sent again or couldn't answer.

- [#209](https://github.com/mostra-dev/mostra/pull/209) [`536a230`](https://github.com/mostra-dev/mostra/commit/536a230f3b2136dac5f06e85a225cd02a1d63ce3) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A respondent who opens their personal link in a browser that already has the artifact open from another link, such as the share's own link, now sees whose each link is ([#184](https://github.com/mostra-dev/mostra/issues/184)). The choice between the two links described each only by what it allows, so a personal link and the share's link read the same, "Keep the link I have" was the first choice, and keeping it answered as an unnamed visitor whose roster entry stayed "not opened". Each link now says "A personal link, for <name>" or "A shared link", by display name only (never the host's ref or an email), and when the opened link is a personal one and the open one isn't, "Use the personal link" comes first. The owner's `share/start` and the hosted `roster/add` also refuse to hand out a respondent link that is the share's own, another respondent's, or acts as nobody, naming the respondent and never a secret; a respondent's kept link must act as them; and the owner logs the respondents' token IDs (`share.respondents`) when a hosted share names them.

- [#201](https://github.com/mostra-dev/mostra/pull/201) [`c676e45`](https://github.com/mostra-dev/mostra/commit/c676e452698123b5eda327e09397af8e590d4821) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - On Windows, `verify` and `mostra dev` meet Chromium's `net::ERR_NO_BUFFER_SPACE` about five times less often ([#95](https://github.com/mostra-dev/mostra/issues/95)). Their sandboxes' two listeners used to take ports the system assigns, from the same dynamic range Chromium picks each connection's local port from at random, so a listener could land on a port whose earlier connection was still in TIME_WAIT and a page's request failed at once. They now listen on a free port between Mostra's lease range and the dynamic ranges (32768 to 49151), and fall back to one the system assigns, with a warning, only when none is free.

- [#201](https://github.com/mostra-dev/mostra/pull/201) [`e8a8221`](https://github.com/mostra-dev/mostra/commit/e8a8221937c1bfc5b337259207fe457044a27ed3) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A worker whose start runs out of time now says where it was ([#111](https://github.com/mostra-dev/mostra/issues/111)): still loading its server code with its event loop free or blocked, or never reading its channel at all, from a ping its channel thread answers. Each start's launch and start times are logged, and a start still running after 10 s logs the stage it is in.
- Updated dependencies [[`837f993`](https://github.com/mostra-dev/mostra/commit/837f99365ce1c2de2c05095841a68d4942116982), [`837f993`](https://github.com/mostra-dev/mostra/commit/837f99365ce1c2de2c05095841a68d4942116982), [`837f993`](https://github.com/mostra-dev/mostra/commit/837f99365ce1c2de2c05095841a68d4942116982)]:
  - @mostra/protocol@0.19.0
  - @mostra/plugin-mcp-app@0.19.0
  - @mostra/themes@0.19.0
  - @mostra/mcp@0.19.0

## 0.18.0

### Minor Changes

- [#208](https://github.com/mostra-dev/mostra/pull/208) [`7bfa75a`](https://github.com/mostra-dev/mostra/commit/7bfa75ac39f3339179308d2938b49dc190471b39) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Signing out of a remote server, and the operator's metering window (all additive within `OPERATOR_REVISION` `2026-11-08`):
  
  - **A person can sign out of the server's sign-in.** Every page of the API origin that shows who is signed in (the sign-in page, linking a machine, a chat app's consent, "Answer as yourself") says "Signed in as Ada · Sign out", and its button ends that browser's sign-in: its session and its cookie go, so the next sign-in in that browser goes through the provider again. `POST /signout` takes the sign-out only from the API origin's own pages or from an operator's own app (an `operatorClients` client, by its pages' exact `Origin`), never from another origin and never by a `GET`; `GET /signout` is a page with one button.
  - **An operator's own app signs a person out of both with one "Sign out".** Its form posts to `POST /signout` with OpenID Connect RP-Initiated Logout's `client_id`, `post_logout_redirect_uri` and `state`; the person goes back only to an address listed in the app's metadata document's `post_logout_redirect_uris`. Dynamic Client Registration takes `post_logout_redirect_uris` too. The server's metadata names the sign-out as `end_session_endpoint`.
  - **`prompt=login` and `prompt=consent`** on `/oauth/authorize`: a fresh sign-in through the provider whatever the browser's session, and consent asked again; any other `prompt` value is refused with `invalid_request`. The metadata advertises `prompt_values_supported`.
  - **A hosted page's viewer chip signs the page out**, and with one more button on the server's "Sign out?" page, the browser's sign-in there too: the page answers as anyone with the link again in that browser, the account's frame sessions end at once, the next "Sign in" asks for a provider again, and drafts and answers stay with whoever made them.
  - **Expired sign-ins are swept** hourly: browser sessions, sign-ins never finished, spent codes and expired tokens.
  - **`metering.windowSeconds`** in the server's configuration sets how long an operator's metering windows last (whole minutes that divide an hour, 60 seconds by default). Windows now start on multiples of their length, so none straddles an hour, and a longer window means fewer writes of the server's directory.
  - `@mostra/themes` gains `signedInLine`, a "Signed in as … · Sign out" line for a server's pages, and `localPath`, which `safeHref` now uses: a path with a tab, a newline, another control character or a backslash, which a browser could read as another origin, is no path of the page's own any more.

### Patch Changes

- Updated dependencies [[`7bfa75a`](https://github.com/mostra-dev/mostra/commit/7bfa75ac39f3339179308d2938b49dc190471b39)]:
  - @mostra/themes@0.18.0
  - @mostra/plugin-mcp-app@0.18.0
  - @mostra/mcp@0.18.0
  - @mostra/protocol@0.18.0

## 0.17.0

### Minor Changes

- [#185](https://github.com/mostra-dev/mostra/pull/185) [`71369f3`](https://github.com/mostra-dev/mostra/commit/71369f338e2c395c0c58515cc60dc81f4e371a4c) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - MCP Apps export (WP-17, D175): `@mostra/plugin-mcp-app`, Mostra's first first-party plugin, exports a published version as an MCP App, one self-contained `ui://mostra/view/<versionId>` page (`mostra export <artifact> --as mcp-app --out <dir>`), and every home has it. The host protocol gains the app channel: `app/open` opens a view through a link's secret and `app/request` runs the page's browser-protocol routes through the gateway's own checks, so an inline page in a chat host saves answers, submits and runs actions exactly as a browser page does; `app/page` answers a version's MCP App. `@mostra/mcp` adds the app-only tools such a page calls (`app_open`, `app_fields`, `app_submit` and the rest, `_meta.ui.visibility: ["app"]`), the loader page `ui://mostra/app` that `artifact_open` names, and each version's page; `artifact_open` also answers the page's handles as `structuredContent`, and tells the model where the page shows: in the chat, for a client that shows MCP Apps. `@mostra/react`'s `mcp-app` target runs a page inline in an MCP Apps host: it takes the host's look, saves, submits and runs actions through the app-only tools, saves before the host removes it, and shows a small bar with the save state, Submit where the view allows the page's own channel, "Open the full page", and a message for each feature a chat host's frame lacks. `@mostra/themes` maps Mostra's tokens to an MCP Apps host's variables (`HOST_TOKENS`).
  
  An owner instance now keeps a hosted home's submissions in the hosted order when a delivery and a read again of the same answers race ([#139](https://github.com/mostra-dev/mostra/issues/139)): it reads followed submissions again one at a time, in hosted cursor order, holds a delivery that arrives while an earlier submission waits until its turn, tries a failed read again on its own (after 1 s, growing to 60 s), and ends the row of a submission the hosted home refuses for good, so one unreadable answer never holds the rest.
  
  `artifact_verify` answers within a tool call's time ([#157](https://github.com/mostra-dev/mostra/issues/157)): past about 45 seconds it answers `{ status: "running", stage, elapsedSeconds }`, and the same call again joins the run under way, only while the source is the one it started on (a write through the tools, or a changed fingerprint, starts afresh); over the remote MCP server the owner reports verify's stages back (`relay/author.progress`) and fingerprints its workspace (`workspace/fingerprint`).
  
  In cloud chat hosts a hosted home makes each version's MCP App itself, from the version's own client files with the bundled exporter, and keeps it, so the page shown is the published version's and it shows while the owner is offline. `chatHosts` in the server's configuration reads as openly as before: an entry it can't use is logged and left out rather than stopping the server, and a chat host's render (`app` or `link`) is judged once a minute per client. An inline call stops at 45 seconds (`MOSTRA_TARGET_CALL_TOO_LONG`), below a chat host's own limit; a link minted for one person isn't opened inline; and each artifact inline keeps its own unsent answers, though a chat host gives every page one origin.

### Patch Changes

- Updated dependencies [[`71369f3`](https://github.com/mostra-dev/mostra/commit/71369f338e2c395c0c58515cc60dc81f4e371a4c)]:
  - @mostra/mcp@0.17.0
  - @mostra/plugin-mcp-app@0.17.0
  - @mostra/protocol@0.17.0
  - @mostra/themes@0.17.0

## 0.16.0

### Minor Changes

- [#190](https://github.com/mostra-dev/mostra/pull/190) [`f15eb12`](https://github.com/mostra-dev/mostra/commit/f15eb1212753da871d069ec92c1c5e035c9fc2a3) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Who signs in to a remote server, and what an idle one writes (all additive within `OPERATOR_REVISION` `2026-11-08`):
  
  - **GitHub sign-in now asks for `user:email`**, read-only access to the person's email addresses. GitHub's own consent screen says so, and people who signed in with GitHub before are asked once more for it. The sign-in then carries the primary address GitHub marks verified, even one the person keeps private, as `SignInIdentity.email` with `emailVerified: true`, so an operator can reach the people who sign in. Without a verified primary address it carries the public address as before, or none; a person who declines the scope on GitHub's screen, or an address list GitHub can't answer in time, still signs in. The server hands the address to the operator module and keeps no copy in its own directory; an upgrade clears the addresses it kept before.
  - **`operatorClients`** in the server's configuration names the operator's own Client ID Metadata Document clients (`[{ clientId, name }]`, each on a host name outside the user-content domains): the consent page names each as the server's own app, by the name the operator gives it, rather than as an app naming itself, and still asks each person once.
  - **An idle hosted home writes nothing.** Its high-water marks are written when it opens and closes, and in between only when a mark moved, rather than every 10 s, so a WAL replicator such as Litestream has nothing to ship from a server whose linked owners are idle.

### Patch Changes

- Updated dependencies []:
  - @mostra/mcp@0.16.0
  - @mostra/protocol@0.16.0
  - @mostra/themes@0.16.0

## 0.15.2

### Patch Changes

- [#177](https://github.com/mostra-dev/mostra/pull/177) [`959ca42`](https://github.com/mostra-dev/mostra/commit/959ca427e02d4871564280fa7d1be748f0ac251c) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `MOSTRA_LICENSE_UNACCEPTED` reads "a license that needs an acknowledgment" when one license is missing (it read "a license that need").
- Updated dependencies []:
  - @mostra/mcp@0.15.2
  - @mostra/protocol@0.15.2
  - @mostra/themes@0.15.2

## 0.15.1

### Patch Changes

- [#172](https://github.com/mostra-dev/mostra/pull/172) [`2764df1`](https://github.com/mostra-dev/mostra/commit/2764df1ae3e73236f45896cfef81414d0e3c2c67) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The release age (a day, for a package resolved without an exact version) no longer holds back the extension contracts' packages, `@mostra/contract-*`, wherever they sit in a plugin's tree: a plugin built on a contract released today installs today (D173). A release too young that a named package depends on is now refused with words that say it installs once it is a day old, rather than advising to name it exactly.
- Updated dependencies []:
  - @mostra/mcp@0.15.1
  - @mostra/protocol@0.15.1
  - @mostra/themes@0.15.1

## 0.15.0

### Minor Changes

- [#155](https://github.com/mostra-dev/mostra/pull/155) [`86a5ce6`](https://github.com/mostra-dev/mostra/commit/86a5ce643f79de26e30ad268c679b5643a40d308) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Plugins and source packs (D30, D31). `mostra plugin validate|add|list|remove` checks a plugin's manifest, contract ranges, entries, conflicts and licenses before its lockfile records it, for one artifact or, for exporters and CLI commands, the whole home; `verify` and `publish` load an artifact's plugins again. `mostra add` installs shadcn registry items (by URL, local file, GitHub `owner/repo/item`, a `components.json` namespace, or `plugin:<package>/<item>`) with their registry dependencies, as shadcn would, and their npm packages. A license that isn't OSI-approved, public-domain or free needs `--accept-license <id>` once, recorded in the lockfile, unless the home's host accepted it (`HomeConfig.licenses`). `mostra export --as <id>` runs an exporter a plugin contributes, and `mostra <words>` runs a plugin's CLI command.

### Patch Changes

- Updated dependencies [[`ae3f30a`](https://github.com/mostra-dev/mostra/commit/ae3f30aa73c7e067757a32f550c7fe3232d9cb41)]:
  - @mostra/protocol@0.15.0
  - @mostra/mcp@0.15.0
  - @mostra/themes@0.15.0

## 0.14.0

### Minor Changes

- [#150](https://github.com/mostra-dev/mostra/pull/150) [`2956090`](https://github.com/mostra-dev/mostra/commit/2956090ba5cca831059f4f2c376f1a4d03d308f0) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The server's own pages wear `@mostra/themes`: the API origin's sign-in, device, consent and "Sign-in can't continue" pages, and every refused navigation (an expired link, an unknown host), with no script and their stylesheet, faces and marks served by their own origin at `/_mostra/theme/*`. A new `appearance` configuration key names the server and dresses it (`theme`, `name`, `logo`, `stageLine`, `default`, `footer`); a person switches light or dark with one button, kept in the cookie `mostra-appearance`. Pages not dressed as Mostra say "Runs on Mostra", and the hosted chrome's made-with mark is on unless an operator's `policy.link` turns it off.

### Patch Changes

- Updated dependencies [[`662f879`](https://github.com/mostra-dev/mostra/commit/662f8798d719446b15f583c3b285ce0fec097b89), [`c909aa3`](https://github.com/mostra-dev/mostra/commit/c909aa323c6db9863e2797807ee792a474e0ee31)]:
  - @mostra/themes@0.14.0
  - @mostra/mcp@0.14.0
  - @mostra/protocol@0.14.0

## 0.13.0

### Minor Changes

- [#144](https://github.com/mostra-dev/mostra/pull/144) [`dcafbe0`](https://github.com/mostra-dev/mostra/commit/dcafbe05617a99f0001356d5344cd234dd5acadc) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The remote server's operator ports do what INTERFACES §18.6 says, and give an operator more to go on (all additive within `OPERATOR_REVISION` `2026-11-08`):
  
  - `limits` is asked for a hosted page's relayed actions: `run` before a run is recorded, `run.wait` before it waits for an absent owner, `call` before a plain call is relayed. A refusal answers the operator's message (403 `MOSTRA_REMOTE_LIMIT_REACHED`, or 503 `MOSTRA_REMOTE_QUEUE_FULL` for `run.wait`) with nothing recorded or relayed and the link's relayed-action rate given back; a request that joins a recorded run, or a duplicate sent meanwhile, is never asked; no answer lets the action through; and a pause, a revoked link or a closed page during the wait refuses the action then.
  - A link's `idleExpiry` is judged from its last use before the visit that asks (its views and its other sessions' activity), so a fresh visit to an idle link answers 410 and a page open and in use keeps its link.
  - GitHub sign-ins carry `publicRepos`, `publicGists` and `followers` in `SignInIdentity.facts`; an `oidc` entry of `identityProviders` may name `claims` (at most 8, never `__proto__`, `constructor` or `prototype`) that go into `facts` under their names.
  - The sender line's verifier is recorded on each sign-in identity when its provider names the person, so renaming or retiring a configured provider changes no verified name (a label with control or format characters verifies nothing), and `IdentityProvider.verifies: { label }` lets a provider the operator module supplies verify names.
  - Metering adds `bytes.held`, the client bytes a home holds, sent when it changes (falling when content is removed, 0 once when nothing is left) and for every home once a day; a window's counters go out in batches of at most 1,000.
  - `LimitQuery.versionId` names the version on `version.push` and `storage`, the same in every round of one push.

### Patch Changes

- Updated dependencies [[`dcafbe0`](https://github.com/mostra-dev/mostra/commit/dcafbe05617a99f0001356d5344cd234dd5acadc)]:
  - @mostra/protocol@0.13.0
  - @mostra/mcp@0.13.0

## 0.12.0

### Minor Changes

- [#138](https://github.com/mostra-dev/mostra/pull/138) [`74888f3`](https://github.com/mostra-dev/mostra/commit/74888f3aaacac9fe215892c97754a4d2f234fe7c) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Teams (WP-31): expected respondents with personal links (`roster/add`, `roster/remove`, `roster/get`), the waits `submitted:all` and `submitted:<N>` with the durable `roster.completed` event, `results/list` for every submission, `useRespondents()` and `usePresence()` with opt-in cursor and selection sharing that is never stored, attribution of shared fields (who, by key, and when), and the manifest's `team.visibility` (`private` unless the artifact opts in). `mostra roster get|add|remove`, `mostra results --all`, `mostra share --cloud --respondent`, and `artifact_wait`'s team conditions. On a remote server, a hosted artifact's roster lives on its hosted home, `roster.completed` reaches the operator's events, and the operator's `invitations` port hands over each personal link to mail (no mailer ships). The conformance kit adds the scenarios `team.roster` and `team.waits`.

### Patch Changes

- [#138](https://github.com/mostra-dev/mostra/pull/138) [`3fff053`](https://github.com/mostra-dev/mostra/commit/3fff0532a12871760a3c1ba4d34d0aa95e50c12b) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `verify` renders a page once more, in a fresh browser context, when one of the page's requests failed because the browser itself couldn't make the connection (`net::ERR_NO_BUFFER_SPACE`, Chromium's random local port colliding on Windows, [#132](https://github.com/mostra-dev/mostra/issues/132)), so a collision never becomes a failed-request error the artifact didn't cause. The second render's findings are the verdict's, and the supervisor's log records the second render.
- Updated dependencies [[`74888f3`](https://github.com/mostra-dev/mostra/commit/74888f3aaacac9fe215892c97754a4d2f234fe7c), [`3fff053`](https://github.com/mostra-dev/mostra/commit/3fff0532a12871760a3c1ba4d34d0aa95e50c12b)]:
  - @mostra/protocol@0.12.0
  - @mostra/mcp@0.12.0

## 0.11.0

### Minor Changes

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`9964a88`](https://github.com/mostra-dev/mostra/commit/9964a881a2a7d57738bbc0691711982f13f0aea1) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The hosted shell's trusted chrome (D161, WP-30): the sender line with the provider that verified the owner's name, the viewer with "Sign in" from the chrome (its state bound to the page's route and session, its code redeemed only there) and an anonymous viewer's own unverified name, "Never enter passwords on this page." and the report control in the footer, the paused notice, an operator's interstitial, after-submit line and made-with link, and plain pages for a page under review, a suspended account or a page moving. Every shell page now requires Trusted Types. A hosted submission refused for a rate, a limit, a pause or sign-in says so and keeps the draft.

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`e0f9a57`](https://github.com/mostra-dev/mostra/commit/e0f9a57e41ff5ff6e78f2340bfe8f0336024b98d) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Hosted pages show one link preview for every artifact ("A page sent with Mostra", `noindex`), or the title alone when the manifest sets `hosted.preview: "title"` (D161). The remote server accepts up to 1 MiB of request headers, so a sibling page filling the cookie jar never costs a hosted page its session, and a hosted frame's documents name the same framers as its refusals, an operator's outside hosts included.

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`fad4595`](https://github.com/mostra-dev/mostra/commit/fad459525cf1ee74c6fc47960c733f34bc3a81ea) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - An always-on owner instance links to a remote server with a key the server's operator issued for an account: `remote/link` (and `mostra login <server> --key-file <file>`), the server's `POST /link`, and the key kept owner-only and sent as the binding's bearer token.

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`312f1c2`](https://github.com/mostra-dev/mostra/commit/312f1c22811cbf53075a215ca71de9cbfcefd6f1) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Pausing, and the remote server's operator boundary (WP-30, RM-09, HO-09):
  
  - `mostra pause <artifact> [--reason <text>]` and `mostra resume <artifact>` (`artifact/pause`): a paused artifact stays viewable and its links keep working, while submissions answer 423 `MOSTRA_SUBMIT_PAUSED` and actions 423 `MOSTRA_ACTION_PAUSED`, keeping the draft. On an owner instance the pause also goes to every server the artifact is hosted on; a pause the server's operator made is lifted only by the operator (`MOSTRA_REMOTE_PAUSED_BY_OPERATOR`).
  - `mostra-runtime server` loads an operator module (`operator` in its configuration) and calls its ports with their time limits and no-op defaults: `limits` (shares, pushes and links fail closed with `MOSTRA_REMOTE_OPERATOR_UNAVAILABLE` when it doesn't answer, while views and answers proceed), `metering` and `events` (at least once, with stable IDs, across restarts), `abuse` (the shell's report control and the after-push hook), `policy` (interstitial, footer, after-submit line, link lifetimes), `routing` (hosts and link hosts an operator supplies, recorded for one home forever) and the server handle (quarantine, pause, suspension, link revocation, moving and restoring homes, removal), each acting on one hosted route or home only.
  - Hosted links minted without a viewer act as one anonymous viewer per browser; per-IP and per-link submission rates (`rateLimits`) answer 429 `MOSTRA_REMOTE_RATE_LIMITED` with `Retry-After`; `X-Forwarded-For` is believed only from `trustedProxies`, read from the right, and IPv6 counts per /64.
  - `FrameTicket` gains `paused` and `hosted` (the trusted chrome's facts), `Viewer` and `useViewer()` gain `verified`, and nine diagnostics join the catalog.

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`2b95dad`](https://github.com/mostra-dev/mostra/commit/2b95dadd20892c3458598b9b1c161dd7237cb5f6) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The remote MCP server (WP-30, MC-04): `mostra-runtime server` serves `@mostra/mcp`'s tools at `<apiOrigin>/mcp` over Streamable HTTP behind its authorization server, for the account a token names. Reading tools act on the account's hosted home; `artifact_create`, `artifact_verify`, `artifact_publish` and the workspace's files are relayed to the account's default owner instance (`port/relay.author`), inside its MCP workspace, and answer `MOSTRA_REMOTE_NO_INSTANCE` while none is connected; a publish answers the hosted link. `@mostra/mcp` gains `createAuthorizedEndpoint` and the bundled reference reader (`fileDocs`, `docsIndex`, `topicMarkdown`), which `mostra docs` now uses too.

### Patch Changes

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`28eaedd`](https://github.com/mostra-dev/mostra/commit/28eaedd10e789745d20329a319abd79784d4464b) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A Client ID Metadata Document is never fetched from an IPv6 address that carries a private or loopback IPv4 one (mapped, compatible, NAT64, 6to4), however it is written.

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`7206a92`](https://github.com/mostra-dev/mostra/commit/7206a92d0ebf5586747b2c7edcef82b7b281e8dc) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - An authorization code presented a second time revokes the grant its first presentation made, and a token request needs `redirect_uri` only when the authorization request named it (OAuth 2.1 §4.1.3).

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`fb0506e`](https://github.com/mostra-dev/mostra/commit/fb0506e60c21c2cc33b471817b254e21c0941c03) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A stopping gateway listener, and the remote server, reset their open connections instead of closing them ([#132](https://github.com/mostra-dev/mostra/issues/132)): a connection the server closed first stayed in TIME_WAIT on its port, where a browser's next connect from the same random port failed on Windows with `ERR_NO_BUFFER_SPACE`, the more so as a restarted instance listens on the same leased ports.

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`b9bea94`](https://github.com/mostra-dev/mostra/commit/b9bea94ba3edf30b08e00f087ecde8c4f00d94b2) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A Client ID Metadata Document is fetched again: the fetch's own DNS lookup answered Node.js with one address when it asked for all of them (its happy-eyeballs connect), so every document failed with "Invalid IP address: undefined" (found by claude.ai's connector). The hosted shell tells the viewer when it couldn't store its session, and that a reload will need the link again.

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`e122242`](https://github.com/mostra-dev/mostra/commit/e122242f33a58ec89b2ce7187fee3458e7d7c4e0) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - An identity provider's calls are bounded inside the authorization server's 10 s, an operator's provider that names nobody signs nobody in, and the device page offers an operator's providers.

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`41bd1e0`](https://github.com/mostra-dev/mostra/commit/41bd1e0dad80a5988160402de85f443803286dc4) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Dynamic Client Registration is limited to a few clients a minute per address, with `Retry-After`.

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`53f2029`](https://github.com/mostra-dev/mostra/commit/53f2029256406166dffe9eadc6ab7263a3b18f5d) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Relayed authoring sends the server none of the owner's own links: a publish's receipt crosses without its local default link, a directory lookup answers only the artifact's ID and title, and a screenshot is read only where its path really leads inside verify's cache.

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`2648650`](https://github.com/mostra-dev/mostra/commit/26486507127146ec15123d6190f1f5c8a746e9b7) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A submit that repeats a recorded one, or that its view or a pause refuses, isn't admitted by a hosted home's rates or the operator's limits, and the per-IP and per-link rates are taken together or not at all; the code grant leaves a token that isn't a code alone; a relayed screenshot is only a PNG verify wrote.

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`7f9f01b`](https://github.com/mostra-dev/mostra/commit/7f9f01b2407f91b9e0573f694cebb70b03dc0fff) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `ServerHandle.remove` records its plan in the directory first, so a removal cut off between the home's ledger and the directory is finished by the next call; the route serves nothing meanwhile and takes no push.

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`5eae2bd`](https://github.com/mostra-dev/mostra/commit/5eae2bd44faf09d952809a8abdfaa6a4f44fb4f5) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The sizes a pushed listing gives its client files, which the operator's storage limit is asked with, are held to the bytes: one size per file, a held file's size on disk, and an upload refused (with its answer, before its connection closes) when it brings another size.

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`394e2ee`](https://github.com/mostra-dev/mostra/commit/394e2eefda274e211c34d86e557f717e2b421f9e) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A suspended home or account acts nowhere (`/host`, `/files`, `/mcp`, `/link`): the operator's `accounts.status` is asked and reaches grants, refreshes and bindings; the development form approves a device code only as `accounts.resolve` decides and only where it is offered; an operator's key used on `/mcp` or `/files` links no instance; an owner's pause and an operator's are kept apart (ledger migration 15).

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`27df61b`](https://github.com/mostra-dev/mostra/commit/27df61b518428bf70887dadc70d6230f01f766c1) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A suspended account's refresh is refused for now (403 `temporarily_unavailable`), never as a sign-out; a hosted submit takes its rates before the operator's `limits` is asked and gets them back when the operator refuses; `rateLimits.perIp.requests` is applied to every request; the development device form checks the code before it resolves anyone; a hosted shell whose session isn't stored offers no sign-in.

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`e0b45ac`](https://github.com/mostra-dev/mostra/commit/e0b45acd4e567861601d8055cc094def5bca468a) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Verify recovers from a browser or runner that failed under it ([#106](https://github.com/mostra-dev/mostra/issues/106)): a warm runner launches its browser again when the one it held died, a runner that failed in itself is replaced and the page rendered again on a fresh one, and `MOSTRA_VERIFY_CRASHED` says what the runner reported. Before, one browser lost (a disk that dropped out was the sighting) failed every later verify of that runner within a second.
- Updated dependencies [[`9964a88`](https://github.com/mostra-dev/mostra/commit/9964a881a2a7d57738bbc0691711982f13f0aea1), [`fad4595`](https://github.com/mostra-dev/mostra/commit/fad459525cf1ee74c6fc47960c733f34bc3a81ea), [`91bb507`](https://github.com/mostra-dev/mostra/commit/91bb5079056db241ae5b2fd7cbc743a590c616be), [`312f1c2`](https://github.com/mostra-dev/mostra/commit/312f1c22811cbf53075a215ca71de9cbfcefd6f1), [`2b95dad`](https://github.com/mostra-dev/mostra/commit/2b95dadd20892c3458598b9b1c161dd7237cb5f6)]:
  - @mostra/protocol@0.11.0
  - @mostra/mcp@0.11.0

## 0.10.0

### Minor Changes

- [#128](https://github.com/mostra-dev/mostra/pull/128) [`f0b3cdc`](https://github.com/mostra-dev/mostra/commit/f0b3cdc5156956282d628942419b8d500673c4f6) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A remote server serves hosted pages: `mostra share <artifact> --cloud` (the host protocol's `share/start { via: "remote" }`) pushes the latest version and mints a link on the hosted home, `https://<domain>/a/<routeId>#t=…`; the shell lives on the user-content domain's apex with its session in the `X-Mostra-Shell` header (`SHELL_SESSION_HEADER`), never a cookie, and frames on the route's own label in worker mode. A respondent there sees "Your answer was sent." and no delivery state; the owner instance receives the submission through its outbox. `share/list` and `share/stop` include remote shares, and a stopped one's hosted link is revoked. `VersionPush` carries the owner's submission policy in force.

- [#128](https://github.com/mostra-dev/mostra/pull/128) [`6dbd51b`](https://github.com/mostra-dev/mostra/commit/6dbd51be267212240fd33a4b109ffeb62c503375) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra login [<server>] [--default]` signs this machine in to a remote server by the device grant, `mostra logout [<server>] [--forget]` signs it out (keeping its instance link unless `--forget`), and `mostra share <artifact> --cloud [<server>]` hosts the artifact there. `mostra status` lists the linked servers (`instance/status` gains `links`), and `remote/login` takes `default` to make this instance the account's default.

- [#128](https://github.com/mostra-dev/mostra/pull/128) [`93c04c1`](https://github.com/mostra-dev/mostra/commit/93c04c1890ebeb56d6abc7bcd2d5f2d139ae3ee5) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - An instance signs in to a remote server by the device grant (`remote/login`, `remote/login.wait`, `remote/logout`, `remote/status`), keeps its refresh token in the home, dials the server's binding and keeps it. Submissions its hosted home delivers are stored with their IDs, digest and snapshot and reach this instance's own hosts through its outbox; events of the artifacts it owns are copied once each, with `origin`. `useViewer().source` and `ViewerKind` gain `account` and `anonymous`, `EventRecord` and `Results.submission` gain `origin`, and a delivery envelope may carry the stored `snapshot` and its `cursor`.

- [#128](https://github.com/mostra-dev/mostra/pull/128) [`eec2d62`](https://github.com/mostra-dev/mostra/commit/eec2d6251a6e4b3300745cc2565668e51642d9c3) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Portable bundles: `mostra export <artifact> --out <path>` writes a published version (its builds, manifest, lockfile and source snapshot) as a directory or one `.tar.zst`, and `mostra run <bundle>` makes it the same version in another home, with the same artifact ID, version ID and digests, its server code running there. An import checks every digest, and that the manifest it records is the one its source declares, before it keeps anything (`MOSTRA_ARTIFACT_BUNDLE_INVALID`). New host protocol methods: `artifact/export` and `artifact/import`.

- [#128](https://github.com/mostra-dev/mostra/pull/128) [`e023f3f`](https://github.com/mostra-dev/mostra/commit/e023f3f651765a201400b4b5b09ef35963619100) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The relay: a hosted page's action runs and plain calls run on the artifact's owner instance, with its own secrets, over its binding (`port/relay.run`, `cancel`, `reconcile`, `call`; `relay/run.update`, `relay/call.batch`). While the owner is offline a run waits (`RunStatus` gains `waiting` in use and `unknown`), as the manifest's `hosted.offline` says: `queue` (up to its limit, then `failed` with reason `owner-offline`) or `fail` (at once), in a queue capped per artifact (`MOSTRA_REMOTE_QUEUE_FULL`) that drains in order at a bounded rate when the owner returns. A run the owner never reported within the limit is `unknown`, and its reported end replaces it once; after every reconnect the owner's accepted runs are reconciled before anything drains, and an owner restored to before runs it accepted makes them `unknown`. `RunState.ownerUnreachable` marks a running run whose owner is out of reach. By default only a signed-in viewer or a link minted for a named person may trigger a relayed action (`hosted.actions`, `MOSTRA_REMOTE_SIGN_IN_REQUIRED`). Hosted pages read their tallies. In `@mostra/react`, `run()` rejects for an `unknown` run, which keeps following for its owner's report.
  
  Server code's signals, host events and shared state in a relayed run act on the hosted home (`relay/effect`; `state/patch`'s `causation`), and so do the owner's own `state/*` and `live/push` of a hosted artifact. A hosted page's live sources run on its owner while someone views (`port/relay.live`, `relay/live.value`), redacted before they leave; `LiveState.ownerOffline` marks a value its producer can't refresh while the owner is away.
  
  A server's `rateLimits.perLink.relayedRuns` limits each link's relayed actions: past it a page gets 429 `MOSTRA_REMOTE_RATE_LIMITED` with `Retry-After`, before anything is recorded or relayed.
  
  A relayed run its owner refuses before recording it ends `failed` with reason `owner-refused`; one the connected owner never answered is sent again, which joins the owner's record if it has one.
  
  After its review: a hosted push's listing paths are checked for every system the server runs on; a binding with ports must name its own instance link; the newest session of a link is its own, and a failed reconcile is tried again; a run never ends without the output the relay lost; an expired waiting run is never sent; an `unknown` run is reconciled until the owner's end replaces it; a cancel pressed during an acknowledgement reaches the owner; followed pages and lost submissions survive a reconnect; a restore is told once; a refused push no longer blocks later ones; live values reach every server hosting an artifact.

- [#128](https://github.com/mostra-dev/mostra/pull/128) [`bb061a2`](https://github.com/mostra-dev/mostra/commit/bb061a2a17239d93bfedb13cba3654503da04f4c) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The remote server signs instances in and hosts their versions (WP-29, D165): `mostra-runtime
  server` gains the device authorization grant (`/oauth/device`, `/oauth/token`, `/oauth/revoke`,
  a device page that says approving links a machine, and a development identity provider for tests
  and first runs), with tokens kept only as hashes and refresh tokens that rotate; the network
  binding, the host protocol as JSON-RPC over WebSocket at `/host` with a bearer token, one message
  per frame up to the line limit, a ping and `mostra/ping` every 20 s and a 45 s silence limit, an
  in-band token refresh (`remote/token`) and a close within 60 s of a revoked grant; and
  `hosted/push` with version files over HTTPS (`PUT /files/<sha256>`), which stores only the client
  files a pending push names as missing, checks the listing against the output digest and never
  stores server code. The protocol adds the methods `remote/login`, `remote/login.wait`,
  `remote/logout`, `remote/status`, `remote/token` and `hosted/push`, `RemoteLink`, the `acct_`,
  `hom_`, `lnk_` and `rte_` IDs, `mostra/initialize`'s `link` and `InstanceInfo`'s `hosted` mode,
  `share/start`'s `via: "remote"` and `server`, and the `MOSTRA_REMOTE_*` diagnostics a hosted
  artifact's owner and viewers meet.

- [#128](https://github.com/mostra-dev/mostra/pull/128) [`09ebb64`](https://github.com/mostra-dev/mostra/commit/09ebb643f70362a4170e6e7b03b2ac5848b11d7b) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra-runtime server --data <dir> [--config <file>] [--listen <host:port>]` starts the remote server's core: it holds its data directory with a lock the operating system releases when the process ends, so a second server refuses it and a crashed one never leaves it locked; it refuses a data directory on a network filesystem (`MOSTRA_HOME_NETWORK_FILESYSTEM`) and a configuration it can't use, naming the key (`MOSTRA_REMOTE_CONFIG_INVALID`); and it routes requests by their exact `Host`. New diagnostic area: `REMOTE`.

- [#128](https://github.com/mostra-dev/mostra/pull/128) [`622ac47`](https://github.com/mostra-dev/mostra/commit/622ac475f0a58e7508925724ed7e51f4b90fe50c) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A hosted home restored from a backup rotates its incarnation: after `mostra-runtime server --restored <homeId|all>`, when it opens below the high-water marks the server recorded for it, and when its owner instance reconnects with a committed cursor or relay mark above what it holds. The owner then continues after the restored head, keeps what it imported and records `remote.regressed`; a page whose cursor is past the head reads a fresh snapshot.
  
  An owner instance whose home was restored from a backup reads the hosted submissions it lost again (`hosted/submission`) and imports each once, with its IDs and digest.

- [#128](https://github.com/mostra-dev/mostra/pull/128) [`b9e6780`](https://github.com/mostra-dev/mostra/commit/b9e67808da7d67cba596d9f1019ed83aa69acfb0) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Counts by choice: a manifest's `tally` names a fixed-choice field, and Mostra counts each accepted submission's choice in the submit transaction and pushes the counts to viewers under `useLive("$tally/<field>")`, with no server code. A value outside the listed choices counts nothing, and below `minTotal` viewers see only the total. The manifest also takes `hosted`, the settings a remote server reads. A page that long-polls (behind a quick tunnel) now hears of an action's end at once, instead of up to 20 seconds later, because the shell's own poll of the same view no longer takes the page's run updates ([#119](https://github.com/mostra-dev/mostra/issues/119)).

### Patch Changes

- [#128](https://github.com/mostra-dev/mostra/pull/128) [`e0d2ab8`](https://github.com/mostra-dev/mostra/commit/e0d2ab8d68d8e3537d50e8a55375e51f0d44e064) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `useLive` reports `ownerOffline: true` on a hosted page while the page's owner is offline, so its producer can't refresh the value: `data` stays the last value, from `at`. The Skill's sharing reference covers the `hosted` manifest key and what `waiting` and `unknown` runs mean.
  
  A publish made after the owner's link had nothing left to push now reaches its servers: the push queue's drain no longer stays registered once it ended before its first await. A share to two servers hosts the artifact on both, and their answers reach the owner with their own origin.
- Updated dependencies [[`f0b3cdc`](https://github.com/mostra-dev/mostra/commit/f0b3cdc5156956282d628942419b8d500673c4f6), [`6dbd51b`](https://github.com/mostra-dev/mostra/commit/6dbd51be267212240fd33a4b109ffeb62c503375), [`93c04c1`](https://github.com/mostra-dev/mostra/commit/93c04c1890ebeb56d6abc7bcd2d5f2d139ae3ee5), [`eec2d62`](https://github.com/mostra-dev/mostra/commit/eec2d6251a6e4b3300745cc2565668e51642d9c3), [`e023f3f`](https://github.com/mostra-dev/mostra/commit/e023f3f651765a201400b4b5b09ef35963619100), [`bb061a2`](https://github.com/mostra-dev/mostra/commit/bb061a2a17239d93bfedb13cba3654503da04f4c), [`09ebb64`](https://github.com/mostra-dev/mostra/commit/09ebb643f70362a4170e6e7b03b2ac5848b11d7b), [`622ac47`](https://github.com/mostra-dev/mostra/commit/622ac475f0a58e7508925724ed7e51f4b90fe50c), [`b9e6780`](https://github.com/mostra-dev/mostra/commit/b9e67808da7d67cba596d9f1019ed83aa69acfb0)]:
  - @mostra/protocol@0.10.0

## 0.9.0

### Patch Changes

- [#120](https://github.com/mostra-dev/mostra/pull/120) [`9b2acf9`](https://github.com/mostra-dev/mostra/commit/9b2acf916a9fd762a62b6c087f560c541e742755) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - On a page whose submission policy is `none`, `results` says it takes no submissions and points at its shared state and signals, and the MCP server's artifact report shows that state; `mostra wait --until signal:<name>` prints the signal's name and payload ([#115](https://github.com/mostra-dev/mostra/issues/115)).
- Updated dependencies [[`1c414a8`](https://github.com/mostra-dev/mostra/commit/1c414a854fc8c205e24c7220d6da97945b7b820a), [`9b2acf9`](https://github.com/mostra-dev/mostra/commit/9b2acf916a9fd762a62b6c087f560c541e742755)]:
  - @mostra/protocol@0.9.0

## 0.8.0

### Minor Changes

- [#108](https://github.com/mostra-dev/mostra/pull/108) [`9e0fe3c`](https://github.com/mostra-dev/mostra/commit/9e0fe3cc2d2e2534ac3ec31d0bb45029b94237e8) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra new` (`artifact/create`) also writes an `AGENTS.md` with the artifact's loop (verify, publish, wait, results), its rules and where the guide is, pinned to this release's CLI, and a `CLAUDE.md` that imports it, so the next agent working in the directory knows how to finish the artifact. `files` lists all three; a retried creation completes them as it completes the entry.

### Patch Changes

- [#108](https://github.com/mostra-dev/mostra/pull/108) [`895e62a`](https://github.com/mostra-dev/mostra/commit/895e62aa1a6bcd275173ab2285953a3e56a377e7) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `useLive` stays `isLoading` until a source's first value or error arrives, when the artifact's producer is loading it. A source whose producer hadn't produced yet was reported loaded with no data, so a page could render (or crash on) a missing value, and `verify` judged and screenshotted the page before its data arrived. The gateway says which sources a first load is on its way for (`LiveState.awaiting`, additive), so a key only `mostra push` writes, or a source that only streams, is never waited for.
- Updated dependencies [[`895e62a`](https://github.com/mostra-dev/mostra/commit/895e62aa1a6bcd275173ab2285953a3e56a377e7)]:
  - @mostra/protocol@0.8.0

## 0.7.0

### Minor Changes

- [#100](https://github.com/mostra-dev/mostra/pull/100) [`7b65b43`](https://github.com/mostra-dev/mostra/commit/7b65b43fefc04527229abcb77fb04385a4a2b02a) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Sharing (D158). `mostra share <artifact> --tailnet` opens an artifact to the people of your tailnet through Tailscale Serve, each known by their tailnet identity; `mostra share <artifact> --public` opens it to anyone holding the link through a Cloudflare quick tunnel (or Tailscale Funnel with `--via funnel`), for 1 hour by default and 7 days at most. `mostra share stop` and `mostra share list` end and list shares; the host protocol has `share/start`, `share/stop` and `share/list`, and `instance/status` reports active shares, which keep a daemon running. Each tunnel address is a gateway face of its own on loopback, so a request is judged by the socket it came through, never by its `Host`. Frames on another site than their shell (a Cloudflare share, a host's external bases) enter in worker mode: a bootstrap page, Mostra's service worker, and single-use tickets for event streams, long polls and WebSockets; where a tunnel holds streams back, pages long-poll. Hosts get the `addressing` port (`port/addressing.externalBase`, HO-10) in the SDK, the Rust crate and the conformance kit, whose new `ports.addressing` scenario, and the shares in `ports.identity`, run through local stand-ins for `tailscale` and `cloudflared`.

### Patch Changes

- Updated dependencies [[`7b65b43`](https://github.com/mostra-dev/mostra/commit/7b65b43fefc04527229abcb77fb04385a4a2b02a)]:
  - @mostra/protocol@0.7.0

## 0.6.2

### Patch Changes

- [#94](https://github.com/mostra-dev/mostra/pull/94) [`c6f49b9`](https://github.com/mostra-dev/mostra/commit/c6f49b9bbc55cf318e55fad7ce530276e1b8960f) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The gateway keeps an idle connection open for 305 s instead of Node's 5 s, longer than Chromium (300 s) and Firefox (115 s) keep theirs, so browsers reuse their connections and close them themselves. On Windows 11, Chromium's random local ports collided with the connections the gateway had closed, and a frame occasionally failed to load with `ERR_NO_BUFFER_SPACE` ([#66](https://github.com/mostra-dev/mostra/issues/66), D157).
- Updated dependencies [[`e33361f`](https://github.com/mostra-dev/mostra/commit/e33361ff9c886b81daf1dada40ff481444f92cb0)]:
  - @mostra/protocol@0.6.2

## 0.6.1

### Patch Changes

- [#90](https://github.com/mostra-dev/mostra/pull/90) [`753f3de`](https://github.com/mostra-dev/mostra/commit/753f3deed9bef96c96b671c4973fd799bedb2b81) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Dependency updates, each past its 7-day release age: React 19.3.1, React Router 8.5.0, Vite 8.3.4, Zod 4.6.7, `@hono/node-server` 2.1.5, undici 8.12.3, Playwright 1.64.1 (the same browsers as 1.64.0), and in the warm set Base UI 1.9.0, Radix 1.8.1, Motion 14.4.0, TanStack Table 9.3.1 and the other minor and patch releases of its libraries; the installer's pnpm 10.34.7.

- [#90](https://github.com/mostra-dev/mostra/pull/90) [`b267c4b`](https://github.com/mostra-dev/mostra/commit/b267c4b263a2e864ed7e9891917760e7e2041d6e) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A `mostra dev` session whose connection closes while it starts no longer takes the instance down: the start stops the dev server it was starting before it removes the session's directory, and a cleanup that fails is reported, never an uncaught error ([#35](https://github.com/mostra-dev/mostra/issues/35)). An instance that does stop on an uncaught error now records the error and where it was thrown in the home's log.

- [#90](https://github.com/mostra-dev/mostra/pull/90) [`0c9d1f2`](https://github.com/mostra-dev/mostra/commit/0c9d1f2c5f6335fa5dc993364c362c01ea487f93) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The runtime bundles ship Node.js 24.22.1, a security release of the 24 LTS line (fixes in http, dns, tls, the permission model, crypto and brotli; OpenSSL 3.5.9), pinned by the SHA-256s of its signed `SHASUMS256.txt`.
- Updated dependencies [[`753f3de`](https://github.com/mostra-dev/mostra/commit/753f3deed9bef96c96b671c4973fd799bedb2b81)]:
  - @mostra/protocol@0.6.1

## 0.6.0

### Minor Changes

- [#79](https://github.com/mostra-dev/mostra/pull/79) [`e903d95`](https://github.com/mostra-dev/mostra/commit/e903d952bc51fd108c736ae7d4bb4ff610f133dc) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Windows (x64 and arm64) is supported like macOS and Linux: the development switch `MOSTRA_DEV_WINDOWS` is gone, and every other platform still fails closed with `MOSTRA_PLATFORM_UNSUPPORTED`.

### Patch Changes

- Updated dependencies [[`dace950`](https://github.com/mostra-dev/mostra/commit/dace950c6ca7004ea7e11f1b07c23e9abea8de18), [`ee5a888`](https://github.com/mostra-dev/mostra/commit/ee5a8883ec3cfd8c0f3d849f2b5a78b761e39c4a)]:
  - @mostra/protocol@0.6.0

## 0.5.0

### Patch Changes

- [#75](https://github.com/mostra-dev/mostra/pull/75) [`5afc703`](https://github.com/mostra-dev/mostra/commit/5afc70310653dabcf886df19d1a19754bf3290aa) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - When an artifact's server code keeps crashing and its worker is parked, every live source of that version now says so (`MOSTRA_RUNTIME_WORKER_PARKED`). Before, a source whose producer was still starting at the last crash showed a generic failure, or nothing at all, and its page waited without a word ([#42](https://github.com/mostra-dev/mostra/issues/42)).

- [#75](https://github.com/mostra-dev/mostra/pull/75) [`e48e7aa`](https://github.com/mostra-dev/mostra/commit/e48e7aad93787e3f2a8e41c6088239bcc2f11178) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Security updates: Vite 8.3.3 for the builder (its `launch-editor` could be led to run a command on Windows, GHSA-587h-7wmj-h5pm), Zod 4.6.6 for every wire schema (validating an oversized constrained collection could exhaust memory, GHSA-mrhx-c7xc-m3w5), and undici 8.12.2 for the SDK's bundle downloads (unbounded memory in its EventSource parser, GHSA-4qv8-2p9j-2685).
- Updated dependencies [[`7893700`](https://github.com/mostra-dev/mostra/commit/78937009ac67a4780b3c29017b5e84dd818d6f75), [`c3c0052`](https://github.com/mostra-dev/mostra/commit/c3c0052183bcc02b27d755001419d1e55a3a8e7f), [`e48e7aa`](https://github.com/mostra-dev/mostra/commit/e48e7aad93787e3f2a8e41c6088239bcc2f11178)]:
  - @mostra/protocol@0.5.0

## 0.4.0

### Minor Changes

- [#62](https://github.com/mostra-dev/mostra/pull/62) [`dbcfc31`](https://github.com/mostra-dev/mostra/commit/dbcfc31ff3bbb75a95d013317a528e6be3a16ea7) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - On Windows (still behind `MOSTRA_DEV_WINDOWS=1`), `mostra-runtime service install` registers the home's daemon as a Task Scheduler task at the user's logon, run without a window by `mostra-win-service.exe` beside the helper, which restarts it 10 s after an unexpected exit; `service uninstall` stops the daemon cleanly and removes the task. `service status` reports, on Windows, whether Task Scheduler holds the task (`registered`). A worker that ends with a Windows status reports it in hexadecimal (`0xC0000005`).

### Patch Changes

- [#62](https://github.com/mostra-dev/mostra/pull/62) [`182e47d`](https://github.com/mostra-dev/mostra/commit/182e47d28a3659fbd1a5df3144e020a344f75d19) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra dev` keeps React Fast Refresh on Windows, where it recognises the entry as Vite names it (`C:/…`); it mirrors a file an editor holds or is saving on the next sync instead of losing the change, removes a file from the preview only when two syncs in a row miss it (an editor that moves the old file aside before writing the new one), titles a source without a manifest as publish does, and removes a session's directory through the platform layer, which rides out a file Windows still holds for a moment.

- [#62](https://github.com/mostra-dev/mostra/pull/62) [`a3f895a`](https://github.com/mostra-dev/mostra/commit/a3f895af2fc3a86cc974aa288a8f7053aa0206b0) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - An instance recognises its home however a client spells it: on Windows a short (8.3) name such as `C:\Users\RUNNER~1\…` or another case no longer refuses the session with `MOSTRA_HOME_MISMATCH`, and `mostra-runtime service` names the login service by the home as the daemon spells it.

- [#62](https://github.com/mostra-dev/mostra/pull/62) [`f65a3ff`](https://github.com/mostra-dev/mostra/commit/f65a3ff0d3440573b7848ff9c6f752f9ee64e2da) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The gateway reads and drops what a client is still sending after refusing its request (for at most 5 s and 16 MiB) instead of letting the connection close at once. A client that read its answer only after sending everything (a browser sending a megabyte of cookies, on Windows above all) got a reset instead of the page that clears its cookies.

- [#62](https://github.com/mostra-dev/mostra/pull/62) [`e9e52ec`](https://github.com/mostra-dev/mostra/commit/e9e52ec435f7847b96635e1e9bada74543b76602) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - On Windows, the login service's daemon stops in order when the user's session ends. `mostra daemon uninstall` stops it in order from any logon session, and removes the task even when the home lost its definition. A task removed in Task Scheduler no longer keeps a hand-started daemon from its idle exit. The launcher's stop event has a random name, and the launcher refuses an event that another user created under it. A home is compared by its exact native real path, so two directories NTFS keeps apart are never the same home.
- Updated dependencies [[`fe84a16`](https://github.com/mostra-dev/mostra/commit/fe84a160c095c6dfe29f3ed5c956ae36407c788f)]:
  - @mostra/protocol@0.4.0

## 0.3.0

### Minor Changes

- [#54](https://github.com/mostra-dev/mostra/pull/54) [`bb00a14`](https://github.com/mostra-dev/mostra/commit/bb00a1474c4737e800d5c38824c3250fe3b43890) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The runtime gains a platform layer and runs its supervisor, ledger, builder and dependency store on Windows x64 and arm64, behind the development switch `MOSTRA_DEV_WINDOWS=1` until Windows support is complete: the home defaults to `%LOCALAPPDATA%\mostra` and is owner-only by access control, attached clients reach the supervisor through an owner-only named pipe, and every child runs in a Job Object that ends with it, recorded by PID and creation time. Every other platform still fails closed with `MOSTRA_PLATFORM_UNSUPPORTED`. `ProcessManager` gains `killAll()`, which ends every child at once at the supervisor's exit.

### Patch Changes

- Updated dependencies [[`bb00a14`](https://github.com/mostra-dev/mostra/commit/bb00a1474c4737e800d5c38824c3250fe3b43890)]:
  - @mostra/protocol@0.3.0

## 0.2.0

### Minor Changes

- [#44](https://github.com/mostra-dev/mostra/pull/44) [`8772efe`](https://github.com/mostra-dev/mostra/commit/8772efeaf48e77765e6c3953c213704dd35c8de5) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Hosts can name the people who open their links (D143): a host that registers the `identity` port is asked who a browser is when it exchanges a link minted without a viewer, and the session acts as that person (a viewer of kind `host`). `null` keeps the home's local user; a host that took identity over and can't answer refuses the link with `MOSTRA_HOST_IDENTITY_UNAVAILABLE`. The SDK serves it as `ports.identity.resolve`. The shell explains that refusal to the viewer.

### Patch Changes

- Updated dependencies [[`0ff9ae5`](https://github.com/mostra-dev/mostra/commit/0ff9ae5b682ab9b9d5db42b9984d553ce025428b)]:
  - @mostra/protocol@0.2.0

## 0.1.0

### Minor Changes

- [#24](https://github.com/mostra-dev/mostra/pull/24) [`c37abca`](https://github.com/mostra-dev/mostra/commit/c37abca1b7d39e72781aac0b01e3a81ef20de0e6) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Fixes from WP-08's Claude Opus review (D136). Arguments a page sends can't be registered symbols, async iterables, bigints of more than 10,000 digits or promises that never settle, and are checked before a run is recorded or a worker starts (`checkArgumentFrames`); a typed-array subclass such as `Buffer` crosses as its built-in base. A run whose action returned despite a cancel ends `succeeded` with its result. A page sees only its own viewer's signals from server code, no `host.*` event, `action.*` events only for runs it may see, and `worker.crashed` without its cause. An unknown function answers 404 before anything is recorded. A worker that dies during its start counts as one crash. Results and live values are redacted as values, bytes included; multi-line secrets line by line. A client key joins only a run of its own function. Live producers reconcile without scanning every artifact. Slow readers get coalesced run and live updates, pages render at most once per frame, and `runs/attach` takes `held` so a renewal reads only what is newer (`RunState.logFrom`, `batchFrom`). Migration 7 refuses replacing a run and changing its result batches.

- [#37](https://github.com/mostra-dev/mostra/pull/37) [`532b9c1`](https://github.com/mostra-dev/mostra/commit/532b9c1503a366796be4b6948914648337d429c0) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Run from a runtime bundle (RT-01, D142): verify renders with the bundle's own browser whatever `PLAYWRIGHT_BROWSERS_PATH` the environment names, and the children that run an artifact's own code (package installs and workers) find the runtime's private Node.js first on their `PATH`, so a lifecycle script or server code that runs `node` works on a machine with no other Node.js.

- [#29](https://github.com/mostra-dev/mostra/pull/29) [`ffc9ba5`](https://github.com/mostra-dev/mostra/commit/ffc9ba512599c25636faf88c182ee208c0780394) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Serve the CLI's methods (D140): `view/default`, one-time launch tickets (`view/launch`, exchanged
  by the shell from `#l=`), `instance/check`, and `gc/run`, which keeps every version a submission,
  view, run, session, live value, review set, field, live pinned link, baseline or follow names, and
  collects the rest as tombstones (`version_collected`, migration 9) along with unused snapshots, lock
  layouts, store packages and verify caches, serialized with publish, verify and installs. A home
  that a host spawned or configured is marked `hostConfigured` in `config.json`.
  
  Serve `mostra dev` (`dev/start`, `dev/stop`, `dev/notify`, D140 item 12): a development preview of
  unpublished source in its own sandbox, with Vite's hot updates through the gateway's checks, server
  code that runs for real and restarts when it changes, and submissions reported to the session and
  delivered nowhere. The shell marks it "Development preview, not published".

- [#20](https://github.com/mostra-dev/mostra/pull/20) [`df3b959`](https://github.com/mostra-dev/mostra/commit/df3b95986eebb913dc4e9a51a87d4fd90db7488e) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Serve the shell's trusted controls (WP-07): the shell channel's Submit and Choose, follow and
  carry-over routes on the shell origin, the shell's own event stream, the submit channels in force
  per view from the `trustedControls` port or `HomeConfig.submitChannels` (D108), orphans computed
  against each version's field coverage, which builds now record in `registry.json` (D109), and the
  browser-protocol revision in `envDigest`. Ledger migration 6 adds view controls, follows and each
  field's version number.

- [#12](https://github.com/mostra-dev/mostra/pull/12) [`33d4558`](https://github.com/mostra-dev/mostra/commit/33d4558718bcd9f14f3d80ded0c551cbb2e303fb) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Dependencies (D95): an artifact may import any npm package. Packages outside the warm set install
  on demand through pnpm 10 into the home's shared, content-addressed store, in an install child that
  runs in the artifact's directory with the artifact environment, and are linked into one layout per
  lockfile whose peers resolve to the warm set's single React. Each artifact keeps a working lockfile
  with exact pins, frozen into its version's `lock.yaml` and its `envDigest`, so a version rebuilds
  offline from the store. `deps/add` adds packages; the `explicit` dependency policy refuses other
  imports with `MOSTRA_DEP_MISSING`; offline requests for packages the store lacks fail at once with
  `MOSTRA_DEP_OFFLINE`. The warm set gains the rest of the kit's libraries. A package's undeclared
  dependency can no longer be taken from a `node_modules` above the home. `SpawnSpec.onStdout`
  receives a child's output lines.

- [#14](https://github.com/mostra-dev/mostra/pull/14) [`f9906d5`](https://github.com/mostra-dev/mostra/commit/f9906d507527fc16af18c42d64edc8915dbb7e6b) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Add the gateway (WP-05): every instance serves the shell and each opened artifact on stably leased
  loopback ports, turns capability links into origin-bound `HttpOnly; SameSite=Strict` sessions with
  single-use frame tickets, checks every request's Host, Origin, CSRF token, content type and scope,
  and serves published versions straight from disk with no process. `view/url`, `view/rotate` and
  `view/revoke` mint, replace and end capability links; every publish receipt carries the artifact's
  default link; `instance/status` reports where the gateway listens. `mostra-runtime host|daemon`
  take `--bind` and `--url-host` for a wider bind. Every mutating method now refuses a `requestId`
  reused with other parameters (`MOSTRA_HOST_REQUEST_ID_REUSED`) instead of replaying another
  request's result.

- [#6](https://github.com/mostra-dev/mostra/pull/6) [`60c4309`](https://github.com/mostra-dev/mostra/commit/60c4309b5c25606c419ac64e196e41e90bf18c8f) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - First release of `@mostra/runtime`: the supervisor that owns a Mostra home. `mostra-runtime host`
  serves the host protocol over stdio and `mostra-runtime daemon` over the home's socket, with
  `mostra/initialize` negotiation, `instance/status` and `mostra/shutdown`. A home's owner holds the
  ledger's exclusive lock, so racing starters converge on one supervisor and attach to it through
  `instance.json`; the ledger runs SQLite in WAL mode with `synchronous=FULL`, migrations with a
  backup, and fails closed when its file disappears. Every child runs in its own process group, is
  recorded with its PID and start time, and is reaped after a crash. macOS and Linux only; other
  platforms fail closed with `MOSTRA_PLATFORM_UNSUPPORTED`.

- [#16](https://github.com/mostra-dev/mostra/pull/16) [`0f08829`](https://github.com/mostra-dev/mostra/commit/0f088298896bfc2750d155e35846a9a860aa9916) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The interaction ledger (WP-06): drafts and artifact state with per-field compare-and-set and replayable mutation IDs; the submit transaction under `once`, `epochs` and `none`, with write-once submissions bound to the exact version and view; the outbox delivering to hosts' `submissions` ports in order, with backoff and redelivery by `deliveryId`, and draft mirrors; events with filters, durable subscriptions, acknowledgments and compaction; signals; `wait`; results as JSON and Markdown; the host methods `state/get`, `state/patch`, `results/get`, `wait` and `events/*`; and the browser protocol's first revision, `2026-10-15` (`fields`, `submit`, `signal`, `events`, `events/poll`). `view/url` takes a `viewer`, frame tickets record a view, and `HomeConfig` takes `submission` and `ports`.

- [#10](https://github.com/mostra-dev/mostra/pull/10) [`c7db95c`](https://github.com/mostra-dev/mostra/commit/c7db95c93ebdfbdabc71e75532e3b0189f234e0b) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Publish artifacts: `artifact/create`, `artifact/publish`, `artifact/list` and `artifact/get`. A
  builder child (Vite 8, React 19.3, MDX 3, Tailwind 4) turns a single `.tsx`, `.jsx` or `.mdx` file,
  or a directory with pages, components, `"use server"` modules, live sources, data and assets, into
  an immutable, content-addressed version, with no `package.json`; the source is snapshotted into the
  home, publishing is atomic, and the supervisor never loads artifact code. Every child process now
  starts behind a gate that opens once it is recorded, so a supervisor crash never leaves an
  unrecorded child running.

- [#24](https://github.com/mostra-dev/mostra/pull/24) [`e6e80f8`](https://github.com/mostra-dev/mostra/commit/e6e80f889914757b51472ffc7e26c7fc59050403) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Server code's packages run from their own directories (D135): the server build keeps package imports external, and the worker resolves them from the layout the version was built against, so native addons load and packages find the files beside them. A removed layout is installed again from the store before a worker starts, and a version whose warm packages the runtime no longer holds runs against the ones it locked.

- [#24](https://github.com/mostra-dev/mostra/pull/24) [`8fbec16`](https://github.com/mostra-dev/mostra/commit/8fbec16f1d66da8ced05724d8c2bb99151492ed9) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Run artifact server code (WP-08): one worker per active version with server code, started on
  first need through the `WorkerLauncher` seam, with plain calls, durable action runs (keys,
  re-attach, cancel, `interrupted` after a crash, logs capped at 1 MB), secrets from the home's
  owner-only store or a host's `secrets` port, signals, host events and state from server code,
  live sources and `live/push`, `secret/*` methods, workers and the idle exit in `instance/status`,
  the daemon's 30-minute idle exit and `--always-on`, and `mostra-runtime service
  install|uninstall|status` for the home's login service.

- [#27](https://github.com/mostra-dev/mostra/pull/27) [`7e283c2`](https://github.com/mostra-dev/mostra/commit/7e283c229947cd0904ab95803dc48cc52570ac43) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `verify` and publish's gate (WP-09, D138). `artifact/verify` builds and type-checks an artifact's source, renders it headlessly in a sandbox (a scratch ledger with the real interaction, actions, live and gateway code, so nothing of the home is touched), runs a smoke test that calls only server functions checking `dryRun()`, lints field IDs, compares the page with the last passing version (contracts, ARIA and pixels), and returns one `VerifyVerdict` with stable codes, screenshots at DPR 1 with token estimates for Claude, GPT and Gemini, ARIA snapshots and timings; `artifact/progress` reports its stages. `artifact/publish` reuses the verdict cached for the source and environment digests or runs verify, promotes verify's build, refuses on errors with `MOSTRA_PUBLISH_VERIFY_FAILED`, and with `force` records the error codes; a source that didn't build is never published. Versions record `verify: { status, verifyRevision }` (migration 8). New diagnostic areas and codes: `VERIFY`, `TYPE`, `FIELD`, `RUNTIME`, `CONSOLE`, `NETWORK`, `A11Y`, `SMOKE`, `REGRESSION`, `MOSTRA_PUBLISH_VERIFY_FAILED`, `MOSTRA_ENV_BROWSER_MISSING`. The client runtime installs a field probe for the `verify` target, and the shell shows only the frame for it. `@mostra/verify` is the new runner package. The warm set gains `@types/react`, `@types/react-dom` and `@types/node` for the type check.

### Patch Changes

- [#24](https://github.com/mostra-dev/mostra/pull/24) [`5b8ab1f`](https://github.com/mostra-dev/mostra/commit/5b8ab1fb31825286bd48a9767e17927f746c7f82) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A link sees only the runs of functions it may run, before anything is attached for it; a run's
  progress and a live source's errors are redacted like its other output; a call during a worker's
  idle stop waits for it instead of starting workers the version can't hold; a publish that clears a
  park starts the artifact's live producers again, also when it reuses the version.

- [#24](https://github.com/mostra-dev/mostra/pull/24) [`6bf1423`](https://github.com/mostra-dev/mostra/commit/6bf1423d3201ca9feb362aa1c49a265181573b9f) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A daemon whose home has a login service installed never exits for lack of work, whoever started
  it; the systemd unit escapes newlines and `%` in paths.

- [#24](https://github.com/mostra-dev/mostra/pull/24) [`224beed`](https://github.com/mostra-dev/mostra/commit/224beed8f2b431c45e09be932e03769e5d25594b) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A worker the watchdog stops while its heap is near the limit is reported as out of memory, not as
  hung: near the limit, garbage collection stalls the event loop before the heap gives out.

- [#24](https://github.com/mostra-dev/mostra/pull/24) [`6427fc2`](https://github.com/mostra-dev/mostra/commit/6427fc28e055460ecf556bffd5541b7a46d13c8b) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A run without a key is its viewer's own: other viewers can't attach, cancel or follow it, and a
  client key never joins another viewer's run. Keyed runs stay shared by every viewer that may run
  the function.

- [#24](https://github.com/mostra-dev/mostra/pull/24) [`aff6c50`](https://github.com/mostra-dev/mostra/commit/aff6c50f54f81a64ecf2eab04c5de7fba47e944e) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A secret written into the home's store by hand while the instance runs is redacted like any other
  once server code reads it.

- [#37](https://github.com/mostra-dev/mostra/pull/37) [`47500cc`](https://github.com/mostra-dev/mostra/commit/47500cc59597a00a16787fb8e23b1f8f78b1767c) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `verify` no longer fails an artifact that imports an npm package without type declarations: TypeScript's TS7016 alone made the type check exit 1, which verify read as a check that never ran (`MOSTRA_TYPE_ERROR`) beside the intended `MOSTRA_TYPE_UNTYPED_PACKAGE` warning (D138 item 8). Any error TypeScript printed now explains its exit, whatever severity Mostra gives it.

- [#24](https://github.com/mostra-dev/mostra/pull/24) [`ec6a96d`](https://github.com/mostra-dev/mostra/commit/ec6a96d65291e6994fdf786b56bd62cba5418a8a) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A worker is stopped for silence only after three unanswered watchdog pings in a row, so a ping
  queued behind a large result never stops a worker; plain calls stop at 16 MiB of result like runs,
  a reader that goes away cancels its call, and a cancel ends a run at once while its worker starts.
- Updated dependencies [[`c37abca`](https://github.com/mostra-dev/mostra/commit/c37abca1b7d39e72781aac0b01e3a81ef20de0e6), [`f86a1d3`](https://github.com/mostra-dev/mostra/commit/f86a1d33ee3dcff3e32578876d41c423338dbdde), [`db2d46c`](https://github.com/mostra-dev/mostra/commit/db2d46c8d27077de225e73543007c69cf7598ff7), [`2fa9414`](https://github.com/mostra-dev/mostra/commit/2fa94140fa30d0a036efe04e1b750d8db6b82721), [`ea68d0a`](https://github.com/mostra-dev/mostra/commit/ea68d0abc2fa93e372865b0f504a1c4d79c21c57), [`c148a7b`](https://github.com/mostra-dev/mostra/commit/c148a7bd9f3175ef6f44e989354d6583e5e41009), [`f1f7bd0`](https://github.com/mostra-dev/mostra/commit/f1f7bd0c38fc3a7567f6e3a2714fcd064bf4408a), [`a0ba1b6`](https://github.com/mostra-dev/mostra/commit/a0ba1b6349cf537a6086c16dafdbc8305dedeb94), [`67f353c`](https://github.com/mostra-dev/mostra/commit/67f353cd7c13af4ae265279ba91053f77428b7b7), [`dd5648f`](https://github.com/mostra-dev/mostra/commit/dd5648ff254e153b4eac5e8cab61979f725730db), [`ec6a96d`](https://github.com/mostra-dev/mostra/commit/ec6a96d65291e6994fdf786b56bd62cba5418a8a), [`59aaab3`](https://github.com/mostra-dev/mostra/commit/59aaab33455cc9bf8e91bca24d97c1b84123212e), [`66af0b5`](https://github.com/mostra-dev/mostra/commit/66af0b5b54d76c8d0c7c898033a9919ae010d571), [`8bce8c7`](https://github.com/mostra-dev/mostra/commit/8bce8c78f5f0b6b10f9928d8de261961e5b7dc0a), [`7e283c2`](https://github.com/mostra-dev/mostra/commit/7e283c229947cd0904ab95803dc48cc52570ac43)]:
  - @mostra/protocol@0.1.0
