/**
 * The page's server side (D54, D56; WP-08): plain calls to `"use server"` functions, durable action
 * runs, and live sources, over the store's transport. Runs and sources are tracked per page: one
 * record per run and per source however many hooks show it, fed by the stream's ephemeral
 * messages and read again whenever a message may have been missed (a gap, a reconnect, a renewal),
 * so what a page shows always converges on what the server holds.
 */
import {
  type AnyFunction,
  type Batches,
  type CallLine,
  deserializeAll,
  type EphemeralMessage,
  type Frame,
  isFinalRunStatus,
  type LiveState,
  type LiveUpdate,
  RemoteError,
  type RunDelta,
  type RunProgress,
  type RunState,
  type RunStatus,
  serializeAll,
  ValueReader,
  type WireError,
} from "@mostra/protocol";
import { MostraError, targetUnavailable } from "./errors.ts";
import { NetworkError, type Transport } from "./transport.ts";

/** How often a page renews its interest in the runs and sources it shows (the lease is a minute). */
export const RENEW_MS = 20_000;

/** A read's answer for a ring the page holds: how far the source is, without its ring. */
function withoutRing(state: LiveState): LiveState {
  const { ring: _ring, ...rest } = state;
  return rest;
}

/** How long applying live values may hold the page's event loop before it gives it a turn. */
const TURN_MS = 8;

/** How many times a run's start is retried after the network failed, with the same client key. */
const START_ATTEMPTS = 6;
/** How many runs' early updates a page keeps, and how many updates of each (see `#keepEarly`). */
const EARLY_RUNS = 64;
const EARLY_DELTAS_PER_RUN = 32;

/** The function ID a server reference carries, or `undefined` for any other function. */
export function serverFunctionId(fn: unknown): string | undefined {
  const id = (fn as { mostraServerFunctionId?: unknown } | null | undefined)
    ?.mostraServerFunctionId;
  return typeof id === "string" ? id : undefined;
}

/** A random client key: a run's request idempotency (a retried POST joins its own run). */
function clientKey(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The error a failed or cancelled run, or call, rejects with. */
function failure(error: WireError | undefined, fallback: string): MostraError {
  return new MostraError(error?.code ?? fallback, error?.message ?? "The action failed.");
}

/** What a page knows of one run. */
export interface RunView {
  readonly runId: string;
  readonly fnId: string;
  readonly key?: string;
  readonly status: RunStatus;
  readonly reason?: string;
  readonly progress?: RunProgress;
  readonly log: readonly string[];
  readonly error?: WireError;
  readonly finishedAt?: string;
  /** The result, once it succeeded (an async iterable result: the iterable). */
  readonly data?: unknown;
  /** Items an async iterable result yielded so far. */
  readonly partial: readonly unknown[];
}

interface TrackedRun {
  view: RunView;
  batches: Frame[][];
  reader: ValueReader;
  rootDecoded: boolean;
  settled: Promise<unknown>;
  resolve(value: unknown): void;
  reject(error: unknown): void;
}

/** What a page knows of one live source. */
export interface LiveView {
  readonly key: string;
  readonly loading: boolean;
  readonly data?: unknown;
  readonly revision?: string;
  readonly at?: string;
  readonly error?: WireError;
  /** A hosted page's source whose producer can't refresh it while its owner is offline. */
  readonly ownerOffline?: boolean;
  /** An export's value, as it was when the page was exported (D185 item 8): it never changes. */
  readonly frozen?: boolean;
  /** Append mode: the values kept, oldest first, at most the largest window asked for. */
  readonly ring: readonly unknown[];
}

/**
 * Append mode's values and their revisions, oldest first (AC-08): a value is appended in constant
 * time, however many are kept, and the array a page reads is made at most once per change it sees
 * (`snapshot()`), so a source sending a burst of values, or hundreds a second, costs the page one
 * copy a frame rather than one per value.
 */
export class LiveRing {
  #values: unknown[] = [];
  #revisions: number[] = [];
  #start = 0;
  #snapshot: readonly unknown[] | undefined = [];

  /** How many values are kept. */
  get length(): number {
    return this.#values.length - this.#start;
  }

  /** The revisions kept, oldest first. */
  revisions(): readonly number[] {
    return this.#revisions.slice(this.#start);
  }

  /** Appends one value, keeping at most `window` (every value when `undefined`). */
  push(value: unknown, revision: number, window: number | undefined): void {
    this.#values.push(value);
    this.#revisions.push(revision);
    this.#trim(window);
    this.#snapshot = undefined;
  }

  /** Replaces what is kept (a read of the source's ring), keeping at most `window`. */
  replace(
    values: readonly unknown[],
    revisions: readonly number[],
    window: number | undefined,
  ): void {
    this.#values = [...values];
    this.#revisions = [...revisions];
    this.#start = 0;
    this.#trim(window);
    this.#snapshot = undefined;
  }

  /** The values kept, oldest first: the same array until the next change. */
  snapshot(): readonly unknown[] {
    this.#snapshot ??= this.#values.slice(this.#start);
    return this.#snapshot;
  }

  #trim(window: number | undefined): void {
    if (window === undefined) return;
    if (this.length > window) this.#start = this.#values.length - window;
    // The dropped values are let go once they are as many as those kept: amortized constant time.
    if (this.#start > 0 && this.#start >= this.#values.length - this.#start) {
      this.#values = this.#values.slice(this.#start);
      this.#revisions = this.#revisions.slice(this.#start);
      this.#start = 0;
    }
  }
}

