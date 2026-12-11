/**
 * Shares (HY-04, HY-05, D158): an artifact opened to viewers beyond this machine through a tunnel
 * the instance drives. A share opens the gateway's faces for its tunnel (D158 item 1), the tunnel
 * tool's processes that forward to them, and a link of its own at the tunnel's shell address
 * (D97 item 10); it ends at its TTL, on `share/stop`, when its link is revoked, or when its tunnel
 * can't continue, and every end revokes its link and stops what only it used.
 *
 * - **Tailnet** (Tailscale Serve): the shell's and each artifact's face keep leased ports, served
 *   on the device's name at the same port numbers, so tailnet links survive restarts. Requests
 *   carry the tailnet person, who becomes the viewer (D158 item 2).
 * - **Funnel**: the shell on 443 and two artifacts on 8443 and 10000 (D158 item 4), public.
 * - **Cloudflare** quick tunnels: one per face, each a site of its own, so worker-mode frames
 *   (D70), and pages long-poll, since quick tunnels hold responses back. A quick tunnel's address
 *   dies with its process, so its share ends with it; after a restart Mostra sets it up again at a
 *   new address, its link the same person's, and the next share of the page returns it (#394).
 *
 * A public link minted for no one is a person of its own (D158 item 2): a new share of a page
 * continues the person of its last link when that link ended without its owner's word, and warns
 * when it would leave an earlier link's person's comments and unsent answers out of sight
 * (`people.ts`, D194 item 4).
 *
 * ```ts
 * const shares = createShares({ ledger, log, gateway, capabilities, interaction, artifacts, … });
 * const share = await shares.start({ artifact: { artifactId }, via: "cloudflare", ttl: "1h" });
 * share.url; // https://<random>.trycloudflare.com/a/art_…#t=…
 * ```
 */
import { delimiter, join } from "node:path";
import {
  ALL_SCOPES,
  type ArtifactDetail,
  type ArtifactRef,
  createDiagnostic,
  type Diagnostic,
  durationMs,
  PUBLIC_SHARE_DEFAULT_TTL,
  PUBLIC_SHARE_MAX_TTL_MS,
  type RespondentLink,
  RpcError,
  type Share,
  ShareId,
  type ShareListParams,
  type ShareStartParams,
  type ShareStartResult,
  type ShareStopParams,
  type ShareVia,
  shareListMethod,
  shareStartMethod,
  shareStopMethod,
} from "@mostra/protocol";
import type { Capabilities, FaceHandle, FaceSpec, Gateway } from "../gateway/index.ts";
import { checkRespondentLinks, faceKey } from "../gateway/index.ts";
import { appendEvent, type Interaction } from "../interaction/index.ts";
import {
  InflightRequests,
  type Ledger,
  type LedgerDb,
  recordedResult,
  recordResult,
  requestKey,
} from "../ledger/index.ts";
import type { Environment, Log } from "../log.ts";
import type { ProcessManager } from "../processes/index.ts";
import { handler, type MethodHandler } from "../protocol-server/index.ts";
import { hostnameResolves, quickTunnel } from "./cloudflare.ts";
import { continuable, hiddenPeople, personOf, publicVia } from "./people.ts";
import {
  expose,
  FUNNEL_ARTIFACT_PORTS,
  FUNNEL_SHELL_PORT,
  type TailnetDevice,
  tailnetDevice,
} from "./tailscale.ts";
import type { Tunnel } from "./tunnel.ts";

/** How often active shares are checked for an expired or revoked link. */
const SWEEP_MS = 30_000;

/** How a tailnet or Funnel tunnel that ended by itself is set up again: after 1, 4 and 16 s. */
const RESTART_DELAYS_MS: readonly number[] = [1_000, 4_000, 16_000];

/** How long a restart keeps trying to set a share up again before ending it (Tailscale starting). */
const RECOVERY_DELAYS_MS: readonly number[] = [0, 5_000, 15_000, 30_000, 60_000];

/** How long a quick tunnel's name may take to appear before its link is handed out anyway. */
const PROBE_MS = 30_000;

/** Options for {@link createShares}. */
export interface SharesOptions {
  readonly ledger: Ledger;
  readonly log: Log;
  readonly gateway: Gateway;
  readonly capabilities: Capabilities;
  readonly interaction: Interaction;
  readonly artifacts: { get(ref: ArtifactRef): ArtifactDetail };
  readonly processes: ProcessManager;
  /** Where the tools are looked up (`PATH`, `MOSTRA_TAILSCALE`, `MOSTRA_CLOUDFLARED`). */
  readonly environment: Environment;
  /** The tools' own environment: the artifact allowlist (proxies, certificates, `PATH`). */
  readonly toolEnvironment: Environment;
  /** The home's cache, for the quick tunnel's empty configuration. */
  readonly cacheDir: string;
  /** The clock, in milliseconds. */
  readonly now: () => number;
  /** How long a public address is probed before its link goes out; 0 turns probing off (tests). */
  readonly probeMs?: number;
  /** How often active shares are checked for an expired or revoked link (tests shorten it). */
  readonly sweepMs?: number;
  /**
   * Shares to a remote server (`via: "remote"`, D165, INTERFACES §18.2): the owner's link hosts
   * the artifact and mints the link on its hosted home. Absent, `remote` shares are refused.
   */
  readonly remote?: RemoteShares;
}

