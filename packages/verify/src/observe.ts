/// <reference lib="dom" />
/**
 * How the runner observes a rendered page: the quiescence wait, the recorder's entries, and the
 * judgement of what the page reported (D72, D138 items 2 and 3).
 */
import { createDiagnostic, type Diagnostic, VERIFY_PROBE } from "@mostra/protocol";
import type { Frame } from "playwright-core";
import type { NetworkWatch } from "./network.ts";
import { RECORDER_GLOBAL, type RecordedEntry } from "./recorder.ts";

/**
 * Waits until the frame's document has had no mutation for 200 ms, no request is in flight (the
 * page's event stream aside) and the client runtime waits on no server work (calls, runs, first
 * live values: the probe's `pending`, whose answers arrive on the event stream), at most `maxMs`,
 * or `serverMaxMs` while server work is still pending. A quiescence wait, never a fixed sleep: it
 * returns as soon as the page is still (EVAL-01b; Opus review finding 1).
 *
 * Still means still for 200 ms since the last request or server work ended too, not only since the
 * last mutation: an answer that arrives on the event stream clears `pending` at once, while the
 * page draws it at its next animation frame, so a document quiet since before the answer would
 * otherwise be judged with the answer not yet drawn (MT-08: a dashboard's first live value missing
 * from its screenshot and present in its ARIA snapshot taken a moment later).
 */
export async function settle(
  frame: Frame,
  network: NetworkWatch,
  deadline: number,
  maxMs = 3000,
  serverMaxMs = 10_000,
): Promise<boolean> {
  return (await settleFor(frame, network, deadline, maxMs, serverMaxMs)).state === "still";
}

/** What kept a page from settling when a wait reached its limit (MT-09, an operator's request). */
export interface SettleHold {
  /** The page's document changed within the last 200 ms. */
  readonly changing: boolean;
  /**
   * Its own requests still in flight, Mostra's protocol aside: a path on the page's own origin, a
   * host alone on another (a path there can carry a secret); never a query.
   */
  readonly requests: readonly string[];
  /** Server work the client runtime still waited on (the probe's `pending`). */
  readonly pending: number;
}

/**
 * How a wait for the page ended: `still` (the page became still), `gone` (its frame navigated or
 * closed), `cut` (the caller's deadline came before the wait's own limit, so nothing is known of
 * the page) or `held` (the wait reached its limit, with what still held the page).
 */
export type Settled =
  | { readonly state: "still" | "gone" | "cut" }
  | { readonly state: "held"; readonly hold: SettleHold };

/** {@link settle}, saying how the wait ended and, when it reached its limit, what held the page. */
export async function settleFor(
  frame: Frame,
  network: NetworkWatch,
  deadline: number,
  maxMs = 3000,
  serverMaxMs = 10_000,
): Promise<Settled> {
  const start = Date.now();
  /** When a request or server work was last seen under way: the page draws its answer after it. */
  let busy = start;
  const limit = (pending: boolean): number =>
    start + (pending ? Math.max(maxMs, serverMaxMs) : maxMs);
  try {
    await frame.evaluate(() => {
      const scope = globalThis as unknown as { __mostraQuiet?: () => number };
      if (scope.__mostraQuiet) return;
      let last = performance.now();
      new MutationObserver(() => {
        last = performance.now();
      }).observe(document, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      });
      scope.__mostraQuiet = () => performance.now() - last;
    });
    for (;;) {
      const state = await frame.evaluate((probe) => {
        const scope = globalThis as unknown as Record<string, unknown>;
        const quiet = (scope["__mostraQuiet"] as () => number)();
        const pending = (scope[probe] as { pending?: () => number } | undefined)?.pending?.() ?? 0;
        return { quiet, pending };
      }, VERIFY_PROBE);
      const idle = network.inflight() === 0 && state.pending === 0;
      if (!idle) busy = Date.now();
      if (idle && state.quiet >= 200 && Date.now() - busy >= 200) return { state: "still" };
      const now = Date.now();
      const own = limit(state.pending > 0);
      if (now >= own) {
        return {
          state: "held",
          hold: {
            changing: state.quiet < 200,
            requests: network.inflightPaths(),
            pending: state.pending,
          },
        };
      }
      // The caller's deadline (the smoke test's budget) ended the wait before its own limit: the
      // page may only have needed longer, so nothing is said of it (the review of #357, finding 1).
      if (now >= deadline) return { state: "cut" };
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  } catch {
    // The frame navigated or closed: nothing more to wait for.
  }
  return { state: "gone" };
}

