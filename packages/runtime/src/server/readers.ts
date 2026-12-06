/**
 * Readers who don't read (MT-08; the resource advisory): an answer the client stops reading stays
 * in the server's memory, its write queue full, for as long as the connection lives, and Node.js
 * ends no answer its reader left unread. A poll's answer carries the page's snapshot (its draft
 * among it), so a few hundred unread polls of one 16 MiB draft would hold the server's memory.
 *
 * Every answer the server writes is watched: one whose bytes haven't drained for
 * `slowReaderMs` loses its connection, and one client address's stalled answers hold at most
 * `pendingBytesPerClient` of unsent bytes together, the largest dropped first past it. A reader
 * that reads never notices, whatever its address's other readers do: its queue drains between
 * two looks, so it never counts as stalled (an office or a classroom answers from one address).
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Log } from "../log.ts";

/** What {@link watchReaders} needs. */
export interface ReadersOptions {
  /** How long an answer's unsent bytes may wait for their reader. */
  readonly slowReaderMs: number;
  /** The unsent bytes one client address's answers may hold together. */
  readonly pendingBytesPerClient: number;
  readonly log: Log;
  /** How often answers are looked at; one second by default. */
  readonly everyMs?: number;
  readonly now?: () => number;
}

/** The watch: `track` each answer as it starts, `stop` with the server. */
export interface Readers {
  track(request: IncomingMessage, response: ServerResponse, client: string): void;
  stop(): void;
}

interface Watched {
  readonly response: ServerResponse;
  readonly client: string;
  /** When its unsent bytes stopped draining, or undefined while they drain. */
  stalledSince: number | undefined;
  /**
   * Its unsent bytes at the last look: fewer now means its reader is reading, however slowly.
   * None before its first look, so an answer just written isn't judged before it could drain.
   */
  lastBytes: number;
}

/** The bytes an answer holds that its reader hasn't taken yet. */
function unsent(response: ServerResponse): number {
  const socket = response.socket;
  return response.writableLength + (socket && !socket.destroyed ? socket.writableLength : 0);
}

/** Watches every answer for a reader that stopped reading (MT-08). */
export function watchReaders(options: ReadersOptions): Readers {
  const now = options.now ?? Date.now;
  const watched = new Set<Watched>();

  const drop = (entry: Watched, why: "slow" | "too-much", bytes: number): void => {
    watched.delete(entry);
    options.log.warn("server.reader_dropped", { why, bytes });
    entry.response.socket?.destroy();
  };

  const look = (): void => {
    const at = now();
    const byClient = new Map<string, { entry: Watched; bytes: number }[]>();
    for (const entry of watched) {
      if (entry.response.socket === null || entry.response.socket.destroyed) {
        watched.delete(entry);
        continue;
      }
      const bytes = unsent(entry.response);
      const stalled = bytes > 0 && bytes >= entry.lastBytes;
      entry.lastBytes = bytes;
      if (!stalled) {
        entry.stalledSince = undefined;
      } else if (entry.stalledSince === undefined) {
        entry.stalledSince = at;
      } else if (at - entry.stalledSince >= options.slowReaderMs) {
        drop(entry, "slow", bytes);
        continue;
      }
      // Only stalled answers count toward their address's bound: one being read is never dropped.
      if (stalled) {
        const held = byClient.get(entry.client) ?? [];
        held.push({ entry, bytes });
        byClient.set(entry.client, held);
      }
    }
    for (const held of byClient.values()) {
      let total = held.reduce((sum, one) => sum + one.bytes, 0);
      if (total <= options.pendingBytesPerClient) continue;
      for (const one of held.sort((a, b) => b.bytes - a.bytes)) {
        if (total <= options.pendingBytesPerClient) break;
        drop(one.entry, "too-much", one.bytes);
        total -= one.bytes;
      }
    }
  };
  const timer = setInterval(look, options.everyMs ?? 1_000);
  timer.unref();

  return {
    track(_request, response, client) {
      const entry: Watched = {
        response,
        client,
        stalledSince: undefined,
        lastBytes: Number.POSITIVE_INFINITY,
      };
      watched.add(entry);
      response.once("close", () => watched.delete(entry));
    },
    stop() {
      clearInterval(timer);
      watched.clear();
    },
  };
}
