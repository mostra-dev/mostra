# @mostra/runtime

The supervisor that owns a Mostra home: its ledger, its control socket, the host protocol server,
every child process, and the artifacts and versions published into it. Audience: the runtime bundle. `mostra-runtime host|daemon` (`src/bin.ts`) is
the bundle's entry point (D85); it never runs artifact code (RT-02).

## Invariants it owns

- **One owner per home (D81, RT-06).** The home's owner holds the ledger's exclusive SQLite lock,
  taken before anything else. The socket and `instance.json` only help others find the owner;
  never use either as a lock.
- **The ledger has one writer (D58, D71).** Only `ledger` opens `store/ledger.sqlite`, and nothing
  else in the process opens that file: POSIX drops the lock when any descriptor for it closes.
  Every write is one `Ledger.write` transaction, durable before it returns, and fails closed with
  `MOSTRA_HOME_GONE` when the file was removed.
- **Migrations only move forward.** Append a migration to `src/ledger/migrations.ts` and never edit
  a released one. Opening backs the ledger up first; a newer ledger is `MOSTRA_HOME_TOO_NEW`.
- **Every child goes through the process manager (RT-09, RT-10).** `ProcessManager.spawn` starts
  it in a group of its own (a process group on POSIX, a Job Object on Windows, `platform/launch.ts`)
  and records it in `child`, by PID and start time (creation time on Windows), before it may run.
  A child that starts a program in its own session (a PTY) adopts it with `child/adopt`; on
  Windows every descendant is already in the child's job.
- **Children die with their supervisor.** A Node child connects with `connectToSupervisor`, which
  ends its process group when the IPC channel disconnects. Packages that can't import this one
  (`@mostra/worker`, `@mostra/pty-host`) implement the same rule. On Windows the child's gate
  holds its Job Object with kill-on-close and ends it when its lifeline (descriptor 3) closes, so
  the child and its descendants end with the supervisor whatever the child does.
- **The platform layer owns every operating-system difference (WP-W1, RT-10).** `platform` is the
  one module that reads `process.platform`; everything else asks it (`WINDOWS`, `OS`) or calls its
  functions: home defaults, owner-only directories (mode 0700, or an owner-only access list on
  Windows), the control endpoint (a Unix socket, or the helper's owner-only named pipe on
  Windows), process identity, launching, ending and reaping children, renames that ride out
  Windows sharing violations, syncing, directory links (junctions on Windows) and sealing. A
  test (`platform-layer.test.ts`) fails on any other module that reads `process.platform`.
  Windows work goes through `mostra-win.exe` (`crates/mostra-win`), found by `helperPath()`.
- **Windows is supported like macOS and Linux (D146).** WP-W3 removed the development switch
  that admitted it while it was built; Windows on any architecture but x64 and arm64 fails closed.
- **The platform gate runs first (D35, RT-07).** No entry point touches the home before
  `checkPlatform` passes, and nothing platform-specific loads before it: native modules
  (`better-sqlite3`, `oxc-parser`) load on first use through `createRequire`, which a boundary rule
  enforces.
- **The supervisor never runs artifact code (RT-02).** It reads manifests by parsing (Oxc, YAML)
  and builds in a builder child per build (`builder/child/`, the only code that may import Vite and
  its plugins). The RT-02 audit (`test/integration/audit.test.ts`) records every module the
  supervisor loads.
- **A child runs only once it is recorded (issue #7).** `ProcessManager.spawn` starts every child
  behind a gate: on POSIX a `/bin/sh` that `exec`s the command after the supervisor wrote its
  `child` row; on Windows `mostra-win gate`, which creates the command suspended in its Job
  Object, reports its PID and creation time, and resumes it on "go".
- **A new artifact gets its instructions with it (AX-06, D162).** `artifact/create` writes the
  files of `publish/scaffold.ts`: the entry with its generated `id`, an `AGENTS.md` with the loop
  pinned to this runtime's release, and a `CLAUDE.md` that imports it. Its result and each file's
  exact text are recorded before any file is written, and a retried request (by this runtime or a
  newer one) completes each file that is missing or cut short, comparing bytes, and leaves one the
  author changed alone. The text is agent-facing prose (D74); the CLI's contract
  test checks that every command it shows parses.
- **Versions are immutable and appear atomically (VR-01, VR-02).** A version directory is built in
  `cache/staging`, sealed read-only, renamed into `versions/`, and becomes visible only when its
  ledger row commits; a failed publish removes what it placed, and the next start removes anything
  without a row. `version` rows have an UPDATE-refusing trigger; `event` is append-only.
- **No secret reaches a log or a report.** Every string the log writes passes through the
  instance's `Redactor`, and child output is redacted before it is kept. Pass the secrets a child
  receives in `SpawnSpec.redact`; variables named like secrets are redacted on their own.
- **Hosts reach the instance only through the protocol (D59).** Methods are defined in
  `@mostra/protocol` and served through `ProtocolServer`; port calls go only to the connection that
  registered the port.
- **Packages come only from the warm set and the artifact's lockfile (D95, DP-01 to DP-05).** An
  install runs pnpm 10 (never 11 or later, D94) in an install child through the process manager,
  in the artifact's directory with `artifactEnvironment`, never in the supervisor; the child is
  IPC-connected, so it and its lifecycle scripts end with the supervisor. An artifact's working
  lockfile changes only through `deps/add` or inside the transaction that commits a publish. A lock layout
  links every warm package through its `warm` symlink, so peers resolve to the one warm React; it
  counts only once it carries `.mostra-layout`. Every pin in a lockfile is exact, `lockDigest` is
  part of `envDigest`, and offline requests the store index can't satisfy fail before any child
  starts.
- **Only capability holders use an artifact (D06, D96 to D99, HY-01 to HY-03).** Every HTTP
  route is declared once in `gateway/routes.ts` with its intent, session and scope, and one runner
  applies `@mostra/protocol`'s `checkRequest` (exact Host, request target and headers, exact
  Origin, JSON content type, CSRF), then the rate limit, the origin-bound session and the scope,
  before any handler. Add a route by declaring it there, never by mounting a handler of its own.
  The app channel (`gateway/app.ts`, D175 item 4) runs those same specs for an inline page: its
  `app` session is presented only there and never by a browser, and only Host, Origin and CSRF,
  which guard a browser's ambient cookie, are left out.
  Unbuilt routes answer 501 behind the same checks, so a later package attaches a handler and
  repeats the scope test.
