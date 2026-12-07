/**
 * What one account holds of the remote MCP endpoint (MT-08; the resource advisory, extending
 * MC-04's row). A real `mostra-runtime server`, an MCP client signed in through the authorization
 * server, and requests as a client would send them, or abandon them:
 *
 * - a batch is refused before anything runs, so the operator's limit and metering count each call
 *   (AJ-59);
 * - one account has a bounded number of requests open at once (AJ-63);
 * - a listen stream its client leaves ends on the server, and frees its place (AJ-62).
 */
import { request } from "node:http";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mcpAccessToken } from "../oauth-support.ts";
import {
  freePort,
  loopbackFetch,
  type RunningServer,
  send,
  startServer,
  stopServer,
  testConfig,
} from "../server-support.ts";
import { eventually, tempDir } from "../support.ts";

describe("what one account holds of the remote MCP endpoint (MT-08)", () => {
  let port: number;
  let server: RunningServer;
  let token: string;
  const clients: Client[] = [];

  const headers = () => ({
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  });

  /** A client whose listen requests can be cut off as a dropped connection would. */
  const connect = async (cut?: AbortSignal): Promise<Client> => {
    const client = new Client(
      { name: "bounds-test", version: "1.0.0" },
      { versionNegotiation: { mode: "auto" } },
    );
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`http://api.localhost:${port}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
        fetch: (input, init) => {
          const body = typeof init?.body === "string" ? init.body : "";
          return cut && body.includes("subscriptions/listen")
            ? loopbackFetch(input, { ...init, signal: cut })
            : loopbackFetch(input, init);
        },
      }),
    );
    clients.push(client);
    return client;
  };

  beforeAll(async () => {
    port = await freePort();
    server = await startServer({
      data: tempDir("mcp-bounds-data"),
      port,
      config: testConfig(port, { bounds: { mcpRequestsPerAccount: 2 } }),
    });
    expect(server.status.status, server.stderr()).toBe("started");
    token = await mcpAccessToken(port, "Ada");
  }, 120_000);

  afterAll(async () => {
    for (const client of clients) await client.close().catch(() => undefined);
    await stopServer(server);
  });

  it("refuses a batch of calls before any runs, and takes them one by one (AJ-59)", async () => {
    const call = (id: number) => ({ jsonrpc: "2.0", id, method: "tools/list", params: {} });
    const batch = await send(port, `api.localhost:${port}`, "/mcp", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify([call(1), call(2), call(3)]),
    });
    expect(batch.status).toBe(400);
    expect(batch.body).toContain("one JSON-RPC message per request");
    const client = await connect();
    expect((await client.listTools()).tools.length).toBeGreaterThan(0);
  });

  it("holds one account to its requests open at once (AJ-63)", async () => {
    // Two requests whose bodies never finish hold both places.
    const held = [0, 1].map(() => {
      const outgoing = request({
        host: "127.0.0.1",
        port,
        method: "POST",
        path: "/mcp",
        headers: { host: `api.localhost:${port}`, ...headers(), "content-length": "1000" },
      });
      outgoing.on("error", () => {});
      outgoing.write("{");
      return outgoing;
    });
    await eventually(async () => {
      const third = await send(port, `api.localhost:${port}`, "/mcp", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/list", params: {} }),
      });
      return third.status === 429 && third.body.includes("mcpRequestsPerAccount");
    });
    for (const outgoing of held) outgoing.destroy();
    const client = await connect();
    await eventually(async () => {
      try {
        await client.listTools();
        return true;
      } catch {
        return false;
      }
    });
  });

  it("ends a listen stream its client left, so abandoned ones hold nothing (AJ-62)", async () => {
    for (let n = 0; n < 4; n += 1) {
      const cut = new AbortController();
      const client = await connect(cut.signal);
      await client.listen({ toolsListChanged: true });
      // The connection drops: no cancel is sent, the server only sees the socket close.
      cut.abort();
    }
    // With two places in all, a server that kept the four streams would refuse this one.
    const client = await connect();
    await eventually(async () => {
      try {
        await client.listTools();
        return true;
      } catch {
        return false;
      }
    });
  });
});