interface TrackedLive {
  view: LiveView;
  watchers: Map<number, number | undefined>;
  /** Revision numbers decoded or decoding, so an older value never replaces a newer one. */
  newest: number;
  /** Append mode's values; `view.ring` is its snapshot, taken when the page reads the view. */
  ring: LiveRing;
  /**
   * Every read and update of this source applies in the order it arrived, one at a time: values
   * decode asynchronously, and two in flight must never land out of order.
   */
  applying: Promise<void>;
  /** The newest value in latest mode still waiting its turn; a newer one replaces it. */
  pending?: LiveUpdate;
  /**
   * Append mode: the window the page last read the source's ring at, while it has held every
   * value since (no gap, no reconnect). A renewal then reads only the latest value, not the ring
   * again: a 10,000-point ring read every 20 s is 10,000 values to decode each time, which a slow
   * device can't keep up with (AC-08). `undefined` until the ring is read, and after a gap.
   */
  held?: number;
  /** The window the page's latest read of the ring asked for. */
  asked?: number;
  /** The newest revision the page's stream brought, as it arrived, before it applies. */
  received: number;
  /**
   * A revision a read answered without its ring that the stream hadn't brought yet: on its way,
   * or lost. Still missing at the next renewal, the ring is read again.
   */
  expected?: number;
}

/** Options for {@link ServerClient}. */
export interface ServerClientOptions {
  readonly transport?: Transport;
  /**
   * An export's live values (D185 item 8), as the gateway's `live` route answered them when the
   * page was exported: shown, marked frozen, never read again.
   */
  readonly frozenLive?: readonly LiveState[];
  /** The page's view (D104), in live mode. */
  readonly viewId?: string;
  readonly timers?: {
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
  };
}

/** Plain calls, action runs and live sources for one page. */
export class ServerClient {
  readonly #options: ServerClientOptions;
  readonly #runs = new Map<string, TrackedRun>();
  readonly #live = new Map<string, TrackedLive>();
  readonly #listeners = new Set<() => void>();
  #version = 0;
  #nextWatcher = 1;
  #renewTimer: unknown;
  #liveFlush: Promise<void> | undefined;
  /** When the page last read its live sources, which renews their lease (`Date.now()`). */
  #readAt: number | undefined;
  /** When applying live values last gave the event loop a turn (`performance.now()`). */
  #turnAt = 0;
  /** When the page last finished applying a live value (`performance.now()`). */
  #appliedAt = Number.NEGATIVE_INFINITY;
  #liveRefresh = new Set<string>();
  #notifyScheduled = false;
  /** Plain calls whose value hasn't arrived yet. */
  #callsInFlight = 0;
  /**
   * Updates for runs the page doesn't track yet: a fast run's end can arrive on the stream before
   * the answer that starts it, and is applied when that answer is (bounded, oldest dropped).
   */
  readonly #early = new Map<string, RunDelta[]>();

  constructor(options: ServerClientOptions) {
    this.#options = options;
  }

  // ── Subscription ───────────────────────────────────────────────────────────────────────

  /** Calls `listener` after every change; returns the function that stops. */
  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** A number that changes with every change, for `useSyncExternalStore`. */
  version = (): number => this.#version;

