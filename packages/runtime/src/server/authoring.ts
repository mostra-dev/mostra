/**
 * Where a chat app's authoring goes (MT-08). Remote MCP's create, write, verify and publish run on
 * one of the account's linked machines, through `port/relay.author`; this module picks which, and
 * keeps a page's later requests on the machine that holds its files.
 *
 * - **A page's own machine first.** A directory names files on one machine: once a machine
 *   allocated or served a page directory, every request naming it goes there (recorded per hosted
 *   home), and one naming a hosted artifact by ID goes to its route's owner. While that machine is
 *   away, the request waits for it: `MOSTRA_REMOTE_NO_INSTANCE`, naming it.
 * - **A new page** goes to the account's chosen machine (the default the person ticked when they
 *   approved it) when it is connected and builds chat apps' pages (`full`), so it can run the
 *   page's own code; otherwise to a connected machine the server's operator runs for the account
 *   (`browser`: pages that run nothing of their own outside a browser), so a page that needs no
 *   machine is made whatever the person's machine is doing; otherwise nowhere.
 *
 * The machine refuses what its owner didn't allow, whatever this module believes (`link/`): the
 * server only routes.
 *
 * - **A machine that is starting** (MT-09, an operator's request). When no machine can take a
 *   request, and the server's operator implements `authoring.prepare`, the operator is asked first:
 *   a machine starting for the account is waited for (its binding opening is the signal, never a
 *   poll), at most the operator's `readyWithinMs` and the server's `relay.authoringWaitMs`; a busy
 *   operator, or a machine that doesn't come, refuses with `MOSTRA_REMOTE_AUTHORING_BUSY` and its
 *   wait. One question per home and reason is in flight at a time, each request keeping its own
 *   deadline; a request its client gives up on stops waiting at once.
 */
import {
  createDiagnostic,
  type PortRelayAuthorParams,
  portRelayAuthorMethod,
  type RelayAuthorMethod,
  RpcError,
} from "@mostra/protocol";
import type { AuthoringPrepareAnswer, AuthoringPrepareQuery } from "@mostra/protocol/operator";
import type { Log } from "../log.ts";
import type { AuthoringLink, HostedHome } from "./hosted.ts";

/** Where one authoring request goes, or why it goes nowhere. */
export type AuthoringRoute =
  | { readonly linkId: string; readonly session: number }
  | { readonly refused: RpcError };

/**
 * A machine takes authoring when its owner said `full` or `browser`. One that said nothing (an owner
 * older than MT-08) is sent none: its owner never chose, and it would take it unchecked.
 */
const takes = (link: AuthoringLink): boolean => link.mode === "full" || link.mode === "browser";

function noInstance(message: string): RpcError {
  return new RpcError(createDiagnostic("MOSTRA_REMOTE_NO_INSTANCE", { message }));
}

/**
 * Where a request goes: to `pinned` (the machine holding the page it names) when there is one,
 * else where a new page goes. Pure: what the home's links are now decides it.
 */
