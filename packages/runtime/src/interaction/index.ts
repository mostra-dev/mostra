/**
 * The interaction core (ARCHITECTURE §6; IN-01 to IN-12, LL-01, LL-02): drafts and artifact
 * state, submissions and their delivery, signals, events, `wait` and results. The supervisor's
 * one owner of them: the gateway reaches it for the browser protocol, the protocol server for the
 * host methods, and every change is one ledger transaction that appends its events.
 *
 * ```ts
 * const interaction = createInteraction({ ledger, log, faults, hosts, settings, artifacts });
 * interaction.start();
 * const { submission } = interaction.submit({ artifactId, viewerId, viewId, expectedRevision, channel });
 * ```
 */
import {
  type Actor,
  type ArtifactRef,
  type Batches,
  type CapabilityScope,
  type CarryOver,
  type ControlsPolicy,
  type Cursor,
  createDiagnostic,
  type DeliveryCounts,
  type EventFilter,
  type EventRecord,
  eventsAckMethod,
  eventsReadMethod,
  eventsSubscribeMethod,
  eventsUnsubscribeMethod,
  type FieldOp,
  type FieldScope,
  type FieldState,
  MutationId,
  type MutationResult,
  type PausedBy,
  RESULTS_LIST_MAX,
  type RespondentSpec,
  type ResultComment,
  type Results,
  type ReviewReplyRequest,
  type ReviewStatusRequest,
  type ReviewThread,
  type ReviewThreadRequest,
  type ReviewThreads,
  type Roster,
  type RosterForPage,
  RpcError,
  type RunState,
  refusal,
  resultsGetMethod,
  resultsListMethod,
  type StreamSnapshot,
  type SubmissionEnvelope,
  type SubmissionSummary,
  type SubmissionsDeliverResult,
  type SubmitChannel,
  scopeAllows,
  stateGetMethod,
  statePatchMethod,
  type TeamVisibility,
  type Viewer,
  type ViewerSpec,
  waitMethod,
} from "@mostra/protocol";
import type { Faults } from "../faults.ts";
import type { Ledger, LedgerDb } from "../ledger/index.ts";
import type { Log } from "../log.ts";
import { handler, type MethodHandler, type Session } from "../protocol-server/index.ts";
import { appendEvent, latestCursor, readEvents } from "./events.ts";
import {
  applyMutation,
  documentFor,
  type FieldRow,
  liveFields,
  replayedMutation,
} from "./fields.ts";
import { type ImportSource, importSubmission } from "./imports.ts";
import { type HostConnections, Outbox } from "./outbox.ts";
import { type Pause, pauseOf, setPause } from "./pause.ts";
import { buildResults, CHOICE, resultsMarkdown, submissionFor } from "./results.ts";
import {
  artifactComments,
  type CropJob,
  type CropOutcome,
  type CropPaths,
  createThread,
  cropJob,
  cropShown,
  mentionable,
  type PendingCropsQuery,
  pendingCrops,
  pendingCropsOf,
  personFor,
  type ReviewBounds,
  type ReviewPage,
  relativeCrop,
  reply,
  reviewWritable,
  setCrop,
  setStatus,
  type ThreadChange,
  type ThreadRow,
  threadById,
  threadEnvelope,
  threadForPage,
  threadsForPage,
  threadVisible,
} from "./review.ts";
import {
  addRespondents,
  peerKey,
  ROSTER_EVENTS,
  type RosterViewer,
  readRoster,
  removeRespondents,
  rosterForPage,
  rosterForPages,
  type SubmissionStanding,
  settleRoster,
  submissionStanding,
  teamVisibility,
} from "./roster.ts";
import {
  appendRunOutput,
  createOrJoinRun,
  finishRun,
  markRunning,
  openRuns,
  type RunEnd,
  type RunFlush,
  type RunOutput,
  type RunRow,
  runById,
  runByKey,
  runState,
} from "./runs.ts";
import { raiseSignal } from "./signals.ts";
import {
  assertChannel,
  assertDraftOpen,
  closingSubmission,
  orphansOf,
  type Snapshot,
  type SubmissionRow,
  SubmitConflict,
  submissionSummary,
  submit,
  wouldRecord,
} from "./submissions.ts";
import { Subscriptions } from "./subscriptions.ts";
import {
  localViewerId,
  nameAnonymous,
  openView,
  viewControls,
  viewer,
  viewerForAccount,
  viewerForAnonymous,
  viewerForHost,
  viewerForLink,
  viewerForSpec,
  viewerForTailnet,
  viewFor,
} from "./viewers.ts";
import { waitFor } from "./wait.ts";

export { withAudienceWarnings } from "./audience.ts";
export { createEphemeralBus, type EphemeralBus } from "./ephemeral.ts";
export { appendEvent, compactEvents, redactEvents } from "./events.ts";
export { readState, replaceState, type StateSnapshot, seedAnswers } from "./fields.ts";
export {
  followEvents,
  forgetHostedOrder,
  holdBehind,
  type ImportSource,
  importedDeliveryId,
  noteMissing,
  waitingMissing,
} from "./imports.ts";
export type { HostConnections } from "./outbox.ts";
export { policyInForce } from "./policy.ts";
export {
  type CropJob,
  type CropOutcome,
  type CropPaths,
  commentMarkdown,
  reviewBytes,
  type ThreadChange,
} from "./review.ts";
export { peerKey } from "./roster.ts";
export {
  appendRunOutput,
  finishRun,
  markRunning,
  markUnknown,
  markWaiting,
  type RunEnd,
  type RunFlush,
  type RunOutput,
  type RunRow,
  runState,
} from "./runs.ts";
export { SubmitConflict } from "./submissions.ts";
export { type TallyState, tallyField, tallyState } from "./tally.ts";
export { createTeamTraffic, type TeamTraffic } from "./team.ts";
export { viewerForSpec } from "./viewers.ts";

/** How the interaction core finds an artifact a host names. */
export interface InteractionArtifacts {
  /** The artifact's ID; throws `MOSTRA_ARTIFACT_NOT_FOUND` for an unknown one. */
  resolve(ref: ArtifactRef): string;
}

/** Options for {@link createInteraction}. */
export interface InteractionOptions {
  readonly ledger: Ledger;
  readonly log: Log;
  readonly faults: Faults;
  readonly hosts: HostConnections & {
    /** Sends a notification on a connection; `false` when it is gone. */
    notify(session: number, method: string, params: unknown): boolean;
    /** Settles when a full connection drained; `undefined` when it can take more now. */
    drained(session: number): Promise<void> | undefined;
  };
  /** The hosts that always provide the submissions port (`HomeConfig.ports`, D105). */
  readonly expectedHosts: () => readonly string[];
  readonly artifacts: InteractionArtifacts;
  /**
   * Whether a version covers a field ID (D109): from the version's `registry.json`; every ID for
   * a version whose code can use IDs the builder couldn't know.
   */
  readonly coverage: (versionId: string) => (fieldId: string) => boolean;
  /** How long a host has to answer a port call (30 s; tests shorten it). */
  readonly portTimeoutMs?: number;
  /**
   * Who a submission of this artifact is delivered to, instead of every registered or expected
   * host: on a hosted home, the artifact's owner link alone, connected or not (D165, after the Opus
   * review). `undefined` keeps D105's rule.
   */
  readonly deliveryOwners?: (artifactId: string) => readonly string[] | undefined;
  /** Whether deliveries carry the stored snapshot: a hosted home's do (D165 item 1). */
  readonly deliverSnapshots?: boolean;
  /**
   * Whether pages see only that an answer was sent (D165 item 1a, IN-13 for hosted links): a
   * submission's `delivery` reads `delivered` once it committed, without `deliveries`, and pages
   * get no delivery events. The owner, its agent and hosts keep every delivery state.
   */
  readonly sentOnly?: boolean;
  /**
   * Whether a viewer is the artifact's owner, who sees every respondent and every present viewer
   * whatever the visibility policy (CO-07): on a local home the home's local user (the default),
   * on a hosted home the account that owns it.
   */
  readonly isOwner?: (viewer: { readonly kind: string; readonly ref: string }) => boolean;
  /**
   * A hosted home's bounds on viewers' drafts (MT-08): what one artifact's drafts hold together,
   * and draft change events that name a value's digest, never the value. None locally.
   */
  readonly drafts?: { readonly maxBytesPerArtifact?: number; readonly eventValues?: "digest" };
  /** A hosted home's bounds on one artifact's comments (MT-08). None locally. */
  readonly review?: ReviewBounds;
  /**
   * Where a crop's file is, for results (WP-20): the home's absolute path, so an agent reads it;
   * `blobs/<sha256>.png` relative to the home without one.
   */
  readonly crops?: CropPaths;
}

