/**
 * A chat app's authoring that finds no machine waits for one the server's operator is starting
 * (MT-09, an operator's request; extending MC-04's row). A real `mostra-runtime server` with the
 * fixture operator module answering `authoring.prepare`, a machine an operator's key links
 * (`browser`), a person's machine linked by the device grant (`full`), and an MCP client through
 * `/mcp`, in steps that build on each other:
 *
 * - no answer, or a refused one, keeps today's `MOSTRA_REMOTE_NO_INSTANCE`;
 * - a busy operator refuses at once with `MOSTRA_REMOTE_AUTHORING_BUSY` and its wait;
 * - a machine said to be starting that never comes refuses with the same code after the wait;
 * - a request its client gives up on stops waiting, and leaves no listener;
 * - five requests at once ask the operator once, and all are built once the machine connects;
 * - a page whose machine is away waits for that machine, asked with its link;
 * - the person's chosen `full` machine, connecting meanwhile, takes a new page;
 * - `relay.authoringWaitMs` caps the wait, 0 answers busy at once, and waiting requests count
 *   against the account's bound on open requests.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GatewayHome, ok } from "../gateway-home.ts";
import { mcpAccessToken } from "../oauth-support.ts";
import { control } from "../operator-support.ts";
import {
  freePort,
  loopbackFetch,
  ownerEnv,
  ownerSignIn,
  type RunningServer,
  startServer,
  stopServer,
  testConfig,
} from "../server-support.ts";
import { tempDir } from "../support.ts";

const OPERATOR = fileURLToPath(new URL("../fixtures/operator.mjs", import.meta.url));

interface Answer {
  readonly text: string;
  readonly isError: boolean;
  /** The refusal's diagnostic, for an error. */
  readonly error?: { code: string; message: string; retryAfterMs?: number };
}

/** A tool's result, its refusal read. */
async function call(client: Client, name: string, args: Record<string, unknown>): Promise<Answer> {
  const result = await client.callTool({ name, arguments: args }, { timeout: 240_000 });
  const content = result.content as { type: string; text?: string }[];
  const text = content.find((part) => part.type === "text")?.text ?? "";
  const isError = result.isError === true;
  let error: Answer["error"];
  if (isError) {
    try {
      error = (JSON.parse(text) as { error?: Answer["error"] }).error;
    } catch {
      error = undefined;
    }
  }
  return { text, isError, ...(error ? { error } : {}) };
}

const timed = async <T>(work: () => Promise<T>): Promise<{ value: T; ms: number }> => {
  const started = Date.now();
  const value = await work();
  return { value, ms: Date.now() - started };
};

const until = async (condition: () => boolean, ms: number): Promise<boolean> => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (condition()) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return condition();
};