/** What a `remote` share needs of the owner's link to a server (INTERFACES §18.2). */
export interface RemoteShares {
  /**
   * Pushes the artifact's latest version to the server (`server`, else the default) and mints a
   * link on its hosted home, keeping the link's secret where only this home can read it.
   */
  mint(input: {
    readonly artifactId: string;
    readonly server?: string | undefined;
    readonly scopes?: ShareStartParams["scopes"];
    readonly ttl?: ShareStartParams["ttl"];
    readonly viewer?: ShareStartParams["viewer"];
    /** What the hosted copy's shared state starts as (MT-09, #232); default `carry`. */
    readonly state?: ShareStartParams["state"];
  }): Promise<{
    readonly server: string;
    readonly url: string;
    readonly tokenId: string;
    readonly hostname: string;
    readonly expiresAt?: string | undefined;
  }>;
  /**
   * Names expected respondents on the server's hosted home (`roster/add`, D168), each with a
   * personal link there; idempotent by `ref`, so a retried share returns the same links.
   */
  respondents(input: {
    readonly server: string;
    readonly artifactId: string;
    readonly respondents: NonNullable<ShareStartParams["respondents"]>;
    readonly scopes?: ShareStartParams["scopes"];
    readonly ttl?: ShareStartParams["ttl"];
  }): Promise<readonly RespondentLink[]>;
  /** A minted link again, from what this home kept; `undefined` once it can't be. */
  url(server: string, tokenId: string): string | undefined;
  /** Revokes a link on the server's hosted home; fails with `MOSTRA_REMOTE_UNREACHABLE`. */
  revoke(server: string, tokenId: string): Promise<void>;
  /** The servers the artifact is hosted on now. */
  hosting(artifactId: string): string[];
  /**
   * Ends hosting on a server and brings the artifact's shared state home (MT-09, #232): the
   * hosted home revokes the link (when given) and hands the state back in one transaction, and
   * this home takes it with its revision and stops hosting there. `false` when the server is older
   * than this release: the link is revoked and the artifact stays hosted. Fails with
   * `MOSTRA_REMOTE_UNREACHABLE`, ending nothing.
   */
  release(server: string, artifactId: string, tokenId: string | undefined): Promise<boolean>;
}

/** The shares of one instance. */
export interface Shares {
  /** `share/start`, `share/stop` and `share/list`. */
  methods(): MethodHandler[];
  /** How many shares are active: each keeps a daemon from its idle exit (D133). */
  count(): number;
  /** The active shares, for `instance/status`: without their links, which carry secrets. */
  active(): Share[];
  /**
   * Sets shares up again after a restart, and ends what can't continue: tailnet and Funnel shares
   * at their addresses, quick tunnels' at new ones, as the same people (#394).
   */
  recover(): Promise<void>;
  /** Stops every tunnel; shares stay active in the ledger, for the next start to set up again. */
  close(): Promise<void>;
}

interface ShareRow {
  id: string;
  artifact_id: string;
  via: ShareVia;
  hostname: string;
  token_id: string;
  mode: "cookie" | "worker";
  plan_json: string;
  started_at: string;
  expires_at: string | null;
  stopped_at: string | null;
  stop_reason: string | null;
}

/** One face a share uses, as its plan records it. */
interface PlannedFace {
  readonly key: string;
  readonly listener: "shell" | "artifact";
  /** The tunnel's external port (Tailscale), or none (Cloudflare). */
  readonly external?: number;
}

interface Plan {
  readonly faces: readonly PlannedFace[];
  /** A `remote` share's server: it has no faces of its own (its pages are the server's). */
  readonly server?: string;
  /**
   * A quick tunnel's caller's `PATH` (MT-09, #319), kept so a restart finds `cloudflared` where
   * the share did, to set the share up again (#394).
   */
  readonly searchPath?: string;
  /**
   * Set up again after a restart, at a new address, as the person of the share it continues
   * (#394, D194 item 4): the next `share/start` of the page returns it, once.
   */
  readonly restored?: true;
  /** The share whose person this one continues. */
  readonly continues?: string;
}

/** A running tunnel and the shares that use it. */
interface Exposure {
  tunnel: Tunnel;
  readonly refs: Set<string>;
  readonly start: () => Promise<Tunnel>;
  readonly via: ShareVia;
  restarting: boolean;
}

