/**
 * Authoring from a chat host, on the owner instance (INTERFACES §18.8, D165 item 5): the remote MCP
 * server relays `artifact/create`, `verify` and `publish`, and the workspace's files, to the
 * account's default owner instance as `port/relay.author`, and this module runs each here, on this
 * home's own protocol server, in an in-process session as any host would (invariant 11).
 *
 * The relay is a way in from outside this machine, so every directory it names stays inside this
 * home's MCP workspace (`MOSTRA_MCP_WORKSPACE`, default `~/mostra-artifacts`, as `mostra mcp`'s):
 * a relative one resolves there, an absolute one must already be there, and anything else is
 * `MOSTRA_ARTIFACT_PATH_INVALID`. A screenshot is read only from verify's own cache. A publish also
 * hosts the version on the server that asked and answers its hosted link.
 */
import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { defaultWorkspaceRoot, localWorkspace } from "@mostra/mcp";
import {
  ARTIFACT_PROGRESS,
  ArtifactId,
  type AuthoringMode,
  artifactCreateMethod,
  artifactGetMethod,
  artifactPublishMethod,
  artifactVerifyMethod,
  createDiagnostic,
  portRelayAuthorMethod,
  type RelayAuthorProgressParams,
  ReviewAnchor,
  RpcError,
  shareStartMethod,
} from "@mostra/protocol";
import * as z from "zod";
import type { Environment, Log } from "../log.ts";
import { attachInProcess, type ProtocolServer } from "../protocol-server/index.ts";
import { PAGE_CODE_ATTRIBUTE } from "../publish/index.ts";

/** What the owner's authoring needs. */
export interface OwnerAuthorOptions {
  readonly home: string;
  readonly env: Environment;
  readonly log: Log;
  readonly runtimeVersion: string;
  /** This home's protocol server, once it exists. */
  readonly protocol: () => ProtocolServer | undefined;
  /** The servers an artifact is hosted on now. */
  readonly hostedOn: (artifactId: string) => readonly string[];
  /**
   * Renders a review comment's crop of a version this home holds, from the answers a hosted home
   * sends (WP-20, D183 item 4), keeping it in this home's blobs too. Absent: crops are refused.
   */
  readonly crop?: (
    request: OwnerCropRequest,
    how: {
      /**
       * The page's own code reaches only the public internet while it is drawn: the crop is for a
       * machine an operator's key links (MT-08).
       */
      readonly confined: boolean;
    },
  ) => Promise<{
    readonly png: Uint8Array;
    readonly width: number;
    readonly height: number;
  }>;
  /**
   * Sends a relayed verify's stage back to the server that asked (`relay/author.progress`,
   * #157), best effort.
   */
  readonly progress?: (server: string, params: RelayAuthorProgressParams) => void;
}

/** Answers `port/relay.author` from the server `server`. */
/** A hosted home's request for a crop of one of this home's versions (`review/crop`). */
export interface OwnerCropRequest {
  readonly artifactId: string;
  readonly versionId: string;
  readonly threadId: string;
  /** The hosted home's view and viewer of the comment, for a host's `capture` port. */
  readonly viewId: string;
  readonly viewerId: string;
  readonly anchor: ReviewAnchor;
  readonly draft: Readonly<Record<string, unknown>>;
  readonly state: Readonly<Record<string, unknown>>;
  /** Who the page acts as for the crop (finding 2): the artifact's owner, or a viewer by name. */
  readonly viewer?: { readonly owner: true } | { readonly owner: false; readonly name?: string };
  /** The hosted artifact's live values as its viewers last saw them; no producer runs. */
  readonly live?: readonly {
    readonly key: string;
    readonly revision: number;
    readonly value: string;
    readonly at: string;
  }[];
}

