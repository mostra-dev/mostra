/**
 * The ledger's schema migrations (DATA_MODEL §3, §6), in order. Each package that adds tables adds
 * one migration at the end; a released migration never changes. Version 0 is the bootstrap every
 * ledger file is created with (`schema_migration` and `ledger_lock`).
 */
import type { MigrationDb } from "./types.ts";

/** One forward step of the ledger schema. */
export interface Migration {
  /** 1, 2, 3 … with no gaps. */
  readonly version: number;
  /** A short name for logs and `schema_migration.name`. */
  readonly name: string;
  /** Applies the step. Runs inside the migration transaction. */
  up(db: MigrationDb): void;
}

/** The bootstrap schema, written into every new ledger file before it is linked into place. */
export const BOOTSTRAP_SQL = `
CREATE TABLE schema_migration (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  runtime_version TEXT NOT NULL,
  applied_at TEXT NOT NULL
);
CREATE TABLE ledger_lock (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  pid INTEGER NOT NULL,
  start_time TEXT NOT NULL,
  acquired_at TEXT NOT NULL
);
`;

/** Every migration of this runtime, in order. */
export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: "child processes",
    up(db) {
      // Every child process the supervisor started, so a restarted supervisor can reap them
      // (RT-09, FAILURE_MODEL §2). `start_time` is the opaque process identity of
      // processes/identity.ts; `pgid` is the group to signal.
      db.exec(`
        CREATE TABLE child (
          pid INTEGER NOT NULL,
          start_time TEXT NOT NULL,
          kind TEXT NOT NULL,
          owner_ref TEXT NOT NULL,
          pgid INTEGER NOT NULL,
          started_at TEXT NOT NULL,
          parent_pid INTEGER,
          PRIMARY KEY (pid, start_time)
        );
      `);
    },
  },
  {
    version: 2,
    name: "artifacts, versions and events",
    up(db) {
      // DATA_MODEL §3. `artifact` mirrors the latest version's manifest metadata; `version` rows
      // are immutable (VR-01, invariant 3) and the trigger refuses any UPDATE. `event` is
      // append-only; WP-03 appends `artifact.created` and `version.published`, WP-06 reads them.
      // `request` records the result of each mutating request with a `requestId` (H-03).
      db.exec(`
        CREATE TABLE artifact (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          family TEXT,
          links_json TEXT NOT NULL,
          policy_json TEXT,
          created_at TEXT NOT NULL,
          latest_version_id TEXT
        );
        CREATE TABLE source_binding (
          path TEXT PRIMARY KEY,
          artifact_id TEXT NOT NULL REFERENCES artifact(id),
          bound_at TEXT NOT NULL
        );
        CREATE INDEX source_binding_artifact ON source_binding (artifact_id);
        CREATE TABLE version (
          id TEXT PRIMARY KEY,
          artifact_id TEXT NOT NULL REFERENCES artifact(id),
          number INTEGER NOT NULL CHECK (number >= 1),
          source_digest TEXT NOT NULL,
          env_digest TEXT NOT NULL,
          output_digest TEXT NOT NULL,
          manifest_json TEXT NOT NULL,
          forced_codes_json TEXT,
          published_at TEXT NOT NULL,
          UNIQUE (artifact_id, number)
        );
        CREATE TRIGGER version_immutable BEFORE UPDATE ON version
        BEGIN
          SELECT RAISE(ABORT, 'published versions are immutable');
        END;
        CREATE TABLE event (
          cursor INTEGER PRIMARY KEY AUTOINCREMENT,
          artifact_id TEXT,
          seq INTEGER,
          type TEXT NOT NULL,
          actor_json TEXT NOT NULL,
          causation_json TEXT,
          payload_json TEXT NOT NULL,
          at TEXT NOT NULL,
          UNIQUE (artifact_id, seq)
        );
        CREATE TRIGGER event_append_only BEFORE UPDATE ON event
        BEGIN
          SELECT RAISE(ABORT, 'events are append-only');
        END;
        CREATE TABLE request (
          method TEXT NOT NULL,
          request_id TEXT NOT NULL,
          result_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (method, request_id)
        );
      `);
    },
  },
  {
    version: 3,
    name: "dependencies",
    up(db) {
      // D95. `dependency_lock` holds each artifact's working lockfile, keyed by its artifact ID,
      // or by `path:<real path>` until its first publish binds it (re-keyed in that publish's
      // transaction); `added_json` lists the packages added through deps/add, which stay in the
      // lockfile whether or not the source imports them. `dependency_package` indexes what the
      // home's package store holds, so an offline request for anything else fails at once (DP-04).
      db.exec(`
        CREATE TABLE dependency_lock (
          key TEXT PRIMARY KEY,
          lock_text TEXT NOT NULL,
          added_json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE dependency_package (
          name TEXT NOT NULL,
          version TEXT NOT NULL,
          stored_at TEXT NOT NULL,
          PRIMARY KEY (name, version)
        );
      `);
    },
  },
  {
    version: 4,
    name: "addressing, tokens and sessions",
    up(db) {
      // DATA_MODEL §3, D97, D98, D99. `port_lease` gives the shell and each artifact a stable
      // port per home. `token` keeps only the SHA-256 of each capability secret; `is_default`
      // marks the artifact's default link (one live default per artifact, by the partial unique
      // index) and `pinned_version` the version number a link's URL names, so a rotation keeps
      // it. `shell_origin` is the address the link was minted for: a link works only there, so a
      // program that later holds an abandoned port can't use the secrets of old links (D97).
      // `session` keeps the SHA-256 of each session cookie, the origin it was issued for and, for
      // an artifact frame, the version it entered (D98 item 5). `request.params_digest` makes a
      // requestId replay only the request it recorded (H-03).
      db.exec(`
        CREATE TABLE port_lease (
          port INTEGER PRIMARY KEY CHECK (port BETWEEN 1 AND 65535),
          purpose TEXT NOT NULL CHECK (purpose IN ('shell', 'artifact', 'demo')),
          owner_ref TEXT NOT NULL,
          leased_at TEXT NOT NULL,
          UNIQUE (purpose, owner_ref)
        );
        CREATE TABLE token (
          id TEXT PRIMARY KEY,
          secret_hash TEXT NOT NULL UNIQUE,
          artifact_id TEXT NOT NULL REFERENCES artifact(id),
          scopes_json TEXT NOT NULL,
          viewer_id TEXT,
          expires_at TEXT,
          revoked_at TEXT,
          created_at TEXT NOT NULL,
          is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
          pinned_version INTEGER CHECK (pinned_version >= 1),
          shell_origin TEXT NOT NULL,
          replaced_by TEXT,
          CHECK (is_default = 0 OR (revoked_at IS NULL AND expires_at IS NULL))
        );
        CREATE UNIQUE INDEX token_default ON token (artifact_id) WHERE is_default = 1;
        CREATE INDEX token_artifact ON token (artifact_id);
        CREATE TRIGGER token_revocation_final BEFORE UPDATE ON token
        WHEN OLD.revoked_at IS NOT NULL OR NEW.secret_hash IS NOT OLD.secret_hash
          OR NEW.artifact_id IS NOT OLD.artifact_id OR NEW.scopes_json IS NOT OLD.scopes_json
          OR NEW.expires_at IS NOT OLD.expires_at OR NEW.pinned_version IS NOT OLD.pinned_version
          OR NEW.shell_origin IS NOT OLD.shell_origin
        BEGIN
          SELECT RAISE(ABORT, 'a token never changes its grant, and a revoked token stays revoked');
        END;
        CREATE TABLE session (
          id TEXT PRIMARY KEY,
          token_id TEXT NOT NULL REFERENCES token(id),
          origin TEXT NOT NULL,
          mode TEXT NOT NULL CHECK (mode IN ('cookie', 'worker')),
          -- The SHA-256 of the session's CSRF token, which is derived from the cookie (D98).
          csrf TEXT NOT NULL,
          version_id TEXT REFERENCES version(id),
          created_at TEXT NOT NULL,
          last_seen_at TEXT NOT NULL
        );
        CREATE INDEX session_token ON session (token_id);
        ALTER TABLE request ADD COLUMN params_digest TEXT;
      `);
    },
  },
  {
    version: 5,
    name: "interaction ledger",
    up(db) {
      // DATA_MODEL §3, D101 to D106. Viewers are people (one `local`, one `token` viewer per host
      // key); a view is one frame load of one version. A document is a viewer's draft or the
      // artifact's state: its revision and epoch only grow (trigger), and each field keeps the
      // revision that last wrote it, deletions included, so conflicts are exact. A mutation ID
      // replays its recorded result. Submissions are write-once (trigger); `position` is the
      // cursor of their `submission.created` event, the order deliveries replay in. A terminal
      // delivery never changes again (trigger). `subscriber` keeps durable acknowledged cursors.
      // A token's viewer joins its immutable grant. INSERT OR REPLACE would delete a row without
      // the DELETE and UPDATE triggers, so write-once tables also refuse an insert over an
      // existing row (Claude review finding 7). `artifact.policy_chosen_json` keeps the policy a
      // publish named explicitly, which later publishes keep until another names one (D102).
      db.exec(`
        CREATE TABLE viewer (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL CHECK (kind IN ('local', 'tailnet', 'token', 'host')),
          external_ref TEXT NOT NULL,
          name TEXT,
          created_at TEXT NOT NULL,
          UNIQUE (kind, external_ref)
        );
        CREATE TABLE view (
          id TEXT PRIMARY KEY,
          artifact_id TEXT NOT NULL REFERENCES artifact(id),
          version_id TEXT NOT NULL REFERENCES version(id),
          viewer_id TEXT NOT NULL REFERENCES viewer(id),
          token_id TEXT REFERENCES token(id),
          opened_cursor INTEGER,
          opened_at TEXT NOT NULL,
          closed_at TEXT,
          live_cursor_json TEXT
        );
        CREATE INDEX view_artifact ON view (artifact_id, viewer_id);
        CREATE TABLE document (
          id INTEGER PRIMARY KEY,
          artifact_id TEXT NOT NULL REFERENCES artifact(id),
          scope TEXT NOT NULL CHECK (scope IN ('viewer', 'artifact')),
          viewer_id TEXT REFERENCES viewer(id),
          revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
          epoch INTEGER NOT NULL DEFAULT 1 CHECK (epoch >= 1),
          size INTEGER NOT NULL DEFAULT 0 CHECK (size >= 0),
          CHECK ((scope = 'viewer') = (viewer_id IS NOT NULL)),
          UNIQUE (artifact_id, scope, viewer_id)
        );
        CREATE UNIQUE INDEX document_state ON document (artifact_id) WHERE scope = 'artifact';
        CREATE TRIGGER document_monotonic BEFORE UPDATE ON document
        WHEN NEW.revision < OLD.revision OR NEW.epoch < OLD.epoch
          OR NEW.artifact_id IS NOT OLD.artifact_id OR NEW.scope IS NOT OLD.scope
          OR NEW.viewer_id IS NOT OLD.viewer_id
        BEGIN
          SELECT RAISE(ABORT, 'a document''s revision and epoch only grow');
        END;
        CREATE TABLE field (
          document_id INTEGER NOT NULL REFERENCES document(id),
          field_id TEXT NOT NULL,
          value_json TEXT NOT NULL,
          deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
          field_rev INTEGER NOT NULL CHECK (field_rev >= 1),
          updated_by_json TEXT,
          updated_at TEXT NOT NULL,
          sensitive INTEGER NOT NULL DEFAULT 0 CHECK (sensitive IN (0, 1)),
          label TEXT,
          required INTEGER CHECK (required IN (0, 1)),
          orphaned_from_version INTEGER,
          PRIMARY KEY (document_id, field_id)
        );
        CREATE TABLE mutation (
          id TEXT PRIMARY KEY,
          document_id INTEGER NOT NULL REFERENCES document(id),
          params_digest TEXT NOT NULL,
          result_json TEXT NOT NULL,
          applied_at TEXT NOT NULL
        );
        CREATE TABLE submission (
          id TEXT PRIMARY KEY,
          position INTEGER NOT NULL UNIQUE,
          artifact_id TEXT NOT NULL REFERENCES artifact(id),
          version_id TEXT NOT NULL REFERENCES version(id),
          view_id TEXT NOT NULL REFERENCES view(id),
          viewer_id TEXT NOT NULL REFERENCES viewer(id),
          channel TEXT NOT NULL CHECK (channel IN ('shell', 'artifact')),
          policy_json TEXT NOT NULL,
          epoch INTEGER NOT NULL CHECK (epoch >= 1),
          scope_key TEXT NOT NULL,
          previous_id TEXT REFERENCES submission(id),
          draft_document_id INTEGER NOT NULL REFERENCES document(id),
          draft_revision INTEGER NOT NULL,
          state_revision INTEGER,
          latest_version_number INTEGER,
          snapshot_json TEXT NOT NULL,
          digest TEXT NOT NULL,
          stale_view INTEGER NOT NULL CHECK (stale_view IN (0, 1)),
          request_id TEXT UNIQUE,
          created_at TEXT NOT NULL,
          UNIQUE (artifact_id, scope_key, epoch)
        );
        CREATE INDEX submission_artifact ON submission (artifact_id, position);
        CREATE TRIGGER submission_write_once BEFORE UPDATE ON submission
        BEGIN
          SELECT RAISE(ABORT, 'submissions are immutable');
        END;
        CREATE TRIGGER submission_kept BEFORE DELETE ON submission
        BEGIN
          SELECT RAISE(ABORT, 'submissions are immutable');
        END;
        -- INSERT OR REPLACE deletes the old row without the DELETE trigger: refuse it at insert.
        CREATE TRIGGER submission_not_replaced BEFORE INSERT ON submission
        WHEN EXISTS (SELECT 1 FROM submission WHERE id = NEW.id OR position = NEW.position
          OR (artifact_id = NEW.artifact_id AND scope_key = NEW.scope_key AND epoch = NEW.epoch))
        BEGIN
          SELECT RAISE(ABORT, 'submissions are immutable');
        END;
        CREATE TABLE delivery (
          id TEXT PRIMARY KEY,
          submission_id TEXT NOT NULL REFERENCES submission(id),
          position INTEGER NOT NULL,
          port_owner TEXT NOT NULL,
          state TEXT NOT NULL CHECK (state IN ('pending', 'delivered', 'rejected', 'undeliverable')),
          attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
          next_attempt_at TEXT,
          last_error_json TEXT,
          reason TEXT,
          updated_at TEXT NOT NULL,
          UNIQUE (submission_id, port_owner)
        );
        CREATE INDEX delivery_owner ON delivery (port_owner, state, position);
        CREATE TRIGGER delivery_terminal BEFORE UPDATE ON delivery
        WHEN OLD.state <> 'pending' OR NEW.submission_id IS NOT OLD.submission_id
          OR NEW.port_owner IS NOT OLD.port_owner OR NEW.position IS NOT OLD.position
        BEGIN
          SELECT RAISE(ABORT, 'a delivery''s terminal state never changes');
        END;
        CREATE TRIGGER delivery_kept BEFORE DELETE ON delivery
        BEGIN
          SELECT RAISE(ABORT, 'deliveries are kept with their submissions');
        END;
        CREATE TRIGGER delivery_not_replaced BEFORE INSERT ON delivery
        WHEN EXISTS (SELECT 1 FROM delivery WHERE id = NEW.id
          OR (submission_id = NEW.submission_id AND port_owner = NEW.port_owner))
        BEGIN
          SELECT RAISE(ABORT, 'a delivery''s terminal state never changes');
        END;
        CREATE TRIGGER version_not_replaced BEFORE INSERT ON version
        WHEN EXISTS (SELECT 1 FROM version WHERE id = NEW.id
          OR (artifact_id = NEW.artifact_id AND number = NEW.number))
        BEGIN
          SELECT RAISE(ABORT, 'published versions are immutable');
        END;
        CREATE TRIGGER token_not_replaced BEFORE INSERT ON token
        WHEN EXISTS (SELECT 1 FROM token WHERE id = NEW.id OR secret_hash = NEW.secret_hash)
        BEGIN
          SELECT RAISE(ABORT, 'a token never changes its grant, and a revoked token stays revoked');
        END;
        CREATE TABLE subscriber (
          name TEXT PRIMARY KEY,
          filter_json TEXT NOT NULL,
          acked_cursor INTEGER NOT NULL DEFAULT 0 CHECK (acked_cursor >= 0),
          updated_at TEXT NOT NULL
        );
        ALTER TABLE artifact ADD COLUMN policy_chosen_json TEXT;
        CREATE INDEX event_artifact ON event (artifact_id, cursor);
        CREATE INDEX event_artifact_type ON event (artifact_id, type, cursor);
        DROP TRIGGER token_revocation_final;
        CREATE TRIGGER token_revocation_final BEFORE UPDATE ON token
        WHEN OLD.revoked_at IS NOT NULL OR NEW.secret_hash IS NOT OLD.secret_hash
          OR NEW.artifact_id IS NOT OLD.artifact_id OR NEW.scopes_json IS NOT OLD.scopes_json
          OR NEW.expires_at IS NOT OLD.expires_at OR NEW.pinned_version IS NOT OLD.pinned_version
          OR NEW.shell_origin IS NOT OLD.shell_origin OR NEW.viewer_id IS NOT OLD.viewer_id
        BEGIN
          SELECT RAISE(ABORT, 'a token never changes its grant, and a revoked token stays revoked');
        END;
      `);
    },
  },
  {
    version: 6,
    name: "views, follows and field versions",
    up(db) {
      // D108, D109, D63. A view records the submit channels and trusted controls in force when it
      // opened, so the shell, the page and the server judge it alike. `follow` keeps each viewer's
      // "Always follow this artifact". A field records the version whose view last wrote it (an
      // orphan's `fromVersion`): the column WP-06 reserved as `orphaned_from_version`, never set,
      // since orphans are derived per view and never stored.
      db.exec(`
        ALTER TABLE field RENAME COLUMN orphaned_from_version TO version_number;
        ALTER TABLE view ADD COLUMN controls_json TEXT;
        CREATE TABLE follow (
          viewer_id TEXT NOT NULL REFERENCES viewer(id),
          artifact_id TEXT NOT NULL REFERENCES artifact(id),
          followed_at TEXT NOT NULL,
          PRIMARY KEY (viewer_id, artifact_id)
        );
      `);
      // Fields written before: each draft change names the view it came from, so the newest
      // change of a field tells its version. Changes whose events were compacted stay unknown.
      const changes = db.all<{
        artifact_id: string;
        payload_json: string;
        version_number: number;
      }>(
        `SELECT event.artifact_id, event.payload_json, version.number AS version_number FROM event
           JOIN view ON view.id = json_extract(event.causation_json, '$.viewId')
           JOIN version ON version.id = view.version_id
          WHERE event.type = 'draft.changed' ORDER BY event.cursor`,
      );
      for (const change of changes) {
        const payload = JSON.parse(change.payload_json) as {
          viewerId?: string;
          changes?: { id: string }[];
        };
        for (const field of payload.changes ?? []) {
          db.run(
            `UPDATE field SET version_number = ? WHERE field_id = ? AND document_id IN
               (SELECT id FROM document WHERE artifact_id = ? AND scope = 'viewer' AND viewer_id = ?)`,
            change.version_number,
            field.id,
            change.artifact_id,
            payload.viewerId ?? null,
          );
        }
      }
    },
  },
  {
    version: 7,
    name: "action runs and live values",
    up(db) {
      // D24, D54, D47, AC-02, AC-03. A run is recorded before any worker starts it. An explicit
      // key allows one run per artifact, function and key, ever (SQLite treats NULL keys as
      // distinct, so keyless runs don't collide); a client key makes a retried request join the
      // run it started. `waiting` is reserved for WP-28's relay (D117, D124). A final run never
      // changes again, and its result batches only grow while it runs.
      db.exec(`
        CREATE TABLE action_run (
          id TEXT PRIMARY KEY,
          artifact_id TEXT NOT NULL REFERENCES artifact(id),
          version_id TEXT NOT NULL REFERENCES version(id),
          view_id TEXT REFERENCES view(id),
          viewer_id TEXT REFERENCES viewer(id),
          action TEXT NOT NULL,
          args_json TEXT NOT NULL,
          key TEXT,
          client_key TEXT NOT NULL,
          status TEXT NOT NULL
            CHECK (status IN ('queued', 'running', 'waiting', 'succeeded', 'failed', 'cancelled')),
          reason TEXT,
          error_json TEXT,
          progress_json TEXT,
          log_text TEXT NOT NULL DEFAULT '',
          log_lines INTEGER NOT NULL DEFAULT 0,
          log_truncated INTEGER NOT NULL DEFAULT 0,
          batches INTEGER NOT NULL DEFAULT 0,
          result_size INTEGER NOT NULL DEFAULT 0,
          started_at TEXT NOT NULL,
          finished_at TEXT,
          UNIQUE (artifact_id, action, key),
          UNIQUE (artifact_id, client_key)
        );
        CREATE INDEX action_run_view ON action_run(view_id);
        CREATE INDEX action_run_open ON action_run(status) WHERE status IN ('queued', 'running', 'waiting');
        CREATE TRIGGER action_run_final_update BEFORE UPDATE ON action_run
          WHEN OLD.status IN ('succeeded', 'failed', 'cancelled')
        BEGIN
          SELECT RAISE(ABORT, 'a finished action run never changes');
        END;
        CREATE TRIGGER action_run_no_delete BEFORE DELETE ON action_run
        BEGIN
          SELECT RAISE(ABORT, 'action runs are kept with their artifact');
        END;
        CREATE TABLE action_run_batch (
          run_id TEXT NOT NULL REFERENCES action_run(id),
          seq INTEGER NOT NULL,
          batch_json TEXT NOT NULL,
          PRIMARY KEY (run_id, seq)
        );
        CREATE TRIGGER action_run_batch_append BEFORE UPDATE ON action_run_batch
        BEGIN
          SELECT RAISE(ABORT, 'a run result batch never changes');
        END;
        -- Write-once like submissions and versions (DATA_MODEL §3): an INSERT OR REPLACE would
        -- delete the row it replaces without firing the DELETE trigger (Opus review 11).
        CREATE TRIGGER action_run_not_replaced BEFORE INSERT ON action_run
        WHEN EXISTS (SELECT 1 FROM action_run WHERE id = NEW.id
          OR (artifact_id = NEW.artifact_id AND client_key = NEW.client_key)
          OR (NEW.key IS NOT NULL AND artifact_id = NEW.artifact_id AND action = NEW.action
              AND key = NEW.key))
        BEGIN
          SELECT RAISE(ABORT, 'an action run is never replaced');
        END;
        CREATE TRIGGER action_run_batch_no_delete BEFORE DELETE ON action_run_batch
        BEGIN
          SELECT RAISE(ABORT, 'a run result batch is kept with its run');
        END;
        CREATE TRIGGER action_run_batch_once BEFORE INSERT ON action_run_batch
        WHEN EXISTS (SELECT 1 FROM action_run_batch WHERE run_id = NEW.run_id AND seq = NEW.seq)
          OR EXISTS (SELECT 1 FROM action_run WHERE id = NEW.run_id
            AND status IN ('succeeded', 'failed', 'cancelled'))
        BEGIN
          SELECT RAISE(ABORT, 'a finished run takes no more result batches');
        END;
      `);
      // D56, D63, LL-04. A live source keeps its latest value with a revision that only grows, and
      // in append mode a bounded ring of recent values. Updates are never events.
      db.exec(`
        CREATE TABLE live_value (
          artifact_id TEXT NOT NULL REFERENCES artifact(id),
          key TEXT NOT NULL,
          revision INTEGER NOT NULL,
          value_json TEXT NOT NULL,
          producer_version_id TEXT,
          at TEXT NOT NULL,
          PRIMARY KEY (artifact_id, key)
        );
        CREATE TRIGGER live_value_revision BEFORE UPDATE ON live_value
          WHEN NEW.revision <= OLD.revision
        BEGIN
          SELECT RAISE(ABORT, 'a live value revision only grows');
        END;
        CREATE TABLE live_ring (
          artifact_id TEXT NOT NULL,
          key TEXT NOT NULL,
          revision INTEGER NOT NULL,
          value_json TEXT NOT NULL,
          at TEXT NOT NULL,
          PRIMARY KEY (artifact_id, key, revision)
        );
      `);
    },
  },
  {
    version: 8,
    name: "verify verdicts on versions",
    up(db) {
      // D138 item 4: whether a version passed verify is a recorded fact, written with the version
      // (it is write-once like the rest of the row), so the regression baseline is the newest
      // version that passed even when its build is gone. NULL for versions published before
      // verify, which never count as passing.
      db.exec(`
        ALTER TABLE version ADD COLUMN verify_json TEXT;
      `);
    },
  },
  {
    version: 9,
    name: "collected versions",
    up(db) {
      // D140 item 14: `mostra gc` removes an unreferenced version's files and keeps its row, ID
      // and number forever, so a content-addressed ID never gets a second number. The collection
      // is a row here, never a change to `version`: inserted once, never updated, and deleted only
      // when a publish of the exact source restores the files.
      db.exec(`
        CREATE TABLE version_collected (
          version_id TEXT PRIMARY KEY REFERENCES version(id),
          collected_at TEXT NOT NULL
        );
        CREATE TRIGGER version_collected_write_once BEFORE UPDATE ON version_collected
        BEGIN
          SELECT RAISE(ABORT, 'a collection record never changes');
        END;
        CREATE TRIGGER version_collected_not_replaced BEFORE INSERT ON version_collected
        WHEN EXISTS (SELECT 1 FROM version_collected WHERE version_id = NEW.version_id)
        BEGIN
          SELECT RAISE(ABORT, 'a version is collected once');
        END;
        CREATE TRIGGER version_kept BEFORE DELETE ON version
        BEGIN
          SELECT RAISE(ABORT, 'a version row is kept forever, collected or not');
        END;
      `);
    },
  },
  {
    version: 10,
    name: "session viewers",
    up(db) {
      // D143 item 2: a link minted without a viewer acts as the person a host's identity port
      // names, decided once when the browser exchanges the link. The session keeps that viewer,
      // and a frame session made from its tickets keeps the same one. NULL: the link's own viewer,
      // or the home's local user.
      db.exec(`
        ALTER TABLE session ADD COLUMN viewer_id TEXT REFERENCES viewer(id);
      `);
    },
  },
  {
    version: 11,
    name: "shares and faces",
    up(db) {
      // D158. A face (an external address of the gateway: a tailnet or Funnel address, a quick
      // tunnel's, a host's external base) is a listener of its own on loopback; a face that must
      // keep its port across restarts (a tailnet address is `https://<device>:<port>`, a host's
      // tunnel forwards to a port it was told) leases it like the shell and the artifacts do, under
      // the purpose `face`. SQLite can't change a CHECK, so `port_lease` is rebuilt with its rows.
      // `share` records each share (DATA_MODEL §3) with its plan, the addresses it set up, so a
      // restart sets tailnet and Funnel shares up again; its row only ever ends (a trigger).
      // `external_base` keeps the faces a host's addressing port gave, so their links work after
      // a restart before the host answers again.
      db.exec(`
        CREATE TABLE port_lease_new (
          port INTEGER PRIMARY KEY CHECK (port BETWEEN 1 AND 65535),
          purpose TEXT NOT NULL CHECK (purpose IN ('shell', 'artifact', 'demo', 'face')),
          owner_ref TEXT NOT NULL,
          leased_at TEXT NOT NULL,
          UNIQUE (purpose, owner_ref)
        );
        INSERT INTO port_lease_new (port, purpose, owner_ref, leased_at)
          SELECT port, purpose, owner_ref, leased_at FROM port_lease;
        DROP TABLE port_lease;
        ALTER TABLE port_lease_new RENAME TO port_lease;
        CREATE TABLE share (
          id TEXT PRIMARY KEY,
          artifact_id TEXT NOT NULL REFERENCES artifact(id),
          via TEXT NOT NULL CHECK (via IN ('tailnet', 'funnel', 'cloudflare')),
          hostname TEXT NOT NULL,
          token_id TEXT NOT NULL REFERENCES token(id),
          mode TEXT NOT NULL CHECK (mode IN ('cookie', 'worker')),
          plan_json TEXT NOT NULL,
          started_at TEXT NOT NULL,
          expires_at TEXT,
          stopped_at TEXT,
          stop_reason TEXT,
          CHECK ((stopped_at IS NULL) = (stop_reason IS NULL))
        );
        CREATE INDEX share_artifact ON share (artifact_id);
        CREATE INDEX share_active ON share (stopped_at) WHERE stopped_at IS NULL;
        CREATE TRIGGER share_ends_once BEFORE UPDATE ON share
        WHEN OLD.stopped_at IS NOT NULL OR NEW.id IS NOT OLD.id
          OR NEW.artifact_id IS NOT OLD.artifact_id OR NEW.via IS NOT OLD.via
          OR NEW.token_id IS NOT OLD.token_id OR NEW.started_at IS NOT OLD.started_at
          OR NEW.expires_at IS NOT OLD.expires_at
        BEGIN
          SELECT RAISE(ABORT, 'a share only ever ends, once');
        END;
        CREATE TABLE external_base (
          key TEXT PRIMARY KEY,
          listener TEXT NOT NULL CHECK (listener IN ('shell', 'artifact')),
          artifact_id TEXT NOT NULL REFERENCES artifact(id),
          origin TEXT NOT NULL,
          mode TEXT CHECK (mode IN ('cookie', 'worker')),
          client TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
    },
  },
  {
    version: 12,
    name: "tallies",
    up(db) {
      // D165 item 12, RM-07 (DATA_MODEL §7.4). A count by choice of a fixed-choice field, written
      // only inside the submit transaction, one more for the choice the new submission holds. A
      // count never goes down and a row is never deleted, so what viewers were shown stays true.
      db.exec(`
        CREATE TABLE tally (
          artifact_id TEXT NOT NULL REFERENCES artifact(id),
          field_id TEXT NOT NULL,
          choice TEXT NOT NULL,
          count INTEGER NOT NULL CHECK (count >= 0),
          PRIMARY KEY (artifact_id, field_id, choice)
        );
        CREATE TRIGGER tally_only_grows BEFORE UPDATE ON tally
          WHEN NEW.count < OLD.count OR NEW.artifact_id IS NOT OLD.artifact_id
            OR NEW.field_id IS NOT OLD.field_id OR NEW.choice IS NOT OLD.choice
        BEGIN
          SELECT RAISE(ABORT, 'a tally only grows');
        END;
        CREATE TRIGGER tally_kept BEFORE DELETE ON tally
        BEGIN
          SELECT RAISE(ABORT, 'a tally is kept with its artifact');
        END;
        CREATE TRIGGER tally_not_replaced BEFORE INSERT ON tally
        WHEN EXISTS (SELECT 1 FROM tally WHERE artifact_id = NEW.artifact_id
          AND field_id = NEW.field_id AND choice = NEW.choice)
        BEGIN
          SELECT RAISE(ABORT, 'a tally row is counted, never replaced');
        END;
      `);
    },
  },
  {
    version: 13,
    name: "remote server and owner link",
    up(db) {
      // D165 (DATA_MODEL §7.2, §7.3). A hosted home's incarnation, rotated in one transaction when
      // the home is restored from a backup. A local home keeps the table empty.
      db.exec(`
        CREATE TABLE home_meta (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          incarnation TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
      `);
      // Hosted homes have viewers of kind `account` and `anonymous` (D165 item 8), and an owner
      // instance imports its hosted submissions' viewers with their kinds (DATA_MODEL §7.3).
      db.widenCheck(
        "viewer",
        "CHECK (kind IN ('local', 'tailnet', 'token', 'host'))",
        "CHECK (kind IN ('local', 'tailnet', 'token', 'host', 'account', 'anonymous'))",
      );
      // A relayed run whose end its owner never reported is `unknown` (D165 item 4): a state of
      // its own, never final, replaced once by the end the owner reports, never by anything else.
      db.widenCheck(
        "action_run",
        "CHECK (status IN ('queued', 'running', 'waiting', 'succeeded', 'failed', 'cancelled'))",
        "CHECK (status IN ('queued', 'running', 'waiting', 'succeeded', 'failed', 'cancelled', 'unknown'))",
      );
      // A hosted shell's session travels in a header (`X-Mostra-Shell`, D165 item 8): no cookie
      // is ever set or read on a hosted host.
      db.widenCheck(
        "session",
        "CHECK (mode IN ('cookie', 'worker'))",
        "CHECK (mode IN ('cookie', 'worker', 'header'))",
      );
      // A share to a remote server (`via = 'remote'`, D165): its link is a token of the hosted
      // home, never of this ledger, so the share names it without a foreign key; a trigger keeps
      // every other share's token one of this home's.
      db.widenCheck(
        "share",
        "via TEXT NOT NULL CHECK (via IN ('tailnet', 'funnel', 'cloudflare'))",
        "via TEXT NOT NULL CHECK (via IN ('tailnet', 'funnel', 'cloudflare', 'remote'))",
      );
      db.widenCheck(
        "share",
        "token_id TEXT NOT NULL REFERENCES token(id)",
        "token_id TEXT NOT NULL",
      );
      // A hosted home's floor for each owner link's relay sequences: the highest relay mark its
      // owner reported, so after a restore the next sequence continues above it and the mark is
      // compared with what the home knows, not only its runs (Opus review of WP-29, 9).
      db.exec(`
        CREATE TABLE relay_floor (
          link_id TEXT PRIMARY KEY,
          floor INTEGER NOT NULL CHECK (floor >= 0)
        );
      `);
      // A followed submission this home doesn't hold, read again until it is imported (Opus review
      // of WP-29, 3): written in the transaction that moves the sync cursor past it.
      db.exec(`
        CREATE TABLE remote_missing (
          server TEXT NOT NULL REFERENCES remote_link(server),
          submission_id TEXT NOT NULL,
          noted_at TEXT NOT NULL,
          PRIMARY KEY (server, submission_id)
        );
      `);
      db.exec(`
        CREATE TRIGGER share_local_token BEFORE INSERT ON share
          WHEN NEW.via != 'remote' AND NOT EXISTS (SELECT 1 FROM token WHERE id = NEW.token_id)
        BEGIN
          SELECT RAISE(ABORT, 'a share through a tunnel names one of this home''s tokens');
        END;
        CREATE TRIGGER action_run_unknown_once BEFORE UPDATE ON action_run
          WHEN OLD.status = 'unknown' AND NEW.status NOT IN ('unknown', 'succeeded', 'failed', 'cancelled')
        BEGIN
          SELECT RAISE(ABORT, 'an unknown run is replaced only by the end its owner reports');
        END;
      `);
      // The owner's side (DATA_MODEL §7.3): its link to each server, its hosted artifacts, the
      // publishes waiting to reach a server, and the relayed runs it accepted. Imported submissions
      // and followed events carry where they came from, and a followed event is appended once.
      db.exec(`
        CREATE TABLE remote_link (
          server TEXT PRIMARY KEY,
          account_id TEXT,
          account_name TEXT,
          instance_id TEXT,
          is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
          linked_at TEXT NOT NULL,
          state TEXT NOT NULL CHECK (state IN ('signed-in', 'signed-out')),
          incarnation TEXT,
          follow_cursor TEXT,
          relay_mark INTEGER NOT NULL DEFAULT 0 CHECK (relay_mark >= 0)
        );
        CREATE TABLE hosted_artifact (
          artifact_id TEXT NOT NULL REFERENCES artifact(id),
          server TEXT NOT NULL REFERENCES remote_link(server),
          hosted_home TEXT NOT NULL,
          route_id TEXT NOT NULL,
          label TEXT NOT NULL,
          token_id TEXT,
          url_secret_hint TEXT,
          shared_at TEXT NOT NULL,
          stopped_at TEXT,
          PRIMARY KEY (artifact_id, server)
        );
        CREATE TABLE version_push (
          artifact_id TEXT NOT NULL REFERENCES artifact(id),
          version_id TEXT NOT NULL REFERENCES version(id),
          server TEXT NOT NULL REFERENCES remote_link(server),
          state TEXT NOT NULL CHECK (state IN ('pending', 'complete', 'refused')),
          attempts INTEGER NOT NULL DEFAULT 0,
          next_attempt_at TEXT,
          created_at TEXT NOT NULL,
          -- Why the server refused the push for good (Opus review of WP-29, 10): it waits no
          -- longer, and no later push waits behind it.
          refusal TEXT,
          PRIMARY KEY (artifact_id, version_id, server)
        );
        CREATE TABLE relayed_run (
          run_id TEXT PRIMARY KEY REFERENCES action_run(id),
          server TEXT NOT NULL,
          relay_seq INTEGER NOT NULL,
          artifact_id TEXT NOT NULL,
          version_id TEXT NOT NULL,
          fn_id TEXT NOT NULL,
          seq_sent INTEGER NOT NULL DEFAULT 0,
          started_at TEXT NOT NULL,
          finished_at TEXT
        );
        CREATE TABLE relay_run (
          run_id TEXT PRIMARY KEY REFERENCES action_run(id),
          owner_link_id TEXT NOT NULL,
          relay_seq INTEGER NOT NULL,
          attempt INTEGER NOT NULL DEFAULT 0,
          sent_at TEXT,
          accepted_at TEXT,
          owner_heard_at TEXT,
          offline_limit_at TEXT NOT NULL,
          last_seq INTEGER NOT NULL DEFAULT 0,
          cancel_requested_at TEXT,
          UNIQUE (owner_link_id, relay_seq)
        );
        ALTER TABLE submission ADD COLUMN origin_json TEXT;
        ALTER TABLE event ADD COLUMN origin_json TEXT;
        CREATE UNIQUE INDEX event_origin ON event (origin_json) WHERE origin_json IS NOT NULL;
      `);
    },
  },
  {
    version: 14,
    name: "pause, quarantine and the operator's cursor",
    up(db) {
      // D165 items 9 and 14 (DATA_MODEL §7.2). A paused artifact keeps a row while paused, and an
      // operator's pause is removed only by the operator; a quarantine names a route's artifact, or
      // one version of it, in this home only. The operator's cursor is how far this home's events
      // were turned into the operator's outbound events (at least once, stable IDs; WP-30).
      db.exec(`
        CREATE TABLE artifact_pause (
          artifact_id TEXT PRIMARY KEY REFERENCES artifact(id),
          by TEXT NOT NULL CHECK (by IN ('owner', 'operator')),
          reason TEXT,
          paused_at TEXT NOT NULL
        );
        CREATE TABLE quarantine (
          artifact_id TEXT NOT NULL REFERENCES artifact(id),
          version_id TEXT NOT NULL DEFAULT '',
          reason TEXT NOT NULL,
          at TEXT NOT NULL,
          PRIMARY KEY (artifact_id, version_id)
        );
        CREATE TABLE operator_cursor (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          cursor INTEGER NOT NULL CHECK (cursor >= 0)
        );
      `);
    },
  },
  {
    version: 15,
    name: "an owner's pause and an operator's, apart",
    up(db) {
      // An owner's pause and an operator's are kept apart, one row each, so neither one's resume
      // lifts the other's (Fable review of WP-30, 7): the artifact takes answers again only once
      // no pause is left.
      db.exec(`
        CREATE TABLE artifact_pause_by (
          artifact_id TEXT NOT NULL REFERENCES artifact(id),
          by TEXT NOT NULL CHECK (by IN ('owner', 'operator')),
          reason TEXT,
          paused_at TEXT NOT NULL,
          PRIMARY KEY (artifact_id, by)
        );
        INSERT INTO artifact_pause_by (artifact_id, by, reason, paused_at)
          SELECT artifact_id, by, reason, paused_at FROM artifact_pause;
        DROP TABLE artifact_pause;
        ALTER TABLE artifact_pause_by RENAME TO artifact_pause;
      `);
    },
  },
  {
    version: 16,
    name: "expected respondents and the roster's rounds",
    up(db) {
      // The people an artifact expects answers from (D121, D168): one row per respondent, keyed by
      // the host's stable key, acting as one viewer of kind `token` (D104) through a personal link.
      // `roster_state` keeps the round and whether it is complete, so a completion is told once.
      // Presence is never stored: no table holds it (D47, CO-04).
      db.exec(`
        CREATE TABLE roster_entry (
          artifact_id TEXT NOT NULL REFERENCES artifact(id),
          ref TEXT NOT NULL CHECK (length(ref) BETWEEN 1 AND 256),
          name TEXT,
          email TEXT,
          viewer_id TEXT NOT NULL REFERENCES viewer(id),
          token_id TEXT REFERENCES token(id),
          position INTEGER NOT NULL,
          added_at TEXT NOT NULL,
          PRIMARY KEY (artifact_id, ref),
          UNIQUE (artifact_id, viewer_id),
          UNIQUE (artifact_id, position)
        );
        CREATE TABLE roster_state (
          artifact_id TEXT PRIMARY KEY REFERENCES artifact(id),
          round INTEGER NOT NULL CHECK (round >= 1),
          round_cursor INTEGER NOT NULL CHECK (round_cursor >= 0),
          round_started_at TEXT NOT NULL,
          complete INTEGER NOT NULL CHECK (complete IN (0, 1))
        );
        CREATE TRIGGER roster_state_round_grows BEFORE UPDATE OF round, round_cursor ON roster_state
          WHEN NEW.round < OLD.round OR NEW.round_cursor < OLD.round_cursor
          BEGIN SELECT RAISE(ABORT, 'a roster round never goes back'); END;
      `);
    },
  },
  {
    version: 17,
    name: "a link's views",
    up(db) {
      // A hosted link's idle expiry is judged by its last view (`LinkPolicy.idleExpiry`, MT-03),
      // read at every frame ticket a hosted page asks for: the link's views by its token.
      db.exec("CREATE INDEX view_token ON view (token_id, opened_at)");
    },
  },
  {
    version: 18,
    name: "the app channel, and the hosted order of submissions read again",
    up(db) {
      // A followed submission waits with the hosted cursor of its `submission.created`, so the
      // owner reads them again in the hosted order (#139, D175 item 9); a row kept before has none.
      db.exec("ALTER TABLE remote_missing ADD COLUMN hosted_cursor TEXT");
      // A delivery that came while an earlier submission still waited is held here with its
      // envelope until its turn, so the two paths never cross (review findings R01-5, R02-3).
      db.exec("ALTER TABLE remote_missing ADD COLUMN envelope_json TEXT");
      // An inline page in an MCP Apps host acts through an app session (D175 item 4), sent only
      // in its `app/request` calls: never a cookie, a frame header or a hosted shell's header.
      db.widenCheck(
        "session",
        "CHECK (mode IN ('cookie', 'worker', 'header'))",
        "CHECK (mode IN ('cookie', 'worker', 'header', 'app'))",
      );
    },
  },
  {
    version: 19,
    name: "the options a field's value is chosen from",
    up(db) {
      // A field names the options its value is chosen from (`FieldOp.options`, KT-05), so results
      // say what the person saw and whether they took the recommended one; a row kept before has
      // none.
      db.exec("ALTER TABLE field ADD COLUMN options_json TEXT");
    },
  },
  {
    version: 20,
    name: "review threads, their comments and crops",
    up(db) {
      // A comment thread (WP-20, D23, D47): made by a viewer in a view of a version, with every
      // layer of its anchor, open or resolved. Its crop is captured after the thread commits and
      // set once: `crop_state` goes from pending to captured (a blob in the home's `blobs/`) or
      // failed (with why), never back, and a captured crop never changes (RV-02).
      db.exec(`
        CREATE TABLE thread (
          id TEXT PRIMARY KEY,
          artifact_id TEXT NOT NULL REFERENCES artifact(id),
          version_id TEXT NOT NULL REFERENCES version(id),
          view_id TEXT NOT NULL,
          viewer_id TEXT NOT NULL REFERENCES viewer(id),
          anchor_json TEXT NOT NULL,
          review_set_id TEXT,
          candidate_id TEXT,
          page TEXT,
          status TEXT NOT NULL CHECK (status IN ('open', 'resolved')),
          status_at TEXT,
          status_by TEXT REFERENCES viewer(id),
          created_at TEXT NOT NULL,
          crop_state TEXT NOT NULL DEFAULT 'pending' CHECK (crop_state IN ('pending', 'captured', 'failed')),
          crop_blob TEXT,
          crop_width INTEGER,
          crop_height INTEGER,
          crop_source TEXT,
          crop_error TEXT,
          crop_at TEXT,
          CHECK ((crop_state = 'captured') = (crop_blob IS NOT NULL))
        );
        CREATE INDEX thread_artifact ON thread (artifact_id, created_at);
        CREATE INDEX thread_pending ON thread (crop_state) WHERE crop_state = 'pending';
        CREATE TRIGGER thread_crop_once BEFORE UPDATE OF crop_state, crop_blob, crop_width, crop_height, crop_source, crop_error, crop_at ON thread
          WHEN OLD.crop_state <> 'pending'
          BEGIN SELECT RAISE(ABORT, 'a thread''s crop is set once'); END;
        CREATE TRIGGER thread_fixed BEFORE UPDATE OF id, artifact_id, version_id, view_id, viewer_id, anchor_json, created_at ON thread
          BEGIN SELECT RAISE(ABORT, 'a thread''s anchor and origin never change'); END;
        CREATE TRIGGER thread_kept BEFORE DELETE ON thread
          BEGIN SELECT RAISE(ABORT, 'threads are never deleted'); END;
        CREATE TABLE comment (
          id TEXT PRIMARY KEY,
          thread_id TEXT NOT NULL REFERENCES thread(id),
          author_viewer_id TEXT NOT NULL REFERENCES viewer(id),
          text TEXT NOT NULL,
          mentions_json TEXT,
          at TEXT NOT NULL,
          edited_at TEXT
        );
        CREATE INDEX comment_thread ON comment (thread_id, at);
        CREATE TRIGGER comment_written_once BEFORE UPDATE ON comment
          BEGIN SELECT RAISE(ABORT, 'a comment is written once'); END;
        CREATE TRIGGER comment_kept BEFORE DELETE ON comment
          BEGIN SELECT RAISE(ABORT, 'comments are never deleted'); END;
      `);
    },
  },
  {
    version: 21,
    name: "shared state handed back to its owner",
    up(db) {
      // A hosted artifact's shared state handed back to its owner instance when its share stopped
      // (MT-09, #232): while the row exists the hosted copy takes no shared-state write
      // (`MOSTRA_REMOTE_STATE_ELSEWHERE`), and the next share's seed removes it. Only a hosted
      // home writes it; `revision` is the state's revision when it was handed back.
      db.exec(`
        CREATE TABLE state_handback (
          artifact_id TEXT PRIMARY KEY REFERENCES artifact(id),
          revision INTEGER NOT NULL CHECK (revision >= 0),
          at TEXT NOT NULL
        );
      `);
    },
  },
  {
    version: 22,
    name: "the security fixes before the first release",
    up(db) {
      // How a link takes remote MCP's authoring (MT-08), always this machine's own choice, never
      // the server's: `full` (a person's machine whose owner signed in with `--authoring`: a chat
      // app's pages are built here, their code run), `browser` (a machine an operator's key links:
      // only pages that run nothing of their own outside a browser) or `off`. A link kept before
      // takes none until it is linked again.
      db.exec(
        "ALTER TABLE remote_link ADD COLUMN authoring TEXT NOT NULL DEFAULT 'off' CHECK (authoring IN ('full', 'browser', 'off'))",
      );
      // How the link was made: a person's device sign-in, or a key the server's operator issued
      // (an operator-run machine, MT-08). A link kept before was a person's unless relinked.
      db.exec(
        "ALTER TABLE remote_link ADD COLUMN via TEXT NOT NULL DEFAULT 'device' CHECK (via IN ('device', 'key'))",
      );
      // A hosted home's record of which instance link holds a chat app's page directory (MT-08): a
      // directory names files on one machine, so every later request naming it goes there.
      // Bounded per home by the server; a local home keeps none.
      db.exec(`
        CREATE TABLE authoring_dir (
          dir TEXT PRIMARY KEY,
          link_id TEXT NOT NULL,
          at TEXT NOT NULL
        );
        CREATE INDEX authoring_dir_at ON authoring_dir (at);
      `);
      // The counts a tally shows viewers (MT-08): taken in the submit transaction each time a
      // field's answers reach a multiple of its batch, so a count never moves with one answer.
      // Nothing is shown before the first batch; the page's owner reads the counts themselves.
      // A tally kept before shows what its viewers saw until now, every answer counted, so no
      // count goes back and its revision only grows.
      db.exec(`
        CREATE TABLE tally_shown (
          artifact_id TEXT NOT NULL,
          field_id TEXT NOT NULL,
          counts_json TEXT NOT NULL,
          total INTEGER NOT NULL CHECK (total >= 0),
          PRIMARY KEY (artifact_id, field_id)
        );
        INSERT INTO tally_shown (artifact_id, field_id, counts_json, total)
          SELECT artifact_id, field_id, json_group_array(json_array(choice, count)), SUM(count)
            FROM (SELECT artifact_id, field_id, choice, count FROM tally ORDER BY choice)
           GROUP BY artifact_id, field_id;
      `);
    },
  },
];
