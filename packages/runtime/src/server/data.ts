/**
 * A remote server's data directory (DATA_MODEL §7.1) and its hosted homes (§7.2, D165 items 0b,
 * 6): the directory is refused on a network filesystem, held by `server.lock` so a second server
 * refuses it, and its directory ledger `server.sqlite` opens in WAL with normal locking. Each
 * hosted home opens on its first request (its own `home.lock`, its ledger in normal locking, so a
 * backup replicator can read it) and closes after it has been idle a while. Opening and closing one
 * home are serialized, so a home never has two writers in one process, and a request that meets a
 * home being closed waits for the close and opens it again (FAILURE_MODEL §11.2).
 */

import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createDiagnostic, RpcError } from "@mostra/protocol";
import {
  type HeldLock,
  holdLock,
  type Ledger,
  type LedgerOwner,
  openLedger,
} from "../ledger/index.ts";
import type { Environment, Log } from "../log.ts";
import { networkFilesystem, ownedDirectory } from "../platform/index.ts";
import { ActivityClock } from "./activity.ts";
import { SERVER_MIGRATIONS } from "./directory.ts";

/** An open hosted home: its ledger, its lock, and whatever the server assembled over them. */
export interface OpenedHome<T> {
  readonly id: string;
  readonly dir: string;
  readonly ledger: Ledger;
  readonly incarnation: string;
  /** What the server built over the ledger (interaction, gateway routes, sessions). */
  readonly assembled: T;
}

/** What opens and closes the parts of a hosted home that live above its ledger. */
export interface HomeAssembler<T> {
  /** Builds a home's parts over its ledger, once it is open. */
  assemble(home: {
    readonly id: string;
    readonly dir: string;
    readonly ledger: Ledger;
    readonly incarnation: string;
  }): Promise<T>;
  /** Stops them, before the ledger closes. */
  disassemble(assembled: T): Promise<void>;
  /** Whether a home is in use now: a connection, a stream, a poll, a pending delivery, a waiting run. */
  busy(assembled: T): boolean;
  /** Whether a home serves an open page now, which counts as its work (#251). */
  serving?(assembled: T): boolean;
  /** The home's incarnation now: a hosted home rotates it when its owner shows it was restored. */
  incarnation?(assembled: T): string;
}

/** The data directory, held. */
export interface DataDirectory<T> {
  readonly dir: string;
  readonly directory: Ledger;
  /**
   * Opens a hosted home, or returns it when open; a request waits for a close in progress. With
   * `work`, the request is the tenant's own work (a page, an MCP call), counted in
   * `home.activeSeconds` once the home opened (#251); the server's own errands (an operator's
   * action, an event it writes, an invitation's link) keep the home open without counting.
   */
  home(id: string, work?: boolean): Promise<OpenedHome<T>>;
  /** The homes open now. */
  open(): readonly string[];
  /**
   * Notes that an open home was used now, so it isn't closed while used, and that it worked
   * (#251): a request on the owner's binding that carries work.
   */
  touch(id: string): void;
  /**
   * Each home's active milliseconds between `from` and `to` not taken before (#251): from work
   * until its idle window passes, and while it serves an open page; a home closed since is
   * reported until its time is taken.
   */
  takeActive(from: number, to: number): readonly { readonly home: string; readonly ms: number }[];
  /**
   * Closes a home now, if open, and holds it closed until `undrain` (`ServerHandle.drainHome`):
   * every request for it meanwhile is refused with `MOSTRA_REMOTE_HOME_MOVING`, so two data
   * directories never serve one home at once.
   */
  drain(id: string): Promise<void>;
  /** Serves a drained home again (`ServerHandle.releaseHome`). */
  undrain(id: string): void;
  /**
   * A restore from a backup by hand (`ServerHandle.restored`): the home is closed and rotates its
   * incarnation before it serves anything again.
   */
  restored(id: string): Promise<void>;
  /** Closes a home now if open (it reopens on its next request). */
  closeHome(id: string): Promise<void>;
  /** Closes every home, then the directory, then releases the lock. */
  close(): Promise<void>;
}

/** Options for {@link openDataDirectory}. */
export interface DataDirectoryOptions<T> {
  readonly dir: string;
  readonly runtimeVersion: string;
  readonly owner: LedgerOwner;
  readonly log: Log;
  readonly env: Environment;
  readonly assembler: HomeAssembler<T>;
  /** Close a home this long after it was last used and nothing is busy. Default 10 minutes. */
  readonly idleCloseMs?: number;
  readonly walAutocheckpoint?: number;
  /**
   * Homes restored from a backup by hand (`--restored <homeId|all>`): each rotates its incarnation
   * when it first opens (INTERFACES §18.2).
   */
  readonly restored?: readonly string[];
  /** How often an open home's marks are looked at, and written when they moved. Default 10 s. */
  readonly markIntervalMs?: number;
}