/** Creates the shares of one instance. */
export function createShares(options: SharesOptions): Shares {
  const { ledger, log, gateway, capabilities, interaction } = options;
  const exposures = new Map<string, Exposure>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const inflight = new InflightRequests();
  let closed = false;
  let chain: Promise<unknown> = Promise.resolve();
  /** Share starts and stops run one at a time, so refcounts and port plans never race. */
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = chain.then(task, task);
    chain = run.catch(() => undefined);
    return run;
  };
  const toolContext = {
    processes: options.processes,
    log,
    env: { ...options.toolEnvironment, ...pick(options.environment) },
  };
  /**
   * The context `cloudflared` is looked for in when one share starts: the caller's `PATH` before
   * this process's own, which is the one it started with (#319). A restart sets a quick tunnel up
   * again with the `PATH` its share recorded.
   */
  const toolsFor = (searchPath: string | undefined): typeof toolContext => {
    if (searchPath === undefined || searchPath === "") return toolContext;
    const own = toolContext.env["PATH"] ?? toolContext.env["Path"];
    const joined = own === undefined || own === "" ? searchPath : `${searchPath}${delimiter}${own}`;
    return { ...toolContext, env: { ...toolContext.env, PATH: joined, Path: joined } };
  };
  const iso = (ms: number): string => new Date(ms).toISOString();

  const row = (shareId: string): ShareRow | undefined =>
    ledger.read((db) => db.get<ShareRow>("SELECT * FROM share WHERE id = ?", shareId));

  const toShare = (found: ShareRow): Share => {
    const server = (JSON.parse(found.plan_json) as Plan).server;
    // A share follows its link through rotations (`view/rotate`): its token now. A remote share's
    // link is its hosted home's.
    const tokenId = server === undefined ? capabilities.current(found.token_id) : found.token_id;
    const url =
      found.stopped_at !== null
        ? undefined
        : server === undefined
          ? gateway.reveal(tokenId)
          : options.remote?.url(server, tokenId);
    const artifactKey = (JSON.parse(found.plan_json) as Plan).faces.find(
      (face) => face.listener === "artifact",
    )?.key;
    const artifactOrigin =
      found.stopped_at === null && artifactKey !== undefined
        ? gateway.face(artifactKey)?.origin()
        : undefined;
    return {
      shareId: found.id,
      artifactId: found.artifact_id,
      via: found.via,
      ...(url !== undefined ? { url } : {}),
      hostname: found.hostname,
      ...(artifactOrigin !== undefined ? { artifactOrigin } : {}),
      mode: found.mode,
      tokenId,
      startedAt: found.started_at,
      ...(found.expires_at !== null ? { expiresAt: found.expires_at } : {}),
      state: found.stopped_at === null ? "active" : "stopped",
      ...(found.stopped_at !== null ? { stoppedAt: found.stopped_at } : {}),
      ...(found.stop_reason !== null ? { stopReason: found.stop_reason } : {}),
    };
  };

  const activeRows = (): ShareRow[] =>
    ledger.read((db) =>
      db.all<ShareRow>("SELECT * FROM share WHERE stopped_at IS NULL ORDER BY started_at DESC"),
    );

  // ── Tunnels ──────────────────────────────────────────────────────────────────────────────

  /**
   * The tunnel of a face, started for `shareId` or joined when it runs already. A tunnel that
   * ends by itself is set up again (Tailscale, whose address is the device's) or ends every share
   * that used it (Cloudflare, whose address died with it).
   */
  const acquire = async (
    key: string,
    shareId: string,
    via: ShareVia,
    start: () => Promise<Tunnel>,
  ): Promise<Tunnel> => {
    const running = exposures.get(key);
    if (running?.restarting) {
      // Its process ended and is being started again (Opus review of WP-13): a new share never
      // gets a link through a tunnel that isn't there. This runs inside the lifecycle's turn,
      // which the restart waits for, so it can't wait for the restart in turn.
      throw new RpcError(
        createDiagnostic("MOSTRA_SHARE_TUNNEL_FAILED", {
          message:
            "This share's tunnel stopped a moment ago and is being started again; try again in a few seconds.",
        }),
      );
    }
    if (running) {
      running.refs.add(shareId);
      return running.tunnel;
    }
    const tunnel = await start();
    const exposure: Exposure = { tunnel, refs: new Set([shareId]), start, via, restarting: false };
    exposures.set(key, exposure);
    watch(key, exposure);
    return tunnel;
  };

  const watch = (key: string, exposure: Exposure): void => {
    const current = exposure.tunnel;
    void current.ended.then(async (end) => {
      if (closed || exposures.get(key) !== exposure || exposure.tunnel !== current) return;
      log.warn("share.tunnel_dropped", { key, code: end.code, lines: end.lines.slice(-3) });
      if (exposure.via !== "cloudflare") {
        exposure.restarting = true;
        for (const delay of RESTART_DELAYS_MS) {
          await new Promise((resolve) => setTimeout(resolve, delay));
          if (closed || exposures.get(key) !== exposure) return;
          try {
            // One at a time with starts and stops (GPT review of WP-13): a share stopped while
            // this start was under way must not be left with the tunnel it started.
            const restored = await serial(async () => {
              if (closed || exposures.get(key) !== exposure) return false;
              const tunnel = await exposure.start();
              if (closed || exposures.get(key) !== exposure) {
                await tunnel.stop();
                return false;
              }
              exposure.tunnel = tunnel;
              return true;
            });
            if (!restored) return;
            exposure.restarting = false;
            log.info("share.tunnel_restored", { key });
            watch(key, exposure);
            return;
          } catch (error) {
            log.warn("share.tunnel_restart_failed", { key, error: (error as Error).message });
          }
        }
      }
      // The tunnel can't continue: every share that used it ends, and says why.
      for (const shareId of [...exposure.refs]) {
        await serial(() => stop(shareId, "tunnel")).catch((error: unknown) =>
          log.error("share.stop_failed", { shareId, error }),
        );
      }
    });
  };

  /** Drops a share's hold on a face's tunnel, stopping it and closing the face when unused. */
  const release = async (key: string, shareId: string): Promise<void> => {
    const exposure = exposures.get(key);
    if (exposure) {
      exposure.refs.delete(shareId);
      if (exposure.refs.size > 0) return;
      exposures.delete(key);
      await exposure.tunnel.stop();
    }
    // Its external port (Funnel's 8443 or 10000) is free for the next share (GPT review of WP-13).
    externalPorts.delete(key);
    // A tailnet face keeps its lease, so the next tailnet share has the same address.
    await gateway.closeFace(key, !key.startsWith("tailnet:"));
  };

  // ── Starting ─────────────────────────────────────────────────────────────────────────────

  /** The ttl a share's link gets: public shares 1 hour by default and at most 7 days (D158). */
  const lifetime = (via: ShareVia, ttl: ShareStartParams["ttl"]): number | undefined => {
    if (via === "tailnet") return ttl === undefined ? undefined : durationMs(ttl);
    const ms = durationMs(ttl ?? PUBLIC_SHARE_DEFAULT_TTL);
    if (ms > PUBLIC_SHARE_MAX_TTL_MS) {
      throw new RpcError(
        createDiagnostic("MOSTRA_SHARE_TTL_INVALID", {
          message: `A public share lasts at most 7 days; ${ttl} is longer.`,
        }),
      );
    }
    return ms;
  };

  /** Opens a face and its tunnel for a share, or joins the ones that run already. */
  const faceFor = async (
    spec: FaceSpec,
    shareId: string,
    tunnel: (face: FaceHandle) => Promise<Tunnel>,
    held: string[],
  ): Promise<FaceHandle> => {
    const face = await gateway.openFace(spec);
    held.push(face.key);
    const running = await acquire(face.key, shareId, spec.by as ShareVia, () => tunnel(face));
    face.setOrigin(running.origin);
    return face;
  };

  /** Sets up a share's faces and tunnels; on failure releases what it took. */
  const setUp = async (
    shareId: string,
    artifactId: string,
    via: ShareVia,
    planned: Plan | undefined,
    searchPath?: string,
  ): Promise<{ shell: FaceHandle; artifact: FaceHandle; plan: Plan; hostname: string }> => {
    const tools = toolsFor(searchPath);
    const held: string[] = [];
    try {
      if (via === "cloudflare") {
        const group = `cloudflare:${shareId}`;
        const context = { ...tools, cacheDir: options.cacheDir };
        const spec = (listener: "shell" | "artifact"): FaceSpec => ({
          by: "cloudflare",
          group,
          listener,
          ...(listener === "artifact" ? { artifactId, mode: "worker" as const } : {}),
          via: "token",
          lease: false,
          streams: false,
        });
        // Both tunnels start at once; both outcomes are awaited before either is judged, so a
        // failure never releases a sibling still starting, whose tunnel would outlive it (GPT
        // review of WP-13).
        const settled = await Promise.allSettled([
          faceFor(
            spec("shell"),
            shareId,
            (face) => quickTunnel(context, { local: face.local, ownerRef: face.key }),
            held,
          ),
          faceFor(
            spec("artifact"),
            shareId,
            (face) => quickTunnel(context, { local: face.local, ownerRef: face.key }),
            held,
          ),
        ]);
        const failed = settled.find((outcome) => outcome.status === "rejected");
        if (failed) throw failed.reason;
        const [shell, artifact] = settled.map(
          (outcome) => (outcome as PromiseFulfilledResult<FaceHandle>).value,
        ) as [FaceHandle, FaceHandle];
        await Promise.all([probe(shell.origin()), probe(artifact.origin())]);
        return {
          shell,
          artifact,
          plan: {
            faces: [
              { key: shell.key, listener: "shell" },
              { key: artifact.key, listener: "artifact" },
            ],
          },
          hostname: new URL(shell.origin() as string).hostname,
        };
      }
      const device = await tailnetDevice(toolContext);
      const ours = (port: number): boolean =>
        [...exposures.entries()].some(
          ([key, exposure]) => exposure.via !== "cloudflare" && planPort(key) === port,
        );
      const free = (port: number): boolean => !device.served.has(port) || ours(port);
      if (via === "tailnet") {
        const spec = (listener: "shell" | "artifact"): FaceSpec => ({
          by: "tailnet",
          group: "tailnet",
          listener,
          ...(listener === "artifact" ? { artifactId } : {}),
          via: "tailnet",
          lease: true,
        });
        const serveAt = (face: FaceHandle): Promise<Tunnel> => {
          if (!free(face.port)) throw portTaken(face.port, "Serve");
          return tailnetTunnel(device, "serve", face.port, face);
        };
        const shell = await faceFor(spec("shell"), shareId, serveAt, held);
        const artifact = await faceFor(spec("artifact"), shareId, serveAt, held);
        return {
          shell,
          artifact,
          plan: {
            faces: [
              { key: shell.key, listener: "shell", external: shell.port },
              { key: artifact.key, listener: "artifact", external: artifact.port },
            ],
          },
          hostname: device.hostname,
        };
      }
      // Funnel: the shell on 443, each artifact on one of the two other ports.
      const spec = (listener: "shell" | "artifact"): FaceSpec => ({
        by: "funnel",
        group: "funnel",
        listener,
        ...(listener === "artifact" ? { artifactId } : {}),
        via: "token",
        // Leased, so a restart reopens its faces on the same local ports and the session cookies
        // their names carry keep working at the same public addresses (GPT review of WP-13).
        lease: true,
      });
      const shellKey = faceKey("funnel", "shell");
      if (!exposures.has(shellKey) && !free(FUNNEL_SHELL_PORT))
        throw portTaken(FUNNEL_SHELL_PORT, "Funnel");
      const shell = await faceFor(
        spec("shell"),
        shareId,
        (face) => tailnetTunnel(device, "funnel", FUNNEL_SHELL_PORT, face),
        held,
      );
      const artifactKey = faceKey("funnel", "artifact", artifactId);
      const plannedPort = planned?.faces.find((face) => face.key === artifactKey)?.external;
      const port =
        planPort(artifactKey) ??
        // The port its recorded plan names (after a restart) when no other face took it, else
        // the first free one.
        [plannedPort, ...FUNNEL_ARTIFACT_PORTS].find(
          (candidate): candidate is number =>
            candidate !== undefined &&
            free(candidate) &&
            ![...externalPorts].some(([key, taken]) => key !== artifactKey && taken === candidate),
        );
      if (port === undefined) {
        throw new RpcError(
          createDiagnostic("MOSTRA_SHARE_PORTS_EXHAUSTED", {
            message: `Tailscale Funnel's ports for artifacts (${FUNNEL_ARTIFACT_PORTS.join(" and ")}) are in use: two artifacts are shared through Funnel already, or this device's own configuration uses them.`,
          }),
        );
      }
      const artifact = await faceFor(
        spec("artifact"),
        shareId,
        (face) => tailnetTunnel(device, "funnel", port, face),
        held,
      );
      return {
        shell,
        artifact,
        plan: {
          faces: [
            { key: shell.key, listener: "shell", external: FUNNEL_SHELL_PORT },
            { key: artifact.key, listener: "artifact", external: port },
          ],
        },
        hostname: device.hostname,
      };
    } catch (error) {
      for (const key of held) await release(key, shareId).catch(() => undefined);
      throw error;
    }
  };

  /** The external ports of running Tailscale tunnels, by face key. */
  const externalPorts = new Map<string, number>();
  const planPort = (key: string): number | undefined => externalPorts.get(key);

  const tailnetTunnel = async (
    device: TailnetDevice,
    feature: "serve" | "funnel",
    port: number,
    face: FaceHandle,
  ): Promise<Tunnel> => {
    const tunnel = await expose(toolContext, device, {
      feature,
      port,
      local: face.local,
      ownerRef: face.key,
    });
    externalPorts.set(face.key, port);
    return tunnel;
  };

  const portTaken = (port: number, feature: string): RpcError =>
    new RpcError(
      createDiagnostic("MOSTRA_SHARE_PORTS_EXHAUSTED", {
        message: `Port ${port} of this device is in use by its own Tailscale ${feature} configuration, which Mostra never takes over.`,
      }),
    );

  /**
   * Waits until a quick tunnel's name exists at Cloudflare's resolvers, so the link never meets a
   * cached miss on this machine or a viewer's phone; nothing here resolves it before then.
   */
  const probe = async (origin: string | undefined): Promise<void> => {
    const budget = options.probeMs ?? PROBE_MS;
    if (origin === undefined || budget <= 0) return;
    const hostname = new URL(origin).hostname;
    // Only a real quick tunnel's name is new to the world's resolvers.
    if (!hostname.endsWith(".trycloudflare.com")) return;
    if (!(await hostnameResolves(hostname, budget))) {
      log.warn("share.name_unresolved", { hostname, budgetMs: budget });
    }
  };

  /** A share to a remote server: hosted there, its link minted there (INTERFACES §18.2). */
  const startRemote = async (
    params: ShareStartParams,
    detail: { readonly id: string },
    key: ReturnType<typeof requestKey>,
  ): Promise<ShareStartResult> => {
    const remote = options.remote;
    if (!remote) {
      throw new RpcError(
        createDiagnostic("MOSTRA_HOST_INVALID_PARAMS", {
          message: "This instance shares to no remote server.",
        }),
        -32602,
      );
    }
    const minted = await remote.mint({
      artifactId: detail.id,
      server: params.server,
      scopes: params.scopes,
      ttl: params.ttl,
      viewer: params.viewer,
      state: params.state,
    });
    const shareId = ShareId.create();
    const startedAt = options.now();
    ledger.write((db) => {
      db.run(
        "INSERT INTO share (id, artifact_id, via, hostname, token_id, mode, plan_json, started_at, expires_at, stopped_at, stop_reason) VALUES (?, ?, 'remote', ?, ?, 'worker', ?, ?, ?, NULL, NULL)",
        shareId,
        detail.id,
        minted.hostname,
        minted.tokenId,
        JSON.stringify({ faces: [], server: minted.server } satisfies Plan),
        iso(startedAt),
        minted.expiresAt ?? null,
      );
      appendEvent(db, {
        artifactId: detail.id,
        type: "share.started",
        payload: { shareId, via: "remote", hostname: minted.hostname, server: minted.server },
      });
      if (key !== undefined) recordResult(db, key, { shareId });
    });
    schedule(shareId, minted.expiresAt);
    log.info("share.started", { shareId, artifactId: detail.id, via: "remote" });
    return { ...toShare(row(shareId) as ShareRow), url: minted.url };
  };

  const start = async (params: ShareStartParams): Promise<ShareStartResult> => {
    const detail = options.artifacts.get(params.artifact);
    if (!detail.latestVersion && detail.versions.length === 0) {
      throw new RpcError(
        createDiagnostic("MOSTRA_ARTIFACT_VERSION_NOT_FOUND", {
          message: `The artifact ${detail.id} has no published version to share.`,
        }),
      );
    }
    if (params.respondents !== undefined && params.respondents.length > 0) {
      // Expected respondents are named on a hosted share (D168): their links are the hosted
      // home's. Over a tunnel each viewer is already their own (a tailnet person, a link's own
      // viewer), and `mostra roster add` names respondents with local personal links.
      if (params.via !== "remote") {
        throw new RpcError(
          createDiagnostic("MOSTRA_HOST_INVALID_PARAMS", {
            message:
              "Expected respondents are named on a share to a remote server (via remote); for local links use roster/add.",
          }),
          -32602,
        );
      }
      if (params.viewer !== undefined) {
        throw new RpcError(
          createDiagnostic("MOSTRA_HOST_INVALID_PARAMS", {
            message:
              "A share names either one viewer for its link or expected respondents, each with a link of their own: not both.",
          }),
          -32602,
        );
      }
    }
    const withRespondents = async (share: ShareStartResult): Promise<ShareStartResult> => {
      const respondents = params.respondents;
      if (respondents === undefined || respondents.length === 0 || !options.remote) return share;
      const shared = row(share.shareId) as ShareRow;
      const plan = JSON.parse(shared.plan_json) as Plan;
      const links = await options.remote.respondents({
        server: plan.server as string,
        artifactId: detail.id,
        respondents,
        scopes: params.scopes,
        ttl: params.ttl,
      });
      // Each respondent's link is their own, never the share's own nor another's (#184): what
      // the server answered is checked before anything is printed, and the links' token IDs
      // (never their secrets, D97 item 2) are logged, so a sighting can be checked against the
      // hosted roster without anyone comparing secrets by eye.
      checkRespondentLinks(links, [shared.token_id]);
      log.info("share.respondents", {
        shareId: share.shareId,
        artifactId: detail.id,
        tokenIds: links.map(({ link }) => link.tokenId),
      });
      return { ...share, respondents: [...links] };
    };
    const key = requestKey("share/start", params);
    if (key !== undefined) {
      const replay = ledger.read((db) => recordedResult<{ shareId: string }>(db, key));
      const found = replay ? row(replay.shareId) : undefined;
      if (found) return withRespondents(withUrl(toShare(found)));
    }
    if (params.via === "remote") return withRespondents(await startRemote(params, detail, key));
    const ttlMs = lifetime(params.via, params.ttl);
    // A public link names a person only when asked (`viewer`); otherwise it continues one, or is a
    // new one (#394, D194 item 4). Tailnet links are their tailnet people's, remote ones the
    // server's.
    const unnamed =
      publicVia(params.via) &&
      params.viewer === undefined &&
      (params.respondents ?? []).length === 0;
    // The link a restart set up again is the page's person's (#394, D194 item 8). A share naming
    // scopes is a link of its own (one asking for a view-only link must never get back a link
    // that can answer), and so is one when that link has fewer than every scope (review of #405,
    // finding 7). Otherwise the link is handed over as it is when the share asks nothing else;
    // asked for a lifetime (`--ttl`, how most shares are made) or another tunnel, the share is
    // made as asked, as the same person, and the link set up again, whose address nobody was
    // given, ends.
    const waiting = unnamed && params.scopes === undefined ? restoredOf(detail.id) : undefined;
    const theirs = waiting && fullScopes(waiting) ? waiting : undefined;
    if (theirs && params.via === "cloudflare" && params.ttl === undefined) {
      return handOver(theirs, key);
    }
    const shareId = ShareId.create();
    const { shell, artifact, plan, hostname } = await setUp(
      shareId,
      detail.id,
      params.via,
      undefined,
      params.searchPath,
    );
    const shellOrigin = shell.origin() as string;
    const startedAt = options.now();
    const warnings: Diagnostic[] = [];
    const record = (): ReturnType<typeof gateway.mintAt> =>
      ledger.write((db) => {
        const continued = theirs
          ? {
              shareId: theirs.id,
              viewerId: personOf(db, current(theirs.token_id)),
              reason: "restart",
            }
          : unnamed
            ? continuable(db, detail.id, options.now(), current)
            : undefined;
        const viewerId =
          params.viewer !== undefined
            ? interaction.viewerForSpec(db, params.viewer)
            : continued?.viewerId;
        const link = gateway.mintAt(
          { artifactId: detail.id, shellOrigin, scopes: params.scopes, ttlMs, viewerId },
          db,
        );
        db.run(
          "INSERT INTO share (id, artifact_id, via, hostname, token_id, mode, plan_json, started_at, expires_at, stopped_at, stop_reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)",
          shareId,
          detail.id,
          params.via,
          hostname,
          link.tokenId,
          params.via === "cloudflare" ? "worker" : "cookie",
          JSON.stringify({
            ...plan,
            ...(params.via === "cloudflare" && params.searchPath
              ? { searchPath: params.searchPath }
              : {}),
            ...(continued ? { continues: continued.shareId } : {}),
          } satisfies Plan),
          iso(startedAt),
          link.expiresAt ?? null,
        );
        appendEvent(db, {
          artifactId: detail.id,
          type: "share.started",
          payload: { shareId, via: params.via, hostname, artifactOrigin: artifact.origin() },
        });
        if (key !== undefined) recordResult(db, key, { shareId });
        if (continued?.viewerId !== undefined) {
          warnings.push(continuedWarning(continued.reason));
        } else if (unnamed) {
          for (const person of hiddenPeople(db, detail.id, options.now(), current)) {
            warnings.push(hiddenWarning(person));
          }
        }
        return link;
      });
    let minted: ReturnType<typeof gateway.mintAt>;
    try {
      minted = record();
    } catch (error) {
      // Nothing was recorded: what the share set up goes again.
      for (const face of plan.faces) await release(face.key, shareId).catch(() => undefined);
      throw error;
    }
    schedule(shareId, minted.expiresAt);
    log.info("share.started", { shareId, artifactId: detail.id, via: params.via, hostname });
    // The share asked for is recorded and is the answer; the link set up again in its place ends
    // as a share does, and a tunnel that won't stop cleanly is logged, never the caller's failure.
    if (theirs) {
      await stop(theirs.id, "stopped").catch((error: unknown) =>
        log.warn("share.stop_failed", { shareId: theirs.id, error }),
      );
    }
    const started = row(shareId) as ShareRow;
    return { ...toShare(started), url: minted.url, ...(warnings.length > 0 ? { warnings } : {}) };
  };

  const current = (tokenId: string): string => capabilities.current(tokenId);

  /**
   * The page's quick-tunnel share a restart set up again and no share has taken yet (#394): it is
   * the person's link at its new address. None when there are none, or several (several people's
   * links: each stays theirs, and `share/list` shows them).
   */
  const restoredOf = (artifactId: string): ShareRow | undefined => {
    const restored = activeRows().filter(
      (found) =>
        found.artifact_id === artifactId &&
        found.via === "cloudflare" &&
        (JSON.parse(found.plan_json) as Plan).restored === true,
    );
    return restored.length === 1 ? restored[0] : undefined;
  };

  /**
   * Whether a share's link allows everything a request naming no scopes gets: a link set up again
   * from a view-only one isn't handed to a plain share, whose link may answer (review of #405,
   * finding 7).
   */
  const fullScopes = (found: ShareRow): boolean => {
    const scopes = capabilities.grant(capabilities.current(found.token_id))?.scopes ?? [];
    return (
      scopes.length === ALL_SCOPES.length && ALL_SCOPES.every((scope) => scopes.includes(scope))
    );
  };

  /** Returns the link a restart set up again to the share that asked for the page, once. */
  const handOver = (found: ShareRow, key: ReturnType<typeof requestKey>): ShareStartResult => {
    const { restored: _restored, ...plan } = JSON.parse(found.plan_json) as Plan;
    ledger.write((db) => {
      db.run("UPDATE share SET plan_json = ? WHERE id = ?", JSON.stringify(plan), found.id);
      if (key !== undefined) recordResult(db, key, { shareId: found.id });
    });
    log.info("share.handed_over", { shareId: found.id, artifactId: found.artifact_id });
    return {
      ...withUrl(toShare(row(found.id) as ShareRow)),
      warnings: [
        createDiagnostic("MOSTRA_SHARE_VISITOR_CONTINUED", {
          message:
            "Mostra restarted, so this page's link was set up again at a new address, as the same person. Give it to them, not someone else: it opens their comments and unsent answers.",
        }),
      ],
    };
  };

  const withUrl = (share: Share): ShareStartResult => ({
    ...share,
    url: share.url ?? gateway.reveal(share.tokenId) ?? "",
  });

  // ── Ending ───────────────────────────────────────────────────────────────────────────────

  const schedule = (shareId: string, expiresAt: string | undefined): void => {
    if (expiresAt === undefined) return;
    const delay = Math.max(0, Date.parse(expiresAt) - options.now());
    // Timers past ~24.8 days overflow; the sweep ends those.
    if (delay > 2 ** 31 - 1) return;
    const timer = setTimeout(() => {
      timers.delete(shareId);
      void serial(() => stop(shareId, "expired")).catch((error: unknown) =>
        log.error("share.stop_failed", { shareId, error }),
      );
    }, delay);
    timer.unref?.();
    timers.set(shareId, timer);
  };

  /**
   * Ends a share once: its link is revoked (unless it expired or was revoked already), the
   * ledger records why, and its faces' tunnels stop when no other share uses them.
   */
  const stop = async (shareId: string, reason: string): Promise<Share | undefined> => {
    const found = row(shareId);
    if (!found || found.stopped_at !== null) return undefined;
    const server = (JSON.parse(found.plan_json) as Plan).server;
    // A remote share's link lives on its hosted home: revoked there first, so a share listed as
    // stopped never leaves a live link behind (`MOSTRA_REMOTE_UNREACHABLE` keeps it active). The
    // artifact's last share there ending by its owner's word also brings its shared state home,
    // with the link's end in the hosted home's one transaction (MT-09, #232).
    if (server !== undefined && reason !== "expired" && reason !== "revoked") {
      if (lastRemoteShare(found, server)) {
        await options.remote?.release(server, found.artifact_id, found.token_id);
      } else {
        await options.remote?.revoke(server, found.token_id);
      }
    }
    const at = options.now();
    ledger.write((db: LedgerDb) => {
      db.run(
        "UPDATE share SET stopped_at = ?, stop_reason = ? WHERE id = ?",
        iso(at),
        reason,
        shareId,
      );
      if (server === undefined && reason !== "expired" && reason !== "revoked") {
        capabilities.revoke(capabilities.current(found.token_id), db);
      }
      appendEvent(db, {
        artifactId: found.artifact_id,
        type: "share.stopped",
        payload: { shareId, via: found.via, hostname: found.hostname, reason },
      });
    });
    const timer = timers.get(shareId);
    if (timer !== undefined) clearTimeout(timer);
    timers.delete(shareId);
    const plan = JSON.parse(found.plan_json) as Plan;
    for (const face of plan.faces) await release(face.key, shareId);
    log.info("share.stopped", { shareId, via: found.via, reason });
    return toShare(row(shareId) as ShareRow);
  };

  /** Whether no other share of the artifact to that server is active: hosting there ends with it. */
  const lastRemoteShare = (found: ShareRow, server: string): boolean =>
    activeRows().every(
      (other) =>
        other.id === found.id ||
        other.artifact_id !== found.artifact_id ||
        other.via !== "remote" ||
        (JSON.parse(other.plan_json) as Plan).server !== server,
    );

  /**
   * Brings home the shared state of an artifact still hosted on servers where none of its shares
   * is active (one that expired, or a share made before this release ended): `share/stop` of the
   * artifact, or of its share that already ended, ends hosting there too (MT-09, #232).
   */
  const releaseIdle = async (artifactId: string, only?: string): Promise<void> => {
    const remote = options.remote;
    if (!remote) return;
    for (const server of remote.hosting(artifactId)) {
      if (only !== undefined && server !== only) continue;
      const busy = activeRows().some(
        (other) =>
          other.artifact_id === artifactId &&
          other.via === "remote" &&
          (JSON.parse(other.plan_json) as Plan).server === server,
      );
      if (busy) continue;
      // Best effort (the review of #321, finding 5): the shares asked for have stopped, and a
      // server that can't be reached now keeps the state, consistent and reachable, until a later
      // stop of the artifact brings it home.
      await remote
        .release(server, artifactId, undefined)
        .catch((error: unknown) =>
          log.warn("share.state_kept", { artifactId, server, error: (error as Error).message }),
        );
    }
  };

  /** Ends shares whose link expired or was revoked since (`view/revoke` of a share's link). */
  const sweep = async (): Promise<void> => {
    for (const found of activeRows()) {
      const expired = found.expires_at !== null && Date.parse(found.expires_at) <= options.now();
      // A remote share's link is its hosted home's: only its lifetime is known here.
      if (found.via === "remote") {
        if (expired) await serial(() => stop(found.id, "expired"));
        continue;
      }
      const grant = capabilities.grant(capabilities.current(found.token_id));
      if (grant?.live) continue;
      await serial(() => stop(found.id, expired ? "expired" : "revoked"));
    }
  };
  const sweeper = setInterval(() => {
    void sweep().catch((error: unknown) => log.error("share.sweep_failed", { error }));
  }, options.sweepMs ?? SWEEP_MS);
  sweeper.unref?.();

  // ── After a restart ──────────────────────────────────────────────────────────────────────

  const restore = async (found: ShareRow): Promise<void> => {
    const plan = JSON.parse(found.plan_json) as Plan;
    let last: unknown;
    for (const delay of RECOVERY_DELAYS_MS) {
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
      if (closed) return;
      try {
        // The share is judged inside the lifecycle's turn (Opus review of WP-13): a `share/stop`
        // queued meanwhile ran first, and nothing is set up for a share that ended.
        const restored = await serial(async () => {
          const current = row(found.id);
          if (closed || !current || current.stopped_at !== null) return false;
          await setUp(found.id, found.artifact_id, found.via, plan);
          return true;
        });
        if (!restored) return;
        schedule(found.id, found.expires_at ?? undefined);
        log.info("share.restored", { shareId: found.id, via: found.via });
        return;
      } catch (error) {
        last = error;
        log.warn("share.restore_failed", { shareId: found.id, error: (error as Error).message });
      }
    }
    log.warn("share.restore_gave_up", {
      shareId: found.id,
      error: last instanceof Error ? last.message : String(last),
    });
    await serial(() => stop(found.id, "tunnel"));
  };

  /**
   * Sets a quick tunnel's share up again after a restart (#394, D194 item 4): new tunnels, so a new
   * address, and a new link there bound to the person the ended one acted for, with what is left
   * of its lifetime; the ended share stops with `restart`. A tunnel that can't be set up again
   * ends it with `tunnel`, and the next public share of the page may continue its person.
   */
  const reshare = async (found: ShareRow): Promise<void> => {
    const plan = JSON.parse(found.plan_json) as Plan;
    let last: unknown;
    for (const delay of RECOVERY_DELAYS_MS) {
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
      if (closed) return;
      try {
        const done = await serial(async () => {
          const ended = row(found.id);
          if (closed || !ended || ended.stopped_at !== null) return true;
          const grant = capabilities.grant(capabilities.current(found.token_id));
          const expiresMs = found.expires_at === null ? undefined : Date.parse(found.expires_at);
          if (!grant?.live || (expiresMs !== undefined && expiresMs <= options.now())) {
            await stop(
              found.id,
              expiresMs !== undefined && expiresMs <= options.now() ? "expired" : "revoked",
            );
            return true;
          }
          const shareId = ShareId.create();
          const set = await setUp(
            shareId,
            found.artifact_id,
            "cloudflare",
            undefined,
            plan.searchPath,
          );
          const shellOrigin = set.shell.origin() as string;
          // The new link and its share are recorded together, before the ended one stops: a
          // failure leaves the ended share as it was, for the next try, and its tunnels go.
          let link: ReturnType<typeof gateway.mintAt>;
          try {
            link = ledger.write((db) => {
              const person = personOf(db, grant.tokenId);
              const minted = gateway.mintAt(
                {
                  artifactId: found.artifact_id,
                  shellOrigin,
                  scopes: grant.scopes,
                  // Its lifetime ends no later than the ended link's would have (a token's grant
                  // never changes once minted, so it is minted short by a second, not trimmed).
                  ttlMs:
                    expiresMs === undefined
                      ? undefined
                      : Math.max(1, expiresMs - options.now() - 1_000),
                  viewerId: person,
                },
                db,
              );
              db.run(
                "INSERT INTO share (id, artifact_id, via, hostname, token_id, mode, plan_json, started_at, expires_at, stopped_at, stop_reason) VALUES (?, ?, 'cloudflare', ?, ?, 'worker', ?, ?, ?, NULL, NULL)",
                shareId,
                found.artifact_id,
                set.hostname,
                minted.tokenId,
                JSON.stringify({
                  ...set.plan,
                  ...(plan.searchPath ? { searchPath: plan.searchPath } : {}),
                  restored: true,
                  continues: found.id,
                } satisfies Plan),
                iso(options.now()),
                minted.expiresAt ?? null,
              );
              appendEvent(db, {
                artifactId: found.artifact_id,
                type: "share.started",
                payload: {
                  shareId,
                  via: "cloudflare",
                  hostname: set.hostname,
                  artifactOrigin: set.artifact.origin(),
                },
              });
              return minted;
            });
          } catch (error) {
            for (const face of set.plan.faces) {
              await release(face.key, shareId).catch(() => undefined);
            }
            throw error;
          }
          await stop(found.id, "restart");
          schedule(shareId, link.expiresAt);
          log.info("share.restored", { shareId, continues: found.id, via: "cloudflare" });
          return true;
        });
        if (done) return;
      } catch (error) {
        last = error;
        log.warn("share.restore_failed", { shareId: found.id, error: (error as Error).message });
      }
    }
    log.warn("share.restore_gave_up", {
      shareId: found.id,
      error: last instanceof Error ? last.message : String(last),
    });
    await serial(() => stop(found.id, "tunnel"));
  };

  return {
    methods: () => [
      handler(shareStartMethod, (params) => {
        const key = requestKey("share/start", params);
        const run = (): Promise<ShareStartResult> => serial(() => start(params));
        return key === undefined ? run() : inflight.run(key, run);
      }),
      handler(shareStopMethod, (params: ShareStopParams) =>
        serial(async () => {
          if ((params.shareId === undefined) === (params.artifact === undefined)) {
            throw new RpcError(
              createDiagnostic("MOSTRA_HOST_INVALID_PARAMS", {
                message: "share/stop names either `shareId` or `artifact`, not both or neither.",
              }),
              -32602,
            );
          }
          let ids: string[];
          let idle: { artifactId: string; server?: string } | undefined;
          if (params.shareId !== undefined) {
            const named = row(params.shareId);
            if (named !== undefined && named.stopped_at !== null && named.via === "remote") {
              const plan = JSON.parse(named.plan_json) as Plan;
              idle = {
                artifactId: named.artifact_id,
                ...(plan.server !== undefined ? { server: plan.server } : {}),
              };
            }
            if (!named) {
              throw new RpcError(
                createDiagnostic("MOSTRA_SHARE_NOT_FOUND", {
                  message: `No share ${params.shareId} exists in this home.`,
                }),
              );
            }
            ids = [params.shareId];
          } else {
            const artifactId = options.artifacts.get(params.artifact as ArtifactRef).id;
            ids = activeRows()
              .filter((found) => found.artifact_id === artifactId)
              .map((found) => found.id);
            idle = { artifactId };
          }
          const stopped: Share[] = [];
          for (const id of ids) {
            const ended = await stop(id, "stopped");
            if (ended) stopped.push(ended);
          }
          if (idle !== undefined) await releaseIdle(idle.artifactId, idle.server);
          return { stopped };
        }),
      ),
      handler(shareListMethod, (params: ShareListParams) => {
        const artifactId =
          params.artifact === undefined ? undefined : options.artifacts.get(params.artifact).id;
        const rows = ledger.read((db) =>
          db.all<ShareRow>(
            params.all === true
              ? "SELECT * FROM share ORDER BY stopped_at IS NOT NULL, started_at DESC"
              : "SELECT * FROM share WHERE stopped_at IS NULL ORDER BY started_at DESC",
          ),
        );
        return {
          shares: rows
            .filter((found) => artifactId === undefined || found.artifact_id === artifactId)
            .map(toShare),
        };
      }),
    ],
    count: () =>
      ledger.read(
        (db) =>
          db.get<{ count: number }>("SELECT COUNT(*) AS count FROM share WHERE stopped_at IS NULL")
            ?.count ?? 0,
      ),
    // Status is read by tools that print it (`mostra inspect`, bug reports): a share's link and
    // its secret appear only where asked for, `share/start` and `share/list` (Opus review of
    // WP-13; capability tokens stay out of every other output).
    active: () =>
      activeRows().map((found) => {
        const { url: _url, ...rest } = toShare(found);
        return rest;
      }),
    async recover() {
      const pending: Promise<void>[] = [];
      for (const found of activeRows()) {
        const expired = found.expires_at !== null && Date.parse(found.expires_at) <= options.now();
        // A remote share needs nothing set up again: its pages are the server's.
        if (found.via === "remote") {
          if (expired) await serial(() => stop(found.id, "expired"));
          else schedule(found.id, found.expires_at ?? undefined);
          continue;
        }
        const grant = capabilities.grant(capabilities.current(found.token_id));
        if (expired || !grant?.live) {
          await serial(() => stop(found.id, expired ? "expired" : "revoked"));
        } else if (found.via === "cloudflare") {
          // A quick tunnel's address died with the instance that ran it: the share is set up
          // again at a new address, its link the same person's (#394, D194 item 4).
          pending.push(reshare(found));
        } else {
          pending.push(restore(found));
        }
      }
      await Promise.all(pending);
    },
    async close() {
      closed = true;
      clearInterval(sweeper);
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      const running = [...exposures.values()];
      exposures.clear();
      await Promise.all(running.map((exposure) => exposure.tunnel.stop()));
    },
  };
}

