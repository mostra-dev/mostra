/**
 * The remote server's API origin (INTERFACES §18.2, §18.5): the authorization server's device
 * grant (`/oauth/device`, `/oauth/token`, `/oauth/revoke`, its metadata and the device page), the
 * network binding (`/host`, JSON-RPC over WebSocket with a bearer token) and version files
 * (`PUT /files/<sha256>`). Never on a user-content domain (D165 item 7).
 */

import { createHash, randomBytes } from "node:crypto";
import { createWriteStream, existsSync, renameSync } from "node:fs";
import { rm } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import { createDiagnostic, type Diagnostic } from "@mostra/protocol";
import type { CredentialResource } from "@mostra/protocol/operator";
import { appearanceCookie, localPath } from "@mostra/themes";
import { type WebSocket, WebSocketServer } from "ws";
import { type ServerPages, themePageCsp } from "../gateway/index.ts";
import type { Log } from "../log.ts";
import { BINDING_SUBPROTOCOL, MAX_FRAME_BYTES, serveWebSocket } from "../protocol-server/index.ts";
import { keepsAliveOnly } from "./activity.ts";
import type { Authenticated, Authorization } from "./auth.ts";
import { type Authorize, type BrowserSession, PROMPT_VALUES, pageRequest } from "./authorize.ts";
import { DEFAULT_BOUNDS, type ServerBounds } from "./bounds.ts";
import type { ClientAddresses, RateLimiter } from "./clients.ts";
import type { RemoteServerConfig } from "./config.ts";
import type { HostedHome } from "./hosted.ts";
import type { RemoteMcp } from "./mcp.ts";
import type { Clients } from "./oauth-clients.ts";
import type { Operator } from "./operator.ts";
import { API_PAGE_WORDS, APPEARANCE_PATH, createApiPages, SIGNOUT_PATH } from "./pages.ts";

/** How often an open binding's grant is checked again: a revocation closes it within 60 s. */
const GRANT_RECHECK_MS = 30_000;

/** How often the operator is asked again whether an account is suspended (`accounts.status`). */
const STATUS_RECHECK_MS = 30_000;

/** Dynamic Client Registrations an address may make a minute (D167). */
const REGISTRATIONS_PER_MINUTE = 10;

/** The largest version file accepted (per file; an operator's storage limit is WP-30's). */
const MAX_FILE_BYTES = 256 * 1024 * 1024;

const BASE_HEADERS = {
  "cache-control": "no-store",
  "cross-origin-resource-policy": "same-origin",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
} as const;

function send(
  response: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    ...BASE_HEADERS,
    "content-type": "application/json; charset=utf-8",
    "content-length": String(Buffer.byteLength(text)),
    ...headers,
  });
  response.end(text);
}

async function readBody(request: IncomingMessage, limit: number): Promise<Buffer | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > limit) return undefined;
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/** Options for {@link createApi}. */
export interface ApiOptions {
  readonly config: RemoteServerConfig;
  /** The server's own pages on the API origin, in its operator's theme and name (D171). */
  readonly server: ServerPages;
  readonly auth: Authorization;
  readonly log: Log;
  readonly filesDir: string;
  /** The hosted home an account's token names, opened on demand. */
  readonly home: (homeId: string) => Promise<HostedHome>;
  /** Notes a home was used, so it isn't closed while used. */
  readonly touch: (homeId: string) => void;
  /** Told each message a home's binding carried in (relay and sync traffic), for metering. */
  readonly message?: (homeId: string) => void;
  /** Told the bytes a home stored (an upload it hadn't stored before), for metering. */
  readonly stored?: (homeId: string, bytes: number) => void;
  /** The remote MCP endpoint (`/mcp`, INTERFACES §18.8). */
  readonly mcp?: RemoteMcp;
  /** The authorization server's browser pages (sign-in, consent, viewer sign-in). */
  readonly authorize: Authorize;
  /** Its clients, for Dynamic Client Registration. */
  readonly clients: Clients;
  /**
   * Where a request comes from, and the rate its registrations count against (D167): Dynamic
   * Client Registration takes no credential, so each address may register a few clients a minute.
   * The same addresses and rates count device codes started and wrong codes entered (MT-08).
   */
  readonly registrations?: {
    readonly addresses: ClientAddresses;
    readonly rates: RateLimiter;
  };
  /** What the server holds and does for anyone, at most (MT-08); the defaults without it. */
  readonly bounds?: ServerBounds;
  /** The operator module: its `accounts.authenticate` admits credentials it issued. */
  readonly operator?: Operator;
  /** Whether the operator suspended a home: its bindings and uploads are refused (D165 item 9). */
  readonly suspended?: (homeId: string) => boolean;
  /** How often an open binding's token and grant are checked; tests shorten it. */
  readonly recheckMs?: number;
}

