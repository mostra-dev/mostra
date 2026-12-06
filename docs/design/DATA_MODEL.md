# Mostra data model

**Status:** Settled v1 data model (C03-A). The supervisor is the only writer (D58, D71). Hosts never see this storage. They see the domain objects of [INTERFACES.md](INTERFACES.md). Table sketches give the columns and constraints that carry invariants. A WP may add indexes and housekeeping columns, but not weaken a constraint listed here.

## 1. The home

```text
<home>/                        default ~/.mostra (macOS), ${XDG_DATA_HOME:-~/.local/share}/mostra (Linux),
                               %LOCALAPPDATA%\mostra (Windows); mode 0700 (D85), on Windows a protected access list
                               granting only the user and SYSTEM, inherited by everything inside (D150)
  config.json                  home settings written by `mostra` and by hosts through HomeConfig (the dependency policy, D95;
                               the licenses a host accepts, `licenses: { accept }`, D172 item 9);
                               `hostConfigured: { client, at }`, written once when a host first configures the home or a
                               `mostra-runtime host` instance owns it, and never removed (D140 item 4)
  instance.json                discovery record of the running supervisor (D81): pid, start time, socket, runtime version, revisions; never a lock
  store/ledger.sqlite          the ledger (WAL, synchronous=FULL, locking_mode=EXCLUSIVE: no -shm file), with -wal
  store/ledger.sqlite.bak-<from>-<to>   backup written before a migration (§6)
  versions/<versionId>/        immutable and read-only (files 0444, directories 0555): manifest.json (with `forcedCodes`
                               and, since WP-09, `verify: { status, verifyRevision }`, D138), client/, server/
                               (optional, entry.mjs), registry.json, lock.yaml
  sources/<artifactId>/<sourceDigest>.tar.zst   source snapshots for every published version (H-11)
  blobs/<sha256>.png           review comments' crops, PNGs named by their SHA-256, written once (WP-20, D183 item 4);
                               a hosted home's too, removed with the last thread that names one (§7.5)
  deps/store/                  shared content-addressed package store (pnpm 10's, D20, D94)
  deps/locks/pinned-<digest>/  a version's layout once the warm set moved on: its locked warm versions installed (D135)
  deps/locks/<layout key>/     per-lockfile node_modules layouts (the key: the digest of its `warm`, `packages` and `pnpm`, so
                               `plugins` and `licenses` never move a layout, D172), hard-linked from the store; each links the warm set
                               through a `warm` symlink and is complete once it carries `.mostra-layout` (D95), whose `scripts: "pending"` marks install
                               scripts held back until an install's licenses are acknowledged (D172 item 8)
  deps/cache/, deps/state/     the installer's registry metadata (read when offline) and its own state
  deps/tmp/                    scratch projects of resolutions in progress; emptied at every start
  plugins/                     the home's own plugins' layout root (`home:plugins`, D172 item 4): exporters and CLI commands
                               installed with `mostra plugin add --global`
  cache/builds/<versionId>/    verify's builds, laid out as version directories, which publish promotes when its own
                               version ID matches (D138 item 5); capped at 5 GB, least recently used first, never one
                               a running verify serves (D47); unfinished `*.tmp-*` builds removed at every start
  cache/staging/               one directory per publish in progress (snapshot copy, build output); emptied at every start
  cache/verify/<key>.json      cached verdicts, keyed by sourceDigest, envDigest and the verify revision (D41, D138),
                               each with whether compile produced a build, which `--force` needs (D138 item 7)
  cache/verify/<key>/          that verdict's screenshots, ARIA snapshots (written redacted) and pixel diffs; a
                               directory no cached verdict names is removed after an hour and at every start
  cache/verify/runs/<run>/     a running verify's sandbox (its scratch ledger); removed when the run ends, and at
                               every start (D138 item 1)
  secrets/<scope>/<name>       one file per secret, mode 0600 (D44)
  keys/capability              32 random bytes, mode 0600: the key capability secrets are derived under (D97)
  logs/                        rotated supervisor and child logs, capability URLs redacted
  cache/dev/<session>/         a `mostra dev` session's scratch state; deleted when the session ends, and at every start
                               (D140 item 12)
  cache/demos/<digest>/        a web demo's build (D185 item 4): `out/` and `demo.json`, by the digest of its source,
                               command, settings and base; a demo's three newest kept, unfinished `.tmp-*` removed at every start
<runtime dir>/<home-hash>.sock control socket (ARCHITECTURE §4, D82): runtime dir is MOSTRA_RUNTIME_DIR, else ~/.mostra/run (macOS),
                               $XDG_RUNTIME_DIR/mostra when owned and 0700, else ${XDG_STATE_HOME:-~/.local/state}/mostra/run (Linux);
                               home-hash is 16 Crockford base32 characters of SHA-256(realpath(home)).
                               Windows has no runtime dir: the control pipe is \\.\pipe\mostra-<home-hash>-<16 random
                               hex>, fresh on every bind, owner-only, served by the helper (D150)
```

**The CLI's own directory** (D140 item 5) is per operating-system user, not per home: `MOSTRA_CONFIG_DIR`, else `${XDG_CONFIG_HOME:-~/.config}/mostra` (on Windows `%APPDATA%\mostra`, D151), mode 0700, holding `telemetry.json` (0600, written by rename: the telemetry choice, when the notice of what is sent was shown where sending follows, when the ask-first notice was shown (a separate record, so it never stands for the other), when a flush last started), `telemetry-id` (0600: the random install ID, made by D140's exclusive create, a hard link that fails when the file exists, so processes on a first run agree on one ID without the lock), `telemetry-queue.ndjson` (0600, at most 1,000 events, none older than 7 days) and, while a change is made, `telemetry.lock` (its owner's PID and a token; released only by its owner, taken over when it is older than 10 s and its owner no longer runs, or older than 60 s whoever it names, since a dead owner's PID can name an unrelated live process), and, while one process takes a crashed owner's lock away, `telemetry.lock.break.<n>` (#98): the highest number holds the right to break, a crashed breaker's is superseded by creating the next number exclusively and never removed by another, and its holder removes the lower ones and then its own. Only `@mostra/cli` reads or writes it.

**Who owns the home** (D81). The supervisor holding the ledger's exclusive SQLite lock owns the home. The operating system releases the lock when the process dies. The socket and `instance.json` are only how clients find that owner. Because the lock excludes every other connection, any other ledger reader (including `mostra doctor`'s integrity check) goes through the supervisor, or runs only when no supervisor holds the lock. Within the supervisor, nothing but SQLite opens the ledger file: POSIX releases a process's locks on a file when any descriptor for it closes. A hosted home on a remote server is the exception: its writer holds an advisory lock on a lock file instead, so a backup replicator can read its ledger (§7.2, D165 item 0b).

**Why sources are snapshotted.** Artifacts, versions and submissions must stay readable after the authoring directory disappears (HO-08, H-11). A version's source snapshot also makes `verify` regression baselines and `export bundle` independent of the working tree.

## 2. Identity and digests

