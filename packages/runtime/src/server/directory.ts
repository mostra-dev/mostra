/**
 * A remote server's directory ledger, `server.sqlite` (DATA_MODEL §7.1): what spans hosted homes,
 * and only that. Accounts and their sign-in identities, the homes and the instances linked to
 * them, the hosted routes and every label ever issued, which home holds which version file, and
 * the authorization server's clients, grants and tokens (stored only as SHA-256 hashes).
 */
import type { Migration } from "../ledger/index.ts";

/** The server directory's migrations: their own list, apart from a home's. */
export const SERVER_MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: "server directory",
    up(db) {
      db.exec(`
        CREATE TABLE account (
          id TEXT PRIMARY KEY,
          name TEXT,
          status TEXT NOT NULL CHECK (status IN ('active', 'suspended')),
          created_at TEXT NOT NULL
        );
        CREATE TABLE identity (
          provider TEXT NOT NULL,
          subject TEXT NOT NULL,
          account_id TEXT NOT NULL REFERENCES account(id),
          email TEXT,
          name TEXT,
          linked_at TEXT NOT NULL,
          PRIMARY KEY (provider, subject)
        );
        CREATE TABLE home (
          id TEXT PRIMARY KEY,
          owner_account_id TEXT NOT NULL UNIQUE REFERENCES account(id),
          data_path TEXT NOT NULL,
          created_at TEXT NOT NULL,
          suspended_at TEXT
        );
        CREATE TABLE instance_link (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL REFERENCES account(id),
          home_id TEXT NOT NULL REFERENCES home(id),
          name TEXT NOT NULL,
          is_default INTEGER NOT NULL DEFAULT 0,
          relay_high INTEGER NOT NULL DEFAULT 0,
          linked_at TEXT NOT NULL,
          revoked_at TEXT
        );
        CREATE UNIQUE INDEX instance_link_default ON instance_link(account_id) WHERE is_default = 1;
        CREATE TABLE home_cursor (
          home_id TEXT PRIMARY KEY REFERENCES home(id),
          incarnation TEXT NOT NULL,
          high_cursor INTEGER NOT NULL,
          relay_high INTEGER NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE artifact_route (
          id TEXT PRIMARY KEY,
          home_id TEXT NOT NULL REFERENCES home(id),
          artifact_id TEXT NOT NULL,
          owner_link_id TEXT NOT NULL REFERENCES instance_link(id),
          label TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL,
          UNIQUE (home_id, artifact_id)
        );
        CREATE TABLE label_issued (
          label TEXT PRIMARY KEY,
          home_id TEXT NOT NULL,
          route_id TEXT,
          kind TEXT NOT NULL CHECK (kind IN ('server', 'operator')),
          issued_at TEXT NOT NULL
        );
        -- A label is issued once, forever: never deleted, never moved to another home.
        CREATE TRIGGER label_issued_kept BEFORE DELETE ON label_issued
        BEGIN
          SELECT RAISE(ABORT, 'an issued label is kept forever');
        END;
        CREATE TRIGGER label_issued_fixed BEFORE UPDATE ON label_issued
          WHEN NEW.label IS NOT OLD.label OR NEW.home_id IS NOT OLD.home_id
        BEGIN
          SELECT RAISE(ABORT, 'an issued label never moves');
        END;
        CREATE TABLE home_file (
          home_id TEXT NOT NULL REFERENCES home(id),
          sha256 TEXT NOT NULL,
          PRIMARY KEY (home_id, sha256)
        );
        CREATE TABLE file_ref (
          sha256 TEXT PRIMARY KEY,
          homes INTEGER NOT NULL CHECK (homes >= 0),
          unreferenced_at TEXT
        );
        CREATE TABLE oauth_client (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL CHECK (kind IN ('metadata', 'registered', 'shell', 'cli')),
          metadata_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          last_used_at TEXT
        );
        CREATE TABLE consent (
          account_id TEXT NOT NULL REFERENCES account(id),
          client_id TEXT NOT NULL REFERENCES oauth_client(id),
          granted_at TEXT NOT NULL,
          revoked_at TEXT,
          PRIMARY KEY (account_id, client_id)
        );
        CREATE TABLE sender_shown (
          account_id TEXT NOT NULL,
          home_id TEXT NOT NULL,
          at TEXT NOT NULL,
          PRIMARY KEY (account_id, home_id)
        );
        CREATE TABLE "grant" (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL REFERENCES account(id),
          client_id TEXT NOT NULL REFERENCES oauth_client(id),
          scope TEXT NOT NULL,
          resource TEXT NOT NULL,
          link_id TEXT REFERENCES instance_link(id),
          created_at TEXT NOT NULL,
          revoked_at TEXT
        );
        CREATE TABLE token (
          hash TEXT PRIMARY KEY,
          grant_id TEXT REFERENCES "grant"(id),
          kind TEXT NOT NULL CHECK (kind IN ('access', 'refresh', 'device', 'code')),
          expires_at TEXT NOT NULL,
          used_at TEXT,
          successor_hash TEXT,
          data_json TEXT
        );
        CREATE TABLE outbound (
          id TEXT PRIMARY KEY,
          port TEXT NOT NULL CHECK (port IN ('metering', 'events')),
          payload_json TEXT NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          next_attempt_at TEXT NOT NULL
        );
      `);
    },
  },
  {
    version: 2,
    name: "operator, sign-in and links",
    up(db) {
      // WP-30 (DATA_MODEL §7.1, additive). A home an operator drained is refused until released;
      // the hosted links of every home, so a handle's revokeLink finds its home; the instance link
      // of each operator-issued credential; sign-ins in progress and the API origin's browser
      // sessions (both by SHA-256 only); and the monthly metering keys' months.
      db.exec(`
        ALTER TABLE home ADD COLUMN drained_at TEXT;
        ALTER TABLE home ADD COLUMN suspend_reason TEXT;
        CREATE TABLE hosted_token (
          token_id TEXT PRIMARY KEY,
          home_id TEXT NOT NULL REFERENCES home(id),
          route_id TEXT NOT NULL
        );
        CREATE TABLE credential_link (
          account_id TEXT NOT NULL REFERENCES account(id),
          subject TEXT NOT NULL,
          link_id TEXT NOT NULL REFERENCES instance_link(id),
          PRIMARY KEY (account_id, subject)
        );
        CREATE TABLE signin (
          hash TEXT PRIMARY KEY,
          kind TEXT NOT NULL CHECK (kind IN ('provider', 'step', 'authorize')),
          data_json TEXT NOT NULL,
          expires_at TEXT NOT NULL
        );
        CREATE TABLE browser_session (
          hash TEXT PRIMARY KEY,
          account_id TEXT NOT NULL REFERENCES account(id),
          created_at TEXT NOT NULL,
          expires_at TEXT NOT NULL
        );
        CREATE INDEX browser_session_account ON browser_session(account_id);
        -- A host an operator supplies through routing (D165 item 7, D167): a hosted shell for one
        -- home (or one route of it), its frames on <label>.<frame_domain>. Recorded with its
        -- label_issued row when first served, kept forever and never moved to another home.
        CREATE TABLE operator_host (
          host TEXT PRIMARY KEY,
          home_id TEXT NOT NULL REFERENCES home(id),
          route_id TEXT,
          frame_domain TEXT NOT NULL,
          recorded_at TEXT NOT NULL
        );
        CREATE INDEX operator_host_frames ON operator_host(frame_domain);
        CREATE TRIGGER operator_host_kept BEFORE DELETE ON operator_host
        BEGIN
          SELECT RAISE(ABORT, 'an operator host is kept forever');
        END;
        CREATE TRIGGER operator_host_fixed BEFORE UPDATE ON operator_host
          WHEN NEW.host IS NOT OLD.host OR NEW.home_id IS NOT OLD.home_id
        BEGIN
          SELECT RAISE(ABORT, 'an operator host never moves to another home');
        END;
      `);
    },
  },
  {
    version: 3,
    name: "a route's removal in progress",
    up(db) {
      // ServerHandle.remove spans two databases, the home's ledger and this directory, so it
      // records its plan here first (the versions and client files it removes); a removal cut
      // off between them is finished by the next call, and the route serves nothing meanwhile
      // (Fable review of WP-30, 4).
      db.exec("ALTER TABLE artifact_route ADD COLUMN removing_json TEXT");
    },
  },
  {
    version: 4,
    name: "invitations in the outbound queue",
    up(db) {
      // WP-31 (D168): the operator's `invitations` port is delivered like `events` and `metering`,
      // at least once from the same queue; a row keeps the link's token, never its URL. SQLite
      // can't widen a CHECK in place, so the table is rebuilt with every row it holds.
      db.exec(`
        CREATE TABLE outbound_next (
          id TEXT PRIMARY KEY,
          port TEXT NOT NULL CHECK (port IN ('metering', 'events', 'invitations')),
          payload_json TEXT NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          next_attempt_at TEXT NOT NULL
        );
        INSERT INTO outbound_next (rowid, id, port, payload_json, attempts, next_attempt_at)
          SELECT rowid, id, port, payload_json, attempts, next_attempt_at FROM outbound;
        DROP TABLE outbound;
        ALTER TABLE outbound_next RENAME TO outbound;
      `);
    },
  },
  {
    version: 5,
    name: "the verifier on each identity",
    up(db) {
      // MT-03 (DATA_MODEL §7.1, additive). Who verified the person's name, as the provider that
      // links or signs in an identity says (`IdentityProvider.verifies`), recorded on the identity:
      // a hosted page's sender line reads it from here, so renaming or retiring a provider later
      // turns no verified name into an unverified one. `verified_recorded_at` is when it was
      // recorded; an identity linked before this has none until the server, at its next start,
      // gives it the verifier its configuration names for its provider then (the server's own
      // accounts' sender lines unchanged by the upgrade).
      db.exec(`
        ALTER TABLE identity ADD COLUMN verified_by TEXT;
        ALTER TABLE identity ADD COLUMN verified_recorded_at TEXT;
      `);
    },
  },
  {
    version: 6,
    name: "what each home holds",
    up(db) {
      // MT-03 (DATA_MODEL §7.1, additive). The bytes of each version file a home holds, as its push
      // gave them (held to the bytes uploaded), and each home's running total, kept by triggers in
      // the transaction of every change to `home_file`, so metering's `bytes.held` reads one row a
      // home and falls when a removal frees files. `held_dirty` marks a home whose total changed
      // since `held_reported` (the level last queued for the operator), so a change is reported
      // after a restart too. A row from before this has no size until the server, at its next
      // start, reads the stored file's (0 for one that is gone, so it is read once).
      db.exec(`
        ALTER TABLE home_file ADD COLUMN size INTEGER CHECK (size IS NULL OR size >= 0);
        ALTER TABLE home ADD COLUMN held_bytes INTEGER NOT NULL DEFAULT 0 CHECK (held_bytes >= 0);
        ALTER TABLE home ADD COLUMN held_reported INTEGER;
        ALTER TABLE home ADD COLUMN held_dirty INTEGER NOT NULL DEFAULT 0 CHECK (held_dirty IN (0, 1));
        CREATE INDEX home_held_dirty ON home (held_dirty) WHERE held_dirty = 1;
        CREATE TRIGGER home_file_held_insert AFTER INSERT ON home_file WHEN NEW.size IS NOT NULL
        BEGIN
          UPDATE home SET held_bytes = held_bytes + NEW.size, held_dirty = 1 WHERE id = NEW.home_id;
        END;
        CREATE TRIGGER home_file_held_delete AFTER DELETE ON home_file WHEN OLD.size IS NOT NULL
        BEGIN
          UPDATE home SET held_bytes = held_bytes - OLD.size, held_dirty = 1 WHERE id = OLD.home_id;
        END;
        CREATE TRIGGER home_file_held_size AFTER UPDATE OF size ON home_file
          WHEN COALESCE(OLD.size, -1) != COALESCE(NEW.size, -1)
        BEGIN
          UPDATE home SET held_bytes = held_bytes - COALESCE(OLD.size, 0) + COALESCE(NEW.size, 0),
            held_dirty = 1 WHERE id = NEW.home_id;
        END;
      `);
    },
  },
  {
    version: 7,
    name: "no sign-in addresses kept",
    up(db) {
      // MT-05 (D176, DATA_MODEL §7.1). The directory keeps no sign-in's address: an operator module
      // receives it from `accounts.resolve` and keeps what it needs, and nothing of the server reads
      // it, so the addresses written before (with an operator module, on every sign-in) are cleared.
      // The column stays (a migration adds, never drops), and stays NULL.
      db.exec(`UPDATE identity SET email = NULL WHERE email IS NOT NULL;`);
    },
  },
  {
    version: 8,
    name: "the security fixes before the first release",
    up(db) {
      // MT-08. How a linked instance takes a chat app's authoring, as its owner said at its
      // binding's start (`full`, `browser` or `off`): the owner's own choice, which only it
      // enforces; the server routes authoring by it and names a `full` machine on the consent
      // page. NULL: an owner older than MT-08.
      db.exec(
        `ALTER TABLE instance_link ADD COLUMN authoring TEXT CHECK (authoring IN ('full', 'browser', 'off'));`,
      );
      // A device code is found by its user code's digest through an index, never by reading every
      // live code (MT-08); a row kept before has none, and lives at most ten minutes.
      db.exec(`
        ALTER TABLE token ADD COLUMN lookup TEXT;
        CREATE INDEX token_lookup ON token (lookup) WHERE lookup IS NOT NULL;
      `);
      // The handle the provider verified as the person's own (GitHub's login), recorded with the
      // verifier each time they sign in: the sender line names it, never the display name (MT-08).
      db.exec("ALTER TABLE identity ADD COLUMN handle TEXT;");
      // An outbound delivery the operator refuses for good is set aside (MT-08): it holds back
      // none of the deliveries behind it, and stays until the operator sends it again. Since when
      // it has failed tells a refusal of it from an operator that is down.
      db.exec(`
        ALTER TABLE outbound ADD COLUMN failing_since TEXT;
        ALTER TABLE outbound ADD COLUMN set_aside_at TEXT;
        ALTER TABLE outbound ADD COLUMN set_aside_reason TEXT
          CHECK (set_aside_reason IN ('refused', 'refused-while-others-delivered'));
      `);
      // Each ordered delivery's line (MT-08): an event's home, or the meter's one line; an
      // invitation has none. The dispatcher reads each line's oldest delivery through this index,
      // so no number of one line's deliveries keeps another line's from being read.
      db.exec(`
        ALTER TABLE outbound ADD COLUMN line TEXT;
        UPDATE outbound SET line = COALESCE(json_extract(payload_json, '$.home'), '')
          WHERE port = 'events';
        UPDATE outbound SET line = 'metering' WHERE port = 'metering';
        CREATE INDEX outbound_line ON outbound (port, line) WHERE set_aside_at IS NULL;
      `);
    },
  },
];
