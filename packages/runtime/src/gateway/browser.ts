/**
 * The browser protocol's interaction routes (INTERFACES §4, D106): `fields`, `submit`, `signal`,
 * `events` (SSE) and `events/poll` on an artifact's origin. They run behind the route table's
 * checks (session, CSRF, scope; `routes.ts`), act as the session's viewer (D104), and hand every
 * change to the interaction core, so a page and a host go through one path.
 */
import {
  BROWSER_PROTOCOL_REVISIONS,
  ChooseRequest,
  createDiagnostic,
  type Diagnostic,
  type EphemeralMessage,
  type EventRecord,
  FieldsRequest,
  FollowRequest,
  PresenceRequest,
  type Refusal,
  RespondentsRequest,
  ReviewReplyRequest,
  ReviewStatusRequest,
  ReviewThreadRequest,
  RpcError,
  refusal,
  ShellSubmitRequest,
  SignalRequest,
  type StreamSnapshot,
  type SubmissionSummary,
  SubmitRequest,
  ViewId,
} from "@mostra/protocol";
import type * as z from "zod";
import {
  type EphemeralBus,
  type Interaction,
  type PageIdentity,
  SubmitConflict,
  type TeamTraffic,
} from "../interaction/index.ts";
import type { Log } from "../log.ts";
import type { Capabilities } from "./capabilities.ts";
import { BASE_HEADERS, isRefusal, jsonResponse, readJsonObject } from "./http.ts";
import type { RouteContext } from "./routes.ts";

/** The largest `fields` body: a mutation may carry up to a whole document (DATA_MODEL §5). */
export const FIELDS_BODY_MAX: number = 17 * 1024 * 1024;

/** The largest `signal` body: a 64 KiB payload and its envelope. */
const SIGNAL_BODY_MAX: number = 80 * 1024;

/** How often an idle event stream sends a comment, so proxies and browsers keep it open. */
export const HEARTBEAT_MS = 15_000;

/** The longest a poll waits for an event (D47), in seconds. */
export const POLL_MAX_WAIT_S = 25;

/** Events per stream message batch. */
const BATCH = 100;

/** The HTTP status of each diagnostic a browser route answers. */
const STATUS: Readonly<Record<string, number>> = {
  MOSTRA_HOST_INVALID_PARAMS: 400,
  MOSTRA_FIELD_ID_INVALID: 400,
  MOSTRA_SUBMIT_SIGNAL_INVALID: 400,
  MOSTRA_FIELD_TOO_LARGE: 413,
  MOSTRA_SUBMIT_VIEW_INVALID: 403,
  MOSTRA_SUBMIT_ALREADY: 409,
  MOSTRA_SUBMIT_REVISION_MOVED: 409,
  MOSTRA_SUBMIT_POLICY_NONE: 409,
  MOSTRA_SUBMIT_CHANNEL_DENIED: 403,
  MOSTRA_FIELD_MUTATION_ID_REUSED: 409,
  MOSTRA_HOST_CURSOR_COMPACTED: 410,
  MOSTRA_HOME_DISK_FULL: 507,
  MOSTRA_REMOTE_STORAGE_FULL: 507,
  MOSTRA_HOME_GONE: 503,
  MOSTRA_HYGIENE_SCOPE_DENIED: 403,
  // A paused artifact takes no answers (D165 item 14).
  MOSTRA_SUBMIT_PAUSED: 423,
  // A page posting presence faster than its rate (D168).
  MOSTRA_TEAM_PRESENCE_RATE_LIMITED: 429,
  // The review layer's refusals (WP-20).
  MOSTRA_REVIEW_THREAD_NOT_FOUND: 404,
  MOSTRA_REVIEW_MENTION_UNKNOWN: 400,
  MOSTRA_REVIEW_ID_REUSED: 409,
  MOSTRA_REVIEW_ANCHOR_TOO_LARGE: 413,
  MOSTRA_REVIEW_TOO_MANY: 409,
  // Shared state that lives in another home now: hosted, or handed back (MT-09, #232).
  MOSTRA_REMOTE_STATE_ELSEWHERE: 409,
};

/** The largest review request: a comment's text, its mentions and an anchor of 32 KiB. */
const REVIEW_BODY_MAX: number = 128 * 1024;

