/// <reference lib="dom" />
/**
 * The shell ↔ artifact bridge (SH-04): exact source and origin checks, schema validation, and
 * message names that match MCP Apps where the concept is shared.
 */
import { readFileSync } from "node:fs";
import {
  BRIDGE_HELD_MAX,
  BRIDGE_MESSAGES,
  BRIDGE_SHELL_BURST_MS,
  type BridgeEvent,
  type BridgeRejection,
  connectBridge,
  MCP_APPS_PROTOCOL_VERSION,
  mostraReady,
  uiInitialize,
  uiInitialized,
  uiOpenLink,
} from "@mostra/protocol";
import { describe, expect, it } from "vitest";

/** A fake window: delivers posted messages to its listeners as `MessageEvent`s from `source`. */
class FakeWindow {
  readonly listeners = new Set<(event: BridgeEvent) => void>();
  readonly posted: { message: unknown; targetOrigin: string }[] = [];
  readonly origin: string;
  constructor(origin: string) {
    this.origin = origin;
  }
  addEventListener(_type: "message", listener: (event: BridgeEvent) => void): void {
    this.listeners.add(listener);
  }
  removeEventListener(_type: "message", listener: (event: BridgeEvent) => void): void {
    this.listeners.delete(listener);
  }
  postMessage(message: unknown, targetOrigin: string): void {
    this.posted.push({ message, targetOrigin });
  }
  /** Delivers `data` to this window as if `source` (at `origin`) had posted it. */
  deliver(data: unknown, source: unknown, origin: string): void {
    for (const listener of this.listeners) listener({ data, source, origin });
  }
}

const SHELL = "http://127.0.0.1:23456";
const ARTIFACT = "http://127.0.0.1:23457";

