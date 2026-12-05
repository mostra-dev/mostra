/**
 * The authorization server's clients (INTERFACES §18.5; VERIFIED_FACTS, WP-30): first-party ones
 * (the CLI, and one hosted shell per user-content domain), clients that registered through Dynamic
 * Client Registration (RFC 7591, deprecated by the MCP specification and still Claude's fallback),
 * and clients named by a Client ID Metadata Document: an `https` URL with a path whose document the
 * server fetches.
 *
 * A metadata document is fetched over `https` only, from a public address only: the name is
 * resolved once, every address it gives must be public (no loopback, private, link-local,
 * unique-local, carrier-grade NAT, multicast, reserved or cloud metadata address), and the request
 * goes to the address that was checked, so a second resolution can't move it (DNS rebinding). No
 * redirect is followed; at most 64 KiB, within 5 s; the document's `client_id` must equal its URL;
 * it is cached as its `Cache-Control` allows (at least a minute, at most a day).
 *
 * A redirect URI matches exactly, except that the port is ignored for `http://127.0.0.1`,
 * `http://[::1]` and `http://localhost` (RFC 8252 §7.3; Claude Code's loopback callback). A client
 * may also name where a sign-out sends the person back (`post_logout_redirect_uris`, MT-06), each
 * registrable as a redirect URI is and matched exactly.
 */
import { randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import type { LookupFunction } from "node:net";
import { isIP } from "node:net";
import type { Ledger } from "../ledger/index.ts";
import type { Environment, Log } from "../log.ts";
import { forbiddenAddress } from "../net/index.ts";

/** The largest metadata document read. */
const MAX_DOCUMENT_BYTES = 64 * 1024;
/** How long fetching one may take. */
const FETCH_TIMEOUT_MS = 5_000;
/** Registered clients unused this long are removed (INTERFACES §18.5). */
const UNUSED_CLIENT_MS = 30 * 24 * 60 * 60 * 1000;

/** What the server knows of a client. */
export interface OAuthClient {
  readonly id: string;
  readonly kind: "metadata" | "registered" | "shell" | "cli";
  readonly name: string;
  readonly redirectUris: readonly string[];
  /**
   * Where a sign-out it asks for may send the person back to (`post_logout_redirect_uris`, OpenID
   * Connect RP-Initiated Logout 1.0 §3.1, MT-06): matched exactly, as RP-Initiated Logout requires;
   * none for a client that registered none.
   */
  readonly postLogoutRedirectUris: readonly string[];
  /**
   * Who stands behind its name: the server itself (`first-party`: the CLI and the hosted shells),
   * the server's operator (`operator`: a metadata-document client `operatorClients` names, called
   * by the name the operator gives it, MT-05), or nobody (`self-named`: a name the client states
   * about itself, never checked).
   */
  readonly trust: ClientTrust;
}

/** Who stands behind a client's name (see {@link OAuthClient.trust}). */
export type ClientTrust = "first-party" | "operator" | "self-named";

/** A refusal of a client, as an OAuth error. */
export interface ClientRefusal {
  readonly error:
    | "invalid_client"
    | "invalid_request"
    | "invalid_redirect_uri"
    | "invalid_client_metadata";
  readonly description: string;
}

/** Whether a redirect URI a request names is one the client's list allows. */
export function redirectAllowed(registered: readonly string[], asked: string): boolean {
  if (registered.includes(asked)) return true;
  let url: URL;
  try {
    url = new URL(asked);
  } catch {
    return false;
  }
  const loopback =
    url.protocol === "http:" &&
    (url.hostname === "127.0.0.1" || url.hostname === "[::1]" || url.hostname === "localhost");
  if (!loopback) return false;
  return registered.some((entry) => {
    try {
      const known = new URL(entry);
      return (
        known.protocol === "http:" &&
        known.hostname === url.hostname &&
        known.pathname === url.pathname &&
        known.search === url.search
      );
    } catch {
      return false;
    }
  });
}

/** Whether a redirect URI may be registered at all: https, or http on a loopback name. */
function redirectRegistrable(uri: string): boolean {
  try {
    const url = new URL(uri);
    if (url.hash !== "") return false;
    if (url.protocol === "https:") return true;
    return (
      url.protocol === "http:" &&
      (url.hostname === "127.0.0.1" || url.hostname === "[::1]" || url.hostname === "localhost")
    );
  } catch {
    return false;
  }
}

/** The addresses in a client's list that may be registered (as {@link redirectRegistrable}). */
function registrable(list: unknown): string[] {
  return Array.isArray(list)
    ? list
        .filter((uri): uri is string => typeof uri === "string" && redirectRegistrable(uri))
        .slice(0, 10)
    : [];
}

/** Options for {@link createClients}. */
export interface ClientsOptions {
  readonly directory: Ledger;
  readonly log: Log;
  readonly env: Environment;
  readonly now?: () => number;
  /**
   * Whether an origin is a hosted shell's (a domain's apex, or a host an operator supplies): each
   * is a first-party public client, `<origin>/_mostra/signin`.
   */
  readonly isShellOrigin: (origin: string) => boolean;
  /**
   * The metadata-document clients the operator vouches for (`operatorClients`, MT-05): each is
   * still fetched and checked as any other, then named as the operator names it.
   */
  readonly operatorClients?: readonly { readonly clientId: string; readonly name: string }[];
}

/** The authorization server's clients. */
export interface Clients {
  /** A client by its ID: first-party, registered, or fetched from its metadata document. */
  find(clientId: string): Promise<OAuthClient | ClientRefusal>;
  /** Dynamic Client Registration (RFC 7591): the client's answer, or a refusal. */
  register(metadata: unknown): Record<string, unknown> | ClientRefusal;
  /** Notes a client was used, so an unused registration can be removed after 30 days. */
  used(clientId: string): void;
  /** The client ID of a domain's hosted shell. */
  shellClientId(shellOrigin: string): string;
  /**
   * The origin of a client's own pages, as a browser's `Origin` names it: its metadata document's
   * origin (MT-06; the operator's own clients sign people out from there). A test's loopback
   * metadata origin (`MOSTRA_TEST_CIMD_ORIGIN`) is its `http:` origin.
   */
  pagesOrigin(client: OAuthClient): string | undefined;
  /**
   * Whether the operator vouches for a client ID (`operatorClients`, MT-05), once normalized: read
   * from the configuration, fetching nothing, so a sign-out from anywhere else is refused before
   * any document is fetched for it (MT-06).
   */
  vouches(clientId: string): boolean;
}

/** Whether a client ID names a metadata document: an https URL with a path. */
export function metadataClientId(clientId: string): URL | undefined {
  try {
    const url = new URL(clientId);
    return url.protocol === "https:" && url.pathname.length > 1 && url.hash === ""
      ? url
      : undefined;
  } catch {
    return undefined;
  }
}

/** The loopback addresses a test's metadata origin may resolve to (`MOSTRA_TEST_CIMD_ORIGIN`). */
const LOOPBACK = new Set(["127.0.0.1", "::1"]);

/** Builds the clients over the directory. */
export function createClients(options: ClientsOptions): Clients {
  const { directory, log } = options;
  const now = options.now ?? (() => Date.now());
  const fetched = new Map<string, { client: OAuthClient; until: number }>();
  const vouched = new Map(
    (options.operatorClients ?? []).map((client) => [client.clientId, client.name] as const),
  );
  // Tests serve a metadata document from loopback over http; only that exact origin, by name.
  const testOrigin = options.env["MOSTRA_TEST_CIMD_ORIGIN"];

  const sweep = (): void => {
    directory.write((db) =>
      db.run(
        "DELETE FROM oauth_client WHERE kind = 'registered' AND COALESCE(last_used_at, created_at) < ? AND id NOT IN (SELECT client_id FROM \"grant\" WHERE revoked_at IS NULL)",
        new Date(now() - UNUSED_CLIENT_MS).toISOString(),
      ),
    );
  };

  /** Fetches a document from a checked public address, with no redirect, bounded. */
  const fetchDocument = (url: URL): Promise<{ status: number; body: string; maxAge: number }> =>
    new Promise((resolve, reject) => {
      const test =
        testOrigin !== undefined && url.origin === testOrigin.replace(/^http:/, "https:");
      // Every address the name has is checked, on the connection that uses it. Node.js asks for
      // all of them (`all: true`, its happy-eyeballs connect) or for one, and expects the answer
      // in the shape it asked for. A test's loopback origin passes the same lookup, with its
      // loopback address allowed, so the tests run this path.
      const pinned: LookupFunction = (hostname, options, callback) => {
        lookup(hostname, { all: true, verbatim: true })
          .then((addresses) => {
            if (addresses.length === 0) throw new Error("no address");
            for (const found of addresses) {
              const allowed = test && LOOPBACK.has(found.address);
              if (!allowed && forbiddenAddress(found.address)) {
                throw new Error(`the name resolves to a non-public address (${found.address})`);
              }
            }
            if ((options as { all?: boolean }).all === true) {
              (callback as unknown as (error: null, list: typeof addresses) => void)(
                null,
                addresses,
              );
              return;
            }
            const chosen = addresses[0] as { address: string; family: number };
            callback(null, chosen.address, chosen.family);
          })
          .catch((error: Error) => callback(error, "", 0));
      };
      const literal = isIP(url.hostname.replace(/^\[|\]$/g, ""));
      if (!test && literal !== 0 && forbiddenAddress(url.hostname.replace(/^\[|\]$/g, ""))) {
        reject(new Error("the document's address isn't public"));
        return;
      }
      const target = test ? new URL(url.href.replace(/^https:/, "http:")) : url;
      const request = (test ? httpRequest : httpsRequest)(
        target,
        {
          method: "GET",
          headers: { accept: "application/json", "user-agent": "mostra-remote-server" },
          timeout: FETCH_TIMEOUT_MS,
          lookup: pinned,
        },
        (response) => {
          let size = 0;
          const chunks: Buffer[] = [];
          response.on("data", (chunk: Buffer) => {
            size += chunk.length;
            if (size > MAX_DOCUMENT_BYTES) {
              request.destroy(new Error("the document is larger than 64 KiB"));
              return;
            }
            chunks.push(chunk);
          });
          response.on("end", () => {
            const cache = String(response.headers["cache-control"] ?? "");
            const age = /max-age=(\d+)/.exec(cache);
            const noStore = /no-store|no-cache/.test(cache);
            resolve({
              status: response.statusCode ?? 0,
              body: Buffer.concat(chunks).toString("utf8"),
              maxAge: noStore ? 60 : Math.min(86_400, Math.max(60, age ? Number(age[1]) : 300)),
            });
          });
          response.on("error", reject);
        },
      );
      const deadline = setTimeout(
        () => request.destroy(new Error("the document took longer than 5 s")),
        FETCH_TIMEOUT_MS,
      );
      request.on("close", () => clearTimeout(deadline));
      request.on("timeout", () => request.destroy(new Error("the document took longer than 5 s")));
      request.on("error", reject);
      request.end();
    });

  const fromDocument = async (url: URL): Promise<OAuthClient | ClientRefusal> => {
    const cached = fetched.get(url.href);
    if (cached && cached.until > now()) return cached.client;
    let answer: { status: number; body: string; maxAge: number };
    try {
      answer = await fetchDocument(url);
    } catch (error) {
      // Why, in the server's log only: the reason can carry what the server's resolver answered
      // (private addresses, which internal names exist), which nobody asking learns (MT-08).
      log.warn("oauth.cimd_refused", { client: url.href, reason: (error as Error).message });
      return {
        error: "invalid_client",
        description:
          "The client's metadata document can't be fetched from this server: it must be served over https from a public address, within 5 s and 64 KiB, without a redirect.",
      };
    }
    if (answer.status !== 200) {
      // A redirect is never followed: the document must be served at its own URL.
      return {
        error: "invalid_client",
        description: `The client's metadata document answered ${answer.status}, not 200.`,
      };
    }
    let document: {
      client_id?: unknown;
      client_name?: unknown;
      redirect_uris?: unknown;
      post_logout_redirect_uris?: unknown;
    };
    try {
      document = JSON.parse(answer.body) as typeof document;
    } catch {
      return { error: "invalid_client", description: "The client's metadata document isn't JSON." };
    }
    if (document.client_id !== url.href) {
      return {
        error: "invalid_client",
        description: "The metadata document's client_id isn't its own URL.",
      };
    }
    const redirects = Array.isArray(document.redirect_uris)
      ? document.redirect_uris.filter(
          (uri): uri is string => typeof uri === "string" && redirectRegistrable(uri),
        )
      : [];
    if (redirects.length === 0) {
      return {
        error: "invalid_client",
        description: "The metadata document names no usable redirect_uris.",
      };
    }
    const client: OAuthClient = {
      id: url.href,
      kind: "metadata",
      name:
        typeof document.client_name === "string" && document.client_name.trim() !== ""
          ? document.client_name.trim().slice(0, 128)
          : url.hostname,
      redirectUris: redirects,
      postLogoutRedirectUris: registrable(document.post_logout_redirect_uris),
      trust: "self-named",
    };
    fetched.set(url.href, { client, until: now() + answer.maxAge * 1000 });
    if (fetched.size > 1_000) fetched.delete(fetched.keys().next().value as string);
    directory.write((db) =>
      db.run(
        `INSERT INTO oauth_client (id, kind, metadata_json, created_at) VALUES (?, 'metadata', ?, ?)
           ON CONFLICT (id) DO UPDATE SET metadata_json = excluded.metadata_json`,
        client.id,
        JSON.stringify({
          client_name: client.name,
          redirect_uris: client.redirectUris,
          post_logout_redirect_uris: client.postLogoutRedirectUris,
        }),
        new Date(now()).toISOString(),
      ),
    );
    return client;
  };

  const shellClientId = (shellOrigin: string): string => `${shellOrigin}/_mostra/signin`;

  return {
    shellClientId,

    vouches(clientId) {
      const url = metadataClientId(clientId);
      return url !== undefined && vouched.has(url.href);
    },

    pagesOrigin(client) {
      const url = client.kind === "metadata" ? metadataClientId(client.id) : undefined;
      if (!url) return undefined;
      // A test's documents come from a loopback origin over http, which the server reads as https.
      if (testOrigin !== undefined && url.origin === testOrigin.replace(/^http:/, "https:")) {
        return testOrigin;
      }
      return url.origin;
    },

    async find(clientId) {
      if (clientId === "mostra-cli") {
        return {
          id: clientId,
          kind: "cli",
          name: "Mostra CLI",
          redirectUris: [],
          postLogoutRedirectUris: [],
          trust: "first-party",
        };
      }
      const suffix = "/_mostra/signin";
      const origin = clientId.endsWith(suffix) ? clientId.slice(0, -suffix.length) : undefined;
      if (origin !== undefined && options.isShellOrigin(origin)) {
        directory.write((db) =>
          db.run(
            "INSERT OR IGNORE INTO oauth_client (id, kind, metadata_json, created_at) VALUES (?, 'shell', ?, ?)",
            clientId,
            JSON.stringify({ client_name: "Mostra" }),
            new Date(now()).toISOString(),
          ),
        );
        return {
          id: clientId,
          kind: "shell",
          name: "Mostra",
          redirectUris: [`${origin}/_mostra/signin`],
          // Where a page's sign-out comes back to, after the API origin's own (MT-06).
          postLogoutRedirectUris: [`${origin}/_mostra/signed-out`],
          trust: "first-party",
        };
      }
      const url = metadataClientId(clientId);
      if (url) {
        const found = await fromDocument(url);
        // The operator's word on whose client this is, over the name the document gives itself.
        const name = "error" in found ? undefined : vouched.get(found.id);
        return name === undefined ? found : { ...(found as OAuthClient), name, trust: "operator" };
      }
      const row = directory.read((db) =>
        db.get<{ metadata_json: string }>(
          "SELECT metadata_json FROM oauth_client WHERE id = ? AND kind = 'registered'",
          clientId,
        ),
      );
      if (!row) return { error: "invalid_client", description: "Unknown client." };
      const metadata = JSON.parse(row.metadata_json) as {
        client_name?: string;
        redirect_uris: string[];
        post_logout_redirect_uris?: string[];
      };
      return {
        id: clientId,
        kind: "registered",
        name: metadata.client_name ?? "An unnamed client",
        redirectUris: metadata.redirect_uris,
        postLogoutRedirectUris: metadata.post_logout_redirect_uris ?? [],
        trust: "self-named",
      };
    },

    register(metadata) {
      sweep();
      const body = (typeof metadata === "object" && metadata !== null ? metadata : {}) as {
        redirect_uris?: unknown;
        post_logout_redirect_uris?: unknown;
        client_name?: unknown;
        token_endpoint_auth_method?: unknown;
        grant_types?: unknown;
      };
      const redirects = Array.isArray(body.redirect_uris)
        ? body.redirect_uris.filter((uri): uri is string => typeof uri === "string")
        : [];
      if (
        redirects.length === 0 ||
        redirects.length > 10 ||
        !redirects.every(redirectRegistrable)
      ) {
        return {
          error: "invalid_redirect_uri",
          description:
            "redirect_uris must list https: addresses, or http: on 127.0.0.1, [::1] or localhost.",
        };
      }
      const signedOut =
        body.post_logout_redirect_uris === undefined
          ? []
          : Array.isArray(body.post_logout_redirect_uris)
            ? body.post_logout_redirect_uris.filter((uri): uri is string => typeof uri === "string")
            : undefined;
      if (
        signedOut === undefined ||
        signedOut.length > 10 ||
        !signedOut.every(redirectRegistrable) ||
        (Array.isArray(body.post_logout_redirect_uris) &&
          signedOut.length !== body.post_logout_redirect_uris.length)
      ) {
        return {
          error: "invalid_client_metadata",
          description:
            "post_logout_redirect_uris must list at most ten https: addresses, or http: on 127.0.0.1, [::1] or localhost.",
        };
      }
      if (
        body.token_endpoint_auth_method !== undefined &&
        body.token_endpoint_auth_method !== "none"
      ) {
        return {
          error: "invalid_client_metadata",
          description:
            "This server registers public clients only (token_endpoint_auth_method none).",
        };
      }
      const name =
        typeof body.client_name === "string" ? body.client_name.trim().slice(0, 128) : undefined;
      const id = `mcl_${randomBytes(16).toString("hex")}`;
      const at = new Date(now());
      directory.write((db) =>
        db.run(
          "INSERT INTO oauth_client (id, kind, metadata_json, created_at, last_used_at) VALUES (?, 'registered', ?, ?, ?)",
          id,
          JSON.stringify({
            client_name: name,
            redirect_uris: redirects,
            ...(signedOut.length > 0 ? { post_logout_redirect_uris: signedOut } : {}),
          }),
          at.toISOString(),
          at.toISOString(),
        ),
      );
      log.info("oauth.client_registered", { client: id });
      return {
        client_id: id,
        client_id_issued_at: Math.floor(at.getTime() / 1000),
        ...(name !== undefined ? { client_name: name } : {}),
        redirect_uris: redirects,
        ...(signedOut.length > 0 ? { post_logout_redirect_uris: signedOut } : {}),
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      };
    },

    used(clientId) {
      directory.write((db) =>
        db.run(
          "UPDATE oauth_client SET last_used_at = ? WHERE id = ?",
          new Date(now()).toISOString(),
          clientId,
        ),
      );
    },
  };
}