const CropRequest = z.object({
  artifactId: ArtifactId.schema,
  versionId: z.string().regex(/^ver_[0-9A-HJKMNP-TV-Z]{26}$/),
  threadId: z.string().regex(/^thr_[0-9A-HJKMNP-TV-Z]{26}$/),
  viewId: z.string().regex(/^vw_[0-9A-HJKMNP-TV-Z]{26}$/),
  viewerId: z.string().regex(/^vwr_[0-9A-HJKMNP-TV-Z]{26}$/),
  anchor: ReviewAnchor,
  draft: z.record(z.string(), z.unknown()),
  state: z.record(z.string(), z.unknown()),
  viewer: z
    .union([
      z.object({ owner: z.literal(true) }),
      z.object({ owner: z.literal(false), name: z.string().max(256).optional() }),
    ])
    .optional(),
  live: z
    .array(
      z.object({
        key: z.string().min(1).max(256),
        revision: z.int().min(1),
        value: z.string(),
        at: z.string().max(64),
      }),
    )
    .max(1024)
    .optional(),
});

/**
 * How a relayed authoring request runs here (MT-08): `full`, the page's code and all, or `browser`,
 * where nothing the page brings runs outside a browser.
 */
export type AuthorMode = Exclude<AuthoringMode, "off">;

export type OwnerAuthor = (server: string, params: unknown, mode: AuthorMode) => Promise<unknown>;

/**
 * The relayed methods a link answers without its owner having turned authoring on (MT-08): a
 * comment's crop of a page this machine already shares to that server, rendered with no server
 * code. Every other method builds, verifies, publishes or reads a chat app's workspace here.
 */
export const AUTHOR_METHODS_WITHOUT_AUTHORING: ReadonlySet<string> = new Set(["review/crop"]);

/** The eight bytes every PNG file starts with. */
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function outside(message: string): RpcError {
  return new RpcError(createDiagnostic("MOSTRA_ARTIFACT_PATH_INVALID", { message }));
}

/**
 * Where `path` really is: the real path of its deepest ancestor that exists, with the rest of the
 * path (not made yet) after it. A link anywhere along the existing part is followed, so a directory
 * not made yet can't be placed outside a root through a link inside it (MT-08).
 */
function realOfDeepestExisting(path: string): string {
  const rest: string[] = [];
  let at = path;
  for (;;) {
    try {
      return join(realpathSync.native(at), ...rest.reverse());
    } catch {
      const parent = dirname(at);
      if (parent === at) return path;
      rest.push(basename(at));
      at = parent;
    }
  }
}

/** Whether `inner` is `outer` or inside it. */
function within(outer: string, inner: string): boolean {
  const between = relative(outer, inner);
  return between === "" || (!between.startsWith("..") && !isAbsolute(between));
}

