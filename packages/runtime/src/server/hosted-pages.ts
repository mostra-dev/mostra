/**
 * A hosted home's pages beyond the local gateway's (ARCHITECTURE §15.6 to §15.8, INTERFACES
 * §18.4, D161, D165 items 8, 9, 13, 14): who a browser is on a link minted without a viewer, what
 * the trusted chrome shows around a view, which views and submissions the server's rules refuse
 * before they reach the ledger, and the shell routes of a hosted home of its own (the report
 * control, an anonymous viewer's name, sign-in through the authorization server, and signing out
 * of the page, MT-06).
 *
 * Everything here answers through the gateway's one checked route table and its hooks
 * (`HostedAddressing`), so every rule is applied in the same order as every other route's (D96).
 */
import { createHash, randomBytes } from "node:crypto";
import {
  type ArtifactDetail,
  createDiagnostic,
  type HostedChrome,
  PerformanceReport,
  type Refusal,
  refusal,
} from "@mostra/protocol";
import type { LinkPolicy } from "@mostra/protocol/operator";
import {
  type Capabilities,
  type HostedAddressing,
  isRefusal,
  jsonResponse,
  type RouteContext,
  type RouteSpec,
  readJsonObject,
} from "../gateway/index.ts";
import type { Interaction } from "../interaction/index.ts";
import type { Ledger } from "../ledger/index.ts";
import type { Log } from "../log.ts";
import { type ClientAddresses, type RateLimit, RateLimiter } from "./clients.ts";
import { limitDetails, type Operator } from "./operator.ts";

/** How long the server's reports from one address may come: 20 an hour (the operator's inbox). */
const REPORT_RATE: RateLimit = { count: 20, perMs: 60 * 60_000 };

/** Who owns a hosted home, as its pages name them (D161's sender line). */
export interface HomeOwner {
  readonly account: string;
  /** The account's display name. */
  readonly name?: string;
  /** The label of the identity provider the owner signed in with; absent: none names its people. */
  readonly verifiedBy?: string;
  /** The handle that provider verified as the owner's own (GitHub's login), when it gives one. */
  readonly handle?: string;
}

/** Options for {@link hostedPages}. */
export interface HostedPagesOptions {
  /** New anonymous viewers one address makes on one page before it is counted as one (MT-08). */
  readonly newAnonymousViewers: RateLimit;
  readonly homeId: string;
  readonly ledger: Ledger;
  readonly interaction: Interaction;
  readonly capabilities: Capabilities;
  readonly artifact: (artifactId: string) => ArtifactDetail;
  readonly routeOf: (
    artifactId: string,
  ) => { readonly id: string; readonly label: string } | undefined;
  readonly owner: () => HomeOwner;
  /** Whether the server can sign a viewer in (an identity provider is configured or supplied). */
  /** Whether a page whose shell is at `shellOrigin` offers sign-in (only on the server's own domains). */
  readonly signInOffered: (shellOrigin: string) => boolean;
  readonly operator: Operator;
  readonly clients: ClientAddresses;
  readonly rates: RateLimiter;
  /** `rateLimits` of the configuration, in milliseconds (D165 item 13). */
  readonly rateLimits: {
    readonly perIpSubmissions?: RateLimit | undefined;
    readonly perLinkSubmissions?: RateLimit | undefined;
  };
  /** The configuration's made-with mark (off unless an operator shows it, D161). */
  readonly madeWith?: { readonly href?: string } | undefined;
  /** Viewer sign-in on the authorization server, when one is configured (INTERFACES §18.4). */
  readonly signin?: {
    readonly start: (
      signin: { homeId: string; routeId: string; sessionId: string; shellOrigin: string },
      challenge: string,
      prompt?: "consent",
    ) => { readonly url: string; readonly state: string };
    readonly finish: (input: {
      state: string;
      code: string;
      verifier: string;
      routeId: string;
      sessionId: string;
    }) =>
      | { readonly accountId: string; readonly name?: string; readonly provider?: string }
      | { readonly refused: string };
    /** The API origin's sign-out page a page's sign-out sends the person on to (MT-06). */
    readonly signOutUrl?: (shellOrigin: string) => string;
  };
  /** Told each view the server admitted, for metering (`views`). */
  readonly viewed?: (input: {
    readonly artifactId: string;
    readonly viewerId: string;
    /** The subject a viewer made past the new-viewer bound is counted as (MT-08). */
    readonly pooled?: string;
  }) => void;
  /**
   * Told a page view's performance report, where the operator asks for them (#167): counted into
   * `page.loads` and `page.errors`, never stored.
   */
  readonly performed?: (input: {
    readonly artifactId: string;
    readonly versionId: string;
    readonly loadMs: number;
    readonly errors: number;
  }) => void;
  readonly log: Log;
  readonly now?: () => number;
}