/** The delivery events only the owner, its agent and hosts see on a hosted home (D165 item 1a). */
const DELIVERY_EVENTS = new Set([
  "submission.retrying",
  "submission.delivered",
  "submission.rejected",
  "submission.undeliverable",
]);

/** Who a comment's crop shows the page as (finding 2). */
export type CropViewer =
  | { readonly owner: true }
  | { readonly owner: false; readonly name?: string };

/** A browser session as the interaction core sees it: who it acts as. */
export interface PageIdentity {
  readonly artifactId: string;
  readonly viewerId: string;
  /** The link the page's session came from: a page names only views its own link opened. */
  readonly tokenId?: string;
  /** The link's scopes (D97): a page writes a review set's choice only with `review`. */
  readonly scopes?: readonly CapabilityScope[];
}

/** The interaction core of one instance. */
export interface Interaction {
  /** Starts delivering submissions and events. */
  start(): void;
  /** Stops delivering; pending deliveries stay in the outbox. */
  stop(): void;

  /**
   * Pauses or resumes an artifact as its owner or its server's operator (D165 item 14, RM-09);
   * the owner resuming an operator's pause is `MOSTRA_REMOTE_PAUSED_BY_OPERATOR`.
   */
  pause(
    artifactId: string,
    change: { readonly paused: boolean; readonly by: PausedBy; readonly reason?: string },
  ): { readonly paused: boolean; readonly by?: PausedBy };
  /** The artifact's pause, or `undefined` when it isn't paused. */
  pauseOf(artifactId: string): Pause | undefined;

  /** The viewer a capability token's sessions act as (D104): its own, or the home's local user. */
  viewerOf(tokenViewerId: string | undefined): string;
  /** A viewer by ID (D104). */
  viewer(viewerId: string): Viewer;
  /** The viewer for `view/url`'s `viewer`, inside the caller's transaction. */
  viewerForSpec(db: LedgerDb, spec: ViewerSpec): string;
  /** The viewer a host's identity port named (D143 item 2), in a transaction of its own. */
  viewerForHost(spec: ViewerSpec): string;
  /** A tailnet person by login (D158 item 2), in a transaction of its own. */
  viewerForTailnet(spec: ViewerSpec): string;
  /** A link's own viewer, for a tunnel visitor nobody named (D158 item 2). */
  viewerForLink(tokenId: string, name: string): string;
  /** A signed-in account on a hosted link (D165 item 8), named as its provider verified it. */
  viewerForAccount(accountId: string, name?: string): string;
  /** An anonymous viewer on a hosted link, by the route's derived browser key (D165 item 8). */
  viewerForAnonymous(key: string): string;
  /** Sets an anonymous viewer's self-chosen name, unverified; `false` for any other viewer. */
  nameAnonymous(viewerId: string, name: string | null): boolean;
  /** Records a frame load of a version (D104), with the controls in force (D108); returns its ID. */
  openView(input: {
    readonly artifactId: string;
    readonly versionId: string;
    readonly viewerId: string;
    readonly tokenId?: string;
    readonly controls?: ControlsPolicy;
  }): string;
  /** The channels and controls a page's view was opened with (D108). */
  viewControls(page: PageIdentity, viewId: string): ControlsPolicy;

  /** A viewer's mutation of their draft or the artifact's state, from a page (IN-01, LL-01). */
  mutate(
    page: PageIdentity,
    input: {
      readonly viewId: string;
      readonly scope: FieldScope;
      readonly mutationId: string;
      readonly baseRevision: number;
      readonly ops: readonly FieldOp[];
    },
  ): MutationResult;
  /**
   * Stores a submission its hosted home delivered to this owner instance, with its local
   * deliveries, in one transaction (D165 item 1), and answers as a host answers a delivery.
   */
  importSubmission(envelope: SubmissionEnvelope, source: ImportSource): SubmissionsDeliverResult;
  /**
   * A submission as its delivery to `owner` carries it, with its snapshot (a hosted home's
   * `hosted/submission`, FAILURE_MODEL §11.2); `undefined` when `owner` has no delivery of it.
   */
  envelopeFor(submissionId: string, owner: string): SubmissionEnvelope | undefined;
  /** A submission's full Results (§8), built from the immutable submission alone. */
  resultsOf(submissionId: string): Results | undefined;
  /**
   * Whether a page's submit would be judged afresh: not a repeat of a recorded one, not refused by
   * its view or a pause. Only such a submit is admitted by a hosted home's rates and limits.
   */
  wouldRecord(
    page: PageIdentity,
    input: { readonly viewId: string; readonly expectedRevision: number },
  ): boolean;
  /** A viewer's submit (IN-05); `SubmitConflict` under a closed `once`. */
  submit(
    page: PageIdentity,
    input: {
      readonly viewId: string;
      readonly expectedRevision: number;
      readonly channel: SubmitChannel;
    },
  ): SubmissionSummary & { readonly duplicate?: true };
  /**
   * The shell's trusted Choose (D65, D113): writes `review.<set>.choice` in the viewer's draft
   * through the `shell` channel, keeping the candidate's label.
   */
  choose(
    page: PageIdentity,
    input: {
      readonly viewId: string;
      readonly mutationId: string;
      readonly baseRevision: number;
      readonly reviewSetId: string;
      readonly candidateId: string;
      readonly label?: string;
    },
  ): MutationResult;
  /** The viewer's draft fields a version doesn't cover (D42, D109). */
  carryOver(
    page: PageIdentity,
    version: { readonly id: string; readonly number: number },
  ): CarryOver;

  // ── Review (WP-20) ─────────────────────────────────────────────────────────────────────────
  /**
   * The comment threads a page may see (D183 item 1), the people it may mention (CO-06), and
   * whether it may write: a link with the `review` scope, on a draft no submission closed.
   */
  reviewThreads(page: PageIdentity, viewId: string): ReviewThreads;
  /** Starts a thread with its first comment; its crop is captured after it commits (RV-02). */
  createThread(page: PageIdentity, request: ReviewThreadRequest): ReviewThread;
  /** Replies to a thread the page may see. */
  replyThread(page: PageIdentity, threadId: string, request: ReviewReplyRequest): ReviewThread;
  /** Resolves or reopens a thread the page may see. */
  setThreadStatus(page: PageIdentity, threadId: string, request: ReviewStatusRequest): ReviewThread;
  /** A thread's captured crop, when the page may see the thread and it has one. */
  threadCrop(page: PageIdentity, threadId: string): { readonly blob: string } | undefined;
  /** The threads whose crops are still to be captured, oldest first. */
  pendingCrops(which?: PendingCropsQuery): readonly CropJob[];
  /** The pending crops of the threads a viewer's submission would carry. */
  pendingCropsOf(artifactId: string, viewerId: string): readonly string[];
  /** Records a thread's crop or why it couldn't be captured, once (RV-02). */
  setCrop(threadId: string, outcome: CropOutcome): void;
  /** Hears every thread made, replied to, resolved, reopened or cropped, after the commit. */
  onThread(listener: (job: CropJob, change: ThreadChange) => void): () => void;
  /** Every thread of an artifact as results carry them, for `review export` (RV-05). */
  artifactComments(artifactId: string, crops: CropPaths): ResultComment[];
  /**
   * A viewer's answers now, as values: their draft's fields and the artifact state, which a
   * comment's crop shows the page with (ARCHITECTURE §8).
   */
  viewerAnswers(
    artifactId: string,
    viewerId: string,
  ): {
    readonly draft: Record<string, unknown>;
    readonly state: Record<string, unknown>;
    /**
     * Who a crop shows the page as (WP-20's review, finding 2): the artifact's owner, or another
     * viewer by display name, never the owner for anyone else.
     */
    readonly viewer: CropViewer;
  };
  /** Every viewer's choices of the artifact's review sets now, for `review export` (RV-05). */
  artifactChoices(artifactId: string): {
    readonly reviewSetId: string;
    readonly candidateId: string;
    readonly label?: string;
    readonly viewer: Viewer;
  }[];
  /** Whether the viewer follows the artifact's new versions (D63). */
  following(page: PageIdentity): boolean;
  /** Sets the viewer's "Always follow this artifact" (D63, LL-03). */
  setFollowing(page: PageIdentity, follow: boolean): void;
  /** A viewer's signal (IN-09); returns its cursor. */
  signal(
    page: PageIdentity,
    input: { readonly viewId: string; readonly name: string; readonly payload?: unknown },
  ): string;
  /** Checks that a view belongs to this page's artifact and viewer (D104). */
  checkView(page: PageIdentity, viewId: string): void;
  /** Where a page stands: its viewer, draft, the artifact state and the newest cursor. */
  pageSnapshot(page: PageIdentity): StreamSnapshot;
  /** The events a page may see after a cursor (D104): never another viewer's draft or signals. */
  pageEvents(
    page: PageIdentity,
    after: number,
    limit: number,
  ): { readonly events: EventRecord[]; readonly cursor: string };
  /** Calls `listener` after every commit; returns the unsubscribe function. */
  onCommit(listener: () => void): () => void;

