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
  /**
   * The port its address names (the owner reaches it as `http://api.localhost:<port>`, connecting
   * to the played server's own port through `MOSTRA_TEST_SERVER_ADDRESS`).
   */
  readonly port: number;
  /** Resolves once an owner's binding is open. */
  connected(): Promise<void>;
  /** Sends the owner a request on its binding and waits for its answer. */
  ask(method: string, params: unknown, timeoutMs?: number): Promise<OwnerAnswer>;
  /**
   * A second server, played by the same process at another address (`api.localhost:<port>`, the
   * owner's requests telling them apart by their `Host`): the owner links to each as to a server
   * of its own.
   */
  another(port: number): PlayedServer;
  close(): Promise<void>;
}

/** One address the played server answers as: its owner's binding and the answers it waits for. */
interface Played {
  socket: WebSocket | undefined;
  opened: () => void;
  open: Promise<void>;
  readonly waiting: Map<number, (answer: OwnerAnswer) => void>;
}

/** An instance link ID of the form the owner checks. */
const LINK_ID = "lnk_01M8PQ0000000000000000ABCD";
/** The route and label every pushed artifact is given. */
const ROUTE_ID = "rte_01M8PQ0000000000000000ABCD";
const LABEL = "abcdefghjkmnpqrstvwxyz0123";

/** Starts a played server. */
export async function playServer(): Promise<PlayedServer> {
  let next = 1;
  const played = new Map<string, Played>();
  /** The address a request names, one played server each. */
  const of = (host: string): Played => {
    let found = played.get(host);
    if (found === undefined) {
      const fresh: Played = {
        socket: undefined,
        opened: () => undefined,
        open: Promise.resolve(),
        waiting: new Map(),
      };
      fresh.open = new Promise<void>((resolve) => {
        fresh.opened = resolve;
      });
      played.set(host, fresh);
      found = fresh;
    }
    return found;
  };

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
    const one = of(request.headers.host ?? "");
    sockets.handleUpgrade(request, raw, head, (ws) => {
      one.socket = ws;
      const { waiting } = one;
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
          setTimeout(one.opened, 50);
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
        one.socket = undefined;
        one.open = new Promise<void>((resolve) => {
          one.opened = resolve;
        });
      });
    });
  });
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", () => resolve()));
  const close = async (): Promise<void> => {
    for (const one of played.values()) one.socket?.terminate();
    await new Promise<void>((resolve) => sockets.close(() => resolve()));
    http.closeAllConnections();
    await new Promise<void>((resolve) => http.close(() => resolve()));
  };
  const at = (port: number): PlayedServer => {
    const host = `api.localhost:${String(port)}`;
    return {
      port,
      connected: () => of(host).open,
      ask(method, params, timeoutMs = 60_000) {
        const one = of(host);
        const current = one.socket;
        if (current === undefined) return Promise.reject(new Error("No owner is connected."));
        const id = next++;
        return new Promise<OwnerAnswer>((resolve, reject) => {
          const timer = setTimeout(() => {
            one.waiting.delete(id);
            reject(new Error(`The owner didn't answer ${method}.`));
          }, timeoutMs);
          one.waiting.set(id, (answer) => {
            clearTimeout(timer);
            resolve(answer);
          });
          current.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
        });
      },
      another: at,
      close,
    };
  };
  return at((http.address() as AddressInfo).port);
}