  /**
   * Server work the page is waiting on: plain calls whose value hasn't arrived, runs that haven't
   * ended, and live sources a component shows that have no first value yet. `verify`'s field
   * probe reads it, so the runner judges the page once what it loads at mount has arrived (Opus
   * review finding 1).
   */
  pending(): number {
    let count = this.#callsInFlight;
    for (const tracked of this.#runs.values())
      if (!isFinalRunStatus(tracked.view.status)) count += 1;
    for (const tracked of this.#live.values())
      if (tracked.view.loading && tracked.watchers.size > 0) count += 1;
    return count;
  }

  /**
   * Notes a change. Listeners hear about it once per animation frame (FAILURE_MODEL §6), or in a
   * microtask where a page has no frames to draw (a hidden tab, outside a browser), so a source
   * producing hundreds of values a second renders at most once a frame.
   */
  #changed(): void {
    this.#version += 1;
    if (this.#notifyScheduled) return;
    this.#notifyScheduled = true;
    const notify = (): void => {
      this.#notifyScheduled = false;
      for (const listener of [...this.#listeners]) listener();
    };
    const visible =
      typeof document === "undefined" ? false : document.visibilityState === "visible";
    if (visible && typeof requestAnimationFrame === "function") requestAnimationFrame(notify);
    else queueMicrotask(notify);
  }

  #transport(what: string): Transport & Required<Pick<Transport, "call">> {
    const transport = this.#options.transport;
    if (!transport?.call || this.#options.viewId === undefined) throw targetUnavailable(what);
    return transport as Transport & Required<Pick<Transport, "call">>;
  }

  get #viewId(): string {
    return this.#options.viewId ?? "";
  }

  // ── Plain calls (D54) ──────────────────────────────────────────────────────────────────

  /**
   * Calls a server function: no record, the result as soon as its first batch arrives (an async
   * iterable result keeps yielding as later batches come).
   */
  async call(fnId: string, args: readonly unknown[]): Promise<unknown> {
    const transport = this.#transport(`Calling the server function ${fnId}`);
    const batches = await serializeAll([...args], {
      mode: "argument",
      serverFunctionId: (fn: AnyFunction) => serverFunctionId(fn),
    });
    const reader = new ValueReader({ serverFunction: (id) => this.reference(id) });
    const lines = transport
      .call(fnId, { viewId: this.#viewId, args: batches })
      [Symbol.asyncIterator]();
    let ended: Extract<CallLine, { end: unknown }>["end"] | undefined;
    const pump = async (): Promise<void> => {
      for (;;) {
        const next = await lines.next();
        if (next.done) break;
        const line = next.value;
        if ("batch" in line) reader.push(line.batch);
        else ended = line.end;
      }
      if (ended?.status === "failed") throw failure(ended.error, "MOSTRA_ACTION_THREW");
      if (!ended) throw new NetworkError("The call's answer ended early.");
    };
    const pumped = pump();
    // The value as soon as it exists; a failure before it rejects the call.
    this.#callsInFlight += 1;
    try {
      const root = await Promise.race([reader.root, pumped.then(() => reader.root)]);
      pumped.catch((error: unknown) => reader.fail(error));
      return root;
    } finally {
      this.#callsInFlight -= 1;
    }
  }

  /** The client stub of a server function a result refers to. */
  reference(id: string): AnyFunction {
    const fn = ((...args: unknown[]) => this.call(id, args)) as AnyFunction;
    Object.defineProperty(fn, "mostraServerFunctionId", { value: id, enumerable: true });
    return fn;
  }

  // ── Action runs (D24, D54) ─────────────────────────────────────────────────────────────

  /** What the page knows of a run. */
  run(runId: string): RunView | undefined {
    return this.#runs.get(runId)?.view;
  }

  /**
   * Starts a run, or joins the one its key names (AC-03). The request carries a client key, so a
   * retry after a dropped answer joins the run it started instead of starting another.
   */
  async startRun(fnId: string, args: readonly unknown[], key?: string): Promise<RunView> {
    const transport = this.#transport("Running actions");
    const batches: Batches = await serializeAll([...args], {
      mode: "argument",
      serverFunctionId: (fn: AnyFunction) => serverFunctionId(fn),
    });
    const ck = clientKey();
    let delay = 500;
    for (let attempt = 1; ; attempt++) {
      try {
        const state = await (transport.startRun as NonNullable<Transport["startRun"]>)({
          viewId: this.#viewId,
          fnId,
          args: batches,
          ...(key !== undefined ? { key } : {}),
          clientKey: ck,
        });
        return this.#track(state);
      } catch (error) {
        if (!(error instanceof NetworkError) || attempt >= START_ATTEMPTS) throw error;
        await new Promise((resolve) => this.#setTimeout(() => resolve(undefined), delay));
        delay = Math.min(delay * 2, 8_000);
      }
    }
  }

  /** Finds runs by ID, or by function and key (a reloaded page re-attaching, AC-02). */
  async attach(input: {
    readonly runIds?: readonly string[];
    readonly keyed?: readonly { readonly fnId: string; readonly key: string }[];
  }): Promise<RunView[]> {
    const transport = this.#transport("Running actions");
    // What the page holds of each run already isn't sent again (Opus review 14).
    const held = (input.runIds ?? []).flatMap((runId) => {
      const tracked = this.#runs.get(runId);
      return tracked && (tracked.view.log.length > 0 || tracked.batches.length > 0)
        ? [{ runId, log: tracked.view.log.length, batches: tracked.batches.length }]
        : [];
    });
    const { runs } = await (transport.attachRuns as NonNullable<Transport["attachRuns"]>)({
      viewId: this.#viewId,
      ...(input.runIds && input.runIds.length > 0 ? { runIds: input.runIds } : {}),
      ...(input.keyed && input.keyed.length > 0 ? { keyed: input.keyed } : {}),
      ...(held.length > 0 ? { held } : {}),
    });
    return runs.map((state) => this.#track(state));
  }

  /** Cancels a run (AC-04): its `abortSignal` fires on the server. */
  async cancel(runId: string): Promise<void> {
    const transport = this.#transport("Cancelling actions");
    const state = await (transport.cancelRun as NonNullable<Transport["cancelRun"]>)(
      runId,
      this.#viewId,
    );
    this.#track(state);
  }

  /** Resolves with the run's result once it succeeded; rejects when it failed or was cancelled. */
  settled(runId: string): Promise<unknown> {
    const tracked = this.#runs.get(runId);
    if (!tracked) return Promise.reject(new MostraError("MOSTRA_ACTION_RUN_NOT_FOUND", runId));
    return tracked.settled;
  }

  #newRun(state: RunState): TrackedRun {
    let resolve!: (value: unknown) => void;
    let reject!: (error: unknown) => void;
    const settled = new Promise<unknown>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    settled.catch(() => {});
    return {
      view: {
        runId: state.runId,
        fnId: state.fnId,
        ...(state.key !== undefined ? { key: state.key } : {}),
        status: state.status,
        log: [],
        partial: [],
      },
      batches: [],
      reader: new ValueReader({ serverFunction: (id) => this.reference(id) }),
      rootDecoded: false,
      settled,
      resolve,
      reject,
    };
  }

  /** Merges a full run state: the server's account wins. */
  #track(state: RunState): RunView {
    let tracked = this.#runs.get(state.runId);
    if (!tracked) {
      tracked = this.#newRun(state);
      this.#runs.set(state.runId, tracked);
    }
    this.#merge(tracked, {
      runId: state.runId,
      status: state.status,
      ...(state.reason !== undefined ? { reason: state.reason } : {}),
      ...(state.progress ? { progress: state.progress } : {}),
      logFrom: state.logFrom ?? 0,
      log: state.log,
      batchFrom: state.batchFrom ?? 0,
      batches: state.batches,
      ...(state.error ? { error: state.error } : {}),
      ...(state.finishedAt ? { finishedAt: state.finishedAt } : {}),
    });
    // What the stream said of it before this answer arrived (a fast run's end).
    const early = this.#early.get(state.runId);
    if (early) {
      this.#early.delete(state.runId);
      const current = tracked;
      if (!early.every((delta) => this.#merge(current, delta)))
        void this.attach({ runIds: [state.runId] }).catch(() => {});
    }
    this.#renewSoon();
    return tracked.view;
  }

  /** Applies a run delta; returns `false` when it skipped something the page doesn't have. */
  #merge(tracked: TrackedRun, delta: RunDelta): boolean {
    const view = tracked.view;
    if (delta.logFrom > view.log.length || delta.batchFrom > tracked.batches.length) return false;
    // A final state is final: a late "running" never takes it back.
    if (isFinalRunStatus(view.status) && !isFinalRunStatus(delta.status)) return true;
    const log = [...view.log, ...delta.log.slice(view.log.length - delta.logFrom)];
    const fresh = delta.batches.slice(tracked.batches.length - delta.batchFrom);
    for (const batch of fresh) {
      tracked.batches.push([...batch]);
      try {
        tracked.reader.push(batch);
      } catch (error) {
        tracked.reader.fail(error);
      }
    }
    tracked.view = {
      ...view,
      status: delta.status,
      ...(delta.reason !== undefined ? { reason: delta.reason } : {}),
      ...(delta.progress ? { progress: delta.progress } : {}),
      log,
      ...(delta.error ? { error: delta.error } : {}),
      ...(delta.finishedAt ? { finishedAt: delta.finishedAt } : {}),
    };
    if (fresh.length > 0 && !tracked.rootDecoded) this.#decodeRoot(tracked);
    if (isFinalRunStatus(delta.status)) this.#settle(tracked);
    // A relayed run whose owner never said how it ended (D165 item 4): `run()` rejects, and the
    // run stays followed, since the owner's later report replaces `unknown` once.
    else if (delta.status === "unknown") {
      tracked.reject(failure(tracked.view.error, "MOSTRA_REMOTE_OWNER_OFFLINE"));
    }
    this.#changed();
    return true;
  }

  #decodeRoot(tracked: TrackedRun): void {
    tracked.rootDecoded = true;
    void tracked.reader.root.then(
      (root) => {
        tracked.view = { ...tracked.view, data: root };
        this.#changed();
        // An async iterable result: its items as they come, for `partial`.
        if (root !== null && typeof root === "object" && Symbol.asyncIterator in root) {
          void (async () => {
            try {
              for await (const item of root as AsyncIterable<unknown>) {
                tracked.view = { ...tracked.view, partial: [...tracked.view.partial, item] };
                this.#changed();
              }
            } catch {
              // The run's own state says what went wrong.
            }
          })();
        }
      },
      () => {},
    );
  }

  /** Settles the run's promise once it reached a final state. */
  #settle(tracked: TrackedRun): void {
    const { status, error } = tracked.view;
    if (status === "succeeded") {
      if (tracked.batches.length === 0) {
        tracked.resolve(undefined);
        return;
      }
      if (!tracked.rootDecoded) this.#decodeRoot(tracked);
      tracked.reader.root.then(tracked.resolve, tracked.reject);
      // Every batch is in: whatever they never settled won't be.
      queueMicrotask(() => {
        if (!tracked.reader.complete) {
          tracked.reader.fail(new RemoteError({ message: "The result ended early." }));
        }
      });
      return;
    }
    const ended =
      status === "cancelled"
        ? (error ?? { code: "MOSTRA_ACTION_CANCELLED", message: "The run was cancelled." })
        : error;
    tracked.reader.fail(new RemoteError(ended ?? { message: "The action failed." }));
    tracked.reject(
      failure(ended, status === "cancelled" ? "MOSTRA_ACTION_CANCELLED" : "MOSTRA_ACTION_THREW"),
    );
  }

  // ── Live sources (D56) ─────────────────────────────────────────────────────────────────

  /** What the page knows of a live source. */
  liveView(key: string): LiveView | undefined {
    const tracked = this.#live.get(key);
    if (!tracked) return undefined;
    const ring = tracked.ring.snapshot();
    if (tracked.view.ring !== ring) tracked.view = { ...tracked.view, ring };
    return tracked.view;
  }

  /**
   * Shows a live source: reads it now and keeps it produced while the page shows it. Returns the
   * function that stops showing it.
   */
  watchLive(key: string, window?: number): () => void {
    let tracked = this.#live.get(key);
    if (!tracked) {
      tracked = {
        view: { key, loading: true, ring: [] },
        watchers: new Map(),
        newest: 0,
        ring: new LiveRing(),
        applying: Promise.resolve(),
        received: 0,
      };
      this.#live.set(key, tracked);
    }
    const id = this.#nextWatcher++;
    tracked.watchers.set(id, window);
    this.#flushLive();
    return () => {
      tracked.watchers.delete(id);
    };
  }

  /** Asks the source's producer to load again now (`useLive`'s `refresh()`). */
  refreshLive(key: string): void {
    this.#liveRefresh.add(key);
    this.#flushLive();
  }

  #windowOf(tracked: TrackedLive): number | undefined {
    let largest: number | undefined;
    for (const window of tracked.watchers.values()) {
      if (window !== undefined) largest = Math.max(largest ?? 0, window);
    }
    return largest;
  }

  /** Reads every shown source in one request, coalesced within a tick. */
  #flushLive(): void {
    if (this.#liveFlush) return;
    this.#liveFlush = Promise.resolve().then(async () => {
      this.#liveFlush = undefined;
      const shown = [...this.#live.values()].filter((tracked) => tracked.watchers.size > 0);
      if (shown.length === 0) return;
      const frozen = this.#options.frozenLive;
      if (frozen !== undefined) {
        // An export: each source's value as it was, or none; nothing is read again.
        for (const tracked of shown) {
          const state = frozen.find((one) => one.key === tracked.view.key);
          if (state) await this.#applyLiveState(state);
          tracked.view = { ...tracked.view, loading: false, frozen: true };
        }
        this.#changed();
        return;
      }
      const refresh = this.#liveRefresh;
      this.#liveRefresh = new Set();
      let transport: Transport;
      try {
        transport = this.#transport("Live data");
      } catch (error) {
        for (const tracked of shown) {
          const diagnostic = error as MostraError;
          tracked.view = {
            ...tracked.view,
            loading: false,
            error: { message: diagnostic.message, code: diagnostic.code },
          };
        }
        this.#changed();
        return;
      }
      // The lease this read renews starts now, so the next renewal is due from now, never from
      // when the answer is applied: applying it waits behind every update already arriving for the
      // source, and on a slow device a burst of 10,000 points held it there past the lease's
      // minute, so the producer stopped (PR #255's Windows arm64 run 46105189914).
      this.#readAt = Date.now();
      this.#renewSoon();
      try {
        // Sources whose ring this read renews without reading it: their answer's one ring entry
        // only says how far the source is.
        const renewing = new Set<string>();
        const { sources } = await (transport.live as NonNullable<Transport["live"]>)({
          viewId: this.#viewId,
          keys: shown.map((tracked) => {
            const window = this.#windowOf(tracked);
            // The ring only when the page doesn't hold it whole (D130's read, AC-08).
            const ring =
              window !== undefined &&
              (tracked.held === undefined ||
                window > tracked.held ||
                (tracked.expected !== undefined && tracked.received < tracked.expected));
            if (ring) tracked.asked = window;
            // A ring held whole is renewed with a window of one: the gateway keeps the view in
            // append mode (it coalesces only a latest-mode reader's values, D130) and answers the
            // newest value alone.
            else if (window !== undefined) renewing.add(tracked.view.key);
            return {
              key: tracked.view.key,
              ...(ring ? { window } : window !== undefined ? { window: 1 } : {}),
              ...(refresh.has(tracked.view.key) ? { refresh: true } : {}),
            };
          }),
        });
        for (const source of sources) await this.#applyLiveState(source, renewing.has(source.key));
      } catch (error) {
        for (const tracked of shown) {
          if (tracked.view.revision !== undefined) continue;
          tracked.view = {
            ...tracked.view,
            ...(error instanceof MostraError
              ? { loading: false, error: { message: error.message, code: error.code } }
              : {}),
          };
        }
        this.#changed();
      }
    });
  }

