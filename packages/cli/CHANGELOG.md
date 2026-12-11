# @mostra/cli

## 1.0.3

### Patch Changes

- Updated dependencies []:
  - @mostra/sdk@1.0.3
  - @mostra/mcp@1.0.3
  - @mostra/protocol@1.0.3

## 1.0.2

### Patch Changes

- Updated dependencies [[`bf5da6b`](https://github.com/mostra-dev/mostra/commit/bf5da6b57a2159fec0408689b4c647567672af97), [`17e3ce1`](https://github.com/mostra-dev/mostra/commit/17e3ce1155d932090fe8f5ded4f57b49224ddd44)]:
  - @mostra/protocol@1.0.2
  - @mostra/mcp@1.0.2
  - @mostra/sdk@1.0.2

## 1.0.1

### Patch Changes

- [#389](https://github.com/mostra-dev/mostra/pull/389) [`d8b963f`](https://github.com/mostra-dev/mostra/commit/d8b963ff90e596497c11a3cb12301b2680f49db2) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Anonymous CLI usage data now works in release builds. Earlier releases were built without the telemetry endpoint and sent nothing. The standalone `mostra` CLI sends the anonymous events listed at https://docs.mostradev.com/telemetry. It prints a notice once before it sends anything; in the EU, the EEA, the UK, Switzerland and nearby countries, and when the time zone is UTC or unknown, it asks first and sends nothing until you say yes. Turn it off with `mostra telemetry off`, `MOSTRA_TELEMETRY=0` or `DO_NOT_TRACK=1`. Embedded use never sends anything: the SDK, the Rust crate, an instance a host starts, and `mostra mcp --embedded`, as harness plugins start it.
- Updated dependencies []:
  - @mostra/mcp@1.0.1
  - @mostra/protocol@1.0.1
  - @mostra/sdk@1.0.1

## 1.0.0

### Major Changes

- Mostra 1.0, the first public release. Nothing in the packages changes from 0.24.1: 1.0.0 marks the public surface (API reports, diagnostic codes, CLI flags and JSON output, configuration keys) as stable, so a breaking change to it now takes a new major version (D192). The host protocol keeps its dated revisions. The release's notes for people meeting Mostra are on the GitHub release.

### Patch Changes

- Updated dependencies []:
  - @mostra/mcp@1.0.0
  - @mostra/protocol@1.0.0
  - @mostra/sdk@1.0.0

## 0.24.1

### Patch Changes

- Updated dependencies [[`3612cb5`](https://github.com/mostra-dev/mostra/commit/3612cb52f6aa4fdbf0f2e0fd99680f4a326b514e), [`73f085c`](https://github.com/mostra-dev/mostra/commit/73f085cb732e098d013a195c1d08614f6a82e2c7), [`404f401`](https://github.com/mostra-dev/mostra/commit/404f401e0d4ef0a0ad38d08fd50c3d80325e0d2e)]:
  - @mostra/protocol@0.24.1
  - @mostra/mcp@0.24.1
  - @mostra/sdk@0.24.1

## 0.24.0

### Minor Changes

- Security fixes before the first release, from an independent security review of Mostra commissioned by the maintainer. The advisories are published with this release. Everything is additive within the host protocol's revision and `OPERATOR_REVISION` `2026-11-08`.
  
  - **What runs on a machine is its owner's choice.** A linked machine takes a chat app's authoring only when its owner turned it on with `mostra login <server> --authoring`; the server can't turn it on. A machine an operator links with its key (`remote/link`) builds only pages that run nothing of their own outside a browser, and refuses one that brings server functions, actions, live sources, demo builds, plugins, packages outside the kit, build-time stylesheet code or a reference to a file outside the page with `MOSTRA_REMOTE_PAGE_RUNS_CODE`; its verify browser reaches only the public internet. A chat app's authoring goes to the machine that holds the page. `remote/status` reports each link's `authoring`. `mostra run <bundle>` adds a version to an artifact the home already has only with `--into-existing` (`MOSTRA_ARTIFACT_EXISTS` otherwise). A linked server reaches only the runs, versions and directories that are its own.
  - **The remote server bounds what it holds.** A setting with a documented default bounds each of: a page's drafts, a hosted home's ledger, new anonymous viewers per address, review threads, comments and crops, live keys a view follows, an account's bindings and their message size, MCP requests in flight, OAuth `state`, device codes, wrong secrets per address, and the unsent bytes of a reader that stopped reading (`bounds` in the server's configuration). A refusal names its limit (`MOSTRA_REMOTE_STORAGE_FULL` for storage). MCP batches are refused; a crop is stored only as a whole PNG; version files no home references are collected after a day; hosted draft events keep a digest, not the value; one home's refused operator event no longer holds back another's, and an event or meter batch the operator refuses for good (an `OperatorRefusal`, or refused while it takes others) is set aside, listed and sent again through the server handle's `setAside` and `redeliver`.
  - **The trusted chrome can't be imitated or covered.** On a hosted page the frame gets no fullscreen, camera, microphone, location, display capture, clipboard read or payment (and the answers say so in `Permissions-Policy`), no popup escapes its sandbox, and a label opened in a tab of its own serves nothing. The sender line marks only what the provider verified ("signed in with GitHub as @ada"). A Submit label can't read as the shell's words through hidden or look-alike characters, and a page's confirmation shows under "From the page". The shell keeps the keyboard while a person types into its dialogs, spends a bounded share of each second on what the frame sends (the rest waits, in order), and lists twenty blockers by name. `verify` judges a page once its last server answer is drawn, and its browser's WebRTC uses only connections through a page's proxy.
  - **A page's access rules hold.** Wrong secrets are counted per address, so they never lock a link out for others. A page taken down stops taking answers, runs and calls on pages already open; a pause, a revoked link or a takedown also stops runs that waited for the owner. The latest version's action rules apply whatever version a viewer opened. A tally shows viewers its counts in steps of five answers (`batch`, down to 1), the owner every answer. A failed relayed run's stack stays on the owner's machine.
  - **Sign-in and device linking can't be turned against a person.** The device page names the machine and when it asked, and the person approving chooses whether it takes their chat apps' authoring. User codes are rate-limited and found by an index. Early sign-in errors of apps that name themselves show a page rather than redirect. A metadata document's refusal names no address. The development provider's page exists only for a development provider. A host an operator supplies offers no page sign-in.

### Patch Changes

- `mostra share --public` finds `cloudflared` on the PATH of the command that asks, not only on the PATH Mostra's background process started with ([#319](https://github.com/mostra-dev/mostra/issues/319)). When it can't find it, the message names every directory it looked in and the way round it (`MOSTRA_CLOUDFLARED`, then `mostra daemon restart`). `share/start` gains `searchPath`.

- What an agent learns without the Agent Skill: the MCP server's instructions and the `artifact_create`, `artifact_publish` descriptions, the help of `mostra new`, `verify`, `publish`, `share` and `wait` (a new "Before you run it" section, and `notes` in `--help --json`), and the `AGENTS.md` that `mostra new` writes now say who answers a page (one person, or one answer from each with `scope: "per-viewer"`, or rounds with `epochs`), how to wait for several people (`submitted:all`), to verify before publishing, and to build from the kit's parts in the page's theme. The scaffolded `AGENTS.md` names the Skill as `npx skills add mostra-dev/mostra-plugin`, as everywhere else ([#308](https://github.com/mostra-dev/mostra/issues/308)).

- A page that takes one answer in total says so where more than one person can reach it. When a page whose submission is `once` for the whole artifact gains a second person (the roster's second entry, a second personal link from `open --new --viewer`, `artifact_open` with `viewer` or `share --respondent`) or a public link, `roster add`, `open`, `share` and `publish` warn with `MOSTRA_SUBMIT_ONCE_SHARED`: the first answer closes it for everyone. The warning names the two fixes (`scope: "per-viewer"`, or `epochs`) and reaches the MCP tools' results too. `verify` hints `MOSTRA_SUBMIT_ONCE_UNSCOPED` for `submission: { policy: "once" }` with no scope. The default stays; `scope: "per-artifact"` says one answer in total is meant, and ends the warning. The results of `roster/add`, `view/url`, `share/start` and `artifact/publish` gain `warnings`, and the templates for one person (`questionnaire`, `proposal`, `review`, `demo`) name their scope.

- The Agent Skill (`mostra docs guide`) and the templates' notes: an answered round of questions stays as it was and follow-ups go in a new round ([#254](https://github.com/mostra-dev/mostra/issues/254)); the policy for one person or several, by who answers; a recorded approval doesn't depend on its action's effect, and how to compare a viewer with a roster entry ([#295](https://github.com/mostra-dev/mostra/issues/295)); a page's own text in any language while Mostra's parts are in English ([#301](https://github.com/mostra-dev/mostra/issues/301)); verify's real times ([#310](https://github.com/mostra-dev/mostra/issues/310)); the CLI commands the MCP tools stand for ([#315](https://github.com/mostra-dev/mostra/issues/315)); sending a page as a file and running it on the reader's machine when there's no tunnel ([#320](https://github.com/mostra-dev/mostra/issues/320)); and the agent-experience study's lines ([#317](https://github.com/mostra-dev/mostra/issues/317)): local links, keeping Mostra running, names on the roster, comments as well as answers, the cause before the blank page, never forcing a page people answer, what the screenshots don't show, watched files, the tally's `minTotal` ([#300](https://github.com/mostra-dev/mostra/issues/300)).

- Each release's tag is now an annotated tag signed with gitsign by the release workflow, and each GitHub release carries the runtime bundles' build provenance as `mostra-<version>.intoto.jsonl`; SECURITY.md says how to verify a tag, a bundle and an npm package.

- The runtime bundle's archive is unpacked with tar 8 (twenty node-tar advisories fixed upstream). A bundle path with a backslash is now refused on every platform, as it already was outside Windows.
- Updated dependencies [`49ef398`, `49ef398`, `49ef398`, `49ef398`, `49ef398`, `49ef398`, `49ef398`, `49ef398`, `49ef398`, `49ef398`]:
  - @mostra/protocol@0.24.0
  - @mostra/mcp@0.24.0
  - @mostra/sdk@0.24.0

## 0.23.1

### Patch Changes

- [#321](https://github.com/mostra-dev/mostra/pull/321) [`2cc4049`](https://github.com/mostra-dev/mostra/commit/2cc4049eae374faa893c8cd3a516a654bb72c538) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra publish`, `mostra roster add` and `mostra open --viewer` now say when a link opens only on this computer (its address is `127.0.0.1`), and, while no login service keeps Mostra running, that the links stop answering after 30 idle minutes: a warning, `MOSTRA_SHARE_LINKS_LOCAL`, on stderr and in `--json`'s `warnings`, naming `mostra share --cloud --respondent` and `mostra daemon install` ([#287](https://github.com/mostra-dev/mostra/issues/287), [#297](https://github.com/mostra-dev/mostra/issues/297)). `roster add` no longer says "Send each person their own link" for such links, and names the share command for its people instead.

- [#321](https://github.com/mostra-dev/mostra/pull/321) [`676583b`](https://github.com/mostra-dev/mostra/commit/676583b0d5ec1da0501257a7d9850e42a0ee0bc8) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - After the review of the launch blockers: `share --cloud --keep-hosted-state` takes up hosting where a share was stopped, keeping the hosted copy's state; a share whose link the server refuses changes nothing; `share stop <artifact>` stops its shares even when a server it was hosted on can't be reached, keeping the state there until a later stop; a share left unfinished by a stopped process no longer holds the home's writes. `artifact_open` with `viewer` and `open: true` opens a hosted artifact's personal link. A person's link is reused only while it lives as long as asked (`roster add --ttl`, `artifact_open`). `instance/status` reports `idleExits`, and `@mostra/protocol` exports `isLoopbackHost` and `isLoopbackUrl`, the one rule for this computer's own addresses.

- [#321](https://github.com/mostra-dev/mostra/pull/321) [`f602154`](https://github.com/mostra-dev/mostra/commit/f6021540785fae73a0f35b706c18a71e390b4156) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra share --cloud` now carries the artifact's shared state (its fields with `scope: "artifact"` and their revision) to the hosted copy, so `mostra state get` and every viewer see the same values before and after the share, and `mostra share stop` brings the hosted state back into the home, with nothing written meanwhile lost ([#232](https://github.com/mostra-dev/mostra/issues/232)). While an artifact is shared, its shared state changes only on the hosted copy: its owner's own local pages are told it lives there (`MOSTRA_REMOTE_STATE_ELSEWHERE`), and a hosted page left open after the share stopped is told its changes aren't kept. When the state can't be carried (a server older than this release, or a hosted copy holding newer state it never handed back), the share is refused with `MOSTRA_REMOTE_STATE_NOT_CARRIED` and nothing changes; `--keep-hosted-state` keeps what the hosted copy holds. A share whose link expired keeps the state on the server until `mostra share stop`. Shares made before this release started their hosted copy empty: their state is whatever the hosted copy holds, and stopping them brings that home. Server operators: this release adds ledger migration 21 and the `hosted/release` method; update the server before the owners who share to it.
- Updated dependencies [[`2cc4049`](https://github.com/mostra-dev/mostra/commit/2cc4049eae374faa893c8cd3a516a654bb72c538), [`676583b`](https://github.com/mostra-dev/mostra/commit/676583b0d5ec1da0501257a7d9850e42a0ee0bc8), [`f602154`](https://github.com/mostra-dev/mostra/commit/f6021540785fae73a0f35b706c18a71e390b4156), [`d232ecd`](https://github.com/mostra-dev/mostra/commit/d232ecdc62c63519092dea902aefc76d5356775c)]:
  - @mostra/protocol@0.23.1
  - @mostra/mcp@0.23.1
  - @mostra/sdk@0.23.1

## 0.23.0

### Minor Changes

- [#266](https://github.com/mostra-dev/mostra/pull/266) [`923577c`](https://github.com/mostra-dev/mostra/commit/923577c4a66de6992f6950e0b440b2eab5b67d8c) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra new <dir> --template <name>` starts a page from one of ten templates, each of which passes `mostra verify` as it is: `date-poll`, `panel`, `proposal`, `questionnaire`, `review`, `inbox`, `dashboard`, `tasks`, `demo` and `custom`. The `AGENTS.md` it writes carries the template's own notes, `mostra docs templates` lists them and what each is for, and `artifact_create` takes the same names (`ARTIFACT_TEMPLATES` in `@mostra/protocol`). Diagnostics now link to the docs site at `https://docs.mostradev.com` (`DEFAULT_DOCS_BASE`); links earlier releases made keep working. `@mostra/cli` names its MCP Registry entry (`mcpName`: `com.mostradev/mostra`). The conformance kit adds `longlived.dashboard` and `longlived.tasks`, the long-lived scenarios of a dashboard kept open all week and a team's board.

### Patch Changes

- Updated dependencies [[`923577c`](https://github.com/mostra-dev/mostra/commit/923577c4a66de6992f6950e0b440b2eab5b67d8c)]:
  - @mostra/protocol@0.23.0
  - @mostra/mcp@0.23.0
  - @mostra/sdk@0.23.0

## 0.22.0

### Patch Changes

- Updated dependencies []:
  - @mostra/sdk@0.22.0
  - @mostra/mcp@0.22.0
  - @mostra/protocol@0.22.0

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
  - @mostra/mcp@0.21.0
  - @mostra/sdk@0.21.0

## 0.20.0

### Minor Changes

- [#244](https://github.com/mostra-dev/mostra/pull/244) [`12b5b07`](https://github.com/mostra-dev/mostra/commit/12b5b0796ee09e6aa50e0410679c049f9df71795) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The review layer (WP-20): comments pinned on any content in the shell's overlay, with replies, resolve and reopen, mentions, every anchor layer and a crop of each place; review sets in `@mostra/kit/review` (gallery, focus, synchronized compare with a difference view, and the trusted Choose); `registerAnchorProvider` and `useReviewSurface` in `@mostra/react`; `mostra review export`; and the `reviews` and `capture` host ports.

### Patch Changes

- Updated dependencies [[`4540c0c`](https://github.com/mostra-dev/mostra/commit/4540c0c335822da6e1cb757db1e1e7bdc9a29b23), [`c06fa31`](https://github.com/mostra-dev/mostra/commit/c06fa31bed473eddc348b3cc0bc638c0f7a1ff47), [`b4d39b0`](https://github.com/mostra-dev/mostra/commit/b4d39b033760a8b80ee615f0d46b04ad09d61ee9), [`a875be6`](https://github.com/mostra-dev/mostra/commit/a875be602f53c33b1787f2314453b18d71427d22), [`3c8737c`](https://github.com/mostra-dev/mostra/commit/3c8737c3ff4ac1ed846ce2ca146b91afc5ea7ce0), [`8720320`](https://github.com/mostra-dev/mostra/commit/87203205993c53e10f5d61167751d6725b2bc849)]:
  - @mostra/protocol@0.20.0
  - @mostra/sdk@0.20.0
  - @mostra/mcp@0.20.0

## 0.19.1

### Patch Changes

- [#238](https://github.com/mostra-dev/mostra/pull/238) [`3a96864`](https://github.com/mostra-dev/mostra/commit/3a96864505ae04caabca491d06195730e91da605) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Mostra's plugin repository, `mostra-dev/mostra-plugin`, has a folder for Claude's plugin directory, `claude-directory/`: the Agent Skill, its example artifacts as Markdown files, and Mostra's remote MCP server, built from the same source as the full plugin by every release. The full plugin at the repository's root, with its local MCP server, is unchanged.
- Updated dependencies []:
  - @mostra/mcp@0.19.1
  - @mostra/protocol@0.19.1
  - @mostra/sdk@0.19.1

## 0.19.0

### Minor Changes

- [#215](https://github.com/mostra-dev/mostra/pull/215) [`837f993`](https://github.com/mostra-dev/mostra/commit/837f99365ce1c2de2c05095841a68d4942116982) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Writing with the kit (WP-18, D181). `mostra theme list` and `mostra theme show` (host methods `theme/list` and `theme/show`) show the themes a page can wear and what each sets; `mostra verify --theme <stack>` tries another look for one run, and the verdict names the theme a page was built in. Verify's lint names churned APIs with their fix (`MOSTRA_LINT_API_CHANGED`: `framer-motion`, `react-router-dom`, `reactflow`, TanStack Table 8, Zod 3's string formats, Mermaid's deprecated calls, Tailwind 3's classes and directives, shadcn's old `cn` helper), the other base's idiom (`MOSTRA_KIT_WRONG_BASE`, from the type check's TS2322) and Tailwind CSS that Tailwind never reads (`MOSTRA_KIT_CSS_UNPROCESSED`); `mostra verify --fix` writes those fixes and verifies again. `mostra new` writes the theme into the manifest. Verify no longer calls a radio already holding its value unbound ([#158](https://github.com/mostra-dev/mostra/issues/158)). `mostra add <name>` asks the instance which bare names are the kit's items (`pack/kit`), so a command naming only npm packages reaches `deps/add` with its result as before; a home's default stack (`HomeConfig.look.theme`) names built-in themes and `"host"` only, and `mostra dev` and `theme/show` build the stack publish builds. Verify names an unbound editable element again.

### Patch Changes

- Updated dependencies [[`bded22e`](https://github.com/mostra-dev/mostra/commit/bded22e24edaa22b8658cb452c06f33c0e71ccbb), [`837f993`](https://github.com/mostra-dev/mostra/commit/837f99365ce1c2de2c05095841a68d4942116982), [`837f993`](https://github.com/mostra-dev/mostra/commit/837f99365ce1c2de2c05095841a68d4942116982)]:
  - @mostra/sdk@0.19.0
  - @mostra/protocol@0.19.0
  - @mostra/mcp@0.19.0

## 0.18.0

### Patch Changes

- Updated dependencies []:
  - @mostra/sdk@0.18.0
  - @mostra/mcp@0.18.0
  - @mostra/protocol@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies [[`71369f3`](https://github.com/mostra-dev/mostra/commit/71369f338e2c395c0c58515cc60dc81f4e371a4c)]:
  - @mostra/mcp@0.17.0
  - @mostra/protocol@0.17.0
  - @mostra/sdk@0.17.0

## 0.16.0

### Patch Changes

- Updated dependencies []:
  - @mostra/sdk@0.16.0
  - @mostra/mcp@0.16.0
  - @mostra/protocol@0.16.0

## 0.15.2

### Patch Changes

- [#181](https://github.com/mostra-dev/mostra/pull/181) [`c708430`](https://github.com/mostra-dev/mostra/commit/c70843042c25e6ee755b508ba90afaf0bd137e81) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The Agent Skill gains a walkthrough, `mostra docs guide/walkthrough` (D174): when a person asks "Should I use Mostra?" or "Show me what Mostra can do", the agent builds, publishes and grows one live page for their own work, with a live number, questions two people answer from their own links, who is here and who answered, a choice and a button that does something real. `SKILL.md` points at it from its task and references tables, and `references/server.md` says `viewer()` is `undefined` where no one called.
- Updated dependencies []:
  - @mostra/sdk@0.15.2
  - @mostra/mcp@0.15.2
  - @mostra/protocol@0.15.2

## 0.15.1

### Patch Changes

- Updated dependencies []:
  - @mostra/sdk@0.15.1
  - @mostra/mcp@0.15.1
  - @mostra/protocol@0.15.1

## 0.15.0

### Minor Changes

- [#155](https://github.com/mostra-dev/mostra/pull/155) [`86a5ce6`](https://github.com/mostra-dev/mostra/commit/86a5ce643f79de26e30ad268c679b5643a40d308) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Plugins and source packs (D30, D31). `mostra plugin validate|add|list|remove` checks a plugin's manifest, contract ranges, entries, conflicts and licenses before its lockfile records it, for one artifact or, for exporters and CLI commands, the whole home; `verify` and `publish` load an artifact's plugins again. `mostra add` installs shadcn registry items (by URL, local file, GitHub `owner/repo/item`, a `components.json` namespace, or `plugin:<package>/<item>`) with their registry dependencies, as shadcn would, and their npm packages. A license that isn't OSI-approved, public-domain or free needs `--accept-license <id>` once, recorded in the lockfile, unless the home's host accepted it (`HomeConfig.licenses`). `mostra export --as <id>` runs an exporter a plugin contributes, and `mostra <words>` runs a plugin's CLI command.

### Patch Changes

- Updated dependencies [[`ae3f30a`](https://github.com/mostra-dev/mostra/commit/ae3f30aa73c7e067757a32f550c7fe3232d9cb41)]:
  - @mostra/protocol@0.15.0
  - @mostra/sdk@0.15.0
  - @mostra/mcp@0.15.0

## 0.14.0

### Minor Changes

- [#150](https://github.com/mostra-dev/mostra/pull/150) [`662f879`](https://github.com/mostra-dev/mostra/commit/662f8798d719446b15f583c3b285ce0fec097b89) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Artifacts have Studio's own type: `@mostra/themes` is in the warm set and ships `css/faces.css` (Figtree, Jost and Spline Sans Mono, SIL OFL 1.1), which the Skill's Studio stylesheet imports, so an artifact's build bundles the faces with no install and no third-party request.

- [#150](https://github.com/mostra-dev/mostra/pull/150) [`38ce2d9`](https://github.com/mostra-dev/mostra/commit/38ce2d98192fe6a27731e8baaed9342d77e0dd57) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Studio, the baseline stylesheet the Agent Skill gives artifacts (`mostra docs guide`), is now generated from `@mostra/themes` and has more of Mostra in it: Jost for headings and Figtree for the rest (with the system's faces as fallbacks), a warm pietra page ground with white cards, `popover` and `destructive-foreground` roles, and form-control edges at 3:1 contrast (WCAG 1.4.11).

### Patch Changes

- Updated dependencies []:
  - @mostra/sdk@0.14.0
  - @mostra/mcp@0.14.0
  - @mostra/protocol@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies [[`dcafbe0`](https://github.com/mostra-dev/mostra/commit/dcafbe05617a99f0001356d5344cd234dd5acadc)]:
  - @mostra/protocol@0.13.0
  - @mostra/mcp@0.13.0
  - @mostra/sdk@0.13.0

## 0.12.0

### Minor Changes

- [#138](https://github.com/mostra-dev/mostra/pull/138) [`74888f3`](https://github.com/mostra-dev/mostra/commit/74888f3aaacac9fe215892c97754a4d2f234fe7c) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Teams (WP-31): expected respondents with personal links (`roster/add`, `roster/remove`, `roster/get`), the waits `submitted:all` and `submitted:<N>` with the durable `roster.completed` event, `results/list` for every submission, `useRespondents()` and `usePresence()` with opt-in cursor and selection sharing that is never stored, attribution of shared fields (who, by key, and when), and the manifest's `team.visibility` (`private` unless the artifact opts in). `mostra roster get|add|remove`, `mostra results --all`, `mostra share --cloud --respondent`, and `artifact_wait`'s team conditions. On a remote server, a hosted artifact's roster lives on its hosted home, `roster.completed` reaches the operator's events, and the operator's `invitations` port hands over each personal link to mail (no mailer ships). The conformance kit adds the scenarios `team.roster` and `team.waits`.

### Patch Changes

- Updated dependencies [[`74888f3`](https://github.com/mostra-dev/mostra/commit/74888f3aaacac9fe215892c97754a4d2f234fe7c), [`3fff053`](https://github.com/mostra-dev/mostra/commit/3fff0532a12871760a3c1ba4d34d0aa95e50c12b)]:
  - @mostra/protocol@0.12.0
  - @mostra/mcp@0.12.0
  - @mostra/sdk@0.12.0

## 0.11.0

### Minor Changes

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`fad4595`](https://github.com/mostra-dev/mostra/commit/fad459525cf1ee74c6fc47960c733f34bc3a81ea) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - An always-on owner instance links to a remote server with a key the server's operator issued for an account: `remote/link` (and `mostra login <server> --key-file <file>`), the server's `POST /link`, and the key kept owner-only and sent as the binding's bearer token.

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`312f1c2`](https://github.com/mostra-dev/mostra/commit/312f1c22811cbf53075a215ca71de9cbfcefd6f1) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Pausing, and the remote server's operator boundary (WP-30, RM-09, HO-09):
  
  - `mostra pause <artifact> [--reason <text>]` and `mostra resume <artifact>` (`artifact/pause`): a paused artifact stays viewable and its links keep working, while submissions answer 423 `MOSTRA_SUBMIT_PAUSED` and actions 423 `MOSTRA_ACTION_PAUSED`, keeping the draft. On an owner instance the pause also goes to every server the artifact is hosted on; a pause the server's operator made is lifted only by the operator (`MOSTRA_REMOTE_PAUSED_BY_OPERATOR`).
  - `mostra-runtime server` loads an operator module (`operator` in its configuration) and calls its ports with their time limits and no-op defaults: `limits` (shares, pushes and links fail closed with `MOSTRA_REMOTE_OPERATOR_UNAVAILABLE` when it doesn't answer, while views and answers proceed), `metering` and `events` (at least once, with stable IDs, across restarts), `abuse` (the shell's report control and the after-push hook), `policy` (interstitial, footer, after-submit line, link lifetimes), `routing` (hosts and link hosts an operator supplies, recorded for one home forever) and the server handle (quarantine, pause, suspension, link revocation, moving and restoring homes, removal), each acting on one hosted route or home only.
  - Hosted links minted without a viewer act as one anonymous viewer per browser; per-IP and per-link submission rates (`rateLimits`) answer 429 `MOSTRA_REMOTE_RATE_LIMITED` with `Retry-After`; `X-Forwarded-For` is believed only from `trustedProxies`, read from the right, and IPv6 counts per /64.
  - `FrameTicket` gains `paused` and `hosted` (the trusted chrome's facts), `Viewer` and `useViewer()` gain `verified`, and nine diagnostics join the catalog.

### Patch Changes

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`2b95dad`](https://github.com/mostra-dev/mostra/commit/2b95dadd20892c3458598b9b1c161dd7237cb5f6) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The remote MCP server (WP-30, MC-04): `mostra-runtime server` serves `@mostra/mcp`'s tools at `<apiOrigin>/mcp` over Streamable HTTP behind its authorization server, for the account a token names. Reading tools act on the account's hosted home; `artifact_create`, `artifact_verify`, `artifact_publish` and the workspace's files are relayed to the account's default owner instance (`port/relay.author`), inside its MCP workspace, and answer `MOSTRA_REMOTE_NO_INSTANCE` while none is connected; a publish answers the hosted link. `@mostra/mcp` gains `createAuthorizedEndpoint` and the bundled reference reader (`fileDocs`, `docsIndex`, `topicMarkdown`), which `mostra docs` now uses too.

- [#134](https://github.com/mostra-dev/mostra/pull/134) [`e0b45ac`](https://github.com/mostra-dev/mostra/commit/e0b45acd4e567861601d8055cc094def5bca468a) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Verify recovers from a browser or runner that failed under it ([#106](https://github.com/mostra-dev/mostra/issues/106)): a warm runner launches its browser again when the one it held died, a runner that failed in itself is replaced and the page rendered again on a fresh one, and `MOSTRA_VERIFY_CRASHED` says what the runner reported. Before, one browser lost (a disk that dropped out was the sighting) failed every later verify of that runner within a second.
- Updated dependencies [[`9964a88`](https://github.com/mostra-dev/mostra/commit/9964a881a2a7d57738bbc0691711982f13f0aea1), [`fad4595`](https://github.com/mostra-dev/mostra/commit/fad459525cf1ee74c6fc47960c733f34bc3a81ea), [`91bb507`](https://github.com/mostra-dev/mostra/commit/91bb5079056db241ae5b2fd7cbc743a590c616be), [`312f1c2`](https://github.com/mostra-dev/mostra/commit/312f1c22811cbf53075a215ca71de9cbfcefd6f1), [`2b95dad`](https://github.com/mostra-dev/mostra/commit/2b95dadd20892c3458598b9b1c161dd7237cb5f6)]:
  - @mostra/protocol@0.11.0
  - @mostra/mcp@0.11.0
  - @mostra/sdk@0.11.0

## 0.10.0

### Minor Changes

- [#128](https://github.com/mostra-dev/mostra/pull/128) [`6dbd51b`](https://github.com/mostra-dev/mostra/commit/6dbd51be267212240fd33a4b109ffeb62c503375) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra login [<server>] [--default]` signs this machine in to a remote server by the device grant, `mostra logout [<server>] [--forget]` signs it out (keeping its instance link unless `--forget`), and `mostra share <artifact> --cloud [<server>]` hosts the artifact there. `mostra status` lists the linked servers (`instance/status` gains `links`), and `remote/login` takes `default` to make this instance the account's default.

- [#128](https://github.com/mostra-dev/mostra/pull/128) [`eec2d62`](https://github.com/mostra-dev/mostra/commit/eec2d6251a6e4b3300745cc2565668e51642d9c3) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Portable bundles: `mostra export <artifact> --out <path>` writes a published version (its builds, manifest, lockfile and source snapshot) as a directory or one `.tar.zst`, and `mostra run <bundle>` makes it the same version in another home, with the same artifact ID, version ID and digests, its server code running there. An import checks every digest, and that the manifest it records is the one its source declares, before it keeps anything (`MOSTRA_ARTIFACT_BUNDLE_INVALID`). New host protocol methods: `artifact/export` and `artifact/import`.

- [#128](https://github.com/mostra-dev/mostra/pull/128) [`09ebb64`](https://github.com/mostra-dev/mostra/commit/09ebb643f70362a4170e6e7b03b2ac5848b11d7b) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra-runtime server --data <dir> [--config <file>] [--listen <host:port>]` starts the remote server's core: it holds its data directory with a lock the operating system releases when the process ends, so a second server refuses it and a crashed one never leaves it locked; it refuses a data directory on a network filesystem (`MOSTRA_HOME_NETWORK_FILESYSTEM`) and a configuration it can't use, naming the key (`MOSTRA_REMOTE_CONFIG_INVALID`); and it routes requests by their exact `Host`. New diagnostic area: `REMOTE`.

### Patch Changes

- [#128](https://github.com/mostra-dev/mostra/pull/128) [`f0b3cdc`](https://github.com/mostra-dev/mostra/commit/f0b3cdc5156956282d628942419b8d500673c4f6) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - A remote server serves hosted pages: `mostra share <artifact> --cloud` (the host protocol's `share/start { via: "remote" }`) pushes the latest version and mints a link on the hosted home, `https://<domain>/a/<routeId>#t=…`; the shell lives on the user-content domain's apex with its session in the `X-Mostra-Shell` header (`SHELL_SESSION_HEADER`), never a cookie, and frames on the route's own label in worker mode. A respondent there sees "Your answer was sent." and no delivery state; the owner instance receives the submission through its outbox. `share/list` and `share/stop` include remote shares, and a stopped one's hosted link is revoked. `VersionPush` carries the owner's submission policy in force.

- [#128](https://github.com/mostra-dev/mostra/pull/128) [`99bde6a`](https://github.com/mostra-dev/mostra/commit/99bde6ae87522c4b4b2e68fa9e16c2af8bbc5665) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - On Windows, reading the telemetry install ID is tried again for up to a second when another process holds the file for a moment, so racing first runs agree on one ID ([#129](https://github.com/mostra-dev/mostra/issues/129)).

- [#128](https://github.com/mostra-dev/mostra/pull/128) [`a76751c`](https://github.com/mostra-dev/mostra/commit/a76751ce4ee736b45de80ea715cab00b0f7d21b9) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra open` says on stderr when it opened no browser and why, and `--browser` opens one from an agent's shell ([#114](https://github.com/mostra-dev/mostra/issues/114)). Under `epochs`, a new round's page no longer shows the last round's "Submitted" card; only the tab that submitted keeps its receipt ([#118](https://github.com/mostra-dev/mostra/issues/118)).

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
- Updated dependencies [[`f0b3cdc`](https://github.com/mostra-dev/mostra/commit/f0b3cdc5156956282d628942419b8d500673c4f6), [`6dbd51b`](https://github.com/mostra-dev/mostra/commit/6dbd51be267212240fd33a4b109ffeb62c503375), [`93c04c1`](https://github.com/mostra-dev/mostra/commit/93c04c1890ebeb56d6abc7bcd2d5f2d139ae3ee5), [`eec2d62`](https://github.com/mostra-dev/mostra/commit/eec2d6251a6e4b3300745cc2565668e51642d9c3), [`e023f3f`](https://github.com/mostra-dev/mostra/commit/e023f3f651765a201400b4b5b09ef35963619100), [`bb061a2`](https://github.com/mostra-dev/mostra/commit/bb061a2a17239d93bfedb13cba3654503da04f4c), [`09ebb64`](https://github.com/mostra-dev/mostra/commit/09ebb643f70362a4170e6e7b03b2ac5848b11d7b), [`622ac47`](https://github.com/mostra-dev/mostra/commit/622ac475f0a58e7508925724ed7e51f4b90fe50c), [`b9e6780`](https://github.com/mostra-dev/mostra/commit/b9e67808da7d67cba596d9f1019ed83aa69acfb0)]:
  - @mostra/protocol@0.10.0
  - @mostra/mcp@0.10.0
  - @mostra/sdk@0.10.0

## 0.9.0

### Minor Changes

- [#120](https://github.com/mostra-dev/mostra/pull/120) [`1b61a16`](https://github.com/mostra-dev/mostra/commit/1b61a16a18e6c90638dae109c13810cfad991f22) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra mcp` runs Mostra's MCP server over stdio, or over Streamable HTTP with `--http` (loopback, a bearer token, the gateway's request checks), on the home's daemon. `--workspace` chooses where relative artifact directories and new artifacts go (default `~/mostra-artifacts`), and `--embedded` marks a server a harness plugin or another host starts, which sends no telemetry. The standalone CLI's telemetry counts each MCP client once per run (`mcp.session`). `mostra docs guide/mcp` is the Skill's new reference for working through the tools. Installed from npm, `mostra mcp` answers its client at once and installs its release's runtime bundle in the background on its first start, since clients give a server only seconds to start; a tool that needs the runtime meanwhile answers `MOSTRA_ENV_RUNTIME_INSTALLING` with how far the install is.

### Patch Changes

- [#110](https://github.com/mostra-dev/mostra/pull/110) [`eab0592`](https://github.com/mostra-dev/mostra/commit/eab059240a66bc8826ec1d4da37fffeb9f6a6247) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra dev` takes a Ctrl-C (or SIGTERM, or Ctrl+Break on Windows) from its first moment: its handlers are in place before the preview starts, so an interrupt that arrives right as the preview is announced stops the session and prints its result instead of ending the process at once.

- [#120](https://github.com/mostra-dev/mostra/pull/120) [`0bc9eb3`](https://github.com/mostra-dev/mostra/commit/0bc9eb3ac8d7fb2b91efab06cb5fa4b01ca6edde) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The MCP server's file tools take only names every system can hold, make no folder for a change they refuse, and act on a file only while its folder is still inside the artifact; `MOSTRA_ARTIFACT_ID_DROPPED` also warns when an entry is deleted or renamed in case; a diff's `a/` and `b/` are dropped only in git's form, and a rename never replaces a file. `mostra mcp --http` reads the `Authorization` scheme without regard to case, refuses a `MOSTRA_MCP_TOKEN` with little variety, and prints a generated token only on stderr, with `--json` too. A client that only lists tools is counted in `mcp.session`, over either transport, and calls that meet a daemon restart together share one new session.

- [#120](https://github.com/mostra-dev/mostra/pull/120) [`9b2acf9`](https://github.com/mostra-dev/mostra/commit/9b2acf916a9fd762a62b6c087f560c541e742755) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - On a page whose submission policy is `none`, `results` says it takes no submissions and points at its shared state and signals, and the MCP server's artifact report shows that state; `mostra wait --until signal:<name>` prints the signal's name and payload ([#115](https://github.com/mostra-dev/mostra/issues/115)).
- Updated dependencies [[`0bc9eb3`](https://github.com/mostra-dev/mostra/commit/0bc9eb3ac8d7fb2b91efab06cb5fa4b01ca6edde), [`1c414a8`](https://github.com/mostra-dev/mostra/commit/1c414a854fc8c205e24c7220d6da97945b7b820a), [`9b2acf9`](https://github.com/mostra-dev/mostra/commit/9b2acf916a9fd762a62b6c087f560c541e742755)]:
  - @mostra/mcp@0.9.0
  - @mostra/protocol@0.9.0
  - @mostra/sdk@0.9.0

## 0.8.0

### Minor Changes

- [#108](https://github.com/mostra-dev/mostra/pull/108) [`404bd3d`](https://github.com/mostra-dev/mostra/commit/404bd3d2461368d77115e2bd285e04f221de6add) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra docs guide` prints the guide to writing artifacts, the same text as the Agent Skill: `guide/<name>` for each of its references, `guide/studio.css` for the baseline stylesheet and `guide/examples/<name>` for each example, so an agent whose harness has no Skill reads it through the CLI.

### Patch Changes

- Updated dependencies [[`895e62a`](https://github.com/mostra-dev/mostra/commit/895e62aa1a6bcd275173ab2285953a3e56a377e7)]:
  - @mostra/protocol@0.8.0
  - @mostra/sdk@0.8.0

## 0.7.0

### Minor Changes

- [#100](https://github.com/mostra-dev/mostra/pull/100) [`7b65b43`](https://github.com/mostra-dev/mostra/commit/7b65b43fefc04527229abcb77fb04385a4a2b02a) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Sharing (D158). `mostra share <artifact> --tailnet` opens an artifact to the people of your tailnet through Tailscale Serve, each known by their tailnet identity; `mostra share <artifact> --public` opens it to anyone holding the link through a Cloudflare quick tunnel (or Tailscale Funnel with `--via funnel`), for 1 hour by default and 7 days at most. `mostra share stop` and `mostra share list` end and list shares; the host protocol has `share/start`, `share/stop` and `share/list`, and `instance/status` reports active shares, which keep a daemon running. Each tunnel address is a gateway face of its own on loopback, so a request is judged by the socket it came through, never by its `Host`. Frames on another site than their shell (a Cloudflare share, a host's external bases) enter in worker mode: a bootstrap page, Mostra's service worker, and single-use tickets for event streams, long polls and WebSockets; where a tunnel holds streams back, pages long-poll. Hosts get the `addressing` port (`port/addressing.externalBase`, HO-10) in the SDK, the Rust crate and the conformance kit, whose new `ports.addressing` scenario, and the shares in `ports.identity`, run through local stand-ins for `tailscale` and `cloudflared`.

### Patch Changes

- [#100](https://github.com/mostra-dev/mostra/pull/100) [`7b65b43`](https://github.com/mostra-dev/mostra/commit/7b65b43fefc04527229abcb77fb04385a4a2b02a) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Telemetry's lock is taken from a crashed process only under a break lock of its own, so a slow breaker can no longer move a live owner's lock aside and bring it back after its owner released it, which held other commands' telemetry up for 10 s ([#98](https://github.com/mostra-dev/mostra/issues/98)).
- Updated dependencies [[`7b65b43`](https://github.com/mostra-dev/mostra/commit/7b65b43fefc04527229abcb77fb04385a4a2b02a)]:
  - @mostra/protocol@0.7.0
  - @mostra/sdk@0.7.0

## 0.6.2

### Patch Changes

- Updated dependencies [[`e33361f`](https://github.com/mostra-dev/mostra/commit/e33361ff9c886b81daf1dada40ff481444f92cb0)]:
  - @mostra/protocol@0.6.2
  - @mostra/sdk@0.6.2

## 0.6.1

### Patch Changes

- Updated dependencies [[`f210c60`](https://github.com/mostra-dev/mostra/commit/f210c600415c9ab61263f13bd7b22ec3e76d8e58), [`753f3de`](https://github.com/mostra-dev/mostra/commit/753f3deed9bef96c96b671c4973fd799bedb2b81), [`a9519df`](https://github.com/mostra-dev/mostra/commit/a9519df6a55bc5887b6a3008b36ab5e6d249fcf1)]:
  - @mostra/sdk@0.6.1
  - @mostra/protocol@0.6.1

## 0.6.0

### Minor Changes

- [#79](https://github.com/mostra-dev/mostra/pull/79) [`e903d95`](https://github.com/mostra-dev/mostra/commit/e903d952bc51fd108c736ae7d4bb4ff610f133dc) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Windows (x64 and arm64) is supported like macOS and Linux: the development switch `MOSTRA_DEV_WINDOWS` is gone, and every other platform still fails closed with `MOSTRA_PLATFORM_UNSUPPORTED`.

### Patch Changes

- Updated dependencies [[`dace950`](https://github.com/mostra-dev/mostra/commit/dace950c6ca7004ea7e11f1b07c23e9abea8de18), [`cf0343a`](https://github.com/mostra-dev/mostra/commit/cf0343a1bb8e66b074a567587395c69a4501aa52), [`9d96c60`](https://github.com/mostra-dev/mostra/commit/9d96c60ebbc7994ea95a408a112580990852ba88), [`7012f26`](https://github.com/mostra-dev/mostra/commit/7012f2605f7ab77c2e0de45218fca0f5b7de61ba), [`ee5a888`](https://github.com/mostra-dev/mostra/commit/ee5a8883ec3cfd8c0f3d849f2b5a78b761e39c4a)]:
  - @mostra/protocol@0.6.0
  - @mostra/sdk@0.6.0

## 0.5.0

### Patch Changes

- [#75](https://github.com/mostra-dev/mostra/pull/75) [`911f8f7`](https://github.com/mostra-dev/mostra/commit/911f8f7b3b036e7c6626088c4b4b44371b641935) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - On Windows, when creating the telemetry lock is refused and no lock file is there, the CLI now checks whether it can write its config directory at all (a file of its own) instead of giving up after three such rounds, so a lock other processes keep taking and releasing is waited for until the usual 2 s.
  
  On Windows, the CLI's telemetry settings and queue are replaced with retries for up to a second while another process has the file open, which Windows refuses; before, such a command lost its install ID or its notice (seen in CI with twelve processes starting at once).

- [#75](https://github.com/mostra-dev/mostra/pull/75) [`aa3031f`](https://github.com/mostra-dev/mostra/commit/aa3031f7548aaace9976444d422c4d13813f2c37) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra verify`, `mostra doctor` and `mostra wait` treat a status they don't know, which a newer Mostra may send, as a failure: `verify` exits 0 only on a passing verdict, `doctor` fails on any check that isn't `ok` or `warning`, and `wait` ends with exit 1 instead of waiting again. A telemetry probe file Windows briefly holds no longer interrupts a command.

- [#72](https://github.com/mostra-dev/mostra/pull/72) [`ed8a382`](https://github.com/mostra-dev/mostra/commit/ed8a382e57b9f6b25e34fbd1e04b50ad852d6ff9) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - On Windows, a telemetry lock that another process finished deleting just as this one tried to take it no longer makes this process give up without an install ID; a directory this user can't write still gives up within about 60 ms.
- Updated dependencies [[`7893700`](https://github.com/mostra-dev/mostra/commit/78937009ac67a4780b3c29017b5e84dd818d6f75), [`c3c0052`](https://github.com/mostra-dev/mostra/commit/c3c0052183bcc02b27d755001419d1e55a3a8e7f), [`e48e7aa`](https://github.com/mostra-dev/mostra/commit/e48e7aad93787e3f2a8e41c6088239bcc2f11178)]:
  - @mostra/protocol@0.5.0
  - @mostra/sdk@0.5.0

## 0.4.0

### Minor Changes

- [#62](https://github.com/mostra-dev/mostra/pull/62) [`5babe15`](https://github.com/mostra-dev/mostra/commit/5babe15751fe86a9e12ca7165683c8d866808c18) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The CLI admits Windows x64 and arm64 behind the development switch `MOSTRA_DEV_WINDOWS=1`, as the runtime does, and fails closed on any other platform or architecture. On Windows it reaches its daemon's pipe through `connectControl`, defaults its home to `%LOCALAPPDATA%\mostra` and its settings to `%APPDATA%\mostra`, opens links with the default browser through Explorer and reads `$BROWSER` as a `;`-separated list; telemetry reports `win32` as the system, and `mostra doctor` reports Windows as the runtime admits it.

### Patch Changes

- [#62](https://github.com/mostra-dev/mostra/pull/62) [`74db4c1`](https://github.com/mostra-dev/mostra/commit/74db4c1cd9b6d8ed020641d8d846ada4f564d5c5) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The daemon and the telemetry flusher the CLI starts no longer keep the directory the command ran in as their working directory, so on Windows that directory can be renamed or removed while they run. A telemetry config directory that can never exist (a part of its path is a file) reads as unreadable on every system, as it did on macOS and Linux.

- [#62](https://github.com/mostra-dev/mostra/pull/62) [`8786a3e`](https://github.com/mostra-dev/mostra/commit/8786a3ee63ac708207394946a1dd43ea3b1c474c) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra dev` also stops on Ctrl+Break, as a Windows console sends it.

- [#62](https://github.com/mostra-dev/mostra/pull/62) [`c41f76a`](https://github.com/mostra-dev/mostra/commit/c41f76ad11d247e7c115d835f26ccf0e7cb32ec8) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The CLI starts its daemon with an absolute runtime entry, so a relative `MOSTRA_RUNTIME_BIN` works again now that the daemon runs in its file system root, and the telemetry store gives up on a lock it can neither take nor break within its 2 s instead of trying forever.

- [#62](https://github.com/mostra-dev/mostra/pull/62) [`4c70f4b`](https://github.com/mostra-dev/mostra/commit/4c70f4b2272b4194015ab5282eb19014342f2376) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The daemon and the telemetry flusher, which run in their file system's root, get every relative path variable (`MOSTRA_RUNTIME_DIR`, `MOSTRA_HOME` and the rest) resolved against the command's directory. On Windows, a telemetry lock that this user can't create no longer keeps a command busy for 2 s.

- [#62](https://github.com/mostra-dev/mostra/pull/62) [`fd893ae`](https://github.com/mostra-dev/mostra/commit/fd893aee2dbcf801d409054220fd81db251de7d1) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - On Windows, `mostra open` writes its launch page under the user's own profile, never under a `%TEMP%` that other users may read. The conformance kit opens an instance's pipe through the SDK's `connectControl`, as every other client does.

- [#62](https://github.com/mostra-dev/mostra/pull/62) [`2f89021`](https://github.com/mostra-dev/mostra/commit/2f89021c078cf5839918c963e6e5146d6ac16a1c) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - On Windows, a telemetry store lock that another process has just released no longer makes a command give up on recording its event: the refusal Windows gives while the old lock is still being deleted counts as the lock being held, and the command waits for it as it does elsewhere.

- [#62](https://github.com/mostra-dev/mostra/pull/62) [`127155e`](https://github.com/mostra-dev/mostra/commit/127155ea56afb0ccd1e17d26dddf6a4c98a441dd) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - Telemetry events from Windows (`os: "win32"`) are queued: the event schema refused them, so a Windows CLI with telemetry on recorded nothing.
- Updated dependencies [[`fe84a16`](https://github.com/mostra-dev/mostra/commit/fe84a160c095c6dfe29f3ed5c956ae36407c788f), [`973bd3c`](https://github.com/mostra-dev/mostra/commit/973bd3c2d13c63e8d97e25c67ae1a65adcc1f2fd), [`5babe15`](https://github.com/mostra-dev/mostra/commit/5babe15751fe86a9e12ca7165683c8d866808c18)]:
  - @mostra/protocol@0.4.0
  - @mostra/sdk@0.4.0

## 0.3.0

### Patch Changes

- Updated dependencies [[`bb00a14`](https://github.com/mostra-dev/mostra/commit/bb00a1474c4737e800d5c38824c3250fe3b43890)]:
  - @mostra/protocol@0.3.0
  - @mostra/sdk@0.3.0

## 0.2.0

### Patch Changes

- [#44](https://github.com/mostra-dev/mostra/pull/44) [`b6ddfa7`](https://github.com/mostra-dev/mostra/commit/b6ddfa7fd59d5ab41bb39a37e303a26cd1e202cc) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra host --help`'s example uses a neutral home path (`~/.my-host/mostra`) instead of naming a particular host.
- Updated dependencies [[`0ff9ae5`](https://github.com/mostra-dev/mostra/commit/0ff9ae5b682ab9b9d5db42b9984d553ce025428b), [`8772efe`](https://github.com/mostra-dev/mostra/commit/8772efeaf48e77765e6c3953c213704dd35c8de5), [`7251965`](https://github.com/mostra-dev/mostra/commit/725196570ed56cf930213d4cffed1093c5863b8e)]:
  - @mostra/protocol@0.2.0
  - @mostra/sdk@0.2.0

## 0.1.0

### Minor Changes

- [#37](https://github.com/mostra-dev/mostra/pull/37) [`ba45dc6`](https://github.com/mostra-dev/mostra/commit/ba45dc6df4b5b42ee2a3ac1d71996ca924d51c20) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - `mostra` installed from npm runs on Mostra's own runtime bundle (RT-01): on first use it downloads the bundle its release pins, checks it against its SHA-256 and file list, caches it, then runs the bundle's own `mostra` with the same arguments on the bundle's private Node.js, so the system's Node.js only has to be 22.19 or later; an older one is refused at once with `MOSTRA_ENV_NODE_UNSUPPORTED` (exit 3). Inside a bundle the CLI runs the bundle's runtime with the bundle's Node.js, and `mostra doctor` reports the bundle (`--deep` checks every file and the verify browser against their SHA-256).

- [#29](https://github.com/mostra-dev/mostra/pull/29) [`0a2e3f3`](https://github.com/mostra-dev/mostra/commit/0a2e3f360287c9e608b98e401f53b4d2eb93b2f9) Thanks [@dev-mirzabicer](https://github.com/dev-mirzabicer)! - The first release of `mostra`, the CLI (D60, D140): every WP-10 command, `mostra dev` included, as a thin client of the host protocol with daemon autostart, `--json` envelopes, one exit-code table, generated help and `--help --json`, `mostra docs`, `doctor`, `gc`, and anonymous telemetry for the standalone CLI only, which this build never sends (it has no endpoint).

### Patch Changes

- Updated dependencies [[`c37abca`](https://github.com/mostra-dev/mostra/commit/c37abca1b7d39e72781aac0b01e3a81ef20de0e6), [`f86a1d3`](https://github.com/mostra-dev/mostra/commit/f86a1d33ee3dcff3e32578876d41c423338dbdde), [`db2d46c`](https://github.com/mostra-dev/mostra/commit/db2d46c8d27077de225e73543007c69cf7598ff7), [`2fa9414`](https://github.com/mostra-dev/mostra/commit/2fa94140fa30d0a036efe04e1b750d8db6b82721), [`ea68d0a`](https://github.com/mostra-dev/mostra/commit/ea68d0abc2fa93e372865b0f504a1c4d79c21c57), [`c148a7b`](https://github.com/mostra-dev/mostra/commit/c148a7bd9f3175ef6f44e989354d6583e5e41009), [`f1f7bd0`](https://github.com/mostra-dev/mostra/commit/f1f7bd0c38fc3a7567f6e3a2714fcd064bf4408a), [`a0ba1b6`](https://github.com/mostra-dev/mostra/commit/a0ba1b6349cf537a6086c16dafdbc8305dedeb94), [`67f353c`](https://github.com/mostra-dev/mostra/commit/67f353cd7c13af4ae265279ba91053f77428b7b7), [`dd5648f`](https://github.com/mostra-dev/mostra/commit/dd5648ff254e153b4eac5e8cab61979f725730db), [`ec6a96d`](https://github.com/mostra-dev/mostra/commit/ec6a96d65291e6994fdf786b56bd62cba5418a8a), [`59aaab3`](https://github.com/mostra-dev/mostra/commit/59aaab33455cc9bf8e91bca24d97c1b84123212e), [`66af0b5`](https://github.com/mostra-dev/mostra/commit/66af0b5b54d76c8d0c7c898033a9919ae010d571), [`8bce8c7`](https://github.com/mostra-dev/mostra/commit/8bce8c78f5f0b6b10f9928d8de261961e5b7dc0a), [`0939420`](https://github.com/mostra-dev/mostra/commit/093942093a22792ae14436320ecadaee4f66c0f2), [`7e283c2`](https://github.com/mostra-dev/mostra/commit/7e283c229947cd0904ab95803dc48cc52570ac43)]:
  - @mostra/protocol@0.1.0
  - @mostra/sdk@0.1.0