/** A home's head and relay high-water mark, as `home_cursor` records them (DATA_MODEL §7.1). */
function marksOf(ledger: Ledger): { readonly head: number; readonly relayHigh: number } {
  return ledger.read((db) => ({
    head: db.get<{ head: number | null }>("SELECT MAX(cursor) AS head FROM event")?.head ?? 0,
    relayHigh:
      db.get<{ high: number | null }>("SELECT MAX(relay_seq) AS high FROM relay_run")?.high ?? 0,
  }));
}

/** A fresh incarnation, written in the one transaction that rotates it (DATA_MODEL §7.2). */
export function rotateIncarnation(ledger: Ledger): string {
  const fresh = randomBytes(16).toString("hex");
  ledger.write((db) => db.run("UPDATE home_meta SET incarnation = ? WHERE id = 1", fresh));
  return fresh;
}

function locked(message: string): RpcError {
  return new RpcError(createDiagnostic("MOSTRA_HOME_LOCKED", { message }));
}

/**
 * Refuses a data directory on a network filesystem (`MOSTRA_HOME_NETWORK_FILESYSTEM`), before
 * anything in it is opened. `MOSTRA_TEST_NETWORK_FILESYSTEM` names a directory tests treat as one,
 * since no test machine mounts NFS.
 */
function refuseNetworkFilesystem(dir: string, env: Environment): void {
  const testing = env["MOSTRA_TEST_NETWORK_FILESYSTEM"];
  const found =
    testing !== undefined && testing !== "" && dir.startsWith(testing)
      ? "nfs (test)"
      : networkFilesystem(dir);
  if (found !== undefined) {
    throw new RpcError(
      createDiagnostic("MOSTRA_HOME_NETWORK_FILESYSTEM", {
        message: `The data directory ${dir} is on a network filesystem (${found}); a remote server's homes need a local disk.`,
      }),
    );
  }
}