  /** Applies `apply` to a source after everything that arrived for it before. */
  #inOrder(key: string, apply: (tracked: TrackedLive) => Promise<void>): Promise<void> {
    const tracked = this.#live.get(key);
    if (!tracked) return Promise.resolve();
    const next = tracked.applying
      .then(() => this.#yieldIfBusy())
      .then(() => apply(tracked))
      .catch(() => {})
      .then(() => {
        this.#appliedAt = performance.now();
      });
    tracked.applying = next;
    return next;
  }

  /**
   * Gives the page's event loop a turn when applying has held it for a while (AC-08). A burst of
   * values can reach the page in one chunk of its stream, each value a step of the chain above, all
   * microtasks: without a turn, nothing else runs until the last is applied, neither the page's
   * frames nor its timers, nor the renewal of the sources' lease, which a slow device let lapse
   * while it took in 10,000 points for over a minute (Windows arm64, run 46141792466). Each turn
   * also renews the lease once a renewal is due.
   */
  async #yieldIfBusy(): Promise<void> {
    const now = performance.now();
    // Applying that follows a pause is a fresh run, never held up: only a run applying back to
    // back for `TURN_MS` gives the loop a turn (a first value after a quiet spell waited a turn
    // too, and a test's 10 ms passed before it showed, PR #268's queue run 46190342060).
    if (now - this.#appliedAt > 1) {
      this.#turnAt = now;
      return;
    }
    if (now - this.#turnAt < TURN_MS) return;
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
    this.#turnAt = performance.now();
    if (this.#readAt !== undefined && Date.now() - this.#readAt >= RENEW_MS) this.#renewNow();
  }

  #applyLiveState(state: LiveState, renewal = false): Promise<void> {
    return this.#inOrder(state.key, (tracked) =>
      this.#applyLiveStateNow(tracked, renewal ? withoutRing(state) : state),
    );
  }

  #applyLiveUpdate(update: LiveUpdate): Promise<void> {
    const tracked = this.#live.get(update.key);
    if (!tracked) return Promise.resolve();
    // In latest mode only the newest value shows: one still waiting its turn is replaced, never
    // decoded (Opus review 12). Append mode keeps every value for its ring.
    if (update.value !== undefined && this.#windowOf(tracked) === undefined) {
      const waiting = tracked.pending;
      // Never for an older one arriving late.
      if (!waiting || Number(update.revision ?? 0) > Number(waiting.revision ?? 0)) {
        tracked.pending = update;
      }
      if (waiting) return tracked.applying;
      return this.#inOrder(update.key, async (current) => {
        const next = current.pending;
        delete current.pending;
        if (next) await this.#applyLiveUpdateNow(current, next);
      });
    }
    return this.#inOrder(update.key, (current) => this.#applyLiveUpdateNow(current, update));
  }

  async #applyLiveStateNow(tracked: TrackedLive, state: LiveState): Promise<void> {
    const revision = Number(state.revision ?? 0);
    if (state.ring) {
      const values = await Promise.all(state.ring.map((entry) => decode(entry.value)));
      const revisions = state.ring.map((entry) => Number(entry.revision));
      // A read answered after newer updates arrived keeps them: the ring only moves forward.
      const last = revisions.at(-1) ?? 0;
      const held = tracked.ring.revisions();
      const heldValues = tracked.ring.snapshot();
      const kept = held.flatMap((revision, index) =>
        revision > last ? [{ revision, value: heldValues[index] }] : [],
      );
      tracked.ring.replace(
        [...values, ...kept.map((entry) => entry.value)],
        [...revisions, ...kept.map((entry) => entry.revision)],
        this.#windowOf(tracked),
      );
      // Held whole at the window it was asked for, which a page showing it larger asks again.
      if (tracked.asked !== undefined) tracked.held = tracked.asked;
      delete tracked.expected;
    } else if (this.#windowOf(tracked) !== undefined && state.value) {
      // A renewal of a ring the page holds: its values come on the stream, in order. A revision the
      // stream hasn't brought yet is waited for, never taken here, or the values before it would
      // be skipped as old.
      if (revision > tracked.received) {
        tracked.expected = Math.max(tracked.expected ?? 0, revision);
      }
    }
    if (
      state.value &&
      revision >= tracked.newest &&
      (state.ring || this.#windowOf(tracked) === undefined)
    ) {
      tracked.newest = revision;
      const data = await decode(state.value);
      if (revision < tracked.newest) return;
      tracked.view = {
        ...tracked.view,
        data,
        ...(state.revision !== undefined ? { revision: state.revision } : {}),
        ...(state.at !== undefined ? { at: state.at } : {}),
      };
    }
    // A source whose producer's first load is on its way says so (`awaiting`): it is still
    // loading, and stays pending for verify, until an update brings its value or its failure. A
    // key nothing produces, or one that only streams, isn't loading (WP-14, its Opus review).
    const settled = tracked.newest > 0 || state.error !== undefined || state.awaiting !== true;
    const { ownerOffline: _was, ...held } = tracked.view;
    tracked.view = {
      ...held,
      loading: !settled,
      ...(state.error ? { error: state.error } : {}),
      // Read again at every renewal, so the flag follows the owner (D165 item 4).
      ...(state.ownerOffline ? { ownerOffline: true } : {}),
    };
    if (!state.error && tracked.view.error) {
      const { error: _cleared, ...rest } = tracked.view;
      tracked.view = rest;
    }
    this.#changed();
  }

  async #applyLiveUpdateNow(tracked: TrackedLive, update: LiveUpdate): Promise<void> {
    if (update.awaiting === false && !update.value && !update.error) {
      if (tracked.newest === 0 && tracked.view.loading) {
        tracked.view = { ...tracked.view, loading: false };
        this.#changed();
      }
      return;
    }
    if (update.error && !update.value) {
      tracked.view = { ...tracked.view, loading: false, error: update.error };
      this.#changed();
      return;
    }
    const revision = Number(update.revision ?? 0);
    if (!update.value || revision <= tracked.newest) return;
    // A value skipped (a dropped message): read the source again, ring included.
    const skipped =
      tracked.newest > 0 && revision > tracked.newest + 1 && this.#windowOf(tracked) !== undefined;
    if (skipped) delete tracked.held;
    tracked.newest = revision;
    const data = await decode(update.value);
    const window = this.#windowOf(tracked);
    if (window !== undefined) tracked.ring.push(data, revision, window);
    // A new value came from its producer, so its owner is back.
    const { error: _cleared, ownerOffline: _back, ...rest } = tracked.view;
    tracked.view = {
      ...rest,
      loading: false,
      data,
      revision: String(revision),
      ...(update.at !== undefined ? { at: update.at } : {}),
    };
    this.#changed();
    if (skipped) this.#flushLive();
  }

  // ── The stream ─────────────────────────────────────────────────────────────────────────

  /** One ephemeral message from the page's stream. */
  receive(message: EphemeralMessage): void {
    if (message.kind === "run") {
      const tracked = this.#runs.get(message.run.runId);
      if (!tracked) {
        this.#keepEarly(message.run);
        return;
      }
      if (!this.#merge(tracked, message.run))
        void this.attach({ runIds: [message.run.runId] }).catch(() => {});
    } else if (message.kind === "live") {
      const tracked = this.#live.get(message.live.key);
      const revision = Number(message.live.revision ?? 0);
      if (tracked && revision > tracked.received) tracked.received = revision;
      void this.#applyLiveUpdate(message.live);
      // A page busy taking in a burst may run its timers late, past the lease's minute (a slow
      // device, AC-08): the stream's own messages renew it once a renewal is due.
      if (this.#readAt !== undefined && Date.now() - this.#readAt >= RENEW_MS) this.#renewNow();
    }
    // Other kinds (the roster and presence, D168) are the team client's; a kind a newer gateway
    // adds is none of this client's either.
  }

  /** Keeps an update for a run the page will track once its start is answered. */
  #keepEarly(delta: RunDelta): void {
    const kept = this.#early.get(delta.runId);
    if (kept) {
      if (kept.length < EARLY_DELTAS_PER_RUN) kept.push(delta);
      return;
    }
    if (this.#early.size >= EARLY_RUNS) {
      const oldest = this.#early.keys().next().value;
      if (oldest !== undefined) this.#early.delete(oldest);
    }
    this.#early.set(delta.runId, [delta]);
  }

  /** The stream came back after a gap: read again what may have been missed. */
  resync(): void {
    // Updates sent while the stream was down are gone: every ring is read again.
    for (const tracked of this.#live.values()) delete tracked.held;
    this.#renewNow();
  }

  /** Renews interest in open runs and shown sources now, holding what the page has. */
  #renewNow(): void {
    const open = [...this.#runs.values()].filter(
      (tracked) => !isFinalRunStatus(tracked.view.status),
    );
    if (open.length > 0) {
      void this.attach({ runIds: open.map((tracked) => tracked.view.runId) }).catch(() => {});
    }
    this.#flushLive();
  }

  /** Renews interest in open runs and shown sources before their lease ends. */
  #renewSoon(): void {
    if (this.#renewTimer !== undefined) return;
    this.#renewTimer = this.#setTimeout(() => {
      this.#renewTimer = undefined;
      const open = [...this.#runs.values()].filter(
        (tracked) => !isFinalRunStatus(tracked.view.status),
      );
      const shown = [...this.#live.values()].some((tracked) => tracked.watchers.size > 0);
      if (open.length > 0 || shown) {
        this.#renewNow();
        this.#renewSoon();
      }
    }, RENEW_MS);
  }

  #setTimeout(fn: () => void, ms: number): unknown {
    return this.#options.timers ? this.#options.timers.setTimeout(fn, ms) : setTimeout(fn, ms);
  }

  /** Stops renewing (the page is going away, or a test ends). */
  stop(): void {
    if (this.#renewTimer === undefined) return;
    if (this.#options.timers) this.#options.timers.clearTimeout(this.#renewTimer);
    else clearTimeout(this.#renewTimer as ReturnType<typeof setTimeout>);
    this.#renewTimer = undefined;
  }
}

/** A serialized live value, read back. */
function decode(value: Batches): Promise<unknown> {
  return deserializeAll(value);
}