/** Options for {@link browserRoutes}. */
export interface BrowserRoutesOptions {
  readonly interaction: Interaction;
  readonly capabilities: Capabilities;
  readonly log: Log;
  /**
   * The browser-protocol revisions served, oldest first: every revision Mostra ever shipped
   * (`BROWSER_PROTOCOL_REVISIONS`, VR-10), and in tests a newer one the release doesn't have yet.
   */
  readonly revisions?: readonly string[];
  /** A version of an artifact by number, for the carry-over route. */
  readonly versionOf: (
    artifactId: string,
    number: number,
  ) => { readonly id: string; readonly number: number } | undefined;
  /**
   * Run and live updates for pages (WP-08): a stream sends them as `event: run` and `event: live`
   * without an `id`, a poll as its `ephemeral` (LL-04). Absent: neither carries any.
   */
  readonly bus?: EphemeralBus;
  /**
   * Respondents and presence for pages (D168): absent, the `respondents` and `presence` routes
   * answer that this gateway serves neither.
   */
  readonly team?: TeamTraffic;
  /**
   * Before a submit, from the frame or the shell (a remote server's, D165 item 13): a refusal (with
   * when to try again) keeps the draft; nothing is recorded. Absent: every submit goes on.
   */
  readonly admitSubmit?: (
    page: PageIdentity,
    context: RouteContext,
  ) => Promise<(Refusal & { readonly retryAfter?: number }) | undefined>;
  /** Whether a hosted page's version is withheld by an operator's quarantine (MT-08). */
  readonly blocked?: (artifactId: string, versionId: string) => Refusal | undefined;
  /** A crop's bytes by its SHA-256, checked; absent where the home keeps none (WP-20). */
  readonly crops?: (sha256: string) => Promise<Uint8Array | undefined>;
  /**
   * Before a submit, from the frame or the shell (WP-20): waits, bounded, for the crops of the
   * threads the submission will carry, so it carries them captured (D183 item 2).
   */
  readonly beforeSubmit?: (page: PageIdentity) => Promise<void>;
  /** Tells a host with a `trustedControls` port that a trusted control was used (D108). */
  readonly activated: (event: {
    readonly artifactId: string;
    readonly control: "submit" | "choose";
    readonly viewerId: string;
    readonly viewId: string;
    readonly detail: Readonly<Record<string, string>>;
  }) => void;
}

/** A refusal or a diagnostic as the browser gets it. */
function answer(
  diagnostic: Diagnostic,
  status: number,
  extra: Record<string, unknown> = {},
): Response {
  return jsonResponse({ ...diagnostic, ...extra }, { status });
}

function malformed(message: string): Response {
  return answer(refusal("MOSTRA_HYGIENE_REQUEST_MALFORMED", message).diagnostic, 400);
}

/** What an ephemeral message's SSE `data` carries: the message's own payload, by its kind. */
function ephemeralData(message: EphemeralMessage): unknown {
  switch (message.kind) {
    case "run":
      return message.run;
    case "live":
      return message.live;
    case "respondents":
      return message.respondents;
    case "presence":
      return message.presence;
  }
}

/** Turns an interaction refusal into its response; anything else is a defect for `onError`. */
function failure(error: unknown): Response {
  if (error instanceof SubmitConflict) {
    return answer(error.diagnostic, 409, { submission: error.submission });
  }
  if (error instanceof RpcError)
    return answer(error.diagnostic, STATUS[error.diagnostic.code] ?? 500);
  throw error;
}

/** The revision a route was called at, when this gateway serves it (FAILURE_MODEL §7). */
function revisionServed(context: RouteContext, revisions: readonly string[]): Response | undefined {
  const rev = context.params["rev"];
  if (rev !== undefined && revisions.includes(rev)) return undefined;
  return answer(
    refusal(
      "MOSTRA_HYGIENE_NOT_SERVED",
      `This gateway serves browser-protocol revisions ${revisions.join(", ")}, not ${String(rev)}.`,
      404,
    ).diagnostic,
    404,
  );
}

/** Reads and validates a JSON body against a schema. */
async function body<T>(
  context: RouteContext,
  schema: z.ZodType<T>,
  maxBytes?: number,
): Promise<T | Response> {
  const raw = await readJsonObject(context.request, maxBytes);
  if (isRefusal(raw)) return answer(raw.diagnostic, raw.status);
  const parsed = schema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const [issue] = parsed.error.issues;
  return malformed(
    `The request body doesn't match the browser protocol at ${issue?.path.join(".") || "(root)"}: ${issue?.message ?? "invalid"}.`,
  );
}