/** Creates the owner's answer to relayed authoring. */
export function createOwnerAuthor(options: OwnerAuthorOptions): OwnerAuthor {
  const configured = options.env["MOSTRA_MCP_WORKSPACE"];
  /**
   * Where each mode's authoring keeps its files (MT-08). `full`, on a person's own machine, uses
   * the workspace `mostra mcp` uses there. `browser`, on a machine an operator's key links, uses
   * one inside this home, never one beside it: homes the operator runs side by side on one machine
   * never share a workspace, whatever environment it gives them.
   */
  const spaces = {
    full: resolve(
      configured !== undefined && configured !== "" ? configured : defaultWorkspaceRoot(),
    ),
    browser: join(options.home, "workspace"),
  } as const;
  const workspaces = {
    full: localWorkspace(spaces.full),
    browser: localWorkspace(spaces.browser),
  } as const;
  const verifyCache = join(options.home, "cache", "verify");

  /** A directory the relay names, inside the mode's workspace or refused. */
  const dirOf = (mode: AuthorMode, dir: unknown): string => {
    if (typeof dir !== "string" || dir === "") throw outside("Name an artifact's directory.");
    const root = spaces[mode];
    const absolute = isAbsolute(dir) ? resolve(dir) : workspaces[mode].resolveDir(dir);
    // A directory not made yet is judged by where its deepest existing ancestor really is: a link
    // the owner keeps inside the workspace can't carry a new directory outside it (MT-08).
    const real = realOfDeepestExisting(absolute);
    const base = realOfDeepestExisting(root);
    if (!within(root, absolute) || !within(base, real)) {
      throw outside(
        `A chat host's authoring stays inside this machine's Mostra workspace (${root}); ${dir} is outside it.`,
      );
    }
    return absolute;
  };

  /** Whether a path (an artifact's source) lies inside the mode's workspace, where it really is. */
  const insideWorkspace = (mode: AuthorMode, path: string): boolean =>
    within(realOfDeepestExisting(spaces[mode]), realOfDeepestExisting(resolve(path)));

  /**
   * One call on this home's protocol server, in a session of its own. A `browser` session carries
   * its mode, so verify, publish and create run nothing the page brings outside a browser (MT-08).
   */
  const local = async <P, R>(
    mode: AuthorMode,
    method: { readonly method: string } & Parameters<
      Awaited<ReturnType<typeof attachInProcess>>["client"]["peer"]["call"]
    >[0],
    params: P,
    listen?: Parameters<typeof attachInProcess>[4],
  ): Promise<R> => {
    const protocol = options.protocol();
    if (protocol === undefined) {
      throw new RpcError(
        createDiagnostic("MOSTRA_REMOTE_NO_INSTANCE", {
          message: "This Mostra instance is still starting; try again in a moment.",
        }),
      );
    }
    const { client } = await attachInProcess(
      protocol,
      { name: "mostra-remote-author", version: options.runtimeVersion },
      mode === "browser" ? { [PAGE_CODE_ATTRIBUTE]: "browser" } : {},
      5000,
      listen,
    );
    try {
      return (await client.peer.call(method, params as never)) as R;
    } finally {
      client.close();
    }
  };

  return async (server, raw, mode) => {
    const { method, params } = portRelayAuthorMethod.params.parse(raw);
    const given = (params ?? {}) as Record<string, unknown>;
    const workspace = workspaces[mode];
    options.log.info("link.author", { server, method, mode });
    switch (method) {
      case "workspace/root":
        return spaces[mode];
      case "workspace/allocate":
        return workspace.allocateDir(
          typeof given["title"] === "string" ? given["title"] : undefined,
        );
      case "workspace/read": {
        const content = await workspace.read(
          dirOf(mode, given["dir"]),
          String(given["path"] ?? ""),
        );
        return content === undefined ? {} : { content: Buffer.from(content).toString("base64") };
      }
      case "workspace/fingerprint": {
        // The owner's files are the source a relayed verify runs on (#157, Opus 6, Fable 4).
        const fingerprint = await workspace.fingerprint?.(dirOf(mode, given["dir"]));
        return fingerprint === undefined ? {} : { fingerprint };
      }
      case "workspace/apply": {
        const write = Array.isArray(given["write"]) ? given["write"] : [];
        const deletes = Array.isArray(given["delete"]) ? given["delete"] : [];
        return workspace.apply(dirOf(mode, given["dir"]), {
          write: write.map((file) => {
            const entry = file as { path?: unknown; content?: unknown };
            return {
              path: String(entry.path ?? ""),
              content: Buffer.from(String(entry.content ?? ""), "base64"),
            };
          }),
          delete: deletes.map(String),
        });
      }
      case "review/crop": {
        // Only for an artifact this home shares to that server, and only a version of it here.
        const request = CropRequest.safeParse(given);
        if (!request.success || options.crop === undefined) return {};
        if (!options.hostedOn(request.data.artifactId).includes(server)) return {};
        // On a machine an operator's key links, the page's own code reaches only the public
        // internet while it is drawn (MT-08).
        const cropped = await options.crop(request.data as OwnerCropRequest, {
          confined: mode === "browser",
        });
        return {
          png: Buffer.from(cropped.png).toString("base64"),
          width: cropped.width,
          height: cropped.height,
        };
      }
      case "verify/screenshot": {
        const path = resolve(String(given["path"] ?? ""));
        let real = path;
        try {
          real = realpathSync.native(path);
        } catch {
          return {};
        }
        // Only verify's own screenshots: a `.png` inside its cache, by name and by where the name
        // really leads, whose bytes are a PNG; nothing else of the cache (a run's scratch ledger,
        // its keys, a cached verdict) crosses the relay (Fable review of WP-30, 10).
        if (
          !path.toLowerCase().endsWith(".png") ||
          !within(verifyCache, path) ||
          !within(realpathSync.native(verifyCache), real)
        ) {
          return {};
        }
        try {
          const bytes = await readFile(real);
          return bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)
            ? { png: bytes.toString("base64") }
            : {};
        } catch {
          return {};
        }
      }
      case "artifact/create":
        return local(mode, artifactCreateMethod, { ...given, dir: dirOf(mode, given["dir"]) });
      case "artifact/get": {
        // The relay asks which artifact a directory is; it learns that and its title, never this
        // home's own links (their secrets open its local pages) or anything else of the artifact.
        const artifact = given["artifact"] as { path?: unknown; artifactId?: unknown } | undefined;
        const byPath = artifact?.path !== undefined;
        const detail = await local<object, { id: string; title: string; source?: string }>(
          mode,
          artifactGetMethod,
          {
            artifact: byPath
              ? { path: dirOf(mode, artifact.path) }
              : { artifactId: String(artifact?.artifactId ?? "") },
          },
        );
        // By ID, only an artifact the chat app could reach anyway: one in the workspace, or one
        // this machine shares to that server. Any other is answered as an unknown one (MT-08).
        if (
          !byPath &&
          !options.hostedOn(detail.id).includes(server) &&
          !(detail.source !== undefined && insideWorkspace(mode, detail.source))
        ) {
          throw new RpcError(
            // The answer an unknown ID gets: whether it exists here isn't told.
            createDiagnostic("MOSTRA_ARTIFACT_NOT_FOUND", {
              message: `No artifact ${String(artifact?.artifactId ?? "")} was published in this home.`,
            }),
          );
        }
        return { id: detail.id, title: detail.title };
      }
      case "artifact/verify": {
        const source = given["source"] as { path?: unknown } | undefined;
        // Its stages go back as they start, so a chat host's agent hears where verify is (#157).
        const token = given["progressToken"];
        const listen =
          typeof token === "string" && options.progress !== undefined
            ? {
                notifications: [ARTIFACT_PROGRESS],
                onNotification: (method: string, raw: unknown) => {
                  if (method !== ARTIFACT_PROGRESS) return;
                  const progress = raw as {
                    progressToken?: unknown;
                    stage?: unknown;
                    fraction?: unknown;
                  };
                  if (progress.progressToken !== token || typeof progress.stage !== "string")
                    return;
                  options.progress?.(server, {
                    progressToken: token,
                    stage: progress.stage,
                    ...(typeof progress.fraction === "number"
                      ? { fraction: progress.fraction }
                      : {}),
                  });
                },
              }
            : undefined;
        return local(
          mode,
          artifactVerifyMethod,
          { ...given, source: { path: dirOf(mode, source?.path) } },
          listen,
        );
      }
      case "artifact/publish": {
        const source = given["source"] as { path?: unknown } | undefined;
        const receipt = await local<object, { artifactId: string; url?: string; tokenId?: string }>(
          mode,
          artifactPublishMethod,
          { ...given, source: { path: dirOf(mode, source?.path) } },
        );
        // A publish from a chat host also hosts the version on the server it came through
        // (D165 item 5): a first share there pushes it; once hosted, every publish is pushed.
        if (!options.hostedOn(receipt.artifactId).includes(server)) {
          await local(mode, shareStartMethod, {
            artifact: { artifactId: receipt.artifactId },
            via: "remote",
            server,
          });
        }
        // The receipt crosses the relay without this home's default link: its secret opens the
        // local page, and the server answers its own hosted link instead.
        const { url: _local, tokenId: _token, ...crossing } = receipt;
        return crossing;
      }
      default:
        throw outside(`The relay serves no authoring method ${method as string}.`);
    }
  };
}
