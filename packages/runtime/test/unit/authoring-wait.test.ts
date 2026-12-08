/**
 * A chat app's request waiting for a machine the operator is starting, after the review of #361
 * (MT-09, an operator's request): a fake home whose links the test changes, and a fake operator.
 * The real server's suite is `test/integration/authoring-wait.test.ts`.
 */
import { AuthoringPrepareAnswer, type AuthoringPrepareQuery } from "@mostra/protocol/operator";
import { describe, expect, it } from "vitest";
import type { Log } from "../../src/log.ts";
import { type AuthoringWait, authoringCaller, awaitable } from "../../src/server/authoring.ts";
import type { AuthoringLink, HostedHome } from "../../src/server/hosted.ts";

const quiet: Log = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
} as never;

/** A home whose links the test sets, which answers every relayed call with the session it reached. */
function fakeHome(links: AuthoringLink[]) {
  const listeners = new Set<() => void>();
  const dirs = new Map<string, string>();
  const home = {
    id: "hom_test",
    authoringLinks: () => links,
    authoringDir: (dir: string) => dirs.get(dir),
    noteAuthoringDir: (dir: string, linkId: string) => dirs.set(dir, linkId),
    routeOwner: () => undefined,
    onLinksChanged(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    linkListeners: () => listeners.size,
    protocol: {
      callSession: async (session: number) => ({ session }),
    },
  } as unknown as HostedHome;
  return {
    home,
    pin: (dir: string, linkId: string) => dirs.set(dir, linkId),
    /** A machine connects: its link gets a session, and the home's listeners hear it. */
    connect(link: AuthoringLink) {
      const index = links.findIndex((one) => one.linkId === link.linkId);
      if (index >= 0) links.splice(index, 1, link);
      else links.push(link);
      for (const listener of [...listeners]) listener();
    },
    listeners: () => listeners.size,
  };
}

function operator(answer: AuthoringPrepareAnswer | undefined) {
  const asked: AuthoringPrepareQuery[] = [];
  return {
    asked,
    prepare: async (query: AuthoringPrepareQuery) => {
      asked.push(query);
      return answer;
    },
  };
}

const wait = (
  prepare: AuthoringWait["prepare"],
  waitMs: number,
  signal?: AbortSignal,
): AuthoringWait => ({
  account: "acct_test",
  prepare,
  waitMs,
  log: quiet,
  ...(signal ? { signal } : {}),
});

const link = (linkId: string, mode: AuthoringLink["mode"], session?: number): AuthoringLink =>
  ({
    linkId,
    isDefault: false,
    mode,
    session,
    linkedAt: "2026-12-06T00:00:00.000Z",
  }) as AuthoringLink;

const code = async (promise: Promise<unknown>): Promise<string | undefined> =>
  promise.then(
    () => undefined,
    (error: { diagnostic?: { code: string } }) => error.diagnostic?.code,
  );

describe("waiting for a machine, after the review of #361 (MT-09)", () => {
  it("never asks the operator about a page whose machine won't come back (finding 1)", async () => {
    const { home, pin } = fakeHome([link("lnk_off", "off")]);
    pin("/pages/gone", "lnk_gone");
    pin("/pages/off", "lnk_off");
    const asked = operator({ readyWithinMs: 5_000 });
    const caller = authoringCaller(home, wait(asked.prepare, 5_000));
    const started = Date.now();
    expect(await code(caller.call("workspace/read", { dir: "/pages/gone" }, 1_000))).toBe(
      "MOSTRA_REMOTE_NO_INSTANCE",
    );
    expect(await code(caller.call("workspace/read", { dir: "/pages/off" }, 1_000))).toBe(
      "MOSTRA_REMOTE_NO_INSTANCE",
    );
    expect(asked.asked).toHaveLength(0);
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(awaitable([link("lnk_away", "browser")], "lnk_away")).toBe(true);
    expect(awaitable([link("lnk_away", "browser")], undefined)).toBe(true);
    expect(awaitable([link("lnk_off", "off")], "lnk_off")).toBe(false);
    expect(awaitable([], "lnk_gone")).toBe(false);
  });

  it("asks once and waits once for all of one request's calls (finding 2)", async () => {
    const { home } = fakeHome([]);
    const asked = operator({ readyWithinMs: 400 });
    const caller = authoringCaller(home, wait(asked.prepare, 30_000));
    const started = Date.now();
    // A write reads files before it applies them, each read's refusal caught.
    for (let call = 0; call < 4; call += 1) {
      expect(await code(caller.call("workspace/read", {}, 1_000))).toBe(
        "MOSTRA_REMOTE_AUTHORING_BUSY",
      );
    }
    expect(asked.asked).toHaveLength(1);
    expect(Date.now() - started).toBeLessThan(1_200);

    // A busy operator is asked once for the request too, though nothing of it is shared.
    const refusing = operator({ busy: { retryAfterMs: 20_000 } });
    const another = authoringCaller(home, wait(refusing.prepare, 30_000));
    for (let call = 0; call < 3; call += 1) {
      expect(await code(another.call("workspace/read", {}, 1_000))).toBe(
        "MOSTRA_REMOTE_AUTHORING_BUSY",
      );
    }
    expect(refusing.asked).toHaveLength(1);
  });

  it("takes an operator's estimate past 30 s, and waits no longer than the server allows (finding 4)", () => {
    expect(AuthoringPrepareAnswer.safeParse({ readyWithinMs: 45_000 }).success).toBe(true);
    expect(AuthoringPrepareAnswer.safeParse({ readyWithinMs: 600_000 }).success).toBe(true);
    expect(AuthoringPrepareAnswer.safeParse({ readyWithinMs: 600_001 }).success).toBe(false);
    expect(AuthoringPrepareAnswer.safeParse({ readyWithinMs: 0 }).success).toBe(false);
  });

  it("keeps one start for every request while its wait lasts, whoever leaves (finding 3)", async () => {
    const { home, connect, listeners } = fakeHome([]);
    const asked = operator({ readyWithinMs: 5_000 });
    const leaving = new AbortController();
    const first = authoringCaller(home, wait(asked.prepare, 30_000, leaving.signal));
    const second = authoringCaller(home, wait(asked.prepare, 30_000));
    const firstCall = code(first.call("artifact/create", {}, 1_000));
    const secondCall = second.call("artifact/create", {}, 1_000);
    await new Promise((resolve) => setTimeout(resolve, 100));
    leaving.abort();
    expect(await firstCall).toBe("MOSTRA_REMOTE_NO_INSTANCE");
    // A request that comes after the first one left joins the same start.
    const third = authoringCaller(home, wait(asked.prepare, 30_000));
    const thirdCall = third.call("artifact/create", {}, 1_000);
    await new Promise((resolve) => setTimeout(resolve, 100));
    connect(link("lnk_cell", "browser", 7));
    expect(await secondCall).toEqual({ session: 7 });
    expect(await thirdCall).toEqual({ session: 7 });
    expect(asked.asked).toHaveLength(1);
    expect(listeners()).toBe(0);
  });

  it("waits from the operator's answer, never longer for a request that joined it late", async () => {
    const { home } = fakeHome([]);
    const asked = operator({ readyWithinMs: 600 });
    const early = authoringCaller(home, wait(asked.prepare, 30_000));
    const started = Date.now();
    const earlyCall = code(early.call("artifact/create", {}, 1_000));
    await new Promise((resolve) => setTimeout(resolve, 400));
    const late = authoringCaller(home, wait(asked.prepare, 30_000));
    expect(await code(late.call("artifact/create", {}, 1_000))).toBe(
      "MOSTRA_REMOTE_AUTHORING_BUSY",
    );
    expect(await earlyCall).toBe("MOSTRA_REMOTE_AUTHORING_BUSY");
    expect(Date.now() - started).toBeLessThan(1_100);
    expect(asked.asked).toHaveLength(1);
  });
});
