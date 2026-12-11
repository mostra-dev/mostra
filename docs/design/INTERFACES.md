# Mostra interfaces

**Status:** Settled v1 interface specification (C03-A). Shapes come from approved decisions; this document fixes names, types and semantics so work packages implement one contract. Type sketches are normative in meaning and illustrative in syntax: a WP may rename a private helper, but a public name, field or semantic changes only by updating this document (and DECISIONS.md where a decision is affected). Every public surface here is semver or dated-revision surface (D32, STANDARDS versioning). Agent-facing prose (descriptions, help, hints) is drafted with Mirza separately (D69) and is not fixed here.

## 1. Conventions

- **Identifiers.** Prefixed, opaque strings, never parsed by callers:

  | Prefix | Entity | Form |
  |---|---|---|
  | `art_` | artifact | ULID |
  | `ver_` | version | 26 characters of Crockford base32 SHA-256 (DATA_MODEL §2, D77), so content-addressed |
  | `vw_` | view | ULID |
  | `vwr_` | viewer | ULID |
  | `sub_` | submission | ULID |
  | `dlv_` | delivery (one submission to one host, D105) | ULID |
  | `run_` | action run | ULID |
  | `thr_`, `cmt_` | thread, comment | ULID |
  | `tok_` | capability token | ULID (the secret is separate) |
  | `mut_` | mutation | client-generated ULID |
  | `acct_` | account on a remote server (D165 item 8) | ULID |
  | `hom_` | hosted home on a remote server (D165 item 1) | ULID |
  | `lnk_` | an instance linked to a remote server (D165 item 2) | ULID |
  | `rte_` | a hosted route: one artifact on one hosted home (D165, after the Opus review) | ULID |

  Event cursors are decimal strings of a home-wide integer.
- **Time.** RFC 3339 UTC strings with milliseconds. Durations in flags and manifests are strings like `30m`, `2h` or `24h`.
- **Errors.** Every error, at every interface, is the diagnostic object of §13 (`code`, `severity`, `message`, `hint`, `docs`, optional location and fix). The host protocol wraps it in a JSON-RPC error whose `data` is the diagnostic. The CLI prints it as JSON in `--json` mode.
- **Revisions.** The host protocol and the browser protocol each carry a dated revision (`2026-11-01` style), negotiated at connect and additive within a revision (D32, D59). A receiver reads what it is sent with the wire schemas opened for that rule (`receivable` in `@mostra/protocol`): an enum value or a union member a newer peer added arrives as sent, and a field it added to a strict object is dropped, as the Rust crate reads them; a gate on such a value passes only on one it knows means passing (D152, #45).

## 2. Artifact author API

### 2.1 Files

```text
my-artifact/            or a single page.tsx / page.mdx
  index.tsx | index.mdx entry: default export is the page; manifest literal or frontmatter
  pages/                optional routes (D57): pages/index.tsx, pages/settings.tsx …
  actions.ts            any module starting with "use server" (name is free)
  live.ts               live sources (fixed name, D56)
  components/ui/        optional copies of kit components (D65)
  public/               static assets served as-is
```

The conventions WP-03 fixed:
- **Entries.** A single-file artifact is any `.tsx`, `.jsx` or `.mdx` file. A directory's entry is exactly one of `index.tsx`, `index.jsx` and `index.mdx` (`MOSTRA_ARTIFACT_NO_ENTRY`, `MOSTRA_ARTIFACT_ENTRY_AMBIGUOUS`).
- **Pages (D57).** Every `.tsx`, `.jsx` and `.mdx` file under `pages/` is a route: `pages/index.tsx` is `/`, `pages/settings.tsx` is `/settings`, `pages/reports/index.tsx` is `/reports`, `pages/reports/[id].tsx` is `/reports/:id` and `pages/docs/[...rest].tsx` is `/docs/*`. With `pages/`, the entry's default export is optional and, when present, is the layout every page renders inside, receiving the page as `children`. Without `pages/`, the entry's default export is the page (`MOSTRA_ARTIFACT_NO_PAGE` when it has none).
- **Imports.** Relative and absolute imports stay inside the artifact: one that resolves outside it is refused (`MOSTRA_BUILD_UNRESOLVED`), because no digest would cover its bytes. `@/…` resolves from the artifact's root, so `@/components/ui/button` finds a copied component (ROUND-3 §1.1). Packages resolve from the warm set (D91) and the artifact's lockfile (D95): a package the artifact imports that isn't warm installs on demand into the home's store (or, under the `explicit` dependency policy, is `MOSTRA_DEP_MISSING` until `deps/add` adds it), and a package found anywhere else, such as a `node_modules` above the home, is refused with `MOSTRA_BUILD_UNRESOLVED`, also when a package imports a dependency it doesn't declare. Builds read no configuration from outside the artifact: Mostra writes its own `tsconfig.json` and `package.json` at the build's root and configures PostCSS inline, so no `tsconfig.json`, PostCSS config or `package.json` above the home is used or run. Nothing needs a `package.json` or a config file (AU-03), and a publish writes nothing into the artifact's directory.
- **Styles.** Every build includes Tailwind CSS 4 (its preflight and the utilities the artifact uses, scanned from its files) as the baseline the kit is built on (D68); an artifact's own CSS imports apply after it.
- **Server code.** Every module whose first statement is `"use server"` exports only async functions (`MOSTRA_ACTION_EXPORT_INVALID` otherwise). Client code that imports it gets stubs carrying each function's ID, `<module path>#<export>`; the bodies go only into the server bundle (`server/entry.mjs`, which exports `functions` by ID and `live`).

### 2.2 Manifest

```ts
export const artifact = defineArtifact({
  id?: string;                       // written by `mostra new`; else bound to the path at first publish (D51)
  title: string;
  description?: string;
  family?: "questionnaire" | "proposal" | "prototype" | "review" | "dashboard" | "deck" | "demo" | "inbox" | "tasks" | (string & {});
  links?: { rel: "round-of" | "follows" | "replaces" | (string & {}); artifact: string }[];
  mode?: "spa";                      // D19; "rsc" later
  submission?: { policy: "once"; scope?: "per-artifact" | "per-viewer" } | { policy: "epochs" } | { policy: "none" }; // requested; host decides (D39, D63)
  kit?: { base?: "base" | "radix"; theme?: string | string[] };   // base default "base" (D72); theme: a stack, default "studio" (D181)
  terminals?: Record<string, { command: string[]; cwd?: string; env?: Record<string, string>; cols?: number; rows?: number; input?: boolean }>;
  demos?: Record<string, { source: string; build: string[]; output: string; env?: Record<string, string>; routing?: "history" | "hash"; bridge?: boolean; timeout?: string }>;   // D185: a built front end; the dev-server forms `{ command, cwd?, ready? }` and `{ attach }` are read and refused (MOSTRA_DEMO_UNSUPPORTED)
  limits?: { heapMb?: number; watchdogMs?: number; idleMinutes?: number };
  verify?: { viewports?: string[]; frames?: string[]; extraChecks?: string[]; smoke?: boolean };
  tally?: { field: string; choices: string[]; minTotal?: number }[];   // D165 item 12: counts by choice (§18.4)
  hosted?: {                                       // D165: how the artifact behaves on a remote server (§18)
    offline?: { actions?: "queue" | "fail"; limit?: string };   // item 4: default queue, "24h", at most "7d"
    actions?: "signed-in" | "link";             // D159: who may trigger relayed actions; default "signed-in"
    submissions?: "link" | "signed-in";         // item 13: who may submit; default "link" (anonymous viewers too)
    preview?: "generic" | "title";              // D161: link previews; default "generic"
  };
});
```

Mostra reads it statically, so every value must be a literal (`MOSTRA_MANIFEST_NOT_LITERAL` otherwise, with the location of the first value that needs evaluation); `as const` and `satisfies` are fine. `defineArtifact` is imported from `@mostra/react`. An entry without a manifest publishes with defaults, its title taken from its directory's name (or a single file's own name). A manifest that is present needs a `title`, and its `id` is an artifact ID (`art_` and a ULID); values the manifest doesn't allow are `MOSTRA_MANIFEST_INVALID`, and unknown keys are `MOSTRA_MANIFEST_UNKNOWN_KEY` warnings. A demo's build runs in its `source` folder with `MOSTRA_DEMO_BASE` (`/_mostra/demos/<name>/`), the path it is served under (D185 item 4). MDX uses the same fields as YAML frontmatter, and decks add `deck:` (D65).

### 2.3 `@mostra/react` (client runtime)

```ts
// Persisted value with a stable ID (D52). Behaves like useState.
function useField<T>(id: string, initial: T, options?: FieldOptions<T>): [T, (next: T | ((prev: T) => T)) => void, FieldMeta<T>];
interface FieldOptions<T> {
  label?: string; required?: boolean; sensitive?: boolean;
  validate?: StandardSchema<T> | ((v: T) => string | undefined);   // any Standard Schema, Zod 4 included
  scope?: "viewer" | "artifact";     // D63; artifact = shared state
}
interface FieldMeta<T> {
  save: "saved" | "saving" | "offline" | "conflict" | "readonly"; // readonly: static export or submitted under `once`
  error?: string;                    // validation message
  conflict?: { theirs: T; keepMine(): void; takeTheirs(): void };
  updatedBy?: { kind: "viewer" | "agent" | "host"; name?: string; key?: string; self?: boolean; at?: string }; // artifact scope (D168 item 7)
}

function useSubmit(): {
  submit(): Promise<SubmitResult>;   // only where the host allows the artifact channel (D40); else throws MOSTRA_SUBMIT_CHANNEL_DENIED
  allowed: boolean;
  blockers: { fieldId: string; label?: string; reason: "required" | "invalid" | "conflict" }[];
  state: "open" | "submitting" | "submitted" | "delivered" | "pending-delivery" | "undeliverable" | "closed";
  submission?: { id: string; at: string };
};
function useSubmitControl(options: { label?: string; confirm?: string }): void; // relabels the shell's trusted Submit
function useSignal(name: string): { send(payload?: Json): Promise<void> };

function useAction<A extends unknown[], R>(fn: (...args: A) => Promise<R>, options?: { key?: string }): {
  run(...args: A): Promise<R>;       // joins an in-flight run for this hook instance or key (D54)
  status: "idle" | "queued" | "running" | "succeeded" | "failed" | "cancelled";
  isPending: boolean; data?: R; error?: { code: string; message: string };
  progress?: { fraction?: number; message?: string }; log: string[];
  partial: unknown[];                // items an AsyncIterable result yielded so far (D130)
  cancel(): void; runId?: string;
};                                   // status also has "waiting" (a relayed run waiting for its owner) and
                                     // "unknown" (its owner never reported its end within the offline limit), D165 item 4

function useLive<K extends keyof LiveSources>(key: K, options?: { mode?: "latest" | "append"; window?: number }): {
  data: LiveSources[K] | undefined; isLoading: boolean; error?: Error; refresh(): void; revision?: string; at?: string;
  ownerOffline?: boolean;            // hosted: the owner is offline, `data` is the last value, from `at` (WP-29, D165 item 4)
};

function useChoice(reviewSetId: string, options?: { candidates?: { id: string; label?: string }[]; current?: string }):
  { choice?: string; choose(candidateId: string): Promise<void> }; // channel rules as useSubmit; candidates ask for the trusted Choose (D113)
function useViewer(): { id: string; name?: string; source: "local" | "tailnet" | "token" | "host" | "account" | "anonymous"; verified?: boolean }; // account and anonymous: hosted links (D165 item 8)
function useArtifact(): { id: string; versionId: string; version: number; viewId: string; mode: "live" | "static" | "mcp-app" | "verify" };

declare global { interface Window { storage: ClaudeCompatibleStorage } } // D53
```

Rules:
- All hooks work in every delivery target. In static export, fields keep values in local storage, and `submit`, actions and live data report `MOSTRA_TARGET_UNAVAILABLE`. Inside MCP Apps they use app-only tools (§12).
- Saves are optimistic and debounced (about 400 ms). They flush on blur, `visibilitychange`, `pagehide` and before submit (IN-02).
- The runtime registers fields, actions, review surfaces and the current page with the shell (§5). Every kit input takes a required `id` and binds through `useField`.
- `LiveSources` is augmented by a generated `mostra-env.d.ts` from `typeof import("./live")` (D56).

What WP-07 fixed while building it:
- **`useField`** takes its type from `initial`, as `useState` does (`options` doesn't narrow it), and stores nothing until the value changes. Before any submit, through either channel, the runtime writes the initial value of every mounted viewer field the draft has never stored and flushes every save (D110). A conflict keeps the viewer's value on screen with `conflict.theirs` beside it; `keepMine()` writes it again on the newer revision, `takeTheirs()` drops it. A save the gateway refuses keeps the value, with `save: "offline"` and the refusal in `error`.
- **`useSubmit().submit()`** resolves with the `SubmissionSummary` and rejects with a `MostraError` carrying the diagnostic's `code`: `MOSTRA_SUBMIT_CHANNEL_DENIED`, `MOSTRA_SUBMIT_BLOCKED` (with the blockers), `MOSTRA_SUBMIT_POLICY_NONE`, `MOSTRA_SUBMIT_ALREADY`, `MOSTRA_SUBMIT_REVISION_MOVED`. `state` follows the submission's deliveries; under `none` it is `closed`.
- **The journal.** Every edit is written to IndexedDB (`mostra`/`journal`, per artifact origin) before it is sent, keyed by viewer, tab and view, and promoted to a mutation with its ID and base revision when it is sent. A page replays its own entries and those of closed tabs (Web Locks tell which tabs are open; a BroadcastChannel roll call where Web Locks are missing) in order, each against the view it was made in (FAILURE_MODEL §5). A BroadcastChannel per artifact and viewer carries acknowledged revisions between tabs only to cut latency.
- **The journal's store, bounded** (MT-09, D190 item 13): a live page, and an MCP App page, starts at once on a journal in memory while its IndexedDB opens, and the store takes the memory's entries over, in order, in one transaction when it opens; past `JOURNAL_OPEN_BOUND_MS` (8 s) the page reports `journal: "memory"` in `mostra/fields` and the shell says this browser isn't keeping its answers on the device. Two `useField` calls with one ID share one value, the first mount's declaration being the field's (D190 item 11).
- **`@mostra/react/form`** is `useForm(options & { id, labels?, scope?, sensitive? })`: react-hook-form's own hook. Each answer is persisted as `<id>.<path>`, a field array as one answer (`<id>.items`), so a row removed is gone from it; every change is saved, a `reset()` too, so a submit sends what the viewer sees. Its `required` rules and validation errors (run before either channel's submit) are the submit's blockers.
- **`@mostra/react/router`** holds `mountRoutes`, which the generated entry calls for `pages/` (D57, D111): browser history behind the gateway, hash history when the page carries `<meta name="mostra-target" content="static">`, memory history for `mcp-app`. Every navigation is reported to the shell (`mostra/page`).
- **`window.storage`** is installed by the generated entry (D53, D112): `get`, `set`, `delete` and `list`, each with `shared`; keys are the fields `storage.<key>` of the viewer's draft or, with `shared`, of the artifact state.

What WP-08 fixed (D129, D130):
- **`useAction`** records every call as a run before it starts; while the hook's run is in flight a second call joins it, and with a `key` every call anywhere joins the one run of that key, which a page that loads later finds again (`runs/attach`). `run()` resolves with the result, or rejects with a `MostraError` (`MOSTRA_ACTION_THREW`, `MOSTRA_ACTION_CANCELLED`, `MOSTRA_ACTION_INTERRUPTED`, `MOSTRA_RUNTIME_WORKER_PARKED` …); a start the network lost is retried with the same client key, so it starts one run. Progress, log lines and partial results arrive on the page's stream as ephemeral messages; a page that misses one reads the run again.
- **`useLive`** reads a source and keeps its producer running while a component shows it (a one-minute interest, renewed every 20 s); every component showing a key shares one value, an older revision never replaces a newer one, and a producer's failure sets `error` while the last good value stays. `{ mode: "append", window }` keeps the last `window` values (default 1024) from the source's ring. `refresh()` asks the producer to load again now.
- **Types.** `LiveSources` is an empty interface artifacts augment; the builder writes the declaration beside its generated files from `live.ts` (`LiveValuesOf<typeof import("./live")>`), so client code never imports server code. Without it, keys are strings and values `unknown`.
- **Server references** call through the page's runtime (`setServerCallback`, which `mountArtifact` installs): a plain call, its result streamed back (D54); outside a live page they reject with `MOSTRA_TARGET_UNAVAILABLE`.
- **`"use client"`** heads every entry and module of `@mostra/react` that renders or holds page state (D19 seam 4).

**Team hooks** (D121, as built by WP-31, D168):

```ts
function useRespondents(): {
  visibility?: "private" | "counts" | "names";  // the manifest's team.visibility; default "private"
  owner: boolean;                               // this viewer is the artifact's owner: sees everyone
  round: number;                                // under epochs, the round in progress
  self?: Respondent;                            // this viewer's own entry, when they are expected
  counts?: { total: number; notOpened: number; drafting: number; submitted: number };   // counts, names
  complete?: boolean;                           // counts, names: every respondent answered this round
  respondents: Respondent[];                    // names: everyone; else []
  status: "loading" | "ready" | "unavailable";  // unavailable: outside a live page
  error?: { code: string; message: string };
};
interface Respondent { key: string; name?: string; kind: ViewerKind; verified?: boolean; self: boolean;
  status: "not-opened" | "drafting" | "submitted"; openedAt?: string; submittedAt?: string }
function usePresence(options?: { cursor?: boolean; selection?: boolean }): {
  status: "joining" | "present" | "unavailable";
  visibility?: "private" | "counts" | "names";
  others: PresencePeer[];                       // names: the people here now, newest first; else []
  count?: number;                               // counts, names: how many others are here
  self?: PresencePeer;
};
interface PresencePeer { key: string; name?: string; kind: ViewerKind; verified?: boolean; self: boolean;
  cursor?: { x: number; y: number }; selection?: { element?: string; start?: number; end?: number }; at: string }
// FieldMeta.updatedBy, artifact scope: { kind: "viewer" | "agent" | "host"; name?; key?; self?; at? }
```

- A person's `key` (`vk_…`, per artifact) is the same in all three, so a page matches a writer to a respondent or a present viewer; a page never learns another person's `ref`, email or viewer ID.
- `useRespondents` reads `POST /_mostra/v/{rev}/respondents` when it mounts and follows the roster's changes while mounted (ephemeral `respondents` messages, interest renewed every 20 s). `usePresence` joins only while mounted (`POST /_mostra/v/{rev}/presence`, renewed every 10 s, left on unmount and `pagehide`, joined again on a `pageshow` from the back/forward cache, each post counted by `seq`), shares the pointer in document coordinates with `cursor` and the focused element (its `data-presence-id`, `id` or `name`) with `selection`, at most 10 updates a second. Outside a live page both answer `status: "unavailable"` and empty lists.
- What each shows of the others is the manifest's `team: { visibility }` (D168 item 8): `private` only `self`; `counts` also `counts`, `complete` and the number of others here; `names` also every respondent and every present viewer with what they share. The owner sees as `names`. Attribution isn't governed by it.

### 2.4 `@mostra/server` (worker side)

```ts
// Available inside "use server" functions and live producers (AsyncLocalStorage, D19 seam 3).
function dryRun(): boolean;                                     // D55; true only during verify's smoke test
function progress(p: { fraction?: number; message?: string }): void;
function log(line: string): void;                               // action-run log (1 MB cap, D47)
function secret(name: string): string;                          // D44; throws MOSTRA_SECRET_MISSING
function signal(name: string, payload?: Json): void;            // signal.raised with causation = this run
function emit(type: `host.${string}`, payload?: Json): void;    // a host event (AC-05)
function viewer(): { id: string; name?: string } | undefined;   // undefined in live producers
const abortSignal: AbortSignal;                                 // cancellation (AC-04)
const state: {                                                  // artifact-scoped fields (D63)
  get<T>(id: string): Promise<T | undefined>;
  set<T>(id: string, value: T, options?: { mutationId?: string; baseRevision?: string }): Promise<{ revision: string }>;
  patch(ops: { id: string; value?: Json; delete?: true }[], options?: { mutationId?: string; baseRevision?: string }): Promise<{ revision: string; conflicts: string[] }>;
};

function defineLive<T>(source: {
  load?: () => Promise<T>;
  refresh?: string;                         // "5s" … "24h"
  watch?: string | string[];                // globs relative to the artifact source
  stream?: (signal: AbortSignal) => AsyncIterable<T>;
  always?: boolean;                         // run without viewers (D63)
  ring?: number;                            // keep the last N values for append mode (AC-08)
}): LiveSource<T>;
```

What WP-08 fixed (D129, D131): `secret()` is synchronous and reads the host's `secrets` port, then the artifact's secrets, then the home's, else throws `MOSTRA_SECRET_MISSING`; `signal()` and `emit()` take names of 1 to 64 letters, digits, `.`, `_` and `-` (`submit` is reserved) and JSON payloads of at most 64 KiB, else `MOSTRA_SUBMIT_SIGNAL_INVALID` or `MOSTRA_ACTION_EVENT_INVALID`; `state.set` throws `MOSTRA_FIELD_CONFLICT` when the field changed after `baseRevision`, and a write without `mutationId` gets one of its own; errors these functions throw are `MostraServerError`s with a `code`. `abortSignal` listeners run in the call that added them. `console` output in a call goes to its run's log. `defineLive` needs `load`, `stream` or both; `refresh` is `1s` to `24h`; `ring` is a positive integer. A source's key is its export name in `live.ts`.

Server functions are ordinary async exports of `"use server"` modules. Arguments and results use React's Server Function type set plus `AsyncIterable` results (D54), with two refinements (D136): an argument can't be a registered symbol (React 19.3's reply codec refuses it too; `Symbol.for` would keep the name for the life of the worker) or a bigint of more than 10,000 digits, and a typed-array subclass such as Node's `Buffer` crosses as its built-in base (`Uint8Array`). Anything else is `MOSTRA_ACTION_UNSERIALIZABLE`, naming the argument. Thrown errors reach the page as `{ code: "MOSTRA_ACTION_THREW", message }`, with the stack in the run log.

## 3. Kit

The kit surface is in [rounds/ROUND-3.md](rounds/ROUND-3.md) §1 to §5 (D65): component resolution and `mostra add`, the warm and on-demand sets, tokens, `@mostra/kit/questionnaire`, `/review`, `/motion`, `/deck`, `/terminal`, `/charts` and `/demo`. Two rules are interface-level:
- Every persisted kit input takes `id` and binds through `useField`.
- Every kit visual reads the token variables, and accepts `className` and copy-source editing (D68).

**What WP-18 built** (D181), every change additive:
- **The theme stack.** `kit.theme` is a theme or an ordered list (at most 8): a built-in id (`studio`, `arcata`), a theme an installed plugin contributes, a CSS file in the artifact (`./brand.css`), `"host"`, or `"none"` alone. The first entry is a complete theme; themes come before files and `"host"`. A stack the manifest can't hold is `MOSTRA_MANIFEST_INVALID`; an unknown theme `MOSTRA_KIT_THEME_UNKNOWN`, a missing file `MOSTRA_KIT_THEME_FILE_MISSING`, two of one theme `MOSTRA_KIT_THEME_CONFLICT` (errors at verify and publish); theme data that breaks a WCAG pair `MOSTRA_KIT_THEME_CONTRAST` (a warning). The build compiles the stack in its one Tailwind run, writes `data-theme` (and `data-host-look="over" | "under"` with the `#mostra-host-tokens` table, for `"host"`) on `<html>`, and the stack's CSS and the kit's registry version join `envDigest` (`themeDigest`, `kitVersion`).
- **Resolution.** `@/components/ui/<name>` and `@mostra/kit/<module>` resolve to the artifact's own file first and the kit's registry item for its base next (build and type check alike); `mostra add <name>` is `pack/add` of the kit's item for the artifact's base, and a kit item's bare `registryDependencies` are the kit's.
- **Host protocol** (revision `2026-10-10`): `theme/list { artifact? }` → `{ themes: ThemeSummary[], artifact?: { stack, default } }` (`ThemeSummary`: `{ id, name, description, source: "built-in" | "plugin", package?, complete, default }`); `theme/show { theme?, artifact?, css? }` → `{ stack, default, id?, name?, faces?, values?: { base, light, dark }, files, host?, css?, warnings }`; `artifact/verify` takes `theme?` (a stack for that run only), and `VerifyVerdict.theme` is `{ stack, default, requested? }`; `HomeConfig.look` is `HostLook` `{ theme?, variables? }` (the default stack for pages naming none, of built-in themes and `"host"` only, and MCP Apps' standard variables, at most 256, values without `; { } < >`); `pack/kit { artifact? }` → `{ base, items }` names the kit's items for the artifact's base, so a client sends `mostra add`'s bare names to `pack/add` or `deps/add`.
- **The bridge.** `ui/initialize`'s `hostContext` carries `theme` (the person's light or dark) and `styles.variables` (a `HostLook`'s); the shell sends `ui/notifications/host-context-changed` (MCP Apps' name) when its switch or the device changes the appearance.
- **Fields.** `FieldOptions.options`, `FieldOp.options` and each results field's `options` are `FieldOption[]` (`{ value: string | number, label?, recommended? }`, at most 200 and 64 KiB of JSON, `FIELD_OPTIONS_MAX_BYTES`, counted in the document's 16 MiB), so results name an answer by its label (§8); a page whose options are past that saves the answer without them and says so on its console.
- **Plugins.** The manifest's `contributes.themes` is `[{ theme: "./themes/x.json" }]` (artifact scope), each a `ThemeLayer` as `@mostra/themes/theme.schema.json` describes it, checked by `plugin/validate` and at install.
- **CLI.** `mostra theme list [--artifact]`, `mostra theme show [theme…] [--artifact] [--css]`, `mostra verify --theme <stack> --fix` (`--fix` writes every replace fix inside the artifact, up to three rounds, and the result gains `fixed: [{ file, fixes }]`).
- **Diagnostics.** The area `KIT` (`THEME_UNKNOWN`, `THEME_FILE_MISSING`, `THEME_CONFLICT`, `THEME_CONTRAST`, `WRONG_BASE`, `CSS_UNPROCESSED`) and `MOSTRA_LINT_API_CHANGED`.

**What WP-19 built** (D186), every change additive:
- **The library parts**, each `@mostra/kit/<module>` and the registry item `mostra-<module>` in both bases: `charts` (`BarChart`, `LineChart`, `AreaChart`, `DonutChart`), `live-chart` (`LiveChart`: `source` and `window` read a live source in append mode through `useLive`, or `values` the page holds), `echarts` (`EChart`, `echartsTheme`), `data-table` (`DataTable`), `mermaid` (`Mermaid`), `flow` (`Flow`), `code` (`Code`, `CodeEditor`), `math` (`Formula`), `map` (`MapView`, `mapStyle`), `scene` (`Scene`), `whiteboard` (`Whiteboard`), `team` (`PresenceAvatars`, `LiveCursors`, `RespondentTracker`, `Attribution`, `personColor`) and `tokens` (`useTokens`, `readTokens`, `resolveColor`, `seriesColor`). `CodeEditor` and `Whiteboard` take `id`, `label` and `required` and bind through `useField`; the field scan reads their ids. Each team part takes its hook's value as a prop or reads the hook.
- **On-demand libraries.** The kit's `package.json` names them as optional peers at exact versions, with `mostra-kit.pins`, `mostra-kit.overrides` and `mostra-kit.assets`; an artifact that uses `map`, `scene` or `whiteboard` installs them on demand at those versions and overrides (`deps`), recorded in its lockfile, and its build serves the assets from its own origin under `/kit-assets/`.
- **The live chart's mark.** `LiveChart`'s plot element carries `data-drawn="<draws> <newest x> <draw ms>"` for whoever measures it.
- **Verify.** A control inside `[data-mostra-transient]` is page state the smoke test doesn't judge as an answer; `MOSTRA_LINT_API_CHANGED` covers React Flow 12's habits, Shiki's `getHighlighter`, CodeMirror 5's stylesheet, `mapbox-gl`, `react-map-gl` and react-three-fiber's and drei's old names.
- **`mostra add`** of a shadcn `base-nova` or `radix-nova` item rewrites its icon placeholders and style markers as shadcn's CLI does (#219).

## 4. Browser protocol (client runtime ↔ gateway)

Internal to Mostra, but immutable versions embed the client runtime, so this is a dated, additive protocol. A gateway serves every revision it ever shipped (FAILURE_MODEL §7). All paths sit under `/_mostra/` on the artifact origin.

