# Mostra work packages

**Status:** Accepted (D73, [DESIGN_ACCEPTANCE.md](DESIGN_ACCEPTANCE.md)); the plan update of 2026-10-16 (D116 to D127) added WP-28 to WP-32 and the order below, D146 (2026-10-22) replaced WP-32 with the Windows packages WP-W1 to WP-W3, built before WP-13, D170 (2026-11-12) added WP-33 to WP-35, homes an organization owns, after the first release, and D184 (2026-11-26) moved WP-21 (motion and decks) and WP-27 (the evaluation suite) there too. Each package's full specification is [work-packages/WP-NN.md](work-packages/), generated from this file by `tools/design/wp_specs.py`, and every session follows [work-packages/README.md](work-packages/README.md). Edit this summary or the generator, then regenerate.

## How the sequence was built

- **Scope.** 37 packages: 30 deliver v1 (D16, as amended by D116, D121, D122, D146 and D184), and the 7 under [After the first release](#after-the-first-release) deliver the `v1.1` follow-up: motion and decks and the evaluation suite (D184), homes an organization owns (D170) and the terminal modes (D122). Every v1 and v1.1 requirement has exactly one primary owner here, and [EVIDENCE_MATRIX.md](EVIDENCE_MATRIX.md) checks it. Other packages may *contribute* to a requirement (for example, adding a lint rule to `verify`), but only the owner closes it with evidence. Maintenance units (`MT-NN`: MT-01, MT-02 and MT-02b, D152 to D156, and MT-03 to MT-16 below) own no requirement: each is scoped by what it fixes or completes, and the checks it adds extend their owners' rows. The design unit UX-01 (every surface a person meets, from sign-in to answer) owns none either: it is scoped by the surfaces it designs, and its checks extend their owners' rows.
- **Order.** Packages run in the order of this file (D125, D146): WP-01 to WP-12, then WP-W1 to WP-W3, then WP-13 to WP-15, then WP-28 to WP-31, then the maintenance unit MT-03, then the design unit UX-01, then WP-16 to WP-18 and WP-20, then WP-19 beside WP-24, then WP-25 beside WP-26 (D184), then, from the `main` that includes WP-26, the maintenance units MT-08 (the security fixes), MT-09 (the defects) and MT-10 (the supply chain and the release) in parallel (D188), with WP-25 after them, with the maintenance unit MT-04 after WP-16, beside the packages from WP-17 on (D174), the maintenance unit MT-05 (who signs in, and what an idle home writes) beside any of them, on the released `main` it starts from, and after it the maintenance unit MT-06 (signing out), beside any of them likewise, and the maintenance unit MT-07 (a plugin the Claude directory can list) after WP-18, beside WP-19 and WP-20; after the first release, the maintenance unit MT-11 (Mostra 1.0.1, D193), then the maintenance unit MT-12 (Mostra 1.0.2, D194), then the maintenance units that keep Mostra current, one at a time in this order (D199 item 1): MT-13 (the first page, fast on every path, and the formats every later release uses: Mostra 1.1.0, D195), MT-16 (Mostra updates itself: Mostra 1.2.0, D198), MT-15 (pinned dependencies stay current: Mostra 1.2.1, D197) and MT-14 (public links that last: Mostra 1.3.0, D196), then WP-33 to WP-35 (organization homes, D170), WP-21 and WP-27 (D184), then WP-22 and WP-23. The numbers are identities, not positions: new packages took the next free numbers (D125), and the Windows packages carry their own W series (D146). The Windows packages follow the Rust crate and conformance kit, so every package after them is built and checked on macOS, Linux and Windows from its start. D17's interface priority explains the first part: the CLI, Skill and `verify` with the host protocol and Rust crate (WP-01 to WP-14, which together also give Jcode everything C03-B needs), then the local MCP server (WP-15). The remote server comes next (WP-28 to WP-30), because MCP Apps export (WP-17) persists through it in cloud chat hosts, and the team package (WP-31) needs its viewer identity. The remaining v1 features follow in dependency order. Two packages sit earlier than D17 alone would put them, because a prioritized interface depends on them:
  - WP-08 (actions) comes before `verify`, whose smoke test exercises action dry-runs;
  - WP-16 (extension contracts) comes before MCP Apps export, which ships as the first-party exporter plugin.
- **Specification depth.** From WP-28 on, a specification fixes the outcome, the architecture at the surface, constraints, useful libraries and references, and the real options with a recommendation; the session settles finer details and records them as delegated decisions. Choices a specification leaves open are labelled *Deferred decision* with the package that owns them (D123).
- **Size.** Each package is one coherent subsystem with its own tests, sized for one fresh session. A package that can't finish safely continues under STANDARDS' recovery rule with the same identity and scope.
- **Every package:**
  - starts from the accepted predecessor;
  - keeps `pnpm check` green;
  - extends the diagnostic catalog, docs pages, playbooks and `AGENTS.md` files for what it adds;
  - updates the Skill's reference files when it adds author-facing API or an author command (the prose is reviewed with Mirza); the Skill's checks (`packages/cli/test/unit/skill.test.ts`, D162) fail on an export of `@mostra/react` or `@mostra/server`, or a command, that no reference documents, and on a `mostra …` a reference shows that doesn't parse;
  - closes with evidence for its owned requirements, then Mirza's acceptance and publication (D36).
- **Release points.** Packages publish as they're accepted. **C03-B can begin after WP-14**: protocol, Rust crate, interaction core, shell trusted controls, results, events, outbox, identity, tailnet sharing, CLI and Skill are all in place. Later packages add features additively, so Jcode moves to newer minor releases without changes (D01, D32). The phase closeout follows WP-26 (D184); the packages after the first release follow it.

```mermaid
flowchart LR
  W01-->W02-->W03-->W04
  W02-->W05
  W03-->W05-->W06-->W07
  W06-->W08-->W09
  W07-->W09-->W10-->W11-->W12-->W13-->W14-->W15-->W28-->W29-->W30-->W31-->W16-->W17
  W07-->W31
  W16-->W18-->W19
  W17-->W18
  W07-->W20
  W18-->W20-->W21
  W20-->W24
  W17-->W25
  W20-->W25
  W24-->W26
  subgraph After["After the first release"]
    W21
    W27
    W33-->W34-->W35
    W22-->W23
  end
  W25-->W21
  W26-->W21
  W26-->W27
  W26-->W33
  W26-->W22
  W20-->W22
  W16-->W23
```

## The packages

Each entry lists the requirements the package owns, then what it builds, what it depends on and what proves it.

### WP-01. Repository foundation and protocol package
- **Owns:** EN-01, EN-02, EN-04, EN-06, EN-07, HY-06, DP-06, KT-02, HO-07, AX-03.
- **Builds:**
  - all of [REPO_STANDARDS.md](REPO_STANDARDS.md): workspace, catalogs, Turborepo, Biome and ESLint, tsc project references, Vitest, Playwright scaffold, dependency-cruiser rules for the package map, knip, size-limit, API Extractor, publint, attw, the license audit (OSI-only core, `pnpr/` excluded), cargo workspace with fmt, clippy and deny, lefthook, the CI plan and jobs, Renovate, CodeQL, Scorecard;
  - governance files (Apache-2.0, NOTICE, DCO CONTRIBUTING, GOVERNANCE, CODE_OF_CONDUCT, SECURITY);
  - root and package `AGENTS.md` skeletons, `docs/agents/` playbooks and the `pnpm gen` generators;
  - the `@mostra/protocol` package's foundations: ID types, dated-revision negotiation types, the diagnostic schema, and the generator that turns diagnostic codes into docs pages and a catalog;
  - schema snapshot tests that fail on non-additive changes (HO-07).
- **Depends on:** nothing.
- **Evidence:**
  - CI green on a pull request, measured under 10 minutes, with parallel jobs visible;
  - every gate shown to fail on a seeded violation (boundary import, unused export, license, API change without changeset, non-additive schema change, missing sign-off);
  - `pnpm check` gives the same results as CI.

### WP-02. Instance, ledger and host protocol server
- **Owns:** RT-06, RT-07, RT-09, HO-02.
- **Builds:**
  - the supervisor entry and home resolution;
  - the socket bind and attach, stale takeover, `mostra host` over stdio;
  - the protocol server with `mostra/initialize` negotiation and revision refusal;
  - the ledger module (better-sqlite3, WAL, full sync, migrations with backup, integrity check);
  - the process manager (process groups, `child` table, reaping after a crash, IPC);
  - the unsupported-platform gate;
  - `instance/status`.
- **Depends on:** WP-01.
- **Evidence:** integration tests for racing starters (one supervisor), stale-socket recovery, supervisor SIGKILL with grandchildren reaped, version negotiation and refusal, migration with backup, and the Windows gate (simulated platform) (FAILURE_MODEL §2, §3).

### WP-03. Builder, versions and publish
- **Owns:** AU-01, AU-02, AU-03, AU-04, AU-07, VR-01, VR-02, VR-11, RT-02.
- **Builds:**
  - the builder child (Vite 8, React 19.3, MDX 3, Tailwind 4) behind the internal `RenderMode` (SPA);
  - static manifest extraction;
  - the `"use server"` client-stub transform (the registry of actions with dry-run flags);
  - the `pages/` route registry;
  - source snapshots and digests;
  - the content-addressed version store;
  - the atomic publish (not yet gated by `verify`, which WP-09 adds) and the `PublishReceipt`;
  - source bindings and ID conflicts.
- **Depends on:** WP-02.
- **Evidence:**
  - single-file TSX and MDX and directory artifacts build with no configuration;
  - identical source and environment publish to the same version (`reused`);
  - a fault injected at every publish step leaves no visible version;
  - a process audit shows the supervisor never loads artifact modules;
  - versions stay readable after the source directory is deleted.

### WP-04. Dependencies
- **Owns:** DP-01, DP-02, DP-03, DP-04, DP-05.
- **Builds:** the warm-set resolver with one React copy; on-demand installs into the shared store with per-artifact lockfiles, run in an install child in the artifact's context; the lockfile digest in `envDigest`; offline mode; the `explicit` policy and `MOSTRA_DEP_MISSING`; `mostra add`.
- **Depends on:** WP-03.
- **Evidence:**
  - one React instance at runtime with an on-demand package that peer-depends on React;
  - an offline rebuild of a frozen version from the store;
  - an offline missing package returns a structured error within 1 s;
  - a lifecycle script runs with the artifact's cwd and environment, not the supervisor's (observed through its PID and environment);
  - an external npm install, labelled as external evidence.

### WP-05. Gateway, addressing and hygiene
- **Owns:** HY-01, HY-02, HY-03, SH-01, SH-03, SH-04, RT-05, VR-03, LL-05.
- **Builds:**
  - the Hono gateway in the supervisor;
  - leased ports for the shell and artifacts;
  - capability tokens with scopes, expiry, rotation and revocation;
  - cookie-mode sessions with frame tickets, CSRF and exact Host and Origin checks;
  - static serving of versions with no process;
  - the minimal shell app hosting the iframe;
  - the validated bridge transport;
  - `view/url` and `view/revoke`;
  - non-expiring local URLs.
- **Depends on:** WP-02, WP-03.
- **Evidence:**
  - the full 13-point checklist as automated negative tests in Chromium, Firefox and WebKit (bad Host, bad Origin, missing token, missing CSRF, revoked token gives 410, rate limit);
  - the session survives a restart;
  - a client-only version is served with zero workers;
  - no viewer path reaches `mostra dev` or unpublished source;
  - real Safari smoke run (macOS).

### WP-06. Interaction ledger
- **Owns:** IN-01, IN-05, IN-06, IN-07, IN-08, IN-09, IN-10, IN-11, IN-12, LL-01, LL-02.
- **Builds:**
  - documents and fields for viewer and artifact scope, mutations with per-field rebase and conflicts, idempotent mutation IDs;
  - the submit transaction for every policy and scope, with the write-once trigger;
  - the outbox dispatcher and the submissions port;
  - events with cursors, filters, subscribe, ack and read, and signals;
  - `wait` semantics;
  - results JSON and Markdown;
  - `state/*` and `results/get` protocol methods.
- **Depends on:** WP-05.
- **Evidence:** property tests for rebase and conflict, and for event ordering with no gaps; tests for submit idempotency, `once` conflicts, epochs, `none`, stale view, outbox replay after host downtime, redelivery after a crash, terminal rejection, `wait` level and edge semantics, and timeout cursors (FAILURE_MODEL §4, §5).

### WP-07. Client runtime and shell controls
- **Owns:** AU-08, AU-09, IN-02, IN-03, IN-04, IN-13, SH-02, VR-04, VR-05, VR-10, LL-03.
- **Builds:**
  - `@mostra/react` (all of INTERFACES §2.3 except `useAction` and `useLive`, which come in WP-08);
  - autosave and flush rules, multi-tab convergence and the IndexedDB journal;
  - `window.storage`, the react-hook-form adapter and router integration;
  - the dated browser protocol;
  - the shell's trusted Submit and Choose with channel policy, delivery states, the version banner, follow, and the "Not carried over" panel.
- **Depends on:** WP-06.
- **Evidence:**
  - Playwright in three browsers: closing a tab loses nothing; two tabs converge; an offline edit replays and a conflict surfaces; a submit from a stale view is flagged;
  - the artifact can't click or forge the trusted Submit (synthetic click, overlay and postMessage forgery attempts);
  - the banner and follow appear with orphans;
  - a version built at browser-protocol revision N works against a gateway at N+1 in a fixture.

### WP-08. Workers, actions and live data
- **Owns:** RT-03, RT-04, RT-08, AC-01, AC-02, AC-03, AC-04, AC-05, AC-06, AC-07, LL-04, RS-01.
- **Builds:**
  - the worker process with the IPC call path and AsyncLocalStorage context;
  - the serializer with its React-conformance suite;
  - plain calls and durable action runs with keys, join, cancel, the `interrupted` reason and capped logs;
  - `@mostra/server` (secrets with the home store and port, signals, `emit`, `state`);
  - live sources (`load`, `refresh`, `watch`, `stream`, `always`, ring) and pushes;
  - `useAction` and `useLive`;
  - the watchdog, backoff, parking, eviction and port-lease lifecycles;
  - the `WorkerLauncher` seam taking a version reference, with a serializable `WorkerChannel` and secrets only through the secrets port (D124);
  - tests for the five RSC seams.
- **Depends on:** WP-06, WP-07.
- **Evidence:**
  - a crash, an OOM and a hang in one artifact leave the gateway and a sibling serving;
  - a double click sends once (a counting fake mail server);
  - a run survives a tab reload and re-attaches;
  - an `AbortSignal` is observed;
  - secrets are absent from logs, events and exports (grep tests);
  - live updates flow without durable events;
  - a seam test per D19 seam;
  - the action suite passes against a second fixture launcher whose worker runs as a separately started process over a socket (D124).

### WP-09. Verify
- **Owns:** AX-02, AX-04, AX-05, AU-05, VR-09.
- **Builds:**
  - the verify runner child with a warm Chromium;
  - the pipeline stages of ARCHITECTURE §12;
  - field-ID lint;
  - the smoke test with the dry-run contract;
  - ARIA and pixel regressions against the last passing version;
  - screenshot token estimates and the image-return rule;
  - the cached verdict and the publish gate with `--force`.
- **Depends on:** WP-08.
- **Evidence:** fixture artifacts for each diagnostic phase produce their codes; a non-opted action is never invoked; a regression fixture is detected; verdict JSON validates against the schema; publish is refused on errors and recorded with `--force`.

### WP-10. CLI
- **Owns:** AX-01, AX-09, VR-06, VR-08, EN-08.
- **Builds:**
  - `@mostra/cli` as a thin protocol client covering D60 plus `state` (`mostra run` arrives with WP-29's bundle), with daemon autostart;
  - `--json` on every command, NDJSON streams, the exit codes, no prompts outside a TTY, logs on stderr;
  - generated help;
  - `mostra dev` (HMR, separate port, never a capability URL);
  - `doctor`, `gc` with its reference rules, and `docs`;
  - anonymous telemetry in the standalone CLI (D119): the first-run notice (drafted with Mirza, D74), opt-out by a setting, a variable or `DO_NOT_TRACK=1`, the public event list, and nothing sent from embedded use.

  Sign-in and sharing commands for remote servers arrive in WP-29.
- **Depends on:** WP-09.
- **Evidence:** contract tests per command (JSON schema, exit code, behavior outside a TTY); `gc` never removes a referenced version (property test); `dev` is unreachable through viewer URLs; a host-spawned instance and `DO_NOT_TRACK=1` send no telemetry, and payloads match the documented schema with no paths or tokens (EN-08).

### WP-11. Distribution: runtime bundle, SDK and release pipeline
- **Owns:** RT-01, HO-04, EN-05, EN-09.
- **Builds:**
  - per-platform runtime bundles (private Node, prebuilt code, warm set, headless Chromium, native modules) with SHA-256 manifests and attestations;
  - download, verification and cache by hash;
  - `npm create mostra` and the `@mostra/cli` bootstrap;
  - `@mostra/sdk` `createMostra({ home, ports })`;
  - the Changesets release workflow (D67) and exact account-setup instructions for Mirza;
  - the `ee/` boundary (D118): a package-map rule that the core never imports `ee/`, the license audit's separate treatment of `ee/`, and a packing check. The `ee/` folder itself is created by the first package that needs it.
- **Depends on:** WP-10.
- **Evidence:**
  - a fresh macOS and Linux machine (CI runners) without global Node runs `npm create mostra` through to `verify` and `publish`;
  - a tampered bundle is rejected;
  - an SDK host registers ports and receives a delivery;
  - a release dry run in CI, then the first real release after Mirza's account steps (external evidence);
  - a seeded import from the core into `ee/` fails the boundary check, and a packed core tarball contains no `ee/` file (EN-09);
  - an SDK-spawned instance sends no telemetry (EN-08's check, extended).

### WP-12. Rust host crate and conformance kit
- **Owns:** HO-01, HO-03, HO-05, HO-06, HO-08.
- **Builds:**
  - typify wire types from the draft-07 schema with a snapshot test, and a hand-written tokio client;
  - spawn and attach;
  - bundle management;
  - port traits;
  - `@mostra/conformance` with scenarios: durability across restart, exactly-once-in-effect delivery, outbox replay, identity, addressing, trusted-control round trip, hygiene rejections, version negotiation, long-lived state, removal of the authoring directory;
  - expected-failure baselines;
  - a reference test host in Rust and one in TypeScript.
- **Depends on:** WP-11.
- **Evidence:**
  - the kit passes against the standalone adapters and both reference hosts;
  - a deliberately broken host fails the right scenarios;
  - a grep and dependency audit shows no host-specific code in the core;
  - every H-01 to H-16 row exercised by a scenario.

### WP-W1. Windows I: platform layer, supervisor and ledger
- **Owns:** RT-10.
- **Builds:**
  - a platform layer for win32 x64 and arm64: the home and runtime directory under `%LOCALAPPDATA%`, owner-only NTFS access control in place of `0600` and `0700` modes, and Windows rename, delete and path semantics in the ledger lock, the version store and staging;
  - the home transport on Windows: a named pipe restricted to the user, or another local transport (compare two), with D81 and D82's semantics, so racing starters converge and a dead owner is recovered;
  - the process model: child processes in Job Objects in place of process groups, identity by PID and creation time, reaping of descendants after a supervisor crash, D93's gated launch re-derived, and graceful shutdown over the control channel in place of signals;
  - the builder and the dependency store on Windows, including native prebuilds and the warm set;
  - the platform gate admits Windows behind a development switch, which only the CI legs set; every other platform still fails closed;
  - Windows legs in the unit and integration jobs for WP-01 to WP-04's suites.
- **Depends on:** WP-12.
- **Evidence:**
  - RT-10's check on a Windows CI runner: sixteen racing starters over the Windows transport converge on one supervisor; a killed supervisor's children and grandchildren are reaped by PID and creation time; the publish and install fixtures pass;
  - another user on the runner can open neither the home nor the transport;
  - RT-07's fail-closed check still passes for an unsupported platform, and for Windows without the switch.

### WP-W2. Windows II: gateway, workers, verify and CLI
- **Owns:** RT-11.
- **Builds:**
  - the gateway and addressing on Windows (loopback binds, port leases, origins);
  - workers, actions and live data under WP-W1's process model, with D62's watchdog and memory limits;
  - `verify` with its headless Chromium on Windows;
  - the CLI: `open` through the default browser, `dev` file watching with Windows paths, the telemetry store, and `daemon install` as a per-user login service (Task Scheduler or the per-user Run key, compared);
  - the secret store with owner-only access control;
  - Windows legs in the integration and e2e jobs.
- **Depends on:** WP-W1.
- **Evidence:** RT-11's check: on a Windows CI runner the integration and e2e suites pass as on macOS and Linux (the verify suites, a crashing and a busy-looping worker, the controls, `dev` reloading after a change); `daemon install` starts the service at login and removes it cleanly.

### WP-W3. Windows III: distribution, SDK, host crate and conformance
- **Owns:** RT-12.
- **Builds:**
  - verified runtime bundles for win32 x64 and arm64: the private Node, the native prebuilds and D142's verification, with the browser fetched at setup;
  - `create-mostra`, the SDK's platform gate and bundle download, and the release pipeline for Windows;
  - the Rust host crate's Windows transport and spawn, and a Windows leg in the rust and conformance jobs;
  - the development switch removed: Windows is supported like macOS and Linux;
  - Windows in the install and host docs.

  From this package on, every package keeps the Windows legs green.
- **Depends on:** WP-W2.
- **Evidence:**
  - RT-12's check on a Windows CI runner without a global Node: `npm create mostra` through `verify`, `publish`, a submission and `results`;
  - the release dry run produces verified win32 x64 and arm64 bundles;
  - the Rust crate and the conformance kit pass against the Windows reference hosts;
  - RT-07's fail-closed check still passes for unsupported platforms.

### WP-13. Sharing and remote viewing
- **Owns:** HY-04, HY-05, HY-07, HO-10.
- **Builds:**
  - `share/start` and `share/stop` with `tailscale serve` (identity header mapping) and `funnel` (port plan), and `cloudflared` quick tunnels;
  - worker-mode frame sessions (D70) with ticketed streams and WebSockets;
  - long-poll transport;
  - Host allowlist registration;
  - instructions when a tool is missing.
- **Depends on:** WP-W3.
- **Evidence:**
  - worker mode in three browsers with cross-site fixtures and real Safari;
  - spoofed identity headers rejected while the backend stays on loopback;
  - external evidence: a real tailnet share opened from a phone, and a real Cloudflare quick-tunnel share.

### WP-14. Agent Skill, AGENTS.md and harness plugins
- **Owns:** AX-06, AX-10.
- **Builds:**
  - `skills/mostra/` (SKILL.md with the D69 trigger and the core loop, references for the APIs built so far);
  - the root `AGENTS.md` final text and the scaffolded artifact `AGENTS.md`;
  - the harness-plugin generator for Claude Code, Codex, Gemini CLI, Cursor and Copilot (real copies, not symlinks), built to pass the plugin directories' review on the first scan (D147).

  The prose is drafted with Mirza and accepted in one batch at the end of the package (D149).
- **Depends on:** WP-13.
- **Evidence:** Mirza's acceptance of the prose; mechanism tests for discovery and loading in each harness's documented layout; `skills-ref validate`; generated manifests checked against each harness's schema where one is published.

### WP-15. Local MCP server
- **Owns:** MC-01.
- **Builds:**
  - `mostra mcp` (stdio, plus Streamable HTTP with full hygiene) on the v2 TypeScript SDK packages;
  - the tools of INTERFACES §12, stateless with explicit handles;
  - `wait` capped at 50 s returning `still_waiting`;
  - resources;
  - tool descriptions drafted with Mirza and accepted in one batch (D149);
  - no telemetry from a server a harness plugin starts (D148).
- **Depends on:** WP-14.
- **Evidence:** MCP conformance runs (`@modelcontextprotocol/conformance`); a scripted agent session through the tools from create to results; HTTP hygiene negative tests; external evidence from Claude Desktop or Codex using the server.

### WP-28. Remote design pass
- **Owns:** RM-05.
- **Builds:** the design of D116 and D117, recorded in the dossier:
  - ARCHITECTURE: a new section on the remote server, the relay and the operator boundary, replacing §14's "gets its own design pass at v1.x";
  - INTERFACES: the network binding of the host protocol and its authentication; CLI sign-in and sharing commands; relay messages; the remote MCP surface; operator ports; the client hooks reserved for WP-31;
  - DATA_MODEL: hosted homes, the mapping from remote accounts to homes as the runtime sees it, relay and run states, sync cursors, retention;
  - FAILURE_MODEL: owner offline, relay loss mid-run, remote server restart, sync gaps, limit exhaustion;
  - refined WP-29 and WP-30 entries in WORK_PACKAGES.md and `tools/design/wp_specs.py`.

  The questions it settles, each with its options, are in the design detail of its specification (D123).
- **Depends on:** WP-15.
- **Evidence:** the dossier documents and refined specifications; the generators pass; Mirza accepts the design.

### WP-29. Remote transport and relay
- **Owns:** RM-01, RM-02, RM-04, RM-07.
- **Builds:** the owner's side and the server's core of ARCHITECTURE §15 (D165):
  - from WP-24: the `bundle` export class, moving a bundle between homes with its version identity, `mostra run <bundle>`, and the `WorkerLauncher` seam documented as the future `SandboxPort` (RM-01);
  - `mostra-runtime server`'s core: the data directory and its locks, hosted homes opened on demand and closed when idle, the server's directory ledger, version files over HTTPS, `hosted/push`, and hosted pages routed by exact `Host` (hosted routes with random labels, the shell on the apex) with cookie-free header sessions and worker-mode frames;
  - the network binding (JSON-RPC over WebSocket, heartbeats, the message limit, reconnection) and the authorization server's device grant for `mostra login`, with a development identity provider for tests (WP-30 adds the real ones);
  - the owner instance as a host of its hosted home: `remote/*`, the submissions port feeding the local outbox, the sync cursor, forwarded state and live writes, one owner instance per artifact and the account's default instance;
  - the relay: runs, calls, live producers and server code's effects, the offline policy, the capped queue and its drain, `ownerUnreachable` and `unknown`;
  - the respondent's "Your answer was sent." on hosted links (IN-13 as amended);
  - the tally (RM-07), locally and hosted;
  - the CLI's `login`, `logout`, `share --cloud`, cloud shares in `share list` and `stop`, and links in `status`;
  - remote scenarios in the conformance kit, and the Skill and docs for sharing to a server (prose with Mirza, D149).
- **Depends on:** WP-28.
- **Evidence:** RM-01's check (including a bundle that moves between two homes and keeps its version identity), RM-02's, RM-04's and RM-07's, against a real `mostra-runtime server` on the same machine.

### WP-30. Remote server and remote MCP
- **Owns:** RM-03, MC-04, HY-08, HY-09, HO-09, RM-08, RM-09.
- **Builds:** the public server on WP-29's core (ARCHITECTURE §15, D165):
  - viewer sign-in: identity providers behind their port (OpenID Connect and GitHub adapters), account viewers with verified names, anonymous viewers per browser, and the full authorization server (Client ID Metadata Documents, Dynamic Client Registration, PKCE, resource indicators, `iss`, rotating refresh tokens);
  - the hosted shell's rules and its trusted chrome (D161), the report control, and policy hooks for interstitials and expiry (HY-09);
  - the operator ports (`limits`, `metering`, `accounts`, `abuse`, `policy`, `routing`, `events`, and `invitations` reserved) with no-op defaults, the server handle, and hostnames an operator supplies;
  - anonymous answers at D165 item 13's targets with per-IP and per-link limits (RM-08);
  - pause and resume from the CLI and the operator (RM-09);
  - the remote MCP endpoint on `@mostra/mcp`'s factory, with authoring relayed to the default owner instance, so WP-17's MCP Apps persist in cloud chat hosts;
  - a container image and self-hosting docs;
  - the adversarial suite of D159 and D165.
- **Depends on:** WP-29.
- **Evidence:** the RM-03, MC-04, HY-08, HY-09, HO-09, RM-08 and RM-09 checks; external evidence from claude.ai and ChatGPT against a test deployment, labelled as external.

### WP-31. Teams
- **Owns:** CO-01, CO-02, CO-03, CO-04, CO-05, CO-07.
- **Builds:**
  - expected respondents and personal links;
  - "everyone answered" and count waits, and the roster-complete event;
  - respondent-status and presence hooks, with protocol methods and CLI output;
  - opt-in cursor and selection sharing over the existing streams;
  - attribution on artifact-scoped fields;
  - the visibility policy;
  - team scenarios in the conformance kit.
- **Depends on:** WP-30 (identity on remote servers) and WP-07 (the client runtime).
- **Evidence:** the CO checks; a five-viewer browser scenario; the ledger holds no presence.

### MT-03. The operator ports as specified, and what sign-in and metering lack
- **Owns:** none.
- **Builds:**
  - `limits` asked for relayed runs, waiting runs and plain calls (`run`, `run.wait`, `call`), as INTERFACES §18.3 and §18.6 and D165 item 9 already specify;
  - a link's idle expiry judged from its last view before the visit that asks, so a fresh visit to an idle link is refused;
  - GitHub's public counts (`publicRepos`, `publicGists`, `followers`) in `SignInIdentity.facts`;
  - chosen ID-token claims of an OpenID Connect provider in `facts` (`claims` on its configuration entry);
  - the verifier recorded on each sign-in identity when it is linked, and `IdentityProvider.verifies` for providers an operator module supplies;
  - `bytes.held` in metering: a home's held client bytes at each window's end;
  - the version being pushed in `limits`' query (`LimitQuery.versionId`);
  - a dossier design for homes an organization owns, with no code: decided as D170, and built by WP-33 to WP-35.
- **Depends on:** WP-31 (the `main` that includes it).
- **Evidence:** each change's check through the real interface (a real `mostra-runtime server` with the fixture operator module, fake providers and a real owner instance), with a seeded violation red on the old behavior; the decision entry for organization-owned homes (D170) with its dossier text and packages.

### UX-01. Every surface a person meets, from sign-in to answer
- **Owns:** none.
- **Builds:**
  - one design pass over every page the open server draws outside an artifact, in Mostra's visual identity and Studio's tokens and faces (D141), accessible to WCAG 2.2 AA, on desktops and phones;
  - the API origin's pages: sign-in with its providers, the development provider's name page, the device page (unsigned, signed in, approved, refused, an expired or unknown code), the consent page for a chat app (a registered client, a metadata-document client marked unverified, a loopback redirect's warning), "Answer as yourself", and every "Sign-in can't continue" page;
  - the hosted shell's trusted chrome (`packages/shell`): the header and its sender line, the viewer chip, Submit and "Your answer was sent.", the footer, the report dialog, the paused notice, an operator's interstitial, the storage notice, the version banner and the submit refusals, with a header that holds together at phone width;
  - the pages a link can end on: expired or revoked, under review, the owner's pages suspended, moving, a limit reached on view, an unknown host, a page that fails to load;
  - one small template module for server-rendered pages: no script, a stylesheet served by the page's own origin or hashed, self-hosted faces (no third-party request), every string from one words file and every tenant or operator string escaped as text; published, so an operating layer outside this repository can build its own pages on the same template;
  - the viewer-facing words of these surfaces, reviewed with Mirza (D149, D161).
- **Depends on:** WP-31 and MT-03 (the `main` that includes them). It runs in one session with the operating layer's own surfaces, built outside this repository, so the two look like one product, and it changes how surfaces look, read and adapt, never what they do.
- **Evidence:** every surface and state photographed by a committed script in Chromium, Firefox and WebKit at 1280 and 390 pixels wide, committed as visual baselines; axe with no serious or critical finding on any surface; keyboard-only and screen-reader passes on sign-in and Submit; contrast AA in every mode; reduced motion honoured; long and hostile content (a 256-character name, a right-to-left name, an unbreakable title, a 1,000-character operator message) rendered as text without breaking the layout; a real phone over the tailnet (external); WP-07's forgery suite and WP-30's HY-09 suite green and untouched; `ci:full` green; Mirza's design review and his acceptance of the words.

### WP-16. Extension contracts and plugin system
- **Owns:** EX-01, EX-02, EX-03, EX-04.
- **Builds:**
  - the six `@mostra/contract-*` packages with `define*` blueprints;
  - the plugin manifest schema and `mostra plugin validate|add|list|remove`;
  - loading order, conflict and range diagnostics;
  - packs as a shadcn registry superset (`mostra add` for packs, with any shadcn item installing unchanged);
  - license classes and `--accept-license` recorded in the lockfile, with host pre-acceptance.
- **Depends on:** WP-31.
- **Evidence:** contract compatibility tests (an in-range plugin loads, an out-of-range one is diagnosed); an unchanged third-party shadcn registry item installs; a non-OSI fixture plugin refuses without acknowledgment and installs with it.

### MT-04. A showcase walkthrough any agent can run
- **Owns:** none.
- **Builds:**
  - `skills/mostra/references/walkthrough.md`, the steps D174 sets out: learn what the person does, build one live page in their scenario, verify and look, publish and hand out the links, wait, read and keep building, and let the person decide; the three ways in, the safety rules and the truth rule;
  - its two rows in `skills/mostra/SKILL.md`: "Show what Mostra can do" in the task table and in the references table;
  - `mostra docs guide/walkthrough`, registering the reference wherever the guide index needs it;
  - a check that fails when the reference names a command or flag the CLI's help doesn't have;
  - a site-ready copy of the page's text in the progress report (the project's site lives outside this repository and copies it from there).
- **Depends on:** WP-16 (the `main` that includes it, Mostra 0.15.0). It runs beside the public packages from WP-17 on: it changes `skills/mostra/references/walkthrough.md` (new), the two table rows in `skills/mostra/SKILL.md`, the guide index behind `mostra docs guide/<name>` if a new reference needs registering there, and tests; it changes no other file the running package owns. If a file it needs is in flight in another branch, it waits for that merge rather than editing around it.
- **Evidence:** one row per scope item, each closed through the real public interface: an agent runs the reference end to end from a clean home against the released CLI and publishes a page that passes `verify` (transcript and both screenshots in the progress report); the command check fails on a seeded command or flag the CLI doesn't have; the hosted path runs against a reachable hosted server, or is recorded as untested and handed to WP-26; the prose is accepted with the unit's agent-facing prose (D149).

### MT-05. Who signs in, and what an idle home writes
- **Owns:** none.
- **Builds:**
  - an operator's own clients named as the server's own on the consent page (`RemoteServerConfig.operatorClients`, each a Client ID Metadata Document client with the name the operator gives it), with consent still asked once per account and never skipped;
  - GitHub sign-in naming the person's verified primary address: the adapter asks for `user:email` and fills `SignInIdentity.email` from `GET /user/emails` with `emailVerified: true`, and gives no verified address when GitHub has none;
  - an open hosted home's high-water marks (`home_cursor`) written only when they change, not every 10 s while nothing happens, so an idle server makes no writes a backup replicator has to ship.
- **Depends on:** Nothing unreleased (Mostra 0.14.0 or later). It runs beside any package: it changes the server's sign-in (the GitHub adapter, the consent page, `RemoteServerConfig`) and the open-homes registry's marker (`packages/runtime/src/server/data.ts`), so whichever of it and a package changing the same files merges second takes the first one's changes in.
- **Evidence:** each change's check through the real interface (a real `mostra-runtime server` with its fake GitHub, a metadata-document client and real owner instances, as WP-30's sign-in suites run them), with a seeded violation red on the old code; the self-hosting page says what `user:email` asks of a person and what `operatorClients` does; the release notes name the change to GitHub's own consent screen.

### MT-06. Signing out
- **Owns:** none.
- **Builds:**
  - a sign-out on the API origin: `POST /signout` ends the browser's sign-in session there (its `browser_session` row and its cookie), from every page of the API origin that shows who is signed in ("Signed in as Ada · Sign out" on the sign-in, device, consent and "Answer as yourself" pages), so the next sign-in in that browser asks the person's provider again;
  - the same sign-out for an operator's own page (an `operatorClients` client): the page sends the person to the server's sign-out, which ends the session and returns them to an address the client registered, so the operator's one "Sign out" signs the person out of both;
  - `prompt=login` on `/oauth/authorize`, so a client can ask for a fresh sign-in with the provider whatever the browser's session (OpenID Connect Core §3.1.2.1);
  - a "Sign out" in a hosted page's viewer chip, behind the shell's session, its CSRF token and its own `Origin`: the page's session goes back to the route's anonymous viewer, and a later "Sign in" there asks again;
  - expired sign-in sessions and sign-ins in progress removed by a sweep, so the directory keeps only live ones;
  - an operator's metering window as a server setting (`metering.windowSeconds`, #203), windows aligned to the clock, so an idle server with an operator module writes less often.
- **Depends on:** Mostra 0.16.0 (MT-05's `operatorClients`), on the released `main` it starts from. It runs beside any package: it changes the authorization server's pages (`packages/runtime/src/server/authorize.ts`, `pages.ts`, `api.ts`), the hosted shell's viewer chip and its session routes (`packages/shell`, `hosted-pages.ts`), `RemoteServerConfig` and the metering window (`metering.ts`), so whichever of it and a package changing the same files merges second takes the first one's changes in.
- **Evidence:** each change's check through the real interface (a real `mostra-runtime server`, its fake providers, a metadata-document client, the real shell in a real browser), with a seeded violation red on the old code: after a sign-out the next authorization request in that browser shows the sign-in page and calls the provider; a sign-out from another origin than the API origin's own pages and the operator's clients is refused; a GET never ends a session; an operator client's sign-out returns only to an address it registered; `prompt=login` asks the provider though a session exists; a hosted page signed out answers as the route's anonymous viewer and its next "Sign in" asks again; an expired session is gone after a sweep; a ten-minute metering window writes once per window and sums the same; the viewer-facing words are accepted with the unit's prose (D149).

### MT-07. A plugin the Claude directory can list
- **Owns:** none.
- **Builds:**
  - a second build of the harness plugin in the plugin's repository, `claude-directory/`, from the same definition (`tools/plugins/definition.ts`) and the same Skill: `.claude-plugin/plugin.json` with only the fields Claude Code's reference documents, the listing icon, `.claude-plugin/marketplace.json` for a local install, `.mcp.json` with only the remote MCP server (`mostra-remote`, the definition's `remoteMcp.url`), its own README, and `skills/mostra/` with `SKILL.md`, every reference and each example artifact as one Markdown file, its files in fenced blocks;
  - the Skill's links to the examples rewritten in that copy by one named, tested rewrite, and nothing else in the Skill changed;
  - a check holding `claude-directory/` to the Claude plugin directory's rules for a plugin from an organization that isn't verified (file types, no local server, no package-manager files and the rest), run by every release beside the harnesses' checks;
  - the plugin's root unchanged: everything outside `claude-directory/` is byte for byte what the release built before.
- **Depends on:** WP-18 (the `main` that includes it): its examples wear a theme from the manifest and the kit's parts, with no stylesheet, so a Markdown example is the whole artifact. It runs beside WP-19 and WP-20: it changes `tools/plugins/`, `tools/test/plugins.test.ts`, `docs/agents/check-harness-plugins.md` and `VERIFIED_FACTS.md`, and no Skill file; if a Skill change turns out necessary, it waits for the running package's merge rather than editing around it.
- **Evidence:** one row per scope item, each closed through the real interface: the directory check red on each seeded violation and green on the built folder; the root's snapshot equal to the build without the folder, and the harnesses' check still green; each Markdown example reassembled into an artifact passes `mostra verify --screenshots always` with the theme's look in both screenshots; the folder installed in Claude Code from disk loads the Skill and only the remote server, which signs in and runs the loop through its tools (external); the developer portal's own validator reads a submission of the folder, validated and not submitted, with no blocking finding (external, with Mirza).

### WP-17. MCP Apps export
- **Owns:** MC-02, MC-03.
- **Builds:**
  - the MCP App exporter as a first-party plugin on the exporter contract (a single-file `ui://` resource, declared CSP, token-to-host-context variable mapping);
  - the client runtime's MCP Apps transport with app-only tools;
  - explicit degradation for unavailable features;
  - `artifact_open` returning the app plus the URL fallback;
  - persistence through the remote MCP server (WP-30) in cloud chat hosts, replacing D61's "until then" message (D116); local hosts are unchanged.
- **Depends on:** WP-16.
- **Evidence:**
  - the ext-apps reference host renders an exported artifact; fields, submit and actions round-trip through app-only tools;
  - degraded features show their message;
  - external evidence in Claude Desktop and VS Code, and in a cloud chat host through the remote MCP server.

### WP-18. Kit I: design system, tokens and forms
- **Owns:** KT-03, KT-04, KT-05, KT-08, KT-10.
- **Builds:**
  - per-base registry packs (Base UI, Radix), type-checked in CI;
  - resolution without copying, and `mostra add` copying;
  - the default base, Base UI (D72);
  - one OKLCH token system with dark mode and host brand themes, mapped to the MCP Apps variables, with Studio as its default values (D141);
  - the questionnaire and form components on fields;
  - the "write this, not that" guidance and lint autofixes, including the wrong-base diagnostic.
- **Depends on:** WP-16, WP-17.
- **Evidence:**
  - every component in both bases type-checks and renders;
  - the cross-base idiom produces `MOSTRA_KIT_WRONG_BASE` with a working fix;
  - token changes restyle every kit visual (screenshot diff);
  - questionnaire answers persist and appear labelled in results;
  - Mirza reviews representative screens.

### WP-19. Kit II: data, diagrams, code, math, maps and 3D
- **Owns:** KT-01, AC-08, KT-11.
- **Builds:**
  - token-aware wrappers: Recharts 3 through shadcn charts, a uPlot live chart with append-mode `useLive`, ECharts 6, TanStack Table 9, Mermaid 12, `@xyflow/react` 12, Excalidraw, MapLibre with deck.gl, react-three-fiber, Shiki and CodeMirror 6, KaTeX;
  - the warm set and on-demand set as D65 defines them;
  - license and version re-verification recorded in VERIFIED_FACTS;
  - components for presence, cursors, a respondent tracker and attribution, on WP-31's hooks and restylable (KT-11).
- **Depends on:** WP-18.
- **Evidence:** a render test per library in three browsers; the uPlot path holds the target rate (target set in the WP spec from a measured baseline, at least 60 updates per second with 10k points on CI hardware) without frame drops beyond the budget; the license audit stays green; each team component renders from fixtures in both themes and accepts `className` (KT-11).

### WP-20. Review layer and shell design
- **Owns:** RV-01, RV-02, RV-03, RV-04, RV-05, SH-05, SH-06, CO-06, HO-11.
- **Builds:**
  - the shell's review overlay: pins, threads, resolve and reopen;
  - multi-layer anchors with crops through the capture port;
  - the anchor providers for charts, slides and timelines;
  - review sets (gallery, focus, synchronized compare with pixel diff, trusted Choose);
  - bridge injection for served frames;
  - `review export`;
  - `@mention` in comments raising an event hosts can route (CO-06);
  - the final visual design pass on the shell (with design-focused review, D68) and the mobile layout.
- **Depends on:** WP-07, WP-18.
- **Evidence:**
  - comments anchor on DOM, canvas, kit charts, served and opaque iframes, and survive a reload;
  - the artifact can't hide or forge the overlay;
  - choices arrive with the submission;
  - a mention emits one event naming the mentioned viewer, which hosts filter;
  - mobile touch flows on WebKit and Chromium emulation, and on a real phone over tailnet (external);
  - Mirza's design review.

### WP-24. Web demos and exports
- **Owns:** TM-08, VR-07.
- **Builds:**
  - declared demos (D185: a demo is a built front end, never a running dev server) built from their source at `verify`, publish and on demand (`mostra demo build`), cached by the source's content, stored with the version and served from the artifact origin under `/_mostra/demos/<name>/` with an SPA fallback;
  - bridge injection into a demo's documents and its opt-out;
  - `useDemo` and `<WebDemo>` with device frames and viewports;
  - the `static`, `html` and `snapshot` export classes, carrying demos, with `--base`, `--strict`, `--submission` and `--no-shared-state`, an export report naming what each loses, controls degrading in place, and no server code in any export (the `bundle` class, `mostra run` and the `WorkerLauncher` documentation are WP-29's, D125).

  Terminal exports wait for the terminal packages.
- **Depends on:** WP-20.
- **Evidence:**
  - a Vite app and a Next.js static-export app, each with client-side routing and mock data, build through the demo spec and pass `verify`, with their screenshots;
  - both are fully interactive in `<WebDemo>` in Chromium, Firefox and WebKit, locally and through a share; a deep link to a client-side route works; a review comment inside a demo survives a reload;
  - a broken build fails `verify` with its log;
  - each export class opens the demo from disk in all three engines; a history-routed demo from disk shows its notice when it navigates in Chromium; a `static` export with `--base /sub/` serves a history-routed demo fully from `/sub/`;
  - actions show as unavailable in `static` and `snapshot`, and an export of a page with actions, a live producer and a secret holds none of their server code or values;
  - VR-07's bundle case reuses WP-29's `bundle` class and `mostra run`.

### WP-25. First-party plugins
- **Owns:** EX-05.
- **Builds:** the chart datum anchor provider (from WP-20, packaged) and the filesystem connector; and the contract proofs for every first-party plugin, including the WP-17 exporter. The Remotion and GSAP adapters build on WP-21's motion kit, so they move with it (D184). `mostra term record` and the xterm.js engine's proof belong to the terminal packages (D122).
- **Depends on:** WP-17, WP-20.
- **Evidence:** each plugin passes its baselines through `mostra plugin verify`; the license audit shows no non-OSI code in the core bundle.

### WP-26. Templates, gallery and documentation site
- **Owns:** AU-06, AX-07, EN-03, KT-09, RS-02, LL-06.
- **Builds:**
  - `mostra new` templates for every family, one-off and long-lived (questionnaire, proposal, prototype or review, dashboard, demo, inbox, tasks, custom; the deck template comes with WP-21, D184), each with AGENTS.md, including a team (roster) form and a hosted-sharing example;
  - the gallery (prompt, source and result side by side, including the launch demos), on the docs site, with a selection on the project site; each entry can be copied by an agent to use as is or build on;
  - the docs site, built with a standard static docs generator (generated references, per-page Markdown, `llms.txt`) and served at `docs.mostradev.com` by its own Cloudflare Worker from the release workflow, covering remote servers, the relay, teams and the telemetry event list;
  - an SPA first-class review across the codebase.
- **Depends on:** WP-24. It runs beside WP-25 and documents WP-25's plugins once WP-25 merges (D184).
- **Evidence:** every template and example passes `verify` in CI with committed baselines; the docs site builds and deploys; Mirza's review of the gallery for "beautiful by default"; long-lived scenarios present in templates, conformance and gallery.

### MT-08. The security fixes before the first release
- **Owns:** none.
- **Builds:**
  - the code-reading review's runtime-side findings, filed as five private security advisories, the critical first: authoring and relays never run code on a machine that didn't mean to run it (GHSA-qw9w-vphm-j6mh); then the open server's resource bounds and quota bypasses (GHSA-89cc-wqg4-rr6q), the shell's trusted chrome and frame isolation (GHSA-fqr2-hqcj-8hhh), page access and data exposure (GHSA-3w94-v9xg-3fp3), and sign-in, device codes and OAuth (GHSA-wgr5-3488-7gc3);
  - access-control regression tests of the runtime's own checks, from an adversarial review's case list (design detail).
- **Depends on:** the `main` that includes WP-26 (Mostra 0.23.0); beside MT-09 and MT-10, all three in parallel (D188). It changes the remote server (`packages/runtime/src/server/`), the shell's chrome and frames, the MCP relays and the sign-in and device flows; where two of the three touch one file, the later one rebases on the earlier merge.
- **Evidence:** one row per advisory finding, each closed through the real interface with a test that is red on the old code; the `tests/security/` suite, each test named for the property it holds; every critical and high closed before the release, and each advisory published with the release that fixes it.

### MT-09. The defects before the first release
- **Owns:** none.
- **Builds:**
  - `share --cloud` carries the artifact's shared state to the hosted copy and hands it back on stop, and never discards it (#232);
  - a hosted home whose owner is connected but idle closes after its idle timeout, and `home.activeSeconds` counts work, not connected time (#251);
  - the review layer's comments inside tabs and other hidden content: anchors that don't depend on generated ids, the right crop, no marker on unrelated content (#250), and a Comment button that stays readable and still until it's clicked (#257);
  - two `useField` calls with one field ID share one value without a render loop, and every runtime error about a field names its ID (#233); a save shown as saving once every write is answered (#148);
  - `verify` doesn't report a field removed when it's used only inside a non-default tab (#260);
  - a live page starts, and says it isn't saving drafts on the device, when the browser's store won't open (#222);
  - `verify` works with the runtime bundle on an external disk mounted without owners, or refuses at once with a named diagnostic (#106);
  - the hosted shell serves no source map (#269), the public health route doesn't expose the open-homes count (#270), and a limit's refusal states the limit, the use and the request (#271);
  - the Skill's guidance that a round of questions on a page is one-off (#254);
  - the launch blockers the milestone gained after this unit was planned, from fresh agents using the published packages: a link made for one person names them on the roster, and waiting for everyone on an empty roster is refused (#183); `artifact_open`'s inline view of someone else's link shows a card the owner can use (#318); links only this computer opens say so, with the way to reach people elsewhere and that they stop when Mostra idles out (#287, #297); an error event with no error object is named by its message (#288); a page opening cold shows a loading sign within the first second (#289);
  - `share --public` finds `cloudflared` on the caller's `PATH`, or says which one it searched (#319);
  - the docs and guidance halves of #295, #300, #301, #308, #309, #310, #315, #317 and #320, in the unit's one round of agent-facing prose;
  - in a third pull request (and a fourth for request 17, after MT-08), an operator's requests for the remote server (Mirza, 2026-12-04 and 12-05): a chat app's authoring that finds no machine asks the operator, which may say one is starting (the server waits, bounded) or that it is busy (`MOSTRA_REMOTE_AUTHORING_BUSY`, retryable), through a new optional port `authoring.prepare` (request 17, on the routing MT-08 built); `verify`'s smoke test ending when the page is still, a questionnaire's in seconds rather than a minute, with the waits that reached their limit counted (request 18); and a provider's own words on its sign-in button, with no line about passwords on the sign-in page (request 19).
- **Depends on:** the `main` that includes WP-26 (Mostra 0.23.0); beside MT-08 and MT-10, all three in parallel (D188). It changes the remote server's share, binding and metering, the shell's review overlay and status, the client runtime's field registry and journal, `verify`, the CLI's `share` and the Skill's references; where two of the three touch one file, the later one rebases on the earlier merge.
- **Evidence:** one row per scope item, each closed through the real interface with a test that is red on the old code: #232's reproduction as an integration test through the CLI and a real `mostra-runtime server` (state equal before, during and after a share); an owner connected and idle for twice `homes.idleCloseMinutes` leaves its home closed and its `home.activeSeconds` at most one idle window; a Playwright test per browser that pins a comment inside a non-default tab, checks its crop and that no marker shows on another tab, and selects text and opens the comment box with one click; a page with two `useField` calls on one ID renders and verify passes with its shared-value hint; a field used only in a non-default tab raises no regression warning; a page whose store never opens starts and shows its notice; `verify` passes, or refuses with its named diagnostic, on a `noowners` volume; the shell's bundle has no source map, `/health` carries no counts, and a refusal's numbers are in its message and data.

### MT-10. The supply chain and the release
- **Owns:** none.
- **Builds:**
  - the dependency updates open in Renovate merged, the two `hono` advisories first (#145, #146, #121, #122, #179, #180, #241), every remaining advisory explained in `osv-scanner.toml`, signed release tags, the release's provenance attached to the GitHub release, and the OpenSSF Scorecard re-run;
  - the README, from the approved draft, matched to what the first release ships, for people meeting Mostra for the first time;
  - the release notes, written last, after MT-08 and MT-09 merge;
  - MT-08's five security advisories published with the release that carries it, their internal records removed, and what MT-08 kept private until then filed as issues (design detail).
- **Depends on:** the `main` that includes WP-26 (Mostra 0.23.0); beside MT-08 and MT-09, all three in parallel (D188). It changes dependency versions, the release workflow, `SECURITY.md`, `osv-scanner.toml` and the README; where two of the three touch one file, the later one rebases on the earlier merge. The release notes wait for MT-08 and MT-09; everything else starts at once.
- **Evidence:** `osv-scanner` green against `osv-scanner.toml`; each dependency update merged on its own with the full suite green; a release candidate built from the unit's merge with a verified signed tag and the provenance asset on its GitHub release; Scorecard's report linked from the progress report, each check below 10 with a reason or an issue; every README command and sample from a test that runs in CI; the release notes approved by the maintainer.

### MT-11. Mostra 1.0.1
- **Owns:** none.
- **Builds:**
  - Mostra 1.0.1, the first release whose builds carry the telemetry endpoint (#383, D193 item 1), with a release note of one line on the CLI's anonymous telemetry and how to turn it off (`mostra telemetry off`, `MOSTRA_TELEMETRY=0` or `DO_NOT_TRACK=1`);
  - the `icons` entry in `server.json` (D193 item 2);
  - the Glama badge in the README's badge row (D193 item 4);
  - after the release, a proposal for the maintainer (not a change): CI's path filter, so a change to Markdown under `skills/**/references/` runs the documentation checks only, and the Rust job's tool-install step that failed without a code change (#385).
- **Depends on:** the `main` that includes 1.0.0 (D192). It changes `server.json`, a changeset and the release's notes; no product code.
- **Evidence:** 1.0.1 on npm; `npx -y @mostra/cli@1.0.1 telemetry status` on a clean home reporting telemetry on with the endpoint, and off with `DO_NOT_TRACK=1`; the GitHub release with its note; `server.json` valid against its schema, with the icon; the README's badge row showing the Glama badge, its image and link answering.

### MT-12. Mostra 1.0.2
- **Owns:** none.
- **Builds:**
  - anchor tracking in the review layer that does no work at rest on long pages (#392, D194 item 1), with its budget as a test;
  - comments made before 0.24.0 placed only where they really are, else listed without a pin (D194 item 2);
  - a test that adding a tab or a component before an anchored element and publishing again leaves existing pins where they were (D194 item 3);
  - public shares that keep their visitor across a daemon restart, or a re-share that continues it, with a warning before a share would hide a person's threads or drafts (#394, D194 item 4);
  - Mostra 1.0.2, a patch, with a one-line note each.
- **Depends on:** the `main` that includes 1.0.1 (MT-11, D193). It changes `packages/react/src/review/`, `packages/runtime/src/share/` and their tests; no public interface beyond an additive CLI flag at most.
- **Evidence:** the long-page fixture measured before and after (renderer CPU at rest, text folds per change, the Comment button's delay on a CPU slowed four times); the review layer's browser and end-to-end tests green on every platform, `review-tabs` included; a restart between a comment and a re-share loses neither the comment nor the draft (#394); 1.0.2 on npm with its notes; #392 and #394 closed.

### MT-13. The first page, fast on every path, and the formats every later release uses (Mostra 1.1.0)
- **Owns:** none.
- **Builds:**
  - its permanent contracts, reviewed on their own before the unit is built: the launcher's pointer `launch.json`, the release manifest, what npm's `latest` means, the daily notice, and what older code tolerates on disk, with `MOSTRA_ENV_RUNTIME_INSTALLING`'s exit code 4 (D195 items 2, 10 to 14);
  - the guide before the runtime under one rule: every command runs in the release the launcher picks when one is ready, and only before that do `docs`, `--help`, `--version`, `telemetry`, `setup` and `new` serve from the npm package; `docs guide --all [file]` writing the guide to a file with an index, said wherever `--all` is learned; the shared scaffold in `@mostra/mcp`; `valueOptional` in the parser (D195 item 1);
  - `mostra setup` with `--background`, `--status`, `--browser` and `--all`, a detached installer that survives a process-tree kill, a lock judged by process ID and start time, resumable downloads, and every command that needs the runtime waiting with progress or answering `MOSTRA_ENV_RUNTIME_INSTALLING` with exit 4 (D195 item 2);
  - one downloader the SDK, the runtime and the CLI may import, with one mirror base and one cache-root rule, recorded in REPO_STANDARDS §3 (D195 item 8);
  - releases published as layers with a manifest, assembled from a store outside the bundle, the full archive still published as the fallback (D195 items 9, 10);
  - libraries on first import: every template's and Skill example's libraries in the download, others pinned in `warm.json` and fetched into a content-addressed store outside the bundle; detection including type-only imports, the structured retry, server code's retry, `mostra dev`; the network rules; the SDK's `prepare` for embedded hosts and a request to mostra-cloud's owner hosts (D195 item 3);
  - the verify browser order, `MOSTRA_BROWSER`, the shell in the store, the rendering health check, the browser in the verdict and its cache key, one browser per run, the shell pinned in baseline suites, on `browser`-only machines and embedded hosts, and the setup marker's meaning (D195 item 4);
  - the minimal launcher in its three places, and the daily notice (`MOSTRA_UPDATE_AVAILABLE`, `docs/reference/updates.md`) (D195 items 11, 12);
  - one day's hold for every way of installing in the release workflow: publishing under `next`, the promotion a day later, withdrawing, critical releases on the maintainer's approval, the Skill distributed from the plugin's repository, the MCP Registry entry published by the release instead of by hand (D195 item 13, D199 items 2 to 4);
  - #417 (no second daemon while a live owner exists), #411 and #415's publish check (D195 item 15);
  - the walkthrough, the `showcase` template, the Skill's and the MCP server's prose for the above, the preference offered with consent, the Skill's run line and version check, and #401 (D195 item 5);
  - the per-platform removal of files nothing loads, and entry names free of the build machine's paths (D195 item 6);
  - the `activation` CI job and its budgets (the npm package's size among them), and the setup and verify fields in the public event list (D195 item 7);
  - Mostra 1.1.0 with its notes.
- **Depends on:** the `main` that includes 1.0.3 (MT-12, D194). The first of four units run one at a time (D199 item 1); MT-16's specification is written alongside it. It changes `packages/cli` (bootstrap, client, setup, docs, new, mcp, the notice, the parser's `valueOptional`, exit codes), `packages/sdk` (bundle install, setup, layers, hydration, the browser fetch, `prepare`), a new downloader package, `packages/runtime` (deps, the store, verify's runner location), `packages/verify` (the browser order), `packages/mcp` (`artifact_create`, the scaffold, prefetch, the install answer), `packages/protocol` (bundle schemas, the manifest, methods, the verdict), `packages/bundle` (assembler, layers, manifest, budgets, smoke tests, release assets), `crates/mostra-host` (bundle checks), `templates/`, `skills/mostra/`, `tools/plugins/`, `tools/package-map.ts`, the workflows (`release.yml`'s publish, promotion and withdraw), the docs and the dossier.
- **Evidence:** the permanent contracts reviewed on their own before the build, and their cross-version test (a synthetic future release, pointer and manifest); the `activation` job green on macOS arm64, Linux x64 (with an installed browser and in a container without one), Windows x64 and Windows arm64, its report (bytes, disk and time per step) in the progress report against 1.0.3's; every template and Skill example building to the same `outputDigest` and verdict from an on-demand and an eager layout, and verifying and publishing with the network refused after setup; a release assembled from layers equal to its archive on every platform; seeded tarball, layer and file mismatches refused, each falling back as written; the launcher matrix; offline, concurrency, reboot, resume and process-tree-kill cases through the real CLI; `docs guide --all` and the check that every mention says it writes a file; the notice against a fake registry; #417's stall test; the hold rehearsed on a throwaway package; the examples job's baselines unchanged; an external run of the site's prompt by Claude Code from a clean user account to a published demo page, transcript and screenshots in the progress report (labelled external); 1.1.0 on `next`, then on `latest` a day later, with its notes; the prose accepted (D149); the MCP Registry listing 1.1.0 once `latest` moves, with no step by hand.

### MT-16. Mostra updates itself (Mostra 1.2.0)
- **Owns:** none.
- **Builds:**
  - the update decision, extending MT-13's notice table; the setting and variables; the check's further requests and `docs/reference/updates.md` (D198 items 1, 3);
  - the release CLI's home rule, `launch.json`'s writer, starters that start the newest release they know, every install path, and `mostra update pin|unpin` (item 2);
  - the release-origin check (names and numeric IDs, a handover list, the release build's guard), `latest` read under the day's hold, the newest release at most once a day, critical releases at once, `mostra update [<version>]` under the hold, deprecation and withdrawal (item 4);
  - staging only the missing layers through MT-13's downloader, the ledger rehearsal only for a release that migrates, no test run before the switch (item 5);
  - the safe-moment detector, `update/status`, `update/apply`, `update/snapshot`, `instance/restarting`, waits that resume and don't count, the gateway's answer during the switch, the opportunities, the one-line Cloudflare blocker, and restarts under live temporary links for critical releases only (item 6);
  - one release per home, `instance/restart`, following a newer client with its origin checked by its own release's checker, the compatibility check's review line, the version refusals and warnings, and the skew scenarios in the conformance kit (item 7);
  - the agent-facing behaviour: `notices`, `mostra update`'s waiting answer, the closed list of fixes safe to run unasked, the Skill's and walkthrough's lines (item 8);
  - the runtime link outside purgeable caches with its start script (a pointer file on Windows), the switch by exit 75, the service winning the home on MT-13's #417 rule, `daemon restart|install` through it, probation in running time, rollback by old code, no permanent rejection, the ledger rule with a write marker, the one-time service migration, homes without a login service, the clean-up of releases and the shared store with its setting and disk warnings (item 9);
  - the telemetry events and fields, on the public page in the same change (item 10);
  - the restart, reboot and update test fixture, in today's share syntax;
  - `mostra update`, `update status|on|notify|off|rollback|pin|unpin|cleanup`, the lines, `doctor` and `status`;
  - the post-release update check in `release.yml`, run on promotion;
  - Mostra 1.2.0 with its notes.
- **Depends on:** the `main` that includes 1.1.0 (MT-13, D195: the downloader, the layers and manifest, the launcher and `launch.json`, the notice, the hold, #417's rule); nothing from MT-14 (D199 item 1). It changes `packages/cli` (a new `update/`, `client.ts`, telemetry, admin and new commands, the release CLI's home rule), `packages/runtime` (a new `update/`, `service/`, `share/`'s blocker, `gate.ts`, the protocol server's in-flight counts and capabilities, `bin.ts`, the ledger check, the gateway during a switch), `packages/sdk` (the runtime link, the clean-up and its export, `.mostra-used`), `packages/mcp` (`artifact_wait`'s resume), `packages/protocol` (methods, notifications, diagnostics, the manifest's update fields), `packages/conformance` (skew scenarios), `packages/bundle` (manifest fields, the identity guard, the release check), `crates/mostra-win` (`mostra-win-service` reading the pointer file and watching starts), `tools/schemas/compat.ts`, `tools/plugins/` (the README's destinations), `skills/mostra/`, `release.yml` and the docs.
- **Evidence:** every check of the acceptance list on macOS arm64, Linux x64 and Windows x64 (Windows arm64 for the pointer-file switch), on the restart, reboot and update fixture it builds; the cross-version checks against 1.1.0's launcher and a synthetic future manifest; the clean-machine migration from 1.1.0 and from 1.0.1; the failure-injection suite (interrupted download, a layer that fails its check, each tampered attestation and identity, failed rehearsal, failed start, crash in probation, a sleep or clean shutdown in probation, unrunnable runtime, a CLI that fails at import, migration then failure); the skew scenarios; a critical release switching under a live Cloudflare stand-in link while an ordinary one waits; an agent run that asks the person nothing (labelled external); the post-release check green from npm on 1.2.0's promotion; the telemetry page updated in the same change, before the release; 1.2.0 on `next`, then on `latest` a day later, with its notes; the prose accepted (D149); #408 closed.

### MT-15. Pinned dependencies stay current (Mostra 1.2.1)
- **Owns:** none.
- **Builds:**
  - one registry of every pin Mostra ships, fetches or releases with (MT-13's layers, the warm set's integrities, the browser, `cloudflared`, npm inside Node.js, SQLite, CI tools, the Rust toolchain, the image's packages), each with where it lives, its upstream, its verification, its tests, its security feed and its support window, held to Renovate's configuration by a test (D197 item 1);
  - Renovate's custom managers for the pin files and `ci.yml`'s tool pins, said truthfully (the version only, the checksums filled on the runners), a Playwright group, and the daily check as a second job of `advisories.yml` with one rolling status issue and an issue per urgent item (D197 item 2);
  - the pins tool's `check|fill`, the `pins-verify` workflow on macOS, Windows and Linux runners handing its output to the daily session that commits it, CI's `pins` check, with `node-pins.ts` folded in, and the tool named apart from the bundle's `pins.ts` (D197 item 3);
  - `cloudflared`'s pin (`packages/bundle/cloudflared.json`, its three checks, its Renovate manager, its entry in the release manifest's `tools`) and the verify browser's reviewed pin (`browser.json`) (D197 items 1, 3; D196 item 5);
  - the per-pin test gates, the real-tunnel check (required on `cloudflared` pin changes with one retry on rate limits and a recorded override for an outage; weekly on `main` as an alert), and an image scan in a job of its own (D197 item 4);
  - `docs/agents/update-pins.md` (replacing `update-node.md`) with the release timings, the 48-hour target, the daily session's merge rules, how a release is marked critical and the weekly alert's runbook, the version-PR rule in `docs/agents/release.md` with a repository test, and every pin's version and date in VERIFIED_FACTS (D197 items 5, 6; D199 item 5);
  - the first pins release, Mostra 1.2.1.
- **Depends on:** the `main` that includes 1.2.0 (MT-16, D198: the updater that delivers its releases) and MT-13's formats (D195). Before MT-14, which runs the `cloudflared` this unit pins. It changes the repository's machinery (`renovate.json`, `tools/release/`, `.github/workflows/` (`pins-verify`, jobs in `ci.yml` and `advisories.yml`, the image scan), the pin files' data in `packages/bundle/`, `docs/agents/`, VERIFIED_FACTS), and no product code.
- **Evidence:** each pin's check, run against a seeded older version, finds the newer one; a seeded security release opens a labelled issue; a replaced upstream asset is reported; `fill` refuses a tampered asset for each verification kind (a digest, a published checksum, a signature); a pins pull request runs exactly its gates; the registry test fails on a pin Renovate watches and the registry doesn't; the real-tunnel check green on a `cloudflared` pin change and its retry, override and weekly alert shown; the repository test fails on a workflow that would open or merge a version pull request; Mostra 1.2.1 on `next`, then on `latest` a day later; its arrival on a clean computer with 1.2.0 by itself through MT-16's updater, downloading only the layers that changed, recorded by MT-16's post-release check.

### MT-14. Public links that last (Mostra 1.3.0)
- **Owns:** none.
- **Builds:**
  - `--public cloud|cloudflare|tailscale` on MT-13's `valueOptional` property, in the parser, help, `--help --json` and the CLI reference; `--cloud` kept as the short form; the flags that belong to one way; the edge cases (a folder named `cloud`, `share options` reserved, two ways); a bare `--public` and `--via` warned with `MOSTRA_SHARE_WAY_UNNAMED`; no fallback between ways, with `MOSTRA_REMOTE_NO_ACCOUNT_LINKED` as the `cause` of today's answers and `MOSTRA_SHARE_TOOL_INVALID` (D196 items 1 to 3);
  - the 12-hour default for public tunnel shares, the long-`--ttl` line, the warning `MOSTRA_SHARE_ACTIONS_PUBLIC`, and a hosted link's lifetime from the server's figures in the share's line, `share list` and the docs' table (D196 item 4);
  - the pinned `cloudflared` used: the runtime fetch through MT-13's downloader from MT-15's pin, prepared outside the share module's queue, the order (`MOSTRA_CLOUDFLARED`, the pin, an installed one, also when the pin can't run), the address from `/quicktunnel`, `MOSTRA_NO_TOOL_DOWNLOAD`, `MOSTRA_OFFLINE`, `mostra setup --all`, `doctor`'s support-window warning, the plugin README's destination and the security page (D196 item 5);
  - `share/options` and `mostra share options`, `limits.usage` on the operator port and the binding, a structured notice, `usage`, `lifetime` and `notice` in `mostra status --json`, and a request in mostra-cloud's issues (D196 item 6);
  - `keepsAddress`, `Shares.changingOnRestart()` in place of MT-16's one-line blocker, `share list`'s column and end, `daemon restart|stop|status` naming the pages that change, Funnel's restore until expiry, `reuse`/`reused` whatever `--ttl` says, `--new`, and `share stop <page>` after a restart (D196 item 7);
  - `artifact_open { share }` and `{ shareOptions: true }` on the local MCP server, a link created only in the request that returns it and withdrawn if that fails, `cloud` only on the remote one (D196 item 8);
  - the Skill's sharing reference with the rules (Mostra Cloud for pages meant for others when signed in; Tailscale or Cloudflare by context when Cloud can't be used), the plain words, "(it's free)", the owner-only banner in Mostra's frame with `--instead-of cloud`, every Skill, walkthrough, docs, MCP and hint instruction naming its way, and words about plans only from the server, with an informational link and no "Upgrade" (D196 items 9, 10);
  - the hosted review mirror: the pending table, held `review.*` events, `hosted/review` gated on the server's method list, the mirror tables in the next ledger migration, crops, garbage collection, `lost`, re-reads after a restore, and `review/export`'s merged list with `where` (D196 item 11);
  - MT-12's restore keyed on the share's way with the pinned `cloudflared`, `MOSTRA_SHARE_VISITOR_HIDDEN` on a page's first `cloud` share after a tunnel person with comments or drafts, and #337 narrowed to Cloudflare (D196 item 12);
  - MT-16's hooks: its restart, reboot and update fixture extended to every way, its lines, Skill paragraph and tests moved to `--public cloudflare`, a new Cloudflare share as an update opportunity, and staging's `cloudflared` prefetch;
  - the dossier rows the unit changes, the docs, and Mostra 1.3.0 with its notes.
- **Depends on:** the `main` that includes 1.2.1 (MT-15, D197: the `cloudflared` pin), and so 1.2.0 (MT-16, D198: the updater whose blocker, opportunities, staging and fixture this unit extends) and 1.1.0 (MT-13, D195: the downloader, the store and `valueOptional`), and MT-12's restore (D194 item 4). It changes `packages/cli` (`share`, `daemon`, `status`, `doctor`), `packages/protocol` (share methods, `hosted/review`, the operator port, the binding, `remote.ts`, diagnostics and `Diagnostic.cause`, the bundle schema), `packages/runtime` (shares, the tool lookup and Cloudflare driver, the server's binding and hosted home, imports, the link manager, review, the ledger, gc, the gateway's ticket, MT-16's update module), `packages/shell` (the banner), `packages/mcp`, `packages/bundle` (the build's check of the pin), `tools/plugins/`, `skills/mostra/`, the docs and the dossier.
- **Evidence:** every check of the acceptance list (T1 to T15) through the real CLI against a real daemon, with a real `mostra-runtime server` on loopback for `cloud`, the stand-in tunnels and a `file:` mirror for the fetch, on macOS arm64, Linux x64 and Windows x64, and the fetch also on Windows arm64; MT-16's fixture extended to every way; the external run X1 from clean Mac, Linux and Windows machines with no `cloudflared`, opened from a phone on mobile data, recorded in the progress report (labelled external); an agent run through the Skill choosing by the rules, including a fallback chosen by context, the banner on the person's own page and the stop-and-ask case; the prose accepted (D149); 1.3.0 on `next`, then on `latest` a day later, and arriving on a computer with 1.2.1 through MT-16's updater with its migration rehearsed; #407 closed and #337 narrowed to Cloudflare.

## After the first release

These packages follow the first release, v1.0 (D122, D170, D184). Their requirements carry the release label `v1.1` and follow the same rules: one owner each, a concrete check and evidence in the progress report. Windows is no longer among them: it ships in v1.0 (D146). Homes an organization owns (WP-33 to WP-35) come first: they are additive, nothing in v1's scope needs them, and they build on the finished remote MCP surface (WP-17), the shell's design pass (WP-20) and the docs site (WP-26).

### WP-33. Organization homes I: the server and the operator contract
- **Owns:** RM-10, RM-12, HO-12, HY-10, MC-05.
- **Builds:** the server's side of homes an organization owns, as D170 and INTERFACES §18.10 design them:
  - the directory: organization accounts, a home's handle and verifier, the member list with its two roles, the home a grant names, a default instance per account and home, and an artifact's access setting;
  - sign-in for a home: the device grant and the authorization code grant carry the home, the device and consent pages name it, and every token is judged against the member list at every request;
  - the hosted home's one check: read for every member (an artifact shared as private only for its owner member and admins), manage for the owner member and admins, run for the owner link, applied to every handler from one table; a link's follow carries only the events of the routes it owns;
  - the operator contract, additively: the handle's `setOrganization`, `setMembers`, `setMember`, `removeMember`, `members`, `transferHome`, `instanceLinks` and `revokeInstanceLink`; `actor` on `limits` queries, counters and events; a credential that names a home; `policy.link`'s `showMember`;
  - linked instances listed and revoked on the hosted home (`hosted/links`, `hosted/link.revoke`), and who minted each link recorded as an event;
  - remote MCP: the home chosen on the consent page, authoring on the member's default instance of that home;
  - the hosted shell's sender line for an organization, the member under it, and "the owner" of a team page as whoever may read the artifact;
  - the self-hosting page's example operator module for one shared home (prose with Mirza, D149).
- **Depends on:** WP-27 (the `main` that includes it); it extends WP-30, WP-31 and MT-03.
- **Evidence:** RM-10's, RM-12's, HO-12's, HY-10's and MC-05's checks against a real `mostra-runtime server` with the fixture operator module, with real owner instances linked by operator-issued keys that name the home and the device grant driven over HTTP; every existing remote suite passing unchanged with no operator module; external evidence from a chat host choosing a home on a deployed server, labelled as external.

### WP-34. Organization homes II: the owner's link and the CLI
- **Owns:** RM-11.
- **Builds:**
  - one link per server and home on the owner instance: the ledger's migration, credentials per link, and a connection, cursor and relay mark per link;
  - `remote/login` with `org`, the guard against a server that predates organization homes, `remote/status` per link, `remote/instances` and revoking one;
  - the share rule that never guesses a home, and sharing an artifact as private;
  - the CLI: `login --org`, `logout` with `--org`, `--personal` or `--instance`, `share --cloud` with `--org`, `--personal` or `--private`, `access`, `status`;
  - the conformance scenario `remote.organization`;
  - the Skill and docs for sharing into an organization (prose with Mirza, D149).
- **Depends on:** WP-33; it extends WP-29.
- **Evidence:** RM-11's check: a home written by the released version upgrades with its link, hosted artifacts and pending push intact; one instance holds a personal link and an organization's on one server, each with its own connection; the share rule's four cases; sign-in with `org` against the released server image fails and leaves no grant; WP-33's membership and removal cases repeated through a person's own sign-in; the kit's scenario against both reference hosts.

### WP-35. Organization homes III: reading across members and adoption
- **Owns:** RM-13, RM-14.
- **Builds:**
  - reads through the hosted home: `wait`, `results`, `events` and `artifact/list` with `hosted`, for artifacts the instance doesn't own, and `mostra list`, `results` and `wait` with `--cloud --org`;
  - a hosted home's deliveries sent to their artifact's owner link as the route names it at send time;
  - `artifact/release` and `mostra release`;
  - adoption: `remote/adopt` and `mostra adopt`, the hosted home's `hosted/adopt.begin`, `hosted/version` and `hosted/adopt.commit`, client files by `GET /files/<sha256>`, client-only versions in the owner's registry, the import of an artifact's history, and the commit that moves unsent runs and the route's owner with its plan recorded first;
  - what a removal does to a link's accepted runs, and the old owner's side of `artifact.adopted`;
  - the `adopt` operation of `limits` and the `artifact.adopted` operator event;
  - docs for members who leave, lost machines and an organization's always-on instance.
- **Depends on:** WP-34.
- **Evidence:** RM-13's and RM-14's checks: reads from an instance that holds nothing of the artifact; a page adopted with and without its source, with a pending delivery and a waiting run arriving once; two adopters racing; a server stopped mid-commit and finished after its restart; the previous owner returning.


### WP-21. Motion and decks
- **Owns:** KT-06, KT-07, RV-06.
- **Builds:** `@mostra/kit/motion` (`Timeline`, `Clip`, `useFrame`, `interpolate`, `spring`; play, scrub, loop, poster; reduced motion; time-and-region review anchors); `@mostra/kit/deck` (Slidev-style MDX grammar, layouts, clicks, notes, presenter view, print to PDF; Shiki, KaTeX and Mermaid blocks); the Remotion and GSAP adapters, user-installed with the license flow, as first-party plugins proven through `mostra plugin verify` (moved from WP-25, D184); the deck template and its gallery entry (moved from WP-26, D184).
- **Depends on:** WP-20, WP-25, WP-26.
- **Evidence:** deterministic frame screenshots; a deck fixture in three browsers; a printed PDF has one slide per page; presenter view syncs; Mirza reviews a representative deck; each adapter passes its baselines through `mostra plugin verify`, and the license acknowledgment of its engine is recorded in the lockfile.

### WP-27. Agent evaluation suite
- **Owns:** AX-08.
- **Builds:**
  - an opt-in, paced evaluation harness (D34, D64) that grows from the C03-A harness: scenarios over templates and journeys (one-off and long-lived, team, hosted and relay), first-pass `verify` success, turns to pass, and retention across turns;
  - per-run recording of provider, model, date and tokens;
  - small-batch pacing;
  - reports.
- **Depends on:** WP-26.
- **Evidence:** a pilot batch (announced to Mirza, GPT-only first) produces a report; the harness reproduces EVAL-01's base comparison; runs with Claude models only after Mirza approves them.

### WP-22. Terminals I: frames, renderer, recordings and capture
- **Owns:** TM-01, TM-03, TM-06.
- **Builds:**
  - frame schemas;
  - `@xterm/headless` replay with Unicode 11 widths;
  - `<TerminalGrid>` with a bundled font and procedural glyphs;
  - recorded mode with scrubbing and markers;
  - the `mostra-term-capture` crate (TestBackend buffer and scripted keys to frames);
  - `term dump` and terminal lint;
  - `mostra term record` (from WP-25, D122).
- **Depends on:** WP-20.
- **Evidence:** the fidelity fixture suite (the prototype's nine fixtures plus 256-color and truecolor grids) renders pixel-consistently across browsers within the stated threshold; the capture crate produces frames for scripted keys; dump goldens. (The zero-difference proof against WASM mode is TM-05, owned by WP-23.)

### WP-23. Terminals II: live, WASM and compare
- **Owns:** TM-02, TM-04, TM-05, TM-07.
- **Builds:**
  - the PTY host and `pty` port;
  - declared sessions;
  - the WebSocket terminal protocol with backpressure;
  - the xterm.js 6 WebGL engine as a first-party embed-engine plugin;
  - an asciicast v3 tee;
  - the Ratzilla template and WASM island with frame reporting;
  - `<TerminalCompare>` with synchronized playback, cell diff and cell-rectangle comments;
  - the xterm.js engine's contract proof through `mostra plugin verify` (from WP-25, D122).
- **Depends on:** WP-22, WP-16.
- **Evidence:**
  - htop, vim and a ratatui demo resize correctly live;
  - the recording replays to identical frames;
  - zero cell differences between capture and WASM for the template app;
  - compare and comments on cells;
  - the xterm.js engine plugin passes its baselines.