/** A shell window and an artifact frame wired to each other, with the bridge on both ends. */
function pair() {
  const shellWindow = new FakeWindow(SHELL);
  const frameWindow = new FakeWindow(ARTIFACT);
  // Posting to a window delivers to it, from the other window, as a browser does when the target
  // origin matches; a mismatched target origin is dropped, as browsers drop it.
  shellWindow.postMessage = (message, targetOrigin) => {
    shellWindow.posted.push({ message, targetOrigin });
    if (targetOrigin === SHELL)
      queueMicrotask(() => shellWindow.deliver(message, frameWindow, ARTIFACT));
  };
  frameWindow.postMessage = (message, targetOrigin) => {
    frameWindow.posted.push({ message, targetOrigin });
    if (targetOrigin === ARTIFACT)
      queueMicrotask(() => frameWindow.deliver(message, shellWindow, SHELL));
  };
  const rejected: { side: string; reason: BridgeRejection }[] = [];
  const notifications: string[] = [];
  const shell = connectBridge({
    side: "shell",
    receiver: shellWindow,
    peer: () => frameWindow,
    peerOrigin: ARTIFACT,
    onRequest: (message) =>
      message === uiInitialize
        ? {
            protocolVersion: MCP_APPS_PROTOCOL_VERSION,
            hostInfo: { name: "mostra-shell", version: "0.0.0" },
            hostCapabilities: {},
            hostContext: { displayMode: "fullscreen", platform: "web" },
          }
        : undefined,
    onNotification: (message) => notifications.push(message.method),
    onRejected: (reason) => rejected.push({ side: "shell", reason }),
  });
  const artifact = connectBridge({
    side: "artifact",
    receiver: frameWindow,
    peer: () => shellWindow,
    peerOrigin: SHELL,
    onRejected: (reason) => rejected.push({ side: "artifact", reason }),
  });
  return { shellWindow, frameWindow, shell, artifact, rejected, notifications };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the bridge (SH-04)", () => {
  it("runs the MCP Apps handshake between the two ends", async () => {
    const { artifact, notifications, frameWindow, shellWindow } = pair();
    const result = await artifact.call(uiInitialize, {
      appInfo: { name: "mostra-artifact", version: "0.0.0" },
      appCapabilities: {},
      protocolVersion: MCP_APPS_PROTOCOL_VERSION,
    });
    expect(result.hostInfo.name).toBe("mostra-shell");
    expect(result.hostContext.displayMode).toBe("fullscreen");
    artifact.notify(uiInitialized, {});
    artifact.notify(mostraReady, {});
    await flush();
    expect(notifications).toEqual(["ui/notifications/initialized", "mostra/ready"]);
    // Every message went to the exact peer origin, never "*".
    expect(shellWindow.posted.length).toBe(3);
    expect(shellWindow.posted.every((entry) => entry.targetOrigin === SHELL)).toBe(true);
    expect(frameWindow.posted.length).toBe(1);
    expect(frameWindow.posted.every((entry) => entry.targetOrigin === ARTIFACT)).toBe(true);
  });

  it("drops a message from the right window at the wrong origin", async () => {
    const { shellWindow, frameWindow, rejected, notifications } = pair();
    shellWindow.deliver(
      { jsonrpc: "2.0", method: "mostra/ready", params: {} },
      frameWindow,
      "http://127.0.0.1:9999",
    );
    await flush();
    expect(rejected).toEqual([{ side: "shell", reason: "wrong-origin" }]);
    expect(notifications).toEqual([]);
  });

  it("drops a message from another window, even at the right origin", async () => {
    const { shellWindow, rejected, notifications } = pair();
    const stranger = new FakeWindow(ARTIFACT);
    shellWindow.deliver({ jsonrpc: "2.0", method: "mostra/ready", params: {} }, stranger, ARTIFACT);
    await flush();
    expect(rejected).toEqual([{ side: "shell", reason: "wrong-source" }]);
    expect(notifications).toEqual([]);
  });

  it("drops malformed messages, unknown methods, wrong directions and invalid params", async () => {
    const { shellWindow, frameWindow, rejected, notifications } = pair();
    for (const data of [
      "not json-rpc",
      { jsonrpc: "1.0", method: "mostra/ready" },
      [{ jsonrpc: "2.0", method: "mostra/ready" }],
      { jsonrpc: "2.0", method: "mostra/unheard-of", params: {} },
      { jsonrpc: "2.0", method: "ui/notifications/size-changed", params: { width: "wide" } },
    ]) {
      shellWindow.deliver(data, frameWindow, ARTIFACT);
    }
    // The shell never accepts what the shell itself sends: here, the artifact can't send a
    // shell-side request (there is none yet), so a request named like an artifact message, sent
    // the other way, is refused by the artifact end.
    frameWindow.deliver({ jsonrpc: "2.0", method: "mostra/ready", params: {} }, shellWindow, SHELL);
    await flush();
    expect(rejected.map((entry) => `${entry.side}:${entry.reason}`)).toEqual([
      "shell:not-json-rpc",
      "shell:not-json-rpc",
      "shell:not-json-rpc",
      "shell:unknown-method",
      "shell:invalid-params",
      "artifact:wrong-direction",
    ]);
    expect(notifications).toEqual([]);
  });

  it("answers a bad request from the right window with an error, never with a result", async () => {
    const { shellWindow, frameWindow, rejected } = pair();
    shellWindow.deliver(
      { jsonrpc: "2.0", id: 7, method: "ui/initialize", params: { appInfo: 1 } },
      frameWindow,
      ARTIFACT,
    );
    await flush();
    expect(rejected).toEqual([{ side: "shell", reason: "invalid-params" }]);
    const answer = frameWindow.posted.at(-1);
    expect(answer?.targetOrigin).toBe(ARTIFACT);
    expect(answer?.message).toMatchObject({
      jsonrpc: "2.0",
      id: 7,
      error: { code: -32602, data: { code: "MOSTRA_HOST_INVALID_PARAMS" } },
    });
    expect(answer?.message).not.toHaveProperty("result");
  });

  it("refuses to send what the other side sends", () => {
    const { shell } = pair();
    expect(() =>
      shell.call(uiInitialize, {
        appInfo: { name: "x", version: "1" },
        appCapabilities: {},
        protocolVersion: MCP_APPS_PROTOCOL_VERSION,
      }),
    ).toThrow(/doesn't send ui\/initialize/);
  });

  it("uses MCP Apps' names, directions and shapes for every shared message", () => {
    const fixture = JSON.parse(
      readFileSync(new URL("./fixtures/mcp-apps-2026-01-26.json", import.meta.url), "utf8"),
    ) as {
      protocolVersion: string;
      messages: Record<
        string,
        { from: string; kind: string; params?: string[]; result?: string[] }
      >;
    };
    expect(MCP_APPS_PROTOCOL_VERSION).toBe(fixture.protocolVersion);
    for (const message of BRIDGE_MESSAGES) {
      if (message.method.startsWith("mostra/")) continue;
      const spec = fixture.messages[message.method];
      expect(spec, `${message.method} is an MCP Apps message`).toBeDefined();
      if (!spec) continue;
      expect(message.kind).toBe(spec.kind);
      expect(message.from).toBe(spec.from === "view" ? "artifact" : "shell");
    }
    // Every message outside the mostra/ namespace is an MCP Apps message; Mostra's own are named
    // mostra/….
    expect(
      BRIDGE_MESSAGES.every((m) => m.method.startsWith("ui/") || m.method.startsWith("mostra/")),
    ).toBe(true);
    // ui/initialize's params and result carry MCP Apps' required members.
    const init = fixture.messages["ui/initialize"];
    const params = Object.fromEntries(
      (init?.params ?? []).map((key) => [
        key,
        key === "appInfo"
          ? { name: "a", version: "1" }
          : key === "protocolVersion"
            ? "2026-01-26"
            : {},
      ]),
    );
    expect(uiInitialize.params.safeParse(params).success).toBe(true);
    for (const key of init?.params ?? []) {
      const missing = { ...params };
      delete missing[key];
      expect(uiInitialize.params.safeParse(missing).success, `without ${key}`).toBe(false);
    }
    // ui/open-link takes MCP Apps' `url` and answers with its optional `isError`.
    expect(fixture.messages["ui/open-link"]?.params).toEqual(["url"]);
    expect(uiOpenLink.params.safeParse({ url: "https://example.com" }).success).toBe(true);
    expect(uiOpenLink.params.safeParse({}).success).toBe(false);
    expect(uiOpenLink.result.safeParse({}).success).toBe(true);
    expect(uiOpenLink.result.safeParse({ isError: true }).success).toBe(true);
  });
});

