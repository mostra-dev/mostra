/**
 * The owner instance's links to remote servers (ARCHITECTURE §15.3, INTERFACES §18.2, D165 items 1
 * to 3): sign-in by the device grant, the refresh token kept in the home and the access token in
 * memory, one binding per signed-in server, and over it the hosted home's deliveries (imported into
 * this home's ledger and its own outbox in one transaction), the sync cursor (the hosted home's
 * events copied once each), and version pushes, queued while a server can't be reached.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import {
  type AuthoringMode,
  createDiagnostic,
  type EventsNotifyParams,
  eventsAckMethod,
  eventsSubscribeMethod,
  type HostedPushResult,
  type HostedRoute,
  hostedPushMethod,
  hostedReleaseMethod,
  hostedSubmissionMethod,
  isLoopbackHost,
  LinkId,
  type ListingEntry,
  type MethodDefinition,
  portRelayAuthorMethod,
  portSubmissionsDeliverMethod,
  type RemoteLink,
  type RemoteLinkResult,
  type RemoteLoginResult,
  RpcError,
  remoteLinkMethod,
  remoteLoginMethod,
  remoteLoginWaitMethod,
  remoteLogoutMethod,
  remoteStatusMethod,
  remoteTokenMethod,
  rosterAddMethod,
  type ServerLiveValueParams,
  SubmissionEnvelope,
  type SubmissionPolicy,
  type SubmissionsDeliverResult,
  stateGetMethod,
  type VersionPush,
  viewRevokeMethod,
  viewUrlMethod,
} from "@mostra/protocol";
import {
  appendEvent,
  followEvents,
  forgetHostedOrder,
  holdBehind,
  type ImportSource,
  noteMissing,
  readState,
  replaceState,
  type StateSnapshot,
  waitingMissing,
} from "../interaction/index.ts";
import type { Ledger, LedgerDb } from "../ledger/index.ts";
import type { Environment, Log } from "../log.ts";
import { renamePathSync } from "../platform/index.ts";
import { handler, type MethodHandler } from "../protocol-server/index.ts";
import { listingDigest } from "../publish/index.ts";
import type { RemoteShares } from "../share/index.ts";
import { AUTHOR_METHODS_WITHOUT_AUTHORING } from "./author.ts";
import { type Binding, type BindingSession, ownerInitialize, startBinding } from "./binding.ts";
import { postForm, type RemoteAddress, remoteRequest, testServerAddress } from "./http.ts";
import { createReimportLine, type ReimportLine, refusedForGood } from "./reimport.ts";
import { createOwnerRelay, type OwnerRelayOptions } from "./relay.ts";

/** The CLI's client ID at every server's authorization server (D166 item 5). */
const CLIENT_ID = "mostra-cli";
const DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";
/** A token is refreshed this long before it expires, so a binding never meets its expiry. */
const REFRESH_AHEAD_MS = 5 * 60_000;
/** The first retry of a push that failed; each later one doubles, up to five minutes. */
const PUSH_RETRY_MS = 1_000;
const PUSH_RETRY_MAX_MS = 5 * 60_000;

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** A server's short, stable key: 16 Crockford base32 characters of the SHA-256 of its origin. */
/** Failures a push is tried again after: the connection, not the server's answer (§11.2). */
const PUSH_TRANSPORT_FAILURES: ReadonlySet<string> = new Set([
  "MOSTRA_HOST_CONNECTION_CLOSED",
  "MOSTRA_HOST_TIMEOUT",
  "MOSTRA_REMOTE_UNREACHABLE",
  "MOSTRA_REMOTE_LOGIN_FAILED",
  "MOSTRA_REMOTE_OPERATOR_UNAVAILABLE",
  "MOSTRA_REMOTE_RATE_LIMITED",
]);

