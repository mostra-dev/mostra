/**
 * The quiescence wait (D138): a page is judged once it is still, and still means its last answer
 * from the server is drawn too (MT-08).
 */
import type { Frame } from "playwright-core";
import { describe, expect, it } from "vitest";
import type { NetworkWatch } from "../src/network.ts";
import { settle } from "../src/observe.ts";

/** A frame whose page waits on server work until `clearAt`, its document quiet all along. */
function scripted(clearAt: number): {
  frame: Frame;
  cleared: () => number | undefined;
  lastBusy: () => number | undefined;
} {
  let cleared: number | undefined;
  let lastBusy: number | undefined;
  const frame = {
    async evaluate(fn: unknown): Promise<unknown> {
      // The first evaluation installs the mutation watch; the rest read the page's state.
      if (typeof fn === "function" && fn.length === 0) return undefined;
      const pending = Date.now() < clearAt ? 1 : 0;
      if (pending === 1) lastBusy = Date.now();
      if (pending === 0 && cleared === undefined) cleared = Date.now();
      return { quiet: 60_000, pending };
    },
  } as unknown as Frame;
  return { frame, cleared: () => cleared, lastBusy: () => lastBusy };
}

const network = { inflight: () => 0 } as unknown as NetworkWatch;

describe("settle (D138, MT-08)", () => {
  it("gives the page 200 ms to draw an answer after its server work ends", async () => {
    const page = scripted(Date.now() + 300);
    const settled = await settle(page.frame, network, Date.now() + 10_000);
    const returned = Date.now();
    expect(settled).toBe(true);
    expect(page.cleared()).toBeDefined();
    // 200 ms after the page last showed server work, whatever the clock's or timers' grain.
    expect(returned - (page.lastBusy() as number)).toBeGreaterThanOrEqual(200);
  });

  it("still returns soon for a page that waited on nothing", async () => {
    const page = scripted(0);
    const started = Date.now();
    expect(await settle(page.frame, network, Date.now() + 10_000)).toBe(true);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