/** The variables that name the tools outright, passed to the lookup from the instance's own. */
function pick(env: Environment): Environment {
  const out: Record<string, string> = {};
  // The test fakes (`MOSTRA_TEST_TUNNELS`) and what they are told to play.
  if (env["MOSTRA_TEST_TUNNELS"]) {
    for (const [name, value] of Object.entries(env)) {
      if (
        (name === "MOSTRA_TEST_TUNNELS" || name.startsWith("MOSTRA_FAKE_")) &&
        value !== undefined
      ) {
        out[name] = value;
      }
    }
  }
  for (const name of [
    "MOSTRA_TAILSCALE",
    "MOSTRA_CLOUDFLARED",
    "MOSTRA_TEST_TOOLS_PATH_ONLY",
    "PATH",
    "Path",
    "ProgramFiles",
    "ProgramFiles(x86)",
  ]) {
    const value = env[name];
    if (value !== undefined) out[name] = value;
  }
  return out;
}

/** The directory of a home's share files (the quick tunnel's empty configuration). */
export function shareCacheDir(home: string): string {
  return join(home, "cache", "share");
}

/** The warning that a share continues the person of the page's last link (#394). */
function continuedWarning(reason: string): Diagnostic {
  const ended = reason === "tunnel" ? "ended when its tunnel stopped" : "ended by a restart";
  return createDiagnostic("MOSTRA_SHARE_VISITOR_CONTINUED", {
    message: `This link continues the person who used this page's last link (${ended}). Give it to them, not someone else: it opens their comments and unsent answers.`,
  });
}

/** The warning that an earlier link's person has comments or answers this link won't show. */
function hiddenWarning(person: { ref: string; comments: number; unsent: boolean }): Diagnostic {
  const comments =
    person.comments === 0
      ? ""
      : person.comments === 1
        ? "1 comment"
        : `${String(person.comments)} comments`;
  const what = [comments, person.unsent ? "unsent answers" : ""].filter(Boolean).join(" and ");
  return createDiagnostic("MOSTRA_SHARE_VISITOR_HIDDEN", {
    message: `An earlier link's person has ${what} on this page, which this link won't show. To give them a link that keeps them, share again with --viewer ${person.ref}.`,
  });
}