/** Says what held a page, for {@link SettleHold}'s diagnostic. */
export function describeHold(hold: SettleHold): string {
  const parts: string[] = [];
  if (hold.changing) parts.push("the page kept changing");
  if (hold.requests.length > 0) {
    const shown = hold.requests.slice(0, 3).join(", ");
    const more = hold.requests.length > 3 ? ` and ${hold.requests.length - 3} more` : "";
    parts.push(
      `${hold.requests.length === 1 ? "a request stayed open" : "requests stayed open"} (${shown}${more})`,
    );
  }
  if (hold.pending > 0) parts.push("server work stayed pending");
  return parts.length > 0 ? parts.join("; ") : "the page didn't become still";
}

/** Folds identical findings into one with a count. */
export function dedupe(findings: readonly Diagnostic[]): Diagnostic[] {
  const seen = new Map<string, Diagnostic>();
  for (const finding of findings) {
    const key = `${finding.code}\u0000${finding.message}`;
    const known = seen.get(key);
    if (known) seen.set(key, { ...known, count: (known.count ?? 1) + (finding.count ?? 1) });
    else seen.set(key, finding);
  }
  return [...seen.values()];
}

/** The recorder's entries in a frame from `from` on. */
export async function recorded(frame: Frame, from = 0): Promise<RecordedEntry[]> {
  try {
    return (await frame.evaluate(
      ([name, start]) =>
        (
          ((globalThis as unknown as Record<string, unknown>)[name] as unknown[] | undefined) ?? []
        ).slice(start),
      [RECORDER_GLOBAL, from] as const,
    )) as RecordedEntry[];
  } catch {
    return [];
  }
}

/** Where a finding happened, for its message. */
export type Moment =
  | { readonly kind: "load" }
  | { readonly kind: "interaction"; readonly control: string };

const momentText = (moment: Moment): string =>
  moment.kind === "load" ? "while the page loaded" : `after the smoke test used ${moment.control}`;

/**
 * Judges what the page reported in one moment (D138 items 2 and 3): its own faults are errors,
 * console warnings hints; a fault whose `cause` chain is verify's refusal, and any console error
 * in a moment when verify refused an action, is a hint naming the action; a missing secret is
 * the environment's, a warning.
 */
export function judge(
  entries: readonly RecordedEntry[],
  moment: Moment,
  skipped: readonly string[],
  viewport: string,
): Diagnostic[] {
  const findings: Diagnostic[] = [];
  const location = { viewport };
  for (const entry of entries) {
    if (entry.dropped) continue;
    const text = entry.text.split("\n").slice(0, 6).join("\n");
    const ownSkip = entry.codes.includes("MOSTRA_VERIFY_ACTION_SKIPPED");
    const action = skipped.length > 0 ? skipped.join(", ") : "an action";
    // By its cause chain always; by the window (a console error after a click that produced a
    // skip) only during an interaction, never for the whole load (Opus review finding 3).
    const inWindow = moment.kind === "interaction" && entry.kind === "error" && skipped.length > 0;
    if (ownSkip || inWindow) {
      findings.push(
        createDiagnostic("MOSTRA_VERIFY_SKIP_CONSEQUENCE", {
          message: `After verify skipped ${action} ${momentText(moment)}, the page reported: ${text}`,
          location,
        }),
      );
      continue;
    }
    if (entry.codes.includes("MOSTRA_SECRET_MISSING")) {
      findings.push(
        createDiagnostic("MOSTRA_VERIFY_SECRET_MISSING", {
          message: `Server code needed a secret ${momentText(moment)}: ${text}`,
          location,
        }),
      );
      continue;
    }
    if (entry.kind === "notice") {
      findings.push(
        createDiagnostic("MOSTRA_CONSOLE_WARNING", {
          message: `The browser noted ${momentText(moment)}, about its own work: ${text}`,
          location,
        }),
      );
    } else if (entry.kind === "warn") {
      findings.push(
        createDiagnostic("MOSTRA_CONSOLE_WARNING", {
          message: `The page logged a warning ${momentText(moment)}: ${text}`,
          location,
        }),
      );
    } else if (entry.kind === "error") {
      findings.push(
        createDiagnostic("MOSTRA_CONSOLE_ERROR", {
          message: `The page logged an error ${momentText(moment)}: ${text}`,
          location,
        }),
      );
    } else {
      findings.push(
        createDiagnostic("MOSTRA_RUNTIME_PAGE_ERROR", {
          message: `${entry.kind === "rejection" ? "A promise rejected with nothing to handle it" : entry.kind === "caught" ? "An error boundary caught an error" : "An error was thrown and nothing caught it"} ${momentText(moment)}: ${text}`,
          location,
        }),
      );
    }
  }
  return findings;
}