- **`sourceDigest`** is the SHA-256 of a canonical listing of the source tree: for every file, its path (relative, `/`-separated, NFC), its executable bit and the SHA-256 of its bytes, sorted by path. The listing is the JSON array `[[path, executable, sha256hex], …]` sorted by the paths' UTF-8 bytes. It excludes `node_modules/`, `.git/` and `.mostra/` at any depth, editor swap and backup files (`*.swp` and kin, `*~`, `.#*`, `#*#`), Finder's `.DS_Store`, and anything matched by `.mostraignore` (gitignore rules, in the source root). Symbolic links are followed; a link back into its own ancestry is skipped. A single-file artifact's tree is that one file. Content is hashed as bytes, never normalized. Publish hashes its staging copy of the files, so the digest describes exactly what is built and archived. Every digest is written as lowercase hex.
- **`envDigest`** is the SHA-256 of canonical JSON (RFC 8785): `{ mostraVersion, kitVersion, kitBase, mode, lockDigest, buildConfigDigest, browserProtocolRevision, themeDigest, demoDigest }`. `lockDigest` is the SHA-256 of the frozen lockfile's text (`lock.yaml`, D95): the warm set's packages and versions, and, for an artifact with on-demand packages, each direct one at its exact version (`packages`) and the installer's lockfile, which pins the whole graph (`pnpm`); and, for an artifact with plugins, their load order (`plugins`) and the licenses acknowledged for them and its packs (`licenses`: each ID with its `class` and `by`, `flag` or `host`, no time and no person, D172 items 5 and 6), keys absent when empty so earlier lockfiles keep their text. `buildConfigDigest` covers Mostra's build settings for this mode: the render mode, a settings revision, the base path, source maps, the versions of the bundler and its plugins, and the `tsconfig.json` and `package.json` Mostra writes at the build's root. A build reads nothing else: packages come only from the warm set and the artifact's lockfile (a package's own imports too), and no configuration is read from outside the artifact (INTERFACES §2.1), so these digests cover every input. `kitVersion` is the kit package's version and a digest of its registry and CSS (`<version>+<16 hex>`, WP-18), so a changed part changes the version of every artifact built after it; `themeDigest` is the SHA-256 of the theme stack as resolved (its compiled CSS, its local files, where `"host"` stands, and whether the stack was a verify run's `theme` rather than the manifest's, D181 item 2), absent before WP-18; `demoDigest` is the SHA-256 of each demo's source content, command, settings and base (D185 item 4), absent for an artifact without demos. `kitVersion` and `browserProtocolRevision` were `null` before the kit (WP-18) and the browser protocol (WP-07) existed; their arrival changed `envDigest`, as it should.
- **`versionId`** is `ver_` plus the first 26 characters, in Crockford base32 (`0-9A-HJKMNP-TV-Z`, uppercase, the ULID alphabet; D77), of the SHA-256 of the artifact ID's UTF-8 bytes, one `0x00` byte, and the 32-byte `sourceDigest` and `envDigest` (D89), computed by `VersionId.fromSha256`. Publishing the same source and environment for the same artifact again returns the existing version (`reused: true`). The version number is a per-artifact sequence, for people.
- **`outputDigest`** is the SHA-256 of the canonical listing of the build output (every file under the version's `client/` and `server/`, and `registry.json`, paths relative to the version directory, none executable since the version is sealed read-only), recorded and never used as identity (VR-01).
- **Artifact identity.** An artifact's `id` comes from its manifest (D51) or from a binding of its canonical source path (its real path), created at first publish. `source_bindings` makes path → artifact unique. A manifest `id` must be an artifact ID (`art_` and a ULID), and it wins over a path binding. When a manifest `id` is bound to another path: if that path's entry still claims the `id` (a copy), the publish is `MOSTRA_PUBLISH_ID_CONFLICT`; if it doesn't (the source moved or changed its `id`), the binding moves to the new path. Publishing an earlier version's exact source again reuses that version and makes it the latest again, with a new `version.published` event (`republished: true`).

## 3. Ledger tables

```sql
-- Artifacts, versions, views
artifact(id PK, title, family, links_json, policy_json, policy_chosen_json NULL, created_at, latest_version_id)
                                                    -- policy_json: the policy in force; policy_chosen_json: one a publish named (D102)
source_binding(path PK, artifact_id FK, bound_at)
version(id PK, artifact_id FK, number, source_digest, env_digest, output_digest, manifest_json,
        forced_codes_json, published_at, verify_json NULL, UNIQUE(artifact_id, number))
                                                    -- verify_json: { status, verifyRevision } of the verdict the
                                                    -- version was published on (migration 8, D138 item 4); NULL
                                                    -- before verify; only 'pass' makes a regression baseline
viewer(id PK, kind CHECK(kind IN ('local','tailnet','token','host','account','anonymous')), external_ref, name, created_at, UNIQUE(kind, external_ref))
                                                    -- one 'local' viewer; 'token' viewers keyed by view/url's viewer.ref (D104),
                                                    -- and a link's own viewer over a tunnel as 'link:<tokenId>';
                                                    -- 'tailnet' viewers keyed by the Tailscale login (D158 item 2);
                                                    -- 'account' and 'anonymous' only in hosted homes (§7, D165 item 8)
view(id PK, artifact_id, version_id FK, viewer_id FK, token_id NULL, opened_cursor, opened_at, closed_at, live_cursor_json,
     controls_json NULL)                                  -- the submit channels and controls in force for this view (D108);
                                                          -- NULL (views before WP-07): both channels
                                                          -- token_id: the link that opened it; a page names only its own link's views
                                                    -- one frame load of one version (D104)
follow(viewer_id, artifact_id, followed_at, PRIMARY KEY(viewer_id, artifact_id))   -- D63: "Always follow this artifact"

-- Fields: one document per scope (viewer draft, or artifact state)
document(id PK, artifact_id, scope CHECK(scope IN ('viewer','artifact')), viewer_id NULL,
         revision INTEGER NOT NULL, epoch INTEGER NOT NULL DEFAULT 1, size INTEGER,
         CHECK((scope = 'viewer') = (viewer_id IS NOT NULL)), UNIQUE(artifact_id, scope, viewer_id))
                                                    -- one draft per viewer, its epoch growing (D103); a partial unique index
                                                    -- makes the artifact-state document (viewer_id NULL) unique too;
                                                    -- a trigger refuses revision or epoch going back
field(document_id FK, field_id, value_json, deleted BOOLEAN, field_rev INTEGER, updated_by_json, updated_at,
      sensitive BOOLEAN, label NULL, required NULL, version_number INTEGER NULL,
      options_json NULL, PRIMARY KEY(document_id, field_id))      -- options_json: migration 19 (WP-18, D181)
                                                    -- a deleted field keeps its row and revision, so a stale write conflicts;
                                                    -- version_number: the version whose view last wrote it, an orphan's
                                                    -- fromVersion (D109; migration 6 renamed orphaned_from_version)
mutation(id PK, document_id, params_digest, result_json, applied_at)      -- idempotency: mutation IDs replay their result,
                                                                          -- only for the same contents (D106)

-- Submissions and delivery
submission(id PK, position UNIQUE, artifact_id, version_id, view_id, viewer_id, channel, policy_json, epoch, scope_key,
           previous_id NULL, draft_document_id, draft_revision, state_revision NULL, latest_version_number NULL,
           snapshot_json, digest, stale_view BOOLEAN, request_id NULL UNIQUE, created_at,
           UNIQUE(artifact_id, scope_key, epoch))   -- scope_key: '' for once/per-artifact, viewer_id for per-viewer and epochs;
                                                    -- epochs bump the draft's epoch; position: the cursor of submission.created
delivery(id PK (dlv_), submission_id FK, position, port_owner (the host's client name; '' for the built-in adapter), state CHECK(state IN ('pending','delivered','rejected','undeliverable')),
         attempts, next_attempt_at, last_error_json, reason NULL, updated_at, UNIQUE(submission_id, port_owner))

-- Events
event(cursor INTEGER PK AUTOINCREMENT, artifact_id, seq INTEGER, type, actor_json, causation_json, payload_json, at,
      UNIQUE(artifact_id, seq))
subscriber(name PK, filter_json, acked_cursor, updated_at)               -- durable host subscriptions

-- Review (migration 20, WP-20, D183)
thread(id PK, artifact_id FK, version_id FK, view_id, viewer_id FK, anchor_json, review_set_id NULL, candidate_id NULL,
       page NULL, status CHECK(status IN ('open','resolved')), status_at NULL, status_by NULL FK, created_at,
       crop_state CHECK(crop_state IN ('pending','captured','failed')), crop_blob NULL, crop_width NULL, crop_height NULL,
       crop_source NULL, crop_error NULL, crop_at NULL, CHECK((crop_state = 'captured') = (crop_blob IS NOT NULL)))
                                                    -- triggers: the crop is set once (pending to captured or
                                                    -- failed, never back); the anchor, view, viewer, version and
                                                    -- creation never change; a thread is never deleted;
                                                    -- anchor_json is a ReviewAnchor, from MT-09 with
                                                    -- `stable` and `context` (D190 item 9)
comment(id PK, thread_id FK, author_viewer_id FK, text, mentions_json NULL, at, edited_at NULL)
                                                    -- written once, never deleted (triggers); mentions_json the
                                                    -- viewers a comment mentions (CO-06)
-- choices are fields: review.<setId>.choice (D65)

-- Actions and live data
action_run(id PK, artifact_id, version_id, view_id NULL, viewer_id NULL, action, args_json, key NULL, client_key,
           status CHECK(status IN ('queued','running','waiting','succeeded','failed','cancelled','unknown')), reason NULL,
           error_json NULL, progress_json NULL, log_text, log_lines, log_truncated BOOLEAN, batches, result_size,
           started_at, finished_at NULL, UNIQUE(artifact_id, action, key), UNIQUE(artifact_id, client_key))
                                                    -- migration 7 (WP-08, D130); `waiting` and `unknown` are the relay's
                                                    -- (§7, D165 item 4): `unknown` may be replaced once by a reported end;
                                                    -- a final run never changes, is never deleted, and no
                                                    -- insert replaces a run (triggers, D136)
action_run_batch(run_id FK, seq, batch_json, PRIMARY KEY(run_id, seq))   -- the result, as serializer batches;
                                                                          -- append-only: triggers refuse UPDATE, DELETE
                                                                          -- and a batch for a finished run (D136)
live_value(artifact_id, key, revision INTEGER, value_json, producer_version_id NULL, at, PRIMARY KEY(artifact_id, key))
                                                    -- a trigger refuses a revision that doesn't grow; value_json holds
                                                    -- serializer batches (D56); NULL producer: a push
live_ring(artifact_id, key, revision, value_json, at, PRIMARY KEY(artifact_id, key, revision))

-- Addressing and processes
port_lease(port PK, purpose CHECK(purpose IN ('shell','artifact','demo','face')), owner_ref, leased_at, UNIQUE(purpose, owner_ref))
                                                    -- 'face': a tailnet face or a host's external base, keyed
                                                    -- by its face key, so its address survives restarts (D158)
token(id PK, secret_hash UNIQUE, artifact_id FK, scopes_json, viewer_id NULL, expires_at NULL, revoked_at NULL, created_at,
      is_default, pinned_version NULL, shell_origin, replaced_by NULL)  -- one default per artifact; a revoked row never changes;
                                                                       -- a link works only at shell_origin (D97 items 9, 10)
session(id PK, token_id FK, origin, mode CHECK(mode IN ('cookie','worker','header','app')), csrf, version_id NULL, created_at, last_seen_at,
        viewer_id NULL FK)                                       -- id: SHA-256 of the cookie, or of a hosted shell's header secret (§7.2); csrf: SHA-256 of the CSRF token (D98);
                                                                 -- viewer_id: the person a host's identity port named for a link
                                                                 -- without a viewer (migration 10, D143 item 2)
share(id PK (shr_), artifact_id FK, via CHECK(via IN ('tailnet','funnel','cloudflare')), hostname, token_id FK, mode,
      plan_json, started_at, expires_at NULL, stopped_at NULL, stop_reason NULL)
                                                    -- plan_json: the faces it uses and their external ports, so a
                                                    -- restart sets tailnet and Funnel shares up again; a share only
                                                    -- ever ends, once (a trigger) (migration 11, D158)
external_base(key PK, listener, artifact_id FK, origin, mode NULL, client, updated_at)
                                                    -- a host's addressing answer, kept so its links work after a
                                                    -- restart before the host is back (HO-10, D158 item 6)
child(pid, start_time, kind, owner_ref, pgid, started_at, parent_pid NULL, PRIMARY KEY(pid, start_time))  -- parent_pid: the child that adopted it;
                                                                 -- start_time `<boot>/<start>`; on Windows `win/<creation time>`
                                                                 -- (100 ns since 1601) and pgid its own PID: its Job Object is
                                                                 -- `Local\mostra-job-<pid>-<creation time>` (D150)
schema_migration(version PK, name, runtime_version, applied_at)
request(method, request_id, result_json, params_digest NULL, created_at, PRIMARY KEY(method, request_id))
                                                                        -- H-03: a mutating request's recorded result, replayed only
                                                                        -- for the same params_digest (D100)
ledger_lock(id PK CHECK(id = 1), pid, start_time, acquired_at)            -- written when the lock is taken (D81)

-- Dependencies (D95)
dependency_lock(key PK, lock_text, added_json, updated_at)   -- an artifact's working lockfile (the home's own plugins:
                                                             -- key 'home:plugins', D172 item 4); key: its artifact ID, or
                                                             -- 'path:<real path>' until its first publish binds it
dependency_package(name, version, stored_at, PRIMARY KEY(name, version))   -- what deps/store holds, for offline answers (DP-04)

-- gc (D140 item 14, migration 9)
version_collected(version_id PK FK, collected_at)   -- a version gc removed the files of; write-once (a trigger refuses
                                                    -- UPDATE and an insert over a row); deleted only by the publish that
                                                    -- restores the version's files. The version row itself is never
                                                    -- deleted (a trigger), so its ID and number stay forever
```

Invariants carried by constraints:
- **`once`:** at most one submission per scope key and epoch (H-02).
- **`epochs`:** each submit bumps `document.epoch` and links to the previous epoch through the snapshot.
- **One run per explicit key** per artifact and action (AC-03), and one per client key per artifact, so a retried start joins its own run (D130).
- **Finished runs never change** (a trigger), and their result batches never change (D130).
- **Live revisions only grow** per artifact and key (a trigger); the ring keeps at most the source's `ring` values (D131).
- **One durable result per mutation ID** (IN-01).
- **One delivery row per submission and port owner**, which makes the outbox idempotent (IN-12). A trigger refuses any change to a delivery once its state is terminal.
- **Event order:** the home-wide cursor gives total order, and the per-artifact sequence gives each artifact's order (IN-08).
- **Leases:** each port has exactly one lease holder.
- **Capabilities:** the ledger holds no secret. A token's secret, a session's cookie and its CSRF token are stored only as SHA-256 hashes. A trigger refuses any change to a revoked token and any change to a token's secret, artifact, grant, expiry, version or shell origin, and a default token can't expire (D97, D98).

`snapshot_json` is the canonical answer document, stored in its RFC 8785 (JCS) form: the submission's ID and time, artifact, version and number, view, viewer, channel, policy, epoch and previous submission, stale-view flag, the draft's revision and fields (value, label, required, sensitive, and the options the value was chosen from, WP-18), the artifact state's revision and fields, orphans, the action runs started in the view with their state at submit time (at most 100, D130) and the signals raised in the view (the newest 100 within 1 MiB of payloads, with `signalsOmitted` counting the rest and `signalsCompacted` set when compaction may have removed some). A snapshot holds at most 40 Mi characters (`MOSTRA_FIELD_TOO_LARGE` otherwise), so its results always fit one protocol message. Its digest is the SHA-256 of that text. Submissions are write-once: triggers refuse any `UPDATE` or `DELETE` of `submission` (invariant 4), and an insert over an existing submission, which `INSERT OR REPLACE` would otherwise turn into a silent delete. Versions are write-once the same way: triggers refuse any `UPDATE` of `version` and an insert over one (invariant 3); deliveries and tokens refuse an insert over an existing row too, deliveries are never deleted, and `event` is append-only.

## 4. Event catalog

Every durable event has `{ cursor, artifactId, seq, type, at, actor: { kind: "viewer" | "agent" | "host" | "mostra", id? }, causation?: { runId?, mutationId?, submissionId? }, payload }`.

| Type | Payload (summary) |
|---|---|
| `artifact.created` | title, family |
| `version.published` | versionId, number, forced codes |
| `view.opened` / `view.closed` | viewId, versionId, viewer |
| `draft.changed` | viewerId, epoch, revision, changes (`{ id, value }`, `{ id, deleted }`, or `{ id, sensitive: true }` without the value) |
| `draft.conflict` | viewerId, epoch, revision, base, field IDs with their revisions |
| `state.changed` | revision, changes as for `draft.changed` (D63) |
| `state.conflict` | revision, base, field IDs with their revisions |
| `submission.created` | submissionId, versionId, version, viewId, viewerId, channel, epoch, staleView, digest |
| `submission.retrying` | submissionId, deliveryId, owner, attempts, reason: once per delivery, when its host is away or its first attempt failed, so the viewer sees "Pending delivery" (IN-13) |
| `submission.delivered` / `submission.rejected` / `submission.undeliverable` | submissionId, deliveryId, owner, attempts, reason |
| `signal.raised` | name, payload, source (`shell`, `artifact`, `action`), viewId; every submission raises `submit` (D106); from server code, the `viewerId` whose call raised it instead of a view, and a page sees it only when that is its own viewer (D136) |
| `review.thread.created` / `review.comment.added` / `review.thread.resolved` / `review.thread.reopened` | thread and comment IDs, anchor summary (review ID, page, review set and candidate, provider kind); a page sees those of the threads it may see (D183 item 1) |
| `review.crop.captured` | threadId, state (`captured` or `failed`), width and height or reason: a thread's crop, set once (RV-02) |
| `review.mentioned` | threadId, commentId, `mentioned` (`{ viewerId, key, kind, name?, ref? }`), `by`: one per mentioned person per comment, for hosts only, never shown to pages (CO-06, D183 item 3) |
| `action.started` / `action.succeeded` / `action.failed` / `action.cancelled` | runId, action, reason |
| `action.waiting` / `action.unknown` | runId, action: a relayed run waiting for its owner, and one whose owner never reported its end within the offline limit (D165 item 4); a later end appends its own event |
| `artifact.paused` / `artifact.resumed` | by (`owner` or `operator`), reason (D165 item 14) |
| `host.<name>` | `data`, the payload server code emitted (AC-05), and the `viewerId` whose call emitted it; for hosts, never shown to pages (D136) |
| `worker.crashed` | versionId, kind (`crash`, `oom`, `hang`), cause, backoffMs, parked (D133); pages get it without `cause`, which quotes the server code's output (D136) |
| `share.started` / `share.stopped` | shareId, via, hostname; `share.started` the artifact's external origin, `share.stopped` its reason (`stopped`, `expired`, `revoked`, `tunnel`, `restart`) (D158) |
| `token.revoked` | tokenId |
| `roster.changed` | round, respondents, complete, and `added` (`{ ref, name? }`), `renamed`, `relinked` and `removed` refs (D168); for hosts only, never shown to pages |
| `roster.completed` | round, respondents, submissions (`{ ref, submissionId }`): every expected respondent answered the round, appended in the transaction that completed it (D168) |

These are ephemeral and never stored (D47, D63): presence (D168: who is here, cursors and selections, kept in the supervisor's memory for 30 s at most), the roster's `respondents` pushes, live updates, action progress and log lines (the log is stored on the run, not as events), terminal output and save acknowledgments.

**Compaction** (D47) is opt-in (`mostra gc --compact-events --before <cursor>`, WP-10). It replaces an artifact's events before a cursor, in one transaction, with one `artifact.compacted` event at the last replaced cursor and sequence, so neither ever moves back. Its payload summarizes them: `from` and `through` (the first and last cursors covered; an earlier summary in the range folds in, keeping its `from`), `removed`, counts per type and the latest version published. A filtered reader still receives it, and a reader who receives it continues after it. A reader whose cursor lies inside a summary's range (`from` ≤ cursor < `through`) had events that are gone: reads answer `MOSTRA_HOST_CURSOR_COMPACTED`, and a live subscription receives the summary with that diagnostic and continues after it, never a silent gap.

## 5. Values and limits

- **Field values** are JSON. Binary data goes to blobs, referenced as `{ "$blob": sha256, "type": mime }`.
- **Limits.** 1 MiB per field value and 16 MiB per document (D62 class, configurable). Exceeding either is `MOSTRA_FIELD_TOO_LARGE`, never truncation.
- **Live values.** 4 MiB each. Ring buffers are bounded by count: the source's `ring`, 1024 for pushed keys, at most 100,000 (D131).
- **Action runs.** Arguments and stored results 16 MiB each of serialized JSON (D131).
- **Secrets.** Names of at most 128 characters; values of 1 byte to 64 KiB, files only, never in the ledger (D131).
- **Run logs** are capped at 1 MB with a truncation marker (D47).

## 6. Migrations

The ledger carries `schema_migration`. A new ledger is built in a temporary file with `schema_migration` and `ledger_lock`, then linked into place without replacing anything, so an existing `ledger.sqlite` is always a complete database and Mostra never recreates an empty ledger over one. A newer runtime migrates forward in one transaction at start-up, after `PRAGMA quick_check` passes and a file-level backup (`ledger.sqlite.bak-<from>-<to>`, written with `VACUUM INTO`, which SQLite fsyncs under `synchronous=FULL`; copying the file would drop the supervisor's lock). An older runtime refuses a newer ledger with `MOSTRA_HOME_TOO_NEW`, naming the schema version and the runtime version that wrote it. A file that isn't a Mostra ledger, or can't be read, is `MOSTRA_HOME_LEDGER_UNREADABLE`. `child.start_time` is an opaque identity of a process start (the boot plus `/proc/<pid>/stat` start ticks on Linux, the boot plus `ps -o lstart` seconds on macOS). Version directories, blobs and source snapshots are immutable, so they never migrate.

## 7. Remote server and team data

The plan update of 2026-10-16 added stored data for the remote server and teams. WP-28's is designed below (D165); the others are a *Deferred decision* for the package named, which adds its tables, columns and events here additively, without weakening a constraint above.
- **WP-28** (D116, D117) designed the remote server's data below (D165); WP-29 and WP-30 add its tables and migrations.
- **WP-31** (D121, as built, D168): migration 16 adds `roster_entry(artifact_id, ref, name NULL, email NULL, viewer_id FK, token_id NULL, position, added_at, PRIMARY KEY(artifact_id, ref), UNIQUE(artifact_id, viewer_id), UNIQUE(artifact_id, position))`, one row per expected respondent, whose viewer is its personal link's (kind `token` by `ref`); and `roster_state(artifact_id PK, round, round_cursor, round_started_at, complete)`, a trigger refusing a round or its cursor that goes back. Attribution is `field.updated_by_json` and `updated_at` (§3). Presence, cursors and selections stay in the supervisor's memory and are never stored (§4, D47). The server's directory migration 4 lets `outbound` hold `invitations`, each by its link's token ID, never its URL.
- **WP-17** (D175, as built): migration 18 widens `session.mode` with `app`, the app channel's sessions (item 4), and adds `remote_missing.hosted_cursor` and `remote_missing.envelope_json` (#139, item 9). A home keeps the MCP App pages it made under `cache/mcp-app/<versionId>/<exporter key>/` (`index.html`, `mcp-app.json`), a cache it can make again; a hosted home keeps the page it makes of each version beside its ledger as `pages/<versionId>.json` (`{ html, meta }`), written once and removed with the artifact (item 8).
- **WP-20** (D121, as built, D183): migration 20 adds `thread` and `comment` (§3) and the review events (§4), the mention event `review.mentioned` among them (CO-06); a hosted home keeps its comments' crops in its own `blobs/`, rendered by the owner instance, which keeps a copy in its own.
- **WP-33 to WP-35** (D170): homes an organization owns, in §7.6.
- **MT-08** (D189, as built): ledger migration 22 (21 is MT-09's) adds `remote_link.authoring` (`full`, `browser` or `off`, default `off`, set only by the instance) and `remote_link.via` (`device` or `key`), `authoring_dir(dir PRIMARY KEY, link_id, at)` (on a hosted home: which owner link allocated each authoring directory, so later requests naming it go there; at most 10,000, the oldest dropped), and `tally_shown(artifact_id, field_id, counts_json, total, PRIMARY KEY(artifact_id, field_id))` (§7.4), filled from `tally` as it stands, so a tally kept before shows its viewers what they saw and its revision never goes back. Directory migration 8 adds `instance_link.authoring` (the mode the owner last told, NULL for an owner older than MT-08), `token.lookup` with a partial index (a device code's user code, digested, so it is found by index) `identity.handle` (the handle the provider verified, written only with a verifier), and on `outbound` `failing_since`, `set_aside_at` and `set_aside_reason` (`refused` or `refused-while-others-delivered`): a delivery the operator refuses for good is kept, set aside, out of its line, until `redeliver` clears them; and `line` (an event's home, `metering` for the meter, none for an invitation) with the index `outbound_line`, through which the dispatcher reads each line's oldest delivery, so no number of one home's waiting events keeps another home's from being read.

### 7.1 A remote server's data directory

```text
<data>/                         the server's --data (INTERFACES §18.1); never on a network filesystem: the server
                                refuses one it can detect (NFS, SMB, network FUSE), since its locks and WAL need a local disk
  server.sqlite                 the server's directory (WAL, normal locking, synchronous=FULL)
  server.lock                   the server's lock: a one-row SQLite database held in locking_mode=EXCLUSIVE with a
                                transaction open, an advisory lock the operating system releases when the process dies,
                                so it never goes stale (no PID file); nothing else opens it; a second server refuses
  homes/<homeId>/               one hosted home (§7.2)
  files/<sha256>                version files, content-addressed and stored once for the directory; a file counts as present
                                for a home only through home_file (below), so a home moves with its ledger and its files
  keys/                         the authorization server's token keys and the monthly metering key (mode 0700)
```

`server.sqlite` holds what spans homes, and only that:

```sql
account(id PK (acct_), name NULL, status, created_at)          -- the server's own accounts; an operator's accounts port
                                                               -- may map identities to its own IDs instead (D165 item 9)
identity(provider, subject, account_id FK, email NULL, name NULL, linked_at, PRIMARY KEY(provider, subject))
home(id PK (hom_), owner_account_id FK, data_path, created_at, suspended_at NULL)   -- one home per owner per server
instance_link(id PK (lnk_), account_id FK, home_id FK, name, is_default, relay_high INTEGER, linked_at, revoked_at NULL)
                                                               -- an owner instance; one default per account (D165 item 1b);
                                                               -- a new grant for the same instance rebinds this row;
                                                               -- relay_high: the highest relay sequence it accepted
home_cursor(home_id PK FK, incarnation, high_cursor, relay_high, updated_at)
                                                               -- the highest cursor and relay sequence the server saw each
                                                               -- home reach, written when the home opens and closes, and
                                                               -- within 10 s of a mark moving while it is open (a tick that
                                                               -- finds the row holding them writes nothing, D176, so an idle
                                                               -- home writes nothing); a home opened below it was restored.
                                                               -- It shares the data directory, so a whole-directory restore
                                                               -- rolls it back too: the owner instance is the witness that
                                                               -- catches that case (§7.2, INTERFACES §18.2)
artifact_route(id PK (rte_), home_id FK, artifact_id, owner_link_id FK, label UNIQUE, created_at,
               UNIQUE(home_id, artifact_id))                    -- a hosted route: one artifact on one home, its owner
                                                               -- instance and its random label (INTERFACES §18.4); an
                                                               -- owner link is never removed by a revoked grant
label_issued(label PK, home_id, route_id NULL, kind CHECK(kind IN ('server','operator')), issued_at)
                                                               -- every label ever issued, never deleted: a label is
                                                               -- never issued twice nor moved to another home
home_file(home_id, sha256, PRIMARY KEY(home_id, sha256))       -- a row exists only once this home uploaded the file, or
                                                               -- once a complete version of this home names it; the listing
                                                               -- of a pending push confers nothing, and a push completes only
                                                               -- when every client file it names has such a row
file_ref(sha256 PK, homes INTEGER, unreferenced_at NULL)       -- how many homes hold a file; one held by none is swept
                                                               -- after a grace period, never inside a push or a removal
oauth_client(id PK, kind CHECK(kind IN ('metadata','registered','shell','cli')), metadata_json, created_at, last_used_at)
                                                               -- registered clients unused for 30 days are removed
consent(account_id, client_id, granted_at, revoked_at NULL, PRIMARY KEY(account_id, client_id))
                                                               -- the authorization server's own consent (INTERFACES §18.5)
sender_shown(account_id, home_id, at, PRIMARY KEY(account_id, home_id))
                                                               -- a viewer was told whose page they sign in to (once)
grant(id PK, account_id FK, client_id FK, scope, resource, created_at, revoked_at NULL)
token(hash PK, grant_id FK, kind CHECK(kind IN ('access','refresh','device','code')), expires_at, used_at NULL,
      successor_hash NULL)                                     -- tokens only as SHA-256 hashes; a refresh token rotates:
                                                               -- for 30 s after use it returns the same successor, and a
                                                               -- reuse after that revokes its grant
outbound(id PK, port CHECK(port IN ('metering','events')), payload_json, attempts, next_attempt_at)
                                                               -- what an operator hasn't acknowledged yet (at least once)
```

As built (WP-30, D167): the directory's migration 2 adds `home.drained_at` and `home.suspend_reason`; `hosted_token(token_id PK, home_id, route_id)`, every hosted link by its home, for `ServerHandle.revokeLink`; `credential_link(account_id, subject, link_id, PK(account_id, subject))`, the instance link an operator-issued credential's subject binds; `signin(hash PK, kind CHECK(kind IN ('provider','step','authorize')), data_json, expires_at)`, sign-ins in progress by the SHA-256 of their handle; `browser_session(hash PK, account_id, created_at, expires_at)`, the API origin's browser sessions; and `operator_host(host PK, home_id, route_id NULL, frame_domain, recorded_at)`, hosts an operator supplied, never deleted nor moved (triggers). `outbound` is `id` `<port>:<eventId | batchId>`, so a repeat enqueues nothing. Migration 3 adds `artifact_route.removing_json`: the plan of a `ServerHandle.remove` in progress (the versions and client files it removes), written before the home is touched, so a removal cut off between the two databases is finished by the next call; a route with a plan serves nothing and takes no push (D167 item 23).

As built (MT-03, D169): directory migration 5 adds `identity.verified_by` (the label of the provider's verifier when it last linked or signed in the person, `IdentityProvider.verifies`; NULL when none verified the name) and `identity.verified_recorded_at`; the sender line reads the account's first identity's `verified_by`, never the configuration now. A row from before the migration has no `verified_recorded_at`, and the server's next start gives it, once, the verifier its configuration then names for the row's provider (none for one it no longer configures). Migration 6 adds `home_file.size` (`CHECK (size IS NULL OR size >= 0)`): the file's bytes as its push gave them, held to the bytes uploaded; and `home.held_bytes` (`CHECK (held_bytes >= 0)`), each home's running total, which triggers on `home_file`'s inserts, deletions and size changes keep in their own transaction, with `held_dirty` set by them and `held_reported`, the level last queued for the operator, so metering's `bytes.held` reads one row a home and a change made before a stop is reported after it. A row from before it takes its stored file's size at the next start (0 for a file that is gone, so it is read once). The home ledger's migration 17 (local and hosted homes alike) indexes `view (token_id, opened_at)`, since a hosted link's idle expiry is read from its last view at every frame ticket (INTERFACES §18.6). Migration 18 (WP-17, D175) admits `session.mode` `app`, the session an inline page in an MCP Apps host opens with `app/open` and sends only in `app/request` (INTERFACES §6), whose `origin` is `mostra-app:`; and adds `remote_missing.hosted_cursor`, the hosted cursor of the followed `submission.created`, NULL on a row kept before it (read first). A hosted home keeps each version's MCP App beside its ledger, `pages/<versionId>.html` and `pages/<versionId>.json` (`_meta.ui`), written by rename and removed with its artifact (INTERFACES §18.8); a local home keeps the pages it made in `cache/mcp-app/<versionId>/` (§1's caches).

As built (MT-05, D176): directory migration 7 clears `identity.email`, and the server never writes it again. The address a sign-in carries goes to the operator module through `accounts.resolve`, which keeps what it needs; nothing of the server reads it, so the directory and its backups hold no one's address. The column stays (a migration adds, never drops) and stays NULL.

As built (MT-06, D177): rows of `browser_session`, `signin` and `token` are removed by a periodic sweep of the server's own (at its start and hourly), never inside a request that reads them (each read checks a row's expiry itself): expired browser sessions, sign-ins in progress past their 15 minutes, device codes past their 10, authorization codes an hour after their expiry (a code shown twice revokes its grant, so a spent code is kept that long), and access and refresh tokens past their expiry. A sweep that finds nothing changes no page, so it commits nothing a WAL replicator ships. `POST /signout` removes the browser's `browser_session` row, and a new sign-in removes the one it replaces in the transaction that inserts its own, so a browser holds one row at a time. `oauth_client.metadata_json` keeps a client's `post_logout_redirect_uris` beside its redirect URIs (INTERFACES §18.5). No migration: no column or table changes.

### 7.2 A hosted home

A hosted home is a home (§1) with these differences:
- **No** `sources/`, `deps/`, `cache/builds/`, `cache/verify/`, `secrets/` or `versions/<id>/server/`. Each version keeps `manifest.json`, `registry.json`, `lock.yaml` and its output listing, and names its client files in `<data>/files/` by SHA-256, checked against `outputDigest` through the listing when pushed (D165 item 3).
- **Locking** (D165 item 0b, amending D81 for hosted homes). The ledger opens in WAL with normal locking, `synchronous=FULL` and the configured `wal_autocheckpoint`, so a backup replicator may read it from its own process. Its one writer is the server process that holds `homes/<homeId>/home.lock`, a one-row SQLite database held in `locking_mode=EXCLUSIVE` with a transaction open (an advisory lock the operating system releases when the process dies, which nothing else opens), together with the server's in-process registry of open homes. A process that can't take the lock refuses to serve the home (`MOSTRA_HOME_LOCKED`).
- **Incarnation.** `home_meta(id PK CHECK(id = 1), incarnation, created_at)` holds a random incarnation, rotated in one transaction when the home is restored from a backup: on `ServerHandle.restored` or `mostra-runtime server --restored`, when it opens below `home_cursor.high_cursor`, or when its owner instance's committed cursor or relay mark is above what the home holds (INTERFACES §18.2). After a rotation the home's relay sequences continue above the owner's relay mark. The binding reports it with every cursor it hands out (INTERFACES §18.2).
- **Viewers** of kind `account` (`external_ref` the account ID) and `anonymous` (`external_ref` the route's derived key, `HMAC-SHA-256(browser secret, routeId)`, never the shell's raw secret; `name` chosen by the person and never verified).
- **Sessions** keep `mode` `header` for the hosted shell's session secret (sent as `X-Mostra-Shell`), beside `worker` for frames; the ledger keeps only hashes (§3).
- **Tables of its own:**

```sql
relay_run(run_id PK FK, owner_link_id, relay_seq, attempt, sent_at NULL, accepted_at NULL, owner_heard_at NULL,
          offline_limit_at, last_seq, UNIQUE(owner_link_id, relay_seq))
                                                    -- a relayed run through the relay: never sent (may end failed,
                                                    -- owner-offline), sent (resent; `unknown` at its limit), accepted
                                                    -- (reconciled after each reconnect; `unknown` at its limit or when
                                                    -- the owner no longer knows it); D165 item 4
artifact_pause(artifact_id PK, by CHECK(by IN ('owner','operator')), reason, paused_at)   -- D165 item 14; a row exists
                                                    -- only while paused; an operator's row is removed only by the operator
quarantine(route_id, version_id NULL, reason, at, UNIQUE(route_id, version_id))
                                                    -- a route, or one version of a route, the operator quarantined
                                                    -- (D165 item 9); an identical version in another home is untouched
relay_floor(link_id PK, floor)                     -- the highest relay mark each owner link reported (WP-29,
                                                    -- D166 item 22): after a restore the next sequence continues
                                                    -- above it, and a restore is told once, not at every reconnect
link_domain(token_id PK FK, domain)                -- the user-content domain a link was minted on (D137);
                                                    -- as built (WP-29, D166 item 15) the token's own
                                                    -- shell_origin records it, so no table is added
```

As built (MT-09, D190 item 4; the home ledger's migration 21, written only in hosted homes): `state_handback(artifact_id PK FK, revision, at)`, an artifact whose shared state its hosted copy handed back to the owner when its share stopped (`hosted/release`). While the row exists the hosted copy takes no shared-state write; a share's seed (`hosted/push`'s `state`) removes it. In an owner's home, a `hosted_artifact` row with `stopped_at` unset makes the home take no shared-state write of its own, and `share stop`'s hand-back sets `stopped_at` in the transaction that takes the state home.

As built (WP-30, D167 item 9; the home ledger's migration 14): `quarantine` is keyed by `(artifact_id, version_id)`, `version_id` empty for the whole route, since a hosted home's route is its artifact (the route ID lives in the directory); `artifact_pause` references `artifact`; `operator_cursor(id PK CHECK(id = 1), cursor)` is how far the home's events were turned into operator events. Migration 15 keys `artifact_pause` by `(artifact_id, by)`: an owner's pause and an operator's are rows of their own, so neither one's resume lifts the other's, and the artifact takes answers again once no row is left (D167 item 23).

### 7.3 The owner's instance

A local home that shares to a server adds:

```text
<home>/keys/remote/<server hash>.json   the link's refresh token and instance ID (mode 0600, like secrets/, D44);
                                        never in the ledger, never logged
```

```sql
remote_link(server PK, account_id, instance_id, is_default, linked_at, state, incarnation NULL, follow_cursor NULL,
            relay_mark INTEGER NOT NULL DEFAULT 0)
                                                    -- instance_id is kept on logout (unless --forget), so signing in
                                                    -- again rebinds the same link; follow_cursor and incarnation: the
                                                    -- hosted home's position this instance has committed (the sync
                                                    -- cursor); the server also keeps the named subscriber `owner:<lnk_…>`
hosted_artifact(artifact_id FK, server FK, hosted_home, route_id, label, shared_at, stopped_at NULL,
                PRIMARY KEY(artifact_id, server))   -- one artifact may be shared to several servers
version_push(artifact_id, version_id, server, state CHECK(state IN ('pending','complete','refused')), attempts,
             next_attempt_at, refusal NULL, PRIMARY KEY(artifact_id, version_id, server))
                                                    -- publishes waiting to reach the server (D165 item 3); one the
                                                    -- server refused for good is `refused` with why, and nothing
                                                    -- waits behind it (WP-29, D166 item 22)
remote_missing(server FK, submission_id, noted_at, hosted_cursor NULL, envelope_json NULL, PRIMARY KEY(server, submission_id))
                                                    -- followed submissions this home doesn't hold, written with the
                                                    -- cursor that passed them, read again until imported (D166 item 22),
                                                    -- one at a time in hosted_cursor's order (#139, D175 item 9);
                                                    -- envelope_json holds a delivery that came while an earlier
                                                    -- submission waited, imported in its turn; a read refused
                                                    -- for good ends its row; a new incarnation clears the cursors
relayed_run(run_id PK, server, relay_seq, artifact_id, version_id, fn_id, status, seq_sent, started_at, finished_at NULL)
                                                    -- the hosted run's ID recorded before its worker starts, so a
                                                    -- repeated relay.run joins it; a crash mid-run ends it failed,
                                                    -- reason interrupted, reported on reconnect (D165 item 4)
```

- **`relay_mark`** (in `remote_link`'s row, beside `follow_cursor`): the highest relay sequence this home ever accepted, which `mostra/initialize` reports (INTERFACES §18.3), so a home restored to before runs it accepted is found.
- **Imported submissions** keep their hosted IDs, digest and snapshot, with `origin_json` (`{ server, home, incarnation, position }`, additive to `submission`); a delivery of the same submission again finds it and answers accepted. Only submissions of artifacts this instance owns (its `hosted_artifact` rows) are imported. Their viewers are imported as rows of their kind (`account`, `anonymous`, `token`) with `external_ref` prefixed by the server's hash. A local delivery of an imported submission has the ID `dlv_` plus 26 Crockford base32 characters of SHA-256(submission ID ‖ 0x00 ‖ host owner), so a re-import repeats it (D105's identity).
- **Followed events** of owned artifacts are appended with local cursors and `origin_json` (`{ server, home, incarnation, cursor }`, additive to `event`, unique when present), so a page of followed events committed twice appends nothing. A followed hosted `submission.created` is never appended itself: it imports the submission when it is missing (the import appends the local `submission.created`), so each appears once.
- **A hosted artifact's artifact state and live values** are not kept locally; reads and writes go to the hosted home (D165 item 1).

### 7.4 Tallies

```sql
tally(artifact_id, field_id, choice, count INTEGER NOT NULL, PRIMARY KEY(artifact_id, field_id, choice))
```

Written only inside the submit transaction, one more for the choice the new submission's snapshot holds (D165 item 12), in hosted and local homes alike. A trigger refuses a count that goes down. The live key `$tally/<field>` reads it; nothing else of a submission reaches viewers through it.

As built (MT-08, D189 item 7): `tally_shown` holds the counts a tally's viewers see, replaced in the submit transaction each time a field's counted answers reach a multiple of its `batch`; nothing is shown before the first batch, and the owner's views read `tally` itself.

### 7.5 Retention

The open server deletes nothing on its own (D165 item 13): hosted homes keep every version, submission and event as local homes do (D47), and `files/` keeps every file a kept version names. An operator removes an artifact through its server handle (`remove`, INTERFACES §18.6), which deletes the artifact's rows and links and its home's `home_file` rows no other version of the home names, in one transaction with `file_ref`'s counts; a file no home holds is swept after a grace period, so a push that names it meanwhile keeps it. The route's label stays in `label_issued`, never to be issued again. Retention policies (automatic removal after a time) are `ee/` or operator features (D165 item 11), never the core's. A submission still pending delivery to its owner is never removed by anything but an explicit `remove`.

As built (MT-08, D189 item 11): a file no home names any more (`file_ref.homes` 0) is deleted 24 hours after `unreferenced_at` by the hourly sweep, its row in the same transaction; a home that names it again before then keeps it. What a hosted home holds is bounded by `bounds` (INTERFACES §18.1): its ledger file, its drafts per artifact, its comments and crops; a hosted draft's `draft.changed` events keep each field's digest, never its value.

### 7.6 Organization homes

Designed by D170 ([rounds/ORGANIZATION-HOMES.md](rounds/ORGANIZATION-HOMES.md)); WP-33, WP-34 and WP-35 add these migrations and record any finer shape here, additively. On a hosted home a delivery's `port_owner` is the link that owned its artifact's route when the submission was committed, kept as a record: from WP-35 the outbox sends a pending delivery to its artifact's owner link as the route names it at send time (D170 item 8), and `delivery_terminal` is unchanged.

**The server's directory, migration 7 (WP-33).**

```sql
ALTER TABLE account ADD COLUMN kind TEXT NOT NULL DEFAULT 'person'
  CHECK (kind IN ('person', 'organization'));
ALTER TABLE home ADD COLUMN handle TEXT;                       -- NULL for a person's home
CREATE UNIQUE INDEX home_handle ON home(handle) WHERE handle IS NOT NULL;
ALTER TABLE home ADD COLUMN verified_by TEXT;                  -- the organization name's verifier
ALTER TABLE home ADD COLUMN verified_recorded_at TEXT;

CREATE TABLE home_member (
  home_id TEXT NOT NULL REFERENCES home(id),
  account_id TEXT NOT NULL REFERENCES account(id),
  role TEXT NOT NULL CHECK (role IN ('member', 'admin')),
  added_at TEXT NOT NULL,
  PRIMARY KEY (home_id, account_id)
);
CREATE INDEX home_member_account ON home_member(account_id);
-- Only an organization's home has members, and a member is a person.
CREATE TRIGGER home_member_home BEFORE INSERT ON home_member
  WHEN (SELECT a.kind FROM home h JOIN account a ON a.id = h.owner_account_id
         WHERE h.id = NEW.home_id) IS NOT 'organization'
BEGIN SELECT RAISE(ABORT, 'only an organization''s home has members'); END;
CREATE TRIGGER home_member_person BEFORE INSERT ON home_member
  WHEN (SELECT kind FROM account WHERE id = NEW.account_id) IS NOT 'person'
BEGIN SELECT RAISE(ABORT, 'a member is a person''s account'); END;
-- An organization's account signs in nowhere.
CREATE TRIGGER identity_person BEFORE INSERT ON identity
  WHEN (SELECT kind FROM account WHERE id = NEW.account_id) IS NOT 'person'
BEGIN SELECT RAISE(ABORT, 'an organization has no sign-in identity'); END;
-- An account's kind never changes.
CREATE TRIGGER account_kind_fixed BEFORE UPDATE OF kind ON account
  WHEN NEW.kind IS NOT OLD.kind
BEGIN SELECT RAISE(ABORT, 'an account''s kind never changes'); END;

ALTER TABLE "grant" ADD COLUMN home_id TEXT REFERENCES home(id);   -- NULL: the account's own home
ALTER TABLE consent ADD COLUMN home_id TEXT;                        -- the home last chosen for this client

DROP INDEX instance_link_default;                                   -- was: one default per account
CREATE UNIQUE INDEX instance_link_default ON instance_link(account_id, home_id) WHERE is_default = 1;

ALTER TABLE artifact_route ADD COLUMN access TEXT NOT NULL DEFAULT 'organization'
  CHECK (access IN ('organization', 'private'));               -- who among the members reads it
```

- **Existing rows:** every account is a `person`; every grant has `home_id` NULL and acts on its account's own home as before; every default link stays the default of its account and home; every route is `organization`, which on a person's home means what it always did.
- `instance_link.revoked_at` exists and is never set today (`server/auth.ts:441` only clears it). `revokeInstanceLink` and `hosted/link.revoke` set it; a sign-in from the same machine, approved again, clears it.
- `instance_link.account_id` is the person whose machine it is, on personal and organization homes alike. `linkFor` rebinds a link only for the same account **and the same home** (today: the same account, `server/auth.ts:439`).
- `credential_link` is unchanged: one link per key subject.

**The server's directory, migration 8 (WP-35).**

```sql
ALTER TABLE artifact_route ADD COLUMN adopting_json TEXT;   -- the plan of a commit in progress: { from, to, by, at }
ALTER TABLE artifact_route ADD COLUMN released_at TEXT;     -- its owner let any member adopt it
```

A route with `adopting_json` takes no push and sends no delivery or run until the commit finishes, as a route with `removing_json` serves nothing.

**A hosted home's ledger.** No migration. `delivery_terminal` refuses a change of a delivery's `port_owner` (`ledger/migrations.ts:338-343`), and it stays: adoption rewrites no delivery, because a hosted home's outbox sends each pending delivery to its artifact's owner link as the route names it then (4.5). A delivery's `port_owner` on a hosted home is therefore the link that owned the route when the submission was committed. The adoption commit updates `relay_run.owner_link_id` and `relay_seq` of never-sent runs, which no trigger guards. The new events are rows of the existing `event` table.

**The owner's ledger, migration 23 (WP-34; 18 is WP-17's, D175, 19 WP-18's, D181, 20 WP-20's, D183, 21 MT-09's, D190, and 22 MT-08's, D189).** `remote_link` is rebuilt with a local key, and its children reference the key.

```sql
remote_link(id PK,                       -- local: rl_ + ULID
            server NOT NULL, home_id NULL, home_kind NOT NULL DEFAULT 'personal'
              CHECK (home_kind IN ('personal', 'organization')),
            home_name NULL, home_handle NULL, role NULL,
            account_id, account_name, instance_id, is_default, linked_at, state,
            incarnation NULL, follow_cursor NULL, relay_mark INTEGER NOT NULL DEFAULT 0)
UNIQUE INDEX remote_link_personal ON remote_link(server) WHERE home_kind = 'personal'
UNIQUE INDEX remote_link_home     ON remote_link(server, home_id) WHERE home_id IS NOT NULL
hosted_artifact(artifact_id FK, link_id FK, server, hosted_home, route_id, label, token_id, url_secret_hint,
                shared_at, stopped_at NULL, released_at NULL, PRIMARY KEY (artifact_id, link_id))
version_push(artifact_id, version_id, link_id FK, server, state, attempts, next_attempt_at, created_at, refusal,
             PRIMARY KEY (artifact_id, version_id, link_id))
remote_missing(link_id FK, submission_id, noted_at, PRIMARY KEY (link_id, submission_id))
relayed_run   gains link_id
```

- **Existing rows:** each `remote_link` row becomes its server's personal link with a fresh `id`; `home_id` is filled from that server's `hosted_artifact.hosted_home` when one is recorded, else at the next session from `mostra/initialize`. Child rows take their server's one link.
- `server` stays on the children because `origin`, `scope_key` and every message to a person name the server.
- Credentials: the personal link keeps `<home>/keys/remote/<server key>.json`; an organization link uses `<server key>.<home id>.json`, and the same for `.links.json` (mode 0600, never in the ledger, D44).

**The owner's ledger, migration 21 (WP-35).**

```sql
ALTER TABLE version ADD COLUMN code TEXT NOT NULL DEFAULT 'full' CHECK (code IN ('full', 'client'));
```

A `client` version is a copy fetched from a hosted home: its client build and records, never server code. It is never launched, never exported as a bundle, and `gc` treats it as referenced while its artifact is hosted. Set at insert; the version row stays immutable.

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
