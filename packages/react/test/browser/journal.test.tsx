/**
 * The journal a live page starts with at once (MT-09, #222), in a real Chromium with a real
 * IndexedDB: edits are kept in memory while the browser's store opens; past its bound the page
 * says so; when the store opens, everything kept meanwhile moves into it, in order with every write
 * before and after, and the store keeps it from then on.
 */

import type { ViewContext } from "@mostra/protocol";
import { MutationId } from "@mostra/protocol";
import { describe, expect, it, vi } from "vitest";
import {
  DeferredJournal,
  IndexedDbJournal,
  type MutationEntry,
  type PendingEntry,
} from "../../src/runtime/journal.ts";
import { Store } from "../../src/runtime/store.ts";
import { FakeGateway } from "../fake-gateway.ts";

const pending = (id: string, value: string, tab = "tab-a"): PendingEntry => ({
  kind: "pending",
  viewerId: "vwr_1",
  tab,
  viewId: "vw_1",
  scope: "viewer",
  op: { id, value },
  base: 1,
  at: Date.now(),
});

const mutation = (id: string, value: string, seq: number): MutationEntry => ({
  kind: "mutation",
  viewerId: "vwr_1",
  tab: "tab-a",
  viewId: "vw_1",
  scope: "viewer",
  mutationId: MutationId.create(),
  baseRevision: 1,
  ops: [{ id, value }],
  seq,
});

describe("a page whose browser store opens late or never (MT-09, #222)", () => {
  it("keeps edits in memory while the store never opens, and says so past its bound", async () => {
    const journal = new DeferredJournal(new Promise(() => undefined), 50);
    expect(journal.place()).toBe("opening");
    expect(journal.durable).toBe(false);
    const heard: string[] = [];
    journal.onPlace(() => heard.push(journal.place()));
    // Nothing waits for the store: a write and a read answer at once.
    await journal.putPending(pending("name", "Ada"));
    expect((await journal.load("vwr_1")).pending.map((entry) => entry.op.value)).toEqual(["Ada"]);
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(journal.place()).toBe("memory");
    expect(heard).toEqual(["memory"]);
  });

  it("moves what it kept into the store once it opens, in order, and keeps it there", async () => {
    const name = `mostra-test-${Math.random()}`;
    let open: (journal: IndexedDbJournal | undefined) => void = () => undefined;
    const journal = new DeferredJournal(
      new Promise((resolve) => {
        open = resolve;
      }),
      10_000,
    );
    const first = mutation("name", "Ada", 1);
    await journal.putPending(pending("note", "first draft"));
    await journal.promote(first, []);
    // The store opens, and takes a while to take over what memory kept: a write made meanwhile
    // queues behind it rather than landing in memory after memory was copied.
    const durable = (await IndexedDbJournal.open(name)) as IndexedDbJournal;
    const takeOver = durable.takeOver.bind(durable);
    durable.takeOver = async (entries) => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return takeOver(entries);
    };
    open(durable);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const after = journal.putPending(pending("note", "second draft"));
    expect(await journal.durableLater).toBe(true);
    await after;
    expect(journal.place()).toBe("device");
    expect(journal.durable).toBe(true);
    await journal.remove(first.mutationId);
    // What the store holds, read by a page that opens it afresh (a reload).
    const reopened = (await IndexedDbJournal.open(name)) as IndexedDbJournal;
    const kept = await reopened.load("vwr_1");
    expect(kept.pending.map((entry) => entry.op.value)).toEqual(["second draft"]);
    expect(kept.mutations).toEqual([]);
  });

  it("stays in memory, and says so at once, where the store can't be used", async () => {
    const journal = new DeferredJournal(Promise.resolve(undefined), 10_000);
    expect(await journal.durableLater).toBe(false);
    expect(journal.place()).toBe("memory");
  });
});

