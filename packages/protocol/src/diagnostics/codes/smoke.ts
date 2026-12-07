/**
 * Diagnostic codes of the SMOKE area.
 */
import type { AreaCatalog } from "../spec.ts";

/** The codes of the SMOKE area, in the order they were added. */
export const smokeDiagnosticCodes = [
  "MOSTRA_SMOKE_NO_EFFECT",
  "MOSTRA_SMOKE_BUDGET",
  "MOSTRA_SMOKE_SLOW_SETTLE",
  // gen:codes
] as const;

/** The codes of the SMOKE area. */
export type SmokeDiagnosticCode = (typeof smokeDiagnosticCodes)[number];

/** The SMOKE area's catalog entries. */
export const smokeDiagnostics: AreaCatalog<SmokeDiagnosticCode> = {
  MOSTRA_SMOKE_NO_EFFECT: {
    severity: "warning",
    phase: "smoke",
    title: "Control showed no effect",
    hint: "Observed only: using this control twice changed nothing verify could see; a control that acts on something verify can't observe needs no change.",
    docs: {
      explanation:
        "Verify's smoke test clicked or hovered the control the message names, once among the other controls and again after them, and saw no change either time: no change to the page, no request, no saved field, no navigation and no error. Controls that are disabled or already active (the selected tab) are skipped, and those that open on hover are hovered. A control can still be fine: it may act on something verify can't observe, such as the clipboard or a sound.",
      fix: "Read the control's handler. If it does what it should, nothing needs to change; if it is meant to change the page, look at why it doesn't.",
    },
  },
  MOSTRA_SMOKE_BUDGET: {
    severity: "hint",
    phase: "smoke",
    title: "Smoke test stopped at its budget",
    hint: "Nothing to fix: the smoke test stops after 200 interactions or 60 s.",
    docs: {
      explanation:
        "The page has more controls than the smoke test uses in one run, so it stopped at its budget. The controls it used are counted in `smoke.interactions`.",
      fix: "Nothing is required.",
    },
  },
  MOSTRA_SMOKE_SLOW_SETTLE: {
    severity: "hint",
    phase: "smoke",
    title: "The page didn't settle after its interactions",
    hint: "Observed only: after every interaction the page was still busy when verify stopped waiting; a page that keeps changing, a request it leaves open, or server work it waits on makes each check wait its longest.",
    docs: {
      explanation:
        "After each control the smoke test uses, verify waits for the page to be still: no change to the page for 200 ms, no request of its own in flight, and no server work it waits on, at most 2 s (5 s while server work is pending). Every interaction of this page reached that limit instead, and the message names what held it: the page kept changing (an animation or a timer that writes to the page), a request stayed open (named by its path), or server work stayed pending. The verdict counts these interactions in `smoke.settleTimeouts`. Nothing is wrong unless the page shouldn't be doing that: a live view rightly keeps changing.",
      fix: "Nothing, when the page is meant to keep working (a clock, a live chart, a long poll of its own). Otherwise stop the timer or animation once it has done its work, or end the request the message names.",
    },
  },
  // gen:entries
};