export function routeAuthoring(
  links: readonly AuthoringLink[],
  pinned: string | undefined,
): AuthoringRoute {
  if (pinned !== undefined) {
    const holder = links.find((link) => link.linkId === pinned);
    if (holder !== undefined && takes(holder) && holder.session !== undefined) {
      return { linkId: holder.linkId, session: holder.session };
    }
    // A page that runs nothing of its own can still be made again on a machine the server's
    // operator runs, whatever the person's own machine is doing: the agent hears so.
    const elsewhere = links.some((link) => link.mode === "browser" && link.session !== undefined)
      ? " A page that runs nothing of its own outside a browser can be made again now as a new page."
      : "";
    return {
      refused: noInstance(
        holder === undefined
          ? "The machine that holds this page is no longer linked to this account; create the page again."
          : !takes(holder)
            ? `The machine that holds this page no longer builds chat apps' pages.${elsewhere}`
            : `The machine that holds this page isn't connected to the server now. Start Mostra on it (mostra daemon start), then try again.${elsewhere}`,
      ),
    };
  }
  const chosen = links.find((link) => link.isDefault);
  if (chosen?.mode === "full" && chosen.session !== undefined) {
    return { linkId: chosen.linkId, session: chosen.session };
  }
  // A machine the server's operator runs builds pages that run nothing of their own outside a
  // browser: the newest connected one.
  const operated = links.find((link) => link.mode === "browser" && link.session !== undefined);
  if (operated?.session !== undefined)
    return { linkId: operated.linkId, session: operated.session };
  if (chosen !== undefined && chosen.mode !== "full") {
    return {
      refused: new RpcError(
        createDiagnostic("MOSTRA_REMOTE_AUTHORING_OFF", {
          message:
            "This account's machine for chat apps doesn't build their pages: its owner hasn't turned that on.",
        }),
      ),
    };
  }
  return {
    refused: noInstance(
      chosen !== undefined
        ? "This account's machine for chat apps isn't connected to the server now, and building and verifying run there. Start Mostra on it (mostra daemon start), then try again."
        : "No Mostra machine of this account that builds chat apps' pages is connected to the server. Link one with mostra login <server> --authoring, ticking the box that makes it your machine for chat apps.",
    ),
  };
}

/** The page a request names, by the params `@mostra/mcp`'s tools send. */
function namedPage(params: unknown): { readonly dir?: string; readonly artifactId?: string } {
  const given = (params ?? {}) as Record<string, unknown>;
  if (typeof given["dir"] === "string") return { dir: given["dir"] };
  const source = given["source"] as { path?: unknown } | undefined;
  if (typeof source?.path === "string") return { dir: source.path };
  const artifact = given["artifact"] as { path?: unknown; artifactId?: unknown } | undefined;
  if (typeof artifact?.path === "string") return { dir: artifact.path };
  if (typeof artifact?.artifactId === "string") return { artifactId: artifact.artifactId };
  return {};
}

/** How long a refusal for a machine that didn't come in time asks the agent to wait (MT-09). */
export const AUTHORING_BUSY_RETRY_MS = 15_000;

/** What a request needs to wait for a machine the operator is starting (MT-09). */
export interface AuthoringWait {
  /** The MCP caller's account. */
  readonly account: string;
  /** The operator's `authoring.prepare`, or `undefined` without the port; no answer is `undefined`. */
  readonly prepare:
    | ((query: AuthoringPrepareQuery) => Promise<AuthoringPrepareAnswer | undefined>)
    | undefined;
  /** The server's `relay.authoringWaitMs`: the longest wait, whatever the operator asks; 0 waits never. */
  readonly waitMs: number;
  /** The request's own: aborted when its client goes away, or the server stops. */
  readonly signal?: AbortSignal;
  /** The MCP client's `clientInfo` name, once the request named one. */
  readonly client?: () => string | undefined;
  readonly log: Log;
}

/** The operator's answer to one question, and when it came. */
interface Answered {
  readonly answer: AuthoringPrepareAnswer | undefined;
  readonly at: number;
}

/**
 * The operator's answers per home, by reason and page machine (MT-09): a question in flight is
 * shared, and so is a machine said to be starting, until the wait it was given ends (from when
 * the answer came, never from when a later request joined), so requests that find no machine
 * together ask once and wait on one start. A `busy` answer or no answer is dropped as it comes.
 */
const asking = new WeakMap<HostedHome, Map<string, Promise<Answered>>>();

/**
 * One MCP request's own share of the wait (the review of #361): the operator's answer it went by,
 * by question, so a tool that routes several calls (a write reads files before it applies them;
 * verify reads a fingerprint first) asks once and waits once in all, never once per call.
 */
type RequestWaits = Map<string, Answered>;

function busy(retryAfterMs: number, message?: string): RpcError {
  return new RpcError(
    createDiagnostic("MOSTRA_REMOTE_AUTHORING_BUSY", {
      message:
        message ??
        "The server's machines for chat apps' pages are starting or busy, so this request wasn't run.",
      retryAfterMs,
    }),
  );
}

