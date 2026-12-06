/**
 * Route declarations (D96): every gateway endpoint declares what it is for (its intent), whether
 * it needs a session, whether it takes a capability token or ticket, and the scope it needs. One
 * runner applies the checks in one order for all of them, so an endpoint a later package adds is
 * behind the same checks by construction:
 *
 * 1. the `Origin` and content type its intent needs (`checkRequest`; the envelope was checked
 *    before routing);
 * 2. the rate limit, on token paths;
 * 3. the session, bound to this origin, with a live token (401, 410): its cookie in cookie mode,
 *    its frame header in worker mode (D70), or a single-use stream ticket on stream routes
 *    (D158 item 5);
 * 4. the session's CSRF token, on mutations;
 * 5. the scope.
 *
 * A route declared without a handler is a browser-protocol path a later package serves
 * (INTERFACES §4): it answers 501 once every check has passed.
 */
import {
  type CapabilityScope,
  checkRequest,
  FRAME_SESSION_HEADER,
  type Refusal,
  type RequestIntent,
  type RequestPolicy,
  refusal,
  SHELL_SESSION_HEADER,
  scopeAllows,
} from "@mostra/protocol";
import type { Pages } from "@mostra/themes";
import type { Context, Hono } from "hono";
import type { Log } from "../log.ts";
import type { Capabilities, ResolvedSession, SessionMode } from "./capabilities.ts";
import {
  cookieValues,
  type HttpEnv,
  headerPairs,
  isRefusal,
  refusalResponse,
  wantsDocument,
} from "./http.ts";

/** What a route needs before its handler runs. */
export interface RouteSpec {
  readonly method: "GET" | "POST";
  /** A Hono path pattern. */
  readonly path: string;
  readonly intent: RequestIntent;
  /** `session`: a session of this origin, for the listener's artifact, is required. */
  readonly auth: "none" | "session";
  /** The route takes a capability token or a frame ticket: failures are rate-limited (D97 item 8). */
  readonly tokenPath?: boolean;
  /**
   * The scope the request needs beyond `view`, from its path parameters. `any-action` means some
   * action scope; the handler checks the exact function (D96).
   */
  readonly scope?: (params: Readonly<Record<string, string>>) => CapabilityScope | "any-action";
  /**
   * An event stream (SSE): refused on a face streams don't pass, and in worker mode without a
   * ticket, so the page long-polls instead (D158 item 5).
   */
  readonly sse?: true;
  /**
   * The route keeps what the viewer sent (a field, a signal, a submission, a run, a comment):
   * refused, before its handler runs, while the listener's home keeps no more (MT-08).
   */
  readonly stores?: true;
  /** Serves the request. Absent: declared for a later package, answered with 501. */
  readonly handler?: (context: RouteContext) => Response | Promise<Response>;
}

/** What a handler receives. */
export interface RouteContext {
  readonly request: Request;
  readonly params: Readonly<Record<string, string>>;
  /** The artifact this request is for; always set on `auth: "session"` routes. */
  readonly artifactId: string | undefined;
  /** The session, for `auth: "session"` routes. */
  readonly session?: ResolvedSession;
  /** Whether the client is navigating (answer with HTML rather than JSON). */
  readonly document: boolean;
  /** The address of the connection's peer: on a face, the tunnel's own process (D158 item 2). */
  readonly remote: string | undefined;
  /**
   * Who the client is, for its limits: on a remote server its address as its trusted proxies name
   * it (the forwarded address read from the right, D165 item 13), keyed by `ipv6Prefix` for IPv6
   * (MT-08); elsewhere the connection's peer.
   */
  readonly client: string | undefined;
}