export function serverKey(server: string): string {
  const digest = createHash("sha256").update(server, "utf8").digest();
  let out = "";
  let buffer = 0;
  let bits = 0;
  for (const byte of digest) {
    buffer = ((buffer << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5 && out.length < 16) {
      bits -= 5;
      out += CROCKFORD.charAt((buffer >> bits) & 31);
    }
    if (out.length >= 16) break;
  }
  return out;
}

/** An API origin as the instance keeps it: scheme and host, no path. */
export function serverOrigin(value: string): string {
  let url: URL;
  try {
    url = new URL(value.includes("://") ? value : `https://${value}`);
  } catch {
    throw invalid(`${value} isn't a server address.`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:")
    throw invalid(`${value} isn't an https: address.`);
  if (url.protocol === "http:" && !isLoopbackHost(url.hostname)) {
    throw invalid(`${value} must be https: (plain http is only for a server on this machine).`);
  }
  return url.origin;
}

function invalid(message: string): RpcError {
  return new RpcError(createDiagnostic("MOSTRA_HOST_INVALID_PARAMS", { message }));
}

function loginFailed(message: string): RpcError {
  return new RpcError(createDiagnostic("MOSTRA_REMOTE_LOGIN_FAILED", { message }));
}

/** What the link keeps for a server in `<home>/keys/remote/<server key>.json` (DATA_MODEL §7.3). */
/**
 * How this home signs in to a server: a person's sign-in (the device grant's refresh token, rotated
 * at every use) or a key the server's operator issued (`remote/link`, D167), used as is.
 */
type Credentials =
  | { readonly server: string; readonly instanceId: string; readonly refreshToken: string }
  | { readonly server: string; readonly instanceId: string; readonly key: string };

/** The secret a home's credentials hold. */
const credentialSecret = (credentials: Credentials): string =>
  "key" in credentials ? credentials.key : credentials.refreshToken;

/** A `remote_link` row. */
interface LinkRow {
  readonly server: string;
  readonly account_id: string | null;
  readonly account_name: string | null;
  readonly instance_id: string | null;
  readonly is_default: number;
  readonly linked_at: string;
  readonly state: "signed-in" | "signed-out";
  readonly incarnation: string | null;
  readonly follow_cursor: string | null;
  readonly relay_mark: number;
  /** How this link takes remote MCP's authoring (MT-08): the machine's own choice. */
  readonly authoring: AuthoringMode;
  /** How the link was made: a person's device sign-in, or an operator's key (MT-08). */
  readonly via: "device" | "key";
}

/** What the link needs from the instance. */
export interface LinkOptions {
  readonly home: string;
  readonly ledger: Ledger;
  readonly log: Log;
  readonly env: Environment;
  readonly runtimeVersion: string;
  /** Registers a value no log or event may show (the instance's redactor). */
  readonly protect: (value: string) => void;
  /** Imports a delivered hosted submission (the interaction core's, D165 item 1). */
  readonly importSubmission: (
    envelope: SubmissionEnvelope,
    source: ImportSource,
  ) => SubmissionsDeliverResult;
  /** A version's sealed directory. */
  readonly versionDir: (versionId: string) => string;
  /** Runs what hosted homes relay here (D165 item 4). */
  readonly actions: OwnerRelayOptions["actions"];
  /** Hosted pages' live interest changed. */
  readonly liveChanged?: () => void;
  /** Answers remote MCP's relayed authoring (`port/relay.author`, D165 item 5). */
  /**
   * Answers remote MCP's relayed authoring (`port/relay.author`, D165 item 5) in the mode this
   * link allows (MT-08): `full`, or `browser`, where nothing the page brings runs outside a
   * browser.
   */
  readonly author?: (
    server: string,
    params: unknown,
    mode: Exclude<AuthoringMode, "off">,
  ) => Promise<unknown>;
  /** The clock (tests move it). */
  readonly now?: () => number;
}

/** A pushed version's answer: its hosted route. */
export interface Pushed {
  readonly versionId: string;
  readonly number: number;
  readonly route: HostedRoute;
  readonly server: string;
  readonly home: string;
}

/** The owner's side of every remote server this home links to. */
export interface Link {
  /** The `remote/*` methods for the instance's own clients. */
  methods(): MethodHandler[];
  /** Dials every server this home is signed in to. */
  start(): void;
  stop(): Promise<void>;
  /** The server a name means: the given one, or the one signed in to last. */
  resolveServer(server: string | undefined): string;
  /**
   * Hosts an artifact on a server: records it as hosted there and pushes its latest version, so
   * every later publish follows (D165 item 3). Resolves once the server holds the version.
   */
  host(
    artifactId: string,
    server: string,
    state?: "carry" | "hosted",
  ): Promise<Pushed & { readonly started: boolean }>;
  /** A publish of an artifact hosted somewhere: queue its push to every such server. */
  published(artifactId: string, versionId: string): void;
  /** The open session with a server's hosted home, waiting for one up to `timeoutMs`. */
  session(server: string, timeoutMs?: number): Promise<BindingSession>;
  /** Whether a server's binding is open now. */
  connected(server: string): boolean;
  /** `remote` shares (INTERFACES §18.2): hosted links minted on this home's hosted homes. */
  shares(): RemoteShares;
  /** This home's links, as `remote/status` answers them. */
  status(): RemoteLink[];
  /**
   * The server an artifact is hosted on, whose hosted home holds its shared state and live values
   * (D165 item 1); `undefined` for an artifact that isn't hosted. Shared to several servers, the
   * first it was shared to.
   */
  hostedOn(artifactId: string): string | undefined;
  /** Every server an artifact is hosted on now, in the order it was shared to them. */
  hostedServers(artifactId: string): string[];
  /**
   * Calls a method on a server's hosted home for this home's client: a hosted artifact's
   * `state/*` and `live/push` (D165 item 1). `MOSTRA_REMOTE_UNREACHABLE` when it can't be reached.
   */
  forward<P, R>(server: string, definition: MethodDefinition<P, R>, params: P): Promise<R>;
  /** The live sources hosted pages want of this instance's producers (D165 item 4). */
  liveInterest(): Iterable<{ readonly artifactId: string; readonly key: string }>;
  /**
   * A produced value of a hosted artifact goes to its hosted home, its one copy (D165 item 1):
   * `true` when the artifact is hosted, and nothing is kept here.
   */
  forwardLive(
    artifactId: string,
    versionId: string,
    produced: () => ServerLiveValueParams,
  ): boolean;
}

/** One server's link at run time. */
interface Connection {
  readonly server: string;
  binding: Binding;
  access?: { token: string; expiresAt: number };
  refreshing?: Promise<string> | undefined;
  refreshTimer?: ReturnType<typeof setTimeout> | undefined;
  state: RemoteLink["state"];
  since: string;
  lastError?: string;
  home?: string;
  incarnation?: string;
  pushing?: Promise<void> | undefined;
  pushTimer?: ReturnType<typeof setTimeout> | undefined;
}

/** A sign-in in progress: the device grant's code and its outcome. */
interface Login {
  readonly id: string;
  readonly server: string;
  readonly result: RemoteLoginResult;
  outcome?:
    | { ok: true; account: { id: string; name?: string }; instanceId: string }
    | { ok: false; error: RpcError };
  waiters: (() => void)[];
}

/** Creates the owner's link manager. */
export function createLink(options: LinkOptions): Link {
  const { ledger, log } = options;
  const now = options.now ?? Date.now;
  const connectTo: RemoteAddress | undefined = testServerAddress(
    options.env["MOSTRA_TEST_SERVER_ADDRESS"],
  );
  const keysDir = join(options.home, "keys", "remote");
  const connections = new Map<string, Connection>();
  const logins = new Map<string, Login>();
  let stopped = false;

  // A share that began hosting an artifact and never finished (its first push never completed:
  // the process stopped mid-share, or a release before MT-09 left the row when the share failed)
  // isn't hosting it: no share is under way at start, so the row and its first push go, and the
  // home takes its own shared-state writes again (the review of #321, finding 7).
  ledger.write((db) => {
    const unfinished = db.all<{ artifact_id: string; server: string }>(
      "SELECT artifact_id, server FROM hosted_artifact WHERE route_id = '' AND stopped_at IS NULL",
    );
    for (const row of unfinished) {
      db.run(
        "DELETE FROM version_push WHERE artifact_id = ? AND server = ? AND state = 'pending'",
        row.artifact_id,
        row.server,
      );
      db.run(
        "DELETE FROM hosted_artifact WHERE artifact_id = ? AND server = ? AND route_id = ''",
        row.artifact_id,
        row.server,
      );
    }
    if (unfinished.length > 0)
      log.info("link.unfinished_shares_dropped", { count: unfinished.length });
  });

  const credentialsFile = (server: string): string => join(keysDir, `${serverKey(server)}.json`);
  const readCredentials = (server: string): Credentials | undefined => {
    const file = credentialsFile(server);
    if (!existsSync(file)) return undefined;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as Credentials;
      const secret =
        (parsed as { refreshToken?: unknown; key?: unknown }).refreshToken ??
        (parsed as { key?: unknown }).key;
      if (parsed.server !== server || typeof secret !== "string") return undefined;
      options.protect(secret);
      return parsed;
    } catch {
      return undefined;
    }
  };
  const writeCredentials = (credentials: Credentials): void => {
    mkdirSync(keysDir, { recursive: true, mode: 0o700 });
    options.protect(credentialSecret(credentials));
    // Written beside it, then renamed: a crash never leaves half a token (as secrets are, D131).
    const target = credentialsFile(credentials.server);
    const temporary = `${target}.${process.pid}.tmp`;
    writeFileSync(temporary, JSON.stringify(credentials), { mode: 0o600 });
    renamePathSync(temporary, target);
  };
  const forgetCredentials = (server: string): void => {
    rmSync(credentialsFile(server), { force: true });
  };
  /**
   * The hosted links this home's remote shares minted, kept beside its credentials (mode 0600,
   * never in the ledger, D44), so `share/list` shows them again: their secrets are the hosted
   * home's, which this home can't derive.
   */
  const linksFile = (server: string): string => join(keysDir, `${serverKey(server)}.links.json`);
  const readLinks = (server: string): Record<string, string> => {
    try {
      const parsed = JSON.parse(readFileSync(linksFile(server), "utf8")) as Record<string, string>;
      for (const url of Object.values(parsed)) protectLink(url);
      return parsed;
    } catch {
      return {};
    }
  };
  const writeLinks = (server: string, links: Record<string, string>): void => {
    mkdirSync(keysDir, { recursive: true, mode: 0o700 });
    const target = linksFile(server);
    const temporary = `${target}.${process.pid}.tmp`;
    writeFileSync(temporary, JSON.stringify(links), { mode: 0o600 });
    renamePathSync(temporary, target);
  };
  /** A link's secret is in its fragment: it never reaches a log. */
  const protectLink = (url: string): void => {
    const secret = /#t=([^&]+)/.exec(url)?.[1];
    if (secret !== undefined) options.protect(secret);
  };
  /** Protects every capability link a value holds, at any depth. */
  const protectLinksIn = (value: unknown, depth = 0): void => {
    if (depth > 16) return;
    if (typeof value === "string") {
      if (value.includes("#t=")) protectLink(value);
    } else if (Array.isArray(value)) {
      for (const item of value) protectLinksIn(item, depth + 1);
    } else if (value !== null && typeof value === "object") {
      for (const item of Object.values(value)) protectLinksIn(item, depth + 1);
    }
  };

  const linkRow = (db: LedgerDb, server: string): LinkRow | undefined =>
    db.get<LinkRow>("SELECT * FROM remote_link WHERE server = ?", server);

  const owned =
    (server: string) =>
    (db: LedgerDb, artifactId: string): boolean =>
      db.get(
        "SELECT 1 FROM hosted_artifact WHERE artifact_id = ? AND server = ?",
        artifactId,
        server,
      ) !== undefined;

  /** A fresh access token, refreshing (and rotating the refresh token) when it's due. */
  const accessToken = (connection: Connection): Promise<string> => {
    if (connection.access && connection.access.expiresAt - now() > REFRESH_AHEAD_MS) {
      return Promise.resolve(connection.access.token);
    }
    connection.refreshing ??= (async () => {
      // Its `finally` clears the registration, so it must run after `??=` made it (a refresh that
      // fails before its first await would otherwise stay registered, refused, for good).
      await Promise.resolve();
      try {
        const credentials = readCredentials(connection.server);
        if (!credentials) throw loginFailed(`This home isn't signed in to ${connection.server}.`);
        // An operator's key is the bearer itself: nothing to refresh, and the server asks the
        // operator again while the binding is open.
        if ("key" in credentials) return credentials.key;
        const answer = await postForm(
          connection.server,
          "/oauth/token",
          {
            client_id: CLIENT_ID,
            grant_type: "refresh_token",
            refresh_token: credentials.refreshToken,
          },
          connectTo,
        );
        if (answer.status !== 200 || typeof answer.json["access_token"] !== "string") {
          const error = String(answer.json["error"] ?? answer.status);
          if (error === "invalid_grant")
            signedOut(connection, "the sign-in was revoked or has expired");
          throw loginFailed(`${connection.server} refused this home's sign-in (${error}).`);
        }
        const token = answer.json["access_token"] as string;
        const refresh = answer.json["refresh_token"];
        options.protect(token);
        // The rotated refresh token is durable before the access token is used (§18.5).
        if (typeof refresh === "string")
          writeCredentials({ ...credentials, refreshToken: refresh });
        connection.access = {
          token,
          expiresAt: now() + Number(answer.json["expires_in"] ?? 3600) * 1000,
        };
        scheduleRefresh(connection);
        return token;
      } finally {
        connection.refreshing = undefined;
      }
    })();
    return connection.refreshing;
  };

  /** Refreshes the token in band before it expires, so the server never closes the binding. */
  const scheduleRefresh = (connection: Connection): void => {
    if (connection.refreshTimer) clearTimeout(connection.refreshTimer);
    if (!connection.access) return;
    const delay = Math.max(1_000, connection.access.expiresAt - now() - REFRESH_AHEAD_MS + 1_000);
    connection.refreshTimer = setTimeout(() => {
      connection.refreshTimer = undefined;
      void (async () => {
        try {
          const token = await accessToken(connection);
          const session = connection.binding.session;
          if (session) await session.call(remoteTokenMethod, { accessToken: token });
        } catch (error) {
          log.warn("link.refresh_failed", {
            server: connection.server,
            error: (error as Error).message,
          });
        }
      })();
    }, delay);
    connection.refreshTimer.unref?.();
  };

  const signedOut = (connection: Connection, why: string): void => {
    connection.state = "signed-out";
    connection.lastError = why;
    connection.since = new Date(now()).toISOString();
    ledger.write((db) =>
      db.run("UPDATE remote_link SET state = 'signed-out' WHERE server = ?", connection.server),
    );
    void connection.binding.stop();
    log.warn("link.signed_out", { server: connection.server, why });
  };

  /** Sessions whose follow failed: their later pages are never copied (Opus review of WP-29, 2). */
  const broken = new WeakSet<BindingSession>();

  /**
   * Reads again each followed submission this home doesn't hold (restored from a backup taken
   * before it, or a delivery it committed and then lost) and imports it as a delivery would, keeping
   * its IDs; its local deliveries repeat their derived IDs (FAILURE_MODEL §11.2). The IDs wait in
   * `remote_missing`, written with the cursor that passed them and their own hosted cursor, until
   * imported: a read that fails is tried again on the next page and the next session (Opus review
   * of WP-29, 3). One line per server (`reimport.ts`) reads them one at a time in the hosted
   * order, the first that fails holding the rest back (#139); each read uses the server's newest
   * session, so a line a reconnect left resumes on the new one.
   */
  const lines = new Map<
    string,
    { line: ReimportLine; session: BindingSession; source: ImportSource }
  >();
  /** Tests: the one submission whose first read again fails (`MOSTRA_TEST_REIMPORT_FAIL`). */
  let failOnce = options.env["MOSTRA_TEST_REIMPORT_FAIL"];
  const reimport = (
    connection: Connection,
    session: BindingSession,
    source: ImportSource,
  ): void => {
    const server = connection.server;
    let entry = lines.get(server);
    if (entry === undefined) {
      const line = createReimportLine({
        waiting: () => ledger.read((db) => waitingMissing(db, server)),
        read: async ({ submissionId, envelope: held }) => {
          const current = lines.get(server);
          if (current === undefined) return "retry";
          if (failOnce === submissionId) {
            failOnce = undefined;
            throw new Error("a test's failed read");
          }
          const forget = (): void => {
            ledger.write((db) =>
              db.run(
                "DELETE FROM remote_missing WHERE server = ? AND submission_id = ?",
                server,
                submissionId,
              ),
            );
          };
          // A delivery held for its turn has its envelope; any other is read again.
          let envelope: SubmissionEnvelope;
          if (held !== undefined) {
            const parsed = SubmissionEnvelope.safeParse(JSON.parse(held));
            if (!parsed.success) {
              log.warn("link.submission_unreadable", { server, submissionId, why: "envelope" });
              forget();
              return "done";
            }
            envelope = parsed.data;
          } else {
            try {
              envelope = await current.session.call(
                hostedSubmissionMethod,
                { submissionId },
                { timeoutMs: 30_000 },
              );
            } catch (error) {
              // The hosted home holds no such submission for this instance, for good (it went
              // elsewhere, or a restore lost it): it waits no longer, and holds nothing back
              // (review finding R01-3). A transport failure or a timeout is tried again.
              const refused = refusedForGood(error);
              if (refused !== undefined) {
                log.warn("link.submission_unreadable", { server, submissionId, code: refused });
                forget();
                return "done";
              }
              throw error;
            }
          }
          const answer = options.importSubmission(envelope, current.source);
          log.info("link.submission_reimported", {
            server,
            submissionId,
            accepted: answer.accepted,
          });
          if (!answer.accepted && answer.retry) return "retry";
          // Imported, or refused for good (it can never be held here): it waits no longer.
          forget();
          return "done";
        },
        failed: (missing, error) =>
          log.warn("link.reimport_failed", {
            server,
            submissionId: missing.submissionId,
            error,
          }),
      });
      entry = { line, session, source };
      lines.set(server, entry);
    }
    entry.session = session;
    entry.source = source;
    entry.line.kick();
  };

  /** Copies one page of followed events, then acknowledges it (the sync cursor, §18.2). */
  const follow = (
    connection: Connection,
    page: EventsNotifyParams,
    session: BindingSession,
  ): void => {
    const home = connection.home;
    const incarnation = connection.incarnation;
    if (!home || !incarnation) return;
    const source: ImportSource = {
      server: connection.server,
      serverKey: serverKey(connection.server),
      home,
      incarnation,
    };
    ledger.write((db) => {
      const followed = followEvents(db, {
        events: page.events,
        source,
        owned: owned(connection.server),
      });
      db.run(
        "UPDATE remote_link SET follow_cursor = ?, incarnation = ? WHERE server = ?",
        page.cursor,
        incarnation,
        connection.server,
      );
      noteMissing(db, connection.server, followed.missing, new Date(now()).toISOString());
      return followed;
    });
    reimport(connection, session, source);
    session.notify(eventsAckMethod.method, {
      subscriptionId: page.subscriptionId,
      cursor: page.cursor,
    });
  };

  /** Every binding message, appended to a file (tests: the relay's secrets grep). */
  const traceFile = options.env["MOSTRA_TEST_BINDING_TRACE"];
  const trace =
    traceFile === undefined || traceFile === ""
      ? undefined
      : (direction: "out" | "in", text: string): void =>
          appendFileSync(traceFile, `${direction} ${Date.now()} ${text}\n`);
  /**
   * The binding's session, or the one opening now: a relay message can arrive while the session's
   * own start (its subscription) is still under way, and an update sent then mustn't be lost.
   */
  const readyMs = Number(options.env["MOSTRA_TEST_RELAY_READY_MS"] ?? "") || 10_000;
  const readySoon = (connection: Connection): Promise<BindingSession | undefined> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([
      connection.binding.ready(),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), readyMs);
      }),
    ]).finally(() => clearTimeout(timer));
  };
  const relay = createOwnerRelay({
    ledger,
    log,
    actions: options.actions,
    now,
    loseAcks: Number(options.env["MOSTRA_TEST_RELAY_LOSE_ACK"] ?? "0") || 0,
    ...(options.liveChanged ? { liveChanged: options.liveChanged } : {}),
  });

  const onRequest =
    (connection: Connection) =>
    (method: string, params: unknown): unknown => {
      if (method === portRelayAuthorMethod.method) {
        if (!options.author) {
          throw new RpcError(
            createDiagnostic("MOSTRA_REMOTE_NO_INSTANCE", {
              message: "This instance takes no authoring from a chat host.",
            }),
          );
        }
        // Authoring builds a chat app's page here, so it runs only as this machine allows it,
        // whatever the server says (MT-08): `full` on a person's machine whose owner turned it on,
        // `browser` (no code of the page's own outside a browser) on one an operator's key links,
        // and nothing on any other. A comment's crop of a page this machine already shares there
        // runs none of the page's server code and is always taken, confined like its link.
        const asked = String((params as { readonly method?: unknown } | undefined)?.method);
        const row = ledger.read((db) => linkRow(db, connection.server));
        const confined = row?.via === "key" ? "browser" : "full";
        // A machine an operator's key links never builds `full`, whatever its record says.
        const recorded = row?.authoring ?? "off";
        const mode = recorded === "full" ? confined : recorded;
        if (AUTHOR_METHODS_WITHOUT_AUTHORING.has(asked)) {
          return options.author(connection.server, params, confined);
        }
        if (mode === "off") {
          log.warn("link.author_refused", { server: connection.server, method: asked });
          throw new RpcError(
            createDiagnostic("MOSTRA_REMOTE_AUTHORING_OFF", {
              message: `This machine doesn't build chat apps' pages for ${connection.server}: its owner hasn't turned that on.`,
            }),
          );
        }
        return options.author(connection.server, params, mode);
      }
      if (relay.handles(method)) {
        return relay.request(
          connection.server,
          () => connection.binding.session ?? readySoon(connection),
          method,
          params,
          () => connection.binding.reconnect(),
        );
      }
      if (method === portSubmissionsDeliverMethod.method) {
        const parsed = SubmissionEnvelope.safeParse(
          (params as { envelope?: unknown })?.envelope ?? params,
        );
        if (!parsed.success)
          return { accepted: false, reason: "invalid: not a submission envelope", retry: false };
        if (!connection.home || !connection.incarnation) {
          return { accepted: false, reason: "the session isn't open yet", retry: true };
        }
        // An earlier submission still waits to be imported: this one joins the line behind it,
        // held durably with its envelope, so the log takes them in the hosted order (#139,
        // review findings R01-5, R02-3). Held is delivered: the line imports it in its turn.
        const held = ledger.write((db) =>
          holdBehind(
            db,
            connection.server,
            parsed.data,
            JSON.stringify(parsed.data),
            new Date(now()).toISOString(),
          ),
        );
        if (held) {
          log.info("link.submission_held", {
            server: connection.server,
            submissionId: parsed.data.submissionId,
          });
          lines.get(connection.server)?.line.kick();
          return { accepted: true };
        }
        return options.importSubmission(parsed.data, {
          server: connection.server,
          serverKey: serverKey(connection.server),
          home: connection.home,
          incarnation: connection.incarnation,
        });
      }
      throw new RpcError(
        createDiagnostic("MOSTRA_HOST_METHOD_UNKNOWN", {
          message: `This instance doesn't serve ${method}.`,
        }),
      );
    };

  const connect = (server: string): Connection => {
    const existing = connections.get(server);
    if (existing && existing.state !== "signed-out") return existing;
    const connection: Connection = {
      server,
      binding: undefined as unknown as Binding,
      state: "connecting",
      since: new Date(now()).toISOString(),
    };
    connections.set(server, connection);
    connection.binding = startBinding({
      ...(trace ? { trace } : {}),
      server,
      ...(connectTo ? { connectTo } : {}),
      accessToken: () => accessToken(connection),
      initialize: () => {
        const row = ledger.read((db) => linkRow(db, server));
        return ownerInitialize({
          name: "mostra-runtime",
          version: options.runtimeVersion,
          instanceId: row?.instance_id ?? "",
          relayMark: row?.relay_mark ?? 0,
          authoring: row?.authoring ?? "off",
          ...(row?.incarnation && row.follow_cursor
            ? { followed: { incarnation: row.incarnation, cursor: row.follow_cursor } }
            : {}),
        });
      },
      onRequest: onRequest(connection),
      onNotification: (method, params, session) => {
        if (method !== "events/notify") return;
        // A page that can't be copied ends the connection: no later page may commit the cursor
        // past it, and the next session resumes after what was committed (Opus review of WP-29, 2).
        if (broken.has(session)) return;
        try {
          follow(connection, params as EventsNotifyParams, session);
        } catch (error) {
          broken.add(session);
          log.warn("link.follow_failed", { server, error });
          connection.binding.reconnect();
        }
      },
      onOpen: async (session) => {
        connection.home = session.result.instance.home;
        connection.incarnation = session.result.instance.incarnation ?? "";
        const row = ledger.read((db) => linkRow(db, server));
        const sameIncarnation = row?.incarnation === connection.incarnation;
        // A new incarnation is a hosted home restored from a backup (FAILURE_MODEL §11.2): this
        // instance keeps what it imported, continues after the lower of what it committed and the
        // restored head, and records the window the server lost (`remote.regressed`).
        const head = session.result.instance.cursor ?? "0";
        const regressed =
          row?.incarnation !== null &&
          row?.incarnation !== undefined &&
          !sameIncarnation &&
          row.follow_cursor !== null;
        const after = sameIncarnation
          ? (row?.follow_cursor ?? undefined)
          : regressed
            ? String(Math.min(Number(row?.follow_cursor ?? "0"), Number(head)))
            : undefined;
        if (regressed) {
          ledger.write((db) => {
            appendEvent(db, {
              artifactId: null,
              type: "remote.regressed",
              actor: { kind: "mostra" },
              payload: {
                server,
                home: connection.home,
                from: row?.follow_cursor,
                to: head,
                incarnation: { from: row?.incarnation, to: connection.incarnation },
              },
            });
            db.run(
              "UPDATE remote_link SET follow_cursor = ?, incarnation = ? WHERE server = ?",
              after ?? null,
              connection.incarnation ?? null,
              server,
            );
            // What waits from before the restore came first: its cursors aren't the new ones'.
            forgetHostedOrder(db, server);
          });
          log.warn("link.home_regressed", { server, from: row?.follow_cursor, to: head });
        }
        await session.call(eventsSubscribeMethod, {
          name: `owner:${row?.instance_id ?? ""}`,
          ...(after !== undefined ? { after } : {}),
        });
        connection.state = "connected";
        connection.since = new Date(now()).toISOString();
        delete connection.lastError;
        if (connection.home && connection.incarnation) {
          reimport(connection, session, {
            server,
            serverKey: serverKey(server),
            home: connection.home,
            incarnation: connection.incarnation,
          });
        }
        void drainPushes(connection);
      },
      onClose: (why) => {
        relay.closed(server);
        if (connection.state === "signed-out") return;
        if (connection.state === "connected") connection.since = new Date(now()).toISOString();
        connection.state = "offline";
        connection.lastError = why;
      },
      onUnauthorized: () => {
        delete connection.access;
      },
      log,
    });
    return connection;
  };

  /** The canonical listing of a version's output, with sizes (DATA_MODEL §2), read from its directory. */
  const listingOf = (versionDir: string): ListingEntry[] => {
    const entries: ListingEntry[] = [];
    const walk = (dir: string, relative: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = `${relative}/${entry.name}`;
        const absolute = join(dir, entry.name);
        if (entry.isDirectory()) walk(absolute, path);
        else if (entry.isFile()) {
          const bytes = readFileSync(absolute);
          entries.push([
            path,
            false,
            createHash("sha256").update(bytes).digest("hex"),
            bytes.length,
          ]);
        }
      }
    };
    for (const top of ["client", "server"]) {
      if (existsSync(join(versionDir, top))) walk(join(versionDir, top), top);
    }
    const registry = readFileSync(join(versionDir, "registry.json"));
    entries.push([
      "registry.json",
      false,
      createHash("sha256").update(registry).digest("hex"),
      registry.length,
    ]);
    return entries;
  };

  /** Pushes one version: the push, then the files the server names as missing, then the push again. */
  const pushVersion = async (
    connection: Connection,
    artifactId: string,
    versionId: string,
    state?: StateSnapshot,
  ): Promise<Pushed> => {
    const row = ledger.read((db) =>
      db.get<{ number: number; source_digest: string; env_digest: string; output_digest: string }>(
        "SELECT number, source_digest, env_digest, output_digest FROM version WHERE id = ? AND artifact_id = ?",
        versionId,
        artifactId,
      ),
    );
    if (!row) throw invalid(`${artifactId} has no version ${versionId}.`);
    const dir = options.versionDir(versionId);
    const listing = listingOf(dir);
    if (
      listingDigest(listing.map(([path, executable, sha256]) => ({ path, executable, sha256 }))) !==
      row.output_digest
    ) {
      throw new RpcError(
        createDiagnostic("MOSTRA_HOME_INTEGRITY", {
          message: `Version ${versionId}'s files don't match its output digest; publish its source again first.`,
        }),
      );
    }
    const version: VersionPush = {
      versionId,
      number: row.number,
      sourceDigest: row.source_digest,
      envDigest: row.env_digest,
      outputDigest: row.output_digest,
      manifest: readFileSync(join(dir, "manifest.json"), "utf8"),
      registry: readFileSync(join(dir, "registry.json"), "utf8"),
      lock: readFileSync(join(dir, "lock.yaml"), "utf8"),
      listing,
      // The policy in force here (D102): the hosted home follows the owner's host's choice.
      ...(() => {
        const found = ledger.read(
          (db) =>
            db.get<{ policy_json: string | null }>(
              "SELECT policy_json FROM artifact WHERE id = ?",
              artifactId,
            )?.policy_json,
        );
        return found ? { policy: JSON.parse(found) as SubmissionPolicy } : {};
      })(),
    };
    const session = await connection.binding.ready();
    // A share's first push carries the shared state (MT-09, #232), in every round, since the
    // round that completes the push is the one that seeds it.
    const params = { artifactId, version, ...(state !== undefined ? { state } : {}) };
    let answer: HostedPushResult = await session.call(hostedPushMethod, params);
    for (let round = 0; answer.status === "missing" && round < 3; round += 1) {
      const wanted = new Set(answer.files);
      const token = await accessToken(connection);
      for (const [path, , sha256, size] of listing) {
        if (!wanted.has(sha256) || !path.startsWith("client/")) continue;
        wanted.delete(sha256);
        const body = readFileSync(join(dir, path));
        if (body.length !== size) throw invalid(`${path} changed while it was pushed.`);
        const put = await remoteRequest(connection.server, `/files/${sha256}`, {
          method: "PUT",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/octet-stream" },
          body,
          timeoutMs: 300_000,
          ...(connectTo ? { connectTo } : {}),
        });
        if (put.status !== 201 && put.status !== 200) {
          throw new RpcError(
            createDiagnostic("MOSTRA_REMOTE_UNREACHABLE", {
              message: `${connection.server} refused the file ${path} (${put.status}).`,
            }),
          );
        }
      }
      answer = await session.call(hostedPushMethod, params);
    }
    if (answer.status !== "complete") {
      throw new RpcError(
        createDiagnostic("MOSTRA_REMOTE_UNREACHABLE", {
          message: `${connection.server} still lacks files of ${versionId} after they were sent.`,
        }),
      );
    }
    ledger.write((db) => {
      db.run(
        "UPDATE hosted_artifact SET hosted_home = ?, route_id = ?, label = ? WHERE artifact_id = ? AND server = ?",
        session.result.instance.home,
        answer.route.routeId,
        answer.route.label,
        artifactId,
        connection.server,
      );
      db.run(
        "UPDATE version_push SET state = 'complete' WHERE artifact_id = ? AND version_id = ? AND server = ?",
        artifactId,
        versionId,
        connection.server,
      );
    });
    log.info("link.pushed", { server: connection.server, artifactId, versionId });
    return {
      versionId,
      number: answer.number,
      route: answer.route,
      server: connection.server,
      home: session.result.instance.home,
    };
  };

  /** Sends every pending push of a server, oldest first, retrying with backoff while it fails. */
  /**
   * Whether a push failed for good: the server (or this home, for a damaged version) answered it
   * with a refusal, not a connection that closed or a call that timed out. Such a push is never
   * tried again, and nothing waits behind it (Opus review of WP-29, 10).
   */
  const refusedForGood = (error: unknown): error is RpcError =>
    error instanceof RpcError && !PUSH_TRANSPORT_FAILURES.has(error.diagnostic.code);

  /** Records a push the server refused for good, and says so in `remote/status`. */
  const refusePush = (
    connection: Connection,
    artifactId: string,
    versionId: string,
    error: RpcError,
  ): void => {
    const why = `${error.diagnostic.code}: ${error.diagnostic.message}`;
    ledger.write((db) => {
      db.run(
        "UPDATE version_push SET state = 'refused', refusal = ? WHERE artifact_id = ? AND version_id = ? AND server = ? AND state = 'pending'",
        why,
        artifactId,
        versionId,
        connection.server,
      );
      // A first share the server refused hosts nothing: the artifact isn't shared there.
      db.run(
        "DELETE FROM hosted_artifact WHERE artifact_id = ? AND server = ? AND route_id = ''",
        artifactId,
        connection.server,
      );
    });
    connection.lastError = `The server refused ${artifactId}'s version ${versionId}: ${why}`;
    log.warn("link.push_refused", {
      server: connection.server,
      artifactId,
      versionId,
      code: error.diagnostic.code,
    });
  };

  const drainPushes = (connection: Connection, attempt = 0): Promise<void> => {
    if (connection.pushing) return connection.pushing;
    // One drain at a time per server. The drain is registered before its body runs, and only it
    // clears itself: a drain that found nothing to push ends before its first await, and the
    // registration must never outlive it, or every later publish would wait for nothing.
    const drain = (async () => {
      await Promise.resolve();
      try {
        for (;;) {
          if (stopped || !connection.binding.session) return;
          const next = ledger.read((db) =>
            db.get<{ artifact_id: string; version_id: string }>(
              "SELECT artifact_id, version_id FROM version_push WHERE server = ? AND state = 'pending' ORDER BY created_at, rowid LIMIT 1",
              connection.server,
            ),
          );
          if (!next) return;
          try {
            await pushVersion(connection, next.artifact_id, next.version_id);
          } catch (error) {
            if (!refusedForGood(error)) throw error;
            refusePush(connection, next.artifact_id, next.version_id, error);
          }
        }
      } catch (error) {
        log.warn("link.push_failed", {
          server: connection.server,
          error: (error as Error).message,
        });
        ledger.write((db) =>
          db.run(
            "UPDATE version_push SET attempts = attempts + 1 WHERE server = ? AND state = 'pending'",
            connection.server,
          ),
        );
        if (connection.pushTimer || stopped) return;
        connection.pushTimer = setTimeout(
          () => {
            connection.pushTimer = undefined;
            void drainPushes(connection, attempt + 1);
          },
          Math.min(PUSH_RETRY_MAX_MS, PUSH_RETRY_MS * 2 ** attempt),
        );
        connection.pushTimer.unref?.();
      }
    })();
    connection.pushing = drain;
    void drain.finally(() => {
      if (connection.pushing === drain) connection.pushing = undefined;
    });
    return drain;
  };

  const queuePush = (db: LedgerDb, artifactId: string, versionId: string, server: string): void => {
    db.run(
      `INSERT INTO version_push (artifact_id, version_id, server, state, attempts, created_at) VALUES (?, ?, ?, 'pending', 0, ?)
       ON CONFLICT (artifact_id, version_id, server) DO NOTHING`,
      artifactId,
      versionId,
      server,
      new Date(now()).toISOString(),
    );
  };

  const resolveServer = (server: string | undefined): string => {
    if (server !== undefined) return serverOrigin(server);
    const last = ledger.read((db) =>
      db.get<{ server: string }>("SELECT server FROM remote_link ORDER BY linked_at DESC LIMIT 1"),
    );
    if (!last) {
      throw invalid(
        "Name the server to sign in to: mostra login <server>. No server is configured by default.",
      );
    }
    return last.server;
  };

  /** Records this home's link to a server, rebinding its marks only to the same link (WP-29). */
  const recordLink = (
    server: string,
    account: { readonly id: string; readonly name?: string | undefined },
    instanceId: string,
    isDefault: boolean,
    authoring: AuthoringMode,
    via: "device" | "key",
  ): void => {
    ledger.write((db) =>
      db.run(
        `INSERT INTO remote_link (server, account_id, account_name, instance_id, is_default, authoring, via, linked_at, state)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'signed-in')
         ON CONFLICT (server) DO UPDATE SET
           -- Another link (after --forget, or another account) starts with no marks: a mark
           -- of the old link would make the new one's home look restored (Opus review of
           -- WP-29, 9).
           relay_mark = CASE WHEN remote_link.instance_id IS excluded.instance_id
             AND remote_link.account_id = excluded.account_id THEN remote_link.relay_mark ELSE 0 END,
           follow_cursor = CASE WHEN remote_link.instance_id IS excluded.instance_id
             AND remote_link.account_id = excluded.account_id THEN remote_link.follow_cursor ELSE NULL END,
           incarnation = CASE WHEN remote_link.instance_id IS excluded.instance_id
             AND remote_link.account_id = excluded.account_id THEN remote_link.incarnation ELSE NULL END,
           account_id = excluded.account_id, account_name = excluded.account_name,
           instance_id = excluded.instance_id, is_default = excluded.is_default,
           authoring = excluded.authoring, via = excluded.via, linked_at = excluded.linked_at,
           state = 'signed-in'`,
        server,
        account.id,
        account.name ?? null,
        instanceId,
        isDefault ? 1 : 0,
        authoring,
        via,
        new Date(now()).toISOString(),
      ),
    );
  };

  /**
   * Links this home with a key the server's operator issued (`remote/link`, D167): the server says
   * which account and instance link the key binds, the key is kept like a refresh token, and the
   * binding opens with it at once.
   */
  const linkWithKey = async (
    requested: string,
    key: string,
    makeDefault: boolean,
    takeAuthoring: boolean,
  ): Promise<RemoteLinkResult> => {
    const server = serverOrigin(requested);
    options.protect(key);
    const answer = await postForm(
      server,
      "/link",
      makeDefault ? { default: "1" } : {},
      connectTo,
      key,
    );
    const account = answer.json["account"] as { id?: unknown; name?: unknown } | undefined;
    const instanceId = answer.json["instanceId"];
    if (
      answer.status !== 200 ||
      typeof account?.id !== "string" ||
      typeof instanceId !== "string" ||
      !LinkId.is(instanceId)
    ) {
      throw loginFailed(
        `${server} didn't admit this key (${String(answer.json["message"] ?? answer.status)}).`,
      );
    }
    const name = typeof account.name === "string" ? account.name : undefined;
    const isDefault = answer.json["default"] === true;
    writeCredentials({ server, key, instanceId });
    // A machine an operator's key links builds only pages that run nothing of their own outside a
    // browser, unless the operator turned even that off; it is never the default (MT-08).
    recordLink(
      server,
      { id: account.id, name },
      instanceId,
      isDefault,
      takeAuthoring ? "browser" : "off",
      "key",
    );
    const previous = connections.get(server);
    if (previous) {
      await previous.binding.stop();
      if (previous.refreshTimer) clearTimeout(previous.refreshTimer);
      connections.delete(server);
    }
    connect(server);
    log.info("link.linked_with_key", { server, instanceId });
    return {
      server,
      account: { id: account.id, ...(name !== undefined ? { name } : {}) },
      instanceId,
      default: isDefault,
    };
  };

  /** Starts a sign-in: the device grant's code, then polls for the token in the background. */
  const login = async (
    requested: string | undefined,
    makeDefault = false,
    takeAuthoring = false,
  ): Promise<RemoteLoginResult> => {
    const server = resolveServer(requested);
    const existing = ledger.read((db) => linkRow(db, server));
    const started = await postForm(
      server,
      "/oauth/device",
      {
        client_id: CLIENT_ID,
        mostra_name: hostname().slice(0, 128) || "Mostra instance",
        ...(existing?.instance_id ? { mostra_instance: existing.instance_id } : {}),
        ...(makeDefault ? { mostra_default: "1" } : {}),
      },
      connectTo,
    );
    const deviceCode = started.json["device_code"];
    const userCode = started.json["user_code"];
    const uri = started.json["verification_uri"];
    if (
      started.status !== 200 ||
      typeof deviceCode !== "string" ||
      typeof userCode !== "string" ||
      typeof uri !== "string"
    ) {
      throw loginFailed(
        `${server} didn't start a sign-in (${String(started.json["error"] ?? started.status)}).`,
      );
    }
    options.protect(deviceCode);
    const expiresIn = Number(started.json["expires_in"] ?? 600);
    const interval = Math.max(1, Number(started.json["interval"] ?? 5));
    const complete = started.json["verification_uri_complete"];
    const result: RemoteLoginResult = {
      loginId: `login_${randomUUID()}`,
      server,
      verificationUri: uri,
      ...(typeof complete === "string" ? { verificationUriComplete: complete } : {}),
      userCode,
      expiresAt: new Date(now() + expiresIn * 1000).toISOString(),
    };
    const pending: Login = { id: result.loginId, server, result, waiters: [] };
    logins.set(result.loginId, pending);
    const finish = (outcome: NonNullable<Login["outcome"]>): void => {
      pending.outcome = outcome;
      for (const wake of pending.waiters.splice(0)) wake();
      setTimeout(() => logins.delete(pending.id), 10 * 60_000).unref();
    };
    void (async () => {
      let wait = interval * 1000;
      const deadline = now() + expiresIn * 1000;
      while (!stopped && now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, wait).unref());
        let answer: { status: number; json: Record<string, unknown> };
        try {
          answer = await postForm(
            server,
            "/oauth/token",
            { client_id: CLIENT_ID, grant_type: DEVICE_GRANT, device_code: deviceCode },
            connectTo,
          );
        } catch {
          continue;
        }
        const error = answer.json["error"];
        if (error === "authorization_pending") continue;
        if (error === "slow_down") {
          wait += 5_000;
          continue;
        }
        if (answer.status !== 200 || typeof answer.json["refresh_token"] !== "string") {
          finish({
            ok: false,
            error: loginFailed(
              `${server} refused the sign-in (${String(error ?? answer.status)}).`,
            ),
          });
          return;
        }
        const account = answer.json["mostra_account"] as { id: string; name?: string };
        const instanceId = String(answer.json["mostra_instance"]);
        const refreshToken = answer.json["refresh_token"] as string;
        const accessToken = String(answer.json["access_token"]);
        options.protect(accessToken);
        writeCredentials({ server, refreshToken, instanceId });
        recordLink(
          server,
          account,
          instanceId,
          answer.json["mostra_default"] === true,
          takeAuthoring ? "full" : "off",
          "device",
        );
        const previous = connections.get(server);
        if (previous) {
          await previous.binding.stop();
          connections.delete(server);
        }
        const connection = connect(server);
        connection.access = {
          token: accessToken,
          expiresAt: now() + Number(answer.json["expires_in"] ?? 3600) * 1000,
        };
        scheduleRefresh(connection);
        log.info("link.signed_in", { server, instanceId });
        finish({
          ok: true,
          account: { id: account.id, ...(account.name ? { name: account.name } : {}) },
          instanceId,
        });
        return;
      }
      finish({
        ok: false,
        error: loginFailed(`The sign-in to ${server} expired before it was approved.`),
      });
    })();
    return result;
  };

  const status = (): RemoteLink[] =>
    ledger.read((db) => {
      const rows = db.all<LinkRow>("SELECT * FROM remote_link ORDER BY linked_at");
      return rows.map((row): RemoteLink => {
        const connection = connections.get(row.server);
        const pending =
          db.get<{ n: number }>(
            "SELECT COUNT(*) AS n FROM version_push WHERE server = ? AND state = 'pending'",
            row.server,
          )?.n ?? 0;
        const state: RemoteLink["state"] =
          row.state === "signed-out" ? "signed-out" : (connection?.state ?? "offline");
        return {
          server: row.server,
          account: {
            id: row.account_id ?? "",
            ...(row.account_name ? { name: row.account_name } : {}),
          },
          instanceId: row.instance_id ?? "",
          name: hostname().slice(0, 128) || "Mostra instance",
          default: row.is_default === 1,
          authoring: row.authoring,
          state,
          since: connection?.since ?? row.linked_at,
          pendingPushes: pending,
          ...(connection?.lastError ? { lastError: connection.lastError } : {}),
        };
      });
    });

  const self: Link = {
    methods() {
      return [
        handler(remoteLoginMethod, (params) =>
          login(params.server, params.default === true, params.authoring === true),
        ),
        handler(remoteLinkMethod, (params) => {
          // A machine an operator's key links is never the account's default, so no chat app's
          // authoring reaches it (MT-08): asking for it is refused rather than silently ignored.
          if (params.default === true) {
            throw invalid(
              "A machine linked with an operator's key can't be the account's default; link it without --default.",
            );
          }
          return linkWithKey(params.server, params.key, false, params.authoring !== false);
        }),
        handler(remoteLoginWaitMethod, async (params) => {
          const pending = logins.get(params.loginId);
          if (!pending) throw invalid(`No sign-in ${params.loginId} is in progress.`);
          if (!pending.outcome && params.timeoutMs > 0) {
            await new Promise<void>((resolve) => {
              const timer = setTimeout(resolve, params.timeoutMs);
              pending.waiters.push(() => {
                clearTimeout(timer);
                resolve();
              });
            });
          }
          const outcome = pending.outcome;
          if (!outcome) return { status: "pending" as const };
          if (!outcome.ok) throw outcome.error;
          return {
            status: "signed-in" as const,
            server: pending.server,
            account: outcome.account,
            instanceId: outcome.instanceId,
          };
        }),
        handler(remoteLogoutMethod, async (params) => {
          const servers =
            params.server !== undefined
              ? [serverOrigin(params.server)]
              : ledger
                  .read((db) =>
                    db.all<{ server: string }>(
                      "SELECT server FROM remote_link WHERE state = 'signed-in'",
                    ),
                  )
                  .map((row) => row.server);
          const done: string[] = [];
          for (const server of servers) {
            const credentials = readCredentials(server);
            const connection = connections.get(server);
            if (connection) {
              await connection.binding.stop();
              if (connection.refreshTimer) clearTimeout(connection.refreshTimer);
              if (connection.pushTimer) clearTimeout(connection.pushTimer);
              connections.delete(server);
            }
            // An operator's key is the operator's to revoke: signing out only forgets it here.
            if (credentials && "refreshToken" in credentials) {
              try {
                await postForm(
                  server,
                  "/oauth/revoke",
                  { token: credentials.refreshToken, client_id: CLIENT_ID },
                  connectTo,
                );
              } catch (error) {
                // The token is forgotten here whatever the server says: a later sign-in rebinds the link.
                log.warn("link.revoke_failed", { server, error: (error as Error).message });
              }
            }
            forgetCredentials(server);
            // The instance link is kept unless --forget, so the artifacts it owns stay its own.
            ledger.write((db) =>
              db.run(
                `UPDATE remote_link SET state = 'signed-out'${params.forget ? ", instance_id = NULL" : ""} WHERE server = ?`,
                server,
              ),
            );
            done.push(server);
          }
          return { servers: done };
        }),
        handler(remoteStatusMethod, () => ({ links: status() })),
      ];
    },
    start() {
      // A machine linked with an operator's key before MT-08 recorded neither how it was linked nor
      // how it takes authoring: its credentials say it was a key, and an operator linked it to
      // take a chat app's authoring, now `browser` only.
      for (const row of ledger.read((db) =>
        db.all<{ server: string }>("SELECT server FROM remote_link WHERE via = 'device'"),
      )) {
        const credentials = readCredentials(row.server);
        if (credentials !== undefined && "key" in credentials) {
          ledger.write((db) =>
            db.run(
              "UPDATE remote_link SET via = 'key', authoring = 'browser' WHERE server = ?",
              row.server,
            ),
          );
          log.info("link.key_link_recorded", { server: row.server });
        }
      }
      const rows = ledger.read((db) =>
        db.all<{ server: string }>("SELECT server FROM remote_link WHERE state = 'signed-in'"),
      );
      for (const row of rows) {
        if (readCredentials(row.server)) connect(row.server);
      }
    },
    async stop() {
      stopped = true;
      for (const connection of connections.values()) {
        if (connection.refreshTimer) clearTimeout(connection.refreshTimer);
        if (connection.pushTimer) clearTimeout(connection.pushTimer);
        await connection.binding.stop();
      }
      connections.clear();
    },
    resolveServer,
    async host(artifactId, server, carry = "carry") {
      // Where the artifact's shared state lives before this share: another server hosting it
      // now, else this home (D165 item 1).
      const elsewhere = self.hostedServers(artifactId).find((other) => other !== server);
      const begun = ledger.write((db) => {
        const link = linkRow(db, server);
        if (link?.state !== "signed-in") {
          throw loginFailed(
            `This home isn't signed in to ${server}: run mostra login ${server} first.`,
          );
        }
        const artifact = db.get<{ latest_version_id: string | null }>(
          "SELECT latest_version_id FROM artifact WHERE id = ?",
          artifactId,
        );
        if (!artifact?.latest_version_id)
          throw invalid(`${artifactId} has no published version to share.`);
        const before = db.get<{ route_id: string; stopped_at: string | null }>(
          "SELECT route_id, stopped_at FROM hosted_artifact WHERE artifact_id = ? AND server = ?",
          artifactId,
          server,
        );
        // A share that starts hosting the artifact there carries its shared state (MT-09, #232),
        // read in the transaction that moves it: from here on this home takes no shared-state
        // write (`refuseElsewhere`), so none made meanwhile is lost.
        const starting =
          before === undefined || before.stopped_at !== null || before.route_id === "";
        const seed =
          starting && carry === "carry" && elsewhere === undefined
            ? readState(db, artifactId)
            : undefined;
        db.run(
          `INSERT INTO hosted_artifact (artifact_id, server, hosted_home, route_id, label, shared_at) VALUES (?, ?, '', '', '', ?)
           ON CONFLICT (artifact_id, server) DO UPDATE SET stopped_at = NULL`,
          artifactId,
          server,
          new Date(now()).toISOString(),
        );
        const queued =
          db.get(
            "SELECT 1 FROM version_push WHERE artifact_id = ? AND version_id = ? AND server = ? AND state = 'pending'",
            artifactId,
            artifact.latest_version_id,
            server,
          ) !== undefined;
        queuePush(db, artifactId, artifact.latest_version_id, server);
        return { latest: artifact.latest_version_id, starting, seed, before, queued };
      });
      const latest = begun.latest;
      const connection = connections.get(server) ?? connect(server);
      /** A share that started hosting and failed changes nothing: as it was before (#232). */
      const undo = (): void => {
        if (!begun.starting) return;
        ledger.write((db) => {
          if (begun.before === undefined || begun.before.route_id === "") {
            db.run(
              "DELETE FROM hosted_artifact WHERE artifact_id = ? AND server = ? AND route_id = ''",
              artifactId,
              server,
            );
          } else {
            db.run(
              "UPDATE hosted_artifact SET stopped_at = ? WHERE artifact_id = ? AND server = ?",
              begun.before.stopped_at,
              artifactId,
              server,
            );
          }
          if (!begun.queued) {
            db.run(
              "DELETE FROM version_push WHERE artifact_id = ? AND version_id = ? AND server = ? AND state = 'pending'",
              artifactId,
              latest,
              server,
            );
          }
        });
      };
      let pushed: Pushed;
      try {
        let seed = begun.seed;
        if (begun.starting && carry === "carry" && elsewhere !== undefined) {
          // Hosted elsewhere now: that server's copy is the state to carry.
          seed = await self.forward(elsewhere, stateGetMethod, { artifact: { artifactId } });
        }
        if (
          begun.starting &&
          carry === "hosted" &&
          begun.before !== undefined &&
          begun.before.route_id !== ""
        ) {
          // Keeping the hosted copy's own state: it is sent back as the seed, which takes up
          // hosting there again with nothing changed and ends a hand-back (the review of #321,
          // finding 1). A server older than this release never handed anything back.
          const session = await connection.binding.ready();
          if (session.result.capabilities.methods.includes(hostedReleaseMethod.method)) {
            seed = await session.call(stateGetMethod, { artifact: { artifactId } });
          }
        }
        if (seed !== undefined) {
          const session = await connection.binding.ready();
          if (!session.result.capabilities.methods.includes(hostedReleaseMethod.method)) {
            // A server older than this release would start an empty copy: refused only when
            // there is something to carry, so a page with no shared state shares as before.
            if (Object.keys(seed.fields).length > 0) {
              throw new RpcError(
                createDiagnostic("MOSTRA_REMOTE_STATE_NOT_CARRIED", {
                  message: `${server} is older than this release and can't take the artifact's shared state (${Object.keys(seed.fields).length} fields), so the share was refused and nothing changed.`,
                }),
              );
            }
            seed = undefined;
          }
        }
        pushed = await pushVersion(connection, artifactId, latest, seed);
      } catch (error) {
        // A version the server refused for good is recorded as such (`remote/status`'s
        // `lastError`); a state it couldn't take refuses only the share.
        if (refusedForGood(error) && error.diagnostic.code !== "MOSTRA_REMOTE_STATE_NOT_CARRIED") {
          refusePush(connection, artifactId, latest, error);
        }
        if (begun.starting) undo();
        throw error;
      }
      void drainPushes(connection);
      return { ...pushed, started: begun.starting };
    },
    published(artifactId, versionId) {
      const servers = ledger.write((db) => {
        const rows = db.all<{ server: string }>(
          "SELECT server FROM hosted_artifact WHERE artifact_id = ? AND stopped_at IS NULL",
          artifactId,
        );
        for (const row of rows) queuePush(db, artifactId, versionId, row.server);
        return rows.map((row) => row.server);
      });
      for (const server of servers) {
        const connection = connections.get(server);
        if (connection) void drainPushes(connection);
      }
    },
    async session(server, timeoutMs = 10_000) {
      const connection = connections.get(server);
      if (!connection || connection.state === "signed-out") {
        throw loginFailed(`This home isn't signed in to ${server}.`);
      }
      if (connection.binding.session) return connection.binding.session;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          connection.binding.ready(),
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(
              () =>
                reject(
                  new RpcError(
                    createDiagnostic("MOSTRA_REMOTE_UNREACHABLE", {
                      message: `${server} can't be reached now${connection.lastError ? `: ${connection.lastError}` : ""}.`,
                    }),
                  ),
                ),
              timeoutMs,
            );
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    },
    connected(server) {
      return connections.get(server)?.binding.session !== undefined;
    },
    status: () => status(),
    liveInterest: () => relay.liveInterest(),
    forwardLive: (artifactId, versionId, produced) => {
      // Every server the artifact is hosted on keeps its own copy for its viewers (Opus review of
      // WP-29): one artifact may be shared to several servers (D165).
      const servers = ledger.read((db) =>
        db
          .all<{ server: string }>(
            "SELECT server FROM hosted_artifact WHERE artifact_id = ? AND stopped_at IS NULL AND route_id != '' ORDER BY shared_at",
            artifactId,
          )
          .map((row) => row.server),
      );
      if (servers.length === 0) return false;
      const value = produced();
      for (const server of servers) {
        const connection = connections.get(server);
        relay.sendLive(
          server,
          () => (connection ? (connection.binding.session ?? readySoon(connection)) : undefined),
          artifactId,
          versionId,
          value,
        );
      }
      return true;
    },
    hostedServers: (artifactId) =>
      ledger.read((db) =>
        db
          .all<{ server: string }>(
            "SELECT server FROM hosted_artifact WHERE artifact_id = ? AND stopped_at IS NULL AND route_id != '' ORDER BY shared_at",
            artifactId,
          )
          .map((row) => row.server),
      ),
    hostedOn: (artifactId) =>
      ledger.read(
        (db) =>
          db.get<{ server: string }>(
            "SELECT server FROM hosted_artifact WHERE artifact_id = ? AND stopped_at IS NULL AND route_id != '' ORDER BY shared_at LIMIT 1",
            artifactId,
          )?.server,
      ),
    forward: async (server, definition, params) => {
      let session: BindingSession;
      try {
        session = await self.session(server, 3000);
      } catch (error) {
        if (error instanceof RpcError) throw error;
        throw new RpcError(
          createDiagnostic("MOSTRA_REMOTE_UNREACHABLE", {
            message: `${server} can't be reached now; the hosted artifact's state lives there, so nothing was written.`,
          }),
        );
      }
      const answer = await session.call(definition, params, { timeoutMs: 30_000 });
      // A forwarded answer may carry the hosted home's capability links (`roster/add`'s personal
      // links, D168): whatever it carries is protected from the logs here, as the share's own link
      // is (Opus review 3).
      protectLinksIn(answer);
      return answer;
    },
    shares: () => ({
      mint: async (input) => {
        const server = resolveServer(input.server);
        const hosted = await self.host(input.artifactId, server, input.state ?? "carry");
        const minted = await self
          .session(server)
          .then((session) =>
            session.call(viewUrlMethod, {
              artifact: { artifactId: input.artifactId },
              ...(input.scopes !== undefined ? { scopes: input.scopes } : {}),
              ...(input.ttl !== undefined ? { ttl: input.ttl } : {}),
              ...(input.viewer !== undefined ? { viewer: input.viewer } : {}),
            }),
          )
          .catch(async (error: unknown) => {
            // A share that began hosting and got no link ends hosting again, its state brought
            // home (the review of #321, finding 2). Should that fail too, the artifact stays
            // hosted, its state there and reachable, and `share stop` of it brings it home later.
            if (hosted.started) {
              await self
                .shares()
                .release(server, input.artifactId, undefined)
                .catch((undone: unknown) =>
                  log.warn("link.unshare_failed", {
                    server,
                    artifactId: input.artifactId,
                    error: (undone as Error).message,
                  }),
                );
            }
            throw error;
          });
        protectLink(minted.url);
        writeLinks(server, { ...readLinks(server), [minted.tokenId]: minted.url });
        return {
          server,
          url: minted.url,
          tokenId: minted.tokenId,
          hostname: new URL(minted.url).host,
          ...(minted.expiresAt !== undefined ? { expiresAt: minted.expiresAt } : {}),
        };
      },
      respondents: async (input) => {
        // The roster is the hosted home's, its personal links hosted links (D168): each is
        // protected from the logs here as the share's own link is.
        const session = await self.session(input.server);
        const added = await session.call(rosterAddMethod, {
          artifact: { artifactId: input.artifactId },
          respondents: [...input.respondents],
          ...(input.scopes !== undefined ? { scopes: input.scopes } : {}),
          ...(input.ttl !== undefined ? { ttl: input.ttl } : {}),
        });
        for (const entry of added.links) protectLink(entry.link.url);
        return added.links;
      },
      url: (server, tokenId) => readLinks(server)[tokenId],
      hosting: (artifactId) => self.hostedServers(artifactId),
      release: async (server, artifactId, tokenId) => {
        const session = await self.session(server);
        if (!session.result.capabilities.methods.includes(hostedReleaseMethod.method)) {
          // A server older than this release keeps the state: the link is revoked, and the
          // artifact stays hosted there, as before (#232's shares made before it).
          if (tokenId !== undefined) await self.shares().revoke(server, tokenId);
          return false;
        }
        const answer = await session.call(hostedReleaseMethod, {
          artifactId,
          ...(tokenId !== undefined ? { tokenId } : {}),
        });
        // The hosted state comes home and hosting ends there in one transaction: this home's
        // reads and writes are its own again from the next one on (MT-09, #232).
        ledger.write((db) => {
          replaceState(db, artifactId, answer.state, { kind: "host" });
          db.run(
            "UPDATE hosted_artifact SET stopped_at = ? WHERE artifact_id = ? AND server = ? AND stopped_at IS NULL",
            new Date(now()).toISOString(),
            artifactId,
            server,
          );
        });
        if (tokenId !== undefined) {
          const links = readLinks(server);
          delete links[tokenId];
          writeLinks(server, links);
        }
        log.info("link.state_returned", { server, artifactId, revision: answer.state.revision });
        return true;
      },
      revoke: async (server, tokenId) => {
        const session = await self.session(server);
        await session.call(viewRevokeMethod, { tokenId });
        const links = readLinks(server);
        delete links[tokenId];
        writeLinks(server, links);
      },
    }),
  };
  return self;
}