  /** The host protocol methods: `state/*`, `results/get`, `wait`, `events/*`. */
  methods(): MethodHandler[];
  /** A connection initialized: hosts with ports get their deliveries. */
  connected(session: Session): void;
  /** A connection closed: its subscriptions end. */
  disconnected(session: Session): void;
  /** The outbox per host, for `instance/status`. */
  deliveries(): DeliveryCounts[];

  // ── Actions (WP-08) ──────────────────────────────────────────────────────────────────────
  /** The version a page's view shows: plain calls and runs run there (D104). */
  viewVersion(page: PageIdentity, viewId: string): string;
  /**
   * Records an action run before any worker starts it, or joins the one its key or client key
   * names (AC-03); `started` tells the caller to run it.
   */
  startRun(
    page: PageIdentity,
    input: {
      readonly viewId: string;
      readonly fnId: string;
      readonly args: Batches;
      readonly key?: string;
      readonly clientKey: string;
    },
  ): { readonly state: RunState; readonly row: RunRow; readonly started: boolean };
  /** Runs a page asks for by ID, or by function and key (re-attach, AC-02). */
  runsFor(
    page: PageIdentity,
    input: {
      readonly viewId: string;
      readonly runIds?: readonly string[];
      readonly keyed?: readonly { readonly fnId: string; readonly key: string }[];
      readonly held?: readonly {
        readonly runId: string;
        readonly log: number;
        readonly batches: number;
      }[];
    },
  ): RunState[];
  /** One run of the page's artifact, for a cancel; `MOSTRA_ACTION_RUN_NOT_FOUND` otherwise. */
  runFor(page: PageIdentity, viewId: string, runId: string): RunRow;
  /** A run its worker has. */
  runRunning(runId: string): void;
  /** A run's new log lines, batches and progress. */
  runOutput(runId: string, output: RunOutput): RunFlush | undefined;
  /** Ends a run with its event. */
  endRun(runId: string, end: RunEnd): RunState | undefined;
  /** The runs not yet ended, optionally of one version. */
  openRuns(versionId?: string): RunRow[];
  /** A run's state now. */
  runState(runId: string): RunState | undefined;
  /** A run's row, for the actions module (a relayed run, D165 item 4). */
  runRow(runId: string): RunRow | undefined;
  /** `signal()` from server code: `signal.raised`, source `action`, the run as cause (AC-05). */
  serverSignal(
    artifactId: string,
    input: {
      readonly name: string;
      readonly payload?: unknown;
      readonly runId?: string;
      readonly viewerId?: string;
    },
  ): string;
  /** `emit()` from server code: a `host.<name>` event (AC-05). */
  serverEmit(
    artifactId: string,
    input: {
      readonly type: string;
      readonly payload?: unknown;
      readonly runId?: string;
      readonly viewerId?: string;
    },
  ): string;
  /** The artifact state, for `state.get` in server code. */
  serverState(
    artifactId: string,
    ids?: readonly string[],
  ): { revision: string; fields: Record<string, FieldState> };
  /** A state write from server code, as the agent (D63). */
  serverPatch(
    artifactId: string,
    input: {
      readonly ops: readonly FieldOp[];
      readonly mutationId?: string;
      readonly baseRevision?: string;
      readonly runId?: string;
    },
  ): MutationResult;
  /** The artifacts a host subscription names, whose live producers it keeps running. */
  subscribedArtifacts(): Set<string>;
  /** Appends `worker.crashed` (DATA_MODEL §4, RT-04): the version, the cause, the backoff. */
  workerCrashed(crash: {
    readonly artifactId: string;
    readonly versionId: string;
    readonly cause: string;
    readonly kind: string;
    readonly backoffMs: number;
    readonly parked: boolean;
  }): string;
  /** Hears every `version.published` once it commits, by artifact; returns the stop. */
  onPublished(listener: (artifactId: string, versionId: string) => void): () => void;
  /**
   * Hears every submission once it commits, with its Results (INTERFACES §8): how a `mostra dev`
   * session reports what its preview's submits would deliver (D140 item 12). Returns the stop.
   */
  onSubmission(listener: (results: Results) => void): () => void;
  /**
   * Hears, once a submission commits, which of its artifact's tallied fields it counted (D165
   * item 12), so their viewers are sent the new counts. Returns the stop.
   */
  onTallied(listener: (artifactId: string, fields: readonly string[]) => void): () => void;
  /** How many host subscriptions are open. */
  subscriptionCount(): number;

  // ── Teams (WP-31, D168) ──────────────────────────────────────────────────────────────────────
  /**
   * Adds expected respondents inside the caller's transaction (CO-01); `link` gives each one's
   * personal link's token in the same transaction. Settles the roster.
   */
  addRespondents(
    db: LedgerDb,
    input: {
      readonly artifactId: string;
      readonly respondents: readonly RespondentSpec[];
      readonly actor: Actor;
      readonly link: (viewerId: string, current: string | undefined) => string;
    },
  ): { readonly tokens: readonly { readonly ref: string; readonly tokenId: string }[] };
  /** Removes expected respondents inside the caller's transaction; settles the roster. */
  removeRespondents(
    db: LedgerDb,
    input: { readonly artifactId: string; readonly refs: readonly string[]; readonly actor: Actor },
  ): { readonly removed: readonly string[] };
  /** The whole roster (CO-03); `live` says whether a personal link's token still works. */
  roster(artifactId: string, live?: (tokenId: string) => boolean): Roster;
  /** The roster as a page may see it (CO-07). */
  rosterForPage(page: PageIdentity): RosterForPage;
  /** The roster as each of an artifact's pages may see it, from one read (in their order). */
  rostersForPages(artifactId: string, viewerIds: readonly string[]): RosterForPage[];
  /** What viewers of an artifact see of each other (CO-07). */
  visibility(artifactId: string): TeamVisibility;
  /** Whether a page's viewer is the artifact's owner, who sees everyone (CO-07). */
  isOwner(viewerId: string): boolean;
  /** A viewer as a page sees them: their key on this artifact, name and kind (D168). */
  peer(artifactId: string, viewerId: string): { readonly key: string } & RosterViewer;
  /**
   * Hears an artifact whose respondents' status may have changed (a view opened, a draft written,
   * a submission, a roster change), after the commit; returns the stop.
   */
  onTeam(listener: (artifactId: string) => void): () => void;
}

function runNotFound(runId: string): RpcError {
  return new RpcError(
    createDiagnostic("MOSTRA_ACTION_RUN_NOT_FOUND", {
      message: `This artifact has no action run ${String(runId).slice(0, 64)}.`,
    }),
  );
}

/** The number of a version. */
function versionNumber(db: LedgerDb, versionId: string): number {
  const row = db.get<{ number: number }>("SELECT number FROM version WHERE id = ?", versionId);
  if (!row) throw new Error(`No version ${versionId}.`);
  return row.number;
}

/**
 * Whether a page may see an event (D104, D130): never another viewer's draft, signal or view;
 * server code's signals only by the viewer whose call raised them; `host.*` events never (they
 * are for hosts, AC-05); an action's run events only through a link that may see its run.
 * `run` looks a run up by its ID.
 */
function visibleTo(
  event: EventRecord,
  page: PageIdentity,
  run: (runId: string) => RunRow | undefined,
): boolean {
  const viewerId = page.viewerId;
  // The roster's events name refs and emails: pages read the roster through its own route,
  // under the visibility policy (CO-07, D168).
  if (ROSTER_EVENTS.has(event.type)) return false;
  if (event.type.startsWith("draft.")) return event.payload["viewerId"] === viewerId;
  if (event.type.startsWith("host.")) return false;
  if (event.type.startsWith("action.")) {
    const row = run(String(event.payload["runId"] ?? ""));
    return row !== undefined && runVisible(row, page);
  }
  if (event.type === "signal.raised" && event.payload["source"] === "action") {
    return event.payload["viewerId"] === viewerId;
  }
  if (event.type === "signal.raised" || event.type.startsWith("view.")) {
    return event.actor.kind !== "viewer" || event.actor.id === viewerId;
  }
  return true;
}

/**
 * Another viewer as a page sees them: kind, display name and their key on this artifact, never
 * their viewer or view IDs (D104; Claude review finding 12). The name stays, so a conflict can say
 * who changed a field, and the key lets a page tell two people of one name apart and match the
 * writer of a shared field to a respondent or a present viewer (D168, CO-05).
 */
