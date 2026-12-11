# @mostra/verify

## 1.0.3

### Patch Changes

- Updated dependencies []:
  - @mostra/protocol@1.0.3

## 1.0.2

### Patch Changes

- Updated dependencies [[`bf5da6b`](https://github.com/mostra-dev/mostra/commit/bf5da6b57a2159fec0408689b4c647567672af97), [`17e3ce1`](https://github.com/mostra-dev/mostra/commit/17e3ce1155d932090fe8f5ded4f57b49224ddd44)]:
  - @mostra/protocol@1.0.2

## 1.0.1

### Patch Changes

- Updated dependencies []:
  - @mostra/protocol@1.0.1

## 1.0.0

### Patch Changes

- Updated dependencies []:
  - @mostra/protocol@1.0.0

## 0.24.1

### Patch Changes

- [#361](https://github.com/mostra-dev/mostra/pull/361) [`404f401`](https://github.com/mostra-dev/mostra/commit/404f401e0d4ef0a0ad38d08fd50c3d80325e0d2e) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `verify`'s smoke test ends when the page is still: a control its own interaction removed (a questionnaire's "Add a comment" button, which becomes the box it opens) no longer holds the smoke test for a minute, so a questionnaire's smoke test takes seconds, and the box it reveals is used too. The verdict's `smoke.settleTimeouts` counts interactions whose wait for the page reached its limit, and a page that never settles after any of them gets the hint `MOSTRA_SMOKE_SLOW_SETTLE`, naming what held it.
- Updated dependencies [[`3612cb5`](https://github.com/mostra-dev/mostra/commit/3612cb52f6aa4fdbf0f2e0fd99680f4a326b514e), [`73f085c`](https://github.com/mostra-dev/mostra/commit/73f085cb732e098d013a195c1d08614f6a82e2c7), [`404f401`](https://github.com/mostra-dev/mostra/commit/404f401e0d4ef0a0ad38d08fd50c3d80325e0d2e)]:
  - @mostra/protocol@0.24.1

## 0.24.0

### Minor Changes

- Security fixes before the first release, from an independent security review of Mostra commissioned by the maintainer. The advisories are published with this release. Everything is additive within the host protocol's revision and `OPERATOR_REVISION` `2026-11-08`.
  
  - **What runs on a machine is its owner's choice.** A linked machine takes a chat app's authoring only when its owner turned it on with `mostra login <server> --authoring`; the server can't turn it on. A machine an operator links with its key (`remote/link`) builds only pages that run nothing of their own outside a browser, and refuses one that brings server functions, actions, live sources, demo builds, plugins, packages outside the kit, build-time stylesheet code or a reference to a file outside the page with `MOSTRA_REMOTE_PAGE_RUNS_CODE`; its verify browser reaches only the public internet. A chat app's authoring goes to the machine that holds the page. `remote/status` reports each link's `authoring`. `mostra run <bundle>` adds a version to an artifact the home already has only with `--into-existing` (`MOSTRA_ARTIFACT_EXISTS` otherwise). A linked server reaches only the runs, versions and directories that are its own.
  - **The remote server bounds what it holds.** A setting with a documented default bounds each of: a page's drafts, a hosted home's ledger, new anonymous viewers per address, review threads, comments and crops, live keys a view follows, an account's bindings and their message size, MCP requests in flight, OAuth `state`, device codes, wrong secrets per address, and the unsent bytes of a reader that stopped reading (`bounds` in the server's configuration). A refusal names its limit (`MOSTRA_REMOTE_STORAGE_FULL` for storage). MCP batches are refused; a crop is stored only as a whole PNG; version files no home references are collected after a day; hosted draft events keep a digest, not the value; one home's refused operator event no longer holds back another's, and an event or meter batch the operator refuses for good (an `OperatorRefusal`, or refused while it takes others) is set aside, listed and sent again through the server handle's `setAside` and `redeliver`.
  - **The trusted chrome can't be imitated or covered.** On a hosted page the frame gets no fullscreen, camera, microphone, location, display capture, clipboard read or payment (and the answers say so in `Permissions-Policy`), no popup escapes its sandbox, and a label opened in a tab of its own serves nothing. The sender line marks only what the provider verified ("signed in with GitHub as @ada"). A Submit label can't read as the shell's words through hidden or look-alike characters, and a page's confirmation shows under "From the page". The shell keeps the keyboard while a person types into its dialogs, spends a bounded share of each second on what the frame sends (the rest waits, in order), and lists twenty blockers by name. `verify` judges a page once its last server answer is drawn, and its browser's WebRTC uses only connections through a page's proxy.
  - **A page's access rules hold.** Wrong secrets are counted per address, so they never lock a link out for others. A page taken down stops taking answers, runs and calls on pages already open; a pause, a revoked link or a takedown also stops runs that waited for the owner. The latest version's action rules apply whatever version a viewer opened. A tally shows viewers its counts in steps of five answers (`batch`, down to 1), the owner every answer. A failed relayed run's stack stays on the owner's machine.
  - **Sign-in and device linking can't be turned against a person.** The device page names the machine and when it asked, and the person approving chooses whether it takes their chat apps' authoring. User codes are rate-limited and found by an index. Early sign-in errors of apps that name themselves show a page rather than redirect. A metadata document's refusal names no address. The development provider's page exists only for a development provider. A host an operator supplies offers no page sign-in.

### Patch Changes

- `verify` works with its browser on an external disk on macOS ([#106](https://github.com/mostra-dev/mostra/issues/106)). The system's privacy control for removable volumes kept the browser's separate GPU process from reading its own files there, so every page ended `MOSTRA_RUNTIME_NOT_READY` or `MOSTRA_VERIFY_CRASHED`; on macOS the verify browser now draws in its own process, which reads them, with the same pixels.

- Comments work inside tabs and other parts of a page that can be hidden ([#250](https://github.com/mostra-dev/mostra/issues/250)). A comment's anchor keeps the tab, `details` or named part it was made in and the field it points at, and never a path through an ID React or a component library generated. While its tab isn't shown, the comment draws no pin, and its thread says where it is ("In the tab “Round 1”"). Showing the comment chooses that tab again. Its crop is taken with that tab open, and a place the page no longer shows fails with its reason rather than picturing another place. Comments made before this release keep their anchor; one whose words are gone shows no pin instead of one where they stood.
  
  The Comment button beside selected words stays readable on hover and while pressed, in both themes, and stays where it first appears, so the first click opens the comment box ([#257](https://github.com/mostra-dev/mostra/issues/257)). Pressing it no longer moves it, and it appears once the selection is made rather than following the words while they are still being dragged over.

- Third-party minor and patch releases: ws 8.23.0 (fixes GHSA-37g9-w4hg-h9qr) under the remote server's binding, React Router 8.5.2 (fixes GHSA-2rq8-3rm6-2w8f and GHSA-qhgm-jj2j-75wj) in the warm set pages use, axe-core 4.14.1 in verify's accessibility check, and Vite 8.3.8, Rolldown 1.3.3, Tailwind CSS 4.3.5 and the kit's libraries at their latest patches. The published type declarations keep a number written in hexadecimal as written (`WAIT_MAX_MS = 0x7fffffff`, the same value).
- Updated dependencies [`49ef398`, `49ef398`, `49ef398`, `49ef398`, `49ef398`, `49ef398`, `49ef398`, `49ef398`]:
  - @mostra/protocol@0.24.0

## 0.23.1

### Patch Changes

- [#321](https://github.com/mostra-dev/mostra/pull/321) [`8b6edc5`](https://github.com/mostra-dev/mostra/commit/8b6edc540d8046fde3dc735067bd9911c9adcf00) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra verify` names an error event that carries no error object by its message and place, instead of reporting "null" ([#288](https://github.com/mostra-dev/mostra/issues/288)), and takes the browser's own "ResizeObserver loop completed with undelivered notifications" notice as a hint (`MOSTRA_CONSOLE_WARNING`), since it breaks nothing, so a page that scales an element to its container passes.
- Updated dependencies [[`2cc4049`](https://github.com/mostra-dev/mostra/commit/2cc4049eae374faa893c8cd3a516a654bb72c538), [`676583b`](https://github.com/mostra-dev/mostra/commit/676583b0d5ec1da0501257a7d9850e42a0ee0bc8), [`f602154`](https://github.com/mostra-dev/mostra/commit/f6021540785fae73a0f35b706c18a71e390b4156), [`d232ecd`](https://github.com/mostra-dev/mostra/commit/d232ecdc62c63519092dea902aefc76d5356775c)]:
  - @mostra/protocol@0.23.1

## 0.23.0

### Patch Changes

- Updated dependencies [[`923577c`](https://github.com/mostra-dev/mostra/commit/923577c4a66de6992f6950e0b440b2eab5b67d8c)]:
  - @mostra/protocol@0.23.0

## 0.22.0

### Patch Changes

- [#255](https://github.com/mostra-dev/mostra/pull/255) [`0ec0391`](https://github.com/mostra-dev/mostra/commit/0ec0391726c91a17a4b78be8ad2b3a2519dacf93) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The kit wraps every library of its default set, each a module that reads the page's theme and takes `className`: `@mostra/kit/charts` (bar, line, area and donut charts on Recharts), `/echarts`, `/data-table` (TanStack Table 9), `/mermaid`, `/flow` (React Flow 13), `/code` (Shiki, and a CodeMirror editor that saves as a field), `/math` (KaTeX), and, installed on demand at the kit's pins, `/map` (MapLibre and deck.gl on a world outline that needs no tile server), `/scene` (react-three-fiber) and `/whiteboard` (Excalidraw, saved as a field). `@mostra/kit/team` shows who is here, their cursors, who has answered and who changed a shared field, from the team hooks. A questionnaire inside a `Page` titles itself as a section, and a lone button in a `Page` keeps its own width ([#242](https://github.com/mostra-dev/mostra/issues/242)). Verify reads the editor's and the whiteboard's fields, type-checks a kit module's on-demand libraries against the installed ones, and leaves an input inside `data-mostra-transient` (a table's search) unjudged.
- Updated dependencies []:
  - @mostra/protocol@0.22.0

## 0.21.0

### Patch Changes

- Updated dependencies [[`b6384f2`](https://github.com/mostra-dev/mostra/commit/b6384f2a200c1c552a2f94e79466a0899580db50)]:
  - @mostra/protocol@0.21.0

## 0.20.0

### Minor Changes

- [#244](https://github.com/mostra-dev/mostra/pull/244) [`12b5b07`](https://github.com/mostra-dev/mostra/commit/12b5b0796ee09e6aa50e0410679c049f9df71795) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The review layer (WP-20): comments pinned on any content in the shell's overlay, with replies, resolve and reopen, mentions, every anchor layer and a crop of each place; review sets in `@mostra/kit/review` (gallery, focus, synchronized compare with a difference view, and the trusted Choose); `registerAnchorProvider` and `useReviewSurface` in `@mostra/react`; `mostra review export`; and the `reviews` and `capture` host ports.

### Patch Changes

- [#244](https://github.com/mostra-dev/mostra/pull/244) [`b4d39b0`](https://github.com/mostra-dev/mostra/commit/b4d39b033760a8b80ee615f0d46b04ad09d61ee9) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Comment mode on a phone: the comments panel peeks (expandable) instead of covering the page, a picked place always shows its composer, a drag or a wheel scrolls the page (`mostra/review.scroll`), pins scrolled out of view aren't drawn, and a crop of selected words highlights exactly those words.
- Updated dependencies [[`4540c0c`](https://github.com/mostra-dev/mostra/commit/4540c0c335822da6e1cb757db1e1e7bdc9a29b23), [`c06fa31`](https://github.com/mostra-dev/mostra/commit/c06fa31bed473eddc348b3cc0bc638c0f7a1ff47), [`b4d39b0`](https://github.com/mostra-dev/mostra/commit/b4d39b033760a8b80ee615f0d46b04ad09d61ee9), [`3c8737c`](https://github.com/mostra-dev/mostra/commit/3c8737c3ff4ac1ed846ce2ca146b91afc5ea7ce0), [`8720320`](https://github.com/mostra-dev/mostra/commit/87203205993c53e10f5d61167751d6725b2bc849)]:
  - @mostra/protocol@0.20.0

## 0.19.1

### Patch Changes

- Updated dependencies []:
  - @mostra/protocol@0.19.1

## 0.19.0

### Patch Changes

- [#215](https://github.com/mostra-dev/mostra/pull/215) [`837f993`](https://github.com/mostra-dev/mostra/commit/837f99365ce1c2de2c05095841a68d4942116982) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Writing with the kit (WP-18, D181). `mostra theme list` and `mostra theme show` (host methods `theme/list` and `theme/show`) show the themes a page can wear and what each sets; `mostra verify --theme <stack>` tries another look for one run, and the verdict names the theme a page was built in. Verify's lint names churned APIs with their fix (`MOSTRA_LINT_API_CHANGED`: `framer-motion`, `react-router-dom`, `reactflow`, TanStack Table 8, Zod 3's string formats, Mermaid's deprecated calls, Tailwind 3's classes and directives, shadcn's old `cn` helper), the other base's idiom (`MOSTRA_KIT_WRONG_BASE`, from the type check's TS2322) and Tailwind CSS that Tailwind never reads (`MOSTRA_KIT_CSS_UNPROCESSED`); `mostra verify --fix` writes those fixes and verifies again. `mostra new` writes the theme into the manifest. Verify no longer calls a radio already holding its value unbound ([#158](https://github.com/mostra-dev/mostra/issues/158)). `mostra add <name>` asks the instance which bare names are the kit's items (`pack/kit`), so a command naming only npm packages reaches `deps/add` with its result as before; a home's default stack (`HomeConfig.look.theme`) names built-in themes and `"host"` only, and `mostra dev` and `theme/show` build the stack publish builds. Verify names an unbound editable element again.
- Updated dependencies [[`837f993`](https://github.com/mostra-dev/mostra/commit/837f99365ce1c2de2c05095841a68d4942116982), [`837f993`](https://github.com/mostra-dev/mostra/commit/837f99365ce1c2de2c05095841a68d4942116982)]:
  - @mostra/protocol@0.19.0

## 0.18.0

### Patch Changes

- Updated dependencies []:
  - @mostra/protocol@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies [[`71369f3`](https://github.com/mostra-dev/mostra/commit/71369f338e2c395c0c58515cc60dc81f4e371a4c)]:
  - @mostra/protocol@0.17.0

## 0.16.0

### Patch Changes

- Updated dependencies []:
  - @mostra/protocol@0.16.0

## 0.15.2

### Patch Changes

- Updated dependencies []:
  - @mostra/protocol@0.15.2

## 0.15.1

### Patch Changes

- Updated dependencies []:
  - @mostra/protocol@0.15.1

## 0.15.0

### Patch Changes

- Updated dependencies [[`ae3f30a`](https://github.com/mostra-dev/mostra/commit/ae3f30aa73c7e067757a32f550c7fe3232d9cb41)]:
  - @mostra/protocol@0.15.0

## 0.14.0

### Patch Changes

- Updated dependencies []:
  - @mostra/protocol@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies [[`dcafbe0`](https://github.com/mostra-dev/mostra/commit/dcafbe05617a99f0001356d5344cd234dd5acadc)]:
  - @mostra/protocol@0.13.0

## 0.12.0

### Patch Changes

- [#138](https://github.com/mostra-dev/mostra/pull/138) [`3fff053`](https://github.com/mostra-dev/mostra/commit/3fff0532a12871760a3c1ba4d34d0aa95e50c12b) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `verify` renders a page once more, in a fresh browser context, when one of the page's requests failed because the browser itself couldn't make the connection (`net::ERR_NO_BUFFER_SPACE`, Chromium's random local port colliding on Windows, [#132](https://github.com/mostra-dev/mostra/issues/132)), so a collision never becomes a failed-request error the artifact didn't cause. The second render's findings are the verdict's, and the supervisor's log records the second render.
- Updated dependencies [[`74888f3`](https://github.com/mostra-dev/mostra/commit/74888f3aaacac9fe215892c97754a4d2f234fe7c), [`3fff053`](https://github.com/mostra-dev/mostra/commit/3fff0532a12871760a3c1ba4d34d0aa95e50c12b)]:
  - @mostra/protocol@0.12.0

## 0.11.0

### Patch Changes

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`e0b45ac`](https://github.com/mostra-dev/mostra/commit/e0b45acd4e567861601d8055cc094def5bca468a) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Verify recovers from a browser or runner that failed under it ([#106](https://github.com/mostra-dev/mostra/issues/106)): a warm runner launches its browser again when the one it held died, a runner that failed in itself is replaced and the page rendered again on a fresh one, and `MOSTRA_VERIFY_CRASHED` says what the runner reported. Before, one browser lost (a disk that dropped out was the sighting) failed every later verify of that runner within a second.
- Updated dependencies [[`9964a88`](https://github.com/mostra-dev/mostra/commit/9964a881a2a7d57738bbc0691711982f13f0aea1), [`fad4595`](https://github.com/mostra-dev/mostra/commit/fad459525cf1ee74c6fc47960c733f34bc3a81ea), [`91bb507`](https://github.com/mostra-dev/mostra/commit/91bb5079056db241ae5b2fd7cbc743a590c616be), [`312f1c2`](https://github.com/mostra-dev/mostra/commit/312f1c22811cbf53075a215ca71de9cbfcefd6f1), [`2b95dad`](https://github.com/mostra-dev/mostra/commit/2b95dadd20892c3458598b9b1c161dd7237cb5f6)]:
  - @mostra/protocol@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies [[`f0b3cdc`](https://github.com/mostra-dev/mostra/commit/f0b3cdc5156956282d628942419b8d500673c4f6), [`6dbd51b`](https://github.com/mostra-dev/mostra/commit/6dbd51be267212240fd33a4b109ffeb62c503375), [`93c04c1`](https://github.com/mostra-dev/mostra/commit/93c04c1890ebeb56d6abc7bcd2d5f2d139ae3ee5), [`eec2d62`](https://github.com/mostra-dev/mostra/commit/eec2d6251a6e4b3300745cc2565668e51642d9c3), [`e023f3f`](https://github.com/mostra-dev/mostra/commit/e023f3f651765a201400b4b5b09ef35963619100), [`bb061a2`](https://github.com/mostra-dev/mostra/commit/bb061a2a17239d93bfedb13cba3654503da04f4c), [`09ebb64`](https://github.com/mostra-dev/mostra/commit/09ebb643f70362a4170e6e7b03b2ac5848b11d7b), [`622ac47`](https://github.com/mostra-dev/mostra/commit/622ac475f0a58e7508925724ed7e51f4b90fe50c), [`b9e6780`](https://github.com/mostra-dev/mostra/commit/b9e67808da7d67cba596d9f1019ed83aa69acfb0)]:
  - @mostra/protocol@0.10.0

## 0.9.0

### Patch Changes

- Updated dependencies [[`1c414a8`](https://github.com/mostra-dev/mostra/commit/1c414a854fc8c205e24c7220d6da97945b7b820a), [`9b2acf9`](https://github.com/mostra-dev/mostra/commit/9b2acf916a9fd762a62b6c087f560c541e742755)]:
  - @mostra/protocol@0.9.0

## 0.8.0

### Patch Changes

- Updated dependencies [[`895e62a`](https://github.com/mostra-dev/mostra/commit/895e62aa1a6bcd275173ab2285953a3e56a377e7)]:
  - @mostra/protocol@0.8.0

## 0.7.0

### Patch Changes

- Updated dependencies [[`7b65b43`](https://github.com/mostra-dev/mostra/commit/7b65b43fefc04527229abcb77fb04385a4a2b02a)]:
  - @mostra/protocol@0.7.0

## 0.6.2

### Patch Changes

- [#94](https://github.com/mostra-dev/mostra/pull/94) [`4e81b4c`](https://github.com/mostra-dev/mostra/commit/4e81b4c1ceeb47808d3ef4296ec6a2172a2a847c) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The shell loads the artifact's frame again when its load failed: a frame that loaded without greeting the shell within 6 s, or that greeted nothing within 12 s, is entered again with a new ticket, up to three times with a growing pause, after which the shell says the page didn't load. Before, such a frame stayed on "Connecting…" until the viewer reloaded. On Windows 11, Chromium's random local ports occasionally fail a connection with `ERR_NO_BUFFER_SPACE` ([#66](https://github.com/mostra-dev/mostra/issues/66), D157). `verify` drives the same shell, loads a failed frame again once, gives each frame entry its own wait for readiness, and counts failed requests of the frame the page ends in only, never of a frame the shell replaced.
- Updated dependencies [[`e33361f`](https://github.com/mostra-dev/mostra/commit/e33361ff9c886b81daf1dada40ff481444f92cb0)]:
  - @mostra/protocol@0.6.2

## 0.6.1

### Patch Changes

- [#90](https://github.com/mostra-dev/mostra/pull/90) [`753f3de`](https://github.com/mostra-dev/mostra/commit/753f3deed9bef96c96b671c4973fd799bedb2b81) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Dependency updates, each past its 7-day release age: React 19.3.1, React Router 8.5.0, Vite 8.3.4, Zod 4.6.7, `@hono/node-server` 2.1.5, undici 8.12.3, Playwright 1.64.1 (the same browsers as 1.64.0), and in the warm set Base UI 1.9.0, Radix 1.8.1, Motion 14.4.0, TanStack Table 9.3.1 and the other minor and patch releases of its libraries; the installer's pnpm 10.34.7.
- Updated dependencies [[`753f3de`](https://github.com/mostra-dev/mostra/commit/753f3deed9bef96c96b671c4973fd799bedb2b81)]:
  - @mostra/protocol@0.6.1

## 0.6.0

### Patch Changes

- Updated dependencies [[`dace950`](https://github.com/mostra-dev/mostra/commit/dace950c6ca7004ea7e11f1b07c23e9abea8de18), [`ee5a888`](https://github.com/mostra-dev/mostra/commit/ee5a8883ec3cfd8c0f3d849f2b5a78b761e39c4a)]:
  - @mostra/protocol@0.6.0

## 0.5.0

### Patch Changes

- Updated dependencies [[`7893700`](https://github.com/mostra-dev/mostra/commit/78937009ac67a4780b3c29017b5e84dd818d6f75), [`c3c0052`](https://github.com/mostra-dev/mostra/commit/c3c0052183bcc02b27d755001419d1e55a3a8e7f), [`e48e7aa`](https://github.com/mostra-dev/mostra/commit/e48e7aad93787e3f2a8e41c6088239bcc2f11178)]:
  - @mostra/protocol@0.5.0

## 0.4.0

### Patch Changes

- [#62](https://github.com/mostra-dev/mostra/pull/62) [`4b6a4cb`](https://github.com/mostra-dev/mostra/commit/4b6a4cbaaea9dfbd6964bbc1cdedfb51e5bdbf01) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - On Windows a worker or the verify runner that ends no longer signals a process group, which Windows doesn't have: its gate's Job Object ends its descendants.
- Updated dependencies [[`fe84a16`](https://github.com/mostra-dev/mostra/commit/fe84a160c095c6dfe29f3ed5c956ae36407c788f)]:
  - @mostra/protocol@0.4.0

## 0.3.0

### Patch Changes

- Updated dependencies [[`bb00a14`](https://github.com/mostra-dev/mostra/commit/bb00a1474c4737e800d5c38824c3250fe3b43890)]:
  - @mostra/protocol@0.3.0

## 0.2.0

### Patch Changes

- Updated dependencies [[`0ff9ae5`](https://github.com/mostra-dev/mostra/commit/0ff9ae5b682ab9b9d5db42b9984d553ce025428b)]:
  - @mostra/protocol@0.2.0

## 0.1.0

### Minor Changes

- [#27](https://github.com/mostra-dev/mostra/pull/27) [`7e283c2`](https://github.com/mostra-dev/mostra/commit/7e283c229947cd0904ab95803dc48cc52570ac43) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `verify` and publish's gate (WP-09, D138). `artifact/verify` builds and type-checks an artifact's source, renders it headlessly in a sandbox (a scratch ledger with the real interaction, actions, live and gateway code, so nothing of the home is touched), runs a smoke test that calls only server functions checking `dryRun()`, lints field IDs, compares the page with the last passing version (contracts, ARIA and pixels), and returns one `VerifyVerdict` with stable codes, screenshots at DPR 1 with token estimates for Claude, GPT and Gemini, ARIA snapshots and timings; `artifact/progress` reports its stages. `artifact/publish` reuses the verdict cached for the source and environment digests or runs verify, promotes verify's build, refuses on errors with `MOSTRA_PUBLISH_VERIFY_FAILED`, and with `force` records the error codes; a source that didn't build is never published. Versions record `verify: { status, verifyRevision }` (migration 8). New diagnostic areas and codes: `VERIFY`, `TYPE`, `FIELD`, `RUNTIME`, `CONSOLE`, `NETWORK`, `A11Y`, `SMOKE`, `REGRESSION`, `MOSTRA_PUBLISH_VERIFY_FAILED`, `MOSTRA_ENV_BROWSER_MISSING`. The client runtime installs a field probe for the `verify` target, and the shell shows only the frame for it. `@mostra/verify` is the new runner package. The warm set gains `@types/react`, `@types/react-dom` and `@types/node` for the type check.

### Patch Changes

- Updated dependencies [[`c37abca`](https://github.com/mostra-dev/mostra/commit/c37abca1b7d39e72781aac0b01e3a81ef20de0e6), [`f86a1d3`](https://github.com/mostra-dev/mostra/commit/f86a1d33ee3dcff3e32578876d41c423338dbdde), [`db2d46c`](https://github.com/mostra-dev/mostra/commit/db2d46c8d27077de225e73543007c69cf7598ff7), [`2fa9414`](https://github.com/mostra-dev/mostra/commit/2fa94140fa30d0a036efe04e1b750d8db6b82721), [`ea68d0a`](https://github.com/mostra-dev/mostra/commit/ea68d0abc2fa93e372865b0f504a1c4d79c21c57), [`c148a7b`](https://github.com/mostra-dev/mostra/commit/c148a7bd9f3175ef6f44e989354d6583e5e41009), [`f1f7bd0`](https://github.com/mostra-dev/mostra/commit/f1f7bd0c38fc3a7567f6e3a2714fcd064bf4408a), [`a0ba1b6`](https://github.com/mostra-dev/mostra/commit/a0ba1b6349cf537a6086c16dafdbc8305dedeb94), [`67f353c`](https://github.com/mostra-dev/mostra/commit/67f353cd7c13af4ae265279ba91053f77428b7b7), [`dd5648f`](https://github.com/mostra-dev/mostra/commit/dd5648ff254e153b4eac5e8cab61979f725730db), [`ec6a96d`](https://github.com/mostra-dev/mostra/commit/ec6a96d65291e6994fdf786b56bd62cba5418a8a), [`59aaab3`](https://github.com/mostra-dev/mostra/commit/59aaab33455cc9bf8e91bca24d97c1b84123212e), [`66af0b5`](https://github.com/mostra-dev/mostra/commit/66af0b5b54d76c8d0c7c898033a9919ae010d571), [`8bce8c7`](https://github.com/mostra-dev/mostra/commit/8bce8c78f5f0b6b10f9928d8de261961e5b7dc0a), [`7e283c2`](https://github.com/mostra-dev/mostra/commit/7e283c229947cd0904ab95803dc48cc52570ac43)]:
  - @mostra/protocol@0.1.0
