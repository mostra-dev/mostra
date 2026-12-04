/**
 * Verify's egress guard (MT-08): when a page built `browser`-only (a chat app's page on a machine
 * an operator's key links) is drawn in verify's browser, for a verdict or a comment's crop, every
 * request its code makes goes through this proxy, which reaches only the public internet and the
 * run's own sandbox. The page's code runs in the browser's sandbox as any website's would; the
 * guard keeps it from the machine's own network: its loopback services, its private network, its
 * cloud's metadata address.
 *
 * Every name is resolved here, and every address it has is checked before a connection is made to
 * the one chosen, so a name can't answer one address to the check and another to the connection.
 * Loopback is reached only at an origin the run's sandbox serves.
 */
import { lookup } from "node:dns/promises";
import { createServer, request as httpRequest, type IncomingMessage } from "node:http";
import { connect, isIP, type Socket } from "node:net";
import type { Log } from "../log.ts";
import { forbiddenAddress } from "../net/index.ts";

/** A running guard: the proxy the browser context uses, until it is closed. */
export interface EgressGuard {
  /** `http://127.0.0.1:<port>`, the browser context's proxy. */
  readonly server: string;
  close(): Promise<void>;
}

/** Connections one guard carries at once, at most. */
const CONNECTIONS_MAX = 256;
/** How long a connection may sit idle before it is closed. */
const IDLE_MS = 60_000;

const LOOPBACK = new Set(["127.0.0.1", "::1"]);

/**
 * Where a request may go: the address to connect to, or `undefined` when it may not go there.
 * `serves` says whether the run's own sandbox serves an origin (its loopback listeners).
 */
async function destination(
  host: string,
  port: number,
  serves: (origin: string) => boolean,
): Promise<{ readonly address: string; readonly family: number } | undefined> {
  const bare = host.replace(/^\[|\]$/g, "");
  if (!Number.isInteger(port) || port < 1 || port > 65_535) return undefined;
  let addresses: { address: string; family: number }[];
  if (isIP(bare) !== 0) addresses = [{ address: bare, family: isIP(bare) }];
  else {
    try {
      addresses = await lookup(bare, { all: true, verbatim: true });
    } catch {
      return undefined;
    }
  }
  if (addresses.length === 0) return undefined;
  const sandbox = serves(`http://${host}:${port}`);
  for (const found of addresses) {
    if (sandbox && LOOPBACK.has(found.address)) continue;
    if (forbiddenAddress(found.address)) return undefined;
  }
  return addresses[0];
}

/** Starts a guard for one run; `serves` names the run's sandbox origins. */
export async function startEgressGuard(options: {
  readonly serves: (origin: string) => boolean;
  readonly log: Log;
}): Promise<EgressGuard> {
  const { log } = options;
  const sockets = new Set<Socket>();
  /** What the guard carried for the run, logged when it closes: evidence when a page never got ready. */
  const carried = { requests: 0, tunnels: 0, refused: 0, slowestMs: 0 };
  const refused = (what: string, host: string, port: number): void => {
    carried.refused += 1;
    log.info("verify.egress_refused", { what, host: host.slice(0, 256), port });
  };
  const timed = (started: number): void => {
    carried.slowestMs = Math.max(carried.slowestMs, Date.now() - started);
  };

  const server = createServer((request, response) => {
    // A plain HTTP request through the proxy: its absolute URL names where it goes.
    void (async () => {
      let url: URL;
      try {
        url = new URL(request.url ?? "");
      } catch {
        response.writeHead(400).end();
        return;
      }
      if (url.protocol !== "http:") {
        response.writeHead(400).end();
        return;
      }
      const port = Number(url.port || 80);
      const started = Date.now();
      carried.requests += 1;
      const to = await destination(url.hostname, port, options.serves);
      if (to === undefined) {
        refused("http", url.hostname, port);
        response.writeHead(403, { "content-type": "text/plain" }).end("Not reachable from here.");
        return;
      }
      const headers = { ...request.headers };
      delete headers["proxy-connection"];
      delete headers["proxy-authorization"];
      const outgoing = httpRequest(
        {
          host: to.address,
          family: to.family,
          port,
          method: request.method,
          path: `${url.pathname}${url.search}`,
          headers,
          timeout: IDLE_MS,
        },
        (answer: IncomingMessage) => {
          timed(started);
          response.writeHead(answer.statusCode ?? 502, answer.headers);
          answer.pipe(response);
        },
      );
      outgoing.on("timeout", () => outgoing.destroy());
      outgoing.on("error", () => {
        if (!response.headersSent) response.writeHead(502);
        response.end();
      });
      request.pipe(outgoing);
    })().catch(() => {
      // Whatever went wrong, the request ends refused rather than left open.
      if (!response.headersSent) response.writeHead(502);
      response.end();
    });
  });

  server.on("connect", (request: IncomingMessage, client: Socket, head: Buffer) => {
    // A tunnel (TLS, WebSocket): `host:port`, checked the same way.
    void (async () => {
      const target = request.url ?? "";
      const split = target.lastIndexOf(":");
      const host = split > 0 ? target.slice(0, split) : "";
      const port = Number(target.slice(split + 1));
      carried.tunnels += 1;
      const to = host === "" ? undefined : await destination(host, port, options.serves);
      if (to === undefined) {
        refused("connect", host, port);
        client.end("HTTP/1.1 403 Forbidden\r\ncontent-length: 0\r\n\r\n");
        return;
      }
      const upstream = connect({ host: to.address, port, family: to.family });
      upstream.setTimeout(IDLE_MS, () => upstream.destroy());
      client.setTimeout(IDLE_MS, () => client.destroy());
      upstream.once("connect", () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length > 0) upstream.write(head);
        upstream.pipe(client);
        client.pipe(upstream);
      });
      const end = (): void => {
        upstream.destroy();
        client.destroy();
      };
      upstream.on("error", end);
      client.on("error", end);
      upstream.on("close", end);
      client.on("close", end);
    })().catch(() => client.destroy());
  });

  server.on("connection", (socket: Socket) => {
    if (sockets.size >= CONNECTIONS_MAX) {
      socket.destroy();
      return;
    }
    sockets.add(socket);
    socket.setTimeout(IDLE_MS, () => socket.destroy());
    socket.once("close", () => sockets.delete(socket));
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  return {
    server: `http://127.0.0.1:${port}`,
    async close() {
      log.info("verify.egress_carried", { ...carried });
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