function actorForPage(actor: Actor, viewerId: string, artifactId: string): Actor {
  if (actor.kind !== "viewer" || actor.id === undefined) return actor;
  const key = peerKey(artifactId, actor.id);
  if (actor.id === viewerId) return { ...actor, key };
  return { kind: "viewer", ...(actor.name !== undefined ? { name: actor.name } : {}), key };
}

/**
 * How a page sees an event of a submission (CO-07, D168): its own as it is; another viewer's
 * under `once` for the whole artifact as it is, since it closes every draft; otherwise only its
 * `submission.created`, and only as the visibility allows: none under `private`, without a name
 * or key under `counts`, named under `names`. Another viewer's deliveries tell a page nothing it
 * needs, so they never reach it there.
 */
function submissionShown(
  event: EventRecord,
  viewerId: string,
  standing: SubmissionStanding,
  submitterOf: (submissionId: string) => string | undefined,
): "as-is" | "hidden" | "anonymous" {
  const submitter =
    event.type === "submission.created"
      ? String(event.payload["viewerId"] ?? "")
      : submitterOf(String(event.payload["submissionId"] ?? ""));
  if (submitter === viewerId || standing.closesAll) return "as-is";
  if (event.type !== "submission.created" || standing.visibility === "private") return "hidden";
  return standing.visibility === "counts" ? "anonymous" : "as-is";
}

/**
 * A draft's change event as its own page reads it (MT-08, D189 item 11). A hosted home keeps each
 * changed field's digest in the event, never its value, so rewriting one field doesn't grow its
 * ledger by the value each time; every page (and every version's runtime, whatever its revision)
 * reads values in these events, so the page gets each field's value as the draft holds it now. A
 * value newer than the event's revision is the state the page converges to anyway; a field since
 * removed reads as removed, and a sensitive one as sensitive, as in any draft event.
 */
function withDraftValues(db: LedgerDb, event: EventRecord, viewerId: string): EventRecord {
  if (event.type !== "draft.changed") return event;
  const changes = event.payload["changes"] as readonly Record<string, unknown>[] | undefined;
  if (!changes?.some((change) => change["digest"] !== undefined)) return event;
  const document = db.get<{ id: number }>(
    "SELECT id FROM document WHERE artifact_id = ? AND scope = 'viewer' AND viewer_id = ?",
    event.artifactId ?? "",
    viewerId,
  );
  const now = (id: string): Record<string, unknown> => {
    const row =
      document === undefined
        ? undefined
        : db.get<{ value_json: string; deleted: number; sensitive: number }>(
            "SELECT value_json, deleted, sensitive FROM field WHERE document_id = ? AND field_id = ?",
            document.id,
            id,
          );
    if (row === undefined || row.deleted === 1) return { id, deleted: true };
    if (row.sensitive === 1) return { id, sensitive: true };
    return { id, value: JSON.parse(row.value_json) as unknown };
  };
  return {
    ...event,
    payload: {
      ...event.payload,
      changes: changes.map((change) =>
        change["digest"] === undefined ? change : now(String(change["id"])),
      ),
    },
  };
}

/** An event as a page sees it: other viewers' identities left out. */
function eventForPage(event: EventRecord, viewerId: string): EventRecord {
  // A worker's crash shows a page only what the shell's notice needs: never the server code's
  // own output, which its cause quotes (Opus review 4).
  if (event.type === "worker.crashed") {
    const { cause: _cause, ...payload } = event.payload as Record<string, unknown>;
    return { ...event, payload };
  }
  if (event.type.startsWith("action.") || event.type === "signal.raised") {
    // A run's or a signal's own viewer: a page sees only its own runs' viewer, so leave it out.
    const { viewerId: _viewer, ...payload } = event.payload as Record<string, unknown>;
    if (event.actor.kind !== "viewer") return { ...event, payload };
  }
  const own = event.actor.kind !== "viewer" || event.actor.id === viewerId;
  if (own) {
    return event.actor.kind === "viewer"
      ? { ...event, actor: actorForPage(event.actor, viewerId, event.artifactId ?? "") }
      : event;
  }
  const { viewerId: _viewer, viewId: _view, ...payload } = event.payload as Record<string, unknown>;
  const causation = event.causation
    ? Object.fromEntries(Object.entries(event.causation).filter(([key]) => key !== "viewId"))
    : undefined;
  return {
    ...event,
    actor: actorForPage(event.actor, viewerId, event.artifactId ?? ""),
    ...(causation ? { causation } : {}),
    payload,
  };
}

/** Fields as a page sees them: who last wrote each, without another viewer's ID. */
function fieldsForPage(
  fields: Record<string, FieldState>,
  viewerId: string,
  artifactId: string,
): Record<string, FieldState> {
  return Object.fromEntries(
    Object.entries(fields).map(([id, field]) => [
      id,
      field.updatedBy
        ? { ...field, updatedBy: actorForPage(field.updatedBy, viewerId, artifactId) }
        : field,
    ]),
  );
}

/**
 * Whether a page may see a run (D97 item 4, D104, D130): only through a link that may run its
 * function, and then a keyed run belongs to the artifact, since its key makes it one invocation
 * for everyone who may run it, while a run without a key is its viewer's own.
 */
function runVisible(row: RunRow, page: PageIdentity): boolean {
  if (!scopeAllows(page.scopes ?? [], `action:${row.action}` as CapabilityScope)) return false;
  return row.key !== null || row.viewer_id === page.viewerId;
}

/** Creates the interaction core. */

