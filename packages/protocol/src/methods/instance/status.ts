import * as z from "zod";
import { defineMethod, type MethodDefinition } from "../../method.ts";
import { RemoteLink } from "../../remote.ts";
import { wireRegistry } from "../../wire-registry.ts";
import { InstanceInfo } from "../mostra/initialize.ts";
import { Share } from "../share/start.ts";

/** The params of `instance/status` (INTERFACES §6): none. */
export type InstanceStatusParams = Record<string, never>;

/** One child process the instance supervises. */
export interface ChildProcessStatus {
  /** The process ID. The child leads its own process group, so this is also its group ID. */
  readonly pid: number;
  /** What the child is: `builder`, `verify`, `worker`, `pty-host`, `demo`, `install` and so on. */
  readonly kind: string;
  /** What the child serves, such as an artifact or version ID. */
  readonly ownerRef: string;
  /** When the instance started it (RFC 3339, UTC). */
  readonly startedAt: string;
}

/** Where the gateway listens (D99, WP-05). */
export interface GatewayStatus {
  /** The address its listeners bind: `127.0.0.1` unless the instance started with `--bind`. */
  readonly bind: string;
  /** The shell's origin, where every capability link points. */
  readonly shell: string;
  /** The artifact origins it is serving now, one per opened artifact. */
  readonly artifacts: readonly { readonly artifactId: string; readonly origin: string }[];
  /**
   * The gateway's external addresses (D158 item 1): a share's tunnel addresses and a host's
   * external bases, each a listener of its own on loopback (WP-13).
   */
  readonly faces?: readonly FaceStatus[];
}

/** One external address of the gateway (D158 item 1). */
export interface FaceStatus {
  /** The origin browsers use. */
  readonly origin: string;
  /** The loopback origin the tunnel or the host forwards it to. */
  readonly local: string;
  /** Which listener it fronts: the shell, or one artifact's frame. */
  readonly listener: "shell" | "artifact";
  /** The artifact, for an artifact's face. */
  readonly artifactId?: string;
  /** Who keeps it: a share's tunnel (`tailnet`, `funnel`, `cloudflare`) or a host (`host`). */
  readonly by: "tailnet" | "funnel" | "cloudflare" | "host" | (string & {});
}

/**
 * The result of `instance/status`. The packages that add ports, deliveries, shares and versions
 * add their fields here (INTERFACES §6).
 */
export interface InstanceStatusResult {
  /** The instance itself. */
  readonly instance: InstanceInfo;
  /** When the instance took ownership of its home (RFC 3339, UTC). */
  readonly startedAt: string;
  /** The control socket clients attach to. */
  readonly socket: string;
  /** How many protocol connections are open, this one included. */
  readonly connections: number;
  /** The child processes the instance supervises. */
  readonly processes: readonly ChildProcessStatus[];
  /** Where the gateway listens, once it has started (WP-05). */
  readonly gateway?: GatewayStatus;
  /** The outbox per host (WP-06, D105): how many deliveries are in each state. */
  readonly deliveries?: readonly DeliveryCounts[];
  /** The artifact workers, one per active version with server code (WP-08, RT-03). */
  readonly workers?: readonly WorkerStatus[];
  /** When the daemon exits for lack of work, if it will (WP-08, RT-08); absent: it won't. */
  readonly idleExitAt?: string;
  /**
   * Whether this daemon exits after 30 idle minutes: started without `--always-on`, and no login
   * service keeps the home's daemon running (MT-09, #297). Absent for a host-spawned instance.
   */
  readonly idleExits?: boolean;
  /**
   * The active shares (WP-13, D158), which keep a daemon from its idle exit. Their `url` is left
   * out here, since status is printed where a link's secret mustn't appear: `share/list` gives it.
   */
  readonly shares?: readonly Share[];
  /** This home's links to remote servers (WP-29, `remote/status`), for `mostra status`. */
  readonly links?: readonly RemoteLink[];
}

/** One artifact version's worker (RT-03, D62). */
export interface WorkerStatus {
  /** The artifact. */
  readonly artifactId: string;
  /** The version. */
  readonly versionId: string;
  /**
   * `starting`, `ready`, `backoff` (it crashed and restarts on the next request after `retryAt`),
   * `parked` (it crashed more than 5 times in 10 minutes, FAILURE_MODEL §2), `stopped`.
   */
  readonly state: "starting" | "ready" | "backoff" | "parked" | "stopped";
  /** The worker's process, while it runs locally. */
  readonly pid?: number;
  /** Crashes in the last 10 minutes. */
  readonly crashes: number;
  /** The last crash's cause, such as `out of memory` or `event loop blocked for 10 s`. */
  readonly lastCause?: string;
  /** When a worker in `backoff` may start again. */
  readonly retryAt?: string;
  /** Calls, runs and live producers it serves now. */
  readonly active: number;
}

