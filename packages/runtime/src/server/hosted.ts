/**
 * A hosted home (ARCHITECTURE §15.2, DATA_MODEL §7.2, D165): a Mostra home on a remote server with
 * the same ledger, registry, interaction core and events as a local one, and no sources, builds,
 * verify, workers, dependency store or secrets. Its versions arrive from the owner instance
 * (`hosted/push`): the client files the listing names, checked against `outputDigest`, never the
 * server files; its server code runs on the owner, through the relay.
 *
 * Its host protocol is served by a {@link ProtocolServer} of its own, reached over the network
 * binding (§18.2), so the owner instance is a host of its hosted home as any host is of an
 * instance (invariant 11): it registers `submissions`, and a submission's one delivery owner is its
 * artifact's owner link (D165, after the Opus review).
 */
import { createHash, randomBytes } from "node:crypto";
import { linkSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { copyFile, readFile, rm, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { isAbsolute, join, relative } from "node:path";
import {
  ArtifactManifest,
  type AuthoringMode,
  appPageMethod,
  artifactGetMethod,
  artifactListMethod,
  artifactPauseMethod,
  createDiagnostic,
  type HostedPushParams,
  type HostedPushResult,
  type HostedRoute,
  hostedPushMethod,
  hostedReleaseMethod,
  hostedSubmissionMethod,
  type InstanceInfo,
  type JsonRpcParams,
  type PausedBy,
  performanceBucket,
  portRelayAuthorMethod,
  type RelayAuthorProgressParams,
  RouteId,
  RpcError,
  relayAuthorProgressMethod,
  remoteTokenMethod,
  viewUrlMethod,
} from "@mostra/protocol";
import type { Addressing } from "../addressing/index.ts";
import {
  coverageMatcher,
  readFieldCoverage,
  readLiveSources,
  readServerFunctions,
} from "../builder/index.ts";
import { type Faults, noFaults } from "../faults.ts";
import {
  Capabilities,
  capabilityKey,
  createGateway,
  type FaceSpec,
  type Gateway,
  type ServerPages,
} from "../gateway/index.ts";
import { platformName } from "../home/index.ts";
import {
  createEphemeralBus,
  createInteraction,
  type Interaction,
  readState,
  replaceState,
  reviewBytes,
  type StateSnapshot,
} from "../interaction/index.ts";
import type { Ledger, LedgerDb } from "../ledger/index.ts";
import { createLive, liveMethods } from "../live/index.ts";
import type { Log } from "../log.ts";
import { removeTree } from "../platform/index.ts";
import { bundledAppPage } from "../plugins/index.ts";
import {
  handler,
  type MethodHandler,
  ProtocolServer,
  type Session,
} from "../protocol-server/index.ts";
import { canonicalRef, listingDigest, versionIdFor } from "../publish/index.ts";
import { openRegistry, type Registry } from "../registry/index.ts";
import { CROP_WAIT_MS, createCropper, openBlobs } from "../review/index.ts";
import { type AppPages, createAppPages } from "./app-pages.ts";
import type { Authorization } from "./auth.ts";
import { DEFAULT_BOUNDS, type ServerBounds } from "./bounds.ts";
import type { ClientAddresses, RateLimiter } from "./clients.ts";
import { rotateIncarnation } from "./data.ts";
import { createOperatorFeed, type OperatorFeed } from "./feed.ts";
import {
  type HomeOwner,
  type HostedPagesOptions,
  hostedPages,
  quarantineReasonOf,
} from "./hosted-pages.ts";
import type { Meter } from "./metering.ts";
import { limitDetails, type Operator } from "./operator.ts";
import { createHostedRelay } from "./relay.ts";
import { purgeArtifact } from "./remove.ts";
import type { Routing } from "./routing.ts";

/** Lower-case Crockford base32, for route labels (one DNS label, 130 bits). */
const LABEL_ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";

/** A random route label: 26 lower-case Crockford base32 characters (INTERFACES §18.4). */

/** A character no part of a listing's path may hold: a backslash, a colon, a control character. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it refuses
const UNSAFE_PART = /[\\:\u0000-\u001f\u007f]/;

/**
 * Whether a pushed listing's path is one a version can hold on every system the server runs on: `/`
 * between non-empty parts, none `.` or `..`, and no backslash, colon or control character, which
 * Windows reads as separators, drive or stream names, or refuses (Opus review of WP-29, 5); in NFC,
 * as listings are written (DATA_MODEL §2).
 */
function safeListingPath(path: string): boolean {
  if (path.length > 1024 || path.normalize("NFC") !== path) return false;
  return path
    .split("/")
    .every((part) => part !== "" && part !== "." && part !== ".." && !UNSAFE_PART.test(part));
}

/** How long an owner instance has to render a hosted comment's crop: verify's start and a render. */
const RELAYED_CROP_MS = 90_000;

export function randomLabel(): string {
  const bytes = randomBytes(26);
  let label = "";
  for (const byte of bytes) label += LABEL_ALPHABET[byte & 31];
  return label;
}

/** Page directories a hosted home remembers the machine of, at most (MT-08). */
const AUTHORING_DIRS_MAX = 10_000;

/** One instance link of a home, as a chat app's authoring is routed among them (MT-08). */
export interface AuthoringLink {
  readonly linkId: string;
  /** The account's chosen default machine (the person ticked it when approving it). */
  readonly isDefault: boolean;
  /** How its owner said it takes authoring; `undefined` from an owner older than MT-08. */
  readonly mode: AuthoringMode | undefined;
  /** Its owner session while it is connected. */
  readonly session: number | undefined;
  readonly linkedAt: string;
}

/** What the server keeps of one open hosted home. */
export interface HostedHome {
  readonly id: string;
  readonly dir: string;
  readonly ledger: Ledger;
  readonly registry: Registry;
  readonly interaction: Interaction;
  /** The home's host protocol, served over the binding. */
  readonly protocol: ProtocolServer;
  /** The home's current incarnation (DATA_MODEL §7.2). */
  incarnation(): string;
  /**
   * The size a pending push of this home gives a client file it names as missing, or `undefined`
   * when none names it: an upload must bring exactly those bytes (Fable review of WP-30, 2).
   */
  wanted(sha256: string): number | undefined;
  /** Records a file this home uploaded (`PUT /files/<sha256>`, §18.2). */
  /**
   * A version file this home uploaded: `place` puts its bytes where files are kept, inside the
   * transaction that records them, so no collection can come between (MT-08).
   */
  uploaded(sha256: string, size: number, place?: () => void): void;
  /** Pauses or resumes an artifact as its owner or the operator (D165 item 14). */
  pause(
    artifactId: string,
    change: { readonly paused: boolean; readonly by: PausedBy; readonly reason?: string },
  ): { readonly paused: boolean; readonly by?: PausedBy };
  /** Quarantines an artifact, or one version of it, here only (D165 item 9). */
  quarantine(artifactId: string, versionId: string | undefined, reason: string): void;
  /** Ends a quarantine: the artifact's, or one version's. */
  release(artifactId: string, versionId: string | undefined): void;
  /** Revokes every live link of an artifact; answers how many were live. */
  revokeLinks(artifactId: string): number;
  /** Revokes one link; `false` when this home has no such link. */
  revokeLink(tokenId: string): boolean;
  /**
   * A personal link's URL and expiry, built from its token now (an invitation's, D168), or
   * `undefined` when it no longer works: revoked, expired, or made where it can't be shown again.
   */
  invitationLink(
    tokenId: string,
  ): { readonly url: string; readonly expiresAt?: string } | undefined;
  /**
   * Removes an artifact and everything of it from this home (`ServerHandle.remove`): its rows, its
   * version files no other version of the home names, and its route; its label is kept issued
   * forever, never served again (DATA_MODEL §7.5).
   */
  remove(artifactId: string): Promise<{ readonly rows: number }>;
  /**
   * The instance links of this home that could take a chat app's authoring (MT-08), each with its
   * owner's mode as it said it at its binding's start (`undefined`: an owner older than MT-08), its
   * owner session while it is connected, and whether it is the account's chosen default.
   */
  authoringLinks(): readonly AuthoringLink[];
  /** The owner session of an instance link while it is connected; the newest is its own. */
  ownerSession(linkId: string): number | undefined;
  /**
   * Hears every session of this home opening or closing, an owner's binding among them (MT-09: a
   * chat app's request waiting for a machine routes again then); returns the function that stops.
   */
  onLinksChanged(listener: () => void): () => void;
  /** How many listeners {@link HostedHome.onLinksChanged} holds now. */
  linkListeners(): number;
  /** The owner link of an artifact this home hosts, as its route names it now. */
  routeOwner(artifactId: string): string | undefined;
  /**
   * Which instance link holds a chat app's page directory (MT-08): a directory names files on one
   * machine, so every later request naming it goes there. `note` records it, bounded per home.
   */
  authoringDir(dir: string): string | undefined;
  noteAuthoringDir(dir: string, linkId: string): void;
  /**
   * Hears the stages of a relayed `artifact/verify` its progress token names, as the owner
   * reports them (`relay/author.progress`, #157); returns the function that stops listening.
   */
  onAuthorProgress(
    progressToken: string,
    listener: (progress: RelayAuthorProgressParams) => void,
  ): () => void;
  /** Whether a binding is open, a stream or poll is served, or a delivery waits. */
  busy(): boolean;
  /** Whether it serves an open page now: a stream or a long poll a page holds (#251). */
  serving(): boolean;
  /**
   * Serves a request the server's front routed here by its exact `Host` (INTERFACES §18.4): the
   * shell on a user-content domain's apex (`/a/<routeId>…`), or a route's frames on its label.
   */
  serve(request: IncomingMessage, response: ServerResponse, at: HostedAddress): Promise<void>;
  stop(): Promise<void>;
}

/** Where a hosted request came in: a domain's apex, or a route's label on it. */
export type HostedAddress =
  | { readonly kind: "shell"; readonly domain: string; readonly routeId: string }
  | { readonly kind: "frame"; readonly domain: string; readonly routeId: string };

/** Options for {@link openHostedHome}. */
export interface HostedHomeOptions {
  /** What the server holds at most for anyone (MT-08); the defaults when absent. */
  readonly bounds?: ServerBounds;
  readonly id: string;
  readonly dir: string;
  readonly ledger: Ledger;
  readonly incarnation: string;
  /** The server's directory ledger (routes, files, links). */
  readonly directory: Ledger;
  /** `<data>/files`: version files, content-addressed, stored once for the directory. */
  readonly filesDir: string;
  readonly auth: Authorization;
  readonly runtimeVersion: string;
  readonly log: Log;
  /** `https` behind a TLS terminator; `http` only for loopback tests (§18.1). */
  readonly scheme: "https" | "http";
  /** The user-content domains: new links on `active`, issued ones keep theirs (D137). */
  readonly domains: { readonly active: string; readonly spares: readonly string[] };
  /** The shell's built files. */
  readonly shellDir: string | undefined;
  /** The test fault points (`MOSTRA_TEST_FAULTS`); none by default. */
  readonly faults?: Faults;
  /** How often a session's activity is written at most (tests shorten it; an hour by default). */
  readonly sessionTouchMs?: number | undefined;
  /** How long a push not yet complete holds its version's output (tests shorten it; MT-08). */
  readonly pendingPushMs?: number | undefined;
  /** The relay's server settings (`relay` in the configuration, D165 item 4). */
  readonly relay?: {
    readonly waitingRunsPerArtifact?: number | undefined;
    readonly drainPerSecond?: number | undefined;
    /** How often waiting and unacknowledged runs meet their limits (tests shorten it). */
    readonly sweepMs?: number | undefined;
    /** How often viewers' live interest is renewed with the owner (tests shorten it). */
    readonly liveRenewMs?: number | undefined;
    /** `rateLimits.perLink.relayedRuns`, in milliseconds. */
    readonly perLink?: { readonly count: number; readonly perMs: number } | undefined;
  };
  /** What the server lends every hosted home: its operator, client addresses and rates (WP-30). */
  readonly services?: HostedServices;
}

/** What the server lends every hosted home (WP-30). */
export interface HostedServices {
  readonly operator: Operator;
  readonly clients: ClientAddresses;
  readonly rates: RateLimiter;
  readonly rateLimits: HostedPagesOptions["rateLimits"];
  /** Who owns a home, as its pages' sender line names them. */
  readonly owner: (homeId: string) => HomeOwner;
  readonly signInOffered: (shellOrigin: string) => boolean;
  readonly madeWith?: { readonly href?: string } | undefined;
  /** The server's own pages, in its operator's theme and name (D171). */
  readonly pages?: (() => ServerPages) | undefined;
  /** The server's routing by exact `Host`: operator hosts, their frames and link hosts (D167). */
  readonly routing: Routing;
  /** The server's meter: views here, submissions through the operator feed. */
  readonly meter: Meter;
  /** Viewer sign-in on the authorization server (INTERFACES §18.4). */
  readonly signin?: HostedPagesOptions["signin"];
}

function refuse(code: Parameters<typeof createDiagnostic>[0], message: string): RpcError {
  return new RpcError(createDiagnostic(code, { message }));
}

/**
 * How long a push not yet complete holds its version to the output it named (MT-08): long enough
 * for an owner to upload what its first round named missing, short of a rebuild's return.
 */
const PENDING_PUSH_MS = 10 * 60_000;

/** A refusal of the operator's `limits`, with its numbers when it gave them (#271). */
function refuseLimit(verdict: Parameters<typeof limitDetails>[0]): RpcError {
  return new RpcError(createDiagnostic("MOSTRA_REMOTE_LIMIT_REACHED", limitDetails(verdict)));
}

/** Opens the parts of a hosted home over its ledger. */
export async function openHostedHome(options: HostedHomeOptions): Promise<HostedHome> {
  const faults = options.faults ?? noFaults;
  const { id, dir, ledger, directory, log } = options;
  const registry = await openRegistry({ home: dir, ledger });
  /** Pending pushes: version ID → each missing client file's SHA-256 and the size its listing gives. */
  const pending = new Map<string, Map<string, number>>();
  /**
   * The output each pending push named in its first round, and when it last pushed (MT-08): later
   * rounds name the same while it is under way. One left longer than `PENDING_PUSH_MS` (its owner
   * went away, or rebuilt the version with another output) is a push no more, and the next push of
   * the version starts afresh.
   */
  const pendingOutputs = new Map<string, { readonly outputDigest: string; readonly at: number }>();
  const pendingPushMs = options.pendingPushMs ?? PENDING_PUSH_MS;
  let incarnation = options.incarnation;

  const ownerLinkOf = (artifactId: string): string | undefined =>
    directory.read(
      (db) =>
        db.get<{ owner_link_id: string }>(
          "SELECT owner_link_id FROM artifact_route WHERE home_id = ? AND artifact_id = ?",
          id,
          artifactId,
        )?.owner_link_id,
    );

  /** Who waits for this home's links to change (MT-09). */
  const linkListeners = new Set<() => void>();
  const linksChanged = (): void => {
    for (const listener of [...linkListeners]) {
      try {
        listener();
      } catch (error) {
        log.warn("authoring.listener_failed", { home: id, message: (error as Error).message });
      }
    }
  };

  /** An instance link's owner session while it is connected: the newest is its own. */
  const ownerSessionOf = (linkId: string): number | undefined =>
    protocol
      .registrants("relay")
      .filter((entry) => entry.owner === linkId)
      .at(-1)?.session;

  const coverage = (() => {
    const cache = new Map<string, (fieldId: string) => boolean>();
    return (versionId: string) => {
      let matcher = cache.get(versionId);
      if (!matcher) {
        matcher = coverageMatcher(readFieldCoverage(registry.store.versionDir(versionId)));
        if (cache.size >= 512) cache.delete(cache.keys().next().value as string);
        cache.set(versionId, matcher);
      }
      return matcher;
    };
  })();

  let protocol: ProtocolServer;
  /** The bytes a page's stored crops hold (MT-08): each captured crop's file in `blobs/`. */
  const cropBytesOf = (db: LedgerDb, artifactId: string): number => {
    let bytes = 0;
    for (const row of db.all<{ crop_blob: string }>(
      "SELECT DISTINCT crop_blob FROM thread WHERE artifact_id = ? AND crop_state = 'captured'",
      artifactId,
    )) {
      if (!/^[0-9a-f]{64}$/.test(row.crop_blob)) continue;
      try {
        bytes += statSync(join(options.dir, "blobs", `${row.crop_blob}.png`)).size;
      } catch {
        // A crop removed with its artifact holds nothing.
      }
    }
    return bytes;
  };
  const interaction = createInteraction({
    // A respondent on a hosted link learns only that the answer was sent (D165 item 1a).
    sentOnly: true,
    // What one page's drafts may hold, and change events that name a draft value's digest, never
    // the value: rewriting a field grows the draft, not the log (MT-08).
    drafts: {
      maxBytesPerArtifact: (options.bounds ?? DEFAULT_BOUNDS).draftBytesPerArtifact,
      eventValues: "digest",
    },
    // How many threads one page holds, and the bytes its comments hold with their crops (MT-08).
    review: {
      threadsPerArtifact: (options.bounds ?? DEFAULT_BOUNDS).threadsPerArtifact,
      bytesPerArtifact: (options.bounds ?? DEFAULT_BOUNDS).commentBytesPerArtifact,
      cropBytes: (db, artifactId) => cropBytesOf(db, artifactId),
    },
    // The owner is the account the home belongs to, signed in on its page (CO-07): it sees every
    // respondent and every present viewer, whatever the artifact's visibility.
    isOwner: (viewer) =>
      options.services !== undefined &&
      viewer.kind === "account" &&
      viewer.ref === options.services.owner(id).account,
    ledger,
    log,
    faults: noFaults,
    hosts: {
      registrants: (port) => protocol.registrants(port),
      call: (session, method, params, timeoutMs) =>
        protocol.callSession(session, method, params as never, timeoutMs),
      notify: (session, method, params) => protocol.notify(session, method, params as never),
      drained: (session) => protocol.drained(session),
    },
    expectedHosts: () => [],
    artifacts: { resolve: (ref) => registry.get(canonicalRef(ref)).id },
    coverage,
    // A submission's one delivery owner is its artifact's owner link, connected or not, so it
    // waits for that instance and no other instance of the account receives it (D165 item 1b).
    deliverSnapshots: true,
    deliveryOwners: (artifactId) => {
      const owner = ownerLinkOf(artifactId);
      return owner === undefined ? undefined : [owner];
    },
  });

  /** The route of an artifact on this home, minted on its first push by `link`. */
  const routeFor = (artifactId: string, link: string): HostedRoute =>
    directory.write((db) => {
      const found = db.get<{
        id: string;
        label: string;
        owner_link_id: string;
        removing_json: string | null;
      }>(
        "SELECT id, label, owner_link_id, removing_json FROM artifact_route WHERE home_id = ? AND artifact_id = ?",
        id,
        artifactId,
      );
      if (found?.removing_json != null) {
        throw refuse(
          "MOSTRA_REMOTE_HOME_MOVING",
          "This artifact is being removed from the server; push it again once that's done.",
        );
      }
      if (found) {
        if (found.owner_link_id !== link) {
          const owner = db.get<{ name: string }>(
            "SELECT name FROM instance_link WHERE id = ?",
            found.owner_link_id,
          );
          throw refuse(
            "MOSTRA_REMOTE_NOT_OWNER_INSTANCE",
            `The instance "${owner?.name ?? found.owner_link_id}" owns this hosted artifact; push it from there.`,
          );
        }
        return { routeId: found.id, label: found.label };
      }
      const routeId = RouteId.create();
      let label = randomLabel();
      // A label is issued once, forever (label_issued keeps every one): a collision draws again.
      while (db.get("SELECT 1 FROM label_issued WHERE label = ?", label)) label = randomLabel();
      const at = new Date().toISOString();
      db.run(
        "INSERT INTO label_issued (label, home_id, route_id, kind, issued_at) VALUES (?, ?, ?, 'server', ?)",
        label,
        id,
        routeId,
        at,
      );
      db.run(
        "INSERT INTO artifact_route (id, home_id, artifact_id, owner_link_id, label, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        routeId,
        id,
        artifactId,
        link,
        label,
        at,
      );
      log.info("server.route_minted", { home: id, artifactId, routeId });
      return { routeId, label };
    });

  // ── Hosted pages (INTERFACES §18.4) ────────────────────────────────────────────────────

  // A route being removed serves nothing (its removal finishes on the next call).
  const routeOf = (artifactId: string): { id: string; label: string } | undefined =>
    directory.read((db) =>
      db.get<{ id: string; label: string }>(
        "SELECT id, label FROM artifact_route WHERE home_id = ? AND artifact_id = ? AND removing_json IS NULL",
        id,
        artifactId,
      ),
    );
  const artifactOfRoute = (routeId: string): string | undefined =>
    directory.read(
      (db) =>
        db.get<{ artifact_id: string }>(
          "SELECT artifact_id FROM artifact_route WHERE id = ? AND home_id = ? AND removing_json IS NULL",
          routeId,
          id,
        )?.artifact_id,
    );
  const domains = [options.domains.active, ...options.domains.spares];
  const originOf = (host: string): string => `${options.scheme}://${host}`;
  /** The host of one of this server's origins, or `undefined` for another scheme. */
  const hostOfOrigin = (origin: string): string | undefined =>
    origin.startsWith(`${options.scheme}://`) ? origin.slice(options.scheme.length + 3) : undefined;
  /** Whether a shell origin is this home's: a configured apex, or an operator host of it. */
  const servesShell = (origin: string): boolean => {
    const host = hostOfOrigin(origin);
    if (host === undefined) return false;
    return options.services
      ? options.services.routing.servesShell(id, host)
      : domains.includes(host);
  };
  const capabilities: Capabilities = new Capabilities({
    failureLimit: (options.bounds ?? DEFAULT_BOUNDS).wrongSecrets,
    ledger,
    log,
    key: capabilityKey(dir, log),
    now: () => Date.now(),
    shellOrigin: () => originOf(options.domains.active),
    servesShell,
    ...(options.sessionTouchMs !== undefined ? { touchIntervalMs: options.sessionTouchMs } : {}),
    // Every hosted link is indexed in the directory, so the operator's `revokeLink` finds its home.
    onMinted: ({ tokenId, artifactId }) => {
      const route = routeOf(artifactId);
      if (!route) return;
      directory.write((db) =>
        db.run(
          "INSERT OR IGNORE INTO hosted_token (token_id, home_id, route_id) VALUES (?, ?, ?)",
          tokenId,
          id,
          route.id,
        ),
      );
    },
  });
  // A hosted home binds nothing: its faces are served through the front. These answer the few
  // questions the gateway asks of loopback addressing, none of which a hosted face reaches.
  const addressing: Addressing = {
    bindAddress: "",
    urlHost: options.domains.active,
    origin: () => originOf(options.domains.active),
    hosts: () => [],
    leased: () => undefined,
    leases: () => [],
    listen: () => Promise.reject(new Error("A hosted home binds no listener.")),
    frameMode: () => "worker",
    listenFace: () => Promise.reject(new Error("A hosted home binds no listener.")),
    releaseFace: () => undefined,
    faceLocal: () => "",
  };
  /**
   * Whether this home's ledger holds its bound (MT-08, `ledgerBytesPerHome`): its file and its
   * write-ahead log, as the disk holds them, read at most once a second. Past it, every route that
   * would keep what a viewer sends refuses (507) before anything is kept; viewing goes on.
   */
  let ledgerChecked = { at: 0, bytes: 0 };
  let ledgerWarned = 0;
  const ledgerBytes = (): number => {
    const at = Date.now();
    if (at - ledgerChecked.at < 1_000) return ledgerChecked.bytes;
    const size = (file: string): number => {
      try {
        return statSync(file).size;
      } catch {
        return 0;
      }
    };
    ledgerChecked = { at, bytes: size(ledger.file) + size(`${ledger.file}-wal`) };
    return ledgerChecked.bytes;
  };
  const ledgerFull = () => {
    const max = (options.bounds ?? DEFAULT_BOUNDS).ledgerBytesPerHome;
    if (ledgerBytes() < max) return undefined;
    // Said once a minute at most: every refused write would say it again.
    if (Date.now() - ledgerWarned >= 60_000) {
      ledgerWarned = Date.now();
      log.warn("hosted.ledger_full", { home: id, bytes: ledgerChecked.bytes, max });
    }
    return {
      status: 507,
      diagnostic: createDiagnostic("MOSTRA_REMOTE_STORAGE_FULL", {
        message: `This page's home holds ${max} bytes, the most this server keeps for one account's pages (ledgerBytesPerHome); nothing more can be kept now.`,
      }),
    };
  };
  /** The live sources each version declares, as read from its `registry.json` (MT-08). */
  const declaredLive = new Map<string, ReadonlySet<string>>();
  // A view follows a bounded number of live keys (MT-08): made-up keys cost the server nothing.
  const bus = createEphemeralBus({
    liveKeysPerView: (options.bounds ?? DEFAULT_BOUNDS).liveKeysPerView,
  });
  // Live values a hosted page reads: tallies (counted here, RM-07) and the values its owner's
  // producers push through the relay. No producer runs here: the home runs no artifact code.
  const noPool = new Proxy(
    {},
    {
      get: () => {
        throw new Error("A hosted home runs no workers.");
      },
    },
  ) as Parameters<typeof createLive>[0]["pool"];
  const live = createLive({
    ledger,
    log,
    bus,
    pool: noPool,
    interaction,
    latest: () => undefined,
    artifactsWithLive: () => [],
    version: () => undefined,
  });
  // The relay: a hosted page's runs and calls run on its owner instance (D165 item 4).
  const relay = createHostedRelay({
    ledger,
    interaction,
    bus,
    log,
    ownerOf: (artifactId) => ownerLinkOf(artifactId),
    // The newest session of a link is its own: an older one is a connection the owner already
    // left, which the server may hold until its silence limit (Opus review of WP-29, 1).
    sessionOf: (linkId) =>
      protocol
        .registrants("relay")
        .filter((entry) => entry.owner === linkId)
        .at(-1)?.session,
    call: (session, method, params, timeoutMs) =>
      protocol.callSession(session, method, params, timeoutMs),
    functions: (versionId) => readServerFunctions(registry.store.versionDir(versionId)),
    // Only the live sources a version declares are asked of its owner (MT-08). A version never
    // changes, so its list is read once.
    liveSources: (versionId) => {
      let keys = declaredLive.get(versionId);
      if (keys === undefined) {
        keys = new Set(
          readLiveSources(registry.store.versionDir(versionId)).map((source) => source.key),
        );
        if (declaredLive.size >= 1024)
          declaredLive.delete(declaredLive.keys().next().value as string);
        declaredLive.set(versionId, keys);
      }
      return keys;
    },
    ...(options.relay?.waitingRunsPerArtifact !== undefined
      ? { waitingRunsPerArtifact: options.relay.waitingRunsPerArtifact }
      : {}),
    ...(options.relay?.drainPerSecond !== undefined
      ? { drainPerSecond: options.relay.drainPerSecond }
      : {}),
    ...(options.relay?.sweepMs !== undefined ? { sweepMs: options.relay.sweepMs } : {}),
    ...(options.relay?.liveRenewMs !== undefined ? { liveRenewMs: options.relay.liveRenewMs } : {}),
    ...(options.relay?.perLink !== undefined ? { perLink: options.relay.perLink } : {}),
    // The operator's `limits` for a page's relayed actions (D165 item 9), each with quantity 1.
    ...(options.services
      ? {
          limit: (artifactId: string, operation: "run" | "run.wait" | "call") => {
            const services = options.services as HostedServices;
            const route = routeOf(artifactId);
            return services.operator.limit({
              account: services.owner(id).account,
              home: id,
              artifact: artifactId,
              ...(route ? { routeId: route.id } : {}),
              operation,
              quantity: 1,
            });
          },
        }
      : {}),
    latestVersion: (artifactId) =>
      ledger.read(
        (db) =>
          db.get<{ latest_version_id: string | null }>(
            "SELECT latest_version_id FROM artifact WHERE id = ?",
            artifactId,
          )?.latest_version_id ?? undefined,
      ),
    storeLive: (artifactId, versionId, produced) => live.relayed(artifactId, versionId, produced),
  });
  /** A page's live reads: they ask the owner for producers, and say when it is away. */
  const hostedLive: Pick<typeof live, "read"> = {
    read(page, input) {
      const states = live.read(page, input);
      relay.liveWanted(page.artifactId);
      if (!relay.ownerOffline(page.artifactId)) return states;
      return states.map((state) =>
        state.key.startsWith("$tally/") ? state : { ...state, ownerOffline: true },
      );
    },
  };
  // A hosted page's comments (WP-20, D183 item 4): this home holds no build and runs no browser,
  // so each crop is rendered on the artifact's owner instance, from the answers the comment's viewer
  // gave here, while the owner is connected; while it is away, a crop waits, never failing for it.
  const blobs = openBlobs(options.dir);
  const ownerSession = (artifactId: string): number | undefined => {
    const link = ownerLinkOf(artifactId);
    if (link === undefined) return undefined;
    return protocol
      .registrants("relay")
      .filter((entry) => entry.owner === link)
      .at(-1)?.session;
  };
  const cropper = createCropper({
    log,
    blobs,
    capture: async (job) => {
      const session = ownerSession(job.artifactId);
      if (session === undefined) throw new Error("the artifact's owner instance is away");
      const answer = (await protocol.callSession(
        session,
        portRelayAuthorMethod.method,
        {
          method: "review/crop",
          params: {
            artifactId: job.artifactId,
            versionId: job.versionId,
            threadId: job.threadId,
            viewId: job.viewId,
            viewerId: job.viewerId,
            anchor: job.anchor,
            ...interaction.viewerAnswers(job.artifactId, job.viewerId),
            live: live.stored(job.artifactId),
          },
        } as unknown as JsonRpcParams,
        RELAYED_CROP_MS,
      )) as { png?: unknown; width?: unknown; height?: unknown } | null;
      if (
        typeof answer?.png !== "string" ||
        typeof answer.width !== "number" ||
        typeof answer.height !== "number"
      ) {
        throw new Error("the owner instance gave no crop");
      }
      return {
        png: Buffer.from(answer.png, "base64"),
        width: answer.width,
        height: answer.height,
        source: "default",
      };
    },
    away: (job) => ownerSession(job.artifactId) === undefined,
    // A crop is a PNG of at most `cropBytes`, and counts toward the page's comments (MT-08).
    maxBytes: (options.bounds ?? DEFAULT_BOUNDS).cropBytes,
    room: (job, bytes) =>
      ledger.read(
        (db) =>
          reviewBytes(db, job.artifactId) + cropBytesOf(db, job.artifactId) + bytes <=
          (options.bounds ?? DEFAULT_BOUNDS).commentBytesPerArtifact,
      ),
    pending: (which) => interaction.pendingCrops(which),
    record: (threadId, outcome) => interaction.setCrop(threadId, outcome),
  });
  interaction.onThread((_job, change) => {
    if (change === "created") cropper.kick();
  });
  const pages = options.services?.pages?.();
  const gateway: Gateway = createGateway({
    crops: blobs.read,
    // Submit waits for the viewer's crops only while the owner can take them.
    beforeSubmit: async (page) => {
      if (ownerSession(page.artifactId) === undefined) return;
      await cropper.settled(
        interaction.pendingCropsOf(page.artifactId, page.viewerId),
        CROP_WAIT_MS,
      );
    },
    ...(pages ? { pages } : {}),
    ledger,
    log,
    addressing,
    capabilities,
    artifacts: {
      get: (ref) => registry.get(canonicalRef(ref)),
      versionDir: (versionId) => registry.store.versionDir(versionId),
      damage: (versionId) => hostedDamage(registry.store.versionDir(versionId)),
    },
    shellDir: options.shellDir,
    interaction,
    bus,
    // `roster/add` asks the operator's `limits` for the personal links it mints (D168).
    linkLimit: (artifactId, count) => linkLimit(artifactId, count),
    actions: relay,
    live: hostedLive,
    // Both channels: a hosted home has no host to narrow them (its owner is a host of it, D165).
    controls: async () => ({ submitChannels: ["shell", "artifact"] }),
    activated: () => undefined,
    hosted: {
      shellOrigin: () => originOf(options.domains.active),
      servesShell,
      shellPath: (artifactId) => `/a/${routeOf(artifactId)?.id ?? artifactId}`,
      artifactOrigin: (artifactId, shellOrigin) => {
        const route = routeOf(artifactId);
        const host = hostOfOrigin(shellOrigin);
        if (!route || host === undefined) return undefined;
        const frameDomain = options.services
          ? options.services.routing.frameDomainOf(id, route.id, host)
          : domains.includes(host)
            ? host
            : undefined;
        return frameDomain === undefined ? undefined : originOf(`${route.label}.${frameDomain}`);
      },
      ...(options.services
        ? {
            // A new link goes on the operator's host for it when it names one that serves this
            // route (D167, `routing.linkHost`), else on the active domain.
            linkOrigin: async (artifactId: string) => {
              const services = options.services as HostedServices;
              const route = routeOf(artifactId);
              if (!route || !services.operator.has.linkHost) return undefined;
              const wanted = await services.operator.linkHost({
                account: services.owner(id).account,
                home: id,
                routeId: route.id,
              });
              if (wanted === null) return undefined;
              const host = await services.routing.linkHost(id, route.id, wanted);
              return host === undefined ? undefined : originOf(host);
            },
            frameAncestors: (artifactId: string, frameOrigin: string) => {
              const route = routeOf(artifactId);
              const host = hostOfOrigin(frameOrigin);
              if (!route || host === undefined) return "";
              const frameDomain = host.slice(host.indexOf(".") + 1);
              return (options.services as HostedServices).routing
                .ancestorsOf(id, route.id, frameDomain)
                .map(originOf)
                .join(" ");
            },
          }
        : {}),
      full: ledgerFull,
      ...(options.services
        ? hostedPages({
            homeId: id,
            ledger,
            interaction,
            capabilities,
            artifact: (artifactId) => registry.get({ artifactId }),
            routeOf,
            owner: () => (options.services as HostedServices).owner(id),
            signInOffered: options.services.signInOffered,
            operator: options.services.operator,
            clients: options.services.clients,
            rates: options.services.rates,
            rateLimits: options.services.rateLimits,
            madeWith: options.services.madeWith,
            ...(options.services.signin ? { signin: options.services.signin } : {}),
            viewed: (input) => metered(input.artifactId, input.viewerId, input.pooled),
            newAnonymousViewers: (options.bounds ?? DEFAULT_BOUNDS).newAnonymousViewers,
            performed: (input) => performed(input),
            log,
          })
        : {}),
    },
  });
  /** The faces of a domain: its shell, and a route's frames, opened when first asked for. */
  const shellSpec = (domain: string): FaceSpec => ({
    by: "hosted",
    group: `hosted:${domain}`,
    listener: "shell",
    via: "token",
    lease: false,
  });
  const ensureShell = async (domain: string): Promise<string> => {
    const spec = shellSpec(domain);
    const handle = await gateway.openFace(spec);
    handle.setOrigin(originOf(domain));
    return handle.key;
  };
  const ensureFrame = async (
    domain: string,
    artifactId: string,
    label: string,
  ): Promise<string> => {
    await ensureShell(domain);
    const handle = await gateway.openFace({
      by: "hosted",
      group: `hosted:${domain}`,
      listener: "artifact",
      artifactId,
      via: "token",
      lease: false,
      mode: "worker",
    });
    handle.setOrigin(originOf(`${label}.${domain}`));
    return handle.key;
  };
  const notServed = (response: ServerResponse): void => {
    response.writeHead(404, { "content-type": "application/json", "cache-control": "no-store" });
    response.end(
      JSON.stringify(
        createDiagnostic("MOSTRA_HYGIENE_NOT_SERVED", {
          message: "Nothing is served at this path.",
        }),
      ),
    );
  };
  const serve = async (
    request: IncomingMessage,
    response: ServerResponse,
    at: HostedAddress,
  ): Promise<void> => {
    const artifactId = artifactOfRoute(at.routeId);
    const route = artifactId === undefined ? undefined : routeOf(artifactId);
    if (artifactId === undefined || !route) {
      notServed(response);
      return;
    }
    if (at.kind === "shell") {
      // The shell's paths name the route; the gateway's routes name the artifact (§18.4).
      const url = request.url ?? "/";
      const prefix = `/a/${at.routeId}`;
      if (!url.startsWith(prefix)) {
        notServed(response);
        return;
      }
      request.url = `/a/${artifactId}${url.slice(prefix.length)}`;
      const key = await ensureShell(at.domain);
      if (!gateway.dispatch(key, request, response)) notServed(response);
      return;
    }
    const key = await ensureFrame(at.domain, artifactId, route.label);
    if (!gateway.dispatch(key, request, response)) notServed(response);
  };

  /**
   * Records that this home holds a version file (DATA_MODEL §7.1's `home_file`), counted once in
   * `file_ref`, with its size in bytes (the size its push gave, held to the bytes), which metering's
   * `bytes.held` sums (MT-03). A row recorded before sizes were kept takes it now.
   */
  const holdFile = (db: LedgerDb, sha: string, size: number | undefined): void => {
    const added = db.run(
      "INSERT OR IGNORE INTO home_file (home_id, sha256, size) VALUES (?, ?, ?)",
      id,
      sha,
      size ?? null,
    );
    if (added.changes > 0) {
      db.run(
        "INSERT INTO file_ref (sha256, homes) VALUES (?, 1) ON CONFLICT (sha256) DO UPDATE SET homes = homes + 1, unreferenced_at = NULL",
        sha,
      );
    } else if (size !== undefined) {
      db.run(
        "UPDATE home_file SET size = ? WHERE home_id = ? AND sha256 = ? AND size IS NULL",
        size,
        id,
        sha,
      );
    }
  };

  /** The client files of a listing this home doesn't hold yet. */
  const missingOf = (files: readonly string[]): string[] =>
    directory.read((db) =>
      files.filter(
        (sha) => !db.get("SELECT 1 FROM home_file WHERE home_id = ? AND sha256 = ?", id, sha),
      ),
    );

  /**
   * Quarantines a route's artifact, or one version of it, in this home only (D165 item 9): its
   * links show the neutral "under review" page and its files are withheld; data is kept. An
   * identical version in another home is untouched, since the row is this home's.
   */
  const quarantine = (artifactId: string, versionId: string | undefined, reason: string): void => {
    ledger.write((db) =>
      db.run(
        `INSERT INTO quarantine (artifact_id, version_id, reason, at) VALUES (?, ?, ?, ?)
           ON CONFLICT (artifact_id, version_id) DO UPDATE SET reason = excluded.reason`,
        artifactId,
        versionId ?? "",
        reason.slice(0, 1_000),
        new Date().toISOString(),
      ),
    );
    log.info("server.quarantined", { home: id, artifactId, versionId: versionId ?? null });
  };

  /**
   * New links on a hosted home under the operator's `limits` (`link`): `view/url`'s one, and the
   * personal links `roster/add` mints (D168); refused with the operator's words, and refused for now
   * when it doesn't answer, since a link creates something (D165 item 9).
   */
  const linkLimit = async (artifactId: string, quantity?: number): Promise<void> => {
    const services = options.services;
    if (!services) return;
    const route = routeOf(artifactId);
    const verdict = await services.operator.limit({
      account: services.owner(id).account,
      home: id,
      artifact: artifactId,
      ...(route ? { routeId: route.id } : {}),
      operation: "link",
      ...(quantity !== undefined ? { quantity } : {}),
    });
    if (verdict.allowed === "unavailable") {
      throw refuse(
        "MOSTRA_REMOTE_OPERATOR_UNAVAILABLE",
        "The server's operator didn't answer in time; try minting the link again.",
      );
    }
    if (verdict.allowed === false) throw refuseLimit(verdict);
  };
  const limitedLinks = (method: MethodHandler): MethodHandler => ({
    definition: method.definition,
    async handle(params, session) {
      const ref = (params as { artifact?: unknown }).artifact;
      await linkLimit(registry.get(canonicalRef(ref as never)).id);
      return method.handle(params, session);
    },
  });

  /** A page view's performance report (#167): its load time's bucket, and its errors. */
  const performed = (input: {
    readonly artifactId: string;
    readonly versionId: string;
    readonly loadMs: number;
    readonly errors: number;
  }): void => {
    const meter = options.services?.meter;
    if (!meter?.on) return;
    const route = routeOf(input.artifactId);
    const scope = {
      account: (options.services as HostedServices).owner(id).account,
      home: id,
      artifactId: input.artifactId,
      ...(route ? { routeId: route.id } : {}),
    };
    meter.add("page.loads", {
      ...scope,
      dimensions: { versionId: input.versionId, bucket: performanceBucket(input.loadMs) },
    });
    if (input.errors > 0) {
      meter.add(
        "page.errors",
        { ...scope, dimensions: { versionId: input.versionId } },
        input.errors,
      );
    }
  };
  /**
   * A view for metering, under the viewer's monthly pseudonymous key (D167): the account for a
   * signed-in viewer, the viewer for a link minted with one, the route's key for anyone else;
   * `pooled` for a new visitor past `newAnonymousViewers` from its address (MT-08, AJ-14).
   */
  const metered = (artifactId: string, viewerId: string, pooled?: string): void => {
    const meter = options.services?.meter;
    if (!meter?.on) return;
    const viewer = ledger.read((db) =>
      db.get<{ kind: string; external_ref: string | null }>(
        "SELECT kind, external_ref FROM viewer WHERE id = ?",
        viewerId,
      ),
    );
    const subject =
      pooled !== undefined
        ? pooled
        : viewer?.kind === "account" || viewer?.kind === "anonymous"
          ? `${viewer.kind}:${viewer.external_ref ?? viewerId}`
          : `viewer:${id}:${viewerId}`;
    const route = routeOf(artifactId);
    meter.add("views", {
      account: (options.services as HostedServices).owner(id).account,
      home: id,
      artifactId,
      ...(route ? { routeId: route.id } : {}),
      dimensions: { viewerKey: meter.viewerKey(subject) },
    });
  };

  /** The live links of an artifact, revoked; answers how many were live. */
  const revokeLinks = (artifactId: string): number => {
    const tokens = ledger.read((db) =>
      db
        .all<{ id: string }>(
          "SELECT id FROM token WHERE artifact_id = ? AND revoked_at IS NULL",
          artifactId,
        )
        .map((row) => row.id),
    );
    let revoked = 0;
    for (const tokenId of tokens) if (capabilities.revoke(tokenId) === "revoked") revoked += 1;
    return revoked;
  };

  /** Listeners of relayed verifies' stages, by progress token (#157). */
  const authorProgress = new Map<string, (progress: RelayAuthorProgressParams) => void>();
  // Each version's MCP App, made here from the version's own files with the exporter Mostra
  // carries (D175 item 8): never a page an owner sent, so a chat host shows only what was
  // published and reviewed, with the owner online or not.
  const appPages: AppPages = createAppPages({
    dir: options.dir,
    log,
    artifactOf: (versionId) => registry.version(versionId)?.artifactId,
    underReview: (artifactId, versionId) =>
      quarantineReasonOf(ledger, artifactId, versionId) !== undefined,
    make: (artifactId, versionId) =>
      bundledAppPage({
        versionDir: registry.store.versionDir(versionId),
        artifactId,
        versionId,
        number: registry.version(versionId)?.number ?? 0,
        publishedAt:
          ledger.read((db) =>
            db.get<{ published_at: string }>(
              "SELECT published_at FROM version WHERE id = ?",
              versionId,
            ),
          )?.published_at ?? new Date(0).toISOString(),
        mostraVersion: options.runtimeVersion,
        env: process.env,
        log,
      }),
  });

  /** The link of an owner instance's own binding session, or `undefined` for any other. */
  const ownerBindingOf = (session: Session): string | undefined => {
    const link = session.link?.instanceId;
    return link !== undefined && session.attributes["linkId"] === link ? link : undefined;
  };

  /**
   * A share's seed (MT-09, #232): the hosted copy's shared state becomes the owner's, at its
   * revision, unless the hosted copy holds a newer revision it never handed back, which the share
   * refuses (`MOSTRA_REMOTE_STATE_NOT_CARRIED`) rather than overwrite. Clears a hand-back, so the
   * hosted copy takes shared-state writes again.
   */
  const seedState = (artifactId: string, state: NonNullable<HostedPushParams["state"]>): void => {
    ledger.write((db) => {
      const held = db.get<{ revision: number }>(
        "SELECT revision FROM document WHERE artifact_id = ? AND scope = 'artifact'",
        artifactId,
      );
      const handedBack =
        db.get("SELECT 1 FROM state_handback WHERE artifact_id = ?", artifactId) !== undefined;
      if (!handedBack && held !== undefined && held.revision > Number(state.revision)) {
        throw refuse(
          "MOSTRA_REMOTE_STATE_NOT_CARRIED",
          `The hosted copy holds newer shared state (revision ${held.revision}) than the owner's home (revision ${state.revision}), which it never handed back; nothing was changed.`,
        );
      }
      replaceState(db, artifactId, state, { kind: "host" });
      db.run("DELETE FROM state_handback WHERE artifact_id = ?", artifactId);
    });
    log.info("server.state_seeded", { home: id, artifactId, revision: state.revision });
  };

  /**
   * `hosted/release` (MT-09, #232): the owner ends its share here. In one transaction the share's
   * link is revoked, the shared state read and marked handed back, so a write that commits before
   * it is in what the owner takes home, and one after it is refused, never kept and lost.
   */
  const release = (
    params: { readonly artifactId: string; readonly tokenId?: string },
    session: Session,
  ): { state: StateSnapshot } => {
    const link = ownerBindingOf(session);
    const owner = directory.read(
      (db) =>
        db.get<{ owner_link_id: string }>(
          "SELECT owner_link_id FROM artifact_route WHERE home_id = ? AND artifact_id = ?",
          id,
          params.artifactId,
        )?.owner_link_id,
    );
    if (link === undefined || owner === undefined || owner !== link) {
      throw refuse(
        "MOSTRA_REMOTE_NOT_OWNER_INSTANCE",
        "Only the artifact's owner instance ends its share and takes its shared state home.",
      );
    }
    const state = ledger.write((db) => {
      if (params.tokenId !== undefined) {
        const token = db.get<{ artifact_id: string }>(
          "SELECT artifact_id FROM token WHERE id = ?",
          params.tokenId,
        );
        if (token !== undefined && token.artifact_id === params.artifactId) {
          capabilities.revoke(params.tokenId, db);
        }
      }
      const current = readState(db, params.artifactId);
      db.run(
        `INSERT INTO state_handback (artifact_id, revision, at) VALUES (?, ?, ?)
           ON CONFLICT (artifact_id) DO UPDATE SET revision = excluded.revision, at = excluded.at`,
        params.artifactId,
        Number(current.revision),
        new Date().toISOString(),
      );
      return current;
    });
    log.info("server.state_released", {
      home: id,
      artifactId: params.artifactId,
      revision: state.revision,
    });
    return { state };
  };

  const push = async (params: HostedPushParams, session: Session): Promise<HostedPushResult> => {
    const link = ownerBindingOf(session);
    if (link === undefined) {
      throw refuse(
        "MOSTRA_REMOTE_NOT_OWNER_INSTANCE",
        "Only an owner instance's binding pushes versions.",
      );
    }
    const version = params.version;
    // The identity is checked, not believed: the version ID is a digest of the artifact ID and the
    // two digests (D89), and the listing's digest is the output digest (DATA_MODEL §2).
    if (
      versionIdFor(params.artifactId, version.sourceDigest, version.envDigest) !== version.versionId
    ) {
      throw refuse("MOSTRA_HOME_INTEGRITY", "The pushed version's ID doesn't match its digests.");
    }
    const listed = version.listing.map(([path, executable, sha256]) => ({
      path,
      executable,
      sha256,
    }));
    if (listingDigest(listed) !== version.outputDigest) {
      throw refuse("MOSTRA_HOME_INTEGRITY", "The pushed listing doesn't match the output digest.");
    }
    const registryEntry = version.listing.find(([path]) => path === "registry.json");
    if (!registryEntry || sha256Text(version.registry) !== registryEntry[2]) {
      throw refuse(
        "MOSTRA_HOME_INTEGRITY",
        "The pushed registry.json isn't the one the listing names.",
      );
    }
    for (const [path] of version.listing) {
      if (!(path === "registry.json" || path.startsWith("client/") || path.startsWith("server/"))) {
        throw refuse("MOSTRA_HOME_INTEGRITY", `The listing names ${path}, outside a version.`);
      }
      if (!safeListingPath(path)) {
        throw refuse(
          "MOSTRA_HOME_INTEGRITY",
          `The listing names an unsafe path, ${JSON.stringify(path.slice(0, 300))}.`,
        );
      }
    }
    let manifestDoc: { manifest?: unknown; artifactId?: unknown; versionId?: unknown };
    try {
      manifestDoc = JSON.parse(version.manifest) as typeof manifestDoc;
    } catch {
      throw refuse("MOSTRA_HOME_INTEGRITY", "The pushed manifest.json isn't JSON.");
    }
    if (
      manifestDoc.artifactId !== params.artifactId ||
      manifestDoc.versionId !== version.versionId
    ) {
      throw refuse("MOSTRA_HOME_INTEGRITY", "The pushed manifest.json names another version.");
    }
    const manifest = ArtifactManifest.safeParse(manifestDoc.manifest);
    if (!manifest.success)
      throw refuse("MOSTRA_HOME_INTEGRITY", "The pushed artifact manifest isn't valid.");

    const services = options.services;
    // A first push hosts the artifact: the operator's `limits` judge it as a share, failing
    // closed when it doesn't answer (D165 item 9).
    if (services && routeOf(params.artifactId) === undefined) {
      const verdict = await services.operator.limit({
        account: services.owner(id).account,
        home: id,
        artifact: params.artifactId,
        operation: "share",
      });
      if (verdict.allowed === "unavailable") {
        throw refuse(
          "MOSTRA_REMOTE_OPERATOR_UNAVAILABLE",
          "The server's operator didn't answer in time; the share is tried again later.",
        );
      }
      if (verdict.allowed === false) throw refuseLimit(verdict);
    }
    const route = routeFor(params.artifactId, link);
    if (registry.hasVersion(version.versionId)) {
      const known = registry
        .get({ artifactId: params.artifactId })
        .versions.find((v) => v.id === version.versionId);
      if (params.state !== undefined) seedState(params.artifactId, params.state);
      return {
        status: "complete",
        versionId: version.versionId,
        number: known?.number ?? version.number,
        route,
      };
    }
    // One version has one listing (MT-08): a later round of a push not yet complete names the
    // same output its first round did, so the storage the operator was asked about is the storage
    // the version takes. A version is its files; another listing is another version.
    const first = pendingOutputs.get(version.versionId);
    if (first !== undefined && Date.now() - first.at > pendingPushMs) {
      pendingOutputs.delete(version.versionId);
      pending.delete(version.versionId);
    } else if (first !== undefined && first.outputDigest !== version.outputDigest) {
      throw refuse(
        "MOSTRA_HOME_INTEGRITY",
        "This version's push already named other files; a version's files never change. Publish again for new ones.",
      );
    }
    // Only client files are stored: server code never reaches the server (D165 item 3).
    const clientFiles = version.listing.filter(([path]) => path.startsWith("client/"));
    // The sizes a listing gives are what the storage limit is asked with, so each is held to the
    // bytes: one file has one size, a file this home holds already has the size it has on disk, and
    // an upload brings exactly the size given (Fable review of WP-30, 2).
    const sizes = new Map<string, number>();
    for (const [path, , sha, size] of clientFiles) {
      if (!Number.isSafeInteger(size) || size < 0 || (sizes.get(sha) ?? size) !== size) {
        throw refuse(
          "MOSTRA_HOME_INTEGRITY",
          `The listing gives ${path} a size its bytes can't have.`,
        );
      }
      sizes.set(sha, size);
    }
    for (const [sha, size] of sizes) {
      const held = directory.read((db) =>
        db.get("SELECT 1 FROM home_file WHERE home_id = ? AND sha256 = ?", id, sha),
      );
      if (held === undefined) continue;
      const onDisk = await stat(join(options.filesDir, sha)).then(
        (found) => found.size,
        () => undefined,
      );
      if (onDisk !== undefined && onDisk !== size) {
        throw refuse(
          "MOSTRA_HOME_INTEGRITY",
          "The listing gives a held file another size than its bytes.",
        );
      }
    }
    // The operator's `limits` on a push and the bytes it stores: refused for good with its words,
    // and refused for now (fail closed) when the operator doesn't answer (D165 item 9).
    if (services) {
      const owner = services.owner(id).account;
      for (const [operation, quantity] of [
        ["version.push", 1],
        ["storage", [...sizes.values()].reduce((sum, size) => sum + size, 0)],
      ] as const) {
        const verdict = await services.operator.limit({
          account: owner,
          home: id,
          artifact: params.artifactId,
          routeId: route.routeId,
          // The version itself, so a push that takes several rounds is one version (MT-03), and
          // the output it names, so another output of it is asked about as such (MT-08).
          versionId: version.versionId,
          outputDigest: version.outputDigest,
          operation,
          quantity,
        });
        if (verdict.allowed === "unavailable") {
          throw refuse(
            "MOSTRA_REMOTE_OPERATOR_UNAVAILABLE",
            "The server's operator didn't answer in time; the push is tried again later.",
          );
        }
        if (verdict.allowed === false) throw refuseLimit(verdict);
      }
    }
    const missing = missingOf([...new Set(clientFiles.map(([, , sha]) => sha))]);
    if (missing.length > 0) {
      pending.set(
        version.versionId,
        new Map(missing.map((sha) => [sha, sizes.get(sha) as number])),
      );
      pendingOutputs.set(version.versionId, {
        outputDigest: version.outputDigest,
        at: Date.now(),
      });
      return { status: "missing", files: missing, route };
    }
    pending.delete(version.versionId);
    pendingOutputs.delete(version.versionId);

    // Every file is here: lay the version out as the gateway serves versions, then commit it.
    const stage = join(
      registry.store.stagingDir,
      `${version.versionId}.push-${process.pid}-${Date.now()}`,
    );
    await rm(stage, { recursive: true, force: true });
    mkdirSync(stage, { recursive: true, mode: 0o700 });
    try {
      writeFileSync(join(stage, "manifest.json"), version.manifest);
      writeFileSync(join(stage, "registry.json"), version.registry);
      writeFileSync(join(stage, "lock.yaml"), version.lock);
      // The full listing, server files included, so the version can be checked as built.
      writeFileSync(join(stage, "listing.json"), JSON.stringify(version.listing));
      for (const [path, , sha] of clientFiles) {
        const target = join(stage, ...path.split("/"));
        // Checked again where it lands: nothing a tenant names leaves its own staging directory.
        if (relative(stage, target).startsWith("..") || isAbsolute(relative(stage, target))) {
          throw refuse("MOSTRA_HOME_INTEGRITY", "The listing names a path outside the version.");
        }
        mkdirSync(join(target, ".."), { recursive: true, mode: 0o700 });
        const stored = join(options.filesDir, sha);
        try {
          linkSync(stored, target);
        } catch {
          await copyFile(stored, target);
        }
      }
      await registry.store.promote(stage, version.versionId);
    } catch (error) {
      await rm(stage, { recursive: true, force: true });
      throw error;
    }
    const committed = registry.commit({
      artifactId: params.artifactId,
      bindingPath: undefined,
      number: version.number,
      manifestId: params.artifactId,
      versionId: version.versionId,
      sourceDigest: version.sourceDigest,
      envDigest: version.envDigest,
      outputDigest: version.outputDigest,
      manifest: manifest.data,
      // The owner's policy in force, as the owner's host decided it (D102): it sticks here.
      policy: version.policy,
      forcedCodes: [],
      stillClaims: () => false,
    });
    directory.write((db) => {
      for (const sha of new Set(clientFiles.map(([, , file]) => file))) {
        holdFile(db, sha, sizes.get(sha));
      }
    });
    log.info("server.version_pushed", {
      home: id,
      artifactId: params.artifactId,
      versionId: version.versionId,
    });
    // The operator's after-push hook reads the client files; its answer can quarantine the
    // version afterwards, never holding up serving it (D165 item 9).
    if (services?.operator.has.pushed) {
      const files = clientFiles.map(([path]) => path);
      const shaOf = new Map(clientFiles.map(([path, , sha]) => [path, sha]));
      services.operator.pushed(
        {
          routeId: route.routeId,
          label: route.label,
          artifactId: params.artifactId,
          home: id,
          versionId: version.versionId,
          manifest: manifest.data,
          files,
          read: async (path) => {
            const sha = shaOf.get(path);
            if (sha === undefined) throw new Error(`No client file ${path} in this version.`);
            return new Uint8Array(await readFile(join(options.filesDir, sha)));
          },
        },
        async (reason) => {
          quarantine(params.artifactId, version.versionId, reason);
        },
      );
    }
    // The share's shared state, in place before the push answers complete: the owner mints no
    // link before then, so no viewer ever sees the hosted copy without it (MT-09, #232).
    if (params.state !== undefined) seedState(params.artifactId, params.state);
    return { status: "complete", versionId: version.versionId, number: committed.version, route };
  };

  const describe = (): InstanceInfo => {
    const head = ledger.read(
      (db) =>
        db.get<{ cursor: number | null }>("SELECT MAX(cursor) AS cursor FROM event")?.cursor ?? 0,
    );
    return {
      version: options.runtimeVersion,
      home: `hosted:${id}`,
      platform: platformName(),
      pid: process.pid,
      mode: "hosted",
      incarnation,
      cursor: String(head),
    };
  };

  protocol = new ProtocolServer({
    log,
    describe,
    servesHome: () => false,
    supportedPorts: ["submissions", "relay"],
    notifications: ["events/notify"],
    admit: (session, params) => {
      // The owner instance is the witness a restore can't roll back: a home that holds less than
      // its owner committed, or saw less of its relay, was restored to an earlier copy, and rotates
      // its incarnation before it answers (INTERFACES §18.2).
      const link = params.link;
      if (link !== undefined && link.instanceId === session.attributes["linkId"]) {
        const marks = ledger.read((db) => ({
          head: db.get<{ head: number | null }>("SELECT MAX(cursor) AS head FROM event")?.head ?? 0,
          // What the home knows of the link's relay: its runs, and the highest mark its owner
          // reported, kept so a restore is told once, not at every later reconnect.
          relayHigh: Math.max(
            db.get<{ high: number | null }>(
              "SELECT MAX(relay_seq) AS high FROM relay_run WHERE owner_link_id = ?",
              link.instanceId,
            )?.high ?? 0,
            db.get<{ floor: number }>(
              "SELECT floor FROM relay_floor WHERE link_id = ?",
              link.instanceId,
            )?.floor ?? 0,
          ),
        }));
        const followedAhead =
          link.followed !== undefined &&
          link.followed.incarnation === incarnation &&
          Number(link.followed.cursor) > marks.head;
        const relayAhead = link.relayMark > marks.relayHigh;
        if (followedAhead || relayAhead) {
          incarnation = rotateIncarnation(ledger);
          log.warn("server.home_rotated", {
            home: id,
            why: followedAhead ? "owner-cursor" : "owner-relay-mark",
          });
        }
        ledger.write((db) =>
          db.run(
            `INSERT INTO relay_floor (link_id, floor) VALUES (?, ?)
               ON CONFLICT (link_id) DO UPDATE SET floor = MAX(floor, excluded.floor)`,
            link.instanceId,
            link.relayMark,
          ),
        );
        // Whether the owner builds chat apps' pages, as it says (MT-08): only reported here (the
        // consent page, and no authoring asked of an owner that said no); the owner enforces it.
        const authoring = link.authoring ?? null;
        directory.write((db) =>
          db.run(
            // Written only when it changed: an owner reconnecting writes nothing (MT-05).
            "UPDATE instance_link SET authoring = ? WHERE id = ? AND authoring IS NOT ?",
            authoring,
            link.instanceId,
            authoring,
          ),
        );
      }
      // An owner link is its own grant's: a session can't speak for another instance's link.
      if (params.link !== undefined && params.link.instanceId !== session.attributes["linkId"]) {
        throw refuse(
          "MOSTRA_REMOTE_NOT_OWNER_INSTANCE",
          "This binding's sign-in is for another instance link.",
        );
      }
      // A session that takes deliveries or relayed runs is an owner instance's, so it names its own
      // link: one without a link could otherwise be taken for an owner by its client name (Opus
      // review of WP-29, 6).
      if (params.link === undefined && params.ports.length > 0) {
        throw refuse(
          "MOSTRA_REMOTE_NOT_OWNER_INSTANCE",
          "A binding that registers ports must name its own instance link.",
        );
      }
    },
    onInitialized: (session) => {
      interaction.connected(session);
      relay.connected(session);
      // An owner back: the crops that waited for it are taken now.
      cropper.kick();
      linksChanged();
    },
    onClosed: (session) => {
      interaction.disconnected(session);
      relay.disconnected(session);
      linksChanged();
    },
    handlers: [
      ...interaction.methods(),
      handler(artifactListMethod, (params) => ({ artifacts: registry.list(params.filter ?? {}) })),
      handler(artifactGetMethod, (params) => registry.get(canonicalRef(params.artifact))),
      handler(hostedPushMethod, (params, session) => push(params, session)),
      handler(hostedReleaseMethod, (params, session) => release(params, session)),
      // A version's MCP App (D175 item 8), made here; chat hosts read it.
      handler(appPageMethod, (params) => appPages.page(params.versionId)),
      // A relayed verify's stages (#157): from an owner instance's binding, for a token a remote
      // MCP call listens on (a random one, which only that call and the owner it asked know).
      handler(relayAuthorProgressMethod, (params, session) => {
        if (ownerBindingOf(session) === undefined) {
          throw refuse(
            "MOSTRA_REMOTE_NOT_OWNER_INSTANCE",
            "Only an owner instance's binding reports verify's stages.",
          );
        }
        authorProgress.get(params.progressToken)?.(params);
        return {};
      }),
      handler(hostedSubmissionMethod, (params, session) => {
        // Only the owner instance of its artifact reads a submission this way (D165 item 1b),
        // and only one it was, or is, delivered.
        const link = session.link?.instanceId;
        const envelope =
          link === undefined ? undefined : interaction.envelopeFor(params.submissionId, link);
        if (!envelope) {
          throw refuse(
            "MOSTRA_HOST_INVALID_PARAMS",
            `This home delivers no submission ${params.submissionId} to this instance.`,
          );
        }
        return envelope;
      }),
      ...gateway
        .methods()
        .map((method) =>
          method.definition.method === viewUrlMethod.method ? limitedLinks(method) : method,
        ),
      handler(artifactPauseMethod, (params) => {
        // The account's own instances pause and resume as the owner; only the operator, through
        // its handle, resumes an operator's pause (D165 item 14).
        const artifactId = registry.get(canonicalRef(params.artifact)).id;
        return interaction.pause(artifactId, {
          paused: params.paused,
          by: "owner",
          ...(params.reason !== undefined ? { reason: params.reason } : {}),
        });
      }),
      ...relay.methods(),
      ...liveMethods(live, (ref) => registry.get(canonicalRef(ref)).id),
      handler(remoteTokenMethod, (params, session) => {
        const found = options.auth.authenticate(params.accessToken);
        if (!found || found.grantId !== session.attributes["grantId"]) {
          throw refuse(
            "MOSTRA_REMOTE_LOGIN_FAILED",
            "That access token isn't this binding's grant's.",
          );
        }
        const replace = session.attributes["replaceToken"] as
          | ((expiresAt: number) => void)
          | undefined;
        replace?.(found.expiresAt);
        return { expiresAt: new Date(found.expiresAt).toISOString() };
      }),
    ],
  });
  interaction.start();
  live.start();
  // The operator's feed of this home's events, and its submissions for metering (§18.6).
  const feed: OperatorFeed | undefined = options.services
    ? createOperatorFeed({
        homeId: id,
        ledger,
        interaction,
        operator: options.services.operator,
        meter: options.services.meter,
        account: () => (options.services as HostedServices).owner(id).account,
        sender: () => {
          const owner = (options.services as HostedServices).owner(id);
          return {
            ...(owner.name !== undefined ? { name: owner.name } : {}),
            ...(owner.verifiedBy !== undefined ? { verifiedBy: owner.verifiedBy } : {}),
            ...(owner.handle !== undefined ? { handle: owner.handle } : {}),
          };
        },
        routeOf,
        incarnation: () => incarnation,
        log,
      })
    : undefined;

  return {
    id,
    dir,
    ledger,
    registry,
    interaction,
    protocol,
    incarnation: () => incarnation,
    wanted: (sha) => {
      for (const files of pending.values()) {
        const size = files.get(sha);
        if (size !== undefined) return size;
      }
      return undefined;
    },
    uploaded(sha, size, place) {
      // The file is put in place in the same transaction that references it, so the collector of
      // files nothing references (MT-08) never takes it in between.
      directory.write((db) => {
        place?.();
        holdFile(db, sha, size);
      });
      for (const files of pending.values()) files.delete(sha);
    },
    pause: (artifactId, change) => interaction.pause(artifactId, change),
    quarantine,
    release(artifactId, versionId) {
      ledger.write((db) =>
        db.run(
          versionId === undefined
            ? "DELETE FROM quarantine WHERE artifact_id = ?"
            : "DELETE FROM quarantine WHERE artifact_id = ? AND version_id = ?",
          ...(versionId === undefined ? [artifactId] : [artifactId, versionId]),
        ),
      );
    },
    revokeLinks,
    revokeLink: (tokenId) => capabilities.revoke(tokenId) !== "unknown",
    invitationLink(tokenId) {
      const grant = capabilities.grant(tokenId);
      if (!grant?.live) return undefined;
      const url = gateway.reveal(tokenId);
      if (url === undefined) return undefined;
      return { url, ...(grant.expiresAt !== undefined ? { expiresAt: grant.expiresAt } : {}) };
    },
    async remove(artifactId) {
      /** The client files a version's listing names. */
      const clientFilesOf = async (versionId: string): Promise<string[]> => {
        try {
          const listing = JSON.parse(
            await readFile(join(registry.store.versionDir(versionId), "listing.json"), "utf8"),
          ) as [string, boolean, string, number][];
          return listing.filter(([path]) => path.startsWith("client/")).map(([, , sha]) => sha);
        } catch {
          return [];
        }
      };
      // The plan is recorded in the directory before anything goes, so a removal cut off between
      // the two databases is finished by the next call, from the same plan (Fable review, 4).
      const recorded = directory.read(
        (db) =>
          db.get<{ removing_json: string | null }>(
            "SELECT removing_json FROM artifact_route WHERE home_id = ? AND artifact_id = ?",
            id,
            artifactId,
          )?.removing_json,
      );
      let plan: { readonly versions: string[]; readonly going: string[] };
      if (recorded != null) plan = JSON.parse(recorded) as typeof plan;
      else {
        const versions = registry.get({ artifactId }).versions.map((version) => version.id);
        const files = new Set<string>();
        for (const versionId of versions)
          for (const sha of await clientFilesOf(versionId)) files.add(sha);
        plan = { versions, going: [...files] };
        directory.write((db) =>
          db.run(
            "UPDATE artifact_route SET removing_json = ? WHERE home_id = ? AND artifact_id = ?",
            JSON.stringify(plan),
            id,
            artifactId,
          ),
        );
      }
      const versions = plan.versions;
      const going = new Set(plan.going);
      if (registry.list({}).some((summary) => summary.id === artifactId)) revokeLinks(artifactId);
      // Its comments' crops show what its viewers answered: they go with it, but for one another
      // artifact's thread of this home still names (crops are content-addressed).
      const crops = ledger.read((db) =>
        db
          .all<{ crop_blob: string }>(
            "SELECT DISTINCT crop_blob FROM thread WHERE artifact_id = ? AND crop_blob IS NOT NULL",
            artifactId,
          )
          .map((row) => row.crop_blob),
      );
      const removed = ledger.removal((db) => purgeArtifact(db, artifactId));
      const keptCrops = new Set(
        ledger.read((db) =>
          db
            .all<{ crop_blob: string }>(
              "SELECT DISTINCT crop_blob FROM thread WHERE crop_blob IS NOT NULL",
            )
            .map((row) => row.crop_blob),
        ),
      );
      for (const sha of crops) {
        if (!keptCrops.has(sha)) {
          await blobs
            .remove(sha)
            .catch((error: unknown) =>
              log.warn("server.remove_crop_failed", { artifactId, error }),
            );
        }
      }
      // A test cuts the removal off here, between its two databases (`remove:after-purge`).
      faults.at("remove:after-purge");
      // Files another version of this home still names stay this home's.
      const kept = new Set<string>();
      for (const other of registry.list({})) {
        for (const version of registry.get({ artifactId: other.id }).versions) {
          for (const sha of await clientFilesOf(version.id)) kept.add(sha);
        }
      }
      const route = directory.read((db) =>
        db.get<{ id: string }>(
          "SELECT id FROM artifact_route WHERE home_id = ? AND artifact_id = ?",
          id,
          artifactId,
        ),
      );
      directory.write((db) => {
        for (const sha of going) {
          if (kept.has(sha)) continue;
          if (
            db.run("DELETE FROM home_file WHERE home_id = ? AND sha256 = ?", id, sha).changes > 0
          ) {
            db.run(
              `UPDATE file_ref SET homes = homes - 1,
                 unreferenced_at = CASE WHEN homes - 1 = 0 THEN ? ELSE NULL END
               WHERE sha256 = ?`,
              new Date().toISOString(),
              sha,
            );
          }
        }
        if (route) {
          db.run("DELETE FROM hosted_token WHERE route_id = ?", route.id);
          // The route goes; its label stays in `label_issued`, never issued again.
          db.run("DELETE FROM artifact_route WHERE id = ?", route.id);
        }
      });
      for (const versionId of versions) {
        await removeTree(registry.store.versionDir(versionId)).catch((error: unknown) =>
          log.warn("server.remove_files_failed", { versionId, error }),
        );
        await appPages
          .forget(versionId)
          .catch((error: unknown) => log.warn("server.remove_files_failed", { versionId, error }));
      }
      const rows = Object.values(removed).reduce((sum, count) => sum + count, 0);
      log.info("server.artifact_removed", { home: id, artifactId, rows });
      return { rows };
    },
    onAuthorProgress(progressToken, listener) {
      authorProgress.set(progressToken, listener);
      return () => {
        if (authorProgress.get(progressToken) === listener) authorProgress.delete(progressToken);
      };
    },
    authoringLinks() {
      const rows = directory.read((db) =>
        db.all<{
          id: string;
          is_default: number;
          authoring: AuthoringMode | null;
          linked_at: string;
        }>(
          "SELECT id, is_default, authoring, linked_at FROM instance_link WHERE home_id = ? AND revoked_at IS NULL ORDER BY linked_at DESC",
          id,
        ),
      );
      return rows.map((row) => ({
        linkId: row.id,
        isDefault: row.is_default === 1,
        mode: row.authoring ?? undefined,
        session: ownerSessionOf(row.id),
        linkedAt: row.linked_at,
      }));
    },
    ownerSession: (linkId) => ownerSessionOf(linkId),
    onLinksChanged(listener) {
      linkListeners.add(listener);
      return () => {
        linkListeners.delete(listener);
      };
    },
    linkListeners: () => linkListeners.size,
    routeOwner: (artifactId) => ownerLinkOf(artifactId),
    authoringDir(dir) {
      return ledger.read(
        (db) =>
          db.get<{ link_id: string }>("SELECT link_id FROM authoring_dir WHERE dir = ?", dir)
            ?.link_id,
      );
    },
    noteAuthoringDir(dir, linkId) {
      ledger.write((db) => {
        db.run(
          `INSERT INTO authoring_dir (dir, link_id, at) VALUES (?, ?, ?)
             ON CONFLICT (dir) DO UPDATE SET link_id = excluded.link_id, at = excluded.at
             WHERE authoring_dir.link_id IS NOT excluded.link_id`,
          dir,
          linkId,
          new Date().toISOString(),
        );
        // Bounded per home: the oldest directories past the bound are forgotten, and a request
        // naming one goes where a new page would.
        db.run(
          `DELETE FROM authoring_dir WHERE dir IN (
             SELECT dir FROM authoring_dir ORDER BY at DESC LIMIT -1 OFFSET ?)`,
          AUTHORING_DIRS_MAX,
        );
      });
    },
    busy: () => protocol.connections > 0 || bus.activeViews() > 0 || relay.busy(),
    serving: () => bus.activeViews() > 0,
    serve,
    async stop() {
      feed?.stop();
      await cropper.stop();
      relay.stop();
      live.stop();
      interaction.stop();
      await gateway.close();
      await protocol.close();
      bus.close?.();
    },
  };
}

/**
 * What is wrong with a hosted version's stored files (FAILURE_MODEL §3): its listing must be the
 * one its output digest names, and every client file it lists present with its bytes. Server files
 * are listed but never stored (D165 item 3).
 */
async function hostedDamage(versionDir: string): Promise<string | undefined> {
  try {
    const manifest = JSON.parse(await readFile(join(versionDir, "manifest.json"), "utf8")) as {
      outputDigest?: string;
    };
    const listing = JSON.parse(await readFile(join(versionDir, "listing.json"), "utf8")) as [
      string,
      boolean,
      string,
      number,
    ][];
    const listed = listing.map(([path, executable, sha256]) => ({ path, executable, sha256 }));
    if (listingDigest(listed) !== manifest.outputDigest)
      return "its listing doesn't match its digest";
    for (const [path, , sha256] of listing) {
      if (!path.startsWith("client/") && path !== "registry.json") continue;
      const bytes = await readFile(join(versionDir, ...path.split("/")));
      if (createHash("sha256").update(bytes).digest("hex") !== sha256) return `${path} was changed`;
    }
    return undefined;
  } catch (error) {
    return `a file is missing (${(error as NodeJS.ErrnoException).code ?? "unreadable"})`;
  }
}

/** The SHA-256 of a text's UTF-8 bytes, lowercase hex. */
function sha256Text(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}