// One scenario in steps, each building on the one before: run the describe whole.
describe("a chat app's request waits for a machine the operator is starting (MT-09)", () => {
  let port: number;
  let server: RunningServer;
  let operator: ReturnType<typeof control>;
  let client: Client;
  let cell: GatewayHome;
  let laptop: GatewayHome;
  let laptopWorkspace: string;
  const data = tempDir("wait-data");
  const machineKey = "op-key-owner-host-3a5b7d9f2b8d4f6a0c1e";
  let cellDir = "";

  const start = async (extra: Record<string, unknown> = {}): Promise<void> => {
    const controlPort = await freePort();
    server = await startServer({
      data,
      port,
      config: testConfig(port, { operator: OPERATOR, ...extra }),
      env: {
        MOSTRA_TEST_OPERATOR_PORT: String(controlPort),
        // The port exists from the start; its answers change through the control server.
        MOSTRA_TEST_OPERATOR_STATE: JSON.stringify({
          authoring: null,
          credentials: {
            [machineKey]: { account: "op:ada", scope: ["mostra"], subject: "owner-host" },
          },
        }),
      },
    });
    expect(server.status.status, server.stderr()).toBe("started");
    operator = control(controlPort);
  };

  const connect = async (): Promise<Client> => {
    const made = new Client({ name: "chat-app", version: "1.0.0" });
    await made.connect(
      new StreamableHTTPClientTransport(new URL(`http://api.localhost:${port}/mcp`), {
        requestInit: {
          headers: { Authorization: `Bearer ${await mcpAccessToken(port, "Ada")}` },
        },
        fetch: loopbackFetch,
      }),
    );
    return made;
  };

  /** The server's own log: every event, its informational ones too (they aren't on stderr). */
  const serverLog = (): string => {
    const dir = join(data, "logs");
    return readdirSync(dir)
      .sort()
      .map((name) => readFileSync(join(dir, name), "utf8"))
      .join("");
  };

  const prepares = async (): Promise<{ reason: string; linkId?: string; method: string }[]> =>
    (await operator.calls("authoring.prepare")).map(
      (entry) => entry.payload as { reason: string; linkId?: string; method: string },
    );

  beforeAll(async () => {
    port = await freePort();
    await start();
    client = await connect();
    laptopWorkspace = tempDir("wait-laptop-workspace");
    laptop = new GatewayHome();
    cell = new GatewayHome();
  }, 120_000);

  afterAll(async () => {
    await client?.close().catch(() => undefined);
    await cell?.stop();
    await laptop?.stop();
    await stopServer(server);
  });

  it("keeps today's refusal when the operator has no answer", async () => {
    for (const answer of [null, "fail", "bad"] as const) {
      await operator.set({ authoring: answer });
      const refused = await call(client, "artifact_create", { title: "Nowhere" });
      expect(refused.isError, String(answer)).toBe(true);
      expect(refused.error?.code, String(answer)).toBe("MOSTRA_REMOTE_NO_INSTANCE");
    }
    // One that never answers is no answer after its 2 s.
    await operator.set({ authoring: "hang" });
    const hung = await timed(() => call(client, "artifact_create", { title: "Nowhere" }));
    expect(hung.value.error?.code).toBe("MOSTRA_REMOTE_NO_INSTANCE");
    expect(hung.ms).toBeGreaterThanOrEqual(1_900);
    expect(hung.ms).toBeLessThan(8_000);
    const log = server.stderr();
    expect(log).toMatch(/operator\.answer_refused[^\n]*"port":"authoring"/);
    expect(log).toMatch(/operator\.no_answer[^\n]*"port":"authoring"/);
  }, 60_000);

  it("refuses at once, with the operator's wait and words, when it is busy", async () => {
    await operator.set({
      authoring: { busy: { retryAfterMs: 20_000, message: "Every machine is busy." } },
    });
    const refused = await timed(() => call(client, "artifact_create", { title: "Busy" }));
    expect(refused.value.error).toMatchObject({
      code: "MOSTRA_REMOTE_AUTHORING_BUSY",
      message: "Every machine is busy.",
      retryAfterMs: 20_000,
    });
    expect(refused.ms).toBeLessThan(3_000);
  }, 30_000);

  it("refuses as busy, never with advice to link a computer, when the machine never comes", async () => {
    await operator.set({ authoring: { readyWithinMs: 2_000 } });
    const refused = await timed(() => call(client, "artifact_create", { title: "Never" }));
    expect(refused.value.error?.code).toBe("MOSTRA_REMOTE_AUTHORING_BUSY");
    expect(refused.value.error?.retryAfterMs).toBe(15_000);
    expect(refused.value.text).not.toContain("mostra login");
    expect(refused.ms).toBeGreaterThanOrEqual(1_900);
    expect(refused.ms).toBeLessThan(8_000);
  }, 30_000);

  it("stops waiting when the client gives up, leaving no listener", async () => {
    // The start stays shared while its wait lasts, whoever leaves (the review of #361): a short
    // one, waited out at the end, so the steps after ask afresh.
    await operator.set({ authoring: { readyWithinMs: 4_000 } });
    const startedAt = Date.now();
    // A chat app that goes away: its request's connection closes while it waits.
    const count = (pattern: RegExp): number => serverLog().match(pattern)?.length ?? 0;
    const waits = count(/authoring\.waiting/g);
    const ended = count(/authoring\.wait_ended[^\n]*"why":"aborted"[^\n]*"listeners":0/g);
    const abort = new AbortController();
    const pending = loopbackFetch(`http://api.localhost:${port}/mcp`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${await mcpAccessToken(port, "Ada")}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2025-06-18",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "artifact_create", arguments: { title: "Gone" } },
      }),
      signal: abort.signal,
    }).catch(() => undefined);
    expect(
      await until(() => count(/authoring\.waiting/g) > waits, 10_000),
      serverLog().slice(-1_500),
    ).toBe(true);
    abort.abort();
    await pending;
    expect(
      await until(
        () => count(/authoring\.wait_ended[^\n]*"why":"aborted"[^\n]*"listeners":0/g) > ended,
        10_000,
      ),
      serverLog().slice(-2_000),
    ).toBe(true);
    await new Promise((resolve) =>
      setTimeout(resolve, Math.max(0, startedAt + 5_000 - Date.now())),
    );
  }, 30_000);

  it("asks the operator once for five requests, and builds each on the machine it starts", async () => {
    const before = (await prepares()).length;
    await operator.set({ authoring: { readyWithinMs: 20_000 } });
    const started = Date.now();
    const five = Array.from({ length: 5 }, (_, index) =>
      call(client, "artifact_create", { title: `Page ${index + 1}` }),
    );
    // The operator's machine connects a second later.
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    await cell.start({ env: ownerEnv(port) });
    ok(
      await cell.client.call("remote/link", {
        server: `http://api.localhost:${port}`,
        key: machineKey,
      }),
    );
    const made = await Promise.all(five);
    for (const page of made) expect(page.isError, page.text).toBe(false);
    expect(Date.now() - started).toBeLessThan(20_000);
    const asked = (await prepares()).slice(before);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ reason: "new-page" });
    cellDir = (JSON.parse((made[0] as Answer).text) as { dir: string }).dir;
  }, 90_000);

  it("waits for the machine that holds a page, asked with its link", async () => {
    const before = (await prepares()).length;
    await cell.stop();
    await operator.set({ authoring: { readyWithinMs: 25_000 } });
    const writing = call(client, "artifact_write", {
      dir: cellDir,
      files: [{ path: "notes.md", content: "Back again.\n" }],
    });
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    // The same machine starts again, its link the same.
    await cell.start({ env: ownerEnv(port) });
    const written = await writing;
    expect(written.isError, written.text).toBe(false);
    const asked = (await prepares()).slice(before);
    expect(asked).toHaveLength(1);
    expect(asked[0]?.reason).toBe("page-machine-away");
    expect(asked[0]?.linkId).toMatch(/^lnk_/);
  }, 90_000);

  it("gives a new page to the person's chosen machine when it connects during the wait", async () => {
    await cell.stop();
    await operator.set({ authoring: { readyWithinMs: 25_000 } });
    const creating = call(client, "artifact_create", { title: "On the laptop" });
    await new Promise((resolve) => setTimeout(resolve, 500));
    await laptop.start({ env: { ...ownerEnv(port), MOSTRA_MCP_WORKSPACE: laptopWorkspace } });
    await ownerSignIn(laptop.client, port, "Ada", { forChatApps: true });
    const created = await creating;
    expect(created.isError, created.text).toBe(false);
    expect((JSON.parse(created.text) as { dir: string }).dir.startsWith(laptopWorkspace)).toBe(
      true,
    );
    await laptop.stop();
  }, 90_000);

  it("waits no longer than relay.authoringWaitMs, answers busy at once for 0, and counts waiting requests", async () => {
    await client.close();
    await stopServer(server);
    await start({ relay: { authoringWaitMs: 1_000 }, bounds: { mcpRequestsPerAccount: 2 } });
    client = await connect();
    // An estimate past 30 s is taken, and the server's setting caps it (the review of #361).
    await operator.set({ authoring: { readyWithinMs: 45_000 } });
    const capped = await timed(() => call(client, "artifact_create", { title: "Capped" }));
    expect(capped.value.error?.code).toBe("MOSTRA_REMOTE_AUTHORING_BUSY");
    expect(capped.ms).toBeGreaterThanOrEqual(900);
    expect(capped.ms).toBeLessThan(6_000);

    // Waiting requests are open requests: a third beside two waiting ones is refused.
    await client.close();
    await stopServer(server);
    await start({ relay: { authoringWaitMs: 4_000 }, bounds: { mcpRequestsPerAccount: 2 } });
    client = await connect();
    await operator.set({ authoring: { readyWithinMs: 30_000 } });
    const settled = await Promise.allSettled([
      call(client, "artifact_create", { title: "One" }),
      call(client, "artifact_create", { title: "Two" }),
      new Promise((resolve) => setTimeout(resolve, 1_000)).then(() =>
        call(client, "artifact_create", { title: "Three" }),
      ),
    ]);
    const third = settled[2];
    expect(third?.status, JSON.stringify(third)).toBe("rejected");
    expect(String((third as PromiseRejectedResult).reason)).toMatch(/429|mcpRequestsPerAccount/);

    await client.close();
    await stopServer(server);
    await start({ relay: { authoringWaitMs: 0 } });
    client = await connect();
    await operator.set({ authoring: { readyWithinMs: 30_000 } });
    const never = await timed(() => call(client, "artifact_create", { title: "No wait" }));
    expect(never.value.error).toMatchObject({
      code: "MOSTRA_REMOTE_AUTHORING_BUSY",
      retryAfterMs: 15_000,
    });
    expect(never.ms).toBeLessThan(3_000);
  }, 120_000);
});
