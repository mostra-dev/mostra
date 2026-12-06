/**
 * The operator's event lines (MT-08, AJ-44): each home's events go in their order, and a home with
 * any number of events queued behind one the operator keeps refusing holds back no other home's;
 * the refused one is set aside once the operator is seen taking others.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { OperatorEvent, ServerHandle } from "@mostra/protocol/operator";
import { afterEach, describe, expect, it } from "vitest";
import { openLedger } from "../../src/ledger/index.ts";
import { silentLog } from "../../src/log.ts";
import { SERVER_MIGRATIONS } from "../../src/server/directory.ts";
import { loadOperator } from "../../src/server/operator.ts";
import { closeBeforeRemoval, tempDir } from "../support.ts";

declare global {
  // The fixture module's record of the events it took.
  var __mostraEvents: string[] | undefined;
}

function event(home: string, cursor: number): OperatorEvent {
  return {
    eventId: `${home}:inc:${String(cursor)}`,
    kind: "submission.accepted",
    account: "acct_01JB8Z3QF6S7W3N8D5K2C4V9XA",
    home,
    routeId: "rte_01JB8Z3QF6S7W3N8D5K2C4V9XA",
    label: "label",
    artifactId: "art_01JB8Z3QF6S7W3N8D5K2C4V9XA",
    at: new Date().toISOString(),
    payload: {},
  } as OperatorEvent;
}

describe("the operator's event lines (MT-08, AJ-44)", () => {
  afterEach(() => {
    globalThis.__mostraEvents = undefined;
  });

  it("reads every home's oldest event, however many one home has waiting behind a refused one", async () => {
    const dir = tempDir("operator-events");
    const module = join(dir, "operator.mjs");
    // The operator refuses home X's first event (an ordinary failure, as an intake that is up but
    // won't take it), and takes everything else.
    writeFileSync(
      module,
      'export default () => ({ events: { deliver: async (e) => { if (e.eventId === "hom_x:inc:1") throw new Error("refused"); (globalThis.__mostraEvents ??= []).push(e.eventId); } } });\n',
    );
    const opening = openLedger({
      storeDir: dir,
      fileName: "server.sqlite",
      runtimeVersion: "1.0.0",
      owner: { pid: process.pid, startTime: "boot/1" },
      log: silentLog,
      migrations: SERVER_MIGRATIONS,
      locking: "normal",
    });
    if (!opening.ok) throw new Error("locked");
    const directory = opening.ledger;
    closeBeforeRemoval(() => directory.close());
    let clock = Date.parse("2026-12-06T00:00:00Z");
    const operator = await loadOperator({
      path: module,
      handle: {} as ServerHandle,
      directory,
      log: silentLog,
      now: () => clock,
      dispatchMs: 3_600_000,
    });
    try {
      // Home X: more events than any window of the oldest, its first refused. Home Y: one, after.
      for (let cursor = 1; cursor <= 600; cursor += 1) {
        operator.enqueue({ port: "events", event: event("hom_x", cursor) });
      }
      operator.enqueue({ port: "events", event: event("hom_y", 1) });
      await operator.flush();
      expect(globalThis.__mostraEvents ?? []).toEqual(["hom_y:inc:1"]);
      // X's later events wait behind its first, in order, until it is set aside: the operator is
      // seen taking others, and it refused this one five times.
      for (let tries = 0; tries < 5; tries += 1) {
        clock += 120_000;
        await operator.flush();
      }
      const taken = globalThis.__mostraEvents ?? [];
      expect(taken.slice(0, 3)).toEqual(["hom_y:inc:1", "hom_x:inc:2", "hom_x:inc:3"]);
      expect(taken).toHaveLength(600);
      expect(taken).not.toContain("hom_x:inc:1");
    } finally {
      operator.stop();
    }
  }, 60_000);
});
