/**
 * Verify's egress guard (MT-08): a `browser`-only page's requests reach the public internet and its
 * own sandbox, never the machine's loopback services, private network or cloud metadata address,
 * by address or by a name that resolves to one, through a plain request or a tunnel.
 */
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { connect } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { silentLog } from "../../src/log.ts";
import { type EgressGuard, startEgressGuard } from "../../src/verify/egress.ts";

let target: Server;
let targetOrigin: string;
let heard = 0;
let guard: EgressGuard;
let sandboxOrigin = "";

beforeAll(async () => {
  target = createServer((_request, response) => {
    heard += 1;
    response.end("reached");
  });
  await new Promise<void>((resolve) => target.listen(0, "127.0.0.1", () => resolve()));
  targetOrigin = `http://127.0.0.1:${(target.address() as AddressInfo).port}`;
  guard = await startEgressGuard({ serves: (origin) => origin === sandboxOrigin, log: silentLog });
});

afterAll(async () => {
  await guard.close();
  await new Promise<void>((resolve) => target.close(() => resolve()));
});

/** A plain request through the guard, as a browser sends one to its proxy. */
function through(url: string): Promise<{ status: number; body: string }> {
  const proxy = new URL(guard.server);
  return new Promise((resolve, reject) => {
    const outgoing = request(
      {
        host: proxy.hostname,
        port: proxy.port,
        path: url,
        method: "GET",
        headers: { host: new URL(url).host },
      },
      (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          body += chunk;
        });
        response.on("end", () => resolve({ status: response.statusCode ?? 0, body }));
      },
    );
    outgoing.on("error", reject);
    outgoing.end();
  });
}

/** A tunnel through the guard: the proxy's status line. */
function tunnel(target: string): Promise<string> {
  const proxy = new URL(guard.server);
  return new Promise((resolve, reject) => {
    const socket = connect(Number(proxy.port), proxy.hostname, () => {
      socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`);
    });
    socket.once("data", (data) => {
      resolve(String(data).split("\r\n")[0] ?? "");
      socket.destroy();
    });
    socket.on("error", reject);
  });
}

describe("verify's egress guard (MT-08)", () => {
  it("refuses the machine's own loopback services, by address and by name", async () => {
    const port = new URL(targetOrigin).port;
    expect((await through(`${targetOrigin}/x`)).status).toBe(403);
    expect((await through(`http://localhost:${port}/x`)).status).toBe(403);
    expect(await tunnel(`127.0.0.1:${port}`)).toContain("403");
    expect(await tunnel(`localhost:${port}`)).toContain("403");
    expect(heard).toBe(0);
  });

  it("refuses private, link-local and metadata addresses, and IPv4 written inside IPv6", async () => {
    for (const host of [
      "10.0.0.1",
      "192.168.1.1",
      "172.16.0.1",
      "169.254.169.254",
      "100.64.0.1",
      "[::1]",
      "[::ffff:127.0.0.1]",
      "[fd00::1]",
      "[fe80::1]",
    ]) {
      expect(await tunnel(`${host}:443`), host).toContain("403");
      expect((await through(`http://${host}/`)).status, host).toBe(403);
    }
  });

  it("carries a request to the run's own sandbox", async () => {
    sandboxOrigin = targetOrigin;
    try {
      const answer = await through(`${targetOrigin}/page`);
      expect(answer).toEqual({ status: 200, body: "reached" });
      expect(heard).toBe(1);
    } finally {
      sandboxOrigin = "";
    }
  });
});