/** What a listener contributes to every route's checks. */
export interface ListenerChecks {
  /** The listener's origin and Host allowlist, known once it is bound. */
  readonly policy: () => RequestPolicy;
  readonly capabilities: Capabilities;
  readonly log: Log;
  /** The session cookie's name on this listener: `mostra-<port>` (D98 item 1). */
  readonly cookieName: () => string;
  /** Who may frame this listener's refusal pages: `'none'` on the shell, the shell's origin on artifacts. */
  readonly frameAncestors: () => string;
  /** The artifact a request is for: fixed on an artifact's listener, from the path on the shell. */
  readonly artifactOf: (params: Readonly<Record<string, string>>) => string | undefined;
  /**
   * How this listener's sessions authenticate (D70): `cookie` (the default), or `worker`, where a
   * frame's service worker sends the session's secret as `X-Mostra-Frame`.
   */
  readonly mode?: () => SessionMode;
  /** Whether event streams pass to this listener's browsers; `false` behind a quick tunnel. */
  readonly streams?: () => boolean;
  /** Who a request's client is (a remote server's key of its address); default its peer. */
  readonly client?: (incoming: import("node:http").IncomingMessage) => string | undefined;
  /**
   * Whether an artifact, or a version of it, is withheld (a hosted page an operator quarantined):
   * every request of a session for it is refused, not only a new view, so a page open when it was
   * taken down takes no more answers, runs or reads (MT-08). `versionId` is `""` for a session
   * bound to no version (the shell's), which the artifact's own quarantine still holds.
   */
  readonly blocked?: (artifactId: string, versionId: string) => Refusal | undefined;
  /**
   * Why the home keeps nothing more a viewer sends now (MT-08: a hosted home's ledger at its
   * bound), or nothing.
   */
  readonly full?: () => Refusal | undefined;
  /** The server's own pages, in its operator's theme (D171); Studio, named Mostra, by default. */
  readonly pages?: () => Pages;
}

/** Logs a refusal without any of the request's capability material, and answers it. */
export function refuse(
  checks: Pick<ListenerChecks, "log" | "policy" | "frameAncestors" | "pages">,
  refused: Refusal & { readonly retryAfter?: number },
  request: { readonly method: string; readonly path: string; readonly document: boolean },
): Response {
  checks.log.warn("gateway.refused", {
    code: refused.diagnostic.code,
    status: refused.status,
    method: request.method,
    // The path never carries a token (links keep it in the fragment); a ticket query is redacted
    // by the log's redactor all the same.
    path: request.path,
    origin: checks.policy().origin,
  });
  const pages = checks.pages?.();
  return refusalResponse(refused, {
    document: request.document,
    method: request.method,
    frameAncestors: checks.frameAncestors(),
    ...(pages ? { pages } : {}),
  });
}

const NOT_SERVED_YET = (method: string, path: string): Refusal =>
  refusal(
    "MOSTRA_HYGIENE_NOT_SERVED",
    `This Mostra release doesn't serve ${method} ${path} yet.`,
    501,
  );

/**
 * What a session's request must pass once its session is known, the same for the HTTP runner and
 * the app channel (MT-08: one rule for every way in): the route's scope (5); a page withheld since
 * the session began, which serves it nothing more (6); and a home that keeps no more refusing what
 * the route would keep, before anything is (7).
 */
export function sessionRouteRefusal(
  route: Pick<RouteSpec, "scope" | "stores">,
  params: Readonly<Record<string, string>>,
  artifactId: string,
  session: Pick<ResolvedSession, "grant" | "versionId">,
  checks: Pick<ListenerChecks, "blocked" | "full">,
): Refusal | undefined {
  const denied = scopeRefusal(route, params, session.grant.scopes);
  if (denied) return denied;
  const withheld = checks.blocked?.(artifactId, session.versionId ?? "");
  if (withheld) return withheld;
  return route.stores ? checks.full?.() : undefined;
}

/**
 * Step 5 of every route's checks, the one rule both channels apply (the HTTP runner below and the
 * app channel, `app.ts`; review finding Opus 15): the refusal when a session's scopes lack what
 * the route needs, else `undefined`. `any-action` means some action scope; the handler checks the
 * exact function (D96).
 */
export function scopeRefusal(
  route: Pick<RouteSpec, "scope">,
  params: Readonly<Record<string, string>>,
  scopes: readonly CapabilityScope[],
): Refusal | undefined {
  const needed = route.scope?.(params);
  const allowed =
    needed === undefined
      ? true
      : needed === "any-action"
        ? scopes.some((scope) => scope.startsWith("action:"))
        : scopeAllows(scopes, needed);
  if (allowed) return undefined;
  return refusal(
    "MOSTRA_HYGIENE_SCOPE_DENIED",
    `This link doesn't carry the ${needed === "any-action" ? "action" : needed} scope.`,
  );
}