| Method and path | Purpose | Auth |
|---|---|---|
| `GET /_mostra/enter?ticket=…` (cookie mode) or `/_mostra/enter#t=…` (worker mode, D70) | Exchange a frame ticket for the frame session; cookie mode answers 303 to `/` with the session cookie (D98) | ticket |
| `GET /_mostra/session` | The frame session's facts for same-origin code: `{ csrf, artifactId, shellOrigin, scopes, version? }`; the client runtime learns the shell's exact origin for the bridge here (WP-05) | session |
| `GET /*` | The version's client build: the version the frame session last entered, `/assets/*` of any version of the artifact, and `index.html` for a navigation to any other path (D57, D98) | session |
| `GET /_mostra/sw.js` | Worker-mode service worker (`Service-Worker-Allowed: /`) | none |
| `POST /_mostra/enter` (worker mode) | `{ ticket }` → `{ session, shellOrigin }`: the bootstrap page's exchange of the frame ticket for a frame-session secret, which the worker then sends as `X-Mostra-Frame` (D70, D158 item 5) | ticket |
| `POST /_mostra/v/{rev}/fields` | Mutations: `{ mutationId, scope, baseRevision, viewId, ops[] }` → `{ revision, applied[], conflicts[] }` | session, CSRF, Origin, `draft` scope |
| `POST /_mostra/v/{rev}/submit` | `{ viewId, expectedRevision, channel: "artifact" }` → submission or typed conflict | session, `submit` scope |
| `POST /_mostra/v/{rev}/signal` | `{ viewId, name, payload }` | session, `signal` scope (D97) |
| `POST /_mostra/v/{rev}/call/{fnId}` | Plain server-function call (Mostra serializer; streamed body for `AsyncIterable`) | session, `action:<name>` scope |
| `POST /_mostra/v/{rev}/runs` | Start or join a run: `{ fnId, args, key?, clientKey }` → `{ runId }` | as above |
| `POST /_mostra/v/{rev}/runs/attach` | Read runs and follow them for a minute: `{ viewId, runIds?, keyed?: { fnId, key }[], held?: { runId, log, batches }[] }` → `{ runs: RunState[] }`; a run the page holds part of answers from there (`logFrom`, `batchFrom`) (WP-08, D136) | as above, filtered per run |
| `POST /_mostra/v/{rev}/runs/{id}/cancel` | Cancel: `{ viewId }` → `RunState` | as above |
| `POST /_mostra/v/{rev}/live` | Read live sources and keep their producers running for this view for a minute: `{ viewId, keys: { key, window?, refresh? }[] }` → `{ sources: LiveState[] }` (WP-08) | session, CSRF |
| `POST /_mostra/v/{rev}/ticket` | `{ purpose: "stream" \| "socket" }` → `{ ticket, expiresAt }`: a single-use ticket (60 s) for one event stream, long poll or WebSocket, which bypasses the worker (worker mode, terminals; D158 item 5) | session, CSRF |
| `GET /_mostra/v/{rev}/events?view=…&cursor=…` | SSE: field changes, state, runs, live, version notices, delivery states | session or ticket |
| `GET /_mostra/v/{rev}/events/poll?view=…&cursor=…&wait=25` | Long-poll on the same cursor (D47) | same |
| `POST /a/{artifactId}/_mostra/v/{rev}/review/*` (on the shell origin) | Shell only: comments, crops, choices | shell session, `review` scope |
| `GET /_mostra/v/{rev}/term/{session}` (WebSocket) | Live terminal frames: `data`, `resize`, `input`, `ack`, `exit` | ticket |
| `POST /a/{artifactId}/_mostra/v/{rev}/submit` (shell origin) | The trusted Submit: `ShellSubmitRequest` `{ viewId, expectedRevision }` → `SubmissionSummary`, recorded on the `shell` channel (D40) | shell session, CSRF, `submit` scope |
| `POST /a/{artifactId}/_mostra/v/{rev}/review/choose` (shell origin) | The trusted Choose: `ChooseRequest` `{ viewId, mutationId, baseRevision, reviewSetId, candidateId, label? }` writes the review set's choice field on the `shell` channel (D113) | shell session, CSRF, `review` scope |
| `POST /a/{artifactId}/_mostra/v/{rev}/follow` (shell origin) | `FollowRequest` `{ follow }`: the viewer's "Always follow this artifact" (D63) | shell session, CSRF |
| `GET /a/{artifactId}/_mostra/v/{rev}/carry?version=…` (shell origin) | `CarryOver` `{ version, orphans: OrphanedField[] }`: the viewer's answers that version doesn't cover (D42, D109), for the banner's count and the "Not carried over" panel | shell session |
| `GET /a/{artifactId}/_mostra/v/{rev}/events` and `/events/poll` (shell origin) | The same stream and long poll as the frame's, for the shell's own view of the draft, deliveries and versions: the trusted banner and receipt never depend on the frame | shell session |