describe("a store whose journal opens after the page started (MT-09, #222)", () => {
  it("replays what a closed tab left in the browser's store once the store opens", async () => {
    const name = `mostra-test-${Math.random()}`;
    // A tab closed with an unsent edit in the browser's store, as one does offline.
    const earlier = (await IndexedDbJournal.open(name)) as IndexedDbJournal;
    await earlier.putPending({
      ...pending("note", "written before the tab closed", "closed-tab"),
      viewerId: "vwr_01J00000000000000000000000",
    });
    let open: (journal: IndexedDbJournal | undefined) => void = () => undefined;
    const journal = new DeferredJournal(
      new Promise((resolve) => {
        open = resolve;
      }),
      10_000,
    );
    const gateway = new FakeGateway();
    const view: ViewContext = {
      artifactId: "art_01J00000000000000000000000",
      viewId: "vw_01J00000000000000000000000",
      version: { id: "ver_00000000000000000000000000", number: 1 },
      latest: { id: "ver_00000000000000000000000000", number: 1 },
      policy: { policy: "once", scope: "per-viewer" },
      submitChannels: ["shell", "artifact"],
      controls: ["submit"],
      target: "live",
    };
    const store = new Store({
      mode: "live",
      transport: gateway.transport(),
      journal,
      view,
      tab: "this-tab",
      goneTabs: async (tabs) => new Set(tabs),
    });
    try {
      store.start();
      await store.whenReady();
      // The page runs on memory: nothing of the closed tab yet.
      expect(store.journalPlace()).toBe("opening");
      expect(gateway.docs.viewer.fields.get("note")).toBeUndefined();
      open(await IndexedDbJournal.open(name));
      await vi.waitFor(() =>
        expect(gateway.docs.viewer.fields.get("note")?.value).toBe("written before the tab closed"),
      );
      expect(store.journalPlace()).toBe("device");
    } finally {
      store.stop();
    }
  });
});

describe("a store's recovery when its journal opens before its first snapshot (the review of #341)", () => {
  it("adopts what a closed tab left once, though the open and the snapshot race, without Web Locks", async () => {
    const name = `mostra-test-${Math.random()}`;
    const viewerId = "vwr_01J00000000000000000000000";
    const viewId = "vw_01J00000000000000000000000";
    const earlier = (await IndexedDbJournal.open(name)) as IndexedDbJournal;
    // Two closed tabs each left an unsent edit of one field, and one a mutation it had sent.
    await earlier.putPending({ ...pending("note", "older", "closed-a"), viewerId, viewId, at: 1 });
    await earlier.putPending({ ...pending("note", "newer", "closed-b"), viewerId, viewId, at: 2 });
    await earlier.promote(
      { ...mutation("other", "sent once", 1), tab: "closed-a", viewerId, viewId },
      [],
    );
    // The browser's store opens at once, as it does on a normal load: before the first snapshot.
    const journal = new DeferredJournal(IndexedDbJournal.open(name), 10_000);
    const gateway = new FakeGateway();
    const view: ViewContext = {
      artifactId: "art_01J00000000000000000000000",
      viewId,
      version: { id: "ver_00000000000000000000000000", number: 1 },
      latest: { id: "ver_00000000000000000000000000", number: 1 },
      policy: { policy: "once", scope: "per-viewer" },
      submitChannels: ["shell", "artifact"],
      controls: ["submit"],
      target: "live",
    };
    await journal.durableLater;
    const store = new Store({
      mode: "live",
      transport: gateway.transport(),
      journal,
      view,
      tab: "this-tab",
      goneTabs: async (tabs) => new Set(tabs),
    });
    try {
      store.start();
      await store.whenReady();
      const sent = (value: string): number =>
        gateway.received.filter((request) => request.ops.some((op) => op.value === value)).length;
      // The older edit goes first as a mutation of its own, the newer one after it (and meets it
      // as a conflict, as two tabs' edits of one field do); each is sent, then nothing more.
      await vi.waitFor(() => expect(sent("newer")).toBeGreaterThan(0));
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      expect(sent("sent once")).toBe(1);
      expect(sent("older")).toBe(1);
      expect(sent("newer")).toBe(1);
      expect(new Set(gateway.received.map((request) => request.mutationId)).size).toBe(
        gateway.received.length,
      );
    } finally {
      store.stop();
    }
  });
});