/** The Zod schema of the `WorkerStatus` type. */
export const WorkerStatus: z.ZodType<WorkerStatus> = z
  .object({
    artifactId: z.string(),
    versionId: z.string(),
    state: z.enum(["starting", "ready", "backoff", "parked", "stopped"]),
    pid: z.int().min(1).exactOptional(),
    crashes: z.int().min(0),
    lastCause: z.string().exactOptional(),
    retryAt: z.string().exactOptional(),
    active: z.int().min(0),
  })
  .register(wireRegistry, { id: "WorkerStatus", description: "One artifact version's worker." });

/** One host's deliveries by state (D105). */
export interface DeliveryCounts {
  /** The host's client name; empty for Mostra's built-in adapter (D105). */
  readonly owner: string;
  /** Whether a connection of this host has the submissions port registered now. */
  readonly connected: boolean;
  /** Deliveries not yet answered terminally. */
  readonly pending: number;
  /** Deliveries the host accepted. */
  readonly delivered: number;
  /** Deliveries the host rejected terminally. */
  readonly rejected: number;
  /** Deliveries the host declared undeliverable. */
  readonly undeliverable: number;
}

/** The Zod schema of the `DeliveryCounts` type. */
export const DeliveryCounts: z.ZodType<DeliveryCounts> = z
  .object({
    owner: z.string(),
    connected: z.boolean(),
    pending: z.int().min(0),
    delivered: z.int().min(0),
    rejected: z.int().min(0),
    undeliverable: z.int().min(0),
  })
  .register(wireRegistry, {
    id: "DeliveryCounts",
    description: "One host's deliveries by state, and whether it is connected.",
  });

/** The Zod schema of the `GatewayStatus` type. */
export const GatewayStatus: z.ZodType<GatewayStatus> = z
  .object({
    bind: z.string(),
    shell: z.string(),
    artifacts: z.array(z.object({ artifactId: z.string(), origin: z.string() })).readonly(),
    faces: z
      .array(
        z.object({
          origin: z.string(),
          local: z.string(),
          listener: z.enum(["shell", "artifact"]),
          artifactId: z.string().exactOptional(),
          by: z.string(),
        }),
      )
      .readonly()
      .exactOptional(),
  })
  .register(wireRegistry, { id: "GatewayStatus", description: "Where the gateway listens." });

/** The Zod schema of the `ChildProcessStatus` type. */
export const ChildProcessStatus: z.ZodType<ChildProcessStatus> = z
  .object({
    pid: z.int().min(1),
    kind: z.string(),
    ownerRef: z.string(),
    startedAt: z.iso.datetime(),
  })
  .register(wireRegistry, {
    id: "ChildProcessStatus",
    description: "One child process the instance supervises.",
  });

const params: z.ZodType<InstanceStatusParams> = z
  .object({})
  .register(wireRegistry, { id: "InstanceStatusParams" });

const result: z.ZodType<InstanceStatusResult> = z
  .object({
    instance: InstanceInfo,
    startedAt: z.iso.datetime(),
    socket: z.string(),
    connections: z.int().min(0),
    processes: z.array(ChildProcessStatus).readonly(),
    gateway: GatewayStatus.exactOptional(),
    deliveries: z.array(DeliveryCounts).readonly().exactOptional(),
    workers: z.array(WorkerStatus).readonly().exactOptional(),
    idleExitAt: z.string().exactOptional(),
    idleExits: z.boolean().exactOptional(),
    shares: z.array(Share).readonly().exactOptional(),
    links: z.array(RemoteLink).readonly().exactOptional(),
  })
  .register(wireRegistry, { id: "InstanceStatusResult" });

/** `instance/status`: reports the instance, its socket, its connections and its child processes. */
export const instanceStatusMethod: MethodDefinition<InstanceStatusParams, InstanceStatusResult> =
  defineMethod({
    method: "instance/status",
    direction: "client-to-instance",
    mutating: false,
    params,
    result,
  });