/** Opens and holds a server's data directory. Throws `MOSTRA_HOME_LOCKED` when another server holds it. */
export async function openDataDirectory<T>(
  options: DataDirectoryOptions<T>,
): Promise<DataDirectory<T>> {
  const { dir, log } = options;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  ownedDirectory(dir);
  refuseNetworkFilesystem(dir, options.env);
  const serverLock = holdLock(join(dir, "server.lock"), options.owner);
  if (!serverLock) {
    throw locked(`Another server process holds the data directory ${dir} (server.lock).`);
  }
  let directory: Ledger;
  try {
    const opening = openLedger({
      storeDir: dir,
      fileName: "server.sqlite",
      runtimeVersion: options.runtimeVersion,
      owner: options.owner,
      log,
      migrations: SERVER_MIGRATIONS,
      locking: "normal",
      ...(options.walAutocheckpoint !== undefined
        ? { walAutocheckpoint: options.walAutocheckpoint }
        : {}),
    });
    if (!opening.ok) throw locked(`server.sqlite in ${dir} is locked by another process.`);
    directory = opening.ledger;
  } catch (error) {
    serverLock.release();
    throw error;
  }
  mkdirSync(join(dir, "homes"), { recursive: true, mode: 0o700 });
  mkdirSync(join(dir, "files"), { recursive: true, mode: 0o700 });
  mkdirSync(join(dir, "keys"), { recursive: true, mode: 0o700 });

  interface Entry {
    opening: Promise<OpenedHome<T>>;
    lock?: HeldLock;
    ledger?: Ledger;
    incarnation?: () => string;
    lastUsed: number;
    closing?: Promise<void>;
    opened?: OpenedHome<T>;
  }
  const entries = new Map<string, Entry>();
  /** How long each home worked, kept past its close until taken (#251). */
  const activity = new Map<string, ActivityClock>();
  const worked = (id: string, at = Date.now()): void => {
    let clock = activity.get(id);
    if (!clock) {
      clock = new ActivityClock();
      activity.set(id, clock);
    }
    clock.mark(at, idleCloseMs);
  };
  /** `--restored`'s homes not opened since this server started. */
  const restores = new Set(options.restored ?? []);

  /**
   * Writes a home's high-water marks, which a home opened below them was restored. With `changed`,
   * the row is updated only where it doesn't hold them already (MT-05): the upsert's condition
   * leaves an unchanged row untouched, and a transaction that changes no page commits nothing to
   * the WAL, so an open home with nothing happening gives a backup replicator nothing to ship. The
   * restore rule reads the marks, never `updated_at`.
   */
  const recordCursor = (
    id: string,
    ledger: Ledger,
    incarnation: string,
    when: "always" | "changed" = "always",
  ): void => {
    const { head, relayHigh } = marksOf(ledger);
    const moved =
      when === "changed"
        ? `WHERE home_cursor.incarnation IS NOT excluded.incarnation
             OR home_cursor.high_cursor IS NOT excluded.high_cursor
             OR home_cursor.relay_high IS NOT excluded.relay_high`
        : "";
    directory.write((db) =>
      db.run(
        `INSERT INTO home_cursor (home_id, incarnation, high_cursor, relay_high, updated_at)
           VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(home_id) DO UPDATE SET incarnation = excluded.incarnation,
           high_cursor = excluded.high_cursor, relay_high = excluded.relay_high,
           updated_at = excluded.updated_at ${moved}`,
        id,
        incarnation,
        head,
        relayHigh,
        new Date().toISOString(),
      ),
    );
  };
  const idleCloseMs = options.idleCloseMs ?? 10 * 60_000;
  let closed = false;

  const openHome = async (id: string): Promise<OpenedHome<T>> => {
    const row = directory.read((db) =>
      db.get<{ data_path: string; drained_at: string | null }>(
        "SELECT data_path, drained_at FROM home WHERE id = ?",
        id,
      ),
    );
    if (!row) {
      throw new RpcError(
        createDiagnostic("MOSTRA_HOST_INVALID_PARAMS", { message: `No hosted home ${id}.` }),
      );
    }
    if (row.drained_at !== null) {
      throw new RpcError(
        createDiagnostic("MOSTRA_REMOTE_HOME_MOVING", {
          message: "This account's pages are moving to another machine; try again in a minute.",
        }),
      );
    }
    const homeDir = join(dir, row.data_path);
    mkdirSync(homeDir, { recursive: true, mode: 0o700 });
    const lock = holdLock(join(homeDir, "home.lock"), options.owner);
    if (!lock) throw locked(`Another process holds the hosted home ${id} (home.lock).`);
    try {
      const opening = openLedger({
        storeDir: join(homeDir, "store"),
        runtimeVersion: options.runtimeVersion,
        owner: options.owner,
        log,
        locking: "normal",
        ...(options.walAutocheckpoint !== undefined
          ? { walAutocheckpoint: options.walAutocheckpoint }
          : {}),
      });
      if (!opening.ok) throw locked(`The hosted home ${id}'s ledger is locked by another process.`);
      const ledger = opening.ledger;
      const stored = ledger.write((db) => {
        const meta = db.get<{ incarnation: string }>(
          "SELECT incarnation FROM home_meta WHERE id = 1",
        );
        if (meta) return meta.incarnation;
        const fresh = randomBytes(16).toString("hex");
        db.run(
          "INSERT INTO home_meta (id, incarnation, created_at) VALUES (1, ?, ?)",
          fresh,
          new Date().toISOString(),
        );
        return fresh;
      });
      // A home restored from a backup reuses cursors its owner may have copied: it rotates its
      // incarnation before it answers anyone, when restored by hand or when it opens below the
      // marks it reached (INTERFACES §18.2, FAILURE_MODEL §11.2).
      const recorded = directory.read((db) =>
        db.get<{ high_cursor: number; relay_high: number }>(
          "SELECT high_cursor, relay_high FROM home_cursor WHERE home_id = ?",
          id,
        ),
      );
      const marks = marksOf(ledger);
      const byHand = restores.has(id) || restores.has("all");
      restores.delete(id);
      const below =
        recorded !== undefined &&
        (marks.head < recorded.high_cursor || marks.relayHigh < recorded.relay_high);
      const incarnation = byHand || below ? rotateIncarnation(ledger) : stored;
      if (incarnation !== stored) {
        log.warn("server.home_rotated", { home: id, why: byHand ? "restored" : "below-mark" });
      }
      recordCursor(id, ledger, incarnation);
      try {
        const assembled = await options.assembler.assemble({
          id,
          dir: homeDir,
          ledger,
          incarnation,
        });
        const entry = entries.get(id);
        if (entry) {
          entry.lock = lock;
          entry.ledger = ledger;
          entry.incarnation = () => options.assembler.incarnation?.(assembled) ?? incarnation;
        }
        log.info("server.home_opened", { home: id });
        return { id, dir: homeDir, ledger, incarnation, assembled };
      } catch (error) {
        ledger.close();
        throw error;
      }
    } catch (error) {
      lock.release();
      throw error;
    }
  };

  const closeHome = async (id: string, entry: Entry): Promise<void> => {
    const opened = await entry.opening.catch(() => undefined);
    if (opened) {
      try {
        recordCursor(id, opened.ledger, entry.incarnation?.() ?? opened.incarnation);
      } catch (error) {
        log.warn("server.home_cursor_failed", { home: id, error });
      }
      await options.assembler
        .disassemble(opened.assembled)
        .catch((error: unknown) => log.warn("server.home_disassemble_failed", { home: id, error }));
      opened.ledger.close();
    }
    entry.lock?.release();
    entries.delete(id);
    log.info("server.home_closed", { home: id });
  };

  const sweep = setInterval(
    () => {
      const now = Date.now();
      for (const [id, entry] of entries) {
        if (entry.closing || now - entry.lastUsed < idleCloseMs) continue;
        void entry.opening.then(
          (opened) => {
            if (options.assembler.busy(opened.assembled) || entry.closing) return;
            if (Date.now() - entry.lastUsed < idleCloseMs) return;
            entry.closing = closeHome(id, entry);
          },
          () => {
            entries.delete(id);
          },
        );
      }
    },
    Math.min(30_000, Math.max(50, idleCloseMs / 4)),
  );
  sweep.unref();
  // Within 10 s of a mark moving while a home is open, and only then (DATA_MODEL §7.1, MT-05); the
  // writes at opening and closing are unconditional.
  /** Marks the homes serving an open page as working now (#251), at every tick and window. */
  const markServing = (at: number): void => {
    for (const [id, entry] of entries) {
      if (entry.opened && !entry.closing && options.assembler.serving?.(entry.opened.assembled)) {
        worked(id, at);
      }
    }
  };
  const marker = setInterval(() => {
    // A page held open counts the whole time it is open, whatever the operator's window: marked
    // every tick, each mark lasting the idle window (the review of #341).
    markServing(Date.now());
    for (const [id, entry] of entries) {
      if (!entry.ledger || entry.closing) continue;
      try {
        recordCursor(id, entry.ledger, entry.incarnation?.() ?? "", "changed");
      } catch (error) {
        log.warn("server.home_cursor_failed", { home: id, error });
      }
    }
  }, options.markIntervalMs ?? 10_000);
  marker.unref();

  return {
    dir,
    directory,
    async home(id, work = false) {
      if (closed) throw locked("The server is stopping.");
      // Work counts from the request, once the home opened for it: a refused open (a home moving,
      // locked elsewhere) is no work of the tenant's (the review of #341).
      const counted = (opening: Promise<OpenedHome<T>>, at: number): Promise<OpenedHome<T>> =>
        work
          ? opening.then((opened) => {
              worked(id, at);
              return opened;
            })
          : opening;
      for (;;) {
        const entry = entries.get(id);
        if (entry?.closing) {
          await entry.closing;
          continue;
        }
        if (entry) {
          entry.lastUsed = Date.now();
          return counted(entry.opening, entry.lastUsed);
        }
        const fresh: Entry = { opening: openHome(id), lastUsed: Date.now() };
        entries.set(id, fresh);
        fresh.opening.then(
          (opened) => {
            fresh.opened = opened;
          },
          () => undefined,
        );
        fresh.opening.catch(() => {
          if (entries.get(id) === fresh) entries.delete(id);
        });
        return counted(fresh.opening, fresh.lastUsed);
      }
    },
    open: () => [...entries.keys()],
    touch(id) {
      const entry = entries.get(id);
      if (!entry) return;
      entry.lastUsed = Date.now();
      if (entry.opened) worked(id, entry.lastUsed);
    },
    takeActive(from, to) {
      // A home serving an open page works for as long as it does (marked at every tick too).
      markServing(Math.min(Date.now(), to));
      const taken: { home: string; ms: number }[] = [];
      for (const [id, clock] of activity) {
        const ms = clock.take(from, to);
        if (ms > 0) taken.push({ home: id, ms });
        if (!entries.has(id) && clock.spent(to)) activity.delete(id);
      }
      return taken;
    },
    async closeHome(id) {
      const entry = entries.get(id);
      if (!entry) return;
      entry.closing ??= closeHome(id, entry);
      await entry.closing;
    },
    async drain(id) {
      directory.write((db) =>
        db.run(
          "UPDATE home SET drained_at = COALESCE(drained_at, ?) WHERE id = ?",
          new Date().toISOString(),
          id,
        ),
      );
      const entry = entries.get(id);
      if (entry) {
        entry.closing ??= closeHome(id, entry);
        await entry.closing;
      }
      log.info("server.home_drained", { home: id });
    },
    undrain(id) {
      directory.write((db) => db.run("UPDATE home SET drained_at = NULL WHERE id = ?", id));
      log.info("server.home_released", { home: id });
    },
    async restored(id) {
      restores.add(id);
      const entry = entries.get(id);
      if (entry) {
        entry.closing ??= closeHome(id, entry);
        await entry.closing;
      }
    },
    async close() {
      if (closed) return;
      closed = true;
      clearInterval(sweep);
      clearInterval(marker);
      for (const [id, entry] of [...entries]) {
        entry.closing ??= closeHome(id, entry);
        await entry.closing;
      }
      directory.close();
      serverLock.release();
    },
  };
}