- **The ledger holds no capability secret.** Tokens, session cookies and CSRF tokens are stored
  only as SHA-256 hashes; a token's secret is derived from its ID under `<home>/keys/capability`
  (D97). A revoked token never changes again (a trigger refuses it); rotate in one transaction.
  A token works only at the shell origin it was minted for, and a link that names a version opens
  only that version, assets included (D97 items 9 and 10).
- **Guessing is limited per address and artifact, at the token check (D97, D189 item 10).**
  `presentToken` checks the limit itself, so concurrent guesses can't slip past it; frame tickets
  never count, and one address's wrong secrets never refuse a right one from elsewhere.
- **A `requestId` replays only its own request (D100).** Record results with `recordResult` and
  replay with `recordedResult` from `ledger`, keyed by `requestKey(method, params)`, in the
  transaction of the effect; never read or write `request` by hand.
- **Every served file comes from an intact version (FAILURE_MODEL §3).** `gateway/integrity.ts`
  checks a version against its output digest before its first file and again when a file's change
  time differs; serve through it.
- **The gateway binds `127.0.0.1` unless `--bind` says otherwise (D99, HY-02),** never
  remembered. `addressing` leases every port from 20000 to 32767 and binds every lease at start.
- **Viewers reach only published client builds (VR-03).** Artifact origins serve files only from
  a version's `client/` directory, through `serve.ts`, which refuses anything whose real path
  leaves that root. Serving a version starts no process (RT-05).
- **Every interaction change is one transaction with its events (IN-08, ARCHITECTURE §6).**
  Mutations, submits, signals, deliveries and views go through `interaction`, which appends their
  events with `appendEvent` inside the same `Ledger.write`; never append an event outside the
  transaction of its change. Readers learn of commits through `Ledger.onCommit`, never by polling.
- **Submissions are immutable and made only from the ledger (IN-05, IN-06).** The submit
  transaction reads the canonical draft and state; nothing a page sends becomes a submission. A
  trigger refuses any `UPDATE` or `DELETE` of `submission`, and a terminal `delivery` never
  changes. The submissions port is called only from `interaction/outbox.ts`, with an envelope built
  from the submission row; drafts leave only through `port/drafts.mirror`, as `kind: "draft"`.
- **A submission is durable before any delivery (IN-12).** Deliveries are rows in the submit
  transaction; the outbox only reads them, delivers one at a time per host in submission order,
  and records each answer. A crash between a host's answer and its record redelivers the same
  `deliveryId`.
- **Mostra wakes nobody (IN-09, D10).** A signal is one `signal.raised` event. No code path calls a
  host or notifies anyone because of a signal; hosts subscribe and decide.
- **Pages see only their own viewer's draft (D104).** `pageEvents` filters every stream and poll;
  a view belongs to one artifact and one viewer, checked on every request that names it.
