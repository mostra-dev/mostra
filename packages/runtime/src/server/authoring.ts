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
 */
import {
  createDiagnostic,
  type PortRelayAuthorParams,
  portRelayAuthorMethod,
  type RelayAuthorMethod,
  RpcError,
} from "@mostra/protocol";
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

/** One MCP request's authoring: calls go where {@link routeAuthoring} says, and are remembered. */
export interface AuthoringCaller {
  call(method: RelayAuthorMethod, params: unknown, timeoutMs: number): Promise<unknown>;
  /** The machine this request's last call went to: where its screenshots are. */
  readonly last: string | undefined;
  /** Calls the machine this request last used, else where a new page goes (a screenshot's read). */
  callLast(method: RelayAuthorMethod, params: unknown, timeoutMs: number): Promise<unknown>;
}

/** The authoring of one MCP request on `home`. */
export function authoringCaller(home: HostedHome): AuthoringCaller {
  let last: string | undefined;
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
      const route = routeAuthoring(home.authoringLinks(), pinned);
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
      return send(routeAuthoring(home.authoringLinks(), last), method, params, timeoutMs);
    },
  };
}