/** How many shell sessions' performance reports are remembered, so each counts once (#167). */
const REPORTED_SESSIONS_MAX = 100_000;

/** How many viewers past the new-viewer bound are remembered as counted together (MT-08). */
const POOLED_MAX = 100_000;

/** A refusal with any cataloged code (the gateway's own `refusal` takes HYGIENE codes only). */
function refuseWith(
  code: Parameters<typeof createDiagnostic>[0],
  message: string,
  status: number,
): Refusal {
  return { status, diagnostic: createDiagnostic(code, { message }) };
}

/** The milliseconds of a duration such as `7d` (checked by the operator's schema). */
function durationMs(text: string): number {
  const unit = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 }[text.slice(-1)] ?? 0;
  return Number(text.slice(0, -1)) * unit;
}

/**
 * Why the operator holds an artifact or one of its versions under review (D165 item 9): the whole
 * artifact's quarantine, or this version's; `undefined` when neither is. The one query every
 * hosted surface asks (its pages, frames and MCP Apps).
 */
export function quarantineReasonOf(
  ledger: Ledger,
  artifactId: string,
  versionId: string,
): string | undefined {
  return ledger.read(
    (db) =>
      db.get<{ reason: string }>(
        "SELECT reason FROM quarantine WHERE artifact_id = ? AND version_id IN ('', ?) LIMIT 1",
        artifactId,
        versionId,
      )?.reason,
  );
}

/** The gateway hooks of one hosted home's pages. */
export function hostedPages(
  options: HostedPagesOptions,
): Required<
  Pick<
    HostedAddressing,
    | "client"
    | "anonymousViewer"
    | "admitView"
    | "blocked"
    | "chrome"
    | "admitSubmit"
    | "shellRoutes"
  >