/**
 * The cursor a stream or poll resumes from: the newer of `?cursor=` and `Last-Event-ID`. An
 * `EventSource` reconnects to the URL it opened, query included, and adds `Last-Event-ID` with
 * the last event it received, which is never older; taking the newer never repeats an event
 * (Claude review finding 3).
 */
function cursorOf(request: Request): number | undefined | "invalid" {
  const url = new URL(request.url);
  let resume: number | undefined;
  for (const value of [url.searchParams.get("cursor"), request.headers.get("last-event-id")]) {
    if (value === null || value === "") continue;
    if (!/^(0|[1-9][0-9]{0,15})$/.test(value)) return "invalid";
    resume = Math.max(resume ?? 0, Number(value));
  }
  return resume;
}

/** A route handler. */
type Handler = (context: RouteContext) => Response | Promise<Response>;

/** The handlers of the browser protocol's interaction routes. */
export interface BrowserRoutes {
  readonly fields: Handler;
  readonly submit: Handler;
  readonly signal: Handler;
  readonly stream: Handler;
  readonly poll: Handler;
  /** The shell's trusted Submit (the `shell` channel, D40), on the shell origin. */
  /** `events/poll` on the shell origin: the same, without the frame's run and live updates (#119). */
  readonly shellPoll: Handler;
  readonly shellSubmit: Handler;
  /** The roster as the page may see it (D168, CO-03, CO-07). */
  readonly respondents: Handler;
  /** The page's presence (D168, CO-04). */
  readonly presence: Handler;
  /** The shell's trusted Choose (D65, D113), on the shell origin. */
  readonly choose: Handler;
  /** "Always follow this artifact" (D63), on the shell origin. */
  readonly follow: Handler;
  /** The threads a page may see (WP-20), on the shell origin. */
  readonly reviewThreads: Handler;
  /** Starts a comment thread (WP-20). */
  readonly createThread: Handler;
  /** Replies to a thread (WP-20). */
  readonly replyThread: Handler;
  /** Resolves or reopens a thread (WP-20). */
  readonly threadStatus: Handler;
  /** A thread's crop, as a PNG (WP-20). */
  readonly threadCrop: Handler;
  /** The viewer's answers a version doesn't carry over (D42, D109), on the shell origin. */
  readonly carry: Handler;
}

