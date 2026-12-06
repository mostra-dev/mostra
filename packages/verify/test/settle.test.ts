/**
 * The quiescence wait (D138): a page is judged once it is still, and still means its last answer
 * from the server is drawn too (MT-08). What holds a page, as the smoke test reports it (MT-09, an
 * operator's request; the review of #357): the page's own requests only, never Mostra's protocol or
 * the shell's; a path on the page's own origin, another origin by its host; never a query. And how
 * a wait ended: still, gone, cut short by the caller's deadline, or held at its own limit.
 */
import { EventEmitter } from "node:events";
import type { Frame, Page, Request } from "playwright-core";
import { describe, expect, it } from "vitest";
import { type NetworkWatch, watchNetwork } from "../src/network.ts";
import { describeHold, settle, settleFor } from "../src/observe.ts";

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

/** A frame at `url`, whose `evaluate` answers what `state` says now. */
const fakeFrame = (
  url: string,
  state: () => { quiet: number; pending: number } | Error = () => ({ quiet: 1000, pending: 0 }),
): Frame =>
  ({
    url: () => url,
    evaluate: async (fn: unknown) => {
      const now = state();
      if (now instanceof Error) throw now;
      // The first call installs the observer and answers nothing; later ones read the state.
      return String(fn).includes("MutationObserver") ? undefined : now;
    },
  }) as unknown as Frame;

/** A request of `frame` for `url`. */
const request = (frame: Frame, url: string): Request =>
  ({
    url: () => url,
    method: () => "GET",
    resourceType: () => "fetch",
    frame: () => frame,
  }) as unknown as Request;

const ORIGIN = "http://127.0.0.1:23456";

describe("what held a page that never settled (the review of #357)", () => {
  it("names the page's own requests by path, another origin by its host, and never a query", () => {
    const page = new EventEmitter();
    const artifact = fakeFrame(`${ORIGIN}/`);
    const shell = fakeFrame("http://127.0.0.1:20001/a/art_1");
    const network = watchNetwork(page as unknown as Page, () => artifact, "1280x800");
    page.emit("request", request(artifact, `${ORIGIN}/slow?token=secret`));
    page.emit("request", request(artifact, "https://hooks.example.com/services/T0/B0/secret"));
    // Mostra's own protocol and the shell's requests aren't the page's to end.
    page.emit("request", request(artifact, `${ORIGIN}/_mostra/v/2026-10-15/call/wait`));
    page.emit("request", request(shell, "http://127.0.0.1:20001/a/art_1/_mostra/ticket"));
    page.emit("request", request(artifact, `${ORIGIN}/slow?token=other`));

    const paths = network.inflightPaths();
    expect(paths).toEqual(["/slow", "hooks.example.com"]);
    const told = describeHold({ changing: false, requests: paths, pending: 0 });
    expect(told).toBe("requests stayed open (/slow, hooks.example.com)");
    expect(told).not.toContain("secret");
    expect(told).not.toContain("token");
  });

  it("tells a page that kept changing", () => {
    expect(describeHold({ changing: true, requests: [], pending: 0 })).toBe(
      "the page kept changing",
    );
  });
});

describe("how a wait for the page ended (the review of #357, findings 1 and 9)", () => {
  const quietNetwork = () =>
    watchNetwork(new EventEmitter() as unknown as Page, () => undefined, "1280x800");

  it("is still when the page is", async () => {
    const settled = await settleFor(fakeFrame(ORIGIN), quietNetwork(), Date.now() + 5000, 300);
    expect(settled.state).toBe("still");
  });

  it("is held, with what held it, when the wait reaches its own limit", async () => {
    const busy = fakeFrame(ORIGIN, () => ({ quiet: 10, pending: 0 }));
    const settled = await settleFor(busy, quietNetwork(), Date.now() + 5000, 300);
    expect(settled).toEqual({ state: "held", hold: { changing: true, requests: [], pending: 0 } });
  });

  it("is cut, saying nothing of the page, when the caller's deadline comes first", async () => {
    const busy = fakeFrame(ORIGIN, () => ({ quiet: 10, pending: 0 }));
    const settled = await settleFor(busy, quietNetwork(), Date.now() + 150, 2000);
    expect(settled.state).toBe("cut");
  });

  it("is gone when the frame went away, never still", async () => {
    const gone = fakeFrame(ORIGIN, () => new Error("Execution context was destroyed"));
    const settled = await settleFor(gone, quietNetwork(), Date.now() + 5000, 300);
    expect(settled.state).toBe("gone");
  });
});
