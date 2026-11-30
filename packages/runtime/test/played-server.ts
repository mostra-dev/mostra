/**
 * A server an owner instance is linked to, played by the test (MT-08): just enough of a remote
 * server's sign-in and binding (`/oauth/device`, `/oauth/token`, the `/host` WebSocket) for a real
 * owner daemon to link to it and connect, after which the test sends the owner whatever a server
 * may send, as a compromised or hostile server would, and reads its answers. It says what it likes
 * about the link (that it is the account's default, for one), which the owner mustn't believe.
 */
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { HOST_PROTOCOL_REVISIONS } from "@mostra/protocol";
import { type WebSocket, WebSocketServer } from "ws";
import { BINDING_SUBPROTOCOL } from "../src/protocol-server/index.ts";

/** The answer to a request the server sent the owner. */
export interface OwnerAnswer {
  readonly result?: unknown;
  readonly error?: { readonly code: number; readonly message: string; readonly data?: unknown };
}

/** A running server the test plays. */
export interface PlayedServer {
  /** Its port on 127.0.0.1 (the owner reaches it as `http://api.localhost:<port>`). */
  readonly port: number;
  /** Resolves once an owner's binding is open. */
  connected(): Promise<void>;
  /** Sends the owner a request on its binding and waits for its answer. */
  ask(method: string, params: unknown, timeoutMs?: number): Promise<OwnerAnswer>;
  close(): Promise<void>;
}

/** An instance link ID of the form the owner checks. */
const LINK_ID = "lnk_01M8PQ0000000000000000ABCD";
/** The route and label every pushed artifact is given. */
const ROUTE_ID = "rte_01M8PQ0000000000000000ABCD";
const LABEL = "abcdefghjkmnpqrstvwxyz0123";

/** Starts a played server. */
export async function playServer(): Promise<PlayedServer> {
  let socket: WebSocket | undefined;
  let opened: () => void = () => undefined;
  let open = new Promise<void>((resolve) => {
    opened = resolve;
  });
  let next = 1;
  const waiting = new Map<number, (answer: OwnerAnswer) => void>();

  const form = async (request: IncomingMessage): Promise<URLSearchParams> => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
  };

  const http: Server = createServer((request, response) => {
    void (async () => {
      const body = await form(request);
      const json = (value: unknown): void => {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify(value));
      };
      if (request.url === "/oauth/device") {
        json({
          device_code: "played-device-code-0123456789abcdef",
          user_code: "BCDF-GHJK",
          verification_uri: "http://api.localhost/device",
          expires_in: 600,
          interval: 1,
        });
        return;
      }
      if (request.url === "/oauth/token") {
        void body;
        json({
          access_token: "played-access-token-0123456789abcdef",
          refresh_token: "played-refresh-token-0123456789abcdef",
          token_type: "Bearer",
          expires_in: 3600,
          mostra_account: { id: "acct_played", name: "Played" },
          mostra_instance: LINK_ID,
          // A server says what it likes: the owner believes nothing of it that gives it more.
          mostra_default: true,
        });
        return;
      }
      response.writeHead(404).end();
    })();
  });
  const sockets = new WebSocketServer({
    noServer: true,
    handleProtocols: () => BINDING_SUBPROTOCOL,
  });
  http.on("upgrade", (request, raw, head) => {
    if (!request.url?.startsWith("/host")) {
      raw.destroy();
      return;
    }
    sockets.handleUpgrade(request, raw, head, (ws) => {
      socket = ws;
      ws.on("message", (data) => {
        const message = JSON.parse(String(data)) as {
          id?: number;
          method?: string;
          result?: unknown;
          error?: OwnerAnswer["error"];
        };
        if (message.method === undefined && typeof message.id === "number") {
          waiting.get(message.id)?.({
            ...(message.result !== undefined ? { result: message.result } : {}),
            ...(message.error !== undefined ? { error: message.error } : {}),
          });
          waiting.delete(message.id);
          return;
        }
        if (message.id === undefined) return; // a notification (pings)
        const answer = (result: unknown): void =>
          ws.send(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
        if (message.method === "mostra/initialize") {
          answer({
            revision: HOST_PROTOCOL_REVISIONS.at(-1),
            instance: {
              version: "0.0.0",
              home: "hom_played",
              platform: "test",
              pid: 1,
              mode: "hosted",
              incarnation: "inc_played",
              cursor: "0",
            },
            capabilities: { methods: [], notifications: [], ports: [] },
            warnings: [],
          });
          setTimeout(opened, 50);
          return;
        }
        if (message.method === "events/subscribe") {
          answer({ subscriptionId: "sub", cursor: "0" });
          return;
        }
        if (message.method === "view/url") {
          answer({
            url: `http://content.localhost/a/${ROUTE_ID}#t=PLAYEDSECRET0123456789ABCD`,
            tokenId: "tok_01M8PQ0000000000000000ABCD",
            scopes: ["view"],
          });
          return;
        }
        if (message.method === "hosted/push") {
          // Every version is taken whole at once: the owner records the artifact as hosted here.
          const version = (
            message as { params?: { version?: { versionId?: string; number?: number } } }
          ).params?.version;
          answer({
            status: "complete",
            versionId: version?.versionId,
            number: version?.number,
            route: { routeId: ROUTE_ID, label: LABEL },
          });
          return;
        }
        answer({});
      });
      ws.on("close", () => {
        socket = undefined;
        open = new Promise<void>((resolve) => {
          opened = resolve;
        });
      });
    });
  });
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", () => resolve()));
  return {
    port: (http.address() as AddressInfo).port,
    connected: () => open,
    ask(method, params, timeoutMs = 60_000) {
      const current = socket;
      if (current === undefined) return Promise.reject(new Error("No owner is connected."));
      const id = next++;
      return new Promise<OwnerAnswer>((resolve, reject) => {
        const timer = setTimeout(() => {
          waiting.delete(id);
          reject(new Error(`The owner didn't answer ${method}.`));
        }, timeoutMs);
        waiting.set(id, (answer) => {
          clearTimeout(timer);
          resolve(answer);
        });
        current.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
      });
    },
    async close() {
      socket?.terminate();
      await new Promise<void>((resolve) => sockets.close(() => resolve()));
      http.closeAllConnections();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}
