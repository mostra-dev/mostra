/**
 * The remote MCP server (INTERFACES §18.8, MC-04, D165 items 5, 10): `@mostra/mcp`'s tools over
 * Streamable HTTP at `<apiOrigin>/mcp`, statelessly, behind the authorization server. Each request
 * is built for the account its token names:
 *
 * - **the instance** reads and writes the account's hosted home through a protocol session of its
 *   own in this process, as any host would (invariant 11); authoring (`artifact/create`, `verify`,
 *   `publish`) goes to one of the account's linked machines through `port/relay.author`, chosen by
 *   `authoring.ts` (MT-08): the machine holding the page, else the person's chosen machine, else
 *   one the operator runs that builds pages with no code of their own;
 * - **the workspace** is that machine's own, reached the same way;
 * - **the docs** are the reference this build carries. There is no browser.
 *
 * Each call is counted (`mcp.calls`, with the client's `clientInfo` name, D148) and asked of the
 * operator's `limits` (`mcp.call`) first; a refusal answers the operator's code.
 */
import { existsSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import {
  createAuthorizedEndpoint,
  fileDocs,
  type McpAuthorization,
  type McpDocs,
  type McpInstance,
  type McpWorkspace,
  type WorkspaceFile,
} from "@mostra/mcp";
import {
  type ArtifactRef,
  createDiagnostic,
  type MethodDefinition,
  type RelayAuthorMethod,
  RpcError,
  viewDefaultMethod,
} from "@mostra/protocol";
import type { Log } from "../log.ts";
import { runtimeRoot } from "../platform/index.ts";
import { attachInProcess, type SocketClient } from "../protocol-server/index.ts";
import type { Authenticated } from "./auth.ts";
import { authoringCaller } from "./authoring.ts";
import type { ServerBounds } from "./bounds.ts";
import type { HostedHome } from "./hosted.ts";
import type { Meter } from "./metering.ts";
import { limitDetails, type Operator } from "./operator.ts";

/** How long a relayed authoring step may take: verify and publish can take minutes. */
const AUTHOR_TIMEOUT_MS = 10 * 60_000;
/** How long a workspace step may take. */
const WORKSPACE_TIMEOUT_MS = 30_000;
/** How long a relayed publish waits for its version to arrive here before answering its link. */
const PUSH_WAIT_MS = 120_000;
/** The largest request body read. */
const MAX_BODY_BYTES = 16 * 1024 * 1024;

/** The methods that run on the owner instance, never on the hosted home. */
const AUTHORING = new Set<string>(["artifact/create", "artifact/verify", "artifact/publish"]);

/** What the endpoint needs of the server. */
export interface RemoteMcpOptions {
  readonly apiOrigin: string;
  readonly version: string;
  readonly docs: McpDocs;
  readonly log: Log;
  readonly operator: Operator;
  readonly meter: Meter | undefined;
  /** The account's hosted home, opened on demand. */
  readonly home: (homeId: string) => Promise<HostedHome>;
  /** The account's hosted home, made when it has none yet (an account that signed in only here). */
  readonly ensureHome: (accountId: string) => string;
  /**
   * How a chat host shows a page (D160): `app` (through the MCP Apps resource) or `link` (the
   * hosted link only), by the OAuth client a request's token names. Default `app`.
   */
  readonly render?: (clientId: string) => Promise<"app" | "link">;
  /** The server's bounds (MT-08): how many requests one account has open at once. */
  readonly bounds: Pick<ServerBounds, "mcpRequestsPerAccount">;
  /**
   * How long an authoring request waits for a machine the operator says is starting
   * (`relay.authoringWaitMs`, MT-09); its request stays counted against the account's bound.
   */
  readonly authoringWaitMs: number;
}

/** The remote MCP endpoint. */
export interface RemoteMcp {
  /** Serves `/mcp` for a request whose token names `who`, for the resource `/mcp`. */
  handle(request: IncomingMessage, response: ServerResponse, who: Authenticated): Promise<void>;
  close(): Promise<void>;
}

/**
 * The reference this runtime carries: its build's copy (`dist/reference`, `dist/skill`), or the
 * repository's when it runs from source.
 */
export function serverDocs(): McpDocs {
  const root = runtimeRoot();
  const built = join(root, "dist", "reference");
  return existsSync(built)
    ? fileDocs({ referenceDir: built, skillDir: join(root, "dist", "skill") })
    : fileDocs({
        referenceDir: join(root, "..", "..", "docs", "reference"),
        skillDir: join(root, "..", "..", "skills", "mostra"),
      });
}

/** Builds the endpoint. */
export function createRemoteMcp(options: RemoteMcpOptions): RemoteMcp {
  const { log } = options;

  const endpoint = createAuthorizedEndpoint(
    (authorization: McpAuthorization) => {
      const subject = authorization.subject as {
        readonly home: HostedHome;
        readonly client: SocketClient;
        readonly account: string;
        readonly root: string;
        readonly render: "app" | "link";
        readonly signal: AbortSignal;
      };
      // The MCP client's name, once its request carries it (`onClient`), for the operator's question.
      let clientName: string | undefined;
      const author = authoringCaller(subject.home, {
        account: subject.account,
        prepare: options.operator.has.authoring
          ? (query) => options.operator.prepareAuthoring(query)
          : undefined,
        waitMs: options.authoringWaitMs,
        signal: subject.signal,
        client: () => clientName,
        log,
      });
      const call = (method: RelayAuthorMethod, params: unknown, timeoutMs: number) =>
        author.call(method, params, timeoutMs);
      // A directory names an artifact on the owner's machine: the owner says which it is.
      const resolveRef = async (ref: ArtifactRef): Promise<ArtifactRef> => {
        if (!("path" in ref)) return ref;
        const found = (await call("artifact/get", { artifact: ref }, WORKSPACE_TIMEOUT_MS)) as {
          id: string;
        };
        return { artifactId: found.id };
      };
      const instance: McpInstance = {
        async call<P, R>(method: MethodDefinition<P, R>, params: P): Promise<R> {
          if (method.method === "artifact/publish") {
            // Published and hosted on the owner; the answer's link is the hosted default link,
            // once the version has arrived here (D165 item 5).
            const receipt = (await call("artifact/publish", params, AUTHOR_TIMEOUT_MS)) as {
              artifactId: string;
              versionId: string;
            };
            const until = Date.now() + PUSH_WAIT_MS;
            while (!subject.home.registry.hasVersion(receipt.versionId) && Date.now() < until) {
              await new Promise((resolve) => setTimeout(resolve, 100));
            }
            const link = await subject.client.peer.call(viewDefaultMethod, {
              artifact: { artifactId: receipt.artifactId },
            });
            return { ...receipt, url: link.url, tokenId: link.tokenId } as R;
          }
          if (AUTHORING.has(method.method)) {
            return (await call(method.method as RelayAuthorMethod, params, AUTHOR_TIMEOUT_MS)) as R;
          }
          const value = params as { artifact?: ArtifactRef };
          const sent =
            value.artifact !== undefined
              ? ({ ...value, artifact: await resolveRef(value.artifact) } as P)
              : params;
          return (await subject.client.peer.call(method, sent)) as R;
        },
        // A relayed verify's stages, as the owner reports them back (#157); the verdict itself
        // arrives as the relayed call's answer.
        onProgress: (progressToken, listener) =>
          subject.home.onAuthorProgress(progressToken, (progress) =>
            listener({
              progressToken,
              stage: progress.stage,
              ...(progress.fraction !== undefined ? { fraction: progress.fraction } : {}),
            }),
          ),
      };
      const workspace: McpWorkspace = {
        // The owner's workspace root, as the owner said it (its paths are the owner's).
        root: subject.root,
        // The owner resolves and checks every path itself: a relative one inside its workspace.
        resolveDir: (dir) => dir,
        allocateDir: async (title) =>
          (await call("workspace/allocate", { title }, WORKSPACE_TIMEOUT_MS)) as string,
        async fingerprint(dir) {
          // An owner away, or one of an earlier release, can't tell: the run on its last source
          // is then left, and a new one asks the owner, as a write through the tools does.
          try {
            const answer = (await call("workspace/fingerprint", { dir }, WORKSPACE_TIMEOUT_MS)) as {
              fingerprint?: unknown;
            };
            return typeof answer.fingerprint === "string" ? answer.fingerprint : undefined;
          } catch {
            return undefined;
          }
        },
        async read(dir, path) {
          const answer = (await call("workspace/read", { dir, path }, WORKSPACE_TIMEOUT_MS)) as {
            content?: string;
          };
          return answer.content === undefined ? undefined : Buffer.from(answer.content, "base64");
        },
        async apply(dir, changes) {
          return (await call(
            "workspace/apply",
            {
              dir,
              write: changes.write.map((file: WorkspaceFile) => ({
                path: file.path,
                content: Buffer.from(file.content).toString("base64"),
              })),
              delete: changes.delete,
            },
            WORKSPACE_TIMEOUT_MS,
          )) as { written: string[]; deleted: string[] };
        },
      };
      return {
        instance,
        workspace,
        docs: options.docs,
        version: options.version,
        // MCP Apps only where the chat host's policy shows pages through them (D160).
        apps: subject.render === "app",
        // Every request's server acts on this hosted home: a verify one request started is
        // joined by the next (#157).
        scope: `hosted:${subject.home.id}`,
        readScreenshot: async (path) => {
          const answer = (await author.callLast(
            "verify/screenshot",
            { path },
            WORKSPACE_TIMEOUT_MS,
          )) as {
            png?: string;
          };
          if (answer.png === undefined) {
            throw new RpcError(
              createDiagnostic("MOSTRA_ARTIFACT_PATH_INVALID", {
                message: "That screenshot isn't one of the owner instance's verify runs.",
              }),
            );
          }
          return Buffer.from(answer.png, "base64");
        },
        onClient: (client) => {
          clientName = client.name;
          options.meter?.add("mcp.calls", {
            account: subject.account,
            home: subject.home.id,
            dimensions: { client: client.name.slice(0, 64) },
          });
        },
      };
    },
    { onError: (error) => log.warn("mcp.error", { message: error.message }) },
  );

  /** Requests each account has in flight now (MT-08): bounded, so no account holds them all. */
  const inFlight = new Map<string, number>();

  /** A JSON-RPC error answer, before anything reaches the MCP server. */
  const refuseRequest = (
    response: ServerResponse,
    status: number,
    message: string,
    headers: Record<string, string> = {},
    data?: unknown,
  ): void => {
    response.writeHead(status, {
      "content-type": "application/json",
      "cache-control": "no-store",
      ...headers,
    });
    response.end(
      JSON.stringify({
        jsonrpc: "2.0",
        id: null,
        error: {
          code: status === 413 || status === 400 ? -32600 : -32000,
          message,
          ...(data ? { data } : {}),
        },
      }),
    );
  };

  return {
    async handle(request, response, who) {
      const homeId = who.homeId !== "" ? who.homeId : options.ensureHome(who.accountId);
      // A request the client gives up on ends here too: an abandoned stream (a `subscriptions/listen`
      // nobody reads) holds nothing of the server's (MT-08).
      const abort = new AbortController();
      response.on("close", () => abort.abort());
      const busy = inFlight.get(who.accountId) ?? 0;
      if (busy >= options.bounds.mcpRequestsPerAccount) {
        refuseRequest(
          response,
          429,
          `This account has ${busy} requests open on this server, the most it may (mcpRequestsPerAccount); finish one, then try again.`,
          { "retry-after": "1" },
        );
        return;
      }
      inFlight.set(who.accountId, busy + 1);
      try {
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of request) {
          size += (chunk as Buffer).length;
          if (size > MAX_BODY_BYTES) {
            refuseRequest(response, 413, "The request is too large.");
            return;
          }
          chunks.push(chunk as Buffer);
        }
        // One call per request (MT-08): the operator's `limits` and metering count requests, so a
        // batch would carry a hundred calls for the price of one. The current MCP revision has no
        // batches; a client of the 2025 ones sends its calls one by one.
        if (
          request.method === "POST" &&
          /^\s*\[/.test(Buffer.concat(chunks).toString("utf8", 0, 64))
        ) {
          refuseRequest(
            response,
            400,
            "This server takes one JSON-RPC message per request; send each call on its own.",
          );
          return;
        }
        const verdict = await options.operator.limit({
          account: who.accountId,
          home: homeId,
          operation: "mcp.call",
        });
        if (verdict.allowed === false || verdict.allowed === "unavailable") {
          const diagnostic =
            verdict.allowed === false
              ? createDiagnostic("MOSTRA_REMOTE_LIMIT_REACHED", limitDetails(verdict))
              : createDiagnostic("MOSTRA_REMOTE_OPERATOR_UNAVAILABLE", {
                  message: "The server's operator didn't answer in time; try again shortly.",
                });
          refuseRequest(
            response,
            verdict.allowed === false ? 403 : 503,
            diagnostic.message,
            verdict.allowed === false && verdict.retryAfterMs !== undefined
              ? { "retry-after": String(Math.ceil(verdict.retryAfterMs / 1000)) }
              : {},
            diagnostic,
          );
          return;
        }
        const headers = new Headers();
        for (const [name, value] of Object.entries(request.headers)) {
          if (value === undefined || name === "host" || name === "cookie") continue;
          headers.set(name, Array.isArray(value) ? value.join(", ") : value);
        }
        const web = new Request(`${options.apiOrigin}${request.url ?? "/mcp"}`, {
          method: request.method ?? "POST",
          headers,
          signal: abort.signal,
          ...(request.method === "POST" ? { body: Buffer.concat(chunks) } : {}),
        });
        const home = await options.home(homeId);
        // Where pages' files go, as the tools' instructions say it: the machine that builds the
        // page keeps them in its own workspace. No machine is asked for its path on each request
        // (MT-08): it named the owner's directories, user name included, to the chat app.
        const root = "the workspace of the Mostra machine that builds your pages";
        const { client } = await attachInProcess(
          home.protocol,
          { name: "mostra-remote-mcp", version: options.version },
          { accountId: who.accountId, grantId: who.grantId, homeId, linkId: undefined },
        );
        try {
          const answer = await endpoint.fetch(web, {
            token: "",
            clientId: who.clientId,
            scopes: ["mostra"],
            expiresAt: Math.floor(who.expiresAt / 1000),
            resource: `${options.apiOrigin}/mcp`,
            subject: {
              home,
              client,
              account: who.accountId,
              root,
              render: (await options.render?.(who.clientId).catch(() => "app" as const)) ?? "app",
              signal: abort.signal,
            },
          });
          const out: Record<string, string> = {};
          answer.headers.forEach((value, name) => {
            out[name] = value;
          });
          response.writeHead(answer.status, out);
          const reader = answer.body?.getReader();
          if (reader) {
            // The answer's stream is cancelled once its reader leaves, so the MCP server ends what
            // it was keeping open for it.
            const cancel = (): void => void reader.cancel().catch(() => undefined);
            abort.signal.addEventListener("abort", cancel, { once: true });
            try {
              for (;;) {
                const next = await reader.read();
                if (next.done || abort.signal.aborted) break;
                response.write(next.value);
              }
            } finally {
              abort.signal.removeEventListener("abort", cancel);
              if (abort.signal.aborted) cancel();
            }
          }
          response.end();
        } finally {
          client.close();
        }
      } finally {
        const left = (inFlight.get(who.accountId) ?? 1) - 1;
        if (left > 0) inFlight.set(who.accountId, left);
        else inFlight.delete(who.accountId);
      }
    },
    close: () => endpoint.close(),
  };
}