/** The browser protocol's interaction routes' handlers. */
export function browserRoutes(options: BrowserRoutesOptions): BrowserRoutes {
  const { interaction, capabilities, log } = options;
  const served: readonly string[] = options.revisions ?? BROWSER_PROTOCOL_REVISIONS;
  const knownRevision = (context: RouteContext): Response | undefined =>
    revisionServed(context, served);

  const pageOf = (context: RouteContext): PageIdentity => {
    const session = context.session;
    const artifactId = context.artifactId;
    if (!session || artifactId === undefined) throw new Error("session route without a session");
    return {
      artifactId,
      viewerId: interaction.viewerOf(session.viewerId),
      // A page names only views its own link opened (Claude review finding 11).
      tokenId: session.grant.tokenId,
      scopes: session.grant.scopes,
    };
  };

  /** The answer to a submit the server's rules refused before it reached the ledger. */
  const admit = async (
    context: RouteContext,
    request: { readonly viewId: string; readonly expectedRevision: unknown },
  ): Promise<Response | undefined> => {
    // A submit from the shell, whose session names no version, is held to the quarantine of the
    // version its view shows (MT-08): the session's own routes hold the artifact's.
    if (options.blocked) {
      const page = pageOf(context);
      let versionId: string | undefined;
      try {
        versionId = interaction.viewVersion(page, request.viewId);
      } catch {
        versionId = undefined;
      }
      const withheld =
        versionId === undefined ? undefined : options.blocked(page.artifactId, versionId);
      if (withheld) return jsonResponse(withheld.diagnostic, { status: withheld.status });
    }
    if (!options.admitSubmit) return undefined;
    // A repeat of a recorded submit answers that submission, and one a paused page or a view not
    // the page's refuses is refused before anything is recorded: neither spends the submission
    // rates or asks the operator (Fable review of WP-30, 8). The server's per-IP request rate
    // still bounds them, as it bounds every request (`rateLimits.perIp.requests`).
    const page = pageOf(context);
    if (
      !interaction.wouldRecord(page, {
        viewId: request.viewId,
        expectedRevision: Number(request.expectedRevision),
      })
    ) {
      return undefined;
    }
    const refused = await options.admitSubmit(page, context);
    if (!refused) return undefined;
    return jsonResponse(refused.diagnostic, {
      status: refused.status,
      ...(refused.retryAfter !== undefined
        ? { headers: { "retry-after": String(refused.retryAfter) } }
        : {}),
    });
  };

  /** The view a stream or poll is for, checked against the page (D104). */
  const viewOf = (context: RouteContext, page: PageIdentity): Response | undefined => {
    const view = new URL(context.request.url).searchParams.get("view");
    if (view === null || !ViewId.is(view)) return malformed("The stream needs the page's `view`.");
    try {
      interaction.checkView(page, view);
    } catch (error) {
      return failure(error);
    }
    return undefined;
  };

  /** The page's view, from the query (checked by {@link viewOf} first). */
  const viewIdOf = (context: RouteContext): string =>
    new URL(context.request.url).searchParams.get("view") ?? "";

  /** The most ephemeral messages a stream holds for a slow reader; older ones are dropped. */
  const EPHEMERAL_HELD = 1000;

  const fields = async (context: RouteContext): Promise<Response> => {
    const refused = knownRevision(context);
    if (refused) return refused;
    const request = await body(context, FieldsRequest, FIELDS_BODY_MAX);
    if (request instanceof Response) return request;
    try {
      return jsonResponse(
        interaction.mutate(pageOf(context), {
          viewId: request.viewId,
          scope: request.scope,
          mutationId: request.mutationId,
          baseRevision: Number(request.baseRevision),
          ops: request.ops,
        }),
      );
    } catch (error) {
      return failure(error);
    }
  };

  const submit = async (context: RouteContext): Promise<Response> => {
    const refused = knownRevision(context);
    if (refused) return refused;
    const request = await body(context, SubmitRequest);
    if (request instanceof Response) return request;
    const waited = await cropsSettled(context, request);
    if (waited) return waited;
    const admitted = await admit(context, request);
    if (admitted) return admitted;
    try {
      return jsonResponse(
        interaction.submit(pageOf(context), {
          viewId: request.viewId,
          expectedRevision: Number(request.expectedRevision),
          channel: "artifact",
        }),
      );
    } catch (error) {
      return failure(error);
    }
  };

  const signal = async (context: RouteContext): Promise<Response> => {
    const refused = knownRevision(context);
    if (refused) return refused;
    const request = await body(context, SignalRequest, SIGNAL_BODY_MAX);
    if (request instanceof Response) return request;
    try {
      const cursor = interaction.signal(pageOf(context), {
        viewId: request.viewId,
        name: request.name,
        ...(request.payload !== undefined ? { payload: request.payload } : {}),
      });
      return jsonResponse({ cursor });
    } catch (error) {
      return failure(error);
    }
  };

  /**
   * Waits for the viewer's comment crops before a submit that would be recorded (D183 item 2), then
   * checks the link again: one revoked or expired during the wait records nothing (HY-03), and a
   * repeat or a refusal doesn't wait at all (WP-20's review, finding 1). The server's rules
   * (`admit`) are asked after it, so a submit is admitted as it stands when it is made.
   */
  const cropsSettled = async (
    context: RouteContext,
    request: { readonly viewId: string; readonly expectedRevision: unknown },
  ): Promise<Response | undefined> => {
    if (!options.beforeSubmit) return undefined;
    const page = pageOf(context);
    if (
      !interaction.wouldRecord(page, {
        viewId: request.viewId,
        expectedRevision: Number(request.expectedRevision),
      })
    ) {
      return undefined;
    }
    await options.beforeSubmit(page);
    if (live(context)) return undefined;
    return answer(
      refusal(
        "MOSTRA_HYGIENE_TOKEN_REVOKED",
        "The link this page came from was revoked or has expired.",
        410,
      ).diagnostic,
      410,
    );
  };

  /** Whether the session's link still works; a revoked link ends its streams. */
  const live = (context: RouteContext): boolean => {
    const tokenId = context.session?.grant.tokenId;
    return tokenId !== undefined && capabilities.grant(tokenId)?.live === true;
  };

  /** The page's events after a cursor; a compacted cursor gets a fresh snapshot instead. */
  const next = (
    page: PageIdentity,
    after: number,
  ): { events: EventRecord[]; cursor: number } | { snapshot: StreamSnapshot } => {
    try {
      const read = interaction.pageEvents(page, after, BATCH);
      return { events: read.events, cursor: Number(read.cursor) };
    } catch (error) {
      if (error instanceof RpcError && error.diagnostic.code === "MOSTRA_HOST_CURSOR_COMPACTED") {
        return { snapshot: interaction.pageSnapshot(page) };
      }
      throw error;
    }
  };

  const stream = (context: RouteContext): Response => {
    const refused = knownRevision(context);
    if (refused) return refused;
    const page = pageOf(context);
    const badView = viewOf(context, page);
    if (badView) return badView;
    const resume = cursorOf(context.request);
    if (resume === "invalid") return malformed("`cursor` must be an event cursor.");
    const encoder = new TextEncoder();
    // Pull-based: a page of events is read only when the client took the last one, so a slow
    // reader or a long backlog never makes the gateway buffer more than a page, and every page
    // yields to the event loop (Claude review finding 6).
    let cursor = resume ?? -1;
    let open = true;
    let dirty = false;
    let wake: (() => void) | undefined;
    const unsubscribe = interaction.onCommit(() => {
      dirty = true;
      wake?.();
    });
    // Run and live updates for this view: lossy by design (a page reads what it missed), so a
    // slow reader drops the oldest rather than making the gateway hold more.
    // Held as messages and coalesced while the reader is behind (Opus review 12): a newer live
    // value replaces an older one of its source, and a run's deltas merge.
    const held: EphemeralMessage[] = [];
    const heldText = (): string =>
      held
        .splice(0)
        .map(
          (message) =>
            `event: ${message.kind}\ndata: ${JSON.stringify(ephemeralData(message))}\n\n`,
        )
        .join("");
    const unlisten =
      options.bus?.listen(page.artifactId, viewIdOf(context), (message) => {
        options.bus?.coalesce(page.artifactId, viewIdOf(context), held, message);
        if (held.length > EPHEMERAL_HELD) held.splice(0, held.length - EPHEMERAL_HELD);
        wake?.();
      }) ?? (() => {});
    const close = (controller?: ReadableStreamDefaultController<Uint8Array>): void => {
      if (!open) return;
      open = false;
      unsubscribe();
      unlisten();
      wake?.();
      context.request.signal.removeEventListener("abort", aborted);
      try {
        controller?.close();
      } catch {
        // Already closed by the client.
      }
    };
    const aborted = (): void => close();
    context.request.signal.addEventListener("abort", aborted, { once: true });
    const snapshotText = (value: StreamSnapshot): string => {
      cursor = Number(value.cursor);
      return `id: ${value.cursor}\nevent: snapshot\ndata: ${JSON.stringify(value)}\n\n`;
    };
    const body = new ReadableStream<Uint8Array>(
      {
        start(controller) {
          // `ready` first, whatever follows: a page that hears nothing has a stream something holds
          // back (a buffering proxy or tunnel, a stalled browser) and long-polls instead (WP-13).
          let text = "retry: 2000\n\nevent: ready\ndata: {}\n\n";
          if (resume === undefined) text += snapshotText(interaction.pageSnapshot(page));
          controller.enqueue(encoder.encode(text));
        },
        async pull(controller) {
          await new Promise((resolve) => setImmediate(resolve));
          for (;;) {
            if (!open) return;
            if (!live(context)) {
              close(controller);
              return;
            }
            dirty = false;
            let read: ReturnType<typeof next>;
            try {
              read = next(page, cursor);
            } catch (error) {
              log.error("gateway.stream_failed", { error });
              close(controller);
              return;
            }
            if ("snapshot" in read) {
              controller.enqueue(encoder.encode(snapshotText(read.snapshot)));
              return;
            }
            cursor = read.cursor;
            const ephemeral = heldText();
            if (read.events.length > 0 || ephemeral !== "") {
              controller.enqueue(
                encoder.encode(
                  read.events
                    .map(
                      (event) =>
                        `id: ${event.cursor}\nevent: mostra\ndata: ${JSON.stringify(event)}\n\n`,
                    )
                    .join("") + ephemeral,
                ),
              );
              return;
            }
            // Nothing new: wait for a commit or an update, or send a heartbeat after a while.
            if (dirty || held.length > 0) continue;
            const woke = await new Promise<"commit" | "heartbeat">((resolve) => {
              const timer = setTimeout(() => resolve("heartbeat"), HEARTBEAT_MS);
              timer.unref?.();
              wake = () => {
                clearTimeout(timer);
                resolve("commit");
              };
              if (held.length > 0) wake();
            });
            wake = undefined;
            if (woke === "heartbeat" && open) {
              controller.enqueue(encoder.encode(": keepalive\n\n"));
              return;
            }
          }
        },
        cancel() {
          close();
        },
      },
      new CountQueuingStrategy({ highWaterMark: 1 }),
    );
    return new Response(body, {
      headers: {
        ...BASE_HEADERS,
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-store",
        "x-accel-buffering": "no",
      },
    });
  };

  /**
   * `events/poll`. The frame's poll also answers with the run and live updates its view collected
   * (LL-04); the shell's poll of the same view leaves them to the frame, which is the one that shows
   * them: taking them made a page on a quick tunnel learn of a finished run only at its next renewal,
   * about 20 s later (#119).
   */
  const pollFor =
    (ephemeral: boolean) =>
    async (context: RouteContext): Promise<Response> => {
      const refused = knownRevision(context);
      if (refused) return refused;
      const page = pageOf(context);
      const badView = viewOf(context, page);
      if (badView) return badView;
      const resume = cursorOf(context.request);
      if (resume === "invalid") return malformed("`cursor` must be an event cursor.");
      const waitParam = new URL(context.request.url).searchParams.get("wait");
      const waitS = waitParam === null ? POLL_MAX_WAIT_S : Number(waitParam);
      if (!Number.isInteger(waitS) || waitS < 0 || waitS > POLL_MAX_WAIT_S) {
        return malformed(
          `\`wait\` must be a whole number of seconds from 0 to ${POLL_MAX_WAIT_S}.`,
        );
      }
      const viewId = viewIdOf(context);
      const bus = ephemeral ? options.bus : undefined;
      // Polling views collect their run and live updates between polls (LL-04).
      // Taking what is queued also starts the queue, so updates during the wait are kept.
      let early = bus?.drain(page.artifactId, viewId) ?? [];
      const withEphemeral = <T extends object>(value: T): T & { ephemeral?: unknown[] } => {
        const ephemeral = [...early, ...(bus?.drain(page.artifactId, viewId) ?? [])];
        early = [];
        return ephemeral.length > 0 ? { ...value, ephemeral } : value;
      };
      if (resume === undefined) {
        const snapshot = interaction.pageSnapshot(page);
        return jsonResponse(withEphemeral({ cursor: snapshot.cursor, events: [], snapshot }));
      }
      const revoked = (): Response =>
        answer(
          refusal(
            "MOSTRA_HYGIENE_TOKEN_REVOKED",
            "The link this page came from was revoked or has expired.",
            410,
          ).diagnostic,
          410,
        );
      const once = () => {
        const read = next(page, resume);
        return "snapshot" in read
          ? { cursor: read.snapshot.cursor, events: [], snapshot: read.snapshot }
          : { cursor: String(read.cursor), events: read.events };
      };
      try {
        const first = once();
        if (first.events.length > 0 || "snapshot" in first || waitS === 0 || early.length > 0) {
          return jsonResponse(withEphemeral(first));
        }
        let ended = false;
        const stopWaiting = new AbortController();
        const result = await new Promise<ReturnType<typeof once>>((resolve, reject) => {
          let done = false;
          const finish = (value?: ReturnType<typeof once>): void => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            unsubscribe();
            context.request.signal.removeEventListener("abort", aborted);
            // A failing read here (the ledger closing at shutdown, say) answers this request; it
            // never escapes the timer as an uncaught exception (Claude review finding 8).
            try {
              resolve(value ?? once());
            } catch (error) {
              reject(error);
            }
          };
          const aborted = (): void => finish(first);
          const unsubscribe = interaction.onCommit(() =>
            setImmediate(() => {
              if (done) return;
              // A revoked or expired link ends the poll before it reads anything more.
              if (!live(context)) {
                ended = true;
                finish(first);
                return;
              }
              try {
                const value = once();
                if (value.events.length > 0 || "snapshot" in value) finish(value);
              } catch (error) {
                done = true;
                clearTimeout(timer);
                unsubscribe();
                reject(error);
              }
            }),
          );
          const timer = setTimeout(() => finish(), waitS * 1000);
          context.request.signal.addEventListener("abort", aborted, { once: true });
          // A run or live update for this view answers the poll too.
          void bus?.wait(page.artifactId, viewId, waitS * 1000, stopWaiting.signal).then(() => {
            if (!done) finish(first);
          });
        });
        stopWaiting.abort();
        // A poll its page left (a closed tab, a verify render's context closed) has no reader:
        // nothing more is read for it, as its gateway may already be closing (WP-20).
        if (context.request.signal.aborted) return new Response(null, { status: 499 });
        // The link is checked again at the end: nothing read after it died leaves (HY-03).
        if (ended || !live(context)) return revoked();
        return jsonResponse(withEphemeral(result));
      } catch (error) {
        return failure(error);
      }
    };

  // ── The shell's own routes (WP-07) ─────────────────────────────────────────────────────
  // They run on the shell origin behind the shell's session, its exact Origin and its CSRF
  // token, none of which an artifact's page holds: only the trusted page can call them (SH-02).

  const shellSubmit = async (context: RouteContext): Promise<Response> => {
    const refused = knownRevision(context);
    if (refused) return refused;
    const request = await body(context, ShellSubmitRequest);
    if (request instanceof Response) return request;
    const waited = await cropsSettled(context, request);
    if (waited) return waited;
    const admitted = await admit(context, request);
    if (admitted) return admitted;
    const page = pageOf(context);
    let submission: SubmissionSummary & { readonly duplicate?: true };
    try {
      submission = interaction.submit(page, {
        viewId: request.viewId,
        expectedRevision: Number(request.expectedRevision),
        channel: "shell",
      });
    } catch (error) {
      return failure(error);
    }
    if (submission.duplicate !== true) {
      options.activated({
        artifactId: page.artifactId,
        control: "submit",
        viewerId: page.viewerId,
        viewId: request.viewId,
        detail: { submissionId: submission.id },
      });
    }
    return jsonResponse(submission);
  };

  const choose = async (context: RouteContext): Promise<Response> => {
    const refused = knownRevision(context);
    if (refused) return refused;
    const request = await body(context, ChooseRequest);
    if (request instanceof Response) return request;
    const page = pageOf(context);
    try {
      const result = interaction.choose(page, {
        viewId: request.viewId,
        mutationId: request.mutationId,
        baseRevision: Number(request.baseRevision),
        reviewSetId: request.reviewSetId,
        candidateId: request.candidateId,
        ...(request.label !== undefined ? { label: request.label } : {}),
      });
      if (result.applied.length > 0) {
        options.activated({
          artifactId: page.artifactId,
          control: "choose",
          viewerId: page.viewerId,
          viewId: request.viewId,
          detail: { reviewSetId: request.reviewSetId, candidateId: request.candidateId },
        });
      }
      return jsonResponse(result);
    } catch (error) {
      return failure(error);
    }
  };

  // ── Review (WP-20): comment threads on the shell origin, behind the shell's session, its exact
  // Origin, its CSRF token and the `review` scope (D97, D98). The frame can't reach them (RV-04).

  const threadIdOf = (context: RouteContext): string => context.params["threadId"] ?? "";

  const reviewThreads = async (context: RouteContext): Promise<Response> => {
    const refused = knownRevision(context);
    if (refused) return refused;
    const view = new URL(context.request.url).searchParams.get("view");
    if (view === null || !ViewId.is(view))
      return malformed("Threads are read for the page's `view`.");
    try {
      return jsonResponse(interaction.reviewThreads(pageOf(context), view));
    } catch (error) {
      return failure(error);
    }
  };

  const createThread = async (context: RouteContext): Promise<Response> => {
    const refused = knownRevision(context);
    if (refused) return refused;
    const request = await body(context, ReviewThreadRequest, REVIEW_BODY_MAX);
    if (request instanceof Response) return request;
    try {
      return jsonResponse(interaction.createThread(pageOf(context), request));
    } catch (error) {
      return failure(error);
    }
  };

  const replyThread = async (context: RouteContext): Promise<Response> => {
    const refused = knownRevision(context);
    if (refused) return refused;
    const request = await body(context, ReviewReplyRequest, REVIEW_BODY_MAX);
    if (request instanceof Response) return request;
    try {
      return jsonResponse(interaction.replyThread(pageOf(context), threadIdOf(context), request));
    } catch (error) {
      return failure(error);
    }
  };

  const threadStatus = async (context: RouteContext): Promise<Response> => {
    const refused = knownRevision(context);
    if (refused) return refused;
    const request = await body(context, ReviewStatusRequest);
    if (request instanceof Response) return request;
    try {
      return jsonResponse(
        interaction.setThreadStatus(pageOf(context), threadIdOf(context), request),
      );
    } catch (error) {
      return failure(error);
    }
  };

  /** A thread's crop, as a PNG of the shell's own origin, for the thread's card (RV-02). */
  const threadCrop = async (context: RouteContext): Promise<Response> => {
    const refused = knownRevision(context);
    if (refused) return refused;
    const found = interaction.threadCrop(pageOf(context), threadIdOf(context));
    const bytes = found ? await options.crops?.(found.blob) : undefined;
    if (!bytes) {
      return answer(
        createDiagnostic("MOSTRA_REVIEW_CROP_MISSING", {
          message: "This thread has no crop this page may see yet.",
        }),
        404,
      );
    }
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        ...BASE_HEADERS,
        "content-type": "image/png",
        // A crop never changes once set (DATA_MODEL §3), so a page may keep it.
        "cache-control": "private, max-age=31536000, immutable",
      },
    });
  };

  const follow = async (context: RouteContext): Promise<Response> => {
    const refused = knownRevision(context);
    if (refused) return refused;
    const request = await body(context, FollowRequest);
    if (request instanceof Response) return request;
    try {
      interaction.setFollowing(pageOf(context), request.follow);
      return jsonResponse({ follow: request.follow });
    } catch (error) {
      return failure(error);
    }
  };

  const carry = (context: RouteContext): Response => {
    const refused = knownRevision(context);
    if (refused) return refused;
    const page = pageOf(context);
    const wanted = Number(new URL(context.request.url).searchParams.get("version"));
    if (!Number.isSafeInteger(wanted) || wanted < 1) {
      return malformed("`version` must be a version number.");
    }
    // A link that names a version learns nothing of another (D97 item 9).
    const pinned = context.session?.grant.pinnedVersion;
    if (pinned !== undefined && wanted !== pinned) {
      return answer(
        refusal("MOSTRA_HYGIENE_SCOPE_DENIED", `This link opens version ${pinned} only.`)
          .diagnostic,
        403,
      );
    }
    const version = options.versionOf(page.artifactId, wanted);
    if (!version) {
      return answer(
        refusal("MOSTRA_HYGIENE_NOT_SERVED", `This artifact has no version ${wanted}.`, 404)
          .diagnostic,
        404,
      );
    }
    try {
      return jsonResponse(interaction.carryOver(page, version));
    } catch (error) {
      return failure(error);
    }
  };

  /** A handler of a team route without team traffic: this gateway serves neither (verify's). */
  const noTeam = (): Response =>
    answer(
      refusal("MOSTRA_HYGIENE_NOT_SERVED", "This gateway serves no respondents or presence.", 404)
        .diagnostic,
      404,
    );

  /** `respondents` (D168): the roster as the page may see it, followed for a minute. */
  const respondents = async (context: RouteContext): Promise<Response> => {
    const refused = knownRevision(context);
    if (refused) return refused;
    if (!options.team) return noTeam();
    const request = await body(context, RespondentsRequest);
    if (request instanceof Response) return request;
    const page = pageOf(context);
    try {
      interaction.checkView(page, request.viewId);
      return jsonResponse(options.team.respondents(page, request.viewId));
    } catch (error) {
      return failure(error);
    }
  };

  /** `presence` (D168, CO-04): joins, shares or leaves; never stored. */
  const presence = async (context: RouteContext): Promise<Response> => {
    const refused = knownRevision(context);
    if (refused) return refused;
    if (!options.team) return noTeam();
    const request = await body(context, PresenceRequest);
    if (request instanceof Response) return request;
    const page = pageOf(context);
    try {
      interaction.checkView(page, request.viewId);
    } catch (error) {
      return failure(error);
    }
    const outcome = options.team.presence(page, request);
    if ("limited" in outcome) {
      return jsonResponse(
        createDiagnostic("MOSTRA_TEAM_PRESENCE_RATE_LIMITED", {
          message: "This page sends presence faster than 20 updates a second.",
        }),
        {
          status: 429,
          headers: { "retry-after": String(Math.max(1, Math.ceil(outcome.retryAfterMs / 1000))) },
        },
      );
    }
    return jsonResponse(outcome.state);
  };

  return {
    fields,
    submit,
    signal,
    stream,
    poll: pollFor(true),
    shellPoll: pollFor(false),
    respondents,
    presence,
    shellSubmit,
    choose,
    follow,
    reviewThreads,
    createThread,
    replyThread,
    threadStatus,
    threadCrop,
    carry,
  };
}