- **One channel policy per view (D108).** The ticket resolves the policy once (`gateway/controls.ts`:
  a registered `trustedControls` port, else the home's `submitChannels`, else both) and stores it
  on the view; the submit transaction and the artifact's writes to `review.<set>.choice` check that
  record, before anything else, including a repeat of an earlier submit. A port that fails or
  doesn't answer within 5 s narrows the view to the shell channel; it never widens it.
- **A session's person is decided once, at the link's exchange (D143 item 2).** A link minted
  with a viewer acts for it; otherwise `gateway/identity.ts` asks a registered `identity` port
  (headers without `cookie` and `x-mostra-*`) and the session row keeps the answer
  (`session.viewer_id`), which the frame's session inherits through its ticket. A host that took
  identity over and fails, times out, answers nonsense or is expected but away refuses the
  exchange (503 `MOSTRA_HOST_IDENTITY_UNAVAILABLE`); nobody silently becomes the local user.
  The ports the instance calls are `SUPPORTED_PORTS` in `instance/index.ts`.
- **A face is judged by its socket, never by a header (D158 item 1).** Every external address
  (a tailnet, Funnel or Cloudflare address, a host's external base) is a face: its own listener on
  loopback (`addressing.listenFace`), with one origin, one exact `Host`, one way in (`via`) and one
  frame-session mode, serving the shell's routes or one artifact's (`gateway/index.ts`, `Way`).
  Tailscale forwards whatever `Host` a client sends, so nothing may pick a face, an origin or an
  identity from `Host`. Tailscale's identity headers count only on a tailnet face, from a loopback
  peer, never beside `Tailscale-Funnel-Request` (`gateway/identity.ts`, `tailnetPerson`); over any
  tunnel a session without a named person is its link's own viewer (`link:<tokenId>`), never the
  home's local user.
- **Worker-mode frames are signed by the worker, streams by tickets (D70, D158 item 5).** In worker
  mode a frame session travels only as `X-Mostra-Frame`, which only same-origin script (Mostra's
  worker) can add; a cookie never authenticates it, and a header never authenticates a cookie
  session. Event streams, polls and WebSockets bypass the worker with single-use tickets
  (`capabilities.mintStreamTicket`, redeemed once, rechecking the session and its link); a stream
  through the worker, or on a face streams don't pass, is refused so every client long-polls.
- **A share ends once, and every end revokes its link (D158 item 3).** `share/index.ts` serializes
  starts and stops; a `share` row only ever ends (a trigger); a tunnel shared by several shares
  (Funnel's shell, tailnet faces) stops when the last one ends. Tunnels are recorded children of
  the process manager, foreground `tailscale serve|funnel` (whose configuration goes with them) and
  `cloudflared tunnel --url`; nothing ever runs `tailscale serve --bg`.
- **A restart keeps a public link's person (#394, D194 item 4).** A quick tunnel's address dies
  with the instance, so `recover()` sets each such share up again as a new share whose link is
  bound to the person the ended one acted for (`share/people.ts`, `personOf`); the next
  `share/start` of the page gives that person back once: the link itself, or, asked for a lifetime, a link of that lifetime bound to them (`theirs` in `start`). A later public share continues an ended link's person
  only under `continuable()`'s five conditions, never by a guess between two people's links, and
  otherwise warns with `MOSTRA_SHARE_VISITOR_HIDDEN` (`hiddenPeople()`).
- **Orphans are derived, never stored (D109).** A field is an orphan of a view when the view's
  version's `fields` coverage (`builder/coverage.ts`) doesn't cover it; nothing moves or drops a
  field. Coverage that can't be known is open: a version never orphans an answer by a guess.
- **Plugin code runs only in children, and only once its licenses are acknowledged (D31, RT-02).**
  `plugin/add` and `pack/add` stage the lockfile change with install scripts held back
  (`Dependencies.change`), check the manifests, ranges, scope and conflicts and disclose every
  license of the packages' production dependencies before any of their code runs, then run the
  held scripts (`pnpm rebuild`) and load each entry in a plugin child (`kind: "plugin"`, through
  the process manager) to read its stamp. The working lockfile changes only after all of it
  passed; a refusal leaves it as it was. An acknowledgment, once recorded, stays. `verify` and
  `publish` load the recorded plugins again (`Plugins.check`), so no version records a plugin this
  release can't load. The CLI runs a plugin's command in its own process, never the supervisor.
- **Artifact server code runs only in workers (RT-02, RT-03, D129).** `workers/pool.ts` keeps one
  worker per version with server code, started through a `WorkerLauncher` that gets a version
  reference, never a path; `workers/launcher.ts` holds the local launcher (the process manager,
  `artifactEnvironment`, the heap limit, the channel on descriptor 4) and the socket launcher
  tests use. A replacement starts only once a stopping worker has exited. A worker's crash, OOM
  or hang ends it alone: the pool restarts it with backoff, parks it after more than five crashes
  in ten minutes, and appends `worker.crashed`; a publish clears the park for calls (`pool.clear`)
  and live producers (`live.unpark`) alike. Server code's packages run from the layout the version
  was built against (D135): the local launcher asks `Dependencies.runtimeModules` for it before a
  worker starts (installing a removed layout from the store, or a pinned one when the warm set
  moved on) and passes it as `--modules`.
- **A run is recorded before it starts, and ends once (AC-02, AC-03, D130).** `actions` inserts the
  run (`interaction/runs.ts`) before a worker sees it; keys and client keys join existing runs; a
  run cut off by a crash or a stop ends `failed` with reason `interrupted` and is never retried
  (D24). A finished run and its result batches never change, and no insert replaces them
  (triggers). A page sees a run only through a link that may run its function, and a run without
  a key only as its own viewer: `runVisible` in `interaction` decides it, before anything is
  attached to the page, and for every `action.*` event on its stream. A function its version
  doesn't have, and arguments `checkArgumentFrames` refuses, are refused before a run is recorded
  or a worker starts (D136). Server code's signals and `host.*` events carry the calling viewer;
  pages see only their own viewer's signals and never a `host.*` event (`visibleTo`).
- **Secrets reach server code only as answers on its channel (D44, D124, D131).** `secrets` keeps
  values as 0600 files, never in the ledger; `secret()` asks the host's port, then the artifact's
  store, then the home's. Every value handed out is registered with the redactor, and logs, run
  logs, run progress, errors (live sources' too), events, run results, action-written state and
  live values pass through it. Serializer batches (results, live values) go through
  `redactFrames`, which redacts values rather than text (bytes included, `$` escapes kept); other
  new output of server code goes through `redactValue`. A multi-line secret is protected line by
  line too, since child output is kept a line at a time.
- **Live updates and run progress are never events (LL-04, D130).** They travel on the
  `interaction/ephemeral.ts` bus to the pages and polls that asked within the last minute, without
  an `id`; the ledger keeps the latest live value and the ring, and pages read again after a gap.
  What a slow reader hasn't taken is coalesced (`bus.coalesce`): a source's newer value in latest
  mode replaces its older ones, and a run's contiguous deltas merge. Which artifacts have live
  sources is kept in memory (`instance`), so reconciling never scans every artifact.
- **Presence is never stored, and the roster settles in the transaction that changes it (CO-02,
  CO-04, D168).** Who is here, cursors and selections live in `interaction/team.ts`'s memory only
  (a 30 s lease, 20 posts a second per view, one coalesced `presence` message per artifact at most
  every 50 ms), and the integration suite reads every ledger table for them. `respondents` and
  `presence` messages go only to views that asked for them (`bus.send`), so a version built before
  them never receives a kind it doesn't know. Every submission, import and roster change calls
  `settleRoster` in its own transaction, which appends `roster.completed` once per completion;
  `submitted:all` is read from the events, and on an owner instance answers only once every
  submission a completion names is held. Pages never see `roster.*` events, nor another person's
  `ref`, email or viewer ID: they see `peerKey`'s `vk_` keys, under the manifest's
  `team.visibility` (`rosterForPage`, `TeamTraffic`), and the owner as `names`.
- **verify never touches the home, and publish never skips it (D41, D138).** A verify run serves
  its build from a sandbox (`verify/sandbox.ts`): a scratch ledger in `cache/verify/runs/<run>/`
  with the real interaction, actions, live and gateway code, its own worker pool and two listeners
  on free ports between the lease range and the dynamic ranges (`addressing`'s short-lived ports,
  32768 to 49151, D178), reached only with links minted there. Nothing reaches
  the home's drafts, state, events, hosts or deliveries, and the human-facing gateway serves
  published versions only. In the sandbox, a function that didn't opt into `dryRun()` is refused
  before anything is recorded (`MOSTRA_VERIFY_ACTION_SKIPPED`), and documents get the verify
  target as they are served, so verify's build stays byte-identical to what publish promotes.
  Publish gets the verdict cached for its digests (`cache/verify/`) or runs verify, refuses on
  errors, records error codes with `force`, never publishes what didn't build, and records
  `verify: { status, verifyRevision }` on the version (migration 8): only a `pass` is ever a
  regression baseline. Playwright, axe and the type checker run in children (`@mostra/verify`'s
  runner, `typecheck`), never in the supervisor (RT-02's audit covers verify).
- **A dev preview is never a viewer's path (VR-03, VR-08, D140 item 12).** `mostra dev` serves
  unpublished source only from its session's sandbox: listeners on short-lived loopback ports (as
  verify's), a link minted in the session's scratch ledger, the gateway's route table and
  checks in front of the dev server (`gateway/dev.ts` proxies files and the HMR WebSocket, without
  Mostra's cookies), and a dev server that answers only requests carrying the session's secret.
  The home's gateway never proxies to it, no home link opens it, and a non-loopback `--bind`
  refuses it. A session belongs to the connection that started it, keeps a daemon from its idle
  exit, and its directory is removed when it ends and at every start.
- **An artifact's shared state lives in one home at a time (D190 item 4, #232).** While it is
  hosted (or a share of it is starting) the owner's ledger refuses shared-state writes
  (`refuseElsewhere` in `interaction/fields.ts`, `MOSTRA_REMOTE_STATE_ELSEWHERE`), and a hosted
  copy that handed it back (`state_handback`) refuses them too; `replaceState` is the one way it
  moves. A share that starts hosting reads the state in the transaction that records the hosting
  and sends it with the first push (`link/manager.ts` `host`); the last share's stop takes it home
  through `hosted/release`, whose link revocation, read and mark are one hosted transaction
  (`server/hosted.ts`), so a write racing the stop is either in what comes home or refused.
- **A remote server holds many tenants and runs none of their code (ARCHITECTURE §15, D165, D167).**
  `src/server` serves hosted homes behind one front that routes by the exact `Host`; every lookup
  of a route, a file, a link or a home names its home, so two accounts hosting one artifact ID never
  meet (RM-03), and a label, the server's or an operator's, is issued once and never moves. Hosted
  origins take no cookie: sessions travel in headers, the shell runs under Trusted Types, and
  sign-in happens only on the API origin. Everything an operating layer adds comes through the
  operator ports (`server/operator.ts`), each time-limited with a no-op default; the open server
  holds no billing, quota, mail, webhook, scoring or placement code (`test/unit/open-server.test.ts`
  fails on one). The `invitations` port's queue keeps a personal link's token ID, never its URL
  (whose fragment is its secret): the URL is built from the token when the operator takes the
  invitation (`HostedHome.invitationLink`), and a link that stopped working is dropped (D168).
  Viewer input never waits on the operator past its bound: `limits` is asked for a relayed run,
  a waiting run and a plain call before anything is recorded or relayed, and no answer lets each
  through (`server/relay.ts`, D169). A sender line's verifier is the one recorded on the identity
  (`identity.verified_by`), never the configuration now (D169). An open home with nothing
  happening writes nothing: its high-water marks (`home_cursor`) are written when it opens and
  closes, and in between only where a mark moved (a conditional upsert), so a backup replicator
  has nothing to ship (`server/data.ts`, MT-05). The consent page names a metadata-document client as the server's own
  only when `operatorClients` names it, and asks its consent once per account as for any other
  (`server/oauth-clients.ts`, MT-05). A person signs out of the API origin by a `POST /signout`
  only its own pages (their `Origin` and the session's CSRF token) or an operator's own app (its
  pages' exact `Origin`) can send, never by a `GET`, and goes back only to an address the client
  registered; a hosted page's sign-out puts its session back on the route's anonymous viewer and
  ends the account's frame sessions on that link, a frame ticket is good only while its shell
  session acts as the viewer it was minted for, and a frame entering as another viewer ends the
  session it held (`gateway/capabilities.ts`, `server/authorize.ts`,
  `server/hosted-pages.ts`, MT-06). Expired sign-ins are removed by a sweep on its own timer, never
  inside a request (`server/sweep.ts`), and metering windows start on multiples of the operator's
  `metering.windowSeconds` (`server/metering.ts`, MT-06). Every path of the API origin a page draws
  or a form continues at passes `localPath` (`@mostra/themes`), which refuses one a browser would
  read as another origin.
- **A chat app builds pages only where the machine's owner allowed it (D189 items 2, 3).** The
  owner instance keeps its link's authoring mode (`remote_link.authoring`: `full`, `browser`,
  `off`); the server only reads it (`link/manager.ts`). `browser` is checked by the publisher, the
  dependency resolver and the builder's own registry (`publish/page-code.ts`), never by asking the
  page, and verify and crops in that mode go through `verify/egress.ts`, whose address rules are
  `net`'s. The server routes each authoring call by the link that holds the page
  (`server/authoring.ts`); a new rule there keeps "a page goes back where it was made".
- **The open server bounds what it holds, by setting (D189 item 11).** Every bound is a key of
  `bounds` (`server/bounds.ts`, `config.ts`) with a default, read once at start, and its refusal
  names it; a new bound joins that list, the self-hosting page and INTERFACES §18.1. Viewer input
  that shrinks what is held (a field cleared) is never refused.
- **A hosted home's active time is its work (D190 item 19, #251).** `home.activeSeconds` comes from
  `ActivityClock` (`server/activity.ts`), marked by `DataDirectory.touch` and each request that
  opens a home, and by a home serving an open page at each window; the binding's heartbeat
  (`keepsAliveOnly`) marks nothing and isn't a relay message. Count a new kind of work by touching
  the home where it arrives. `/health` says only that the server is up; `ServerHandle.openHomes()`
  is the operator's count, and a limit refusal's numbers go through `limitDetails`
  (`server/operator.ts`) into its message and `Diagnostic.limit` (D190 item 15).
- **The shell and every artifact are separate origins (SH-01).** The shell page may be framed by
  nothing and sends `Cross-Origin-Opener-Policy: same-origin`, so no popup of a frame can navigate
  it; an artifact document may be framed only by its shell (D98 items 4 and 7).

## Where things are

`src/index.ts` is the public interface; `etc/runtime.api.md` is its API report. Modules each have
one `index.ts`, and imports between them go only through it (REPO_STANDARDS §3):

| Module | Owns |
|---|---|
| `home` | Platform gate, home and runtime-directory resolution, permissions, the socket name, taking the lock or finding the owner, `instance.json`, the home's settings (`config.json`) |
| `platform` | Every difference between POSIX and Windows (WP-W1): default homes, owner-only directories, the control endpoint (`control.ts`: the Unix socket or the helper's pipe, with its frame protocol), process identity (`identity.ts`), the child gate, Job Objects and reaping (`launch.ts`), file operations (`files.ts`), base environments, and running the Windows helper (`helper.ts`) |
| `ledger` | The SQLite ledger: lock, pragmas, migrations with backup, integrity, error mapping |
| `processes` | Process identity (PID plus start time), the process manager with its gate, reaping, the child side of IPC, the artifact environment children of artifacts get |
| `protocol-server` | The JSON-RPC dispatcher for stdio and the socket, session rules, the session methods |
| `builder` | The `RenderMode` contract and its SPA implementation; `child/` is the builder process (Vite, MDX, Tailwind, the `"use server"` stubs, the scan of actions, live sources, pages and field coverage (`child/fields.ts`, D109), and the confinement of imports to the build's packages); `coverage.ts` matches a version's coverage (`coverageMatcher`), which `readFieldCoverage` in `index.ts` reads back from `registry.json` |
| `deps` | The warm set, the static import scan, lockfiles, working lockfiles and the store index in the ledger, lock layouts in `deps/locks`, the pnpm 10 installer, offline answers, `deps/add`; the kit's on-demand libraries (WP-19): those the kit's modules an artifact uses import, installed at the kit's pins with its overrides (`kitPeers`, `kitOverrides` in `builder/kit-files.ts`); `child/install.ts` is the install child, which connects to the supervisor and runs pnpm in its process group |
| `publish` | Sources, ignore rules, snapshots (tar.zst), digests and version IDs, manifest extraction, the publish pipeline, the `artifact/*` and `deps/add` methods |
| `registry` | Artifacts, versions and source bindings in the ledger, identity and ID conflicts, the sealed version store, recovery at start |
| `interaction` | Viewers and views, with each view's controls (D108); documents, fields and mutations with per-field compare-and-set (`fields.ts`); the policy in force (`policy.ts`); the submit transaction with its channel check and orphans (`submissions.ts`); the trusted Choose, carry-over and follow; signals; the outbox and draft mirrors (`outbox.ts`); events with filters, compaction and subscriptions; `wait`; results as JSON and Markdown; the `state/*`, `results/get`, `results/list`, `wait` and `events/*` methods; the roster, its rounds, status and the visibility projection (`roster.ts`, D168); presence and the roster's ephemeral pushes (`team.ts`) |
| `addressing` | The bind (`--bind`, `--url-host`), origins and exact Host allowlists, port leases in `port_lease`, binding a lease and leasing again when its port is taken, faces' loopback listeners (leased under `face`, or ephemeral), the frame-session mode for an origin pair |
| `gateway` | Capability tokens, links, sessions and frame tickets (`capabilities.ts`); the channel policy a ticket resolves (`controls.ts`); the browser protocol's `fields`, `submit`, `signal`, `events` and `events/poll` on artifact origins, and the shell's trusted `submit`, `review/choose`, `follow`, `carry` and its own stream (`browser.ts`), for every revision served; the route table and its checks (`routes.ts`); the HTTP listeners, with the 1 MiB header limit and the cookie-clearing 431 page (`listener.ts`); static files (`serve.ts`); version integrity for served files (`integrity.ts`); the shell and artifact routes, faces and hosts' external bases (`externalBase`, `external_base`), worker-mode entry, stream tickets, and `view/url`, `view/rotate`, `view/revoke` (`index.ts`); the worker-mode bootstrap page and service worker (`worker.ts`); Tailscale's identity headers (`identity.ts`); `roster/*`, whose personal links it mints in the roster's transaction, and the `respondents` and `presence` routes (`team.ts`, D168). The app channel (D175 item 4, `app.ts`): `app/open` opens a view through a link's secret with an `app` session, and `app/request` runs one browser-protocol route through the same route specs and their session and scope checks, for a page inline in an MCP Apps host. |
| `share` | Shares (D158): `share/start`, `share/stop` and `share/list`, their rows, plans, expiry, recovery after a restart and the busy count (`index.ts`); the tunnel children (`tunnel.ts`); Tailscale Serve and Funnel (`tailscale.ts`) and Cloudflare quick tunnels (`cloudflare.ts`). The tools are found by `platform/tools.ts` (`MOSTRA_TAILSCALE`, `MOSTRA_CLOUDFLARED`, `PATH`, the usual install places) |
| `actions` | Plain calls and durable action runs (D54, D130): starting, joining, attaching, cancelling and recovering runs, flushing their progress, log and result batches, the worker bridge for `secret`, `signal`, `emit` and `state` |
| `workers` | The `WorkerLauncher` seam with the local and socket launchers (D124), and the pool: one worker per version, start, ping watchdog, idle eviction, crash kinds, backoff and parking (D129, D133) |
| `secrets` | The home's secret store, the `secrets` port's precedence and `secret/set`, `secret/list`, `secret/delete` (D131) |
| `live` | Live sources (D56): the latest value and ring in the ledger, `live/push`, which producers run (views' interest, host subscriptions, `always`), and their updates; a producer's values are stored together, at most 500 a transaction a turn after they came, each before it is published (AC-08, a synced commit a value held the event loop on a slow disk) |
| `service` | The daemon's idle exit (`idle.ts`) and the per-home login service (`unit.ts`: launchd, systemd, or Task Scheduler with the helper's windowless launcher on Windows) (D133, D151) |
| `gc` | What keeps a version (`REFERENCE_SOURCES`, one named source per rule, checked against every ledger column that names a version by `test/unit/gc.test.ts`), the collection that marks versions in `version_collected` and removes their files, unreferenced snapshots, lock layouts, store packages and verify caches, serialized against publish, verify and installs by the instance's `Gate` (`src/gate.ts`), and `gc/run` (D140 item 14) |
| `plugins` | Plugins (D30, D31, WP-16): `plugin/validate`, `plugin/add`, `plugin/list`, `plugin/remove`, `plugin/export` and `plugin/commands` (`methods.ts`); reading and checking a plugin package (its manifest, contract ranges, scope, entries, conflicts with other plugins and the home's), license disclosure over its production dependencies and acknowledgments (`index.ts`), JSON locations for diagnostics (`location.ts`); `child/host.ts` is the plugin child, which loads an entry to read its stamp (`plugin/inspect`) and runs an exporter on a version's read-only files (`plugin/export`). Mostra's bundled plugins (scope `bundled`, D175 item 3: `locateBundledPlugins`, below an artifact's and the home's, never removable), and `app/page`, a version's MCP App made by its `mcp-app` exporter and kept in `cache/mcp-app/`. |
| `packs` | Source packs (EX-03, WP-16): `pack/add`'s reading of shadcn registry items by every address shadcn takes and their registry dependencies (`read.ts`: bounded `https:` reads through the environment's proxy, GitHub refs pinned to a commit), and their installation as shadcn would (`index.ts`: places, import rewrites, one stylesheet, npm packages and licenses in one lockfile change, files written all or nothing; `shadcn-style.ts`: an item of shadcn's `base-nova` or `radix-nova` style rewritten as its CLI does, icon placeholders and style markers, #219, held equal to shadcn's own transformers by `shadcn-style.test.ts`) |
| `dev` | `mostra dev`'s sessions (D140 item 12): the source mirrored into `cache/dev/<session>/root`, the dev server in a builder child (`builder/child/dev.ts`, Vite in middleware mode, answering only with the session's secret), the sandbox the preview is served from (`verify/sandbox.ts` with `dev`), and `dev/start`, `dev/stop` and `dev/notify` |
| `demos` | Web demos (D185, WP-24): each demo's build run in its source folder through the process manager (`demo-build` children, one at a time per folder, its tree ended at its time limit), its output checked (an `index.html`, every root-absolute address under its base), kept in `cache/demos/<digest>/` by the digest of its source, command, settings and base, and the review agent written into its pages (`index.ts`). `publish` builds a version's demos and keeps them under `client/_mostra/demos/<name>/`; `demo/build` builds on demand; the gateway serves them behind the frame session with an SPA fallback |
| `exports` | The `static`, `html` and `snapshot` export classes (D185 item 7): a scratch copy of the version, its demos rebuilt under `--base`, a snapshot's answers, state and live values read from the ledger (sensitive fields left out), the built-in exporter run in a plugin child (`@mostra/plugin-mcp-app`'s `staticExporter` and `htmlExporter`), the warnings that name what the export loses, `--strict`, and one rename into place. `bundle` stays `publish`'s |
| `verify` | The pipeline and the verdict cache (`index.ts`), the sandbox a run serves its build from (`sandbox.ts`), the type check in a child (`typecheck.ts`), field-ID lint (`fields.ts`), regressions against the last passing version (`regression.ts`), and the client of the runner child (`runner.ts`) (D138); `artifact/verify` is in `publish` |
| `link` | The owner's side of a remote server (WP-29, D165): sign-in by the device grant or an operator's key (`manager.ts`, `remote/*`), the network binding with heartbeats and in-band tokens (`binding.ts`), version pushes, the sync cursor and imported submissions (`hosted.ts`), the relay's runs, calls and live producers (`relay.ts`), and relayed authoring confined to the MCP workspace (`author.ts`). Submissions read again one at a time in the hosted order, a delivery held behind an earlier one that waits, a read refused for good ending its row (`reimport.ts`, #139); a workspace's fingerprint for #157's runs (`workspace/fingerprint`), and a relayed verify's stages sent back (`relay/author.progress`, #157). |
| `server` | The remote server (WP-29, WP-30): the front and its exact-Host routing (`index.ts`, `routing.ts`), the data directory, locks and hosted homes opened on demand (`data.ts`, `directory.ts`, `hosted.ts`), the API origin (`api.ts`), the authorization server and sign-in (`auth.ts`, `authorize.ts`, `oauth-clients.ts`, `providers.ts`), hosted pages' rules and chrome (`hosted-pages.ts`), client addresses and rates (`clients.ts`), the relay (`relay.ts`), operator ports, events and metering (`operator.ts`, `feed.ts`, `metering.ts`), the server handle and removal (`handle.ts`, `remove.ts`), and remote MCP on `@mostra/mcp`'s factory (`mcp.ts`). Each version's MCP App, made here from the version's own client files by the bundled exporter in a child process (`plugins/bundled-page.ts`) and kept written once (`app-pages.ts`, D175 item 8), never one an owner sends; the render policy per chat host, `chatHosts` read as openly as before and each client's answer kept a minute (`chat-hosts.ts`, D160). |
| `instance` | The composition root: start-up and stop order only, no policy |

`src/log.ts` is the supervisor's JSON-lines log in `<home>/logs/`. `src/faults.ts` reads
`MOSTRA_TEST_FAULTS` (`<point>:throw|crash|hang`, comma-separated), the fault points tests use to fail
or SIGKILL the instance at a named step (`publish:after-build`, `spawn:before-record`, or `spawn:before-record:<kind>` for one kind of child …), or to
hang a child (`builder:build:hang`: each builder never answers its build, issue #18);
`MOSTRA_TEST_BUILD_TIMEOUT_MS` shortens the 180 s build limit and `MOSTRA_TEST_INSTALL_TIMEOUT_MS`
the 300 s install limit, and `MOSTRA_TEST_CLOCK_OFFSET_MS` moves the gateway's clock forward
(token expiry, session age) without waiting, and `MOSTRA_TEST_PORT_TIMEOUT_MS` shortens the 30 s limit on host port calls; `MOSTRA_TEST_CONTRACT_VERSIONS` (JSON, `{"exporter":["7.0.0"]}`) makes the instance serve those contract versions in place of this release's, so a recorded plugin goes out of range at load; `MOSTRA_TEST_GITHUB_API` and `MOSTRA_TEST_GITHUB_RAW` point GitHub registry addresses at a local fake; `MOSTRA_TEST_BROWSER_REVISION_NEXT` makes the gateway also serve a newer, test-only browser-protocol revision with today's handlers (VR-10); `MOSTRA_TEST_REQUEST_LOG` makes every gateway listener log each connection and request it sees and how it ended (`gateway.connection`, `gateway.request`, `gateway.request_closed` with `headersSent` and `finished`), the path only, never a query or a header: the browser suites set it, so a request a browser saw go unanswered shows whether it arrived (#66). These are for tests only. `MOSTRA_OFFLINE` (not a
test variable) makes the instance offline: packages resolve only from the home's store.
`MOSTRA_TEST_WORKER_IDLE_MS` shortens workers' idle eviction, `MOSTRA_TEST_WORKER_BACKOFF_MS` their
first restart delay, `MOSTRA_TEST_WORKER_START_TIMEOUT_MS` the 60 s a worker has to answer its start
(`worker:start:hang` in `MOSTRA_TEST_FAULTS` sends it none, #111), `MOSTRA_TEST_INTEREST_LEASE_MS` the minute a page's interest in a run or live
source lasts, `MOSTRA_TEST_IDLE_EXIT_MS` the daemon's 30 idle minutes, and
`MOSTRA_TEST_WORKER_HOST` sends every launch to a worker host listening on that socket
(`test/fixtures/worker-host.mjs`, D124). `MOSTRA_WORKER_ENTRY` points at another build of
`@mostra/worker` (default: `worker/dist/main.js`, or its source under `@mostra/source`).
`MOSTRA_VERIFY_ENTRY` points at another build of `@mostra/verify`'s runner (default: `verify/dist/main.js`); `MOSTRA_TEST_VERIFY_TIMEOUT_MS` shortens verify's 120 s, `MOSTRA_TEST_SMOKE_INTERACTIONS` the smoke test's 200 interactions, `MOSTRA_TEST_VERIFY_IDLE_MS` the runner's 10 idle minutes, and `MOSTRA_TEST_UNVERIFIED_PUBLISH` makes publish skip verify's gate, for the suites of other features only: such a version records no verdict and never counts as passing (`testHome` sets it; `verifiedHome` keeps the gate). `MOSTRA_SHELL_DIR` points the gateway at another build of `@mostra/shell` (default:
`shell/dist` beside the runtime package); without one the shell's pages answer
`MOSTRA_ENV_SHELL_MISSING` and the instance still starts. `MOSTRA_TEST_TUNNELS` names a directory of
stand-ins for `tailscale` and `cloudflared` (`<dir>/tailscale.mjs`, `<dir>/cloudflared.mjs`, run on
this Node.js; the conformance kit ships them in `packages/conformance/tunnels/`), which forward
plain HTTP on loopback as the real tools forward from their networks, add what each adds and hold
responses back as quick tunnels do; `MOSTRA_FAKE_TAILNET_USER` (`login|Display Name`),
`MOSTRA_FAKE_TAILSCALE` (`stopped`, `no-serve`, `no-funnel`), `MOSTRA_FAKE_TAILSCALE_SERVED` and
`MOSTRA_FAKE_CLOUDFLARED` (`fail`) script them, and `MOSTRA_TEST_SHARE_PROBE_MS` sets how long a
new quick tunnel's names are waited for (0: not at all). Tests only, like the rest.

The remote server's test hooks, tests only: `MOSTRA_TEST_NETWORK_FILESYSTEM` (a directory treated
as a network filesystem), `MOSTRA_TEST_ACCESS_TTL_MS`, `MOSTRA_TEST_GRANT_RECHECK_MS` (how often a
binding's grant and an account's standing are asked again), `MOSTRA_TEST_ROTATION_GRACE_MS` (a
refresh token's 30 s), `MOSTRA_TEST_CIMD_ORIGIN` (one loopback origin a metadata document may come
from), `MOSTRA_TEST_OIDC_INSECURE` and `MOSTRA_TEST_GITHUB_BASE` (providers' fakes on loopback),
`MOSTRA_TEST_OPERATOR_DISPATCH_MS` and `MOSTRA_TEST_METER_WINDOW_MS` (the operator's outbound
queue and meter), `MOSTRA_TEST_HELD_SNAPSHOT_MS` (how often every held level is sent again, a day
by default), `MOSTRA_TEST_SESSION_TOUCH_MS` (how often a session's last use is written, an hour by
default, which idle expiry reads), `MOSTRA_TEST_CURSOR_MARK_MS` (how often an open home's
high-water marks are looked at and written when they moved, 10 s by default),
`MOSTRA_TEST_SIGNIN_SESSION_MS` (a browser's 7-day sign-in on the API origin) and
`MOSTRA_TEST_SIGNIN_SWEEP_MS` (how often expired sign-ins are swept, hourly by default),
`MOSTRA_TEST_FILE_GRACE_MS` (how long a file no home names is kept, a day by default),
`MOSTRA_TEST_PENDING_PUSH_MS` (how long a push not yet complete holds its version's output, ten
minutes by default), the fault point `remove:after-purge` (`MOSTRA_TEST_FAULTS`, a removal cut off
between its two databases), the relay's `MOSTRA_TEST_RELAY_*`, and `MOSTRA_TEST_BINDING_TRACE` (every binding
message, for the secrets grep). `test/fixtures/operator.mjs` is an operator module with a control
server (`test/operator-support.ts`), and `test/oauth-support.ts` a browser on the API origin.

To serve a new protocol method, define it with `pnpm gen protocol-method` in `@mostra/protocol`
([playbook](../../docs/agents/add-protocol-method.md)), implement it in the module that owns its
behavior, and pass a `handler(definition, fn)` to the `ProtocolServer` that `instance` builds.
`handler` lives in `protocol-server/server.ts`; export it from the module's `index.ts` when the
first module outside `protocol-server` needs it.

## Tests to run

- `pnpm --filter @mostra/runtime test`: unit tests in-process (`test/unit`).
- `pnpm --filter @mostra/runtime build && pnpm --filter @mostra/runtime test:integration`: the
  built binary as real processes (`test/integration`): the protocol suite over stdio and the
  socket, racing starters, stale sockets, reaping after SIGKILL, the platform gate, publishing,
  faults at every publish step, the RT-02 module audit, rendering versions in Chromium
  (`pnpm --filter @mostra/runtime exec playwright install --only-shell chromium` once), and
  on-demand installs against the local registry in `test/registry.ts` (`deps.test.ts`), and the
  gateway through a real daemon (`gateway.test.ts`: serving with no process, route
  enumeration, restarts, a week of simulated time, binds, leases), and the interaction ledger through
  a daemon, real pages and hosts on their own connections (`interaction.test.ts`: conflicts, waits,
  results, deliveries while a host is away, redelivery after a crash, resumed subscriptions), and
  the versions frozen at every browser-protocol revision against today's gateway and the next
  (`browser-revisions.test.ts`, VR-10), and WP-08's suites: calls, runs, secrets and live sources
  through both launchers (`actions.test.ts`), worker and daemon lifecycles (`lifecycle.test.ts`),
  producers and the secrets port (`producers.test.ts`), and the five D19 seams (`seams.test.ts`),
  and WP-10's `mostra dev` sessions in Chromium (`dev.test.ts`: hot updates, server code, scratch
  submissions, the session's end, its listeners and secrets).
  CI runs them on macOS and
  Linux (`integration` job, D86), split into groups of suites, one machine each:
  `MOSTRA_TEST_GROUP=core|remote|remote-access|verify|verify-failures` runs one group (`vitest.config.ts`), unset
  runs them all. `remote` holds the remote server's suites: the server, binding, link, hosted pages
  and their rules, relay, restore, replicator (`MOSTRA_TEST_LITESTREAM`), OAuth, sign-in, remote
  MCP and its conformance, operator ports, tenancy, pause, anonymous answers at volume and a team
  form on a server with its invitations (`team-hosted.test.ts`); the local team suite
  (`team.test.ts`) is in `core`. The groups partition the files by name, so a new suite lands in exactly one; a new
  `verify*` suite joins `verify`.
- `pnpm --filter @mostra/runtime test:integration -- verify audit`: verify through a real daemon
  (`verify.test.ts`: WP-03's fixtures as negatives, a fixture per stage's faults, regressions, the
  gate; `verify-failures.test.ts`: timeout, the smoke budget, no browser, a runner that dies,
  sandboxes left at start) and the RT-02 audit across verify runs. It needs the Chromium headless
  shell `playwright-core` pins (the install command above).
- `pnpm --filter @mostra/runtime test:hygiene`: the hygiene checklist (ARCHITECTURE §10) as
  negative tests against a real gateway, through `test/browser-client.ts`, a cookie-jar HTTP
  client that behaves like a browser (`hygiene` job).
- `pnpm check --job e2e`: capability links in Chromium, Firefox and WebKit
  (`tests/e2e/specs/gateway.spec.ts`), and the client runtime with the shell's trusted controls
  (`client`, `controls`, `versions` and `pages` specs); `node scripts/safari-smoke.ts` opens one in
  real Safari on macOS (external evidence, run by hand).
- `node --conditions=@mostra/source scripts/freeze-browser-revision.ts` freezes a version built at
  the current browser-protocol revision into `test/fixtures/browser-revisions/<revision>/`, once
  per revision; it refuses to overwrite one (D111).
- `node packages/runtime/scripts/prove-seeds.ts --only DP-03` replays a requirement's seeded
  violations: red with the seed, green without it. `--name <text>` narrows them to the seeds whose
  names contain it (`--only VR-06 --name "Opus review"`). `--anchors` runs nothing and checks that
  every seed still finds the text it plants into (the `boundaries` job runs it on every change):
  when a refactor moves an anchor, re-anchor the seed on the same behavior and replay it.

## Gotchas

- Integration tests run `dist/bin.js` and `dist/builder/child/main.js`; rebuild after changing
  `src`, `@mostra/protocol` or `@mostra/react` (builds resolve its `dist`).
- Version directories are read-only; remove a test home with `removeAll` from `test/support.ts`.
- Artifact fixtures live in `test/fixtures/artifacts/`, outside type checking and linting: they
  are what agents write, not this package's code.
- Linux differs from macOS in process listings, signals and `/bin/sh` (`dash`). Run process and
  socket changes on Linux before pushing ([playbook](../../docs/agents/reproduce-on-linux.md)).
- Windows differs in kind (WP-W1): no signals between processes (stop a daemon with
  `mostra/shutdown`, `shutdownDaemon` in `test/support.ts`), no process groups (Job Objects), no
  modes (access lists), files in use can't be removed or renamed, and paths use `\`. Code asks the
  platform layer; tests use `WINDOWS` from `test/support.ts` and give a Windows variant, or say
  why a POSIX check doesn't apply. The Windows legs run the Windows groups
  (`MOSTRA_TEST_GROUP`, `vitest.config.ts`), which partition every integration suite: a new suite
  joins exactly one of them (`windows-groups.test.ts` fails otherwise), with the helper Cargo
  builds; only GitHub's Windows runners run them ([playbook](../../docs/agents/run-on-windows.md)).
- Keep test sockets under `/tmp` (`tempDir(prefix, true)` in `test/support.ts`): macOS limits
  socket paths to 103 bytes, and its `os.tmpdir()` is long.
- `net.Server.close()` removes the socket file. Close an old listener before binding its
  replacement.
- macOS start times have one-second resolution; compare them only with `startedNoEarlier` and
  `sameBoot` in `processes/identity.ts`. That is enough because XNU reuses a PID only after the
  whole PID range went round (issue #8, VERIFIED_FACTS WP-08).
- A killed process can linger as a zombie until init reaps it. Tests wait for it with
  `eventually`, never with a single check.
- Keep a strong reference to an open better-sqlite3 `Database`: garbage collection closes it and
  drops the home's lock.
- Tests never reach the real npm registry: start `startRegistry(FIXTURE_PACKAGES)` from
  `test/registry.ts` and pass its URL as `npm_config_registry`, with a temporary `HOME` so no
  user `.npmrc` applies.
- pnpm 10 reads the release age's exemptions only from the install project's
  `pnpm-workspace.yaml`, which the installer writes; `--ignore-workspace` would silently drop them
  (VERIFIED_FACTS, WP-04).
