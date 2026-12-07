/**
 * The capture queue (WP-20, D183 item 4; WP-20's review, finding 3): crops are taken a page at a
 * time, so crops an away owner keeps waiting never hold back the others, and a submit's wait asks
 * about its own threads, whatever else is pending.
 */
import { describe, expect, it } from "vitest";
import { silentLog } from "../../src/log.ts";
import { type Blobs, type CaptureJob, checkPng, createCropper } from "../../src/review/index.ts";
import { tinyPng } from "../png.ts";

/** A queue of pending crops in memory, read as the ledger reads them: by thread ID. */
function queue(count: number, away: (index: number) => boolean) {
  const pending = new Map<string, CaptureJob & { readonly away: boolean }>();
  for (let index = 0; index < count; index += 1) {
    const threadId = `thr_${String(index).padStart(5, "0")}`;
    pending.set(threadId, {
      threadId,
      artifactId: away(index) ? "art_away" : `art_${index}`,
      versionId: "ver_x",
      viewId: "vw_x",
      viewerId: "vwr_x",
      anchor: {},
      away: away(index),
    });
  }
  const read = (which?: { after?: string; ids?: readonly string[] }): CaptureJob[] => {
    const ids = which?.ids;
    if (ids !== undefined) return ids.flatMap((id) => pending.get(id) ?? []);
    return [...pending.values()]
      .filter((job) => job.threadId > (which?.after ?? ""))
      .sort((a, b) => (a.threadId < b.threadId ? -1 : 1))
      .slice(0, 100);
  };
  return { pending, read };
}

const blobs: Blobs = {
  dir: "/nowhere",
  put: async () => "a".repeat(64),
  path: (sha) => `/nowhere/${sha}.png`,
  read: async () => undefined,
  remove: async () => undefined,
};

describe("the capture queue (finding 3)", () => {
  it("captures every crop past a hundred an away owner keeps waiting, and a submit waits for its own", async () => {
    const { pending, read } = queue(150, (index) => index < 120);
    const captured: string[] = [];
    const cropper = createCropper({
      log: silentLog,
      blobs,
      pending: read,
      away: (job) => job.artifactId === "art_away",
      capture: async (job) => {
        captured.push(job.threadId);
        return { png: tinyPng(1, 1), width: 1, height: 1, source: "host" };
      },
      record: (threadId) => {
        pending.delete(threadId);
      },
      pauseMs: 1,
    });
    const last = "thr_00149";
    const waited = Date.now();
    await cropper.settled([last], 10_000);
    expect(pending.has(last)).toBe(false);
    expect(Date.now() - waited).toBeLessThan(5_000);
    // Every crop whose owner is here is taken; the away owner's wait.
    for (let tries = 0; tries < 100 && captured.length < 30; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(new Set(captured).size).toBe(30);
    expect(captured.every((id) => id >= "thr_00120")).toBe(true);
    expect(pending.size).toBe(120);
    await cropper.stop();
  });
});

describe("what a crop may be (MT-08, AJ-37)", () => {
  it("takes only a PNG whose layout holds, of the size its answer gave", () => {
    expect(checkPng(tinyPng(3, 2))).toEqual({ width: 3, height: 2 });
    // The reference hosts' crop (its IDAT's CRC is off, as some encoders leave it) is taken.
    const reference = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAEElEQVR4nGNQ2f+fgYGBAQAJ7AJ7ZbB2WAAAAABJRU5ErkJggg==",
      "base64",
    );
    expect(checkPng(reference)).toEqual({ width: 2, height: 1 });
    const png = tinyPng(3, 2);
    const random = Buffer.concat([png.subarray(0, 8), Buffer.alloc(4096, 0x41)]);
    const trailing = Buffer.concat([png, Buffer.from("more bytes")]);
    const noHeader = Buffer.concat([png.subarray(0, 8), png.subarray(33)]);
    const noEnd = png.subarray(0, png.length - 12);
    for (const bad of [
      Buffer.from("not a png"),
      random,
      trailing,
      noHeader,
      noEnd,
      png.subarray(0, 40),
    ]) {
      expect(() => checkPng(bad)).toThrow();
    }
  });

  it("fails a crop past its bytes, of another size than it said, or with no room left for it", async () => {
    const outcomes = new Map<string, string>();
    const run = async (
      answer: { png: Buffer; width: number; height: number },
      extra: { maxBytes?: number; room?: () => boolean } = {},
    ) => {
      const { pending, read } = queue(1, () => false);
      const cropper = createCropper({
        log: silentLog,
        blobs,
        pending: read,
        capture: async () => ({ ...answer, source: "default" }),
        record: (threadId, outcome) => {
          outcomes.set(threadId, outcome.kind);
          pending.delete(threadId);
        },
        pauseMs: 1,
        ...extra,
      });
      await cropper.settled(["thr_00000"], 10_000);
      await cropper.stop();
      return outcomes.get("thr_00000");
    };
    expect(await run({ png: tinyPng(4, 4), width: 4, height: 4 })).toBe("captured");
    expect(await run({ png: tinyPng(4, 4), width: 4, height: 4 }, { maxBytes: 10 })).toBe("failed");
    expect(await run({ png: tinyPng(4, 4), width: 9, height: 4 })).toBe("failed");
    expect(await run({ png: tinyPng(4, 4), width: 4, height: 4 }, { room: () => false })).toBe(
      "failed",
    );
  });
});