/**
 * Whether a machine may still come for a request routing refused (the review of #361): a new page,
 * for which the operator may start a machine; or a page whose machine is linked and builds chat
 * apps' pages but isn't connected now. A page whose machine is no longer linked, or no longer
 * builds chat apps' pages, won't be served by waiting: its refusal stands. Pure, as routing is.
 */
export function awaitable(links: readonly AuthoringLink[], pinned: string | undefined): boolean {
  if (pinned === undefined) return true;
  const holder = links.find((link) => link.linkId === pinned);
  return holder !== undefined && takes(holder) && holder.session === undefined;
}

/**
 * The route of a request once a machine the operator is starting has had its chance (MT-09): the
 * route itself when a machine takes it, or when nobody can be asked; else the operator's answer,
 * and for `readyWithinMs` a wait for the home's links to change until one takes it, as long as is
 * left of the one wait this request was given.
 */
async function routeOrWait(
  home: HostedHome,
  pinned: string | undefined,
  method: RelayAuthorMethod,
  wait: AuthoringWait | undefined,
  mine: RequestWaits,
): Promise<AuthoringRoute> {
  const links = home.authoringLinks();
  const route = routeAuthoring(links, pinned);
  if (!("refused" in route) || wait?.prepare === undefined || !awaitable(links, pinned)) {
    return route;
  }
  const reason = pinned === undefined ? "new-page" : "page-machine-away";
  const key = `${reason}\u0000${pinned ?? ""}`;
  let answered = mine.get(key);
  if (answered === undefined) {
    let inFlight = asking.get(home);
    if (!inFlight) {
      inFlight = new Map();
      asking.set(home, inFlight);
    }
    let question = inFlight.get(key);
    if (!question) {
      const client = wait.client?.();
      const query: AuthoringPrepareQuery = {
        account: wait.account,
        home: home.id,
        reason,
        method,
        ...(pinned !== undefined ? { linkId: pinned } : {}),
        ...(client !== undefined && client !== "" ? { client: client.slice(0, 64) } : {}),
      };
      const prepare = wait.prepare;
      const shared = inFlight;
      const asked: Promise<Answered> = prepare(query).then(
        (answer) => {
          const at = Date.now();
          // A machine said to be starting is shared until the wait it was given ends; anything
          // else is asked afresh by the next request.
          if (answer !== undefined && "readyWithinMs" in answer) {
            const kept = setTimeout(
              () => {
                if (shared.get(key) === asked) shared.delete(key);
              },
              Math.min(answer.readyWithinMs, wait.waitMs),
            );
            kept.unref?.();
          } else if (shared.get(key) === asked) shared.delete(key);
          return { answer, at };
        },
        () => {
          if (shared.get(key) === asked) shared.delete(key);
          return { answer: undefined, at: Date.now() };
        },
      );
      question = asked;
      inFlight.set(key, question);
    }
    answered = await question;
    mine.set(key, answered);
  }
  const { answer, at } = answered;
  // No port, no answer, or `null`: refused as before, word for word.
  if (answer === undefined) return route;
  if ("busy" in answer) {
    wait.log.info("authoring.busy", {
      home: home.id,
      reason,
      retryAfterMs: answer.busy.retryAfterMs,
    });
    return { refused: busy(answer.busy.retryAfterMs, answer.busy.message) };
  }
  // The wait runs from the operator's answer, whatever joined it or called again since.
  const bound = at + Math.min(answer.readyWithinMs, wait.waitMs) - Date.now();
  if (bound <= 0) {
    return {
      refused: busy(
        AUTHORING_BUSY_RETRY_MS,
        wait.waitMs === 0
          ? undefined
          : "A machine for this account's pages was starting and didn't connect in time, so this request wasn't run.",
      ),
    };
  }
  return waitForMachine(home, pinned, bound, wait, route.refused);
}