> {
  const { ledger, interaction, capabilities, operator, log } = options;
  const now = options.now ?? (() => Date.now());
  /** New anonymous viewers by page and address (MT-08). */
  const newViewers = new RateLimiter({ now });
  /** Viewers made past that bound, and the one subject each is counted as. */
  const pooled = new Map<string, string>();

  const quarantineOf = (artifactId: string, versionId: string): string | undefined =>
    quarantineReasonOf(ledger, artifactId, versionId);

  const underReview = (): Refusal =>
    refuseWith(
      "MOSTRA_REMOTE_UNDER_REVIEW",
      "This page is under review by the server's operator.",
      403,
    );

  const policyFor = (artifactId: string, tokenId?: string): Promise<LinkPolicy> => {
    const route = options.routeOf(artifactId);
    if (!route) return Promise.resolve({});
    return operator.linkPolicy({
      account: options.owner().account,
      home: options.homeId,
      routeId: route.id,
      artifactId,
      ...(tokenId !== undefined ? { tokenId } : {}),
    });
  };

  /**
   * A link past the operator's longest lifetime or idle limit: revoked now, 410 (D165 item 9).
   * "Idle" is as `LinkPolicy.idleExpiry` says, without a view: the link's last use before this
   * visit is the later of its last view (a frame ticket) and the activity of its other sessions
   * (`last_seen_at`, which a page's every request keeps, so a page open and in use for longer
   * than the idle time keeps its link). The session asking for this ticket is left out, since its
   * own exchange, or any request of a returning browser, has just written it: counted, an idle
   * link would open for every new visit (MT-03, and its Opus review). A session's activity is
   * written at most every `touchMs` (an hour), so a link lapses at most that much early.
   */
  const expired = (tokenId: string, asking: string, policy: LinkPolicy): Refusal | undefined => {
    if (policy.maxTtl === undefined && policy.idleExpiry === undefined) return undefined;
    const used = ledger.read((db) =>
      db.get<{ created_at: string; viewed: string | null; active: string | null }>(
        `SELECT t.created_at,
                (SELECT MAX(v.opened_at) FROM view v WHERE v.token_id = t.id) AS viewed,
                (SELECT MAX(s.last_seen_at) FROM session s WHERE s.token_id = t.id AND s.id != ?) AS active
           FROM token t WHERE t.id = ?`,
        asking,
        tokenId,
      ),
    );
    if (!used) return undefined;
    const minted = Date.parse(used.created_at);
    const at = (value: string | null): number => (value === null ? 0 : Date.parse(value));
    const lastUse = Math.max(minted, at(used.viewed), at(used.active));
    const tooOld = policy.maxTtl !== undefined && now() - minted > durationMs(policy.maxTtl);
    const idle = policy.idleExpiry !== undefined && now() - lastUse > durationMs(policy.idleExpiry);
    if (!tooOld && !idle) return undefined;
    capabilities.revoke(tokenId);
    log.info("hosted.link_expired", { tokenId, why: tooOld ? "max-ttl" : "idle" });
    return refusal("MOSTRA_HYGIENE_TOKEN_REVOKED", "This link has expired.", 410);
  };

  const limitRefusal = (
    verdict: Awaited<ReturnType<Operator["limit"]>>,
  ): (Refusal & { readonly retryAfter?: number }) | undefined => {
    if (verdict.allowed !== false) return undefined;
    return {
      status: 403,
      diagnostic: createDiagnostic("MOSTRA_REMOTE_LIMIT_REACHED", limitDetails(verdict)),
      ...(verdict.retryAfterMs !== undefined
        ? { retryAfter: Math.max(1, Math.ceil(verdict.retryAfterMs / 1000)) }
        : {}),
    };
  };

  const rateRefusal = (retryAfterS: number): Refusal & { readonly retryAfter: number } => ({
    ...refuseWith(
      "MOSTRA_REMOTE_RATE_LIMITED",
      "Too many answers came through here in a short time; try again shortly.",
      429,
    ),
    retryAfter: retryAfterS,
  });

  /** The shell sessions that sent their one performance report (#167), oldest first. */
  const reported = new Set<string>();
  const shellRoutes = (helpers: Parameters<NonNullable<HostedAddressing["shellRoutes"]>>[0]) => {
    const meta = (context: RouteContext) => ({
      method: context.request.method,
      path: new URL(context.request.url).pathname,
      document: false,
    });

    /** The report control (D161): reaches the operator's `abuse.report`. */
    const report = async (context: RouteContext): Promise<Response> => {
      const artifactId = context.artifactId as string;
      const body = await readJsonObject(context.request, 16 * 1024);
      if (isRefusal(body)) return helpers.refuse(body, meta(context));
      const reason = body["reason"];
      const detail = body["detail"];
      if (
        typeof reason !== "string" ||
        !/^[a-z][a-z0-9-]{0,31}$/.test(reason) ||
        (detail !== undefined && (typeof detail !== "string" || detail.length > 2_000))
      ) {
        return helpers.refuse(
          refusal(
            "MOSTRA_HYGIENE_REQUEST_MALFORMED",
            "A report names a `reason` (a short word) and at most 2000 characters of `detail`.",
          ),
          meta(context),
        );
      }
      const limited = options.rates.take(`report:${context.client ?? "unknown"}`, REPORT_RATE);
      if (!limited.ok) return helpers.refuse(rateRefusal(limited.retryAfterS), meta(context));
      const route = options.routeOf(artifactId);
      if (!route) {
        return helpers.refuse(
          refusal("MOSTRA_HYGIENE_NOT_SERVED", "No route here."),
          meta(context),
        );
      }
      await operator.report({
        routeId: route.id,
        label: route.label,
        artifactId,
        home: options.homeId,
        ...(context.session?.versionId !== undefined
          ? { versionId: context.session.versionId }
          : {}),
        reason,
        ...(typeof detail === "string" && detail !== "" ? { detail } : {}),
        at: new Date(now()).toISOString(),
      });
      log.info("hosted.reported", { routeId: route.id, reason });
      return jsonResponse({}, { status: 202 });
    };

    /**
     * A page view's performance report (#167), where the operator's policy asks for them: one per
     * shell session, its version this route's, counted and forgotten. Without the policy, or past
     * the first, it is taken (204) and nothing is counted.
     */
    const performance = async (context: RouteContext): Promise<Response> => {
      const artifactId = context.artifactId as string;
      const body = await readJsonObject(context.request, 1024);
      if (isRefusal(body)) return helpers.refuse(body, meta(context));
      const parsed = PerformanceReport.safeParse(body);
      if (!parsed.success) {
        return helpers.refuse(
          refusal(
            "MOSTRA_HYGIENE_REQUEST_MALFORMED",
            "A performance report names `versionId`, `loadMs` and `errors`, each within bounds.",
          ),
          meta(context),
        );
      }
      const session = context.session;
      if (!session || reported.has(session.id)) return new Response(null, { status: 204 });
      const policy = await policyFor(artifactId, session.grant.tokenId);
      if (policy.performance?.report !== true) return new Response(null, { status: 204 });
      const known = ledger.read(
        (db) =>
          db.get<{ id: string }>(
            "SELECT id FROM version WHERE id = ? AND artifact_id = ?",
            parsed.data.versionId,
            artifactId,
          ) !== undefined,
      );
      if (!known) return new Response(null, { status: 204 });
      reported.add(session.id);
      // Bounded: the oldest sessions are forgotten first; a forgotten one could report once more.
      if (reported.size > REPORTED_SESSIONS_MAX) {
        const oldest = reported.values().next().value;
        if (oldest !== undefined) reported.delete(oldest);
      }
      options.performed?.({ artifactId, ...parsed.data });
      return new Response(null, { status: 204 });
    };

    /** An anonymous viewer's self-chosen name, recorded unverified (D165 item 8). */
    const name = async (context: RouteContext): Promise<Response> => {
      const body = await readJsonObject(context.request, 4 * 1024);
      if (isRefusal(body)) return helpers.refuse(body, meta(context));
      const value = body["name"];
      const cleaned =
        value === null
          ? null
          : typeof value === "string"
            ? value.replace(/\s+/g, " ").trim().slice(0, 64)
            : undefined;
      if (cleaned === undefined || cleaned === "") {
        return helpers.refuse(
          refusal("MOSTRA_HYGIENE_REQUEST_MALFORMED", "`name` is a short text, or null."),
          meta(context),
        );
      }
      const viewerId = interaction.viewerOf(context.session?.viewerId);
      if (!interaction.nameAnonymous(viewerId, cleaned)) {
        return helpers.refuse(
          refusal(
            "MOSTRA_HYGIENE_SCOPE_DENIED",
            "Only a viewer who isn't signed in names themselves here; a signed-in name is the account's.",
          ),
          meta(context),
        );
      }
      return jsonResponse({ viewer: interaction.viewer(viewerId) });
    };

    /**
     * A page's sign-in, from a click in the trusted chrome only (INTERFACES §18.4): the address of
     * the authorization server, with `state` bound to this route and this shell session.
     */
    const signinStart = async (context: RouteContext): Promise<Response> => {
      const body = await readJsonObject(context.request, 4 * 1024);
      if (isRefusal(body)) return helpers.refuse(body, meta(context));
      const challenge = body["challenge"];
      const prompt = body["prompt"];
      const route = options.routeOf(context.artifactId as string);
      if (
        typeof challenge !== "string" ||
        !/^[A-Za-z0-9_-]{43}$/.test(challenge) ||
        (prompt !== undefined && prompt !== "consent") ||
        !route ||
        !options.signin ||
        !context.session
      ) {
        return helpers.refuse(
          refusal(
            "MOSTRA_HYGIENE_REQUEST_MALFORMED",
            "A sign-in starts with a PKCE S256 challenge.",
          ),
          meta(context),
        );
      }
      // Only a shell on one of the server's own domains starts a page's sign-in: its code is the
      // person's, and a host an operator supplies is the tenant's (MT-08).
      const shellOrigin = context.request.headers.get("origin") ?? "";
      if (!options.signInOffered(shellOrigin)) {
        return helpers.refuse(
          refusal(
            "MOSTRA_HYGIENE_ORIGIN_REFUSED",
            "This page's address offers no sign-in; open it at the server's own address to sign in.",
          ),
          meta(context),
        );
      }
      const started = options.signin.start(
        {
          homeId: options.homeId,
          routeId: route.id,
          sessionId: context.session.id,
          // The shell's own origin: the pipeline checked the request's Origin is exactly it.
          shellOrigin: context.request.headers.get("origin") ?? "",
        },
        challenge,
        // After the page signed out here, the sign-in asks again ("Answer as yourself") whoever the
        // API origin still has signed in (MT-06).
        ...(prompt === "consent" ? (["consent"] as const) : []),
      );
      return jsonResponse(started);
    };

    /**
     * Signing out of this page (MT-06): the route's shell session goes back to the route's
     * anonymous viewer, by the browser's key for this route (`browser`, as at the session's
     * exchange, D165 item 8), or a fresh one when the shell has none, and the frame sessions of this
     * link that acted as the account end with it (their secrets, still in the browser, open
     * nothing; another browser's frame of the same account enters again by its own shell). What the
     * account drafted and submitted stays the account's. A link minted for a named person keeps
     * acting as that person (D104): there, nothing changes. The answer names the API origin's own
     * sign-out page (`signOut`), where the shell sends the person on, so the browser's sign-in
     * there ends too and the next person at it signs in through their provider (MT-06's review).
     */
    const signout = async (context: RouteContext): Promise<Response> => {
      const body = await readJsonObject(context.request, 4 * 1024);
      if (isRefusal(body)) return helpers.refuse(body, meta(context));
      const browser = body["browser"];
      if (
        (browser !== undefined &&
          (typeof browser !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(browser))) ||
        !context.session
      ) {
        return helpers.refuse(
          refusal(
            "MOSTRA_HYGIENE_REQUEST_MALFORMED",
            "A sign-out sends at most the browser's key for this page.",
          ),
          meta(context),
        );
      }
      const session = context.session;
      const shellOrigin = context.request.headers.get("origin") ?? "";
      const signOut =
        options.signin?.signOutUrl !== undefined && shellOrigin !== ""
          ? { signOut: options.signin.signOutUrl(shellOrigin) }
          : {};
      if (session.grant.viewerId !== undefined) {
        return jsonResponse({ viewer: interaction.viewer(session.grant.viewerId), ...signOut });
      }
      const was = session.viewerId;
      const viewerId = interaction.viewerForAnonymous(
        typeof browser === "string" ? browser : `session:${randomBytes(16).toString("hex")}`,
      );
      const ended = ledger.write((db) => {
        db.run("UPDATE session SET viewer_id = ? WHERE id = ?", viewerId, session.id);
        // The frames that acted as the account on this link: their sessions end now, whether or
        // not the frame ever enters again (the tab closed at once, the network dropped).
        return was === undefined || was === viewerId
          ? 0
          : db.run(
              "DELETE FROM session WHERE token_id = ? AND viewer_id = ? AND mode = 'worker'",
              session.grant.tokenId,
              was,
            ).changes;
      });
      log.info("hosted.signed_out", {
        routeId: options.routeOf(context.artifactId as string)?.id,
        frames: ended,
      });
      return jsonResponse({ viewer: interaction.viewer(viewerId), ...signOut });
    };

    /** The code back from the authorization server: the session acts as the account from now on. */
    const signinFinish = async (context: RouteContext): Promise<Response> => {
      const body = await readJsonObject(context.request, 8 * 1024);
      if (isRefusal(body)) return helpers.refuse(body, meta(context));
      const route = options.routeOf(context.artifactId as string);
      const { code, verifier, state } = body as Record<string, unknown>;
      if (
        typeof code !== "string" ||
        typeof verifier !== "string" ||
        typeof state !== "string" ||
        !route ||
        !options.signin ||
        !context.session
      ) {
        return helpers.refuse(
          refusal(
            "MOSTRA_HYGIENE_REQUEST_MALFORMED",
            "Send the sign-in's code, verifier and state.",
          ),
          meta(context),
        );
      }
      const finished = options.signin.finish({
        code,
        verifier,
        state,
        routeId: route.id,
        sessionId: context.session.id,
      });
      if ("refused" in finished) {
        log.warn("hosted.signin_refused", { routeId: route.id });
        return helpers.refuse(
          refusal("MOSTRA_HYGIENE_SCOPE_DENIED", finished.refused, 403),
          meta(context),
        );
      }
      // A link minted for a named person keeps acting as that person (D104); any other session
      // now acts as the account, its name verified by its provider (D165 item 8).
      const viewerId = interaction.viewerForAccount(finished.accountId, finished.name);
      if (context.session.grant.viewerId === undefined) {
        const sessionId = context.session.id;
        ledger.write((db) =>
          db.run("UPDATE session SET viewer_id = ? WHERE id = ?", viewerId, sessionId),
        );
      }
      log.info("hosted.signed_in", { routeId: route.id });
      return jsonResponse({ viewer: interaction.viewer(viewerId) });
    };

    const routes: RouteSpec[] = [
      {
        method: "POST",
        path: "/a/:artifactId/_mostra/session/signin/start",
        intent: "mutation",
        auth: "session",
        handler: signinStart,
      },
      {
        method: "POST",
        path: "/a/:artifactId/_mostra/session/signin",
        intent: "mutation",
        auth: "session",
        handler: signinFinish,
      },
      {
        method: "POST",
        path: "/a/:artifactId/_mostra/session/signout",
        intent: "mutation",
        auth: "session",
        handler: signout,
      },
      {
        method: "POST",
        path: "/a/:artifactId/_mostra/report",
        intent: "mutation",
        auth: "session",
        handler: report,
      },
      {
        method: "POST",
        path: "/a/:artifactId/_mostra/performance",
        intent: "mutation",
        auth: "session",
        handler: performance,
      },
      {
        method: "POST",
        path: "/a/:artifactId/_mostra/session/name",
        intent: "mutation",
        auth: "session",
        handler: name,
      },
    ];
    return routes;
  };

  return {
    // A client is known by its key: its address, an IPv6 one by its prefix (`ipv6Prefix`, a /64
    // by default), so one holder of a /64 can't spread wrong secrets or new viewers across its
    // addresses (MT-08).
    client: (incoming) => options.clients.keyOf(options.clients.of(incoming)),

    anonymousViewer: (browser, from) => {
      // Without the route's key (storage blocked), a fresh viewer for this session alone: its
      // draft is this page's until a reload, never anyone else's.
      const key = browser ?? `session:${randomBytes(16).toString("hex")}`;
      const known = ledger.read((db) =>
        db.get<{ id: string }>(
          "SELECT id FROM viewer WHERE kind = 'anonymous' AND external_ref = ?",
          key,
        ),
      );
      if (known) return known.id;
      const viewerId = interaction.viewerForAnonymous(key);
      // New anonymous viewers from one address on one page are bounded (MT-08): past the bound a
      // visitor still views and answers, but is counted, for views and viewers, as one with every
      // other past it from that address, so made-up browsers neither use up the owner's views nor
      // bill viewers who never existed.
      const pool = `${from.artifactId}\u0000${from.client ?? ""}`;
      if (!newViewers.take(pool, options.newAnonymousViewers).ok) {
        pooled.set(viewerId, `pool:${createHash("sha256").update(pool).digest("hex")}`);
        if (pooled.size > POOLED_MAX) pooled.delete(pooled.keys().next().value as string);
      }
      return viewerId;
    },

    async admitView(input) {
      if (quarantineOf(input.artifactId, input.versionId) !== undefined) return underReview();
      const policy = await policyFor(input.artifactId, input.tokenId);
      const gone = expired(input.tokenId, input.sessionId, policy);
      if (gone) return gone;
      const route = options.routeOf(input.artifactId);
      // `view` proceeds when the operator doesn't answer: nothing a person sees is held up by it.
      const verdict = await operator.limit({
        account: options.owner().account,
        home: options.homeId,
        artifact: input.artifactId,
        ...(route ? { routeId: route.id } : {}),
        operation: "view",
      });
      const refused = limitRefusal(verdict);
      if (refused) return refused;
      return undefined;
    },

    blocked: (artifactId, versionId) =>
      quarantineOf(artifactId, versionId) !== undefined ? underReview() : undefined,

    async chrome(input) {
      const owner = options.owner();
      const viewer = interaction.viewer(input.viewerId);
      const policy = await policyFor(input.artifactId, input.tokenId);
      const pool = pooled.get(input.viewerId);
      options.viewed?.({
        artifactId: input.artifactId,
        viewerId: input.viewerId,
        ...(pool !== undefined ? { pooled: pool } : {}),
      });
      const chrome: HostedChrome = {
        ...(owner.name !== undefined
          ? {
              sender: {
                name: owner.name,
                ...(owner.verifiedBy !== undefined ? { verifiedBy: owner.verifiedBy } : {}),
                ...(owner.handle !== undefined ? { handle: owner.handle } : {}),
              },
            }
          : {}),
        viewer:
          viewer.kind === "account"
            ? { kind: "account", ...(viewer.name ? { name: viewer.name } : {}), verified: true }
            : viewer.kind === "anonymous"
              ? {
                  kind: "anonymous",
                  ...(viewer.name ? { name: viewer.name } : {}),
                  verified: false,
                }
              : { kind: "named", ...(viewer.name ? { name: viewer.name } : {}), verified: false },
        signIn: viewer.kind !== "account" && options.signInOffered(input.shellOrigin),
        ...(policy.footer !== undefined ? { footer: policy.footer } : {}),
        ...(policy.afterSubmit !== undefined ? { afterSubmit: policy.afterSubmit } : {}),
        ...((policy.madeWith?.show ?? options.madeWith !== undefined)
          ? {
              madeWith: {
                ...((policy.madeWith?.href ?? options.madeWith?.href)
                  ? { href: (policy.madeWith?.href ?? options.madeWith?.href) as string }
                  : {}),
              },
            }
          : {}),
        ...(policy.interstitial !== undefined ? { interstitial: policy.interstitial } : {}),
        ...(policy.performance?.report === true ? { performance: true as const } : {}),
      };
      return chrome;
    },

    async admitSubmit(page, context) {
      const detail = options.artifact(page.artifactId);
      // `hosted.submissions: "signed-in"`: an account, or a link minted for a named person.
      if (detail.manifest?.hosted?.submissions === "signed-in") {
        const viewer = interaction.viewer(page.viewerId);
        const named = context.session?.grant.viewerId !== undefined;
        if (viewer.kind !== "account" && !named) {
          return refuseWith(
            "MOSTRA_REMOTE_SIGN_IN_REQUIRED",
            "This page takes answers from signed-in viewers; sign in, then submit again. The draft is kept.",
            403,
          );
        }
      }
      // The server's rates (D165 item 13), then the operator's `limits`. The rates are taken first,
      // together or not at all (Fable review, 8), so an attempt past them never reaches the
      // operator, concurrent ones included; an attempt the operator then refuses gets its tokens
      // back (second Fable review, 2). Nothing is recorded past either, and the draft is kept.
      const limits = options.rateLimits;
      const wanted: { key: string; rate: NonNullable<typeof limits.perIpSubmissions> }[] = [];
      if (limits.perIpSubmissions) {
        wanted.push({
          key: `submit-ip:${context.client ?? "unknown"}`,
          rate: limits.perIpSubmissions,
        });
      }
      if (limits.perLinkSubmissions && page.tokenId !== undefined) {
        wanted.push({ key: `submit-link:${page.tokenId}`, rate: limits.perLinkSubmissions });
      }
      const taken = options.rates.takeAll(wanted);
      if (!taken.ok) return rateRefusal(taken.retryAfterS);
      // The operator's `limits`: a refusal keeps the draft; no answer lets the submission through.
      const route = options.routeOf(page.artifactId);
      const verdict = await operator.limit({
        account: options.owner().account,
        home: options.homeId,
        artifact: page.artifactId,
        ...(route ? { routeId: route.id } : {}),
        operation: "submit",
      });
      const refused = limitRefusal(verdict);
      if (refused) options.rates.refundAll(wanted);
      return refused;
    },

    shellRoutes,
  };
}

/** A diagnostic for a hosted home this server won't serve now: suspended, or moving. */
export function homeUnavailable(why: "suspended" | "moving"): ReturnType<typeof createDiagnostic> {
  return why === "suspended"
    ? createDiagnostic("MOSTRA_REMOTE_HOME_SUSPENDED", {
        message: "This account's pages are suspended by the server's operator.",
      })
    : createDiagnostic("MOSTRA_REMOTE_HOME_MOVING", {
        message: "This account's pages are moving to another machine; try again in a minute.",
      });
}