export function createInteraction(options: InteractionOptions): Interaction {
  /** A submission as a page gets it: on a hosted home, sent and nothing about its delivery. */
  const forPage = (summary: SubmissionSummary): SubmissionSummary => {
    if (!options.sentOnly) return summary;
    const { deliveries: _deliveries, ...sent } = summary;
    return { ...sent, delivery: "delivered" };
  };
  /** Runs a page's write, giving a conflict's submission as the page gets it. */
  const asPage = <T>(write: () => T): T => {
    try {
      return write();
    } catch (error) {
      if (options.sentOnly && error instanceof SubmitConflict) {
        throw new SubmitConflict(error.diagnostic.message, forPage(error.submission));
      }
      throw error;
    }
  };
  const tallyListeners = new Set<(artifactId: string, fields: readonly string[]) => void>();
  const teamListeners = new Set<(artifactId: string) => void>();
  /** Tells the team routes an artifact's respondents' status may have changed (D168). */
  const touched = (artifactId: string): void => {
    for (const listener of teamListeners) {
      try {
        listener(artifactId);
      } catch (error) {
        log.error("interaction.team_listener_failed", { error });
      }
    }
  };
  const { ledger, log, hosts } = options;
  const cropPaths: CropPaths = options.crops ?? relativeCrop;
  const outbox = new Outbox({
    ledger,
    log,
    hosts,
    expected: options.expectedHosts,
    faults: options.faults,
    ...(options.portTimeoutMs !== undefined ? { portTimeoutMs: options.portTimeoutMs } : {}),
    ...(options.deliverSnapshots ? { snapshots: true } : {}),
    crops: cropPaths,
  });
  const subscriptions = new Subscriptions({
    ledger,
    log,
    notify: (session, method, params) => hosts.notify(session, method, params),
    drained: (session) => hosts.drained(session),
  });

  const pageActor = (page: PageIdentity): Actor => {
    const record = ledger.read((db) => viewer(db, page.viewerId));
    return {
      kind: "viewer",
      id: page.viewerId,
      ...(record.name !== undefined ? { name: record.name } : {}),
    };
  };

  const documentSnapshot = (db: LedgerDb, artifactId: string, viewerId: string | null) => {
    const document = documentFor(db, artifactId, viewerId);
    return {
      revision: String(document?.revision ?? 0),
      epoch: document?.epoch ?? 1,
      fields: liveFields(db, document?.id),
    };
  };

  const clientActor = (session: Session, as: "agent" | "host" = "agent"): Actor => ({
    kind: as,
    ...(session.client ? { id: session.client.name } : {}),
  });

  /** Whether a viewer is the artifact's owner (CO-07): the local user, or a hosted home's account. */
  /** A hosted home's bounds on a viewer's draft writes (MT-08), spread into each mutation. */
  const draftBounds = {
    ...(options.drafts?.maxBytesPerArtifact !== undefined
      ? { draftBytesMax: options.drafts.maxBytesPerArtifact }
      : {}),
    ...(options.drafts?.eventValues === "digest" ? { draftEventValues: "digest" as const } : {}),
  };

  const ownerOf = (db: LedgerDb, viewerId: string): boolean => {
    const row = db.get<{ kind: string; external_ref: string }>(
      "SELECT kind, external_ref FROM viewer WHERE id = ?",
      viewerId,
    );
    if (!row) return false;
    return options.isOwner
      ? options.isOwner({ kind: row.kind, ref: row.external_ref })
      : row.kind === "local";
  };

  /** A page as the review layer sees it: with whether its viewer owns the artifact. */
  const reviewPageOf = (db: LedgerDb, page: PageIdentity): ReviewPage => ({
    artifactId: page.artifactId,
    viewerId: page.viewerId,
    ...(page.tokenId !== undefined ? { tokenId: page.tokenId } : {}),
    owner: ownerOf(db, page.viewerId),
  });
  /** A page writes review threads only through a link with the `review` scope (D97). */
  const assertReviewScope = (page: PageIdentity): void => {
    if (page.scopes !== undefined && !scopeAllows(page.scopes, "review")) {
      throw new RpcError(
        createDiagnostic("MOSTRA_HYGIENE_SCOPE_DENIED", {
          message: "This link can view the artifact, but not comment on it.",
        }),
      );
    }
  };
  const threadListeners = new Set<(job: CropJob, change: ThreadChange) => void>();
  /** After a thread's commit: its listeners (the capture service) and the `reviews` mirror. */
  const threadChanged = (row: ThreadRow, change: ThreadChange): void => {
    const job = cropJob(row);
    for (const listener of threadListeners) {
      try {
        listener(job, change);
      } catch (error) {
        log.error("interaction.thread_listener_failed", { error });
      }
    }
    outbox.mirrorReview(`thread ${row.id}`, () =>
      ledger.read((db) => threadEnvelope(db, row.id, cropPaths)),
    );
  };
  /** Mirrors a viewer's choices of an artifact's review sets to the `reviews` port (HO-11). */
  const choicesChanged = (artifactId: string, viewerId: string, ids: readonly string[]): void => {
    for (const id of ids) {
      const match = CHOICE.exec(id);
      if (!match) continue;
      const reviewSetId = match[1] as string;
      outbox.mirrorReview(`choice ${artifactId} ${viewerId} ${reviewSetId}`, () =>
        ledger.read((db) => {
          const draft = documentFor(db, artifactId, viewerId);
          const field = draft ? liveFields(db, draft.id)[id] : undefined;
          return {
            kind: "choice" as const,
            artifactId,
            viewerId,
            reviewSetId,
            ...(typeof field?.value === "string" ? { candidateId: field.value } : {}),
            ...(field?.label !== undefined ? { label: field.label } : {}),
          };
        }),
      );
    }
  };

  return {
    start() {
      outbox.start();
      subscriptions.start();
    },
    stop() {
      outbox.stop();
      subscriptions.stop();
    },

    viewerOf(tokenViewerId) {
      if (tokenViewerId !== undefined) return tokenViewerId;
      const existing = ledger.read((db) =>
        db.get<{ id: string }>(
          "SELECT id FROM viewer WHERE kind = 'local' AND external_ref = 'local'",
        ),
      );
      return existing?.id ?? ledger.write((db) => localViewerId(db));
    },
    viewer: (viewerId) => ledger.read((db) => viewer(db, viewerId)),
    viewerForSpec,
    viewerForHost: (spec) => ledger.write((db) => viewerForHost(db, spec)),
    viewerForTailnet: (spec) => ledger.write((db) => viewerForTailnet(db, spec)),
    viewerForLink: (tokenId, name) => ledger.write((db) => viewerForLink(db, tokenId, name)),
    viewerForAccount: (accountId, name) =>
      ledger.write((db) => viewerForAccount(db, accountId, name)),
    viewerForAnonymous: (key) => ledger.write((db) => viewerForAnonymous(db, key)),
    nameAnonymous: (viewerId, name) => ledger.write((db) => nameAnonymous(db, viewerId, name)),
    pause: (artifactId, change) => ledger.write((db) => setPause(db, artifactId, change)),
    pauseOf: (artifactId) => ledger.read((db) => pauseOf(db, artifactId)),
    openView(input) {
      const viewId = ledger.write((db) => openView(db, input));
      touched(input.artifactId);
      return viewId;
    },
    viewControls(page, viewId) {
      return ledger.read((db) =>
        viewControls(viewFor(db, viewId, page.artifactId, page.viewerId, page.tokenId)),
      );
    },

    mutate(page, input) {
      const actor = pageActor(page);
      const outcome = ledger.write((db) => {
        const view = viewFor(db, input.viewId, page.artifactId, page.viewerId, page.tokenId);
        const mutation = {
          artifactId: page.artifactId,
          scope: input.scope,
          ...(input.scope === "viewer" ? { viewerId: page.viewerId } : {}),
          mutationId: input.mutationId,
          baseRevision: input.baseRevision,
          ops: input.ops,
          actor,
          viewId: input.viewId,
          versionNumber: versionNumber(db, view.version_id),
          ...draftBounds,
        };
        // A committed mutation replays its result even after a submission closed the draft (D106):
        // the retry of a save whose answer was lost must not turn into a failure.
        const replay = replayedMutation(db, mutation);
        if (replay) return { result: replay, changed: false, replayed: true };
        if (input.scope === "viewer") {
          asPage(() => assertDraftOpen(db, page.artifactId, page.viewerId));
          if (input.ops.some((op) => CHOICE.test(op.id))) {
            // A choice needs the `review` scope however it is written, as the trusted Choose
            // does (D97; Claude review finding 7)…
            if (page.scopes !== undefined && !scopeAllows(page.scopes, "review")) {
              throw new RpcError(
                refusal("MOSTRA_HYGIENE_SCOPE_DENIED", "This link doesn't carry the review scope.")
                  .diagnostic,
              );
            }
            // …and a page's own choice is the artifact channel, which the host may not allow (D108).
            assertChannel(view, "artifact");
          }
        }
        return applyMutation(db, mutation);
      });
      const result = {
        ...outcome.result,
        conflicts: outcome.result.conflicts.map((conflict) =>
          conflict.updatedBy
            ? {
                ...conflict,
                updatedBy: actorForPage(conflict.updatedBy, page.viewerId, page.artifactId),
              }
            : conflict,
        ),
      };
      if (outcome.changed && input.scope === "viewer") {
        outbox.mirror(page.artifactId, page.viewerId);
        touched(page.artifactId);
        choicesChanged(
          page.artifactId,
          page.viewerId,
          input.ops.map((op) => op.id),
        );
      }
      return result;
    },
    importSubmission(envelope, source) {
      const owners = options.deliveryOwners?.(envelope.artifactId) ?? outbox.owners();
      let created = false;
      const answer = ledger.write((db) => {
        const held = db.get("SELECT 1 FROM submission WHERE id = ?", envelope.submissionId);
        const result = importSubmission(db, {
          envelope,
          source,
          owners,
          owned: (inner, artifactId) =>
            inner.get(
              "SELECT 1 FROM hosted_artifact WHERE artifact_id = ? AND server = ?",
              artifactId,
              source.server,
            ) !== undefined,
        });
        created =
          held === undefined &&
          db.get("SELECT 1 FROM submission WHERE id = ?", envelope.submissionId) !== undefined;
        // An imported submission settles the roster like a local one, in its own transaction
        // (D168 item 3, Opus review 5): whatever it completes is recorded with it.
        if (created) settleRoster(db, envelope.artifactId, new Date().toISOString());
        return result;
      });
      if (created) touched(envelope.artifactId);
      log.info("interaction.imported", {
        artifactId: envelope.artifactId,
        submissionId: envelope.submissionId,
        accepted: answer.accepted,
      });
      return answer;
    },
    resultsOf(submissionId) {
      return ledger.read((db) => {
        const submission = db.get<SubmissionRow>(
          "SELECT * FROM submission WHERE id = ?",
          submissionId,
        );
        return submission ? buildResults(db, submission, cropPaths) : undefined;
      });
    },
    envelopeFor(submissionId, owner) {
      return ledger.read((db) => {
        const delivery = db.get<{ id: string; attempts: number }>(
          "SELECT id, attempts FROM delivery WHERE submission_id = ? AND port_owner = ?",
          submissionId,
          owner,
        );
        const submission = db.get<SubmissionRow>(
          "SELECT * FROM submission WHERE id = ?",
          submissionId,
        );
        if (!delivery || !submission) return undefined;
        return {
          kind: "submission",
          deliveryId: delivery.id,
          submissionId: submission.id,
          artifactId: submission.artifact_id,
          attempt: Math.max(1, delivery.attempts),
          results: buildResults(db, submission, cropPaths),
          snapshot: submission.snapshot_json,
          cursor: String(submission.position) as Cursor,
        };
      });
    },
    wouldRecord(page, input) {
      return ledger.read((db) =>
        wouldRecord(db, {
          artifactId: page.artifactId,
          viewerId: page.viewerId,
          ...(page.tokenId !== undefined ? { tokenId: page.tokenId } : {}),
          viewId: input.viewId,
          expectedRevision: input.expectedRevision,
        }),
      );
    },

    submit(page, input) {
      const owners = options.deliveryOwners?.(page.artifactId) ?? outbox.owners();
      const outcome = asPage(() =>
        ledger.write((db) => {
          const made = submit(db, {
            artifactId: page.artifactId,
            viewerId: page.viewerId,
            ...(page.tokenId !== undefined ? { tokenId: page.tokenId } : {}),
            viewId: input.viewId,
            expectedRevision: input.expectedRevision,
            channel: input.channel,
            owners,
            covers: options.coverage,
          });
          // A roster completed by this submission says so in the same transaction (CO-02).
          if (made.created) settleRoster(db, page.artifactId, new Date().toISOString());
          return made;
        }),
      );
      if (outcome.created) touched(page.artifactId);
      if (outcome.tallied) {
        for (const listener of tallyListeners) {
          try {
            listener(page.artifactId, outcome.tallied);
          } catch (error) {
            log.error("interaction.tally_listener_failed", { error });
          }
        }
      }
      if (outcome.created) {
        log.info("interaction.submitted", {
          artifactId: page.artifactId,
          submissionId: outcome.submission.id,
          channel: input.channel,
        });
      }
      // Read again after the commit: the outbox's first step runs on commit and may already have
      // marked a delivery waiting, which the answer must not contradict (Claude review finding 8).
      const fresh = ledger.read((db) => {
        const row = db.get<SubmissionRow>(
          "SELECT * FROM submission WHERE id = ?",
          outcome.submission.id,
        );
        return row ? submissionSummary(db, row) : undefined;
      });
      if (!fresh) return forPage(outcome.submission);
      return forPage(outcome.submission.duplicate ? { ...fresh, duplicate: true } : fresh);
    },
    choose(page, input) {
      const actor = pageActor(page);
      const outcome = ledger.write((db) => {
        const view = viewFor(db, input.viewId, page.artifactId, page.viewerId, page.tokenId);
        assertChannel(view, "shell");
        const mutation = {
          artifactId: page.artifactId,
          scope: "viewer" as const,
          viewerId: page.viewerId,
          mutationId: input.mutationId,
          baseRevision: input.baseRevision,
          ops: [
            {
              id: `review.${input.reviewSetId}.choice`,
              value: input.candidateId,
              ...(input.label !== undefined ? { label: input.label } : {}),
            },
          ],
          actor,
          viewId: input.viewId,
          versionNumber: versionNumber(db, view.version_id),
          channel: "shell" as const,
          ...draftBounds,
        };
        const replay = replayedMutation(db, mutation);
        if (replay) return { result: replay, changed: false, replayed: true };
        asPage(() => assertDraftOpen(db, page.artifactId, page.viewerId));
        return applyMutation(db, mutation);
      });
      if (outcome.changed) {
        outbox.mirror(page.artifactId, page.viewerId);
        choicesChanged(page.artifactId, page.viewerId, [`review.${input.reviewSetId}.choice`]);
      }
      return outcome.result;
    },
    carryOver(page, version) {
      const covers = options.coverage(version.id);
      return ledger.read((db) => {
        const draft = documentFor(db, page.artifactId, page.viewerId);
        const rows =
          draft === undefined
            ? []
            : db.all<FieldRow>(
                "SELECT * FROM field WHERE document_id = ? AND deleted = 0 ORDER BY field_id",
                draft.id,
              );
        return { version, orphans: orphansOf(rows.filter((row) => !covers(row.field_id))) };
      });
    },
    reviewThreads(page, viewId) {
      return ledger.read((db) => {
        viewFor(db, viewId, page.artifactId, page.viewerId, page.tokenId);
        const review = reviewPageOf(db, page);
        const self = page.viewerId;
        return {
          threads: threadsForPage(db, review),
          people: [...mentionable(db, review).values()].map((id) =>
            personFor(db, page.artifactId, id, self),
          ),
          writable: reviewWritable(
            db,
            {
              ...review,
              ...(page.scopes ? { scopes: page.scopes } : {}),
            },
            assertDraftOpen,
          ),
        };
      });
    },
    createThread(page, request) {
      assertReviewScope(page);
      const outcome = asPage(() =>
        ledger.write((db) => {
          const review = reviewPageOf(db, page);
          const made = createThread(db, review, request, assertDraftOpen, options.review);
          return { ...made, thread: threadForPage(db, review, made.row) };
        }),
      );
      if (outcome.created) threadChanged(outcome.row, "created");
      return outcome.thread;
    },
    replyThread(page, threadId, request) {
      assertReviewScope(page);
      const outcome = asPage(() =>
        ledger.write((db) => {
          const review = reviewPageOf(db, page);
          const made = reply(db, review, threadId, request, assertDraftOpen, options.review);
          return { ...made, thread: threadForPage(db, review, made.row) };
        }),
      );
      if (outcome.created) threadChanged(outcome.row, "replied");
      return outcome.thread;
    },
    setThreadStatus(page, threadId, request) {
      assertReviewScope(page);
      const outcome = asPage(() =>
        ledger.write((db) => {
          const review = reviewPageOf(db, page);
          const made = setStatus(db, review, threadId, request, assertDraftOpen);
          return { ...made, thread: threadForPage(db, review, made.row) };
        }),
      );
      if (outcome.changed)
        threadChanged(outcome.row, request.status === "resolved" ? "resolved" : "reopened");
      return outcome.thread;
    },
    threadCrop(page, threadId) {
      return ledger.read((db) => {
        const reviewer = reviewPageOf(db, page);
        if (!threadVisible(db, reviewer, threadId)) return undefined;
        const row = threadById(db, threadId);
        // Only its viewer and the owner see a crop of the viewer's answers (finding 2).
        if (row === undefined || !cropShown(reviewer, row)) return undefined;
        return row.crop_state === "captured" && row.crop_blob !== null
          ? { blob: row.crop_blob }
          : undefined;
      });
    },
    pendingCrops(which) {
      return ledger.read((db) => pendingCrops(db, which).map(cropJob));
    },
    pendingCropsOf(artifactId, viewerId) {
      return ledger.read((db) => pendingCropsOf(db, artifactId, viewerId));
    },
    setCrop(threadId, outcome) {
      const row = ledger.write((db) =>
        setCrop(db, threadId, outcome) ? threadById(db, threadId) : undefined,
      );
      if (row) threadChanged(row, "cropped");
    },
    onThread(listener) {
      threadListeners.add(listener);
      return () => threadListeners.delete(listener);
    },
    artifactComments(artifactId, crops) {
      return ledger.read((db) => artifactComments(db, artifactId, crops));
    },
    viewerAnswers(artifactId, viewerId) {
      return ledger.read((db) => {
        const values = (viewer: string | null): Record<string, unknown> =>
          Object.fromEntries(
            Object.entries(liveFields(db, documentFor(db, artifactId, viewer)?.id)).map(
              ([id, field]) => [id, field.value],
            ),
          );
        const record = viewer(db, viewerId);
        return {
          draft: values(viewerId),
          state: values(null),
          viewer: ownerOf(db, viewerId)
            ? { owner: true as const }
            : {
                owner: false as const,
                ...(record.name !== undefined ? { name: record.name } : {}),
              },
        };
      });
    },
    artifactChoices(artifactId) {
      return ledger.read((db) => {
        const choices: ReturnType<Interaction["artifactChoices"]> = [];
        for (const document of db.all<{ id: number; viewer_id: string }>(
          "SELECT id, viewer_id FROM document WHERE artifact_id = ? AND scope = 'viewer' ORDER BY viewer_id",
          artifactId,
        )) {
          const fields = liveFields(db, document.id);
          for (const id of Object.keys(fields).sort()) {
            const match = CHOICE.exec(id);
            const field = fields[id];
            if (!match || typeof field?.value !== "string") continue;
            choices.push({
              reviewSetId: match[1] as string,
              candidateId: field.value,
              ...(field.label !== undefined ? { label: field.label } : {}),
              viewer: viewer(db, document.viewer_id),
            });
          }
        }
        return choices;
      });
    },
    following(page) {
      return ledger.read(
        (db) =>
          db.get(
            "SELECT 1 FROM follow WHERE viewer_id = ? AND artifact_id = ?",
            page.viewerId,
            page.artifactId,
          ) !== undefined,
      );
    },
    setFollowing(page, follow) {
      ledger.write((db) => {
        if (follow) {
          db.run(
            "INSERT OR IGNORE INTO follow (viewer_id, artifact_id, followed_at) VALUES (?, ?, ?)",
            page.viewerId,
            page.artifactId,
            new Date().toISOString(),
          );
        } else {
          db.run(
            "DELETE FROM follow WHERE viewer_id = ? AND artifact_id = ?",
            page.viewerId,
            page.artifactId,
          );
        }
      });
    },
    signal(page, input) {
      const actor = pageActor(page);
      return ledger.write((db) => {
        viewFor(db, input.viewId, page.artifactId, page.viewerId, page.tokenId);
        return raiseSignal(db, {
          artifactId: page.artifactId,
          name: input.name,
          ...(input.payload !== undefined ? { payload: input.payload } : {}),
          source: "artifact",
          actor,
          viewId: input.viewId,
        });
      });
    },
    checkView(page, viewId) {
      ledger.read((db) => viewFor(db, viewId, page.artifactId, page.viewerId, page.tokenId));
    },
    pageSnapshot(page) {
      return ledger.read((db) => {
        const closing = closingSubmission(db, page.artifactId, page.viewerId);
        const latestOwn =
          closing ??
          db.get<SubmissionRow>(
            "SELECT * FROM submission WHERE artifact_id = ? AND viewer_id = ? ORDER BY position DESC LIMIT 1",
            page.artifactId,
            page.viewerId,
          );
        return {
          cursor: String(latestCursor(db)),
          viewer: viewer(db, page.viewerId),
          draft: documentSnapshot(db, page.artifactId, page.viewerId),
          state: (() => {
            const state = documentSnapshot(db, page.artifactId, null);
            return {
              ...state,
              fields: fieldsForPage(state.fields, page.viewerId, page.artifactId),
            };
          })(),
          ...(latestOwn ? { submission: forPage(submissionSummary(db, latestOwn)) } : {}),
          ...(() => {
            // The latest version, so a page that missed its `version.published` learns of it.
            const latest = db.get<{ id: string; number: number }>(
              `SELECT version.id, version.number FROM artifact
                 JOIN version ON version.id = artifact.latest_version_id WHERE artifact.id = ?`,
              page.artifactId,
            );
            return latest ? { latest: { id: latest.id, number: latest.number } } : {};
          })(),
        };
      });
    },
    pageEvents(page, after, limit) {
      // Read in pages until enough visible events or the end, so other viewers' events never
      // stall a page.
      return ledger.read((db) => {
        // A cursor above the head was read from a home since restored to an earlier copy (§18.2):
        // the page starts again from a fresh snapshot, never from an empty tail.
        if (after > latestCursor(db)) {
          throw new RpcError(
            createDiagnostic("MOSTRA_HOST_CURSOR_COMPACTED", {
              message: "The page's cursor is past this home's head; it reads a fresh snapshot.",
            }),
          );
        }
        const events: EventRecord[] = [];
        let cursor = after;
        const runs = new Map<string, RunRow | undefined>();
        const runOf = (runId: string): RunRow | undefined => {
          if (!runs.has(runId)) runs.set(runId, runById(db, page.artifactId, runId));
          return runs.get(runId);
        };
        const standing = submissionStanding(db, page.artifactId, ownerOf(db, page.viewerId));
        const threads = new Map<string, boolean>();
        const submitters = new Map<string, string | undefined>();
        const submitterOf = (submissionId: string): string | undefined => {
          if (!submitters.has(submissionId)) {
            submitters.set(
              submissionId,
              db.get<{ viewer_id: string }>(
                "SELECT viewer_id FROM submission WHERE id = ?",
                submissionId,
              )?.viewer_id,
            );
          }
          return submitters.get(submissionId);
        };
        for (;;) {
          const read = readEvents(db, {
            filter: { artifacts: [page.artifactId] },
            after: cursor,
            limit,
          });
          for (const event of read.events) {
            if (events.length === limit) return { events, cursor: String(cursor) };
            cursor = Number(event.cursor);
            if (options.sentOnly && DELIVERY_EVENTS.has(event.type)) continue;
            if (event.type.startsWith("submission.")) {
              const shown = submissionShown(event, page.viewerId, standing, submitterOf);
              if (shown === "hidden") continue;
              const seen = eventForPage(event, page.viewerId);
              events.push(
                shown === "anonymous" ? { ...seen, actor: { kind: seen.actor.kind } } : seen,
              );
              continue;
            }
            if (event.type.startsWith("review.")) {
              // A mention is for hosts only; a page hears of a thread it may see (D183 item 1).
              if (event.type === "review.mentioned") continue;
              const threadId = String(event.payload["threadId"] ?? "");
              if (!threads.has(threadId)) {
                threads.set(threadId, threadVisible(db, reviewPageOf(db, page), threadId));
              }
              if (!threads.get(threadId)) continue;
              // A failed crop's reason is for hosts (finding 9).
              const { reason: _reason, ...payload } = event.payload as Record<string, unknown>;
              events.push(
                eventForPage(
                  event.type === "review.crop.captured" ? { ...event, payload } : event,
                  page.viewerId,
                ),
              );
              continue;
            }
            if (visibleTo(event, page, runOf)) {
              events.push(withDraftValues(db, eventForPage(event, page.viewerId), page.viewerId));
            }
          }
          cursor = Math.max(cursor, Number(read.cursor));
          if (read.events.length < limit || events.length === limit) {
            return { events, cursor: String(cursor) };
          }
        }
      });
    },
    onCommit: (listener) => ledger.onCommit(listener),

    methods: () => [
      handler(stateGetMethod, (params) => {
        const artifactId = options.artifacts.resolve(params.artifact);
        return ledger.read((db) => {
          const snapshot = documentSnapshot(db, artifactId, null);
          const fields =
            params.ids === undefined
              ? snapshot.fields
              : Object.fromEntries(
                  Object.entries(snapshot.fields).filter(([id]) => params.ids?.includes(id)),
                );
          return { revision: snapshot.revision, fields };
        });
      }),
      handler(statePatchMethod, (params, session) => {
        const artifactId = options.artifacts.resolve(params.artifact);
        return ledger.write(
          (db) =>
            applyMutation(db, {
              artifactId,
              scope: "artifact",
              mutationId: params.mutationId,
              ...(params.baseRevision !== undefined
                ? { baseRevision: Number(params.baseRevision) }
                : {}),
              ops: params.ops,
              actor:
                params.causation !== undefined
                  ? { kind: "agent", id: params.causation.runId }
                  : clientActor(session, params.as),
            }).result,
        );
      }),
      handler(resultsGetMethod, (params) => {
        const artifactId = options.artifacts.resolve(params.artifact);
        return ledger.read((db) => {
          const row = submissionFor(db, artifactId, params.submission);
          const results = buildResults(db, row, cropPaths);
          if (params.format !== "md") return results;
          return {
            submissionId: row.id,
            markdown: resultsMarkdown(results, JSON.parse(row.snapshot_json) as Snapshot),
          };
        });
      }),
      handler(resultsListMethod, (params) => {
        const artifactId = options.artifacts.resolve(params.artifact);
        const after = params.after === undefined ? 0 : Number(params.after);
        const limit = params.limit ?? RESULTS_LIST_MAX;
        return ledger.read((db) => {
          const rows = db.all<SubmissionRow>(
            "SELECT * FROM submission WHERE artifact_id = ? AND position > ? ORDER BY position LIMIT ?",
            artifactId,
            after,
            limit + 1,
          );
          const page = rows.slice(0, limit);
          return {
            results: page.map((row) => {
              const results = buildResults(db, row, cropPaths);
              return params.format === "md"
                ? {
                    submissionId: row.id,
                    markdown: resultsMarkdown(results, JSON.parse(row.snapshot_json) as Snapshot),
                  }
                : results;
            }),
            cursor: String(page.at(-1)?.position ?? after),
            more: rows.length > limit,
          };
        });
      }),
      handler(waitMethod, (params, session) =>
        waitFor({
          ledger,
          artifactId: options.artifacts.resolve(params.artifact),
          until: params.until,
          after: params.after === undefined ? undefined : Number(params.after),
          timeoutMs: params.timeoutMs,
          signal: session.signal,
        }),
      ),
      handler(eventsReadMethod, (params) =>
        ledger.read((db) =>
          readEvents(db, {
            filter: params.filter as EventFilter | undefined,
            after: params.after === undefined ? 0 : Number(params.after),
            limit: params.limit ?? 100,
            ...(params.acceptCompacted ? { acceptCompacted: true } : {}),
          }),
        ),
      ),
      handler(eventsSubscribeMethod, (params, session) => subscriptions.subscribe(session, params)),
      handler(eventsUnsubscribeMethod, (params, session) => {
        subscriptions.unsubscribe(session, params.subscriptionId);
        return {};
      }),
      handler(eventsAckMethod, (params, session) => {
        subscriptions.ack(session, params.subscriptionId, Number(params.cursor));
        return {};
      }),
    ],
    connected(session) {
      if (session.ports.has("submissions") && session.client)
        outbox.registered(session.link?.instanceId ?? session.client.name);
    },
    disconnected(session) {
      subscriptions.closed(session.id);
    },
    deliveries: () => outbox.counts(),

    viewVersion(page, viewId) {
      return ledger.read(
        (db) => viewFor(db, viewId, page.artifactId, page.viewerId, page.tokenId).version_id,
      );
    },
    startRun(page, input) {
      const actor = pageActor(page);
      return ledger.write((db) => {
        const view = viewFor(db, input.viewId, page.artifactId, page.viewerId, page.tokenId);
        const { row, joined } = createOrJoinRun(db, {
          artifactId: page.artifactId,
          versionId: view.version_id,
          viewId: view.id,
          viewerId: page.viewerId,
          fnId: input.fnId,
          args: input.args,
          ...(input.key !== undefined ? { key: input.key } : {}),
          clientKey: input.clientKey,
          actor,
        });
        // A joined run is shown only to a link that may see it (D130): the scope was checked for
        // the function asked, and the run joined is of that function, but say so here too.
        if (joined && !runVisible(row, page)) throw runNotFound(row.id);
        return { row, state: runState(db, row, joined), started: !joined };
      });
    },
    runsFor(page, input) {
      return ledger.read((db) => {
        viewFor(db, input.viewId, page.artifactId, page.viewerId, page.tokenId);
        const rows = new Map<string, RunRow>();
        for (const runId of input.runIds ?? []) {
          const row = runById(db, page.artifactId, runId);
          if (row && runVisible(row, page)) rows.set(row.id, row);
        }
        for (const entry of input.keyed ?? []) {
          const row = runByKey(db, page.artifactId, entry.fnId, entry.key);
          if (row && runVisible(row, page)) rows.set(row.id, row);
        }
        const held = new Map((input.held ?? []).map((entry) => [entry.runId, entry]));
        return [...rows.values()].map((row) => runState(db, row, undefined, held.get(row.id)));
      });
    },
    runFor(page, viewId, runId) {
      return ledger.read((db) => {
        viewFor(db, viewId, page.artifactId, page.viewerId, page.tokenId);
        const row = runById(db, page.artifactId, runId);
        if (!row || !runVisible(row, page)) throw runNotFound(runId);
        return row;
      });
    },
    runRunning(runId) {
      ledger.write((db) => markRunning(db, runId));
    },
    runOutput(runId, output) {
      return ledger.write((db) => appendRunOutput(db, runId, output));
    },
    endRun(runId, end) {
      return ledger.write((db) => {
        const row = finishRun(db, runId, end);
        return row ? runState(db, row) : undefined;
      });
    },
    openRuns(versionId) {
      return ledger.read((db) => openRuns(db, versionId));
    },
    runRow(runId) {
      return ledger.read((db) => db.get<RunRow>("SELECT * FROM action_run WHERE id = ?", runId));
    },
    runState(runId) {
      return ledger.read((db) => {
        const row = db.get<RunRow>("SELECT * FROM action_run WHERE id = ?", runId);
        return row ? runState(db, row) : undefined;
      });
    },
    serverSignal(artifactId, input) {
      return ledger.write((db) =>
        raiseSignal(db, {
          artifactId,
          name: input.name,
          ...(input.payload !== undefined ? { payload: input.payload } : {}),
          source: "action",
          actor: { kind: "agent" },
          // No view: a page never learns another viewer's view from an action's signal (D104).
          // The viewer whose call raised it decides which page may see it.
          ...(input.viewerId !== undefined ? { viewerId: input.viewerId } : {}),
          ...(input.runId !== undefined ? { causation: { runId: input.runId } } : {}),
        }),
      );
    },
    serverEmit(artifactId, input) {
      return ledger.write((db) =>
        appendEvent(db, {
          artifactId,
          type: input.type,
          actor: { kind: "agent" },
          ...(input.runId !== undefined ? { causation: { runId: input.runId } } : {}),
          payload: {
            ...(input.payload === undefined ? {} : { data: input.payload }),
            ...(input.viewerId !== undefined ? { viewerId: input.viewerId } : {}),
          },
        }),
      );
    },
    serverState(artifactId, ids) {
      return ledger.read((db) => {
        const snapshot = documentSnapshot(db, artifactId, null);
        const fields =
          ids === undefined
            ? snapshot.fields
            : Object.fromEntries(
                Object.entries(snapshot.fields).filter(([id]) => ids.includes(id)),
              );
        return { revision: snapshot.revision, fields };
      });
    },
    serverPatch(artifactId, input) {
      return ledger.write(
        (db) =>
          applyMutation(db, {
            artifactId,
            scope: "artifact",
            mutationId: input.mutationId ?? MutationId.create(),
            ...(input.baseRevision !== undefined
              ? { baseRevision: Number(input.baseRevision) }
              : {}),
            ops: input.ops,
            actor: { kind: "agent", ...(input.runId !== undefined ? { id: input.runId } : {}) },
          }).result,
      );
    },
    subscribedArtifacts: () => subscriptions.subscribedArtifacts(),
    workerCrashed(crash) {
      return ledger.write((db) =>
        appendEvent(db, {
          artifactId: crash.artifactId,
          type: "worker.crashed",
          actor: { kind: "mostra" },
          payload: {
            versionId: crash.versionId,
            cause: crash.cause,
            kind: crash.kind,
            backoffMs: crash.backoffMs,
            parked: crash.parked,
          },
        }),
      );
    },
    onSubmission(listener) {
      let position = ledger.read(
        (db) =>
          db.get<{ last: number | null }>("SELECT MAX(position) AS last FROM submission")?.last ??
          0,
      );
      return ledger.onCommit(() => {
        const made = ledger.read((db) =>
          db
            .all<SubmissionRow>(
              "SELECT * FROM submission WHERE position > ? ORDER BY position",
              position,
            )
            .map((row) => ({ position: row.position, results: buildResults(db, row, cropPaths) })),
        );
        for (const { position: at, results } of made) {
          position = at;
          listener(results);
        }
      });
    },
    onPublished(listener) {
      let cursor = ledger.read((db) => latestCursor(db));
      return ledger.onCommit(() => {
        const published = ledger.read((db) =>
          db.all<{ cursor: number; artifact_id: string; payload_json: string }>(
            "SELECT cursor, artifact_id, payload_json FROM event WHERE cursor > ? AND type = 'version.published' ORDER BY cursor",
            cursor,
          ),
        );
        cursor = ledger.read((db) => latestCursor(db));
        for (const row of published) {
          const { versionId } = JSON.parse(row.payload_json) as { versionId: string };
          listener(row.artifact_id, versionId);
        }
      });
    },
    onTallied(listener) {
      tallyListeners.add(listener);
      return () => tallyListeners.delete(listener);
    },
    subscriptionCount: () => subscriptions.size,

    addRespondents(db, input) {
      const added = addRespondents(db, { ...input, now: new Date().toISOString() });
      queueMicrotask(() => touched(input.artifactId));
      return added;
    },
    removeRespondents(db, input) {
      const removed = removeRespondents(db, { ...input, now: new Date().toISOString() });
      queueMicrotask(() => touched(input.artifactId));
      return removed;
    },
    roster: (artifactId, live) => ledger.read((db) => readRoster(db, artifactId, live)),
    rosterForPage(page) {
      return ledger.read((db) =>
        rosterForPage(db, {
          artifactId: page.artifactId,
          viewerId: page.viewerId,
          owner: ownerOf(db, page.viewerId),
          viewerOf: (viewerId) => viewer(db, viewerId),
        }),
      );
    },
    rostersForPages(artifactId, viewerIds) {
      return ledger.read((db) =>
        rosterForPages(db, {
          artifactId,
          pages: viewerIds.map((viewerId) => ({ viewerId, owner: ownerOf(db, viewerId) })),
          viewerOf: (viewerId) => viewer(db, viewerId),
        }),
      );
    },
    visibility: (artifactId) => ledger.read((db) => teamVisibility(db, artifactId)),
    isOwner: (viewerId) => ledger.read((db) => ownerOf(db, viewerId)),
    peer(artifactId, viewerId) {
      const record = ledger.read((db) => viewer(db, viewerId));
      return {
        key: peerKey(artifactId, viewerId),
        id: record.id,
        kind: record.kind,
        ...(record.name !== undefined ? { name: record.name } : {}),
        ...(record.verified !== undefined ? { verified: record.verified } : {}),
      };
    },
    onTeam(listener) {
      teamListeners.add(listener);
      return () => teamListeners.delete(listener);
    },
  };
}