/** Mounts routes on a listener's Hono app behind the common checks. */
export function mount(
  app: Hono<HttpEnv>,
  checks: ListenerChecks,
  routes: readonly RouteSpec[],
): void {
  for (const route of routes) {
    const handle = async (c: Context<HttpEnv>): Promise<Response> => {
      const request = c.req.raw;
      const url = new URL(request.url);
      const document = wantsDocument(request.headers);
      const meta = { method: request.method, path: url.pathname, document };
      const params = c.req.param() as Record<string, string>;
      const incoming = c.env.incoming;
      const facts = {
        method: request.method,
        target: incoming.url ?? url.pathname,
        headers: headerPairs(incoming),
      };
      // 1. Origin and content type; CSRF comes once the session is known.
      const policy = checks.policy();
      const early = checkRequest(policy, {
        ...facts,
        intent: route.intent === "mutation" ? "exchange" : route.intent,
      });
      if (early) return refuse(checks, early, meta);
      const artifactId = checks.artifactOf(params);
      if (route.auth === "session" && artifactId === undefined) {
        return refuse(
          checks,
          refusal("MOSTRA_HYGIENE_NOT_SERVED", "No artifact is served at this path."),
          meta,
        );
      }
      // 2. The rate limit holds every attempt while too many failed.
      if (route.tokenPath && artifactId !== undefined) {
        const limited = checks.capabilities.limited(
          artifactId,
          checks.client ? checks.client(incoming) : incoming.socket.remoteAddress,
        );
        if (limited) return refuse(checks, limited, meta);
      }
      // 3. The session: a stream ticket on a stream route, else the cookie, or the frame header
      // in worker mode. An event stream only passes where streams do, and in worker mode only
      // with a ticket: a stream through the service worker stalls in Firefox (VERIFIED_FACTS).
      const mode = checks.mode?.() ?? "cookie";
      const ticket = route.intent === "stream" ? url.searchParams.get("ticket") : null;
      if (route.sse && (checks.streams?.() === false || (mode === "worker" && ticket === null))) {
        return refuse(
          checks,
          refusal(
            "MOSTRA_HYGIENE_NOT_SERVED",
            checks.streams?.() === false
              ? "Event streams don't pass this address; long-poll instead (events/poll)."
              : "A worker-mode frame opens its event stream with a ticket; long-poll instead.",
            503,
          ),
          meta,
        );
      }
      let session: ResolvedSession | undefined;
      if (route.auth === "session" && artifactId !== undefined) {
        const resolved =
          ticket !== null
            ? checks.capabilities.redeemStreamTicket(ticket, policy.origin, artifactId, "stream")
            : mode === "worker"
              ? checks.capabilities.session(
                  [request.headers.get(FRAME_SESSION_HEADER) ?? ""],
                  policy.origin,
                  artifactId,
                  "worker",
                )
              : mode === "header"
                ? checks.capabilities.session(
                    [request.headers.get(SHELL_SESSION_HEADER) ?? ""],
                    policy.origin,
                    artifactId,
                    "header",
                  )
                : checks.capabilities.session(
                    cookieValues(request.headers.get("cookie"), checks.cookieName()),
                    policy.origin,
                    artifactId,
                  );
        if (isRefusal(resolved)) return refuse(checks, resolved, meta);
        session = resolved;
        // 4. The CSRF token of this session.
        if (route.intent === "mutation") {
          const csrf = checkRequest(policy, { ...facts, intent: "mutation", csrf: session.csrf });
          if (csrf) return refuse(checks, csrf, meta);
        }
        // 5 to 7. The scope, a page withheld since, a home that keeps no more.
        const denied = sessionRouteRefusal(route, params, artifactId, session, checks);
        if (denied) return refuse(checks, denied, meta);
      }
      if (!route.handler) return refuse(checks, NOT_SERVED_YET(request.method, url.pathname), meta);
      return route.handler({
        request,
        params,
        artifactId,
        ...(session ? { session } : {}),
        document,
        remote: incoming.socket.remoteAddress,
        client: checks.client ? checks.client(incoming) : incoming.socket.remoteAddress,
      });
    };
    if (route.method === "GET") app.get(route.path, handle);
    else app.post(route.path, handle);
  }
}