**The first revision, `2026-10-15`** (WP-06, D106; `BROWSER_PROTOCOL_REVISIONS` in `@mostra/protocol`). Its payloads are the Zod schemas `FieldsRequest`, `SubmitRequest`, `SignalRequest`, `StreamSnapshot` and `PollResult`; a revision the gateway never shipped answers 404 `MOSTRA_HYGIENE_NOT_SERVED`. Every request names the page's `viewId`, the view the shell's ticket recorded (D104), and acts as the link's viewer.
- **`fields`.** `scope: "viewer"` writes the session viewer's draft, `"artifact"` the artifact state; ops whose field changed after `baseRevision` come back in `conflicts` with what the field holds now, the others apply under one new revision. A body may be up to 17 MiB (a document's 16 MiB and the envelope).
- **`submit`** answers the `SubmissionSummary`, with `duplicate: true` when it repeats an earlier submit of the same view and revision. Under a closed `once` it is 409 `MOSTRA_SUBMIT_ALREADY` with the existing `submission` beside the diagnostic (H-02); a moved draft is 409 `MOSTRA_SUBMIT_REVISION_MOVED`; policy `none` is 409 `MOSTRA_SUBMIT_POLICY_NONE`. A draft a `once` submission closed refuses `fields` writes the same way; artifact state stays writable.
- **`signal`** takes a name of letters, digits, `.`, `_` and `-` (`submit` is reserved) and a JSON payload of at most 64 KiB; it answers `{ cursor }`.
- **`events`** is `text/event-stream`. Without a cursor its first message is `event: snapshot` (a `StreamSnapshot`: cursor, viewer, draft, artifact state, and the submission that closed or last ended the viewer's draft); then each durable event the page may see is `event: mostra` with `id: <cursor>` and the `EventRecord` as data. A reconnect sends `Last-Event-ID` (or `?cursor=`) and gets every event after it; a cursor inside a compacted range gets a fresh snapshot instead. A page never sees another viewer's draft events, signals or views (D104). Idle streams send a comment every 15 s, and a stream ends when its link is revoked.
- **`events/poll`** answers `PollResult` on the same cursor, waiting up to `wait` seconds (0 to 25) for an event; without a cursor it answers the snapshot. A poll whose link is revoked or expires while it waits answers 410 `MOSTRA_HYGIENE_TOKEN_REVOKED` and nothing it read. Both resume from the newer of `?cursor=` and `Last-Event-ID`, since an `EventSource` reconnects to the URL it opened with the last ID it received. The stream reads a page of events only when the client took the last one. Pages see other viewers' changes with their display name but without their viewer and view IDs, and a page names only views its own link opened (`MOSTRA_SUBMIT_VIEW_INVALID`).
- **What WP-07 added to `2026-10-15`**, additively (D111): the shell-origin routes above; `StreamSnapshot.latest`, the artifact's latest version, so a reader that missed a `version.published` still learns of it; `SubmissionSummary.deliveries` (each with `waiting: true` while its host is away or its first attempt failed, `submission.retrying` appended once); and `MOSTRA_SUBMIT_CHANNEL_DENIED` (403) on the frame's `submit`, and on its `fields` writes to a review set's choice, where the view doesn't allow the artifact channel (D108). Every revision the gateway serves has a version frozen at it in `packages/runtime/test/fixtures/browser-revisions/`, run in CI against the current gateway and one serving a newer test-only revision (VR-10).
- **What WP-08 added to `2026-10-15`**, additively (D130): the `call`, `runs`, `runs/attach`, `runs/{id}/cancel` and `live` payloads (`CallRequest` and NDJSON `CallLine`s, `RunRequest`, `RunAttachRequest`, `RunCancelRequest`, `RunState`, `LiveRequest`, `LiveState`); ephemeral messages on the stream (`event: run` with a `RunDelta`, `event: live` with a `LiveUpdate`, neither with an `id`) and in `PollResult.ephemeral`, never stored; and `FrameTicket.serverParked`. A `call` answers 200 with NDJSON once its worker has started, then one `{ batch }` line per serialized batch and a final `{ end: { status: "succeeded" | "failed", error? } }`; refusals before that are the diagnostics as JSON: 400 for malformed arguments or `MOSTRA_ACTION_UNSERIALIZABLE`, 404 `MOSTRA_ACTION_UNKNOWN_FUNCTION`, 413 `MOSTRA_ACTION_TOO_LARGE`, 503 `MOSTRA_RUNTIME_WORKER_PARKED` or `MOSTRA_RUNTIME_WORKER_CRASHED`. Every route checks the view, the action scope of the function it names (D97 item 4), the arguments' frames (`checkArgumentFrames`) and that the function exists in the view's version, before a run is recorded or a worker starts; `runs/attach` answers only runs whose function the link may run. A page's stream carries `action.*` events only for runs it may see, a signal from server code only to the viewer whose call raised it, no `host.*` event, and `worker.crashed` without its `cause` (D136).
- **What WP-13 added to `2026-10-15`**, additively (D158): worker-mode frame sessions (`FrameTicket.mode: "worker"` with `src` at `/_mostra/enter#t=<ticket>`, the bootstrap page, `POST /_mostra/enter`, `/_mostra/sw.js`, the `X-Mostra-Frame` header in place of the cookie); stream tickets (`POST /_mostra/v/{rev}/ticket`, and `?ticket=` on `events` and `events/poll`, which a ticket authenticates instead of the session; single-use, 60 s, good only for the purpose, origin and artifact they were minted for, at most eight outstanding per session, the oldest dropped); `/_mostra/session` reports `mode` (`cookie` or `worker`) and `streams` (`false` behind a quick tunnel, where the page long-polls from the start); every event stream opens with `event: ready` before anything else, so a page that hears nothing within 6 s long-polls instead (a proxy or tunnel holds the stream back); an event stream in worker mode without a ticket, or on a face streams don't pass, is refused (503 `MOSTRA_HYGIENE_NOT_SERVED`), so every client, published versions included, falls back to long polling at once.
- **What WP-14 added to `2026-10-15`**, additively (D162 item 8): `LiveState.awaiting` is `true` while a source has no value and no failure and the artifact's latest version has a producer whose first `load` is on its way, and a `live` update with `awaiting: false` says a source read that way only streams. `useLive` is loading, and verify waits for it, only while that holds; a key only `mostra push` writes, or a source that only streams, is never waited for.
- **What WP-31 added to `2026-10-15`**, additively (D168): `POST /_mostra/v/{rev}/respondents { viewId }` → `RosterForPage` (the roster as the view may see it, then ephemeral `respondents` messages while it holds interest, a one-minute lease) and `POST /_mostra/v/{rev}/presence` with a `PresenceRequest` `{ viewId, cursor?, selection?, leave?, seq? }` → `PresenceState` (present for 30 s; past 20 posts a second per view, 429 `MOSTRA_TEAM_PRESENCE_RATE_LIMITED` with `Retry-After`; `seq`, the page's own count of its posts, a leave included, makes the gateway take no post older than the newest it has of the view), both behind the session, its CSRF token and `Origin`; ephemeral `respondents` and `presence` messages on the stream and in `PollResult.ephemeral`, sent only to views that asked for them and a `presence` one only when what that view may see changed; `Actor.key`, a person's key on the artifact (`vk_…`), on the actors a page sees. Other viewers' submission events follow the artifact's `team.visibility`: none under `private`, `submission.created` without a name or key under `counts`, with the key under `names`, never their deliveries; under `once` for the whole artifact every page hears of the submission, which closes its draft.
- **What the remote server adds** (D165; WP-29 and WP-30 build it, additively): on a hosted host the shell's exchange sets no cookie and answers the session secret, which the shell sends as `X-Mostra-Shell`, and frames always use worker mode; every `Cookie` header is dropped unread. `RunState.status` gains `waiting` (a relayed run waiting for its owner) and `unknown` (no end reported within the artifact's offline limit), `RunState.ownerUnreachable` marks a running run whose owner is out of reach, and `reason` gains `owner-offline` and, from WP-29, `owner-refused` (the owner answered a relayed run with a refusal before recording it, so it never ran; D166 item 20). `LiveState.ownerOffline` marks a value its producer can't refresh while the owner is offline. The reserved live key `$tally/<fieldId>` carries a tally (§18.4). `SubmissionSummary.deliveries` is absent for a respondent on a hosted link (D165 item 1a). New refusals: 423 `MOSTRA_SUBMIT_PAUSED` and, for a relayed action on a paused artifact, 423 `MOSTRA_ACTION_PAUSED`, 429 `MOSTRA_REMOTE_RATE_LIMITED` with `Retry-After`, 403 `MOSTRA_REMOTE_LIMIT_REACHED`, 503 `MOSTRA_REMOTE_OWNER_OFFLINE` and `MOSTRA_REMOTE_QUEUE_FULL`, 403 `MOSTRA_REMOTE_SIGN_IN_REQUIRED` (§18.4).
- Refusals are the diagnostics as JSON: 400 for a malformed body or an invalid field ID or signal, 403 `MOSTRA_SUBMIT_VIEW_INVALID` for a view of another viewer or artifact, 409 as above and for `MOSTRA_FIELD_MUTATION_ID_REUSED`, 413 `MOSTRA_FIELD_TOO_LARGE`.

The shell origin has its own endpoints for capability exchange, trusted-control activation, the banner, follow preferences and review, all with the same checks. Mutations require JSON content types and the CSRF header (seed hygiene items 5 and 11). WP-05 serves these on the shell origin, each artifact under `/a/{artifactId}`, so each has its own shell session (D97, D98):

| Method and path | Purpose | Auth |
|---|---|---|
| `GET /a/{artifactId}` and `/a/{artifactId}/v/{number}` | The shell page; the link's token is in the fragment (`#t=…`), which the page sends to the exchange and removes | none |
| `GET /_mostra/shell/assets/*` | The shell's built files | none |
| `POST /a/{artifactId}/_mostra/session` | Exchange `{ token, replace?, browser? }` for the shell session (`browser`: the shell's random key in its origin's storage, so two exchanges of one browser that overlap, such as while a host's identity port answers, still meet D98 item 8's conflict; WP-12; on a hosted shell it is the route's derived key, `HMAC-SHA-256(secret, routeId)`, and the raw secret never leaves the shell's storage, D165) → `{ csrf, artifact: { id, title }, scopes, expiresAt?, version? }`. While a live session from another link exists, 409 `MOSTRA_HYGIENE_SESSION_CONFLICT` with `current` and `offered` (`{ scopes, expiresAt?, version?, personal, name? }` each: `personal` when the link was minted with a viewer, and `name` that viewer's display name only, D180) unless `replace` is `true`; the same link again reuses its session (D98 item 8) | token, Origin |
| `GET /a/{artifactId}/_mostra/session` | The same facts for an existing session | shell session |
| `POST /a/{artifactId}/_mostra/ticket` | `{ version? }` → `FrameTicket`: `{ viewId, src, artifactOrigin, version: { id, number }, latest: { id, number } }` and, since WP-07, the view's context (`artifactId`, `policy`, `submitChannels`, `controls`, `target`, `follow`, `pinned`; D108): a single-use frame ticket, and the view this frame load is (D104, WP-06) (60 s, valid while this shell session exists) for the link's version, the asked one or the latest; a link that names a version gets 403 for any other (D97 item 9); a damaged version is 500 `MOSTRA_HOME_INTEGRITY` | shell session, CSRF |

Every route declares its intent (read, stream, upgrade, exchange or mutation), its session and its scope, and one runner applies the checks in one order: Host, request target and headers; Origin and content type; the rate limit on token paths; the session (bound to the origin it was issued for, with a live token); the CSRF token; the scope (D96). A route a later package serves answers 501 `MOSTRA_HYGIENE_NOT_SERVED` once every check has passed. Refusals are the HYGIENE diagnostics as JSON, or a plain page for a navigation: 421 for a Host outside the allowlist, 400 for a malformed request, 401 without a session or with an unknown token, 410 for a revoked or expired one, 403 for another Origin, a missing or wrong CSRF token or a scope the link lacks, 415 for a body not declared as JSON, 429 with `Retry-After` while guessing for the artifact is limited, 409 when another link's session is open, 431 with `Clear-Site-Data: "cookies"` for headers past 1 MiB, and 404 or 405 for what isn't served. Every response carries `Cross-Origin-Resource-Policy: same-origin`, `Referrer-Policy: no-referrer` and `X-Content-Type-Options: nosniff`; none carries an `Access-Control-*` header. The shell page sends `frame-ancestors 'none'`, `X-Frame-Options: DENY` and `Cross-Origin-Opener-Policy: same-origin`, and artifact documents `frame-ancestors 'self' <shell origin>` (`'self'` since WP-20, so an artifact's own pages frame each other as served frames; every ancestor must match, so a page still shows only under its shell, D183); the shell sandboxes the frame with every capability but navigating the viewer's tab (D98 item 7).

## 5. Shell ↔ artifact bridge

JSON-RPC 2.0 over `postMessage`, with exact origin checks and schema validation. It uses MCP Apps names where the concept exists (SH-04, D65). The full message set is in [rounds/ROUND-3.md §8](rounds/ROUND-3.md#8-shell-and-bridge-sh1), plus:
- `mostra/fields` carries `{ fields: { id, label?, required?, scope, sensitive?, error?, conflict? }[], save, unsaved }`: the mounted fields and the page's save state, so the shell lists blockers by label and shows "Saving" and "Saved". The shell checks `required` against the draft it reads itself.
- `mostra/fields` gains, from MT-09, `journal?: "memory"`: the page keeps its unsent edits only in memory (D190 item 13).
- `mostra/controls.request` covers `submit` (`label`, `confirm`), `choose` (`reviewSetId`, `candidates`, `current`) and `release`, and answers `{ shown }`. The shell decides what to render (D108): the artifact asks, the shell answers.
- `mostra/flush` (shell → artifact, `{ reason: "submit" | "switch" }` → `{ revision, unsaved, blockers }`): the page saves everything now, writing the defaults the viewer saw first for a submit (D110).
- `mostra/page` (`{ path, title? }`) reports the page of a `pages/` artifact; `mostra/field.focus` (`{ id }`) asks the page to focus a field the shell lists as a blocker.
- `mostra/version.available` carries `{ versionId, version, orphans: number }`: the answers the newer version would leave behind that the view carries. The artifact may show its own notice too, but the trusted banner always appears.
- `ui/initialize` carries `mostra: { versionId }`, the version the page's build belongs to, and its result `mostra: ViewContext`, the view the shell opened; a page whose build isn't its view's version saves nothing and is loaded again at its view's version (D115). The page reads `mostra` as `ViewContextWire`, open to values later releases add, through `readViewContext`: a channel it doesn't know isn't allowed, an unknown policy or `once` scope acts as `once` per viewer, an unknown target as `live`, so a published version never loses its view to a newer shell (Claude review finding 5).
- `mostra/frameSession.entered` and `mostra/frameSession.failed` (`{ code, reason, message }`) come from the worker-mode bootstrap page before any client runtime runs (D70, D158 item 5): the first starts the shell's wait for the page, the second (`MOSTRA_HYGIENE_FRAME_SESSION`, with `reason` `unsupported`, `blocked`, `conflict` or `refused`) shows the viewer what to do instead of a frame that never greets.
- `ui/open-link` (MCP Apps, `{ url }` → `{ isError? }`) is how the artifact sends the viewer elsewhere, since its frame can't navigate the viewer's tab (D98 item 7). The shell opens `http:`, `https:`, `mailto:` and `tel:` URLs (`OPEN_LINK_SCHEMES`) in a new tab without an opener, announced as `hostCapabilities.openLinks`; `openLink(url)` in `@mostra/react` sends it, or opens the URL itself outside a shell. WP-05 ships `ui/initialize`, `ui/notifications/initialized`, `ui/notifications/size-changed`, `ui/open-link` and `mostra/ready`.
- `mostra/ready` carries, from WP-20, `errors` (the page's uncaught errors and unhandled rejections by then, for an operator's performance report, #167) and `painted: false` when the page's document came up without a layout (a window with a size whose root has no box, #152); the shell then enters the frame again, at most twice per page (`data-frame-repaints`), and says it is ready only once the page has a layout.
- **The review overlay's messages** (WP-20, D183): `mostra/review.hitTest` (shell → artifact, `{ x, y, selection? }` → `{ anchor?, rect? }`: what is at a point of the frame, in every layer that applies, or with `selection: true` the words the viewer selected), `mostra/review.track` (shell → artifact, the anchors to follow) answered by `mostra/review.positions` (artifact → shell, where each is now and by which layer), `mostra/review.scrollTo`, `mostra/review.scroll` (shell → artifact, `{ x, y, dx, dy }`: in comment mode, a wheel or a finger's drag over the shell's surface scrolls what is under that point of the page, the nearest scrollable element or else the document), `mostra/review.selection` (artifact → shell, `{ rect? }`: where the words the viewer selected are in the frame's viewport, or without `rect` that the selection ended; words typed into a field offer nothing) and `mostra/surfaces` (the page's review sets and candidates). The page only describes places: the shell decides what it draws, and a thread is made only by the shell's own request on its origin. From MT-09 (D190 item 9), `ReviewAnchor.stable` (`{ kind: "field" | "anchor", id, value?, index?, tag?, up? }`: the field the place is bound to, or its `data-mostra-anchor`; one control of several by its `value` and `index`, an element around a field by its `tag` and `up`, its parents above the field's first control, so the exact element is found again or none) and `ReviewAnchor.context` (`{ kind: "tab" | "details" | "named", label, index? }`: the tab panel, `details` or `data-mostra-context` container that can hide it), both additive and both in results; a place whose context isn't shown resolves to no place, the box is a layer only for an anchor with nothing else, and `mostra/review.scrollTo` shows the context first. `ReviewAnchor.selection: true` marks an anchor made of selected words: its text quote (with up to 32 characters of context each side) is the place itself, found again inside the element its CSS selector names, else anywhere in the page, before any other layer. From MT-12 (D194 item 2), `ReviewAnchor.format` (an integer, `2` from 1.0.2, additive; later formats pass through) says the writer records `context` whenever a place can be hidden. An anchor with no `format`, `context` or `stable` is placed only where its words stand once with all their recorded surrounding text, never by its path or its box; and where a quote's words stand in several places, a place counts only where at least half of a recorded side of its surrounding text agrees. An element's quote takes its prefix and suffix from around the element itself. The page reads its text once per change of that text and re-reads only boxes on scroll, resize and attribute changes (D194 item 1).
- A host-supplied shell implements the same set and passes the shell conformance scenarios.

As built (MT-08, D189 item 9): the shell's side of the bridge spends at most `BRIDGE_SHELL_BUDGET_MS` (250 ms) of each second handling the frame's messages, after a burst of `BRIDGE_SHELL_BURST_MS` (1 s) that a page's load spends at once; the rest wait, unread and in the order sent, for a later second, up to `BRIDGE_HELD_MAX` (128), past which the frame's newest are dropped (`BridgeRejection` `over-budget`); a message from a window that isn't its peer is dropped without counting. A Submit label is refused when it holds a control, format, private-use or unassigned character, mixes Latin with Cyrillic, Greek, Armenian or Cherokee in one word, or reads as one of the shell's words once NFKC-normalized; a page's confirmation shows under "From the page".

## 6. Host protocol (clients ↔ supervisor)

JSON-RPC 2.0 over newline-delimited stdio (spawned: `mostra host`, which is the runtime bundle's `mostra-runtime host`, D85) or the home's Unix socket (attached to `mostra-runtime daemon`); on Windows the home's control endpoint is an owner-only named pipe, `\\.\pipe\mostra-<home hash>-<16 random hex>`, fresh on every bind, which clients read from `instance.json` and open like a socket (D150). A third binding, over an authenticated network transport to a remote server (D116, RM-02), is JSON-RPC 2.0 over WebSocket on the server's API origin, with the same methods and rules (§18.2, D165 item 2). Schemas are Zod 4 in `@mostra/protocol`, published as JSON Schema 2020-12, with draft-07 output for typify (D59). Methods are grouped by caller need. Every mutating method takes an optional `requestId` for idempotent retries (H-03): a retry with the same parameters returns the recorded result, and the same `requestId` with other parameters is `MOSTRA_HOST_REQUEST_ID_REUSED` (D100).

**Framing and errors.** Each message is one line of JSON (JSON never contains a raw newline). Revision `2026-10-10` has no batches: a JSON array is answered with an Invalid Request error (D83). Every error's `data` is the diagnostic, and `error.code` is the JSON-RPC code: -32700 for unparseable JSON and -32600 for a message that isn't a valid request (`MOSTRA_HOST_MALFORMED`), -32601 for an unknown method (`MOSTRA_HOST_METHOD_UNKNOWN`), -32602 for params that fail the method's schema (`MOSTRA_HOST_INVALID_PARAMS`), -32603 for an unexpected failure (`MOSTRA_HOST_INTERNAL_ERROR`), and -32000 for every other diagnostic. Clients switch on `data.code`, never on the message.

**Session rules.** `mostra/initialize` is the first request on every connection and is sent once; anything else first, or a second initialize, gets `MOSTRA_HOST_INITIALIZE_ORDER`. Notifications before initialization are ignored.

```text
Session
  mostra/initialize { client: {name, version}, revisions: string[], capabilities: ClientCapabilities, ports: PortName[], home?: HomeConfig }
      → { revision, instance: InstanceInfo, capabilities: InstanceCapabilities, warnings: Diagnostic[] }
  mostra/shutdown {}                       → {}   (the spawning host, or any attached client of a daemon, D87;
                                                  other callers get MOSTRA_HOST_SHUTDOWN_REFUSED)

Authoring
  artifact/create  { dir, template?, title? }       → { artifactId, dir }
  artifact/verify  { source: SourceRef, screenshots?: "on-failure" | "always" | "never", progressToken? } → VerifyVerdict (§13); artifact/progress notifications (WP-09)
  artifact/publish { source: SourceRef, force?, policy?: SubmissionPolicy } → PublishReceipt
  artifact/list    { filter? }                      → { artifacts: ArtifactSummary[] }
  artifact/get     { artifact: ArtifactRef }        → ArtifactDetail (versions, views, policy, links, metadata)
  artifact/export  { artifact, version?, as: ExportClass, out } → { files: string[], versionId }   (WP-29: `bundle`)
  artifact/import  { bundle, requestId? } → PublishReceipt   (WP-29, RM-01: `mostra run <bundle>`)
  deps/add         { artifact: SourceRef, packages: string[] } → { packages: AddedPackage[], lockDigest }   (D95; `mostra add`)

Viewing and sharing
  view/url        { artifact, version?, scopes?, ttl?, viewer?: { ref, name? }, requestId? } → CapabilityLink { url, tokenId, scopes, expiresAt?, viewer? }   (D97, D104)
  view/rotate     { tokenId, requestId? }            → CapabilityLink   (D97; same artifact, scopes, expiry and pinned version; the old token answers 410)
  view/revoke     { tokenId, requestId? }            → {}   (revoking a revoked token succeeds; an unknown one is MOSTRA_HYGIENE_TOKEN_INVALID)
  view/default    { artifact }                       → CapabilityLink   (D140 item 15; the artifact's default link, a new default when it was revoked)
  view/launch     { tokenId }                        → { url, expiresAt }   (D140 item 15; a one-time launch URL for a browser, `…#l=<ticket>`)
  share/start     { artifact, via: "tailnet" | "funnel" | "cloudflare" | "remote", server?, ttl?, scopes?, viewer?, requestId? } → Share & { url }   (D158 item 3; "remote": D165, §18.2)
  share/stop      { shareId } | { artifact }         → { stopped: Share[] }
  share/list      { artifact?, all? }                → { shares: Share[] }

Interaction
  results/get     { artifact, submission?: string, format?: "json" | "md" } → Results (§8), or { submissionId, markdown } for "md"
  wait            { artifact, until: WaitCondition, after?: Cursor, timeoutMs } → { status: "satisfied", event, cursor } | { status: "still_waiting", cursor }
  state/get       { artifact, ids? }                 → { revision, fields }
  state/patch     { artifact, ops, baseRevision?, mutationId, as?: "agent" | "host" } → { revision, applied, conflicts }
  live/push       { artifact, key, value, mode?: "replace" | "append" } → { revision }
  review/export   { artifact, submission?, format: "md" | "json", out? } → { path | content }

Teams (WP-31, D168)
  roster/add      { artifact, respondents: { ref, name?, email? }[], scopes?, ttl?, version?, requestId? } → { roster: Roster, links: { ref, link: CapabilityLink }[] }
  roster/remove   { artifact, refs, requestId? } → { roster: Roster, removed: string[] }
  roster/get      { artifact } → Roster { round, complete, visibility, counts, respondents: { ref, name?, email?, viewerId, tokenId?, status, openedAt?, activeAt?, submission?: { id, at }, submissions, addedAt }[] }
  results/list    { artifact, after?, limit? (1 to 100), format? } → { results: (Results | { submissionId, markdown })[], cursor, more }

Events
  events/subscribe   { filter?: EventFilter, after?: Cursor, name? } → { subscriptionId, cursor }; then notifications events/notify { subscriptionId, events[], cursor }
  events/unsubscribe { subscriptionId }              → {}
  events/ack         { subscriptionId, cursor }     → {}   (durable per subscriber name)
  events/read        { filter?, after?, limit? }    → { events[], cursor }

Administration
  secret/set    { name, value, artifact? }           → SecretEntry { name, scope: "artifact" | "home", artifactId?, updatedAt }   (D131)
  secret/list   { artifact? }                        → { secrets: SecretEntry[] }   (names only; a value is never returned)
  secret/delete { name, artifact? }                  → { deleted }
  instance/status    {}                              → { instance, startedAt, socket, connections, processes, gateway? } (WP-02; `gateway: { bind, shell, artifacts: { artifactId, origin }[] }`, WP-05; `deliveries: { owner, connected, pending, delivered, rejected, undeliverable }[]`, WP-06); ports, shares and versions in use are added by the packages that own them
  gc/run             { dryRun?, compactEvents?: { before } } → { dryRun, versions: { artifactId, versionId, number, bytes }[], snapshots, lockLayouts, storePackages, caches, bytes, compacted?, warnings? }   (D140 items 14, 18)
  instance/check     { deep? }                       → { checks: { name, status: "ok" | "warning" | "error", diagnostic? }[] }   (D140 item 18)

Development (D140 item 12)
  dev/start     { source: SourceRef, port? }         → { url, port, sessionId }; then notifications dev/notify { sessionId, kind, at, diagnostics?, files?, results? }
  dev/stop      { sessionId }                        → {}

Mostra → host (only to the connection that registered the port)
  port/<name>.<method>   see §7
```

`VersionSummary` gains `collected?` (when gc collected the version's files, D140 item 14). `SourceRef` is `{ path }` (an absolute path; clients resolve relative ones) or `{ artifactId }` (the path it was last published from). `ArtifactRef` has the same two forms and names an existing artifact; a path is matched by its real path, so a deleted source's path still names its artifact. `ArtifactSummary` is `{ id, title, description?, family?, links, mode, policy?, source?, createdAt, latestVersion? }`, with metadata from the latest version's manifest; `ArtifactDetail` adds the latest `manifest` and every `VersionSummary` (`{ id, number, publishedAt, sourceDigest, envDigest, outputDigest, forcedDiagnostics? }`), newest first. `artifact/list` takes `filter: { family? }`. `artifact/create` writes a minimal entry with a generated `id` into an empty directory, with an `AGENTS.md` for the agent that edits it next (the loop, its rules, the guide's place, the CLI pinned to this release) and a `CLAUDE.md` that imports it (D162), and returns `{ artifactId, dir, files }` (`files`: `index.tsx`, `AGENTS.md`, `CLAUDE.md`; a retried creation, by this runtime or a newer one, completes each file to the exact bytes the first attempt recorded and leaves one the author changed alone); the artifact appears in `artifact/list` once published, and templates arrive with WP-26. `WaitCondition` is one of `submitted`, `signal:<name>`, `state:<fieldId>` and `event:<type>` (`event:submission.*` matches a family), with the semantics in ARCHITECTURE §6 and D103: `submitted` is level-triggered under `once` (under `per-viewer` only without an explicit `after`, so an agent can wait for the next respondent, D107) and edge-triggered after the cursor under `epochs`, and refused with `MOSTRA_SUBMIT_POLICY_NONE` under `none`; `submitted:all` holds when every expected respondent has submitted (the roster's `roster.completed`; under `epochs` once per round) and `submitted:<N>` (1 to 10,000) at the N-th submission, each level-triggered under `once` per viewer without `after` and edge-triggered otherwise, refused under `once` per artifact with `MOSTRA_TEAM_ROSTER_POLICY` (N > 1) and under `none` with `MOSTRA_SUBMIT_POLICY_NONE` (D168 item 4); `after` defaults to the artifact's latest publish; `timeoutMs` is 0 (check once) to 2^31 − 1; `still_waiting` carries the newest cursor examined, and a wait ends `still_waiting` when its connection closes. `events/subscribe` needs the client to accept `events/notify` in `mostra/initialize` (`MOSTRA_HOST_NOTIFICATION_UNSUPPORTED` otherwise); without `after` a named subscriber resumes after its acknowledged cursor, and a new name, like an unnamed subscription, starts now (the history stays readable through `events/read`); a name's filter is the one its latest subscription gave, and its acknowledged cursor counts for that filter. A subscription waits while its connection's output is full, so a slow host never makes the instance buffer without bound. Every events filter takes `artifacts` and `types` (patterns such as `submission.*`), and `artifact.compacted` passes any types filter; a cursor inside a compacted range is `MOSTRA_HOST_CURSOR_COMPACTED` for `events/read`, unless it passes `acceptCompacted: true`: the read then continues through the range, the summary arrives in cursor order among other artifacts' events, and the page that carries it has `compacted` set. Events are delivered in cursor order, a page of at most 100 events and about 8 MiB per notification or `events/read` answer (well inside the 64 Mi-character line limit), continuing exactly where a page stopped. A subscription overtaken by compaction reads through the range the same way: the notification carrying the summary has `compacted: MOSTRA_HOST_CURSOR_COMPACTED`, and other artifacts' events around it arrive without a gap or a repeat. No message of the host protocol is longer than one line may be (64 Mi characters, `MAX_LINE_LENGTH`): an answer that would be is replaced by `MOSTRA_HOST_MESSAGE_TOO_LARGE`. `PublishReceipt` is `{ artifactId, versionId, version, url?, tokenId?, cursor, reused: boolean, forcedDiagnostics?: string[] }`. `artifact/publish` is gated by verify (D41, D138): a verdict with errors refuses it with `MOSTRA_PUBLISH_VERIFY_FAILED` naming their codes (or with the environment's own error when verify couldn't run), and `force: true` publishes and records the error codes in `forcedDiagnostics` and the version manifest's `forcedCodes`; a source that didn't build is refused whatever `force` says. It is durable before the response (H-07). `url` is the artifact's default capability link (D97 item 3): the same across publishes and `requestId` replays until it is rotated or revoked, with `tokenId` to do either. Both are optional on the wire because instances without the gateway (WP-03, before WP-05) have none; WP-05 sets them on every publish (D90). A recorded receipt that a `requestId` replays never holds the link's secret: the link joins every answer from the token. `HomeConfig` lets a spawning host set the submission policy defaults, the allowed submit channels, the dependency policy (`dependencies: "auto" | "explicit"`, D43, D95, kept in the home's `config.json` for every later client), and the ports it will always provide (so deliveries wait for it, FAILURE_MODEL §4); each field arrives with the package that implements it. WP-06 adds `submission` (the home's submission policy, D102) and `ports` (the ports this client always provides, kept per client name; an empty list clears them, D105). WP-07 adds `submitChannels` (`["shell"]`, `["artifact"]` or both; absent: both), the home's submit channels, which a connected `trustedControls` port can replace per view (D108). Its `path` is a check, not a setting (D84): the supervisor resolved and locked its home at process start (`--home`, then `MOSTRA_HOME`, then the platform default; an SDK passes its `home` option as `--home`), and a `path` that names a different home is refused with `MOSTRA_HOME_MISMATCH`.

What WP-08 added (D129 to D133): `secret/set`, `secret/list` and `secret/delete` (D131), which aren't recorded under a `requestId` (setting a value again is idempotent, and a recorded digest of a short secret could be guessed); `live/push` writes a source's value (4 MiB at most, `MOSTRA_LIVE_TOO_LARGE`) under a new revision, `append` adding it to the ring, and creates the source when it doesn't exist; `instance/status` gains `workers` (`{ artifactId, versionId, state: "starting" | "ready" | "backoff" | "parked" | "stopped", pid?, crashes, lastCause?, retryAt?, active }`) and `idleExitAt`, when a daemon would exit if nothing happened. `mostra-runtime daemon --always-on` never exits for lack of work, and `mostra-runtime service install|uninstall|status [--home <path>] [--no-start]` manages the home's login service, printing one JSON line (`{ status: "ok", action, service: { manager, name, file, installed, command } }`, or `{ status: "failed", diagnostic }` with `MOSTRA_ENV_SERVICE_FAILED` and exit 3); `mostra daemon install` (WP-10) runs it (D133). On Windows `manager` is `task-scheduler`, `file` the definition kept at `<home>\service\task.xml`, `command` the launcher `mostra-win-service.exe` and its arguments, and `status` adds `registered`, whether Task Scheduler holds the task (D151).

`deps/add` (D95) takes npm registry specs (`name`, `name@version`, `name@range`, `name@tag`) and records each package at an exact version in the artifact's working lockfile, installing it into the home's store. A package of the warm set is answered with its warm version (`warm: true`), and a version of it the warm one doesn't satisfy is `MOSTRA_DEP_WARM_CONFLICT`. `AddedPackage` is `{ name, version, warm }`; `lockDigest` is the lockfile's digest after the change, which the artifact's next publish uses. Packages added this way stay in the lockfile whether or not the source imports them. The supervisor treats itself as offline when its environment sets `MOSTRA_OFFLINE` (any value but `0`, `false` or `no`) or no network interface has a routable address; offline, packages resolve only from the home's store.

`view/url` mints a new token on every call (D97), for the artifact's latest version or a pinned `version` (a number or a version ID; an unknown one is `MOSTRA_ARTIFACT_VERSION_NOT_FOUND`). `scopes` default to every scope: `view` (always added), `draft`, `submit`, `review`, `signal` and `action:*`; `action:<export>` and `action:<module path>#<export>` grant one action. A link with a `version` opens that version only (D97 item 9), and every link works only at the shell address it was minted for (D97 item 10). `ttl` is a duration such as `30m`, `24h` or `7d`; without one the link doesn't expire (D63). A replayed `requestId` with the same parameters returns the same link (D100). `CapabilityLink.url` is `http://<url host>:<shell port>/a/<artifactId>[/v/<number>]#t=<secret>`.

What WP-13 added (D158):
- **`share/start`** opens the artifact through a tunnel the instance drives and answers the `Share` (`{ shareId, artifactId, via, url, hostname, artifactOrigin?, mode, tokenId, startedAt, expiresAt?, state, stoppedAt?, stopReason? }`, `artifactOrigin` the frame's address over the tunnel while the share is active): `tailnet` (Tailscale Serve, the tailnet's people by name), `funnel` (Tailscale Funnel) or `cloudflare` (a Cloudflare quick tunnel), the last two public. Its link is minted for the tunnel's shell address (D97 item 10) with `scopes` (default every scope) and `viewer` (D104); without a viewer, a tailnet session acts as the tailnet person and any other as the link's own viewer, never the home's local user. Public shares last `ttl`, 1 hour by default and 7 days at most (`MOSTRA_SHARE_TTL_INVALID`); tailnet shares until stopped unless given one. A missing tool is `MOSTRA_SHARE_TOOL_MISSING` with how to install it; Tailscale signed out `MOSTRA_SHARE_TOOL_NOT_READY`; Serve or Funnel off for the tailnet `MOSTRA_SHARE_NOT_ENABLED` with the page that turns it on; Funnel's two artifact ports in use, or a port the device's own Tailscale configuration serves, `MOSTRA_SHARE_PORTS_EXHAUSTED`; a tunnel that doesn't come up `MOSTRA_SHARE_TUNNEL_FAILED`. A `requestId` replays its share. `view/rotate` of a share's link keeps it at the share's address, and the share follows it (`tokenId` and `url` name the replacement); `view/revoke` ends the share within 30 s, as its expiry does; `view/rotate` of a link at a host's external base keeps it there while the gateway serves that address, and moves a loopback link whose shell port moved to the shell's address now.
- **`share/start`** takes, from MT-09, `searchPath?` (the caller's `PATH`, at most 65,536 characters), searched first for a quick tunnel's tool (D190 item 16).
- **`share/start`** of a public share without `viewer`, from MT-12 (#394, D194 item 4): it gives back the person of the page's one quick-tunnel share a restart set up again, once, when it names no `scopes` and that link has every scope (asking nothing else, it returns that link; asking for a `ttl` or another tunnel, it gets a link of its own bound to the same person, and that link stops; from 1.0.3), or continues the person of the page's last public link when that link ended by a restart or its tunnel, its lifetime not over, the only one waiting and opened (`MOSTRA_SHARE_VISITOR_CONTINUED` in `warnings`); otherwise it is a new person, and each earlier link's person with comments or unsent answers and no live link is named in a `MOSTRA_SHARE_VISITOR_HIDDEN` warning with the `--viewer` reference that keeps them. After a restart, each active quick-tunnel share is set up again at a new address with a new link bound to its person, the ended share stopping with `restart` (`tunnel` when it can't be).
- **`share/stop`** ends one share, or every active share of an artifact, revoking its link and stopping the tunnels no other share uses; `share/list` lists the active shares, with `all` the ended ones too, each with why it ended (`stopped`, `expired`, `revoked`, `tunnel`, `restart`). An unknown share is `MOSTRA_SHARE_NOT_FOUND`.
- **`instance/status`** adds `shares` (the active ones, which keep a daemon from its idle exit, D133; without their `url`, since status is printed where a link's secret must not appear, and `share/list` gives it) and `gateway.faces` (each face's `by`, `listener`, `artifactId?`, external `origin` and loopback `local`).

What WP-10 added (D140):
- **`view/default`** answers the artifact's default link (D97 item 3), the one every `PublishReceipt.url` carries; when it was revoked, a new default is minted and the old token stays revoked. `view/url` keeps minting a new token on every call. `mostra open` prints it.
- **`view/launch`** mints a single-use launch ticket for a live token: 130 bits, 60 s, kept in memory as a hash, counted by D97 item 8's guessing limit like a token. Its URL is `…/a/<artifactId>[/v/<number>]#l=<ticket>`; the shell sends `{ launch }` instead of `{ token }` to its exchange, which spends the ticket only when it creates or reuses the session (a 409 session conflict leaves it for the viewer's choice). A browser that `mostra open` starts gets this URL, never the link's secret, because a command line is visible to every local user, and gets it inside a page, never on its command line either: the CLI writes a page that redirects to the launch URL (mode 0600, in a fresh directory of mode 0700) and opens the page's path, so no other local user can read the ticket and spend it first (Opus review of WP-10, finding 4; Jupyter's server opens its token the same way). `$BROWSER` is read as `xdg-open` reads it: a `:`-separated list (`;` on Windows, of Windows command lines, D151), `%s` replaced by the page, and `opened` is true only when a browser command started; without it the opener is `open` on macOS, `xdg-open` on Linux and `explorer.exe` on Windows.
- **`gc/run`** (D140 item 14) runs in the supervisor holding the instance's gate alone, so no publish, verify run or install runs beside it. It keeps each artifact's latest version and every version its reference sources name (`REFERENCE_SOURCES` in the runtime's `gc` module: submissions, views, threads, action runs, sessions, live values, review-set fields, live pinned tokens, the newest passing verdict, followed artifacts), records the others in `version_collected` and removes their files after the commit, then source snapshots no kept version shares, lock layouts nothing names (D135; an open `mostra dev` session's lockfile names its layout too, from its resolution until its dev server stops), the store's unused packages (`pnpm store prune` through the install child) and verify's caches past their caps. `dryRun` lists exactly what a run would remove. A step that fails (a file it can't remove, the installer's prune) leaves that step's files and becomes a `MOSTRA_HOME_GC_INCOMPLETE` warning in `warnings`; the counts say what the run did remove, the other steps still run, and a store package leaves the index (`dependency_package`) only once its prune succeeded. The prune runs with a scratch metadata cache, since pnpm's prune empties the one it is given and the home's (`deps/cache`) is what offline resolution reads (D95). `compactEvents` compacts each artifact's events before `before` (DATA_MODEL §4). A collected version keeps its row, ID and number; `VersionSummary.collected` says when; `view/url` for it, and a frame ticket for it (410), answer `MOSTRA_ARTIFACT_VERSION_COLLECTED`; publishing its exact source again restores its files and clears the mark.
- **`instance/check`** runs the checks only the owner of the ledger can: SQLite's integrity check, every uncollected version's manifest (with `deep`, its files against its `outputDigest`), the shell's build and the warm set. `mostra doctor` adds what the CLI can check itself.
- **`dev/*`** (D140 item 12): a dev session belongs to the connection that started it and ends with it (or `dev/stop` from that connection; another connection's is `MOSTRA_HOST_INVALID_PARAMS`); it counts against a daemon's idle exit (D133). As built:
  - **Where it lives.** The source is mirrored into `cache/dev/<session>/root/source` (Mostra never writes into the artifact's directory) and kept in step by file events and a 1 s comparison. A sandbox like verify's (D138 item 1) serves it: a scratch ledger, its own worker pool, a shell and an artifact listener on free loopback ports between the lease range and the dynamic ranges, 32768 to 49151 (D178), as verify's (`port` chooses the shell's), and a link minted in the scratch ledger (`url`, `/v/1`), so no home link opens it and its link opens nothing of the home. A non-loopback `--bind` refuses `dev/start` with `MOSTRA_ENV_BIND_FAILED`.
  - **The dev server** is Vite 8 in middleware mode in a builder child (the supervisor never loads the bundler, RT-02), with the SPA build's settings and plugins and the packages `Dependencies.resolve` gives, on a loopback port that answers only requests carrying the session's random secret (compared in constant time). The artifact listener runs the gateway's checks (exact Host and Origin, the origin-bound frame session) before it proxies a file or the HMR WebSocket there, without Mostra's cookies; Vite also has `allowedHosts` and `cors: false`. Client edits are hot updates (the entry's `export const artifact` is unexported in dev, so React Fast Refresh holds); a server bundle that changed restarts the session's worker and loads the pages again (`server-restarted`); another manifest or other packages (`mostra add`) start a new dev server and load the pages again (`reloaded`).
  - **What it reports.** `dev/notify` kinds are `built` (an update), `reloaded`, `server-restarted`, `submission` (with its `results`, §8: submissions go to the scratch ledger, never to hosts or ports) and `diagnostics`. The frame ticket carries `devPreview: true`, and the shell shows "Development preview, not published" for the view's life. Actions run for real with the real secrets, as the developer's own code on their own machine (D140 item 12).
- **A host marks the home** (D140 item 4): `mostra/initialize` from a client other than `mostra-cli` (`CLI_CLIENT_NAME`) that sends `home` or `ports`, and a `mostra-runtime host` instance owning the home, write `hostConfigured: { client, at }` into `config.json` once. The CLI sends no telemetry from such a home.

`mostra-runtime host|daemon` take `--bind <address>` (default `127.0.0.1`) and `--url-host <name>`, which a wildcard address needs; neither is remembered (D99). A bad pair fails with `MOSTRA_ENV_BIND_FAILED` before the home is touched.

What WP-17 added (D175 item 4), additively to `2026-10-10`, on local instances and hosted homes alike: **the app channel**, through which a page inline in an MCP Apps host acts through its link exactly as a browser page does. `app/open` and `app/request` are the gateway's methods; `app/page` is the plugins module's locally and the hosted pages' on a hosted home (§18.8).
- `app/open { artifactId, token, version? }` → the view's context as a `FrameTicket` carries it (`artifactId`, `viewId`, `version`, `latest`, `policy`, `submitChannels`, `controls`, `target: "mcp-app"`, `follow`, `pinned`, `serverParked?`, `paused?`) and `session` (26 characters, the ledger keeping its hash, mode `app`), `scopes` and `viewer`. The link's secret is the authorization (a token ID isn't secret), with the shell exchange's refusals (`MOSTRA_HYGIENE_TOKEN_INVALID`, `_TOKEN_REVOKED`, the guessing limit) and the frame ticket's (a pinned link's other version, `MOSTRA_ARTIFACT_VERSION_NOT_FOUND`, a collected version, a damaged one); a link minted at an address the home serves now opens it, and one whose address it no longer serves is refused as a browser would refuse it (`MOSTRA_HYGIENE_TOKEN_REVOKED`, D97 item 10). The view is opened only once every step that can fail has passed, and on a hosted home it counts as a view, as the frame ticket does. The viewer is the link's own, else on a hosted home the token's account, else the home's local user, so the inline page and the full page of one link share one draft.
- `app/request { artifactId, session, route, body?, fnId?, runId?, view?, cursor?, wait?, revision? }` → `{ status, body?, lines? }` runs one browser-protocol route (`APP_ROUTES`: `fields`, `submit`, `signal`, `call`, `runs`, `runs/attach`, `runs/cancel`, `live`, `respondents`, `events/poll`) through the gateway's own route table: the session (an `app` session, which no browser presents, nor this channel a browser's), the scope and every route's own checks, as an HTTP request meets them, but for Host, Origin and the CSRF token, which guard a browser's ambient cookie and have none to guard here. The scope rule is the HTTP runner's own (`scopeRefusal`). A call's NDJSON lines arrive whole as `lines` (a line that doesn't parse is logged and left out); a refusal is its status and diagnostic. The caller is named for the routes' rate limits (`account:<id>` on a hosted home, `local` elsewhere). Every route is bounded below a chat host's own limit on a tool call: `call` at 45 s (`APP_CALL_MS`; 504 `MOSTRA_TARGET_CALL_TOO_LONG`, the call stopped), the others at 55 s (504 `MOSTRA_HOST_TIMEOUT`).
- `app/page { versionId }` → `{ artifactId, uri, html, meta }`: the version's MCP App (§15), made by the `mcp-app` exporter of the version's plugins, the home's or Mostra's bundled one, in a plugin child, and kept in `cache/mcp-app/<versionId>/<exporter key>/`; an unknown version is `MOSTRA_ARTIFACT_VERSION_NOT_FOUND`, a home without an `mcp-app` exporter `MOSTRA_PLUGIN_EXPORTER_UNKNOWN`.

The initialize shapes (D84):

```ts
interface ClientCapabilities { notifications?: string[] }        // notification methods the client accepts; the instance sends no others
interface InstanceCapabilities {
  methods: string[];                                            // every method this instance serves
  notifications: string[];                                      // notifications it may send
  ports: PortName[];                                            // ports it calls when a client registers them
}
interface InstanceInfo { version: string; home: string; platform: string; pid: number; mode: "host" | "daemon" }
type PortName = "identity" | "submissions" | "drafts" | "reviews" | "addressing" | "trustedControls"
              | "capture" | "secrets" | "pty" | "ai" | (string & {}); // "ai" is reserved (D46)
```

Registering a port the instance doesn't list in `capabilities.ports` returns the warning `MOSTRA_HOST_PORT_UNSUPPORTED` in `warnings`. Port names are open strings on the wire, so an older instance warns about a newer port instead of refusing the session.

## 7. Ports

Every port is optional. Registering one in `mostra/initialize` makes the supervisor call it on that connection, and every call is idempotent by its stable ID (D58).

```ts
interface Ports {
  identity?: { resolve(req: { headers: Record<string, string>; via: "local" | "tailnet" | "token" }): Promise<Viewer | null> };
  submissions?: { deliver(s: SubmissionEnvelope): Promise<{ accepted: true } | { accepted: false; reason: "duplicate" | "undeliverable" | "invalid" | (string & {}); retry: boolean }> };
  drafts?: { mirror(d: { artifactId: string; viewerId: string; revision: string; fields: FieldValues }): Promise<void> };
  reviews?: { mirror(r: ReviewEnvelope): Promise<void> };
  addressing?: { externalBase(o: { artifactId: string; listener: "shell" | "artifact"; local: string }): Promise<{ origin: string; mode?: "cookie" | "worker" } | null> };
  trustedControls?: { policy(a: ArtifactSummary): Promise<{ submitChannels: ("shell" | "artifact")[]; controls?: ("submit" | "choose" | "approve")[] }>;
                      activated?(e: { artifactId: string; control: string; viewer: Viewer; viewId: string }): Promise<void> };
  capture?: { screenshot(r: CaptureRequest): Promise<{ png: Uint8Array }>; aria?(r: CaptureRequest): Promise<{ yaml: string }> };
  secrets?: { get(r: { artifactId: string; name: string }): Promise<string | null> };
  pty?: { spawn(spec: PtySpec): Promise<PtyHandle> };   // streams over the same connection
}
```

- **`SubmissionEnvelope`** is `{ kind: "submission", deliveryId, submissionId, artifactId, attempt, results }`: the full submission (§8 JSON) built from the immutable submission alone, and a stable `deliveryId` that a redelivery repeats (H-03). A host may store it as an opaque payload (H-01). Port calls are `port/submissions.deliver` and `port/drafts.mirror` on the registering connection, each with 30 s to answer.
- **`deliver` results** (D105). Deliveries' `owner` is the host's client name, and empty for Mostra's built-in adapter, which accepts at once when no host takes submissions. `accepted: true` is delivered; `retry: true` keeps the delivery pending with backoff (1 s doubling to 5 min), as does a transport failure or a late answer; `accepted: false, retry: false` is terminal: `duplicate` counts as delivered, `undeliverable` is shown to the viewer, any other reason is `rejected`. Each host's deliveries go out one at a time in submission order, and a host that is away gets them when it registers again.
- **`trustedControls`** (D108): `port/trustedControls.policy { artifact: ArtifactSummary }` → `{ submitChannels, controls? }` is asked when a frame ticket is issued, answered within 5 s; its answer replaces the home's `submitChannels` for that view, and a failure or timeout narrows the view to the shell channel. `port/trustedControls.activated { artifactId, control, viewer, viewId, detail? }` follows a trusted Submit or Choose once it committed, best effort and never retried.
- **`drafts.mirror`** receives `{ kind: "draft", artifactId, viewerId, epoch, revision, fields }`, the latest revision only, best effort and never retried (IN-06).
- **The Rust crate** exposes the same ports as async traits.
- **`identity`** (D143 item 2): `port/identity.resolve { artifactId, via, headers }` → `{ ref, name? } | null` is asked when a browser exchanges a link minted without a viewer for a shell session, answered within 5 s. `headers` are the request's, names in lower case, without `cookie` and Mostra's `x-mostra-*` headers; `via` is `local` (the gateway's own address), and from WP-13 `tailnet` or `token`. `{ ref, name? }` is one viewer of kind `host` per `ref`, and the session acts as it; `null` keeps the standalone default (the home's local user). A link minted with a viewer asks nothing. A failure, a timeout, an answer its schema refuses, or a host that names `identity` in `HomeConfig.ports` but isn't connected refuses the exchange with 503 `MOSTRA_HOST_IDENTITY_UNAVAILABLE`.
- **`addressing`** (HO-10, D158 item 6): `port/addressing.externalBase { artifactId, listener, local }` → `{ origin, mode? } | null` is asked within 5 s when Mostra mints a link for the artifact (`listener: "shell"`: publish receipts, `view/url`, `view/default`) and when a shell on the host's face asks for a frame ticket (`listener: "artifact"`). `local` is the loopback origin of the face Mostra opened for it, on a leased port the host forwards its own tunnel to. An answer becomes a face with that exact `Host` and origin, kept in the home so its links work after a restart before the host is back; `mode` overrides the frame-session mode, which is otherwise `cookie` for one host name and `worker` for two. `null`, or another origin, withdraws the face before, whose links stop working at once; a call that fails or a host that is away keeps the face it gave before, else links stay on loopback.
- **`identity`** from WP-13 (D158 item 2): requests through Tailscale Serve ask with `via: "tailnet"` and Serve's `tailscale-user-*` headers, public shares and hosts' external bases with `via: "token"`; with no answer, a tailnet session acts as the tailnet person (kind `tailnet`, by login) and any other as its link's own viewer (kind `token`, `ref` `link:<tokenId>`).
- **Ports arrive with their consumers** (D143 item 1): this release calls `identity`, `submissions`, `drafts`, `trustedControls`, `secrets` and, from WP-13, `addressing` (HO-10); `reviews` and `capture` arrive with WP-20 (HO-11), `pty` with WP-23. Every port uses one path: registered in `mostra/initialize`, listed in `capabilities.ports` when the instance calls it, called only on the registering connection, and remembered per client name through `HomeConfig.ports`.
- **The published schema bundles list the methods** (D143 item 3): `x-mostra-methods` names each method with its `direction`, `mutating`, and `params` and `result` (a reference to a definition, or `{}` for a result whose content is ignored); `x-mostra-notifications` names each notification with its `params`. Removing one, or changing any of these, is a breaking change (HO-07).
- **`secrets`** (D131): `port/secrets.get { artifactId, name }` → `string | null`, asked first for every `secret()`; `null` falls back to the artifact's, then the home's store; a call that fails or takes over 30 s makes `secret()` throw `MOSTRA_SECRET_MISSING`, never falling back. Every value it returns is redacted wherever Mostra keeps or shows text.
- **`WorkerLauncher`** (internal in v1, the seam for v1.x `SandboxPort`) is `{ launch(spec: { version: VersionRef, env, limits }): Promise<WorkerChannel> }` (D124). `VersionRef` names the version by its digest and a locator for its portable bundle (§15), never by a directory path; the local implementation resolves it to the version's directory in the home and forks a child process. `WorkerChannel` carries only serializable messages, so a launcher whose worker is a separate process over a socket, or on another machine, fits without a change. `env` holds no secrets: a worker reads secrets only through the secrets port (`secret()`, D44), never from an inherited environment. WP-08 lands it, with a second fixture launcher that proves the seam. As built (D129): `launch({ artifactId, version: { versionId, outputDigest, locator }, env, limits, sourceDir? })`, where the local locator is `home:versions/<versionId>` and only the local launcher passes `sourceDir`; the channel is newline-delimited JSON-RPC 2.0 (`WORKER_METHODS`, revision `WORKER_CHANNEL_REVISION` in `@mostra/protocol`): `worker/start`, `worker/call` with its streamed `worker/batch`, `worker/cancel`, `worker/ping`, `worker/live.start`, `.stop` and `.refresh`, `worker/stop` from the supervisor, and `server/progress`, `server/log`, `server/secret`, `server/signal`, `server/emit`, `server/state.get`, `server/state.patch` and `server/live.value` from the worker, each validated by the supervisor. `worker-host.mjs` in `@mostra/runtime`'s tests is the second launcher: a process started on its own that takes `{ launch }` over a Unix socket and relays the channel (`MOSTRA_TEST_WORKER_HOST`).
- **`relay`** (D117, D165 item 4) is the port an owner instance registers on its connection to a hosted home, so the home runs the artifact's server code, live producers and authoring on the owner (§18.3).
- **Operator ports** (D116, HO-09) belong to a remote server, not to an instance's hosts: `limits`, `metering`, `accounts`, `abuse`, `policy`, `routing` and `events`, each with a no-op default (§18.6, D165 item 9). WP-30 builds them.

## 8. Results

`results/get`, `mostra results`, `artifact_results` and the submissions port all carry one structure:

```ts
interface Results {
  artifact: { id: string; title: string; description?: string; family?: string; links: Link[] };   // from the version the viewer saw
  submission: { id: string; at: string; epoch: number; previous?: string; policy: SubmissionPolicy; channel: "shell" | "artifact";
                viewer: Viewer; versionId: string; version: number; viewId: string; staleView: boolean; latestVersion?: number;
                draftRevision: string; stateRevision?: string; digest: string;
                delivery: "pending" | "delivered" | "rejected" | "undeliverable"; deliveries: DeliveryStatus[] };
  answers: Record<string, unknown>;         // dotted field IDs nested; labels in `fields`
  fields: { id: string; label?: string; required?: boolean; sensitive?: boolean; scope: "viewer" | "artifact" }[];
  state?: Record<string, unknown>;          // artifact-scoped fields at stateRevision
  choices: { reviewSetId: string; candidateId: string; label?: string }[];
  comments: { threadId: string; status: "open" | "resolved"; messages: { author: Viewer; at: string; text: string }[];
              anchor: { reviewId?: string; selectors?: W3CSelector[]; rect?: Rect; viewport?: Viewport; page?: string;
                        candidateId?: string; terminal?: { rows: [number, number]; cols: [number, number]; t?: number };
                        time?: number; slide?: { index: number; step: number } };
              crop: { path: string; width: number; height: number } }[];
  orphaned: { id: string; label?: string; value: unknown; fromVersion: number }[];   // D42
  actions: { runId: string; action: string; status: string; at: string }[];         // runs started in this view
  signals: { name: string; at: string; payload?: unknown }[];   // the newest 100, within 1 MiB of payloads
  signalsOmitted?: number; signalsCompacted?: true;                // older signals left out; some removed by compaction
  commentsOmitted?: number;                                        // threads that didn't fit (WP-20); each comment's messagesOmitted likewise
}
```

The Markdown rendering follows ROUND-2 §1.1: a header with IDs, then answers by label, the artifact state, choices, comments with crop paths, actions, signals, then "Not carried over"; every section appears, with "(none)" when empty. `digest` is the SHA-256 of the stored snapshot's RFC 8785 form (`canonicalJson`), the snapshot's identity: results don't carry the snapshot's own text, so a host compares digests rather than recomputing one, `delivery` the worst state among `deliveries`, and dotted IDs nest unless a value already sits at a prefix, where the dotted ID stays a key of its own. Sensitive fields appear in results and are redacted from events and logs (D52).

## 9. CLI

The command set is D60 plus `mostra run <bundle>` (runs a portable `bundle` export) and `mostra state get|set|patch`. WP-31 adds `mostra roster get|add|remove <artifact>`, `mostra results --all [--after <cursor>]`, `--until submitted:all|submitted:<N>` on `wait`, and `--respondent <ref,…>` on `share --cloud` (D168 item 10). Sign-in, sign-out and sharing to a remote server join it with WP-29 (`mostra login`, `logout`, `share --cloud`), and pausing with WP-30 (`mostra pause`, `resume`), §18.7 (D165 item 15), and the standalone CLI's telemetry setting with WP-10 (D119); both are additive. `mostra add <package…> [--artifact <path|id>]` is the client of `deps/add` (D95), defaulting to the artifact in the current directory; `MOSTRA_DEP_MISSING` carries that exact command. Rules (AX-01):
- `--json` on every command, NDJSON for streaming commands;
- `--home`, `--cwd`, `--timeout`;
- no prompts when not on a TTY or in JSON mode;
- logs on stderr.

Exit codes:

| Code | Meaning |
|---|---|
| 0 | Success, or `verify` passed |
| 1 | Artifact failure (verify failed, publish refused) |
| 2 | Usage error |
| 3 | Environment error (no runtime, browser or socket; unsupported platform) |
| 4 | Timeout |
| 5 | `wait` timed out with `still_waiting` (not an error; the status is in the JSON) |
| 6 | Conflict (`once` already submitted, compare-and-set mismatch) |

Every command is a thin client of §6. The CLI starts the home's daemon when needed, and prints the attach target in `--json` output.

What WP-10 fixed (D140 items 13, 16, 17):
- **The envelope.** With `--json`, stdout carries exactly one JSON value, also for usage errors (`--json` is read before anything is parsed) and unexpected exceptions (`MOSTRA_HOST_INTERNAL_ERROR`, exit 3): `{ "ok": true, "result": …, "instance": { home, socket, pid, mode, version, started }, "warnings": [Diagnostic] }` or `{ "ok": false, "error": Diagnostic, "instance"?, "warnings" }`. `instance` is the attach target, absent for commands that reach none (`docs`, `telemetry`, `--version`, `--help`). `ok` means the command produced its result: a failing verdict is `ok: true` with exit 1, `still_waiting` `ok: true` with exit 5, a refused publish `ok: false` with exit 1. `warnings` carries `mostra/initialize`'s warnings and anything else an agent should see; each is also logged on stderr. MCP tools return raw results (WP-15); the envelope is the CLI's alone.
- **Streams** are NDJSON: one envelope per line, progress as `{ "ok": true, "event": … }` (`instance` on the first line only), and the last line the command's `result` or `error`.
- **One exit-code table** keyed by diagnostic code (`EXIT` and `exitCodeFor` in `@mostra/cli`): each area has a code (`CLI` 2; `HOST`, `HOME`, `ENV`, `PLATFORM` and `SHARE` 3; the others 1), and a few codes differ from their area: `MOSTRA_HOST_TIMEOUT` 4 (`--timeout`, the request limit; `wait --timeout` is the wait's own length and ends with 5; `host` and `dev` run until Ctrl-C or their connection ends, and refuse `--timeout` with `MOSTRA_CLI_USAGE`), the conflicts (`MOSTRA_SUBMIT_ALREADY`, `MOSTRA_SUBMIT_REVISION_MOVED`, `MOSTRA_FIELD_CONFLICT`, `MOSTRA_FIELD_MUTATION_ID_REUSED`, `MOSTRA_HOST_REQUEST_ID_REUSED`) 6, `MOSTRA_HOST_INVALID_PARAMS` 2, `MOSTRA_HOME_INTEGRITY` 1. A test maps every catalog code.
- **Help** is generated from the command definitions: a summary, usage, arguments, flags, the global flags, `Output:` (the result type and its `mostra docs` topic), exit codes and one example. `mostra <command> --help --json` prints the definition itself (arguments, flags with types and defaults, exit codes); `docs/reference/cli.md` is the same text, checked in CI.
- **`mostra docs [topic]`** prints the bundled reference by stable slug: `cli`, `telemetry`, each diagnostic code (`mostra docs MOSTRA_DEP_MISSING`), and the Agent Skill as `guide`, `guide/<reference>`, `guide/<asset>` and `guide/examples/<name>` (D162; WP-18 retired the Skill's copied stylesheet, D181 item 2); without a topic the index; an unknown topic is `MOSTRA_CLI_USAGE` with the nearest topics; `--json` gives `{ topic, markdown, url }`.
- **The command set** is D60's without the commands later packages add with their packages (`review export`, `export`, `mcp`, `plugin`, `term`, `run`, D140 item 13), plus `state get|set|patch`, `daemon restart|uninstall` and `telemetry on|off|status`. WP-13 added `share <artifact> --tailnet | --public [--via cloudflare|funnel] [--ttl <d>] [--scope …] [--viewer <ref>]`, `share stop <shareId|artifact>` and `share list [artifact] [--all]`, clients of `share/*`; `--public` is a Cloudflare quick tunnel unless `--via funnel`, since a Funnel URL names the device and the tailnet (D158 item 4). WP-16 added `plugin validate|add|list|remove`, items in `mostra add`, `export --as <exporter>` for plugins' exporters, and plugins' own commands, which the runner tries when a command line names none of Mostra's (§14, D172). An unknown command is `MOSTRA_CLI_UNKNOWN_COMMAND`, listing the commands; every `mostra …` a diagnostic's hint or fix names parses under the definitions (a test).
- **Notes** (MT-09, D190 item 18): a command may carry `notes`, what an agent needs to know before it runs it, printed in its help under "Before you run it:" and in `--help --json`.
- **No prompt** but telemetry's question (D140 item 11), and only on terminals.
- **Telemetry** (D119, D140 items 1 to 11) lives in `@mostra/cli` alone; `docs/reference/telemetry.md` publishes its events.

As built (MT-08, D189 items 2 and 10): `mostra login <server> --authoring` lets chat apps build pages on this machine (`full`), and `--default` asks the approver to make it the account's machine for chat apps; neither goes with `--key-file`. `mostra run <bundle> --into-existing` (`artifact/import { intoExisting: true }`) adds a bundle's version to an artifact this home already has; without it that is `MOSTRA_ARTIFACT_EXISTS`.

## 10. Terminal frames and dumps

The frame model is in [rounds/ROUND-3.md §5.2](rounds/ROUND-3.md#52-frame-model) (D65), as Zod schemas in `@mostra/protocol` that the Rust crate shares.

`mostra term dump <source> --format text|cells|ansi [--at <time|marker|step>] [--cols N --rows N]` accepts:
- `.cast` files;
- frame JSON;
- a live session (`--session <artifact>:<name>`);
- a URL to a `<Terminal>` inside a published version.

The `text` format is exact cells with wide tails omitted, followed by a lint section listing misaligned box borders, cells beyond `cols` and width-table disagreements.

## 11. Build and render mode (internal)

`RenderMode` is in [rounds/ROUND-3.md §7](rounds/ROUND-3.md#7-render-mode-contract-rd1). The builder entry is `build({ source, lockfile, base, mode, out }) → { client, server?, registry: { fields, actions (with dryRun flags), liveSources, pages, terminals, demos }, diagnostics }`. The registry feeds `verify`, the shell and `results`. WP-03's builder writes `registry.json` with `schemaVersion`, `entry`, `actions` (`{ id, module, export, dryRun }`), `liveSources`, `pages` (`{ path, file }`), `terminals` and `demos`; WP-07 adds `fields` (D109): `{ open, openReasons, entries }`, the field IDs the version's code can use (each with its `hook`, a literal `id` or a `template` of literal parts around each `${…}` hole, its `location`, and the literal `scope`, `label`, `required` and `sensitive` it was given), found statically; an `open` version covers every ID, and `openReasons` say why. The generated `index.html` carries `<meta name="mostra-version">` (D115). The builder runs in a child process per build (`builder/build` over IPC), so the supervisor never loads the bundler (RT-02).

## 12. MCP server

`mostra mcp` runs over stdio, or over Streamable HTTP with `--http`, applying the full hygiene checklist (HY-01 item 13). It is stateless: every tool takes explicit handles (D61). Its tool handlers are independent of the transport, so the remote MCP server (D116, MC-04, WP-30) serves the same tools over Streamable HTTP with OAuth, and MCP Apps in cloud chat hosts persist through it; its authorization, revisions and ports are §18.8 (D165 item 10).

| Tool | Arguments | Returns |
|---|---|---|
| `artifact_create` | `dir`, `template?`, `title?` | `artifactId`, `dir`, files written |
| `artifact_write` | `dir`, `files: [{ path, content }]`, `deletes?` | written paths |
| `artifact_patch` | `dir`, `path`, `edits: [{ old, new }]` or a unified `diff` | patched paths, or rejected hunks |
| `artifact_verify` | `dir`, `screenshots?: "on-failure" \| "always" \| "never"` | verdict (§13), plus images for failing viewports |
| `artifact_publish` | `dir`, `force?` | `PublishReceipt` |
| `artifact_open` | `artifact`, `version?` | MCP App resource (`ui://mostra/view/<versionId>`) plus the URL fallback |
| `artifact_wait` | `artifact`, `until`, `after?`, `timeoutSeconds` (≤ 50) | satisfied event or `still_waiting` with cursor |
| `artifact_results` | `artifact`, `submission?`, `format?` | Results (§8) |
| `artifact_list` | `filter?` | summaries |
| `live_push` | `artifact`, `key`, `value`, `mode?` | revision |
| `docs_search` | `query` | snippets with doc URIs |

What WP-15 fixed (D164):
- **The package.** `@mostra/mcp` holds the tools, resources and instructions over three ports (the instance, the workspace of artifacts' files, the bundled reference) and a hygiene-guarded HTTP endpoint; `mostra mcp` serves it. It knows no transport, so WP-30 serves the same factory.
- **Thirteen tools**, the eleven above plus `state_get` (`artifact`, `ids?` → `{ revision, fields }`) and `state_patch` (`artifact`, `ops: [{ id, value } | { id, delete: true }]`, `baseRevision?`, `mutationId?` → `{ revision, applied, conflicts }`), as `state/get` and `state/patch` with `as: "agent"`. `artifact` is an artifact ID or a directory; a relative directory is inside the workspace (`mostra mcp --workspace`, `MOSTRA_MCP_WORKSPACE`, default `~/mostra-artifacts`), never the server's working directory. `artifact_create`'s `dir` is optional: without it the artifact gets a new workspace folder named after its title. `artifact_write`'s files take `encoding?: "utf8" | "base64"`. `artifact_patch` takes `edits` with `path`, or a unified `diff` of one or more files (`path?` overriding a single file's headers), all or nothing, refusing with `MOSTRA_ARTIFACT_PATCH_REJECTED` and every edit or hunk that didn't apply (`not-found`, `ambiguous`, `missing`, `exists`, `context`, `binary`, `malformed`). A path outside the artifact, or through a link out of it, is `MOSTRA_ARTIFACT_PATH_INVALID`. `artifact_open` returns the default link (`view/default`), or a new one (`view/url`) when given `version`, `viewer`, `scopes` or `ttl`; `open: true` also opens it in a browser on this computer through a launch ticket (`view/launch`). `artifact_wait`'s `timeoutSeconds` defaults to 50. `artifact_results` returns Markdown unless `format: "json"`. `docs_search` takes `query` or `topic` (a topic read whole).
- **Results** are the protocol's own (JSON text, Markdown, the verdict with an image for each screenshot marked `returned`); a failure is an `isError` result whose text is `{ "error": <diagnostic> }`. Input schemas are the `mcp-tools` wire bundle, snapshot-checked like the protocol's (D32).
- **`mostra mcp`** runs over stdio; `--http` serves Streamable HTTP at `/mcp` on `127.0.0.1` (`--port`, the system's choice by default; `--bind`, `--url-host`), requiring `Authorization: Bearer <token>` (`MOSTRA_MCP_TOKEN`, at least 26 characters of at least 8 different ones, or a token made for the run and printed once on stderr, never on stdout, whose `--json` `listening` event carries the URL alone; the scheme is read without regard to case) behind `checkRequest`'s `rpc` intent and a guessing limit (D164 item 3). `--embedded` marks a server a host or harness plugin starts, which sends no telemetry (D148, D164 item 4). Its session with the home's daemon opens on the first call, reopens after the daemon restarts and closes after five idle minutes.
- **Installed from npm** (D164 item 7), `mostra mcp` doesn't move into its pinned bundle first, as other commands do (§16): it answers its client at once and installs the bundle in the background, and a call that needs the instance waits for that install up to 45 s, then answers `MOSTRA_ENV_RUNTIME_INSTALLING` with how far it is; the daemon it starts runs on the bundle's own Node.js.

What MT-09 changed (D190 items 2, 3): `artifact_open` with `viewer` mints the person's link through `roster/add`, so they are an expected respondent, and its result's `structuredContent.mostra` carries `personal: true`, `person: { ref, name? }` and `preview` (the artifact's default link, absent for a link that names a version); its text says whose link it is and, for a loopback link, that it opens only on this computer. The loader shows such a link as a card (whose link, the link to copy, "Show the page here" through `preview`), never opening the person's link. `wait` with `submitted:all` on an artifact with no roster, and none before, is refused with `MOSTRA_TEAM_ROSTER_EMPTY`. `roster/add` keeps a respondent's link only while it lives at least as long from now as `ttl` asks (a minute's slack), and without `ttl` only one that never expires. `instance/status` gains `idleExits` (a daemon's: whether it exits after 30 idle minutes, with no `--always-on` and no login service); `@mostra/protocol` exports `isLoopbackHost` and `isLoopbackUrl`.

App-only tools (`visibility: ["app"]`) back the MCP App transport: `app_fields`, `app_submit`, `app_signal`, `app_call`, `app_run`, `app_run_status` and `app_events`. Resources: `mostra://docs/{topic}` and `mostra://artifacts/{id}/report`.

Exported MCP Apps:
- map the token variables to the host-context variables (VERIFIED_FACTS, MCP Apps);
- declare CSP domains;
- degrade explicitly where server features are unreachable (MC-03).

What WP-17 fixed (D175):
- **How a host shows a page** (item 1). MCP Apps names a tool's UI on its definition, so `artifact_open` carries `_meta.ui.resourceUri: "ui://mostra/app"` (and the flat `_meta["ui/resourceUri"]`, which hosts read before the nested key): the **loader**, one document with inline script only. `artifact_open`'s result keeps the link in `content` and adds `structuredContent`: the link's own fields and `mostra: { artifactId, versionId, version, url, personal? }`, the version being the one the link opens (the artifact's `latestVersion`, else its newest), and `personal: true` for a link minted with `viewer`; without the version's facts (an `artifact/get` that fails) it answers the link alone. After the link's facts, which stay the first block, `content` says where the page shows (`OPEN_WORDS`): in this chat for a client that said it shows MCP Apps, that chat apps which show pages show it for one that didn't say, and nothing for a `personal` link or a client without MCP Apps (M79). The loader runs the MCP Apps handshake (`ui/initialize`, `ui/notifications/initialized`), waits for `ui/notifications/tool-result`, reads `ui://mostra/view/<versionId>` through the host's `resources/read`, and runs that page in its own document, leaving it the host connection as `window.__mostraMcpApp` (`MCP_APP_HANDOFF`), whose `claim()` hands over the messages that arrived meanwhile (the loader's own requests use string IDs, `mostra-loader-<n>`). It needs only the host's `serverResources`: without `serverTools` the page still runs, and says its answers stay in this browser. A `personal` link isn't opened, since inline it would act as that person: the loader says the link is made for one person. Where it can't (no tool result within 30 s, a cancelled call, a host without `serverResources`, a refused read) it says so and offers the full page through `ui/open-link`. Host context changes that arrive before the page claims the connection are kept for it.
- **The resources:** `ui://mostra/app` (the loader, of this release) and the template `ui://mostra/view/{versionId}`, read through `app/page` (§6), MIME type `text/html;profile=mcp-app`, its `_meta.ui` on the read content; the loader's (`prefersBorder: true`) on its listing and its content alike. A host frames the loader under the loader's own policy, so through `artifact_open` a page loads nothing from outside: the origins a version's page declares apply where a host shows `ui://mostra/view/<versionId>` itself.
- **The app-only tools** (item 5), each `_meta.ui.visibility: ["app"]`, inputs in the `mcp-tools` bundle: `app_open { artifactId, url, version? }` (the link's secret, read from `url`'s fragment, opens the view: `app/open`), and one tool per browser-protocol route over `app/request`, each `{ artifactId, session, revision?, … }`: `app_fields`, `app_submit`, `app_signal`, `app_live`, `app_respondents`, `app_run` and `app_run_status` (`runs/attach`) with `body`; `app_call` with `fnId` and `body`; `app_run_cancel` with `runId` and `body`; `app_events` with `view`, `cursor?` and `wait?` (0 to 25 s). Each answers `app/request`'s `{ status, body?, lines? }` as `structuredContent` and as JSON text.
- **Who gets them** (item 5). A client whose capabilities are known (a stdio session, a 2025-era session once initialized) and name no `io.modelcontextprotocol/ui` with `text/html;profile=mcp-app` gets no app-only tools and no `_meta.ui` on `artifact_open`; one whose capabilities aren't known (a stateless request of the 2025 revisions) gets them, for its host to keep from its model. A `2026-07-28` request is judged by the capabilities its own envelope names, in `tools/list` and in every call: a page's tool called by a client that says it shows no MCP Apps answers `MOSTRA_HOST_METHOD_UNKNOWN`. Leaving the parts out sends no `notifications/tools/list_changed`. `McpServerOptions.apps: false` leaves every MCP Apps part out (§18.8).
- **The page** (item 6). An `mcp-app` build (`<meta name="mostra-target" content="mcp-app">`) starts inline: the host's `styles.variables` are set on the document and Mostra's tokens read them (the exporter's `#mostra-host-tokens` table, `HOST_TOKENS` in `@mostra/themes`), `styles.css.fonts` load, and `theme` sets `data-appearance`; the view opens with `app_open` at the version the result named; the browser protocol runs over the app-only tools (`McpAppTransport`, where `app_events` long-polls in place of the stream); routing is in memory (D111); the page reports its height (`ui/notifications/size-changed`; a page sized by the viewport is reported once, not again as the frame grows to it) and saves before it answers `ui/resource-teardown`. Each artifact keeps its journal, its lock and its local keys under its own names (`mostra:<artifactId>`, `mostra-journal:<artifactId>`, `mostra.app.<artifactId>.`), since a host gives every page one origin. The page's own `data:` files are fetched from memory (the exporter's bootstrap, §15). Below the page the runtime renders a bar: the save state, what blocks a submit, Submit and a review set's Choose through the artifact channel where the view allows it, Choose only where the view's `controls` offer it (never a trusted control), a refused Submit's own message, and "Open the full page".
- **What degrades** (item 7, MC-03), each with its message in the bar: presence (`usePresence` answers `unavailable`); the shell's review overlay, for a page with `data-review-id` surfaces; Submit and Choose where the view takes only the shell's channel; a version newer than the page's; frames whose origin the host didn't grant (`hostCapabilities.sandbox.csp.frameDomains`), judged from the page's own frames as well as from `securitypolicyviolation`, since Firefox reports a frame's violation to the document holding the policy; any other origin the host's policy blocks, named; a call's streamed batches, which arrive with its end; a call past 45 s; a link made for one person; and a host without the app-only tools, where answers stay in this browser, in the artifact's own keys, through a reopening.
- **`artifact_verify` within a call's time** (item 10, #157). A call waits at most 45 s (`VERIFY_ANSWER_MS`) for the verdict and otherwise answers `{ status: "running", stage?, elapsedSeconds }` (not an error); the same call again (instance, directory and `screenshots`) joins the run under way and waits again, its stages arriving as the call's progress, so verify never runs twice for one ask. A run that ends while no call waits keeps its verdict for the next such call for 10 minutes (`VERIFY_KEPT_MS`), and only for the source it started on: `artifact_write` and `artifact_patch` forget the directory's runs, the workspace's `fingerprint(dir)` (paths, sizes and times, `McpWorkspace.fingerprint`) must match the one taken at the start, and a run older than 30 minutes (`VERIFY_RUN_MAX_MS`) is left. Runs are kept by the server's process, keyed by `McpServerOptions.scope` (the remote server's: its hosted home), so a request over Streamable HTTP finds the run another request started.

## 13. Diagnostics and the verify verdict

```ts
interface Diagnostic {
  code: `MOSTRA_${Area}_${string}`;   // codes are semver surface (AX-03)
  // Area: MANIFEST BUILD TYPE LINT DEP KIT FIELD ACTION LIVE RUNTIME CONSOLE NETWORK A11Y VISUAL SMOKE REGRESSION
  //       TERM PUBLISH SUBMIT HOST HOME HYGIENE SECRET SHARE VERIFY TARGET ENV PLATFORM ARTIFACT (D92) CLI (D140)
  //       REMOTE (D165) PLUGIN PACK LICENSE (D172) REVIEW (WP-20) DEMO (D185)
  // (ROUND-3 §9's list, extended additively here; this list is the authority)
  severity: "error" | "warning" | "hint";  // error only for definite failures; smoke observations are warnings (D72)
  message: string;                     // what is wrong
  hint?: string;                       // what to do (one imperative sentence)
  fix?: { kind: "replace" | "insert" | "delete" | "command"; file?: string; range?: [number, number, number, number]; text?: string; command?: string };
  location?: { file: string; line: number; column: number } | { viewport: string; selector?: string };
  phase: "manifest" | "compile" | "lint" | "runtime" | "console" | "network" | "a11y" | "visual" | "smoke" | "regression" | "contract" | "publish" | "host" | "hygiene" | "platform";
  docs: string;                        // `${docsBase}/errors/${code}` (D37)
  count?: number;                      // deduplicated repeats
}
interface VerifyVerdict {
  status: "pass" | "fail";
  artifact: { id?: string; path: string; sourceDigest: string; envDigest: string };
  diagnostics: Diagnostic[];
  screenshots: { viewport: string; path: string; tokensEstimate: { claude: number; gpt: number; gemini: number }; returned: boolean }[];
  aria: { viewport: string; path: string; summary: string }[];
  smoke: { interactions: number; skippedActions: string[]; stateChanges: number; settleTimeouts?: number };   // settleTimeouts: MT-09
  regressions: { against?: string; aria?: string; pixels?: { viewport: string; ratio: number }[]; contracts?: string[] };
  timingsMs: Record<string, number>;
}
```

Images are returned only when `status` is `fail` or on request, at DPR 1 (AX-05).

What WP-28 reserved (D165), for WP-29 and WP-30 to add with their pages: the area `REMOTE` with `MOSTRA_REMOTE_CONFIG_INVALID`, `_LOGIN_FAILED`, `_UNREACHABLE`, `_OWNER_OFFLINE`, `_QUEUE_FULL`, `_NO_INSTANCE`, `_NOT_OWNER_INSTANCE`, `_SIGN_IN_REQUIRED`, `_RATE_LIMITED`, `_LIMIT_REACHED`, `_OPERATOR_UNAVAILABLE` and `_PAUSED_BY_OPERATOR`; and `MOSTRA_SUBMIT_PAUSED`, `MOSTRA_ACTION_PAUSED` and `MOSTRA_HOME_NETWORK_FILESYSTEM` (INTERFACES §18, FAILURE_MODEL §11). `MOSTRA_REMOTE_NOT_OWNER_INSTANCE` names the owning instance (its `RemoteLink.name`). A package may rename one before it ships, recording it here.

What MT-09 added (D190): `Diagnostic.limit` (`{ name, unit: "bytes" | "count", limit, used, requested }`, additive), the numbers of a limit's refusal; `MOSTRA_TEAM_ROSTER_EMPTY`, `MOSTRA_SHARE_LINKS_LOCAL`, `MOSTRA_REMOTE_STATE_ELSEWHERE`, `MOSTRA_REMOTE_STATE_NOT_CARRIED`, `MOSTRA_SUBMIT_ONCE_SHARED` (a warning in the `warnings` of `roster/add`, `view/url`, `share/start` and `artifact/publish`) and `MOSTRA_SUBMIT_ONCE_UNSCOPED` (a hint of verify's manifest stage). Its third part (an operator's requests): `VerifyVerdict.smoke.settleTimeouts` (additive), how many of the smoke test's interactions ended at the settle wait's limit rather than with the page still, and `MOSTRA_SMOKE_SLOW_SETTLE`, a hint when every interaction did, naming what held the page (it kept changing, a request of its own stayed open, named by its path or, on another origin, its host alone, or server work stayed pending); a wait the smoke test's own deadline cut short counts for nothing.

What WP-10 added (D140): the area `CLI` with `MOSTRA_CLI_USAGE` and `MOSTRA_CLI_UNKNOWN_COMMAND` (exit 2), `MOSTRA_ARTIFACT_VERSION_COLLECTED` (a version gc collected), `MOSTRA_ENV_RUNTIME_MISSING` (the CLI can't find `mostra-runtime`) and `MOSTRA_HOME_NOT_ALWAYS_ON` (a warning of `mostra doctor`, LL-05).

What WP-09 fixed (D138):
- **`artifact/verify`** runs the pipeline of ARCHITECTURE §12 on a source and returns one verdict; it never publishes and never touches the home's drafts, state, events or deliveries. `screenshots` sets each screenshot's `returned` (`on-failure` by default): screenshots are always taken and written, and `returned` says whether a client should hand the image to its model (the CLI and MCP server act on it, WP-10 and WP-15). With `progressToken`, a client that accepts `artifact/progress` in `mostra/initialize` receives `{ progressToken, stage, fraction? }` as each stage starts (`prepare`, `compile`, `boot`, `render`, `smoke`, `regression`). A verdict replaces the one cached for the same digests; publish reuses it (D41).
- **The verdict, additively:** `artifact.versionId` (with `artifact.id`, when the artifact's identity is known: a manifest `id` or a binding); each screenshot's `width` and `height` in CSS pixels, which at DPR 1 are its pixels; `tokensEstimate` per VERIFIED_FACTS (WP-09). `status` is `fail` exactly when an error exists. Diagnostics are sorted errors first, and identical ones are folded with a `count`. `timingsMs` names the stages that ran (`build`, `typecheck`, `lint`, `boot`, `render`, `smoke`, `regression`) and `total`; a stage that didn't run is absent. Screenshots, ARIA snapshots and pixel diffs are files in `cache/verify/<key>/` (DATA_MODEL §1), ARIA text redacted.
- **The codes** (catalog in `@mostra/protocol`, pages in `docs/reference/errors/`): `VERIFY` (`ACTION_SKIPPED`, `SKIP_CONSEQUENCE`, `TIMEOUT`, `CRASHED`, `NO_BASELINE`, `BASELINE_MISSING`, `LIVE_FAILED`, `SECRET_MISSING`), `TYPE` (`ERROR`, `UNTYPED_PACKAGE`), `FIELD` (`DUPLICATE_ID`, `ID_UNSTABLE`, `SHARED`, `UNBOUND`), `RUNTIME` (`PAGE_ERROR`, `BLANK`, `NOT_READY`), `CONSOLE` (`ERROR`, `WARNING`), `NETWORK` (`REQUEST_FAILED`, `EXTERNAL_FAILED`), `A11Y` (`SERIOUS`, `MINOR`), `SMOKE` (`NO_EFFECT`, `BUDGET`), `REGRESSION` (`ARIA`, `PIXELS`, `FIELD_REMOVED`, `ACTION_REMOVED`, `LIVE_REMOVED`, `PAGE_REMOVED`), `PUBLISH_VERIFY_FAILED` and `ENV_BROWSER_MISSING`, each at the severity D138 item 3 gives it.
- **In the page:** a page served for verify carries `<meta name="mostra-target" content="verify">`, added by the sandbox's gateway as it serves `index.html` (D138 item 1). The client runtime then installs `globalThis.__mostraVerify` (`VERIFY_PROBE`), whose `fields()` lists every field mounted with its hook, scope, initial value's type, mount count and conflicts (`ProbedField`), for AU-05; nothing else changes. A call of a server function that didn't opt into `dryRun()` answers 409 `MOSTRA_VERIFY_ACTION_SKIPPED` before a run is recorded, so `run()` and server references reject with a `MostraError` carrying that code.
- **The runner's channel** (internal): the supervisor starts `@mostra/verify`'s `mostra-verify` through the process manager and speaks `VERIFY_RUNNER_METHODS` (`verify/render`, `verify/compare`, with `RenderRequest`, `RenderResult`, `CompareRequest` and `CompareResult` in `@mostra/protocol`) over Node IPC.

## 14. Extension contracts and the plugin manifest

The shapes are [rounds/ROUND-3.md §6](rounds/ROUND-3.md#6-extensions-ex1-to-ex3) (D65), as WP-16 built them (D172).

**The contracts** (D172 items 1 and 2). Six packages, each with no dependency and its own version outside the release's fixed group. Each exports its `define*` (a checked definition, stamped `contract: { name, version }`), its `is*`, `stampCompatible`, `VERSION`, and its types; `@mostra/protocol/plugin`'s `PLUGIN_CONTRACTS` lists, per contract, its package, the versions this release implements, where it runs and which scopes it allows, and `stampServed(stamp, contract, implemented?)` applies the stamp rule to them: the same contract and line (its major, and at 0.x its minor), whatever the patch, since the manifest's range says which version a plugin needs.

| Package | Definition | Runs | Scopes |
|---|---|---|---|
| `@mostra/contract-exporter` | `defineExporter({ id, title?, description?, output: { mediaType, layout: "file" \| "directory", extension? }, options?: JsonSchema, export({ version: { artifactId, versionId, number, title, description?, manifest, registry, server, publishedAt }, files, options }, context) → { files: { path, content: string \| Uint8Array }[], entry?, findings? } })`; `options` are checked against its schema before it runs, and a `file` exporter returns exactly one file, written at `out` | a plugin child | artifact, home |
| `@mostra/contract-cli-command` | `defineCliCommand({ path: string[] (1 to 4 words), summary, args?, flags?, example?, run({ args, flags, cwd, json }, context) → { result, human?, exit? } })`; `context.call(method, params)` reaches the host protocol | the CLI's process | artifact, home |
| `@mostra/contract-connector` | `defineConnector({ id, config: JsonSchema, read({ config }, context) → { value, revision? }, subscribe?, write? })`; `liveSource(connector, config, options)` makes a `defineLive` source | the worker | artifact |
| `@mostra/contract-verify-check` | `defineVerifyCheck({ id, stage?: "source" \| "build", files?: globs, run({ source, build?, manifest }, context) → { findings } })` | `verify` | artifact |
| `@mostra/contract-embed-engine` | `defineEmbedEngine({ id, sources: string[], capabilities?, mount({ element, source, size, options }, context) → { resize?({ size }), snapshot?(request), seek?({ time }), dispose() } })` | the page | artifact |
| `@mostra/contract-anchor-provider` | `defineAnchorProvider({ id, kind, matches?({ target, point?, selection? }, context) → boolean, serialize({ target, point?, selection? }, context) → { anchor, label? } \| undefined, resolve({ anchor, root }, context) → { element?, rect?, label? } })` | the shell's overlay | artifact |

As built (WP-20, D183 item 6): the page runs anchor providers. The built-in ones (a kit chart's series and datum, a slide and its step, a timeline's time) and those a page registers with `registerAnchorProvider` from `@mostra/react` (a `defineAnchorProvider` result, or an object of its shape) come first; every page of an artifact registers the anchor providers its plugins contribute (`contributes.anchorProviders`, each entry's `export`, default `default`) before it mounts, from the build's layout, so the version's lockfile names them.

A finding (`Finding`) is `{ code (upper-case letters, digits and _), severity: "error" | "warning" | "hint", message, hint?, location? }`, in the contribution's own codes. Every context carries `signal` (a `Cancellation`), `log(message)` and `mostraVersion`.

**The manifest** is the `"mostra"` key of the plugin's `package.json`, revision `PLUGIN_MANIFEST_REVISION` (`2026-11-14`), schema `@mostra/protocol/schemas/plugin-manifest.schema.json`, checked by `checkPluginManifest` (D172 item 3):

```jsonc
{
  "name": "dev.acme/pdf",                        // <reverse-DNS namespace>/<name>
  "title": "PDF export",
  "description": "Prints a version to PDF.",
  "contracts": { "exporter": "^0.1.0" },        // a semver range per contract
  "contributes": {
    "exporters": [{ "id": "pdf", "entry": "./dist/exporter.js", "export": "default" }],
    "cliCommands": [{ "command": "pdf preview", "entry": "./dist/preview.js" }],
    "packs": [{ "item": "./registry/report.json" }]
  },
  "effects": ["filesystem"],                     // declared, never enforced
  "license": "MIT",                              // SPDX expression
  "bundledLicenses": [{ "package": "engine", "license": "LicenseRef-Engine", "class": "source-available",
                        "summary": "Free for individuals.", "url": "https://example.com/license" }],
  "skills": ["./skills/pdf/SKILL.md"],
  "examples": [{ "id": "report", "path": "./examples/report", "baselines": "./baselines/report" }],
  "platforms": ["darwin", "linux", "win32"]
}
```

**The methods** (host protocol, revision `2026-10-10`, additive):

```text
plugin/validate  { path, acceptLicenses? }                         → { valid, plugin?: PluginSummary, diagnostics }
plugin/add       { artifact?: SourceRef, home?: true, packages, acceptLicenses?, requestId? }
                                                                   → { plugins: PluginSummary[], added, licenses: LicenseDisclosure[], lockDigest }
plugin/list      { artifact? | home? }                             → { plugins, licenses }
plugin/remove    { artifact? | home?, packages, requestId? }       → { removed, plugins, lockDigest }
plugin/export    { artifact: ArtifactRef, version?, exporter, out, options? }
                                                                   → { files, entry?, versionId, exporter: { id, package }, findings: PluginFinding[] }
plugin/commands  { artifact?: SourceRef }                          → { commands: { command, package, version, scope, file, export }[] }
pack/kit         { artifact?: SourceRef }                          → { base: "base" | "radix", items: string[] }   (WP-18: the kit's items by name, D181 item 13)
pack/add         { artifact: SourceRef, specs, overwrite?, acceptLicenses?, environment?, requestId? }
deps/add         { artifact, packages, acceptLicenses?, requestId? }   (WP-16 adds acceptLicenses, for an artifact with plugins)
                                                                   → { items, files: { path, action: "created" | "updated" | "overwritten" | "unchanged" }[],
                                                                       packages: AddedPackage[], licenses, lockDigest?, notes: Diagnostic[] }
```

Exactly one of `artifact` and `home` names a scope (`MOSTRA_PLUGIN_SCOPE_INVALID`). `PluginSummary` is `{ package, version, name, title?, description?, scope, contracts, contributions: { contract, id }[], packs, effects, license, platforms?, status: "ok" | "error", diagnostics }`. `plugin/validate` reads a package's licenses before it loads any entry: one that needs an acknowledgment `acceptLicenses` doesn't give is a `MOSTRA_LICENSE_UNACCEPTED` diagnostic, `valid: false`, and the entries aren't loaded. `pack/add`'s `environment` is the caller's variables for reading the items (`packVariables(componentsJson)` names them: those the artifact's `components.json` uses in a registry's `params` and `headers`, `GH_TOKEN`, `GITHUB_TOKEN`, `REGISTRY_URL` and the proxies), over the instance's; it isn't part of the request a `requestId` records. An item's `source` names where it was read without the query. `LicenseDisclosure` is `{ id, class: LicenseClass, packages: { name, version?, license, item? }[], acknowledgment: "not-needed" | "accepted" | "host" | "missing", acceptedAt?, summary?, url? }`, `acceptedAt` only for an acknowledgment this call made (the lockfile keeps no time, D172 item 6; the supervisor logs `plugins.license_accepted`). `HomeConfig.licenses` is `LicensePolicy` `{ accept: string[] }` (`"*"` for every license, D172 item 9).

**The CLI** (D172 items 4, 10, 11): `mostra plugin validate [dir] [--accept-license <id>…]`, `mostra plugin add <package…> [--artifact <path|id> | --global] [--accept-license <id>…]`, `mostra plugin list [--artifact | --global]`, `mostra plugin remove <package…> [--artifact | --global]`; `mostra add <package|item…> [--artifact] [--overwrite] [--accept-license <id>…]`, where an item is a URL, a local `.json`, `owner/repo/item[#ref]`, `@namespace/item` (a namespace the artifact's `components.json` registers) or `plugin:<package>/<item>`; `mostra export <artifact> --as <exporter> --out <path> [--option name=value…]` (a value is read as JSON when it parses); `mostra add` of npm packages alone takes `--accept-license` too, for an artifact whose plugins they change; and any plugin command as `mostra <its words>`.

**Diagnostics:** the areas `PLUGIN` (`MANIFEST_INVALID`, `MANIFEST_WARNING`, `NOT_A_PLUGIN`, `CONTRACT_UNSUPPORTED`, `CONFLICT`, `ENTRY_INVALID`, `SCOPE_INVALID`, `NOT_INSTALLED`, `PLATFORM_UNSUPPORTED`, `EXPORTER_UNKNOWN`, `FAILED`, `OPTIONS_INVALID`, and `SHADOWED`, a warning), `PACK` (`ADDRESS_INVALID`, `ITEM_NOT_FOUND`, `ITEM_INVALID`, `FETCH_FAILED`, `OFFLINE`, `TARGET_INVALID`, `FILE_EXISTS`, `CSS_UNIMPORTED`, `NOT_APPLIED`) and `LICENSE` (`UNACCEPTED`, `UNDECLARED`, `MISMATCH`, `ACCEPT_INVALID`), each exiting 1 but `MOSTRA_LICENSE_ACCEPT_INVALID` (2).

**Packs** are shadcn registry items (`registry-item.json`), with an optional `mostra` block (`base`, `variants`, `fields`, `baselines`, `license`, `licenseClass`) that shadcn ignores; `RegistryItemSchema` and `parsePackAddress` are in `@mostra/protocol/plugin`. Where their files land and how their CSS joins the artifact is D172 item 10.

## 15. Export formats

- **`static` and `html`.** Hash routing, the runtime's static transport, and no credentials or secrets. As D185 decides them (items 7 and 8, WP-24): the page's code inline, re-bundled into one module, so both open from disk; `static` keeps the other files beside it and its demos twice (as built under `_mostra/demos/<name>/`, made relative under `demos/<name>/`), `html` holds everything in one file and the demos it can re-bundle; `--base`, `--strict`, an export report and no server code.
- **`bundle`.** A directory or `.tar.zst` with `mostra-bundle.json`, which records schema version, artifact metadata, `versionId`, digests, the lockfile, and the client and server builds. `mostra run <bundle> [--home]` imports it into a home as a version of the same artifact ID, so a share can push versions between homes (RM-01, WP-29). As built (WP-29, D166): a bundle is `mostra-bundle.json` (`{ schemaVersion: 1, kind: "mostra-bundle", artifactId, versionId, number, title, sourceDigest, envDigest, outputDigest, lockDigest, server, mostraVersion, exportedAt }`), `version/` (the version directory as the home stores it: `manifest.json`, `client/`, `server/`, `registry.json`, `lock.yaml`) and `source.tar.zst` (the source snapshot), as a directory or one zstd-compressed tar. `mostra export <artifact> --out <path> [--version <n|id>]` writes one (`artifact/export`, `as: "bundle"`; an existing path is `MOSTRA_ARTIFACT_DIR_NOT_EMPTY`); `mostra run <bundle>` imports it (`artifact/import`), which checks, before it keeps anything, that `mostra-bundle.json` and `manifest.json` agree, that the lockfile, environment, source snapshot and builds have the digests they record, that the version holds only a version's own files, that the artifact manifest `manifest.json` records is the one its source's entry declares (the copy no digest covers), and that the version ID is the one the artifact ID and digests give (D89); anything else is `MOSTRA_ARTIFACT_BUNDLE_INVALID`. The version keeps its number when the importing home has no version of that number, binds no source path, and records no verdict (another home's verify isn't this one's); an import repeated answers `reused: true`. Its server code runs in the importing home's workers, whose launcher installs the bundle's lockfile into its own layout (D135). The bundle carries no secret.
- **`snapshot`.** The `static` build, plus a frozen `snapshot.json` (field values, live values and choices at a cursor). Actions render as unavailable. As D185 item 7 decides it: the home's own viewer's answers by default or a submission's (`--submission`), sensitive fields left out, read-only, `--no-shared-state`, and a report of how many people's answers the shared state holds.
- **`mcp-app`.** One HTML file plus `mcp-app.json`, carrying the `_meta.ui` CSP declaration and resource URI. As built (WP-17, D175 item 2): the first-party plugin `@mostra/plugin-mcp-app` (manifest `dev.mostra/mcp-app`, exporter `mcp-app`, `text/html;profile=mcp-app`, layout `directory`), which every home has as scope `bundled` (item 3), writes `index.html` (the version's client build re-bundled into one module, carried as base64 in `<script type="application/octet-stream" id="mostra-module">` and run by a fixed bootstrap that gives it to a module script as `textContent`, so no text of it meets the HTML parser, and that answers the page's own `data:` fetches from memory, its stylesheets inlined with their assets as `data:` URLs, the build's own faces left to the host, no source maps, `<meta name="mostra-version">`, `<meta name="mostra-target" content="mcp-app">` and the token table) and `mcp-app.json` (`{ uri: "ui://mostra/view/<versionId>", name, title, description?, mimeType, _meta: { ui } }`). `_meta.ui.csp` declares as `connectDomains` and `resourceDomains` every absolute `https:` origin the artifact's own source and its stylesheets name, never a package's; the options `connectDomains` and `resourceDomains` (each a list of `https:` origins) add to it, and `_meta.ui.prefersBorder` is always said, `true` unless the option sets it, since hosts' own defaults differ. Its findings: `PAGE_TOO_LARGE` (an error, past 16 Mi characters), `SERVER_CODE`, `FONTS_FROM_HOST` and `ORIGINS_DECLARED`.

Secrets never enter any export (STANDARDS security).

## 16. Distribution: the runtime bundle and the SDK

What WP-11 fixed (D142), with Windows from WP-W3 (D153). The schemas are in `@mostra/protocol` (`bundle.ts`), published with the other wire schemas, so the Rust crate (WP-12) reads the same files.

**A bundle** is `mostra-<version>-<platform>.tar.gz` (`bundleAssetName`; platforms `BUNDLE_PLATFORMS`: `darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64` (glibc only), `win32-x64`, `win32-arm64`) with one top directory, `mostra-<version>-<platform>/`:

```text
bundle.json            BundleInfo: name "mostra-runtime-bundle", version, platform, node { version, path },
                       entries { runtime, cli, setup }, files { path, sha256 }, browser (BundleBrowser), source?
files.json             BundleFiles: every regular file { path, size, sha256, executable } and link { path, target }
node/                  the official Node.js distribution (node/node.exe on Windows)
lib/node_modules/      Mostra's packages and their dependencies; @mostra/warm/node_modules, the warm set
bin/mostra, bin/mostra-runtime, bin/mostra-setup   POSIX launchers on the bundle's own Node.js
                       (Windows: mostra.exe, mostra-runtime.exe, mostra-setup.exe, mostra-win.exe,
                       mostra-win-service.exe and THIRD-PARTY-LICENSES.txt)
LICENSE, NOTICE
```

A Windows archive holds files and directories only (an installer refuses a link in one); its `files.json` lists the links, each to a directory, and setup makes them junctions at the bundle's real path. Windows keeps no execute bit, so a Windows `files.json` lists none (D153).

Setup adds `browsers/` (the verify browser, fetched and checked against `BundleBrowser.files`) and `.mostra-setup.json` (`BundleSetup`: version, platform, `files` (the `files.json` digest it checked), the browser's revision, when, and for a Windows bundle `root`, the real path its junctions point into, so a moved Windows bundle is set up again). A bundle is usable only with a marker whose files digest, version, platform and browser revision match its own `bundle.json`. `bin/mostra-setup` (the entry `setup`) runs it by hand and prints one JSON line (`{ status: "ok", bundle: { root, …marker } }` or `{ status: "failed", diagnostic }`, exit 3).

**Pins.** `@mostra/sdk` ships `dist/bundles.json` (`BundlePins`: version, `release` (the base URL, `https://github.com/mostra-dev/mostra/releases/download/v<version>`), `assets` per platform: `{ file, sha256, size, unpackedSize }`). The GitHub release carries the six archives, each archive's asset record (`mostra-<version>-<platform>.json`, a `BundleAsset`, so a host that downloads one directly knows its unpacked size), `SHA256SUMS` in `sha256sum`'s format and an artifact attestation per archive. It is published before any npm package of its version, so a pin always names an archive that exists. An asset's `file` is exactly `mostra-<version>-<platform>.tar.gz` of its pins' version and platform, or the pins are refused.

**The cache.** `<cache>/bundles/<archive SHA-256>/`, the bundle's root (the archive's top directory is stripped), with `<cache>` = `MOSTRA_CACHE_DIR`, else `~/Library/Caches/mostra` (macOS), `%LOCALAPPDATA%\mostra-cache` (Windows, D153), else `${XDG_CACHE_HOME:-~/.cache}/mostra` (Linux); `<sha256>.lock` and `.tmp-*` scratch directories beside them while an install runs. An entry exists only once its files are checked; it is ready once its setup marker is written.

**Finding the runtime** (`resolveRuntime`, the CLI's bootstrap, every SDK host), first match:
1. `MOSTRA_BUNDLE` (or the SDK's `bundle` option): an extracted bundle, set up first when it isn't;
2. `MOSTRA_RUNTIME_BIN`: a `mostra-runtime` entry, run on this process's Node.js (`MOSTRA_ENV_RUNTIME_MISSING` when it doesn't exist);
3. the bundle the calling code runs from;
4. the release's pins: the cached bundle, installed first when missing;
5. a development checkout's built `packages/runtime/dist/bin.js` beside the package;
6. otherwise `MOSTRA_ENV_BUNDLE_UNAVAILABLE`.

**Variables.** `MOSTRA_BUNDLE`, `MOSTRA_RUNTIME_BIN`, `MOSTRA_CACHE_DIR`, `MOSTRA_BUNDLE_MIRROR` (a base URL, `https:`, `http:` or `file:`, holding the archives under their names; a user and password in it are sent as Basic authorization and never printed), `MOSTRA_OFFLINE` (only the cache serves), the proxy variables (`HTTPS_PROXY`, `HTTP_PROXY`, `NO_PROXY`, either case, read from the environment the caller passes: the SDK's `env` option, else the process's) and Playwright's own download mirror for the browser (`PLAYWRIGHT_DOWNLOAD_HOST`).

**Diagnostics.** `MOSTRA_ENV_BUNDLE_INVALID` (a size, digest, file, link or browser that differs from its pin; nothing installed), `MOSTRA_ENV_BUNDLE_DOWNLOAD_FAILED` (the network, a proxy, a mirror, the disk), `MOSTRA_ENV_BUNDLE_UNAVAILABLE` (offline without a cached bundle, or no bundle for this release and platform), and `MOSTRA_PLATFORM_UNSUPPORTED` before any download on another platform.

**The npm entry points.** `@mostra/cli`'s `mostra`, outside a bundle, installs its release's bundle (steps 1 to 4) and runs the bundle's `mostra` with the same arguments, signals and exit code (`mcp` excepted: it serves at once and installs the bundle in the background, §12, D164 item 7); with `--json` a failure there is one envelope. `npm create mostra [dir] [-- <mostra new flags>]` (`create-mostra`) runs `mostra new` through that CLI and prints the next steps, except with `--json`.

**The SDK** (`@mostra/sdk`, HO-04):

```ts
const mostra = await createMostra({
  home: string,                       // the host's own home (D45)
  ports?: Ports,                      // submissions.deliver, drafts.mirror, secrets.get, trustedControls.policy|activated
  client?: { name: string; version?: string },   // default { name: "mostra-sdk", version: <SDK> }
  settings?: HomeSettings,            // submission, submitChannels, dependencies (HomeConfig)
  expectPorts?: boolean,              // default true: deliveries wait for this host while it is away (D105)
  bundle?: string, bind?: string, urlHost?: string, env?: Environment,
  onLog?, onProgress?, onPortError?, signal?: AbortSignal,
});
mostra.instance; mostra.capabilities; mostra.revision; mostra.warnings; mostra.runtime; mostra.closed;
await mostra.publish(source, { force?, policy?, requestId? });       // PublishReceipt
await mostra.verify(source, { screenshots? });                       // VerifyVerdict
await mostra.wait(artifact, until, { after?, timeoutMs?, signal? }); // satisfied | still_waiting
await mostra.results(artifact, { submission?, format? });            // Results, or Markdown
await mostra.getState(artifact, ids?); await mostra.patchState(artifact, { ops, mutationId, baseRevision?, as? });
await mostra.pushLive(artifact, { key, value, mode? }); await mostra.viewUrl(artifact, { scopes?, ttl?, viewer?, version? });
for await (const page of mostra.events({ filter?, after?, name?, highWaterMark?, signal? })) { … }
await mostra.call(method, params, { timeoutMs? });                   // any host protocol method by its definition
await mostra.close();                                                // InstanceExit
```

`artifact` and `source` are an ID (`art_…`), a path (made absolute) or an `ArtifactRef`/`SourceRef`. A port handler's request and answer are checked against the method's schemas; an answer that fails is `MOSTRA_HOST_INTERNAL_ERROR` to the instance, and a handler that throws is reported to `onPortError` (the instance retries a delivery, D105). `events()` pauses its subscription past `highWaterMark` pages (default 16) and resumes after the last cursor it received, with no gap or repeat; with a `name`, each page is acknowledged once the next one is asked for. The SDK sends no telemetry (D119).

**Opening a control endpoint** (WP-W2, D151): `connectControl(endpoint, { runtime?, env?, timeoutMs? }) → Promise<Duplex>` opens the socket or pipe `instance.json` names: a Unix socket with `node:net`, or on Windows the owner-only pipe through `mostra-win connect`, found beside `runtime` (`MOSTRA_WIN_HELPER` in `env`, the bundle's `bin\mostra-win.exe`, a checkout's Cargo build), which refuses a pipe another user created under the name; failures are `MOSTRA_HOST_CONNECTION_CLOSED`, or `MOSTRA_ENV_HELPER_MISSING` without a helper. The CLI opens its sessions through it.

## 17. The Rust host crate and the conformance kit

What WP-12 fixed (D143).

**`mostra-host`** (HO-03, crates.io, Apache-2.0, the release group's version). The wire types are generated by typify from `@mostra/protocol`'s draft-07 bundle (`crates/mostra-host-codegen`; the committed `src/wire/generated.rs` and `methods.rs` are checked against a fresh generation in CI, and a schema outside the subset typify handles fails the generator). Unknown object fields are ignored, and an unknown enum value or union member reads as an `Unknown` variant that serializes back unchanged. Every method and notification is a typed marker in `wire::methods`, generated from the bundle's `x-mostra-methods`.

```rust
let mostra = Mostra::spawn(                         // or Mostra::attach: the home's daemon, started when none runs
    Options::new("/var/lib/my-host/mostra")
        .client("my-host", "1.4.0")
        .submissions(store.clone())                // ports::Submissions, Drafts, Identity, TrustedControls, Secrets
        .identity(directory),
).await?;
let receipt = mostra.publish("/work/questions", PublishOptions::default()).await?;
let outcome = mostra.wait(receipt.artifact_id.as_str(), "submitted", WaitOptions::default()).await?;
let mut events = mostra.events(EventStreamOptions { name: Some("my-host".into()), ..Default::default() });
let page = events.next().await?;
let answer = mostra.call::<wire::methods::ResultsGet>(&params).await?;   // any method, typed
mostra.close().await?;                               // &self: a shared handle can close it
```

- **The runtime.** `runtime::resolve_runtime` finds it as the SDK does (§16): `Options::bundle`, `MOSTRA_BUNDLE`, `MOSTRA_RUNTIME_BIN`, the crate's own release pins (installed into the shared digest-keyed cache by `bundle::install_pinned`: size and SHA-256 before extraction, strict extraction, every file against `files.json`, the browser through the bundle's own `bin/mostra-setup`), then a development checkout. Proxies, the mirror and offline mode come from the environment the host gives (`Options::env`), never silently from the process.
- **Windows** (D153): `Mostra::attach` opens the pipe `instance.json` names with `SECURITY_IDENTIFICATION` and refuses it (`MOSTRA_HOST_CONNECTION_CLOSED`) before a byte is sent unless its owner is the user; a daemon it starts runs detached in its file system's root; a spawned instance has no console window and is ended without signals. A child's environment keeps Windows' own system variables (`SystemRoot` and the rest) the host's `Options::env` lacks.
- **Ports** are async traits. A handler that fails or panics answers the instance with an error (a delivery is retried), and `Delivered` covers every answer of §7. A `Delivery` carries the typed envelope and its exact JSON, for a host that stores it opaquely (H-01).
- **Events.** `EventStream` keeps the SDK's guarantees: pages in cursor order, a page acknowledged when the next one is asked for, a pause past its high-water mark that resumes after the last cursor with no gap or repeat.
- **Errors** are the instance's diagnostics (`Error::code`, `hint`, `diagnostic`), or local ones with the same codes (`MOSTRA_HOST_CONNECTION_CLOSED`, `MOSTRA_HOST_TIMEOUT`, `MOSTRA_ENV_BUNDLE_*`).
- **No telemetry** (D119): the crate holds no code that sends an event, and the homes it configures are marked host-configured.

**`@mostra/conformance`** (HO-05). `mostra-conformance --host "<command>" [--baseline <file>] [--only <id>]… [--verify] [--json] [--list]` runs the scenarios against the harness shim `<command>` starts, and exits 0 when the host is conformant, 1 when not, 2 on a usage error.
- **The harness protocol** (revision `2026-10-21`, `src/harness/protocol.ts`): `harness/initialize`, `start`, `call`, `stop` and `store`; with the feature `faults`, `script`; with `events`, `events`; with `attach`, `start` may attach to a daemon.
- **A baseline** is `{ "schemaVersion": 1, "expectedFailures": { "<scenario id>": "<why>" } }`.
- **Scenario IDs** are stable surface, since baselines name them: `session.negotiation`, `session.process-models`, `home.authoring-removed`, `home.privacy`, `delivery.submission`, `delivery.exactly-once`, `delivery.retry`, `delivery.outbox-replay`, `drafts.mirror`, `interaction.policies`, `events.subscription`, `events.signals`, `interaction.wait`, `interaction.long-lived-state`, `interaction.results`, `interaction.request-ids`, `interaction.durability`, `ports.identity`, `ports.trusted-controls`, `ports.secrets`, `ports.server-events`, `viewing.links`, `viewing.hygiene`, `viewing.shell-bridge`, from WP-13 `ports.addressing`, and from WP-29 `remote.delivery` and `remote.relay` (the kit runs a `mostra-runtime server` of the host's own runtime on loopback, the host's instance signs in by the device grant and shares through the host's client, and the kit answers the hosted page; D166 item 17) (`ports.identity` also opens a tailnet and a Cloudflare share through the kit's stand-ins for `tailscale` and `cloudflared`, `MOSTRA_TEST_TUNNELS`). from WP-31 `team.roster` and `team.waits` (D168 item 11), and from WP-20 `ports.reviews` and `ports.capture` (HO-11: a host's `reviews` port receives each thread, its resolution and each choice, and its `capture` port supplies the crop a comment keeps, judged by the crop's digest against the PNG the host reports in `harness/store`'s additive `reviews` and `captures`; without the ports, nothing is mirrored and the instance's verify browser captures the crop).
- **The library** exports `runConformance`, `readBaseline`, `serveHarness`, the scenarios and the viewer the kit plays. `mostra-conformance-reference-host` is the TypeScript reference host (`--standalone`, `--break`); `crates/mostra-host-reference` is the Rust one.

## 18. The remote server

The names, types and semantics of the remote server (ARCHITECTURE §15, D165). WP-29 builds the network binding, sharing and the relay; WP-30 builds the public server, its sign-in, operator ports and remote MCP; WP-33 to WP-35 build homes an organization owns (§18.10, D170). Each may settle finer shapes under D123 and records them here, additively. Domains are examples: `usercontent.example` is a user-content domain (its apex is the hosted shell, D165 item 7) and `api.example` an API origin.

### 18.1 The server and its configuration

```text
mostra-runtime server --data <dir> [--config <file>] [--listen <address:port>] [--restored <homeId|all>]…
```

- `--data` holds the server's directory ledger, its hosted homes and the version files (DATA_MODEL §7). A directory on a network filesystem is refused (`MOSTRA_HOME_NETWORK_FILESYSTEM`, D165 item 0b).
- `--restored` names homes (or `all`) restored from a backup by hand: the server rotates their incarnations before serving anything (§18.2), as an operator's `ServerHandle.restored` does.
- The server speaks plain HTTP on `--listen` (default `127.0.0.1:8080`; the container image listens on every address) behind a TLS terminator, and routes every request by its exact `Host` (§18.4). It believes `X-Forwarded-For` only from `trustedProxies`, reading it from the right and taking the first address that isn't a trusted proxy.
- `server.lock` in the data directory, and `home.lock` in each hosted home, are one-row SQLite databases the server holds in `locking_mode=EXCLUSIVE` with a transaction open: advisory locks the operating system releases when the process dies, needing no native addon, which nothing else ever opens (DATA_MODEL §7).

```ts
interface RemoteServerConfig {
  apiOrigin: string;                                  // "https://api.example": binding, version files, OAuth, /mcp
  domains: { active: string; spares?: string[] };     // user-content domains (D137); each apex is a hosted shell
  trustedProxies?: string[];                          // addresses whose X-Forwarded-For and -Proto are believed
  identityProviders?: IdentityProviderConfig[];       // §18.5
  rateLimits?: {                                      // D165 item 13: server settings, never operator policy
    perIp?: { submissions?: Rate; requests?: Rate };
    perLink?: { submissions?: Rate; relayedRuns?: Rate };
    ipv6Prefix?: number;                              // default 64: IPv6 addresses count per /64
  };
  ledger?: { walAutocheckpoint?: number };            // a backup replicator may ask for 0 (SQLite's default 1000)
  chatHosts?: Record<string, ChatHostPolicy>;         // D160, by client: rendering, sign-in, quota wording; operator `policy` may override
  relay?: { waitingRunsPerArtifact?: number; drainPerSecond?: number;   // D165 item 4
            authoringWaitMs?: number };                                  // MT-09: 0 to 60,000, 30,000 by default
  homes?: { idleCloseMinutes?: number };              // default 10 (D165 item 6)
  framing?: { frameAncestors: "'none'" };             // D145: the only v1 value
  operator?: string;                                  // path of an operator module (§18.6)
  operatorClients?: { clientId: string; name: string }[];   // MT-05: the operator's own metadata-document clients (§18.5)
  metering?: { windowSeconds?: number };              // MT-06: an operator's metering window (§18.6), 60 by default
  appearance?: {                                      // D171: how the server's own pages look and name themselves
    theme?: "studio" | "mostra";                      // default "studio"
    name?: string | null;                             // default "Mostra"; null for none
    logo?: { file: string; alt: string; width: number; height: number };   // .svg, .png or .webp, at most 256 KiB
    stageLine?: string;                               // a line on the "mostra" theme's stage
    default?: "system" | "light" | "dark";            // before a person chooses; default "system"
    footer?: { href: string; text: string }[];        // at most 6: https: or the server's own paths
  };
}
type Rate = { count: number; per: string };           // per: a duration such as "1m"
```

Every key can also come from an environment variable (`MOSTRA_SERVER_<KEY>`). A configuration the server can't use stops it before it serves anything, naming the key (`MOSTRA_REMOTE_CONFIG_INVALID`).

As built (UX-01, D171): the server's own pages (the API origin's sign-in, device, consent and "Sign-in can't continue" pages, and a person's navigation that any host refuses, an unknown `Host`'s 421 included) are `@mostra/themes`' pages in `appearance`'s theme and name, with no script: their stylesheet, faces and marks (and the operator's logo) are served on every host at `/_mostra/theme/*`, the same public files for everyone, and a page's policy is `default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'`. A page not dressed in the `mostra` theme says "Runs on Mostra", linking to Mostra's site, whatever the configuration. A person's light-or-dark choice posts to the API origin's `POST /_mostra/appearance { appearance, next }` from that origin only (`303` to `next`, a path of the origin), kept as the cookie `mostra-appearance` (`__Host-` on https); a name or a line is 1 to 64 characters with no control or format characters, and a logo or link the server can't use stops it with `MOSTRA_REMOTE_CONFIG_INVALID`.

As built (MT-09, D190 item 15): `GET /health` answers `{ "status": "ok" }` and nothing else; the shell is built and served without source maps.

As built (MT-06, D177 item 6): `metering.windowSeconds` is a whole number of minutes, in seconds, that divides an hour (60, 120, 180, 240, 300, 360, 600, 720, 900, 1,200, 1,800 or 3,600; 60 by default), the length of the operator's metering windows (§18.6); anything else stops the server with `MOSTRA_REMOTE_CONFIG_INVALID` naming `metering.windowSeconds`.

As built (WP-30, D167 items 14, 15, 17): `trustedProxies` takes addresses or CIDR ranges and is checked at start; the server accepts request headers up to 1 MiB, as the gateway does; the container image (`ghcr.io/mostra-dev/mostra-server:<version>`, or the repository `MOSTRA_IMAGE_REPOSITORY` names) runs `mostra-runtime server --data /data --listen 0.0.0.0:8080` as UID 10001 and takes `--config <file>` after it. `docs/reference/self-hosting.md` (`mostra docs self-hosting`) is the operator's page.

As built (MT-08, D189 item 11): `RemoteServerConfig.bounds` (every key optional, each a whole number, a `Rate` where it counts per time) bounds what the open server holds: `draftBytesPerArtifact` (256 MiB), `ledgerBytesPerHome` (2 GiB), `newAnonymousViewers` (300 an hour per client address and route), `threadsPerArtifact` (2,000), `commentBytesPerArtifact` (64 MiB), `cropBytes` (2 MiB), `liveKeysPerView` (64), `bindingsPerAccount` (8), `bindingFrameBytes` (32 MiB), `oauthStateBytes` (512), `deviceCodesPerIp` (10 a minute), `deviceCodesLive` (1,000), `deviceCodeGuesses` (10 in 10 minutes, per address and per signed-in account), `wrongSecrets` (30 a minute per address and route), `slowReaderSeconds` (30) and `pendingBytesPerClient` (64 MiB of answers a client hasn't read), `mcpRequestsPerAccount` (16 at once). A value the server can't use stops it with `MOSTRA_REMOTE_CONFIG_INVALID` naming the key; a refusal names the setting. Past `ledgerBytesPerHome` a request that stores (a field write that grows a draft, a submission, a signal, a run, a comment) answers 507 `MOSTRA_REMOTE_STORAGE_FULL`.

### 18.2 The network binding

- **Endpoint:** `wss://api.example/host`, opened with `Authorization: Bearer <access token>` (§18.5) and `Sec-WebSocket-Protocol: mostra.host`. Without a valid token the upgrade answers `401` with a `WWW-Authenticate` naming the server's protected-resource metadata.
- **Framing:** one JSON-RPC 2.0 message per text frame, at most `MAX_LINE_LENGTH` characters, checked on both sides. A binary frame or a longer message closes the connection (1003 or 1009). No batches (D83).
- **Liveness:** each side sends a WebSocket ping and the notification `mostra/ping` every 20 s (some proxies don't count control frames as activity). A connection with nothing received for 45 s is closed and dialled again with backoff (1 s doubling to 60 s, with jitter). A restart of an edge or of the server is the same reconnect (D165 item 2).
- **Tokens on an open connection.** The server closes a binding when its access token expires, unless the client sent a fresh one in band (`remote/token { accessToken } → { expiresAt }`), and within 60 s of the grant's revocation or the account's suspension. An operator-issued credential (`accounts.authenticate`, §18.6) is accepted here as on `/mcp` and `/files`, so a program can run an always-on owner instance for an account.
- **Session:** `mostra/initialize` as in §6. The token names the account, and the session acts on that account's hosted home (`InstanceInfo.mode: "hosted"`, with `incarnation`, the home's current incarnation, and `cursor`, its head). An owner instance's session sends `link: { instanceId, relayMark, followed? }` (its `lnk_` ID, the highest relayed run sequence its ledger has accepted, and `followed: { incarnation, cursor }`, the hosted home's position it last committed) and registers the ports `submissions` and `relay`. On a hosted home `HomeConfig.ports` is kept per link, never per client name, and a submission's one delivery owner is its artifact's owner link, so deliveries and relayed runs wait for that instance while it is away, and another instance of the account gets none (D105, D165 item 1b).
- **Methods on a hosted home:** §6's viewing, interaction and events methods (`view/*`, `results/get`, `wait`, `state/*`, `live/push`, `events/*`), `artifact/list`, `artifact/get`, and:

  ```text
  hosted/push    { artifactId, version: VersionPush, requestId? }
                   → { status: "complete", versionId, number } | { status: "missing", files: string[] }   (SHA-256s)
  artifact/pause { artifact, paused: boolean, reason?, requestId? } → { paused, by?: "owner" | "operator" }
  hosted/submission { submissionId } → SubmissionEnvelope   (WP-29, D166 item 16: an owner reads a
                   submission it lost to a restore again; only the instance it was delivered to)
  ```

  `hosted/push` answers with the artifact's hosted route too (`route: { routeId, label }`), minted on the first push. `VersionPush` is `{ versionId, number, sourceDigest, envDigest, outputDigest, manifest, registry, lock, listing }`: the version's identity, its `manifest.json`, `registry.json` and `lock.yaml`, and `listing`, the canonical output listing of every built file (`[path, executable, sha256, size]`, server files included) whose digest is `outputDigest` (DATA_MODEL §2). The server stores the client files the listing names, never the server files (D165 item 3). A listing path has `/` between non-empty parts, none `.` or `..`, no backslash, colon or control character, and is NFC, or the push is `MOSTRA_HOME_INTEGRITY` (WP-29, D166 item 22). A push answers `missing` with the SHA-256s it lacks until every client file is there, then `complete`. It is idempotent by `versionId`.
- **Version files** go over HTTPS: `PUT https://api.example/files/<sha256>` with the same bearer token and the bytes as the body, accepted only for a file a pending push of this home names as missing, refused unless the bytes hash to the name or past the operator's storage limit. A file counts as present for a home only once that home uploaded it or a version of that home names it, whatever the server stores underneath, so neither `missing` nor any answer tells one home what another holds, and no home completes a version with bytes it never sent.
- **Methods on the owner's own instance**, for its CLI and SDK, additive to §6:

  ```text
  remote/login       { server?, requestId? } → { loginId, verificationUri, verificationUriComplete?, userCode, expiresAt }
  remote/login.wait  { loginId, timeoutMs } → { status: "signed-in", server, account: { id, name? }, instanceId } | { status: "pending" }
  remote/logout      { server?, forget? } → { servers: string[] }
  remote/status      {} → { links: RemoteLink[] }
  share/start        { artifact, via: "remote", server?, ttl?, scopes?, viewer?, requestId? } → Share & { url }
  artifact/pause     { artifact, paused, reason?, requestId? } → { paused, by? }   (forwarded for a hosted artifact)
  ```

  - `remote/link { server, key, default? } → { server, account, instanceId, default }` (WP-30, D167 item 21) links this home with a key the server's operator issued for an account (`accounts.authenticate`, §18.6) in place of a person's sign-in, so a program runs an always-on owner instance: the instance asks the server's `POST /link` (any `/host` credential: the account, the instance link it binds, and whether that instance is the default; `default=1` makes it so), keeps the key owner-only where a refresh token goes, sends it as its bearer token and never refreshes it, and opens the binding at once. It takes no `requestId`, so no digest of the key is recorded. `mostra login <server> --key-file <file>` is its client; `remote/logout` forgets the key without revoking it (the operator's to revoke), and a key the operator revokes closes the binding within the bound.
  - `remote/login` starts the OAuth device authorization grant (RFC 8628) against `server` (default: the configured default server) and polls for the token in the background; `remote/login.wait` waits for its end, and a refused or expired code is `MOSTRA_REMOTE_LOGIN_FAILED`. The instance keeps the refresh token in the home (DATA_MODEL §7).
  - The instance's `lnk_` ID belongs to its home on that server, kept in the home (DATA_MODEL §7.3): `remote/logout` revokes the grant and keeps the ID unless `forget`, and a later `remote/login` rebinds the same link, so the artifacts it owns stay its own. The server never removes an artifact's owner link when a grant is revoked.
  - `RemoteLink` is `{ server, account: { id, name? }, instanceId, name, default, state: "connected" | "connecting" | "offline" | "signed-out", since, pendingPushes, lastError? }`. `default` marks the account's default instance for chat-host authoring (D165 item 1b; WP-29 names the command that changes it).
  - A `remote` share pushes the artifact's latest version, mints a link on the hosted home (its `url`, `https://usercontent.example/a/<routeId>#t=…`, and `tokenId`, with the hosted shell's address as `hostname`), and keeps pushing later publishes while it is active. `share/stop` revokes the hosted link. `share.done`'s `kind` is `remote` (D140 item 8).
- **Hosted artifacts on the owner's instance** (D165 item 1): `wait`, `results/get` and `events/*` read the owner's own ledger, which the hosted home's deliveries and the sync cursor fill. `state/get`, `state/patch` and `live/push` on a hosted artifact act on the hosted home through the link, refused with `MOSTRA_REMOTE_UNREACHABLE` when it can't be reached. Imported submissions and events carry `origin: { server, home, incarnation, cursor }`, additive to `EventRecord` and `Results.submission`. The follow copies only the events of artifacts this instance owns. An instance that doesn't own an artifact reads and waits on it through a session with the hosted home (the SDK, or remote MCP), never through its own ledger.
- **A restored hosted home.** The owner instance is the witness a restore can't roll back, since it lives on another machine. Before answering an owner's `mostra/initialize`, the hosted home rotates its incarnation when the owner's `followed` cursor is above its head under the current incarnation, or when `relayMark` is above the highest relay sequence it recorded for the link: either means the home was restored to an earlier copy. It also rotates on `ServerHandle.restored`, on `mostra-runtime server --restored <homeId>` (for a self-hoster restoring by hand), and when it opens below `home_cursor.high_cursor` (DATA_MODEL §7.1). After a rotation its relay sequences continue above the owner's `relayMark`, so none is reused. When `mostra/initialize` reports an incarnation the instance hasn't seen, it continues after the lower of its committed cursor and the home's head, under the new incarnation, keeps everything it imported, and appends `remote.regressed { server, home, from, to }`, so the owner knows events in that window were lost on the server (FAILURE_MODEL §11.2). A viewer's stream or poll that resumes above the home's head gets a fresh snapshot (§4), never an empty tail.

As built (MT-08, D189 items 2 and 4): `remote/login` takes `authoring?: boolean` (this machine builds a chat app's pages, `full`), and its `default` only asks: the person approving the code ticks whether the machine is the account's for chat apps. `remote/link` takes `authoring?: boolean` (default true: `browser` authoring; false: `off`) and refuses `default: true` with `MOSTRA_HOST_INVALID_PARAMS`; `POST /link` answers 400 to `default=1`. `RemoteLink.authoring` and the owner's `link` in `mostra/initialize` carry the mode, `"full" | "browser" | "off"` (`AuthoringMode`), which only the instance sets. `port/relay.author`'s methods but `review/crop` answer `MOSTRA_REMOTE_AUTHORING_OFF` on a link whose mode is `off`; in `browser` mode the owner refuses a page that runs anything of its own with `MOSTRA_REMOTE_PAGE_RUNS_CODE` (§18.8).

- **As built (MT-09, D190 item 4): shared state across a share (#232).** `hosted/push` takes `state?: { revision, fields }` (`state/get`'s answer), sent in every round of a share's first push: the hosted home makes it the artifact's shared state, revision and each field's revision and writer, in the step that completes the push, unless it holds a newer revision it never handed back (`MOSTRA_REMOTE_STATE_NOT_CARRIED`). `hosted/release { artifactId, tokenId?, requestId? } → { state }`, from the artifact's owner link only (`MOSTRA_REMOTE_NOT_OWNER_INSTANCE`), revokes the share's link, reads the state and marks it handed back in one transaction; until a share seeds it again the hosted copy refuses every shared-state write (`MOSTRA_REMOTE_STATE_ELSEWHERE`, 409 on the browser protocol). On the owner's instance, `share/start { via: "remote", state?: "carry" | "hosted" }` (default `carry`; `mostra share --cloud --keep-hosted-state` is `hosted`) carries the home's state when the share starts hosting the artifact on that server, and refuses with `MOSTRA_REMOTE_STATE_NOT_CARRIED`, changing nothing, when a server without `hosted/release` would have to start an empty copy of state there is; `share/stop` of the artifact's last active share on a server (or of the artifact, or of its share whose link expired, while it is still hosted there) calls `hosted/release` and takes the state home with its revision. While an artifact is hosted, or a share of it is starting, the owner's own ledger refuses shared-state writes (`MOSTRA_REMOTE_STATE_ELSEWHERE`): `state/*` and server code act on the hosted copy as above.

### 18.3 Relay messages

An owner instance registers the port `relay` (§7) on its binding session, and the hosted home calls it only for artifacts whose owner instance that session is (D165 item 1b). IDs are the hosted home's, so a repeated message joins what it started (FAILURE_MODEL §1 rule 3).

```text
Hosted home → owner instance (port calls, each answered within 30 s)
  port/relay.run     { runId, artifactId, versionId, fnId, args, key?, viewer, viewId? } → { accepted: true }
  port/relay.cancel  { runId } → {}
  port/relay.call    { callId, artifactId, versionId, fnId, args, viewer, viewId? } → { accepted: true }
  port/relay.live    { artifactId, versionId, interest: "start" | "renew" | "stop" | "refresh", keys: string[] } → {}
  port/relay.reconcile { runs: string[] } → { runs: { runId, state: RunState | "unknown-to-owner" }[] }   (after every reconnect)
  port/relay.author  { method, params } → result              (remote MCP's authoring, §18.8)

Owner instance → hosted home (methods)
  relay/run.update   { runId, seq, progress?, log?, batches?, end?: { status: "succeeded" | "failed" | "cancelled", reason?, error? } } → {}
  relay/call.batch   { callId, seq, batch?, end?: { status, error? } } → {}
  relay/live.value   { artifactId, versionId, key, value? | error?, at } → { revision }
  relay/effect       { runId? | callId?, kind: "signal" | "emit", name, payload? } → { cursor }
  state/patch        { …, as: "agent", causation: { runId } }   (server code's `state`, §2.4)
  relay/author.progress { progressToken, stage, fraction? } → {}   (WP-17, #157: a relayed verify's stages, best effort)
```

- **Runs.** `port/relay.run` carries the run's relay sequence (per owner link) and is answered once the owner has recorded the run under `runId` in its own ledger (DATA_MODEL §7); the hosted home records the answer (`accepted_at`). A repeat answers the same and starts nothing. `relay/run.update` messages are idempotent by `(runId, seq)` and applied in order; the one with `end` is the run's end. A run started with a `key` keeps D130's rule, checked by the hosted home. An owner's `relay/run.update` for a run the hosted home doesn't know (a home restored to before it) is dropped and logged; the owner keeps the run and finishes it locally.
- **Reconnects.** After every reconnect, and before any waiting run drains to the owner, the hosted home sends `port/relay.reconcile` with the link's accepted, unfinished runs; the owner answers each with its state, and a run it answers `unknown-to-owner` becomes `unknown` at once and is never sent again. A session whose `relayMark` is below the highest sequence the owner had accepted means the owner's home was restored to before those runs: every accepted, unfinished run, and every run sent but not acknowledged, becomes `unknown` and is never sent again. A run sent but not acknowledged otherwise is sent again, which joins it if the owner recorded it.
- **Offline** (D165 item 4). While the owner is away a run is `waiting`.
  - The manifest's `hosted.offline.actions` is `queue` (default) or `fail`, and `hosted.offline.limit` is a duration (default `24h`, at most `7d`, else `MOSTRA_MANIFEST_INVALID`). The limit has two clocks: a run never sent counts from when it was recorded, and a run the owner accepted (or that was sent) counts from when the owner was last heard from. Under `queue`, a run never sent that is still waiting at its limit ends `failed` with reason `owner-offline`; under `fail` it ends that way at once. A run sent and not acknowledged is never `failed` for the owner's absence: at its limit it is `unknown`.
  - Cancelling a run never sent ends it `cancelled` on the hosted home without contacting the owner.
  - Past `relay.waitingRunsPerArtifact` waiting runs, or when `limits` refuses the operation `run.wait`, a new run is refused with 503 `MOSTRA_REMOTE_QUEUE_FULL` before anything is recorded.
  - When the owner returns, waiting runs go out in the order they were recorded, at most `relay.drainPerSecond` a second per artifact.
- **The operator's `limits`** (§18.6, D165 item 9; as built by MT-03, D169). Before a relayed run is recorded the hosted home asks `run`, and when the run would be recorded `waiting` because its owner is away (judged once `run` is answered) `run.wait` too; before a plain call is relayed it asks `call`; each with the artifact, its route and quantity 1. A refusal of `run` or `call` answers 403 `MOSTRA_REMOTE_LIMIT_REACHED`, and one of `run.wait` 503 `MOSTRA_REMOTE_QUEUE_FULL`, each with the operator's message and its `retryAfterMs` as `Retry-After`, before anything is recorded or relayed; the request's `rateLimits.perLink.relayedRuns` use is given back, as a refused submit's tokens are (D167 item 24). A request that joins a run already recorded (its client key or key) is never asked, nor counted, and one sent while a request with the same client key or key is still on its way to its record waits for it and joins what it recorded. An operator that doesn't answer within its 2 s lets the run or call through: they are viewer input. After the wait the request is judged again, with the record: a pause (423 `MOSTRA_ACTION_PAUSED`), a revoked or expired link (410 `MOSTRA_HYGIENE_TOKEN_REVOKED`), an owner who left (503 `MOSTRA_REMOTE_OWNER_OFFLINE` for a call), a full queue, and a call the page stopped waiting for (409 `MOSTRA_ACTION_CANCELLED`, never relayed) each refuse it with its use given back.
- **Owner unreachable mid-run.** The run stays `running` with `ownerUnreachable: true`. When the offline limit passes after the owner was last heard from, the run becomes `unknown`, with the event `action.unknown`. A later `end` from the owner replaces it once, with its own event (DATA_MODEL §3, §4).
- **Plain calls** go out only while the owner is connected, and otherwise answer 503 `MOSTRA_REMOTE_OWNER_OFFLINE` at once.
- **Live.** Interest follows views as locally (D130): the hosted home sends `start` when a view or an `always` source needs a producer, `renew` every 20 s, and `stop` when none does. Values arrive as `relay/live.value` and are stored and sent like local live values. While the owner is offline, `LiveState.ownerOffline` is `true` and the last value stays, with its `at`.
- **A paused artifact** (D165 item 14) refuses relayed runs and calls with 423 `MOSTRA_ACTION_PAUSED` before anything is recorded.
- **Who may trigger** (D159). With `hosted.actions` `"signed-in"` (the default), `relay.run` and `relay.call` are sent only for a viewer of kind `account` or an expected respondent; anyone else gets 403 `MOSTRA_REMOTE_SIGN_IN_REQUIRED`. `"link"` lets any holder of a link with the action's scope trigger them. Either way `rateLimits.perLink.relayedRuns` applies.
- **Secrets.** `secret()` is answered by the owner's supervisor (D129). No relay message carries a secret, and the owner's redactor runs over every update it sends (AC-06).

As built (MT-08, D189 item 10): a run waiting for its owner is judged again before it is sent (a pause, a quarantine, its link revoked or expired) and ends `failed` with reason `withdrawn`; a relayed run or call runs only a function the artifact's latest version still has (else `MOSTRA_ACTION_UNKNOWN_FUNCTION`), under the stricter of the viewed and latest versions' `hosted.actions`; `port/relay.call`, `.cancel` and `.reconcile` act only on the asking server's own artifacts' versions and runs; a relayed run's `end.error` carries its message and the run's log no stack, which stays in the owner's own log. `port/relay.live` carries only keys the artifact's latest version declares, at most `bounds.liveKeysPerView` a view.

### 18.4 Hosted pages

- **Routing.** A request's exact `Host` decides:
  - an active or spare user-content domain's apex is the hosted shell;
  - `<label>.<domain>` is the hosted route whose label it is, served only through links minted on that domain;
  - any other host goes to `routing.resolve` (§18.6), and with no answer it is refused (421).
- **Hosted routes.** The server mints one route per hosted home and artifact on its first push: a random `rte_` ID and a random label of 26 lower-case Crockford base32 characters (130 bits). Routes are keyed by home and artifact, so two accounts can host one artifact ID and nobody can claim another's. A label, the server's or one an operator supplies, is recorded forever once issued: it is never issued again and never moves to another home, so no origin, nor the browser storage it holds, passes to another tenant. An artifact page still sees its own artifact ID (`useArtifact()`); the route is the server's.
- **Links:** `https://usercontent.example/a/<routeId>[/v/<number>]#t=<secret>`. D97's rules hold, the shell address being the domain the link was minted on. On a hosted shell every `/a/{artifactId}/…` route of §4 is served at `/a/{routeId}/…`.
- **The shell rules** of ARCHITECTURE §15.6 hold on every hosted response: only the shell on the apex, `Origin-Agent-Cluster: ?1`, no credential on the user-content domain, `Cross-Origin-Resource-Policy: same-origin`, `frame-ancestors 'none'` and `X-Frame-Options: DENY` on the shell, `frame-ancestors` naming only the label's own origin and the domain's shell on every document of a label origin (the worker-mode bootstrap included; the label's own origin since WP-20, for served frames, D183), D98 item 6's headers everywhere, and `noindex` (D161). The shell's own policy is `script-src 'self'` with no inline script, `require-trusted-types-for 'script'`, and every string a tenant or operator supplies rendered as text.
- **Sessions without cookies** (D165 item 8). The shell's exchange (`POST /a/{routeId}/_mostra/session`) answers `session`, a 26-character secret the shell keeps in its origin's storage under the route and sends as `X-Mostra-Shell` on every later request for that route; a session sent with another route's path is refused (401). The ledger keeps its SHA-256, as for a cookie (D98). Frames use worker mode (`X-Mostra-Frame`, D158 item 5). The server drops every `Cookie` header on hosted hosts before routing.
- **When storage fails.** Tenant pages share the apex's storage group in Firefox and the disk everywhere (VERIFIED_FACTS, WP-28). A shell whose storage write fails keeps the session in memory, keeps the link's fragment in place until the secret is stored, and tells the viewer that reloading will need the link again.
- **Viewers.** A link with a viewer acts as it (D104). Without one, a signed-in person acts as their account (kind `account`, `ref` the account ID, `verified: true`), and anyone else as an anonymous viewer per browser (kind `anonymous`, with an optional name and `verified: false`). The shell keeps one random browser secret and sends each route `HMAC-SHA-256(secret, routeId)` as the anonymous key, in the session exchange's `browser` field (§4) as everywhere else; the raw secret never leaves the shell's storage, in no body and no header, so two routes, and two owners, never see one key for the same browser. `useViewer()` reports `source` and `verified`.
- **Viewer sign-in.** It starts only from a click on the shell's "Sign in" in the trusted chrome, never at an artifact's request. It goes to the API origin's authorization server (`/oauth/authorize`, the shell as a public client with PKCE, §18.5), which names the page's sender before continuing ("Continue as Ada to answer Grace Hopper's page"), once per account and home, and returns to `https://usercontent.example/_mostra/signin` on the apex. `state` is bound to the route and the shell session and checked there. The shell then exchanges the code through `POST /a/{routeId}/_mostra/session/signin { code, verifier }` → `{ viewer }`. No token, password or WebAuthn credential is ever kept for the user-content domain (ARCHITECTURE §15.6).
- **Signing out of a page** (MT-06, D177 item 4). A signed-in viewer's chip offers "Sign out": `POST /a/{routeId}/_mostra/session/signout { browser? }` → `{ viewer, signOut? }`, behind the shell session, its CSRF token and the shell's own `Origin`, puts the route's shell session back on the route's anonymous viewer, by the route's derived key (`browser`, as at the exchange; a fresh viewer without it). A link minted for a named person keeps its viewer. The shell saves what the frame holds first. The frame sessions of the link that acted as the account end with the rebinding; a frame ticket is good only while its shell session still acts as the viewer it was minted for; and a frame's entry with the same link as another viewer ends the session the frame held. Drafts and submissions stay with the viewer that made them. `signOut` is the API origin's `GET /signout` as the domain's hosted shell (`client_id` `<shell origin>/_mostra/signin`, `post_logout_redirect_uri` `<shell origin>/_mostra/signed-out`, its one return address): the shell sends the person there with a `state` it keeps in the tab, one button ends the browser's sign-in on the API origin too, and the shell's `/_mostra/signed-out` takes them back to the page. Should the API origin's session stay (the person left that page without pressing it), the page's next sign-in (`session/signin/start { challenge, prompt: "consent" }`, from a flag the shell keeps for the route until a sign-in finishes) asks the person to name themselves again (§18.5).
- **Submissions** (D165 items 1a, 13). After a commit the shell says "Your answer was sent." and shows a respondent no delivery state: `SubmissionSummary.deliveries` is present only when the viewer is the owner's account. Each refusal below keeps the draft:
  - with `hosted.submissions` `"signed-in"`, anonymous viewers get 403 `MOSTRA_REMOTE_SIGN_IN_REQUIRED`;
  - past `rateLimits`, 429 `MOSTRA_REMOTE_RATE_LIMITED` with `Retry-After`;
  - a `limits` refusal of `submit`, 403 `MOSTRA_REMOTE_LIMIT_REACHED` ("This page isn't accepting answers right now");
  - a paused artifact, 423 `MOSTRA_SUBMIT_PAUSED`.
- **Counts by choice** (D165 item 12). For each manifest `tally` entry `{ field, choices, minTotal? }` (a viewer-scoped field; `choices` 2 to 50 distinct strings, else `MOSTRA_MANIFEST_INVALID`), the submit transaction adds one to the count of the choice the submission's snapshot holds for that field (a value outside `choices`, or none, counts nothing). Viewers read it with `useLive("$tally/<field>")`, whose value is `{ counts: Record<choice, number>, total }`, pushed on the live channel whenever it changes, with no artifact code and no relay. It counts answers, never people, and shows no answer or who gave it. Below `minTotal` answers (default 0) viewers see only `total`, since with a handful of respondents each change reveals one person's choice. A local instance keeps the same tally.
- **The trusted chrome** (D161) and the report control render in the shell only. The report control posts `POST /a/{routeId}/_mostra/report { reason, detail? }`, which reaches `abuse.report`. `policy.link` may add an interstitial and an expiry (HY-09).
- **As built** (WP-30, D167 items 12, 13). The shell's routes on a hosted home add `POST /a/{routeId}/_mostra/report` (202, twenty an hour per address), `POST /a/{routeId}/_mostra/session/name { name | null }` (an anonymous viewer's own name, unverified), `POST /a/{routeId}/_mostra/session/signin/start { challenge }` → `{ url, state }` and `POST /a/{routeId}/_mostra/session/signin { code, verifier, state }` → `{ viewer }`, each behind the shell session, its CSRF token and the shell's own `Origin`. `FrameTicket` gains `paused?: { by: "owner" | "operator", reason? }` and `hosted?: HostedChrome` (`sender?: { name, verifiedBy? }`, `viewer: { kind: "account" | "anonymous" | "named", name?, verified }`, `signIn`, `footer?`, `afterSubmit?`, `madeWith?: { href? }`, `interstitial?: { kind, message? }`), all text. `Viewer.verified?` is `true` for an account and `false` for an anonymous viewer. The shell page sends one preview for every artifact ("A page sent with Mostra", `robots: noindex, nofollow`), or the title alone with `hosted.preview: "title"`, and requires Trusted Types. A quarantined route or version answers 403 `MOSTRA_REMOTE_UNDER_REVIEW` to its frame ticket and withholds its files; a suspended home answers 403 `MOSTRA_REMOTE_HOME_SUSPENDED` and a draining one 503 `MOSTRA_REMOTE_HOME_MOVING` with `Retry-After`.

As built (MT-08, D189 items 5 to 11):
- **Counts by choice in batches.** A `tally` entry takes `batch` (1 to 1,000, default `TALLY_BATCH_DEFAULT`, 5): viewers' `$tally/<field>` moves only when the count reaches a multiple of `batch`; the owner's views get every answer counted.
- **The sender line.** `HostedChrome.sender.handle` (1 to 64 characters) is the handle the provider verified (GitHub's login): the line reads "signed in with GitHub as @handle" with the mark, "signed in with Google" without one when the provider names no handle, and "name not verified" with no verifier.
- **Frames on a hosted shell** get no fullscreen, camera, microphone, geolocation, display capture, clipboard read, payment, MIDI, USB, serial, HID, Bluetooth or sensors (`allow`, and `Permissions-Policy` on every hosted answer), and the sandbox withholds `allow-popups-to-escape-sandbox` and `allow-top-navigation-to-custom-protocols`. A frame's service worker signs only frame navigations (`Sec-Fetch-Dest` `iframe`, `frame`, `embed`, `object`): a label opened top-level answers 401.
- **Access.** Wrong link secrets are counted per client address and route (`bounds.wrongSecrets`), never refusing a right secret sent from elsewhere. A quarantined route or version answers 403 `MOSTRA_REMOTE_UNDER_REVIEW` on every session route and the shell's Submit, not only its files and tickets. A host `routing.resolve` supplied offers no page sign-in (`HostedChrome.signIn` false, `session/signin/start` 403 `MOSTRA_HYGIENE_ORIGIN_REFUSED`).
- **Viewers.** Past `bounds.newAnonymousViewers` from one address on one route, a visitor still views and answers, metered under one pooled viewer key. A hosted draft's `draft.changed` events carry each field's digest, never its value.
- **Review.** Past `threadsPerArtifact` or `commentBytesPerArtifact` (text and anchors, in bytes), a new thread or comment is 507 `MOSTRA_REMOTE_STORAGE_FULL`; a crop the owner sends is kept only as a PNG of at most `cropBytes` whose layout checks out (signature, `IHDR` first, whole chunks, `IEND` last, 1 to 16,384 pixels a side).
- **Unread answers.** An answer making no progress to its reader for `slowReaderSeconds`, or past `pendingBytesPerClient` of a client address's stalled answers (the largest first), drops its connection. An answer whose reader is reading never counts toward its address's bound, so one person's stalled answers never cost a colleague at the same address theirs.

### 18.5 Sign-in and the authorization server

On the API origin (D165 items 8, 10; VERIFIED_FACTS, WP-28):

```text
/.well-known/oauth-authorization-server        RFC 8414 metadata
/.well-known/oauth-protected-resource/host     RFC 9728, resource "https://api.example/host"
/.well-known/oauth-protected-resource/mcp      RFC 9728, resource "https://api.example/mcp"; scopes_supported ["mostra"]
/oauth/authorize   /oauth/token   /oauth/device   /oauth/register   /oauth/revoke
/signin/<provider>/callback                    an identity provider's return
/signout                                       signing out of the API origin (MT-06): GET a page, POST the sign-out
```

- **Metadata** advertises `issuer`, `code_challenge_methods_supported: ["S256"]`, the grants `authorization_code`, `refresh_token` and `urn:ietf:params:oauth:grant-type:device_code`, `token_endpoint_auth_methods_supported` with `none`, `client_id_metadata_document_supported: true`, a `registration_endpoint` (Dynamic Client Registration), `authorization_response_iss_parameter_supported: true` and `scopes_supported: ["mostra", "offline_access"]`.
- **Consent.** The authorization server shows its own consent page for every client an account hasn't approved, naming the client (a registered or metadata-document client's name marked unverified), its redirect host and what `mostra` grants. Consent is kept per account and client ID, is revocable, and is never skipped because an identity provider skipped its own. First-party clients (the hosted shells and the CLI) are named as themselves.
- **The device grant's page** says that approving links a machine to the account and to continue only if the person started it there. A new instance link appears in `remote/status` and as the hosted event `instance.linked`.
- **Tokens** are opaque, stored as SHA-256 hashes, and bound to their resource (audience) and account. Access tokens last an hour. Refresh tokens rotate on every use; for 30 s after a rotation the old token returns the same successor, so a client's parallel refreshes don't collide, and a reuse after that revokes the grant. Every endpoint answers within 10 s.
- **Client ID Metadata Documents** are fetched over `https` only, after resolving the name and refusing loopback, private, link-local and metadata addresses on every connection, with no redirects, at most 64 KiB and 5 s, and cached as their headers allow.
- **Redirect URIs** match exactly, except that the port is ignored for `http://127.0.0.1`, `http://[::1]` and `http://localhost` (RFC 8252 §7.3). Registered clients never used for 30 days are removed.
- **Identity providers** sit behind a port: `IdentityProvider` is `{ id, label, button?, verifies?, authorize(state, pkce) → URL, callback(params) → SignInIdentity }`. Built-in adapters for OpenID Connect and GitHub are configured in `identityProviders` (`{ id, kind: "oidc" | "github", issuer?, clientId, clientSecretFile, label, button?, claims? }`; `button`: MT-09); others come from the operator module. A `SignInIdentity` is `{ provider, subject, email?, emailVerified?, name?, facts? }`, where `facts` carries what a provider tells (an account's age, for an operator's policy). `accounts.resolve` maps it to an account (§18.6).
- **As built (MT-03, D169).** GitHub's `facts` are `login`, `createdAt` and the public counts `publicRepos`, `publicGists` and `followers` from the same `GET /user` answer (each only when GitHub gives a non-negative integer). An `oidc` entry's `claims` (1 to 8 names of letters, digits and `_.:-`, at most 64 characters each; on any other kind `MOSTRA_REMOTE_CONFIG_INVALID`) names ID-token claims that go into `facts` under their own names when the token carries them, each value at most 4 KiB as JSON (a Google Workspace account's domain, `hd`); without `claims` an `oidc` identity carries no `facts`. `verifies: { label }` says a provider verifies the names it gives and what the sender line calls it ("verified with Acme": 1 to 64 characters, shown as text; anything else counts as no verifier); the built-in providers verify under their `label` (GitHub's default "GitHub"), the development one never. The verifier is recorded on the sign-in identity each time its provider links or signs in the person (DATA_MODEL §7.1), and the sender line reads the account's first identity's recorded verifier, never the configuration now, so renaming or retiring a provider changes no verified name. An identity linked before the record existed takes, once at the server's next start, the verifier the configuration then names for its provider.
- **As built (MT-06, D177 items 1 to 3).** `POST /signout` ends the browser's sign-in on the API origin, its `browser_session` row and its cookies, from the origin's own pages (their exact `Origin` and a CSRF token derived from the session, form field `csrf`) or from an `operatorClients` client's own pages (their `Origin` exactly its metadata document's origin, with `client_id`); from anywhere else, with another session's token, or without one while a session is live, 403, and nothing ends. Its form takes `next` (a path of the API origin to continue at), and OpenID Connect RP-Initiated Logout 1.0's `client_id`, `post_logout_redirect_uri` and `state`: the person goes back to `post_logout_redirect_uri` with `state` only when it exactly equals an entry of the client's `post_logout_redirect_uris` (in its metadata document, or its registration, which takes at most ten, registrable as redirect URIs are), and otherwise to `GET /signout`, which says "You're signed out" with a way back to `next`; `next` and every path of the origin a page draws is one with no tab, newline, other control character or backslash, which a browser's URL parser drops or reads as `/` (`localPath` in `@mostra/themes`). A form from another site may come without the session's `SameSite=Lax` cookie: the cookie is cleared all the same, and its row expires and is swept (DATA_MODEL §7.1). `GET /signout[?client_id&post_logout_redirect_uri&state&next]` ends nothing: signed in, it is a page with one button posting the same form; signed out, it says so, or sends the person straight back to a valid `post_logout_redirect_uri`. Every page of the API origin that shows who is signed in (the sign-in page reached with a session, the device page, the consent page and "Answer as yourself") carries "Signed in as Ada · Sign out", posting to `/signout` with `next` the page itself. `prompt` on `/oauth/authorize` takes `login` (the sign-in page whatever the browser's session; only a sign-in at or after the request continues it) and `consent` (consent asked again, for a page's sign-in "Answer as yourself"), alone or together; any other value is refused with `invalid_request`. A sign-in replaces the browser's session, its old row going in the same transaction. The metadata adds `end_session_endpoint` (`<API origin>/signout`) and `prompt_values_supported: ["login", "consent"]`.
- **As built (MT-05, D176).** GitHub's adapter asks for `user:email` and reads `GET /user/emails` beside `GET /user`: the address GitHub marks `primary` and `verified` is the identity's `email`, with `emailVerified: true`; without one, the public address `GET /user` gives, unflagged, or none. A token whose granted `scope` lacks the address scope, and a list that fails, takes longer than 3 s or runs within half a second of the provider's 8 s bound, give no verified address and never fail the sign-in. The server's directory keeps no sign-in's address (`identity.email` is never written; directory migration 7 cleared the ones written before): the operator module receives it through `accounts.resolve`. A metadata-document client named in `operatorClients` (`clientId` the document's `https:` URL on a host name, neither an address nor on a user-content domain, written as the URL normalizes it and matched against a client's normalized `client_id`; `name` 1 to 64 characters as `appearance.name`; at most 16, none twice) is named on the consent page by its configured name as the server's own ("this server's own app"), never unverified; its document is fetched and checked as any other's, and its consent is asked once per account like any client's.
- **Clients:** the CLI (the device grant, a public client), MCP clients (Client ID Metadata Documents or registration, authorization code with PKCE), and each hosted shell (a first-party public client per user-content domain).
- **As built** (WP-30, D167 items 3, 10, 11). Each hosted shell's client ID is `<shell origin>/_mostra/signin`. Registered clients are `mcl_…`, public, with at most ten redirect URIs (`https:`, or loopback `http:`). Authorization codes live 60 s and go at their first presentation; a viewer's code is redeemed only through its route's `session/signin`. The browser's sign-in on the API origin is a 7-day session (`__Host-` there), and consent is a form the API origin's own `Origin` and a CSRF token carry. Sign-in pages: `/signin/<provider>/start?next=…`, `/signin/<provider>/callback`, `/signin/<provider>/name` (the development provider), `/signin/return?step=…` (a first sign-in step's return, `mostra_return` on the step's URL, at most three steps). The OpenID Connect adapter takes `https:` issuers only; GitHub's subject is the numeric user ID.

As built (MT-08, D189 items 4 and 5):
- **The device page** is two steps: `GET /device` and its code form (a code in the query shown under a warning to continue only if the person started it), then a confirmation naming the machine (`mostra_name`, without control or format characters, at most 64 characters) and how long ago it asked, with an unticked `default` box; only that box makes the machine the account's default. Codes are found by an index; `POST /oauth/device` answers 429 `slow_down` past `deviceCodesPerIp` and 503 `temporarily_unavailable` past `deviceCodesLive`; wrong codes past `deviceCodeGuesses` answer 429 with `Retry-After`.
- **`/oauth/authorize`**: a `state` over `oauthStateBytes` is refused with a 400 page; a registered or metadata-document client's errors before the person acted are a 400 page, never a redirect, and `GET /signout` without a session sends such a client nowhere. A metadata document the server won't fetch is refused in general words. The development provider's name page answers only a development provider (404 otherwise).

### 18.6 Operator ports

An operator module is an ES module whose default export receives the server's handle and returns the ports it implements. Its types are exported by `@mostra/protocol` (`@mostra/protocol/operator`), so an operating layer imports nothing else of Mostra (invariant 11, D165 items 9, 11).

```ts
type OperatorModule = (server: ServerHandle) => OperatorPorts | Promise<OperatorPorts>;
interface OperatorPorts {
  limits?: { check(q: { account: string; home: string; artifact?: string; operation: LimitOperation; quantity?: number }):
      Promise<{ allowed: true } | { allowed: false; code: string; message: string; retryAfterMs?: number }> };
  metering?: { record(batch: { batchId: string; from: string; to: string; counters: MeterCounter[] }): Promise<void> };
  accounts?: {
    resolve(identity: SignInIdentity): Promise<{ account: string; name?: string; status: "active" | "suspended" }
      | { step: { url: string } } | { refused: { message: string } }>;
    authenticate?(bearer: string): Promise<{ account: string; scope: string[] } | null>;   // on /host, /mcp and /files
    status?(account: string): Promise<"active" | "suspended">;
  };
  abuse?: {
    report(r: { routeId: string; artifactId: string; home: string; versionId?: string; reason: string; detail?: string; at: string }): Promise<void>;
    pushed?(v: { routeId: string; artifactId: string; home: string; versionId: string; manifest: unknown; read(path: string): Promise<Uint8Array> }):
      Promise<{ quarantine?: { reason: string } } | void>;
  };
  policy?: {
    link(q: { account: string; home: string; routeId: string; artifactId: string; tokenId?: string }): Promise<{
      interstitial?: { kind: string; message?: string }; maxTtl?: string; idleExpiry?: string;
      afterSubmit?: string; footer?: string; madeWith?: { show: boolean; href?: string } }>;
    chatHost?(client: { name: string; redirectHost?: string }): Promise<ChatHostPolicy | null>;   // D160, over config's chatHosts
  };
  routing?: { resolve(host: string): Promise<{ shell: { domain: string } } | { route: { home: string; routeId: string } } | null> };
  events?: { deliver(e: { eventId: string; kind: "submission.accepted" | "version.pushed" | "run.ended" | "roster.completed" | (string & {});
      account: string; home: string; routeId: string; artifactId: string; at: string; payload: unknown }): Promise<void> };
      // payload: submission.accepted carries the submission's Results (§8); version.pushed { versionId, number };
      // run.ended { runId, action, status }; roster.completed is WP-31's
  invitations?: { send(invitation: Invitation): Promise<void> };   // WP-31 (D168 item 9); no mailer ships
  authoring?: { prepare(q: AuthoringPrepareQuery): Promise<AuthoringPrepareAnswer | null> };   // MT-09
}
type LimitOperation = "share" | "version.push" | "link" | "view" | "submit" | "run" | "run.wait" | "call" | "mcp.call" | "storage";
interface ServerHandle {
  // Every target names a hosted route: an artifact ID, and a version ID (derived from it, D89), can repeat across
  // homes when a project is copied, so a bare ID would reach every tenant hosting it.
  quarantine(target: { routeId: string } | { routeId: string; versionId: string }, reason: string): Promise<void>;
  release(target: { routeId: string } | { routeId: string; versionId: string }): Promise<void>;
  pause(routeId: string, reason: string): Promise<void>;
  resume(routeId: string): Promise<void>;
  suspendHome(home: string, reason: string): Promise<void>;
  resumeHome(home: string): Promise<void>;
  revokeLinks(routeId: string): Promise<number>;
  revokeLink(tokenId: string): Promise<void>;
  drainHome(home: string): Promise<void>;       // close it and refuse to reopen it, to move it between data directories
  releaseHome(home: string): Promise<void>;     // serve it again
  restored(home: string): Promise<void>;        // a restore from a backup: rotate its incarnation (§18.2)
  remove(routeId: string): Promise<void>;      // deletion: explicit, never part of another action
}
```

- **Time limits and failures.** `limits.check`, `policy.link` and `routing.resolve` answer within 2 s, and the server may cache an answer as long as the operator says. When `limits` doesn't answer, `share`, `version.push`, `link` and authoring fail closed with 503 `MOSTRA_REMOTE_OPERATOR_UNAVAILABLE`, while `view`, `submit`, draft writes and relayed actions (`run`, `run.wait`, `call`) proceed (D165 item 9). `accounts.resolve` has 5 s; past it, sign-in fails with the same code and existing sessions keep working. `abuse.pushed` has 30 s and never blocks serving: its answer can quarantine the version afterwards.
- **At least once.** `metering.record` and `events.deliver` are retried with backoff until they succeed, idempotent by `batchId` and `eventId`. The server keeps what it hasn't delivered across restarts, and logs any gap it had to drop.
- **Counters** (`MeterCounter`, `{ name, account, home?, artifactId?, value, dimensions? }`): `views` (with a monthly pseudonymous `viewerKey`, an HMAC under a key rotated each month, never an identity), `submissions`, `requests`, `bytes.stored`, `bytes.egress`, `relay.messages`, `mcp.calls` (with the client's `clientInfo` name, D148) and `home.activeSeconds`. MT-03 (D169) adds `bytes.held`, a level rather than a sum: the client bytes a home holds, each file once however many of its versions name it (`home_file`), sent in the window after it changes (0 once when nothing is left), and for every home holding anything at the first window after a start and once a day; `bytes.stored` keeps summing uploads. A window's counters go out in batches of at most 1,000, each with its own `batchId`.
- **Windows** (MT-06, D177 item 6). A window lasts `metering.windowSeconds` (§18.1, 60 by default) and starts on a multiple of its length since the epoch, so no window straddles an hour; a batch's `from` and `to` are its window's boundaries, but for the window a start begins in and the one a stop ends in, which are the part of their aligned window the server ran (a stop or a flush past a boundary closes the window at that boundary first). A counter added after a boundary first closes the window that ended there; a window the process missed whole (its machine asleep) is never sent, and the next starts on the boundary it wakes in. `home.activeSeconds` carries a window's part of a second to the next, so a span's seconds sum the same whatever the window.
- **An operator's pause** can't be resumed by the owner: `artifact/pause` from the owner answers 403 `MOSTRA_REMOTE_PAUSED_BY_OPERATOR` for it.
- **No-op defaults:** `limits` allows; `metering` and `events` discard; `accounts` uses the server's own account table with no step and accepts no outside credential; `abuse` does nothing; `policy` adds nothing beyond configuration; `routing` serves only the server's own labels. A label `routing` supplies is recorded like the server's own: never given to another home.
- **As built** (WP-30, D167 items 1 to 9). The types and their Zod schemas are `@mostra/protocol/operator`, with `OPERATOR_REVISION` (`2026-11-08`), `OPERATOR_TIME_LIMITS` and `defineOperator`; every answer is checked against its schema, and a refused one counts as no answer. Additive to the sketch above: `identity?: { providers(): IdentityProvider[] | Promise<…> }`, asked at every sign-in (2 s); `routing.resolve`'s shell answer names its home (`{ shell: { domain, home } }`), an unknown label under a configured domain is asked too, and `routing.linkHost?({ account, home, routeId }) → host | null` chooses where a new link is minted; every `OperatorEvent` carries `label`; any answer may carry `cacheForMs`. An event's ID is `<home>:<incarnation>:<cursor>`. `viewerKey` is computed over the account, the route's anonymous key, or a named link's viewer. A change to `domains` takes a restart, which keeps every hosted session.
- **As built (MT-09, D190 items 15, 19).** `home.activeSeconds` counts the seconds a home works: from a request that carries work (a push, an authoring call, a relayed run or call, a view, a submission, a state change) until `homes.idleCloseMinutes` passes with no other, and while it serves an open page (marked every 10 s, whatever the window); a request counts once its home opened, and the server's own errands (an operator's handle, an event it writes, an invitation's link) never count; the binding's heartbeat (`mostra/ping`) counts neither as work nor as `relay.messages`, so an idle connected owner adds at most one idle window after its last work. `LimitAnswer`'s refusal takes `limit?: { name, unit, limit, used, requested }` (additive), which the server writes into the refusal's message in plain units and carries as `Diagnostic.limit`. `ServerHandle.openHomes(): Promise<number>` is how many hosted homes this process holds open, the count `/health` no longer shows.
- **As built (WP-20, #167).** `LinkPolicy.performance` (`{ report: boolean }`, additive; off unless the operator asks) gives the hosted shell's ticket `HostedChrome.performance: true`, and the shell then sends one report per page, after the page says it is ready: `POST /a/{routeId}/_mostra/performance` (`PerformanceReport`: `{ versionId, loadMs, errors }`, the time from the shell's page starting to the page's `mostra/ready`, whose params now carry `errors`, the page's uncaught errors and unhandled rejections by then), behind the shell session, its CSRF token and the shell's own `Origin`. The server takes one per shell session for a version of the route (204 for every other, and for any without the policy), counts it as `page.loads` (`dimensions: { versionId, bucket }`, the bucket the first of `PERFORMANCE_BUCKETS_MS`, 25 to 10,000 ms, not exceeded, else `+Inf`) and `page.errors` (`dimensions: { versionId }`, the errors), and keeps nothing: no report, address, session or viewer key.
- **As built (MT-09, an operator's request, D190 item 24).** `authoring.prepare` is asked, within `OPERATOR_TIME_LIMITS.authoring` (2 s), when a chat app's authoring request through `/mcp` finds no machine to take it (MT-08's routing answers `MOSTRA_REMOTE_NO_INSTANCE` or `MOSTRA_REMOTE_AUTHORING_OFF`): `AuthoringPrepareQuery` is `{ account, home, reason: "new-page" | "page-machine-away", linkId?, method, client? }`, `linkId` the instance link that holds the page for `page-machine-away`. Its answer is `{ readyWithinMs }` (1 to 600,000, the wait capped by the setting below) or `{ busy: { retryAfterMs (1 to 600,000), message? } }`; `null`, no answer and an answer its schema refuses (logged `operator.no_answer` or `operator.answer_refused`, port `authoring`) leave the refusal as it was. With `readyWithinMs` the request waits, without polling, for the home's sessions to change (an owner's binding opening or closing) until a machine takes it by the same routing, at most `readyWithinMs` and `relay.authoringWaitMs` (0 to 60,000, 30,000 by default; 0 waits never); a machine that doesn't come, a 0 setting and `busy` refuse with `MOSTRA_REMOTE_AUTHORING_BUSY` (error, retryable), whose `Diagnostic.retryAfterMs` (additive) is the operator's, or 15,000 ms for a wait that ran out, and whose message is the operator's when it gave one, as text. Only a request that may still get a machine asks: a new page, or a page whose machine is linked and builds chat apps' pages but isn't connected (a page whose machine is no longer linked, or no longer builds them, keeps its refusal). Requests of one home and reason (and page machine) that find no machine together share one question and one start, whose wait runs from the operator's answer, however late a request joins it; one request asks at most once and waits at most once for all the calls it routes; a request whose client goes away stops waiting at once and leaves no listener; a waiting request stays counted against `bounds.mcpRequestsPerAccount`. A machine the person chose that connects during the wait takes a new page, as routing always gives it. No early `authoring.warm` call is made.
- **As built (MT-03, D169).** `LimitQuery.versionId` (additive) names the version on `version.push` and `storage`, the same in every round of one push (an owner uploads the files a round named missing and pushes again), so an operator counts each version once; MT-08 adds `LimitQuery.outputDigest` beside it, the output the push names: a version rebuilt with another output (a build isn't byte for byte reproducible) pushes as another output of the same version once the first push was left (ten minutes after its last round), so an operator counts stored bytes by version and output; `quantity` is 1 for `version.push` and the client bytes for `storage`. `limits` is asked for `run`, `run.wait` and `call` as §18.3 says. `policy.link`'s `idleExpiry` is judged from the link's last use before this visit: the latest of its minting, its last view (a frame ticket, D104) and its other sessions' activity (an open page's requests, written at most hourly), the session asking for the ticket left out. So a fresh visit to an idle link answers 410 `MOSTRA_HYGIENE_TOKEN_REVOKED` and revokes it, and a page open and in use keeps its link. `IdentityProvider.verifies` and the providers' `facts` are §18.5's.

As built (MT-08, D189 item 11): `events.deliver` keeps its order per home, not across the server; a delivery of `events` or `metering` the operator refuses for good is set aside and holds back nothing: one its port rejects with `OperatorRefusal` (`@mostra/protocol/operator`, any thrown value whose `permanent` is `true`) at once, and one it refuses five times while it takes the port's other deliveries (never while it takes none: an operator that is down keeps everything waiting, as before); `ServerHandle.setAside()` lists them (`SetAsideDelivery`: `id`, `port`, `home?`, `kind?`, `attempts`, `setAsideAt`, `reason`) and `redeliver(ids?)` sends them again in their places, both optional on the handle's type; `Invitation.sender.handle` (additive) is the handle the sender's provider verified; `views` past `bounds.newAnonymousViewers` carry one pooled `viewerKey` per address and route.

### 18.7 CLI

Additive to §9 (D165 item 15). Help text is drafted with Mirza (D149).
- `mostra login [<server>]` prints the verification address and code (on stderr, or one `--json` event), waits for the person, and links this home, rebinding its instance link when the home already has one for that server. `mostra logout [<server>] [--forget]` revokes the grant and removes the token, and keeps the instance link, so the artifacts it owns stay its own at the next sign-in; `--forget` also drops the link ID, after which this home owns none of the artifacts it shared there.
- `mostra share <artifact> --cloud [<server>] [--scope …] [--viewer <ref>] [--ttl <d>]` hosts the artifact and prints the hosted link. `mostra share list` and `share stop` include cloud shares.
- `mostra pause <artifact> [--reason <text>]` and `mostra resume <artifact>` (WP-30).
- `mostra status` reports each linked server (`remote/status`).
- `mostra-runtime server` (§18.1) is the remote server's entry, in the runtime bundle and the container image.
- Organization homes add `--org`, `--personal`, `--private`, `access`, `adopt` and `release`, and `--cloud` reads of artifacts the instance doesn't own (§18.10, D170; WP-34 and WP-35).

### 18.8 Remote MCP

`https://api.example/mcp` serves `@mostra/mcp`'s `createMcpServerFactory` (D164) over Streamable HTTP, statelessly, for `2026-07-28` and the 2025 revisions, behind the authorization server (§18.5). A request without a valid token for the resource `https://api.example/mcp` answers `401` with `WWW-Authenticate: Bearer resource_metadata="…"`; a token missing a scope answers `403` with `error="insufficient_scope"`. The server's ports for the factory:
- **`McpInstance`:** the account's hosted home for `artifact_list`, `artifact_wait`, `artifact_results`, `artifact_open`, `state_get`, `state_patch` and `live_push`; the account's default owner instance, through `port/relay.author`, for `artifact_create`, `artifact_verify` and `artifact_publish` (a publish there also pushes the version and shares it to this server). With no default instance connected these answer `MOSTRA_REMOTE_NO_INSTANCE`.
- **`McpWorkspace`:** the default owner instance's own workspace (`MOSTRA_MCP_WORKSPACE`), through `port/relay.author`.
- **`McpDocs`:** the bundled reference. There is no `McpBrowser`.
- **`artifact_open`** returns the hosted link.

The tool set and its schemas are the `mcp-tools` bundle (D32); a remote tool of its own would join the bundle additively. `onClient` reports each client's `clientInfo` to `metering` (D148). How a page renders and what a quota message may say in a chat host is a policy per host (D160).

As built (WP-30, D167 item 16): `port/relay.author { method, params }` carries `RELAY_AUTHOR_METHODS` (`artifact/create`, `artifact/verify`, `artifact/publish`, `artifact/get`, the workspace's `workspace/root`, `allocate`, `read` and `apply`, and `verify/screenshot`, and from WP-17 `workspace/fingerprint` (`{ dir } → { fingerprint? }`, a directory's fingerprint for #157's runs), and from WP-20 `review/crop` (`{ artifactId, versionId, threadId, viewId, viewerId, anchor, draft, state, viewer?: { owner: true } | { owner: false, name? }, live?: { key, revision, value, at }[] } → { png, width, height }`: a hosted page's comment's crop, rendered by the owner's host's `capture` port or its verify runner from the answers sent, and kept in the owner's own `blobs/`, so the results it imports name a crop that exists; a hosted home's crop waits while its owner is away, and Submit waits for it only while the owner is connected, D183 item 4)); the owner confines every path to its MCP workspace and reads screenshots only from its own verify cache. Without a connected default instance these answer `MOSTRA_REMOTE_NO_INSTANCE`. An access token for `/mcp` opens nothing on `/host` or `/files`, and the reverse. `@mostra/mcp` exports `createAuthorizedEndpoint` for it and the bundled reference (`docs.ts`).

As built (WP-17, D175 item 8, D160): the app-only tools act on the hosted home as the reading tools do; a view opened through a hosted link without a viewer acts as the token's account (kind `account`), and its runs and calls go to the owner through the relay as a hosted page's do. A hosted home answers `app/page` with a page it makes itself, from the version's own client files with Mostra's bundled exporter in a child process, one at a time per version, and keeps written once beside its ledger (`pages/<versionId>.json`, `{ html, meta }`), so the page is the published version's and nothing an owner sends, and it shows while the owner is offline. A quarantined artifact or version answers `MOSTRA_REMOTE_UNDER_REVIEW`, judged again once the page is made; a removed one `MOSTRA_ARTIFACT_VERSION_NOT_FOUND`, its page removed with it, and one made while it was removed is never kept. Per chat host (D160), `RemoteServerConfig.chatHosts` is keyed by the host name an OAuth client redirects to (`claude.ai`), in any case, each value a `ChatHostPolicy`; an entry that isn't one, or a key that isn't a host name, is logged (`server.chat_host_ignored`) and left out, as the release before took any value (D32). The operator's `policy.chatHost({ name, redirectHost })` answers first, then the entry of any host the client's redirect URIs name; an answer is kept a minute per client, and a client that can't be read now keeps its last one; `render: "link"` serves that client no MCP Apps parts (`McpServerOptions.apps: false`), and the default is `app`.

As built (MT-08, D189 items 2, 3 and 11): `/mcp` takes one JSON-RPC message per request (a batch answers 400 before any `limits` call), at most `mcpRequestsPerAccount` at once per account (429 with `Retry-After`), and ends a stream (`subscriptions/listen`) its client left. Authoring goes, per request, to the machine that holds the page (by its directory, which the server records per link, or its hosted route), else for a new page to the account's default machine in `full` mode, else to a connected `browser` machine; else `MOSTRA_REMOTE_AUTHORING_OFF` or `MOSTRA_REMOTE_NO_INSTANCE`. A `browser` machine refuses, before anything builds, a page with server functions or actions, live sources, demo builds or terminals, plugins, a package outside the kit's pins, a stylesheet's `@plugin` or `@config`, a reference the build or the type check would read outside the page's own directory, or a template that brings one (`MOSTRA_REMOTE_PAGE_RUNS_CODE`), installs with scripts held, authors in a workspace inside its home, and renders verify and crops through an egress guard that refuses loopback, private, link-local and metadata addresses. `workspace/root` answers a description, never the owner's path.

### 18.9 Teams on a remote server

As built by WP-31 (D168 item 9), on what D165 item 16 reserved:
- the team hooks (§2.3) and `FieldMeta.updatedBy` work on hosted pages as on local ones; a hosted home's owner is its signed-in owner account;
- `submitted:all` and `submitted:<N>` (§6) answer on the owner instance from the events it follows, once every submission a completion names is imported;
- a hosted artifact's roster is its hosted home's: `roster/add`, `roster/remove` and `roster/get` on the owner act there, `roster/add` asks `limits` for `link` with the number of links, and `share/start { via: "remote", respondents: { ref, name?, email? }[] }` answers `respondents: { ref, link }[]` beside the share's own link (`respondents` needs `via: "remote"` and excludes `viewer`);
- `events.deliver` gains `roster.completed` (`payload: { round, respondents, submissions: { ref, submissionId }[] }`);
- `invitations.send(Invitation)` receives one invitation per respondent with an email whom the roster added or gave a new link: `Invitation` is `{ invitationId, account, home, routeId, label, artifactId, title, respondent: { ref, name?, email }, sender: { name?, verifiedBy? }, url, expiresAt?, at }`, at least once and idempotent by `invitationId` (`<home>:<tokenId>`), queued by token and given its `url` when handed over; an invitation whose link stopped working meanwhile is dropped. No mailer ships.

### 18.10 Organization homes

Homes an organization owns (D170; the design, its candidates and its journeys are [rounds/ORGANIZATION-HOMES.md](rounds/ORGANIZATION-HOMES.md)). WP-33 builds the server's side and the operator contract, WP-34 the owner's link and the CLI, WP-35 reads across members and adoption. Each may settle finer shapes under D123 and records them here, additively. Everything is additive within the host protocol's revisions and `OPERATOR_REVISION` `2026-11-08`.

- **Words.** The **owning account** of a home is a person or an organization (`account.kind`). The **actor** is the account a credential names. A **member** is a person on an organization home's member list, with a role (`member` or `admin`). An organization's account has no sign-in identity.
- **Rights.** Every member *reads* every artifact of the home, except one whose access is `private`, which only its owner member and admins read and which is listed for no one else. The member whose instance owns an artifact, and admins, *manage* it. Only the route's owner link *runs* it. On a person's own home the actor is the owning account and has every right, as before. One function decides every call from one table of method to right.

| Right | What it covers on a hosted home | A member, on an artifact their instance owns | A member, on a colleague's artifact | An admin | The owning account's own credential |
|---|---|---|---|---|---|
| **Read** | `artifact/list`, `artifact/get`, `results/*`, `wait`, `events/*`, `state/get`, `roster/get`, `hosted/links` | yes | yes, unless the artifact is `private` | yes | yes |
| **Manage** | `view/url`, `view/rotate`, `view/revoke`, `roster/add`, `roster/remove`, `state/patch`, `live/push`, `artifact/pause`, `artifact/access`, `artifact/release`, `share/stop`'s revocation | yes | no: `MOSTRA_REMOTE_ROLE_DENIED` | yes | yes |
| **Run** | `hosted/push`, the `submissions` and `relay` ports, `hosted/submission`, relayed authoring | yes: it is the owner link | no: `MOSTRA_REMOTE_NOT_OWNER_INSTANCE`, naming the owner | only on what its own instance owns | only on what its own instance owns |
| **Share something new** | the first `hosted/push` of an artifact ID the home doesn't host | yes | | yes | yes |
| **Adopt** | `hosted/adopt.*` | its own artifacts, on another of its machines | only one its owner released | yes | yes |
| **Change members, suspend, remove** | never a protocol method: the operator's handle only | no | no | no | no |

#### The operator contract (`@mostra/protocol/operator`), additive

```ts
// ── organizations and their members ─────────────────────────────────────────────────────

/** A member's role on an organization's home (INTERFACES §18.10). */
export type HomeRole = "member" | "admin";

/** One member of an organization's home: a person's account and their role. */
export interface HomeMember {
  /** The person's account, as `accounts.resolve` names it. Made in the directory if it isn't there yet. */
  readonly account: string;
  readonly role: HomeRole;
}

/** The schema the server checks a member against. */
export const HomeMember: z.ZodType<HomeMember> = z.object({
  account: z.string().min(1).max(128),
  role: z.enum(["member", "admin"]),
});

/** An organization: an account no one signs in as, and the hosted home it owns. */
export interface OrganizationHome {
  /** The organization's account, the operator's own ID. Never an account a person signs in as. */
  readonly account: string;
  /** The name its pages show as their sender, as text. */
  readonly name: string;
  /** A lower-case name unique on this server, which `mostra login --org` takes. */
  readonly handle?: string;
  /**
   * Who verified the name, as the sender line says it ("verified by acme.example"): 1 to 64
   * characters, shown as text. Absent: the name is shown as not verified. Recorded on the home,
   * so it changes only when the operator sets it again.
   */
  readonly verifiedBy?: string;
}

/** The schema the server checks an organization against. */
export const OrganizationHome: z.ZodType<OrganizationHome> = z.object({
  account: z.string().min(1).max(128),
  name: z.string().min(1).max(256),
  handle: z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/).exactOptional(),
  verifiedBy: z.string().min(1).max(64).exactOptional(),
});

/** One instance linked to a home, as the handle and `hosted/links` report it. */
export interface InstanceLinkInfo {
  /** The link (`lnk_…`). */
  readonly linkId: string;
  readonly home: string;
  /** Whose machine it is. */
  readonly account: string;
  /** The machine's name, as it gave it. */
  readonly name: string;
  /** Whether it is its account's default instance on this home. */
  readonly default: boolean;
  readonly linkedAt: string;
  readonly revokedAt?: string;
  /** Whether a binding of it is open now. */
  readonly connected: boolean;
  /** How many hosted routes it owns. */
  readonly routes: number;
}

// ── additions to existing types (every field optional) ──────────────────────────────────

export type LimitOperation = /* … as today … */ | "adopt";

export interface LimitQuery {
  // … as today: `account` is the account that owns the home (a person, or an organization) …
  /**
   * The member who caused the operation, on `share`, `version.push`, `storage`, `link`, `mcp.call`
   * and `adopt` in an organization's home. Absent when a viewer caused it, and when the owning
   * account acted itself.
   */
  readonly actor?: string;
}

export interface MeterCounter {
  // … as today …
  /** The member whose instance or client was counted, on `mcp.calls`, `bytes.stored` and `relay.messages`. */
  readonly actor?: string;
}

export interface PushedVersion {
  // … as today …
  /** The member whose instance pushed the version. */
  readonly actor?: string;
}

export type OperatorEventKind = /* … as today … */ | "artifact.adopted";

export interface OperatorEvent {
  // … as today. `artifact.adopted` carries
  //   { from: { linkId, account }, to: { linkId, account } } …
  /** The member who caused it, on `version.pushed` and `artifact.adopted`. */
  readonly actor?: string;
}

export interface Invitation {
  // … as today: `sender` is the home's sender, an organization's name and verifier on its home …
  readonly sender: {
    readonly name?: string;
    readonly verifiedBy?: string;
    /** On an organization's home: the member responsible for the page, while they are a member. */
    readonly member?: { readonly name?: string; readonly verifiedBy?: string };
  };
}

export interface LinkPolicy extends Cacheable {
  // … as today …
  /** On an organization's page: `false` hides the member under the organization's name. Absent: shown. */
  readonly showMember?: boolean;
}

export interface AuthenticatedCredential {
  // … as today …
  /**
   * The home the credential acts on, when it isn't `account`'s own: an organization's home that
   * `account` is a member of. The server checks the membership at every use.
   */
  readonly home?: string;
}

export interface ServerHandle {
  // … as today …
  /**
   * Makes an organization's account and the hosted home it owns, or updates its name, handle and
   * verifier. Idempotent by `account`. Refused for an account a person signs in as, and for a
   * handle another home holds.
   */
  setOrganization(org: OrganizationHome): Promise<{ readonly home: string }>;
  /** Replaces a home's whole member list. Whoever it omits is removed, as by `removeMember`. */
  setMembers(home: string, members: readonly HomeMember[]): Promise<void>;
  /** Adds a member, or changes their role. */
  setMember(home: string, member: HomeMember): Promise<void>;
  /**
   * Removes a member. When it resolves, their grants on the home are revoked and their bindings to
   * it are closed. Their artifacts stay hosted and wait for an adopter.
   */
  removeMember(home: string, account: string): Promise<void>;
  /** The home's members now. */
  members(home: string): Promise<readonly HomeMember[]>;
  /**
   * Gives a home to another account that owns none: a person's home to an organization (the person
   * becomes an admin member), or back to a person who is its only member. No route, label, link,
   * draft or submission changes. The person's machines keep their links; their chat-host grants on
   * the home are revoked, to be approved again.
   */
  transferHome(home: string, toAccount: string): Promise<void>;
  /** The instances linked to a home. */
  instanceLinks(home: string): Promise<readonly InstanceLinkInfo[]>;
  /**
   * Revokes one linked instance: its grants are revoked and its binding closed. The artifacts it
   * owns stay hosted and wait for an adopter, or for the same machine to be linked again.
   */
  revokeInstanceLink(linkId: string): Promise<void>;
}
```

What does not change: `OPERATOR_REVISION`, every time limit, `AccountResolution`, `LinkQuery`, `RoutingAnswer`, `AbuseReport`, `MeterBatch`.

#### The host protocol

**On a hosted home** (additive to INTERFACES §18.2):

```text
mostra/initialize   → InstanceInfo gains  owner?: { account, kind: "person" | "organization", name?, handle? }
                                           role?:  "member" | "admin"
artifact/list, artifact/get
                    → each artifact gains  hosted?: { routeId, owner: InstanceLink, access: "organization" | "private", released?: boolean }
hosted/links        {} → { links: InstanceLink[] }                       (read)
hosted/link.revoke  { instanceId } → {}                                  (its own account, or an admin)
artifact/access     { artifact, access: "organization" | "private" } → { access }   (manage)
artifact/release    { artifact, released: boolean } → { released }       (manage)
hosted/adopt.begin  { artifactId } → { routeId, owner: InstanceLink, versions: { versionId, number, outputDigest }[] }
hosted/version      { artifactId, versionId } → VersionPush              (only between begin and commit, and for the owner link)
hosted/adopt.commit { artifactId, from: string } → { routeId, deliveries: number, runs: { moved: number, left: number } }
hosted/submission   { submissionId } → SubmissionEnvelope                (the route's owner link, and its adopter between begin and commit)

GET https://api.example/files/<sha256>      the bytes of a client file this home holds; the binding's bearer token;
                                            404 for a file the home doesn't hold, whatever the server stores
```

`InstanceLink` is `{ instanceId, name, account?: { id, name? }, default, connected, linkedAt, revokedAt? }`.

**On the owner's own instance** (additive to INTERFACES §18.2 and §6):

```text
remote/login        { server?, org?: string | true, default?, requestId? }      org: a handle or home ID; true: choose on the page
remote/login.wait   → adds  home: RemoteHome
remote/link         → adds  home: RemoteHome
remote/logout       { server?, org?, personal?, forget? }
remote/status       → RemoteLink gains  home: RemoteHome                         one RemoteLink per server and home
remote/instances    { server?, org? } → { links: InstanceLink[] }
remote/instance.revoke { server?, org?, instanceId } → {}
remote/adopt        { artifact, server?, org?, requestId? }
                    → { artifactId, routeId, from: InstanceLink,
                        versions: { held: number, fetched: number }, submissions: number,
                        deliveries: number, runs: { moved: number, left: number } }
share/start         { …, via: "remote", server?, org?, personal?, access? }  → Share gains  home: RemoteHome
artifact/access     { artifact, access, hosted? }
share/stop          { …, moved?: boolean }
artifact/release    { artifact, released?: boolean, hosted? }
wait, results/get, results/list, events/read, artifact/list, artifact/get
                    { …, hosted?: { server?, org? } }       with it: answered by that hosted home, owned here or not
state/get, state/patch, live/push, roster/*, artifact/pause
                    { …, hosted?: { server?, org? } }       names one home when the artifact is hosted on several
```

`RemoteHome` is `{ id, kind: "personal" | "organization", name?, handle?, role? }`.

**Sign-in** (additive to INTERFACES §18.5):

- `POST /oauth/device` takes `mostra_home` (a handle or home ID), or `mostra_home_choose=1`. The device page names the home and the person. Approval is refused when the person is not a member.
- The token answer adds `mostra_home_kind`, `mostra_home_name`, `mostra_home_handle` and `mostra_role` beside `mostra_home`.
- `POST /link` answers `home: RemoteHome` too.
- `/oauth/authorize`: the consent page carries the home choice (4.7). The code, and the grant made from it, carry `home_id`.

#### Sessions and the one check

A session on a hosted home carries `{ accountId, homeId, grantId, linkId?, role }`. `role` is `admin` when `accountId` is the owning account, else the member's role. It is read from `home_member` at every check, a local indexed read, so a role change and a removal take effect on the next call of an open session, not at its next recheck. One function decides everything:

```ts
/** Whether a session may do this to this artifact of its home (INTERFACES §18.10). */
function may(session: Session, artifactId: string | undefined, right: "read" | "manage" | "run" | "adopt"): boolean
```

A table maps each method to its right. A handler never checks a role itself.

#### Commands (§18.7)

**Commands** (help text is prose for D149):

```text
mostra login <server> [--org [<handle>]] [--default] [--key-file <file>]
mostra logout [<server>] [--org <handle> | --personal] [--instance <lnk_…>] [--forget]
mostra status                                  # every link: server, home, role, state
mostra share <artifact> --cloud [<server>] [--org <handle> | --personal] [--private] […]
mostra access <artifact> organization|private [--cloud [<server>]] [--org <handle>]
mostra list|results|wait|roster get|state get <artifact> --cloud [<server>] [--org <handle>]
mostra adopt <artifact> --cloud [<server>] [--org <handle>]
mostra release <artifact> [--cloud [<server>]] [--org <handle>]
```

- `mostra login <server>` with no `--org` links the person's own home, as today; `--org` with no handle lets the person choose on the device page among the organizations they belong to.
- **Which home a share goes to.** In order: the home named; else the only home this instance is linked to on that server; else the home the artifact is already hosted on there; else `MOSTRA_REMOTE_HOME_AMBIGUOUS`, listing the choices. Nothing is ever shared under an organization's name by a default the person didn't see.
- A handle that names no home the person may act on, and one that names no home at all, get the same answer (`MOSTRA_REMOTE_HOME_UNKNOWN`).

#### Remote MCP and the sender line

- **Remote MCP** (§18.8). A grant for `/mcp` names one home, chosen on the consent page whenever the account has more than one home ("Chat App asks to use Mostra as Bo Diaz, in: ( ) your own pages ( ) Acme"), the last choice preselected. Authoring goes to the actor's default instance among their links to that home (`MOSTRA_REMOTE_NO_INSTANCE` without one connected); reading tools see what the actor may read there; `state_patch` and `live_push` need manage.
- **The sender line** (D161). `HostedChrome.sender` gains `kind?: "person" | "organization"` and `member?: { name, verifiedBy? }`. An organization's page shows the organization's name with the verifier the operator recorded (`setOrganization`'s `verifiedBy`) or "name not verified", and under it the member whose account owns the route's owner link, only while that account is a member and unless `policy.link` answers `showMember: false`. All of it is text in the trusted chrome. Its wording is prose for Mirza (D149).
- **Teams** (§18.9, D168 item 8). "The owner sees everyone" means a signed-in viewer with the read right on the artifact. `Invitation.sender` gains `member`.

#### Events and diagnostics

**Durable events, for hosts** (DATA_MODEL §4, additive):

| Event | Where | Payload |
|---|---|---|
| `instance.linked` | hosted home (exists) | gains `account: { id, name? }` |
| `instance.revoked` | hosted home | `{ instanceId, by }` |
| `token.minted` | hosted home | `{ tokenId, by }`: who minted a link, never its secret. Hosts only, never pages |
| `artifact.access` | hosted home | `{ access, by }` |
| `artifact.released` | hosted home | `{ released, by }` |
| `artifact.adopted` | hosted home, and followed by the old and new owner | `{ routeId, from: { instanceId, account }, to: { instanceId, account }, by, deliveries, runs }` |
| `remote.adopted` | the adopter's own log | `{ server, home, artifactId, versions: { held, fetched }, submissions }` |

**Diagnostics** (each with its docs page; hints are prose for D149):

| Code | When |
|---|---|
| `MOSTRA_REMOTE_HOME_UNKNOWN` | A sign-in, share or read names a home this account can't act on, or none exists by that name |
| `MOSTRA_REMOTE_HOME_AMBIGUOUS` | A share or a forwarded call could go to several homes; the message lists them |
| `MOSTRA_REMOTE_NOT_MEMBER` | A token's grant names a home its account is no longer a member of (401 on `/host`, `/files` and `/mcp`; the binding's close reason) |
| `MOSTRA_REMOTE_ROLE_DENIED` | A manage call on a colleague's artifact, or an adoption the caller has no right to; names who can |
| `MOSTRA_REMOTE_ADOPT_CONFLICT` | The owner link changed since `adopt.begin`; names the new owner |
| `MOSTRA_REMOTE_VERSION_CLIENT_ONLY` | A relayed run or call of a version this instance holds without server code; names the instance that had it |

`MOSTRA_REMOTE_NOT_OWNER_INSTANCE` keeps its meaning and gains the hint "or adopt it".