/** The API origin's request and upgrade handlers. */
export interface Api {
  request(request: IncomingMessage, response: ServerResponse, path: string): Promise<void>;
  upgrade(request: IncomingMessage, socket: Duplex, head: Buffer, path: string): void;
  /** Closes every binding of a home now (a suspension or a move, 4403). */
  closeHome(homeId: string): void;
  close(): void;
}

/** The development identity provider, when the configuration names one (§18.5, WP-29). */
function developmentProvider(
  config: RemoteServerConfig,
): { id: string; label: string } | undefined {
  const provider = config.identityProviders?.find((candidate) => candidate.kind === "development");
  return provider ? { id: provider.id, label: provider.label ?? "Development sign-in" } : undefined;
}

/** Creates the API origin. */
export function createApi(options: ApiOptions): Api {
  const { config, auth, log } = options;
  const apiOrigin = config.apiOrigin;
  const pages = createApiPages(options.server, options.server.name);
  /** Sends one of the API origin's pages: themed, no script, its forms posting here only. */
  const page = (
    response: ServerResponse,
    status: number,
    text: string,
    extra: Record<string, string> = {},
  ): void => {
    response.writeHead(status, {
      ...BASE_HEADERS,
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": themePageCsp(options.server.pages, "'none'", "'self'"),
      "x-frame-options": "DENY",
      // The device page posts its own form, whose `Origin` the server checks: under `no-referrer`
      // browsers send `Origin: null` for a form's POST, so this page sends origins to itself only.
      "referrer-policy": "same-origin",
      ...extra,
    });
    response.end(text);
  };
  /** How long ago a machine asked, as the device page says it (MT-08). */
  const askedAgo = (askedAt: number): string => {
    const minutes = Math.floor(Math.max(0, Date.now() - askedAt) / 60_000);
    return minutes < 1 ? API_PAGE_WORDS.askedJustNow : API_PAGE_WORDS.askedMinutesAgo(minutes);
  };
  const deviceBounds = options.bounds ?? DEFAULT_BOUNDS;
  /**
   * Wrong device codes are counted per client address and per signed-in account, and past the
   * bound the page takes no code at all until the window allows one (MT-08): a code is 8 letters,
   * and nothing else stops guessing. Every attempt takes a token; one naming a live code gets it
   * back (`settle`), so only wrong codes count.
   */
  const guessGate = (
    request: IncomingMessage,
    accountId: string | undefined,
  ):
    | {
        readonly ok: true;
        readonly settle: (outcome: { readonly ok: boolean; readonly unknown?: true }) => void;
      }
    | {
        readonly ok: false;
        readonly message: string;
        readonly headers: Record<string, string>;
      } => {
    if (!options.registrations) return { ok: true, settle: () => undefined };
    const { addresses, rates } = options.registrations;
    const rate = deviceBounds.deviceCodeGuesses;
    const wanted = [
      { key: `device-guess-ip:${addresses.keyOf(addresses.of(request))}`, rate },
      ...(accountId !== undefined ? [{ key: `device-guess-account:${accountId}`, rate }] : []),
    ];
    const taken = rates.takeAll(wanted);
    if (!taken.ok) {
      const minutes = Math.max(1, Math.ceil(taken.retryAfterS / 60));
      log.warn("auth.device_guesses", { retryAfterS: taken.retryAfterS });
      return {
        ok: false,
        message: `Too many wrong codes were entered here. Try again in ${minutes === 1 ? "a minute" : `${minutes} minutes`}.`,
        headers: { "retry-after": String(taken.retryAfterS) },
      };
    }
    return {
      ok: true,
      settle: (outcome) => {
        if (outcome.ok || outcome.unknown !== true) rates.refundAll(wanted);
      },
    };
  };
  const devicePage = (
    response: ServerResponse,
    options: {
      readonly code: string;
      readonly provider: { id: string; label: string } | undefined;
      readonly message?: string;
      readonly done?: boolean;
      readonly fromLink?: boolean;
    },
  ): string =>
    options.done
      ? pages.deviceDone(pageRequest(response), options.message ?? "")
      : pages.deviceForm(pageRequest(response), {
          code: options.code,
          message: options.message,
          development: options.provider,
          fromLink: options.fromLink === true,
        });
  const sockets = new WebSocketServer({
    noServer: true,
    // A binding message is bounded by the server's own setting, never the protocol's whole line
    // limit: a frame is held whole before it is read, so one connection holds no more (MT-08).
    maxPayload: Math.min(MAX_FRAME_BYTES, options.bounds?.bindingFrameBytes ?? MAX_FRAME_BYTES),
    perMessageDeflate: false,
    handleProtocols: (protocols) =>
      protocols.has(BINDING_SUBPROTOCOL) ? BINDING_SUBPROTOCOL : false,
  });
  const bindings = new Set<WebSocket>();
  /** The account each open binding acts for, to bound how many one account holds (MT-08). */
  const bindingAccounts = new Map<WebSocket, string>();
  /**
   * Upgrades admitted but not yet open, per account (MT-08): counted with the open bindings, so
   * upgrades that arrive together can't all pass the bound before any of them opens.
   */
  const bindingsOpening = new Map<string, number>();
  const bindingHomes = new Map<WebSocket, string>();

  /**
   * Whether the device page offers the development provider's form (D166 item 4): only while it is
   * the one provider a sign-in may use now, none other configured and none the operator supplies.
   * The page's GET and its POST judge by this one rule.
   */
  const devFormOffered = async (): Promise<boolean> => {
    const development = developmentProvider(config);
    if (development === undefined) return false;
    const offered = await options.authorize.providers();
    return offered.length === 1 && offered[0]?.id === development.id;
  };

  /**
   * The operator's word on accounts (`accounts.status`, §18.6), asked at most every 30 s per
   * account and written into the directory, so a suspension reaches every grant: its refreshes, its
   * bindings, its MCP calls (Fable review of WP-30, 6). An operator that doesn't answer leaves the
   * last word standing.
   */
  const statusAsked = new Map<string, number>();
  const accountStanding = async (accountId: string): Promise<"active" | "suspended"> => {
    if (options.operator?.has.status === true) {
      const last = statusAsked.get(accountId);
      const every = Math.min(STATUS_RECHECK_MS, options.recheckMs ?? STATUS_RECHECK_MS);
      if (last === undefined || Date.now() - last >= every) {
        statusAsked.set(accountId, Date.now());
        if (statusAsked.size > 10_000)
          statusAsked.delete(statusAsked.keys().next().value as string);
        const said = await options.operator.status(accountId);
        if (said !== undefined) auth.setAccountStatus(accountId, said);
      }
    }
    return auth.accountStatus(accountId);
  };

  /**
   * Whether an authenticated caller may act now: its home not suspended by the operator, its
   * account not suspended (D165 item 9). One place for `/host`, `/files`, `/mcp` and `/link`
   * (Fable review of WP-30, 1).
   */
  const standing = async (who: Authenticated): Promise<Diagnostic | undefined> => {
    if (options.suspended?.(who.homeId) || (await accountStanding(who.accountId)) === "suspended") {
      return createDiagnostic("MOSTRA_REMOTE_HOME_SUSPENDED", {
        message: "This account's pages are suspended by the server's operator.",
      });
    }
    return undefined;
  };

  /**
   * The account a bearer token names for one resource (`host`, `files` or `mcp`): a token this
   * server issued for exactly that audience (RFC 8707; a token for `/mcp` opens no binding), or a
   * credential the operator issued (`accounts.authenticate`, §18.6); or why it may not act now.
   */
  const bearer = async (
    request: IncomingMessage,
    resource: CredentialResource,
  ): Promise<Authenticated | { readonly refused: Diagnostic } | undefined> => {
    const header = request.headers.authorization ?? "";
    const match = /^bearer\s+(\S+)$/i.exec(header);
    if (!match) return undefined;
    const token = match[1] as string;
    const audience = `${apiOrigin}/${resource === "files" ? "host" : resource}`;
    const issued = auth.authenticate(token);
    let who: Authenticated | undefined;
    if (issued) {
      if (issued.resource !== audience) return undefined;
      who = issued;
    } else {
      if (!options.operator?.has.authenticate) return undefined;
      const credential = await options.operator.authenticate(token, resource);
      if (!credential?.scope.includes("mostra")) return undefined;
      who = auth.credentialSession({
        account: credential.account,
        subject: credential.subject ?? "default",
        resource: audience,
        // Only the binding links an instance; a key used on /mcp or /files names none.
        link: resource === "host",
      });
    }
    const refused = await standing(who);
    return refused ? { refused } : who;
  };

  const unauthorized = (response: ServerResponse, message: string): void =>
    send(
      response,
      401,
      { code: "MOSTRA_REMOTE_LOGIN_FAILED", message },
      {
        "www-authenticate": `Bearer resource_metadata="${apiOrigin}/.well-known/oauth-protected-resource/host"`,
      },
    );

  /**
   * RFC 8414 metadata (INTERFACES §18.5): Client ID Metadata Documents with `none` among the token
   * endpoint's methods, which Claude needs before it uses one, Dynamic Client Registration as the
   * fallback, PKCE S256, `iss` in responses, and `offline_access` for rotating refresh tokens.
   */
  const metadata = () => ({
    issuer: apiOrigin,
    authorization_endpoint: `${apiOrigin}/oauth/authorize`,
    token_endpoint: `${apiOrigin}/oauth/token`,
    registration_endpoint: `${apiOrigin}/oauth/register`,
    device_authorization_endpoint: `${apiOrigin}/oauth/device`,
    revocation_endpoint: `${apiOrigin}/oauth/revoke`,
    // Signing out (MT-06): OpenID Connect RP-Initiated Logout 1.0's name for it.
    end_session_endpoint: `${apiOrigin}${SIGNOUT_PATH}`,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: [
      "authorization_code",
      "refresh_token",
      "urn:ietf:params:oauth:grant-type:device_code",
    ],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
    scopes_supported: ["mostra", "offline_access"],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
    // `prompt=login` and `prompt=consent` (MT-06); any other value is refused.
    prompt_values_supported: [...PROMPT_VALUES],
  });

  const sessionDevicePage = (
    response: ServerResponse,
    code: string,
    signed: BrowserSession,
    fromLink = false,
    message?: string,
  ): string =>
    pages.deviceForm(pageRequest(response), {
      code,
      fromLink,
      message,
      signedIn: {
        name: auth.accountName(signed.accountId).name ?? API_PAGE_WORDS.yourAccount,
        csrf: options.authorize.csrf(signed.hash, "device"),
        // "Signed in as Ada · Sign out", back to this page to sign in as someone else (MT-06).
        signOut: options.authorize.signedIn(
          signed,
          `/device${code !== "" ? `?user_code=${encodeURIComponent(code)}` : ""}`,
        ),
      },
    });

  const form = async (request: IncomingMessage): Promise<URLSearchParams | undefined> => {
    const type = request.headers["content-type"] ?? "";
    if (!type.startsWith("application/x-www-form-urlencoded")) return undefined;
    const body = await readBody(request, 64 * 1024);
    return body === undefined ? undefined : new URLSearchParams(body.toString("utf8"));
  };

  const upload = async (
    request: IncomingMessage,
    response: ServerResponse,
    sha: string,
  ): Promise<void> => {
    const who = await bearer(request, "files");
    if (!who) {
      unauthorized(response, "Version files need the binding's access token.");
      return;
    }
    if ("refused" in who) {
      send(response, 403, who.refused);
      return;
    }
    const home = await options.home(who.homeId);
    options.touch(who.homeId);
    // A file is accepted only for a pending push of this home that names it as missing, so no
    // home stores bytes nobody asked for, nor learns what another home holds (§18.2).
    const declared = home.wanted(sha);
    if (declared === undefined) {
      send(response, 409, {
        code: "MOSTRA_HOME_INTEGRITY",
        message: "No pending push of this home names that file as missing.",
      });
      return;
    }
    /** Refuses the upload and closes its connection once the answer is out: the rest isn't read. */
    const refuseUpload = (status: number, message: string): void => {
      response.once("finish", () => request.destroy());
      send(response, status, { code: "MOSTRA_HOME_INTEGRITY", message }, { connection: "close" });
    };
    const sizeMessage = "The file's bytes aren't the size its push gave them.";
    // A body announced at another size than its push gave is refused before any byte is read.
    const announced = request.headers["content-length"];
    if (announced !== undefined && Number(announced) !== declared) {
      refuseUpload(declared > MAX_FILE_BYTES ? 413 : 400, sizeMessage);
      return;
    }
    const target = join(options.filesDir, sha);
    const scratch = join(options.filesDir, `.upload-${randomBytes(8).toString("hex")}`);
    const hash = createHash("sha256");
    let size = 0;
    let tooLarge = false;
    await new Promise<void>((resolve, reject) => {
      const out = createWriteStream(scratch, { mode: 0o600 });
      const onData = (chunk: Buffer): void => {
        size += chunk.length;
        // Past the size its push gave it, or the cap: no more of it is read.
        if (size > MAX_FILE_BYTES || size > declared) {
          tooLarge = true;
          request.off("data", onData);
          request.pause();
          out.end(() => resolve());
          return;
        }
        hash.update(chunk);
        out.write(chunk);
      };
      request.on("data", onData);
      request.on("end", () => {
        if (!tooLarge) out.end(() => resolve());
      });
      request.on("error", reject);
      request.on("close", () => out.end(() => resolve()));
    }).catch(() => undefined);
    const shortOrLong = !tooLarge && size !== declared;
    if (tooLarge || shortOrLong || hash.digest("hex") !== sha) {
      await rm(scratch, { force: true });
      refuseUpload(
        tooLarge && size > MAX_FILE_BYTES ? 413 : 400,
        tooLarge || shortOrLong ? sizeMessage : "The bytes don't hash to the file's name.",
      );
      return;
    }
    // Bytes that hash to the name are the file, whoever stored it first: placed in the transaction
    // that records it (MT-08), so the collector never removes it between the two. One already
    // there holds these very bytes and stays as it is: never replaced, which Windows refuses while
    // another request reads it. The upload's own copy goes either way.
    try {
      home.uploaded(sha, size, () => {
        if (!existsSync(target)) renameSync(scratch, target);
      });
    } finally {
      await rm(scratch, { force: true });
    }
    options.stored?.(who.homeId, size);
    send(response, 201, { sha256: sha, size });
  };

  return {
    async request(request, response, path) {
      const method = request.method ?? "GET";
      if (method === "GET" && path === "/.well-known/oauth-authorization-server") {
        send(response, 200, metadata());
        return;
      }
      if (await options.authorize.handle(request, response, path)) return;
      if (method === "GET" && path === "/.well-known/oauth-protected-resource/mcp") {
        send(response, 200, {
          resource: `${apiOrigin}/mcp`,
          authorization_servers: [apiOrigin],
          scopes_supported: ["mostra"],
          bearer_methods_supported: ["header"],
          resource_name: "Mostra",
        });
        return;
      }
      if (method === "POST" && path === "/link") {
        // What a binding's credential links (D167): the account, the instance link it binds and
        // whether that instance is the account's default; `default=1` makes it so. A person's
        // device-grant token and an operator-issued key alike, for the binding's own resource.
        const who = await bearer(request, "host");
        if (who && "refused" in who) {
          send(response, 403, who.refused);
          return;
        }
        if (!who || who.linkId === undefined) {
          unauthorized(response, "This credential links no instance on this server.");
          return;
        }
        const body = await form(request);
        // The default is chosen by the person approving a machine on the device page, and by
        // nothing else (MT-08): a credential can't make its own machine where chat apps build.
        if (body?.get("default") === "1") {
          send(response, 400, {
            code: "MOSTRA_HOST_INVALID_PARAMS",
            message:
              "A machine becomes the account's default only when the person approving it chooses so on the device page.",
          });
          return;
        }
        const linked = auth.linkState(who.linkId);
        send(response, 200, {
          account: {
            id: who.accountId,
            ...(who.accountName !== undefined ? { name: who.accountName } : {}),
          },
          instanceId: who.linkId,
          default: linked.default,
        });
        return;
      }
      if (method === "POST" && path === "/oauth/register") {
        // Dynamic Client Registration (RFC 7591): JSON in, the client's record out.
        if (!(request.headers["content-type"] ?? "").startsWith("application/json")) {
          send(response, 400, {
            error: "invalid_client_metadata",
            error_description: "Send JSON.",
          });
          return;
        }
        const body = await readBody(request, 64 * 1024);
        let metadata: unknown;
        try {
          metadata = JSON.parse(body?.toString("utf8") ?? "");
        } catch {
          send(response, 400, {
            error: "invalid_client_metadata",
            error_description: "Send JSON.",
          });
          return;
        }
        // A registration takes no credential: an address registers a few a minute, so nobody fills
        // the directory with clients (each is removed after 30 days unused).
        if (options.registrations) {
          const { addresses, rates } = options.registrations;
          const taken = rates.take(`register:${addresses.keyOf(addresses.of(request))}`, {
            count: REGISTRATIONS_PER_MINUTE,
            perMs: 60_000,
          });
          if (!taken.ok) {
            send(
              response,
              429,
              {
                error: "slow_down",
                error_description: "Too many registrations from this address; try again shortly.",
              },
              { "retry-after": String(taken.retryAfterS) },
            );
            return;
          }
        }
        const registered = options.clients.register(metadata);
        if ("error" in registered && "description" in registered) {
          send(response, 400, {
            error: registered["error"],
            error_description: registered["description"],
          });
          return;
        }
        send(response, 201, registered);
        return;
      }
      if (method === "GET" && path === "/.well-known/oauth-protected-resource/host") {
        send(response, 200, {
          resource: `${apiOrigin}/host`,
          authorization_servers: [apiOrigin],
          scopes_supported: ["mostra"],
        });
        return;
      }
      if (method === "POST" && path === "/oauth/device") {
        const body = await form(request);
        if (!body) {
          send(response, 400, { error: "invalid_request", error_description: "Send a form." });
          return;
        }
        // A device code takes no credential: each address starts a few a minute (MT-08), and the
        // server holds a bounded number waiting (`Authorization.device`).
        if (options.registrations) {
          const { addresses, rates } = options.registrations;
          const taken = rates.take(
            `device-ip:${addresses.keyOf(addresses.of(request))}`,
            deviceBounds.deviceCodesPerIp,
          );
          if (!taken.ok) {
            send(
              response,
              429,
              {
                error: "slow_down",
                error_description:
                  "Too many sign-ins started from this address; try again shortly.",
              },
              { "retry-after": String(taken.retryAfterS) },
            );
            return;
          }
        }
        const answer = auth.device(body);
        if ("error" in answer && typeof answer["status"] === "number") {
          const failed = answer as unknown as {
            status: number;
            error: string;
            description: string;
          };
          send(response, failed.status, {
            error: failed.error,
            error_description: failed.description,
          });
          return;
        }
        send(response, 200, answer);
        return;
      }
      if (method === "POST" && path === "/oauth/token") {
        const body = await form(request);
        if (!body) {
          send(response, 400, { error: "invalid_request", error_description: "Send a form." });
          return;
        }
        // A refresh asks the operator's word on its account first: a suspended account refreshes
        // nothing, and one the operator lifted refreshes again (`accounts.status`, §18.6).
        if (body.get("grant_type") === "refresh_token") {
          const account = auth.refreshAccount(body.get("refresh_token") ?? "");
          if (account !== undefined) await accountStanding(account);
        }
        const answer = auth.token(body);
        if ("error" in answer) {
          send(response, answer.status, {
            error: answer.error,
            error_description: answer.description,
          });
          return;
        }
        send(response, 200, answer);
        return;
      }
      if (method === "POST" && path === "/oauth/revoke") {
        const body = await form(request);
        if (body) auth.revoke(body);
        send(response, 200, {});
        return;
      }
      if (method === "POST" && path === APPEARANCE_PATH) {
        // A person's light-or-dark choice (D171): kept in a cookie of this origin, from this
        // origin's own pages only, then back to the page it was made on.
        const body = request.headers.origin === apiOrigin ? await form(request) : undefined;
        const chosen = body?.get("appearance");
        const next = body?.get("next") ?? "/";
        // A path of this origin only: one a browser reads as another origin goes nowhere (MT-06).
        const back = localPath(next) ?? "/";
        response.writeHead(303, {
          ...BASE_HEADERS,
          location: back,
          ...(chosen === "light" || chosen === "dark" || chosen === "system"
            ? { "set-cookie": appearanceCookie(chosen, apiOrigin.startsWith("https:")) }
            : {}),
        });
        response.end();
        return;
      }
      if (path === "/device") {
        const provider = developmentProvider(config);
        const signed = options.authorize.sessionAccount(request);
        if (method === "GET") {
          const code = new URL(request.url ?? "/", apiOrigin).searchParams.get("user_code") ?? "";
          // A code that came in the link: anyone can send one, so the page warns (MT-08).
          const fromLink = code !== "";
          if (signed) {
            page(response, 200, sessionDevicePage(response, code, signed, fromLink));
            return;
          }
          // Real providers sign the person in first; the development one asks on this page, when it
          // is the only one: none other configured, and no operator that supplies its own (D167).
          if (!(await devFormOffered())) {
            await options.authorize.signInPage(
              response,
              `/device?user_code=${encodeURIComponent(code)}`,
            );
            return;
          }
          page(response, 200, devicePage(response, { code, provider, fromLink }));
          return;
        }
        // The body is read once, for either form.
        let posted: URLSearchParams | undefined;
        if (method === "POST" && signed && request.headers.origin === apiOrigin) {
          const body = await form(request);
          posted = body;
          const decision = body?.get("session_decision");
          if (body && decision !== null && decision !== undefined) {
            const code = body.get("user_code") ?? "";
            if (body.get("csrf") !== options.authorize.csrf(signed.hash, "device")) {
              page(
                response,
                403,
                devicePage(response, {
                  code: "",
                  provider,
                  message: "This form must be sent from this page.",
                }),
              );
              return;
            }
            const approve = decision === "approve";
            const gate = guessGate(request, signed.accountId);
            if (!gate.ok) {
              page(
                response,
                429,
                sessionDevicePage(response, "", signed, false, gate.message),
                gate.headers,
              );
              return;
            }
            if (decision === "check") {
              // The second step: the machine that asked, named, before anything is approved.
              const pending = auth.pendingCode(code);
              gate.settle(pending);
              if (!pending.ok) {
                page(
                  response,
                  400,
                  sessionDevicePage(response, code, signed, false, pending.reason),
                );
                return;
              }
              page(
                response,
                200,
                pages.deviceConfirm(pageRequest(response), {
                  code,
                  machine: pending.name,
                  ago: askedAgo(pending.askedAt),
                  who: auth.accountName(signed.accountId).name ?? API_PAGE_WORDS.yourAccount,
                  askedDefault: pending.askedDefault,
                  signedIn: {
                    csrf: options.authorize.csrf(signed.hash, "device"),
                    signOut: options.authorize.signedIn(signed, "/device"),
                  },
                }),
              );
              return;
            }
            const decided = auth.decideFor({
              code,
              approve,
              // Only the person's own tick makes the machine the account's default (MT-08).
              makeDefault: approve && body.get("default") === "1",
              accountId: signed.accountId,
            });
            gate.settle(decided);
            page(
              response,
              decided.ok ? 200 : 400,
              devicePage(response, {
                code,
                provider,
                ...(decided.ok
                  ? {
                      done: true,
                      message: approve
                        ? "The machine is linked to your account."
                        : "The sign-in was refused.",
                    }
                  : { message: decided.reason }),
              }),
            );
            return;
          }
        }
        if (method === "POST") {
          // The page's own form only: a cross-site form post approves nothing.
          if (request.headers.origin !== apiOrigin) {
            page(
              response,
              403,
              devicePage(response, {
                code: "",
                provider,
                message: "This form must be sent from this page.",
              }),
            );
            return;
          }
          const body = posted ?? (await form(request));
          const code = body?.get("user_code") ?? "";
          const name = (body?.get("name") ?? "").trim().slice(0, 64);
          // Only where the page offers the development form: a server with real providers, or an
          // operator's, signs people in through them alone (Fable review of WP-30, 5).
          if (
            !body ||
            !provider ||
            !(await devFormOffered()) ||
            body.get("provider") !== provider.id ||
            name === ""
          ) {
            page(
              response,
              400,
              devicePage(response, { code, provider, message: "Enter the code and your name." }),
            );
            return;
          }
          const approve = body.get("decision") === "approve";
          const gate = guessGate(request, undefined);
          if (!gate.ok) {
            page(
              response,
              429,
              devicePage(response, { code: "", provider, message: gate.message }),
              gate.headers,
            );
            return;
          }
          // The code first, read only: a made-up code resolves nobody, makes no account and asks
          // the operator nothing (second Fable review of WP-30, 5).
          const pending = auth.pendingCode(code);
          gate.settle(pending);
          if (pending.ok && body.get("decision") === "check") {
            // The second step: the machine that asked, named, before anything is approved (MT-08).
            page(
              response,
              200,
              pages.deviceConfirm(pageRequest(response), {
                code,
                machine: pending.name,
                ago: askedAgo(pending.askedAt),
                who: name,
                askedDefault: pending.askedDefault,
                development: { id: provider.id, name },
              }),
            );
            return;
          }
          if (!pending.ok) {
            page(response, 400, devicePage(response, { code, provider, message: pending.reason }));
            return;
          }
          // The typed name is an identity like any provider's: the operator's `accounts.resolve`
          // decides its account, its refusals, suspensions and first steps (D165 item 9).
          const identity = { provider: provider.id, subject: name.toLowerCase(), name };
          let decided: { readonly ok: true } | { readonly ok: false; readonly reason: string };
          if (!approve) decided = auth.decide({ code, approve: false, identity });
          else {
            const account = await auth.resolveAccount(identity, 0);
            if (account.kind !== "account") {
              const reason =
                account.kind === "unavailable"
                  ? "Sign-in is unavailable for a moment; try again shortly."
                  : account.kind === "refused"
                    ? account.message
                    : account.kind === "suspended"
                      ? "This account is suspended."
                      : "This server asks for a step before a first sign-in, which the development sign-in can't take.";
              page(
                response,
                account.kind === "unavailable" ? 503 : 403,
                devicePage(response, { code, provider, message: reason }),
              );
              return;
            }
            decided = auth.decideFor({
              code,
              approve: true,
              // Only the person's own tick makes the machine the account's default (MT-08).
              makeDefault: body.get("default") === "1",
              accountId: account.accountId,
            });
          }
          if (!decided.ok) {
            page(response, 400, devicePage(response, { code, provider, message: decided.reason }));
            return;
          }
          page(
            response,
            200,
            devicePage(response, {
              code,
              provider,
              done: true,
              message: approve
                ? "The machine is linked to your account."
                : "The sign-in was refused.",
            }),
          );
          return;
        }
      }
      if (path === "/mcp" && options.mcp) {
        const who = await bearer(request, "mcp");
        const challenge = `Bearer resource_metadata="${apiOrigin}/.well-known/oauth-protected-resource/mcp"`;
        if (!who) {
          // A 401 with resource_metadata is how an MCP client finds the authorization server
          // (RFC 9728; Claude starts sign-in only from it).
          send(
            response,
            401,
            { error: "invalid_token", error_description: "Sign in to use Mostra here." },
            { "www-authenticate": challenge },
          );
          return;
        }
        if ("refused" in who) {
          send(response, 403, who.refused);
          return;
        }
        if (!who.scope.split(" ").includes("mostra")) {
          send(
            response,
            403,
            { error: "insufficient_scope", error_description: "The token lacks the mostra scope." },
            { "www-authenticate": `${challenge}, error="insufficient_scope", scope="mostra"` },
          );
          return;
        }
        await options.mcp.handle(request, response, who);
        return;
      }
      const file = /^\/files\/([0-9a-f]{64})$/.exec(path);
      if (file && method === "PUT") {
        await upload(request, response, file[1] as string);
        return;
      }
      send(response, 404, {
        code: "MOSTRA_HYGIENE_NOT_SERVED",
        message: "Nothing is served at this path.",
      });
    },

    upgrade(request, socket, head, path) {
      const refuse = (status: number, text: string, extra = ""): void => {
        socket.end(
          `HTTP/1.1 ${status} ${text}\r\nconnection: close\r\ncontent-length: 0\r\n${extra}\r\n`,
        );
      };
      if (path !== "/host") {
        refuse(404, "Not Found");
        return;
      }
      void bearer(request, "host").then(
        (who) => upgradeFor(who),
        (error: unknown) => {
          log.error("binding.auth_failed", { error });
          refuse(503, "Service Unavailable");
        },
      );
      const upgradeFor = (
        who: Authenticated | { readonly refused: Diagnostic } | undefined,
      ): void => {
        if (who && "refused" in who) {
          refuse(403, "Forbidden");
          return;
        }
        if (!who) {
          refuse(
            401,
            "Unauthorized",
            `www-authenticate: Bearer resource_metadata="${apiOrigin}/.well-known/oauth-protected-resource/host"\r\n`,
          );
          return;
        }
        // An account holds a bounded number of bindings at once (MT-08): its machines, each with
        // one, and a reconnect's overlap; past it a new one is refused before anything is held.
        const held =
          [...bindingAccounts.values()].filter((account) => account === who.accountId).length +
          (bindingsOpening.get(who.accountId) ?? 0);
        if (held >= (options.bounds?.bindingsPerAccount ?? Number.POSITIVE_INFINITY)) {
          log.warn("binding.too_many", { home: who.homeId, held });
          refuse(429, "Too Many Requests", "retry-after: 30\r\n");
          return;
        }
        // The slot is taken now, in the same turn as the check, and given back once the binding
        // opens (it counts as open from then on) or its upgrade ends any other way.
        bindingsOpening.set(who.accountId, (bindingsOpening.get(who.accountId) ?? 0) + 1);
        let opening = true;
        const opened = (): void => {
          if (!opening) return;
          opening = false;
          const left = (bindingsOpening.get(who.accountId) ?? 1) - 1;
          if (left > 0) bindingsOpening.set(who.accountId, left);
          else bindingsOpening.delete(who.accountId);
        };
        socket.once("close", opened);
        void options.home(who.homeId).then(
          (home) => {
            sockets.handleUpgrade(request, socket, head, (ws) => {
              opened();
              bindings.add(ws);
              bindingAccounts.set(ws, who.accountId);
              bindingHomes.set(ws, who.homeId);
              let expiresAt = who.expiresAt;
              const attributes = {
                accountId: who.accountId,
                grantId: who.grantId,
                homeId: who.homeId,
                linkId: who.linkId,
                replaceToken: (next: number) => {
                  expiresAt = next;
                },
              };
              // The binding ends at its token's expiry unless refreshed in band (`remote/token`), and
              // within 60 s of the grant's revocation or the account's suspension (§18.2).
              const watch = setInterval(
                () => {
                  if (Date.now() >= expiresAt) {
                    log.info("binding.token_expired", { home: who.homeId });
                    ws.close(4401, "token expired");
                  } else if (who.grantId.startsWith("credential:")) {
                    // An operator's credential: the operator is asked again; a key it revoked, or
                    // an account it suspended, closes the binding within the bound.
                    void bearer(request, "host").then(
                      (still) => {
                        if (!still || "refused" in still) {
                          log.info("binding.credential_revoked", { home: who.homeId });
                          ws.close(4403, "credential revoked");
                        } else expiresAt = still.expiresAt;
                      },
                      () => undefined,
                    );
                  } else if (!auth.grantLive(who.grantId)) {
                    log.info("binding.grant_revoked", { home: who.homeId });
                    ws.close(4403, "grant revoked");
                  } else {
                    // The operator may have suspended the account since: asked within the bound.
                    void standing(who).then(
                      (refused) => {
                        if (refused) {
                          log.info("binding.account_suspended", { home: who.homeId });
                          ws.close(4403, "account suspended");
                        }
                      },
                      () => undefined,
                    );
                  }
                },
                Math.min(GRANT_RECHECK_MS, options.recheckMs ?? GRANT_RECHECK_MS),
              );
              watch.unref();
              ws.once("close", () => {
                clearInterval(watch);
                bindings.delete(ws);
                bindingHomes.delete(ws);
                bindingAccounts.delete(ws);
              });
              // Only frames that carry work count: the heartbeat keeps the connection, never the home
              // open, nor the operator's relay messages (#251).
              ws.on("message", (frame, binary) => {
                if (!binary && keepsAliveOnly(frame.toString())) return;
                options.touch(who.homeId);
                options.message?.(who.homeId);
              });
              serveWebSocket(home.protocol, ws, { attributes, log });
              log.info("binding.opened", { home: who.homeId, link: who.linkId });
            });
          },
          (error: unknown) => {
            opened();
            log.error("binding.home_failed", { home: who.homeId, error });
            refuse(503, "Service Unavailable");
          },
        );
      };
    },

    closeHome(homeId) {
      for (const [ws, home] of bindingHomes) {
        if (home === homeId) ws.close(4403, "home unavailable");
      }
    },

    close() {
      for (const ws of bindings) ws.terminate();
      sockets.close();
    },
  };
}