/** Waits for the home's links to change until a machine takes the request, at most `bound` ms. */
function waitForMachine(
  home: HostedHome,
  pinned: string | undefined,
  bound: number,
  wait: AuthoringWait,
  refused: RpcError,
): Promise<AuthoringRoute> {
  const started = Date.now();
  return new Promise<AuthoringRoute>((resolve) => {
    let done = false;
    const finish = (route: AuthoringRoute, why: "ready" | "timeout" | "aborted"): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      stop();
      wait.signal?.removeEventListener("abort", aborted);
      wait.log.info("authoring.wait_ended", {
        home: home.id,
        why,
        waitedMs: Date.now() - started,
        listeners: home.linkListeners(),
      });
      resolve(route);
    };
    const check = (): void => {
      const route = routeAuthoring(home.authoringLinks(), pinned);
      if (!("refused" in route)) finish(route, "ready");
    };
    const aborted = (): void => finish({ refused }, "aborted");
    const stop = home.onLinksChanged(check);
    const timer = setTimeout(
      () =>
        finish(
          {
            refused: busy(
              AUTHORING_BUSY_RETRY_MS,
              "A machine for this account's pages was starting and didn't connect in time, so this request wasn't run.",
            ),
          },
          "timeout",
        ),
      bound,
    );
    timer.unref?.();
    if (wait.signal?.aborted) return aborted();
    wait.signal?.addEventListener("abort", aborted, { once: true });
    wait.log.info("authoring.waiting", { home: home.id, boundMs: bound });
    // A machine that connected between the route and the listener.
    check();
  });
}

/** One MCP request's authoring: calls go where {@link routeAuthoring} says, and are remembered. */
export interface AuthoringCaller {
  call(method: RelayAuthorMethod, params: unknown, timeoutMs: number): Promise<unknown>;
  /** The machine this request's last call went to: where its screenshots are. */
  readonly last: string | undefined;
  /** Calls the machine this request last used, else where a new page goes (a screenshot's read). */
  callLast(method: RelayAuthorMethod, params: unknown, timeoutMs: number): Promise<unknown>;
}

/**
 * The authoring of one MCP request on `home`; with `wait`, a request that finds no machine asks
 * the operator whether one is starting first (MT-09).
 */
export function authoringCaller(home: HostedHome, wait?: AuthoringWait): AuthoringCaller {
  let last: string | undefined;
  const mine: RequestWaits = new Map();
  const send = async (
    route: AuthoringRoute,
    method: RelayAuthorMethod,
    params: unknown,
    timeoutMs: number,
  ): Promise<unknown> => {
    if ("refused" in route) throw route.refused;
    last = route.linkId;
    return home.protocol.callSession(
      route.session,
      portRelayAuthorMethod.method,
      { method, params } satisfies PortRelayAuthorParams,
      timeoutMs,
    );
  };
  return {
    get last() {
      return last;
    },
    async call(method, params, timeoutMs) {
      const page = namedPage(params);
      const pinned =
        page.dir !== undefined
          ? home.authoringDir(page.dir)
          : page.artifactId !== undefined
            ? home.routeOwner(page.artifactId)
            : undefined;
      const route = await routeOrWait(home, pinned, method, wait, mine);
      const answer = await send(route, method, params, timeoutMs);
      // The machine that served a page directory holds it from now on: a directory it allocated,
      // one a create made there, or one it answered for.
      if ("linkId" in route) {
        if (method === "workspace/allocate" && typeof answer === "string") {
          home.noteAuthoringDir(answer, route.linkId);
        } else if (page.dir !== undefined && pinned === undefined) {
          home.noteAuthoringDir(page.dir, route.linkId);
        }
        const made = (answer as { dir?: unknown } | undefined)?.dir;
        if (method === "artifact/create" && typeof made === "string") {
          home.noteAuthoringDir(made, route.linkId);
        }
      }
      return answer;
    },
    async callLast(method, params, timeoutMs) {
      return send(await routeOrWait(home, last, method, wait, mine), method, params, timeoutMs);
    },
  };
}
