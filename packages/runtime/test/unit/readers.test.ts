/**
 * The watch on readers who don't read (MT-08, AJ-60): an answer whose unsent bytes stop draining
 * loses its connection after `slowReaderMs`, a reader that reads (however slowly) never does, and
 * one address's unread answers hold at most `pendingBytesPerClient`, its largest dropped first.
 */
import { EventEmitter } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { watchReaders } from "../../src/server/readers.ts";

/** An answer whose socket holds `bytes` unsent; `destroyed` once the watch drops it. */
function answer(bytes: number) {
  const socket = { writableLength: bytes, destroyed: false, destroy: vi.fn() };
  socket.destroy.mockImplementation(() => {
    socket.destroyed = true;
  });
  const response = Object.assign(new EventEmitter(), { writableLength: 0, socket });
  return { response: response as unknown as ServerResponse, socket };
}

const log = { info: () => undefined, warn: () => undefined, error: () => undefined } as never;

describe("readers who don't read (MT-08, AJ-60)", () => {
  it("drops an answer whose bytes stopped draining, after the bound, and never one being read", () => {
    vi.useFakeTimers();
    try {
      const readers = watchReaders({ slowReaderMs: 3_000, pendingBytesPerClient: 1e9, log });
      const stuck = answer(500_000);
      const reading = answer(500_000);
      readers.track({} as IncomingMessage, stuck.response, "a");
      readers.track({} as IncomingMessage, reading.response, "b");
      for (let second = 0; second < 6; second += 1) {
        reading.socket.writableLength -= 50_000;
        vi.advanceTimersByTime(1_000);
      }
      expect(stuck.socket.destroy).toHaveBeenCalled();
      expect(reading.socket.destroy).not.toHaveBeenCalled();
      readers.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("holds one address's unread answers to its bound, dropping the largest first", () => {
    vi.useFakeTimers();
    try {
      const readers = watchReaders({ slowReaderMs: 60_000, pendingBytesPerClient: 1_000, log });
      const small = answer(400);
      const large = answer(900);
      const elsewhere = answer(900);
      readers.track({} as IncomingMessage, small.response, "a");
      readers.track({} as IncomingMessage, large.response, "a");
      readers.track({} as IncomingMessage, elsewhere.response, "b");
      vi.advanceTimersByTime(1_000);
      expect(large.socket.destroy).toHaveBeenCalled();
      expect(small.socket.destroy).not.toHaveBeenCalled();
      expect(elsewhere.socket.destroy).not.toHaveBeenCalled();
      readers.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});