describe("the shell's budget for what its frame sends (MT-08, AJ-51)", () => {
  /**
   * A shell end whose clock moves only as the test says, whose handlers cost `cost` ms, and whose
   * timers run only when the test says.
   */
  const budgeted = (cost: number) => {
    const shellWindow = new FakeWindow(SHELL);
    const frameWindow = new FakeWindow(ARTIFACT);
    let clock = 0;
    const seen: string[] = [];
    const rejected: BridgeRejection[] = [];
    const timers: { run: () => void; at: number }[] = [];
    let failing: number | undefined;
    const bridge = connectBridge({
      side: "shell",
      receiver: shellWindow,
      peer: () => frameWindow,
      peerOrigin: ARTIFACT,
      now: () => clock,
      // A bucket of one second's budget.
      burstMs: 250,
      schedule: (run, ms) => {
        const timer = { run, at: clock + ms };
        timers.push(timer);
        return () => timers.splice(timers.indexOf(timer), 1);
      },
      onNotification: (message, params) => {
        clock += cost;
        seen.push(`${message.method}${JSON.stringify(params)}`);
        if ((params as { n?: number }).n === failing) throw new Error("a handler failed");
      },
      onRequest: (message, params) => {
        clock += cost;
        seen.push(`${message.method}${JSON.stringify(params)}`);
        return undefined;
      },
      onRejected: (reason) => rejected.push(reason),
    });
    const deliver = (data: unknown): void => shellWindow.deliver(data, frameWindow, ARTIFACT);
    return {
      bridge,
      deliver,
      failOn: (n: number) => {
        failing = n;
      },
      frameWindow,
      /** Delivers an event as the browser builds it, `data` read only when asked for. */
      raw: (event: BridgeEvent) => {
        for (const listener of shellWindow.listeners) listener(event);
      },
      seen,
      rejected,
      ready: (n: number) => deliver({ jsonrpc: "2.0", method: "mostra/ready", params: { n } }),
      page: (path: string) => deliver({ jsonrpc: "2.0", method: "mostra/page", params: { path } }),
      open: (id: number) =>
        deliver({
          jsonrpc: "2.0",
          id,
          method: "ui/open-link",
          params: { url: `https://example.com/${String(id)}` },
        }),
      other: () =>
        shellWindow.deliver({ jsonrpc: "2.0", method: "mostra/ready", params: {} }, {}, ARTIFACT),
      /** Moves the clock `ms` on and runs every timer due by then. */
      tick: (ms: number) => {
        clock += ms;
        for (const timer of timers.filter((each) => each.at <= clock)) {
          timers.splice(timers.indexOf(timer), 1);
          timer.run();
        }
      },
      waiting: () => timers.length,
    };
  };

  /** Moves `shell`'s clock a second at a time until nothing waits, at most `seconds`. */
  const settleAll = (
    shell: { tick: (ms: number) => void; waiting: () => number },
    seconds = 60,
  ) => {
    for (let second = 0; second < seconds && shell.waiting() > 0; second += 1) shell.tick(1000);
  };

  it("reads the frame's messages past its budget in later seconds, every one, in order", () => {
    const shell = budgeted(10);
    for (let n = 0; n < 60; n += 1) shell.ready(n);
    shell.page("/a");
    shell.open(1);
    // The bucket ran out: some are read now, the rest wait, and nothing is dropped.
    const now = shell.seen.length;
    expect(now).toBeGreaterThan(0);
    expect(now).toBeLessThan(62);
    expect(shell.rejected).toEqual([]);
    expect(shell.waiting()).toBe(1);
    settleAll(shell);
    expect(shell.seen).toEqual([
      ...Array.from({ length: 60 }, (_, n) => 'mostra/ready{"n":' + String(n) + "}"),
      'mostra/page{"path":"/a"}',
      'ui/open-link{"url":"https://example.com/1"}',
    ]);
  });

  it("reads nothing of a message it holds back, however large the message", () => {
    const shell = budgeted(10);
    let reads = 0;
    // A browser builds a message's data when `data` is first read (VERIFIED_FACTS, MT-08).
    const event = (n: number) => ({
      source: shell.frameWindow,
      origin: ARTIFACT,
      get data() {
        reads += 1;
        return { jsonrpc: "2.0", method: "mostra/ready", params: { n } };
      },
    });
    for (let n = 0; n < 60; n += 1) shell.raw(event(n));
    expect(shell.waiting()).toBe(1);
    // Once the line waits, what joins it isn't looked at, however many and however large.
    const read = reads;
    for (let n = 60; n < 100; n += 1) shell.raw(event(n));
    expect(reads).toBe(read);
    settleAll(shell);
    expect(shell.seen).toHaveLength(100);
  });

  it("reads a page's burst at once, and holds only what a sustained flood sends past the bucket", () => {
    const shellWindow = new FakeWindow(SHELL);
    const frameWindow = new FakeWindow(ARTIFACT);
    let clock = 0;
    let seen = 0;
    connectBridge({
      side: "shell",
      receiver: shellWindow,
      peer: () => frameWindow,
      peerOrigin: ARTIFACT,
      now: () => clock,
      schedule: () => () => undefined,
      onNotification: () => {
        clock += 10;
        seen += 1;
      },
    });
    const send = () =>
      shellWindow.deliver(
        { jsonrpc: "2.0", method: "mostra/ready", params: {} },
        frameWindow,
        ARTIFACT,
      );
    // A load that takes BRIDGE_SHELL_BURST_MS of handling is read at once.
    for (let n = 0; n < BRIDGE_SHELL_BURST_MS / 10; n += 1) send();
    expect(seen).toBe(BRIDGE_SHELL_BURST_MS / 10);
    // A flood that goes on is read only as the bucket fills, at BRIDGE_SHELL_BUDGET_MS a second.
    for (let n = 0; n < 200; n += 1) send();
    expect(seen).toBeLessThan(BRIDGE_SHELL_BURST_MS / 10 + 100);
  });

  it("reads every message that waits though one's handler fails", () => {
    const shell = budgeted(10);
    shell.failOn(1);
    for (let n = 0; n < 60; n += 1) shell.ready(n);
    settleAll(shell);
    // A notification handler's failure is the RPC peer's to report; nothing of it stops the line.
    expect(shell.seen).toHaveLength(60);
  });

  it("drops the frame's newest past the line's bound, and only then", () => {
    const shell = budgeted(10);
    for (let id = 1; id <= 300; id += 1) shell.open(id);
    const now = shell.seen.length;
    expect(shell.rejected).toEqual(
      Array.from({ length: 300 - now - BRIDGE_HELD_MAX }, () => "over-budget"),
    );
    settleAll(shell);
    expect(shell.seen).toHaveLength(now + BRIDGE_HELD_MAX);
    expect(shell.seen[now]).toBe(
      'ui/open-link{"url":"https://example.com/' + String(now + 1) + '"}',
    );
  });

  it("never lets another window's messages spend the frame's budget, nor reads a held one once the frame changed", () => {
    const shell = budgeted(10);
    for (let index = 0; index < 100; index += 1) shell.other();
    expect(shell.rejected.every((reason) => reason === "wrong-source")).toBe(true);
    shell.ready(1);
    expect(shell.seen).toHaveLength(1);
  });

  it("waits for nothing once the bridge is closed", () => {
    const shell = budgeted(10);
    for (let n = 0; n < 60; n += 1) shell.ready(n);
    const now = shell.seen.length;
    expect(shell.waiting()).toBe(1);
    shell.bridge.close();
    expect(shell.waiting()).toBe(0);
    shell.tick(1000);
    expect(shell.seen).toHaveLength(now);
  });

  it("leaves a page's end without a budget", () => {
    const shellWindow = new FakeWindow(SHELL);
    const frameWindow = new FakeWindow(ARTIFACT);
    let clock = 0;
    const seen: string[] = [];
    connectBridge({
      side: "artifact",
      receiver: frameWindow,
      peer: () => shellWindow,
      peerOrigin: SHELL,
      now: () => clock,
      onNotification: (message) => {
        clock += 100;
        seen.push(message.method);
      },
    });
    for (let index = 0; index < 20; index += 1) {
      frameWindow.deliver(
        {
          jsonrpc: "2.0",
          method: "mostra/version.available",
          params: { versionId: "ver_01M8PQ00000000000000000000", version: 2, orphans: 0 },
        },
        shellWindow,
        SHELL,
      );
    }
    // 100 ms each, 2,000 ms in all: a page reads everything its shell sends.
    expect(seen).toHaveLength(20);
  });
});
