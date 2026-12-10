/**
 * The review layer's cost (MT-12, #392, D194 item 1), counted in a real browser: on a report of
 * about 300,000 characters with 20 comments on selected words, 8 of them no longer on the page, the
 * anchor tracker reads the page's whole text at most once per change of that text and searches for
 * no quote at rest, on scroll or on an attribute change; a late image moves the pins below it
 * without a timer; and the selection's Comment button is offered as the pointer comes up.
 */
import type { AnchorLayer, AnchorRect, ReviewAnchor } from "@mostra/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { trackAnchors, watchSelections } from "../../src/review/agent.ts";
import { describeSelection } from "../../src/review/anchors.ts";
import { reviewWork } from "../../src/review/text.ts";

const WORDS =
  "the plan team week review draft city night trailer budget launch notes answer question page agent comment place words people round dates report season market weather river garden station window letter morning evening project design layout chart figure table section summary detail reason result change version order record number price margin cost value share growth risk choice option travel ticket museum harbour bridge tower forest valley coast island village street corner market square library school office studio kitchen engine signal channel stream source theme colour light shadow paper print voice music story chapter scene frame camera".split(
    " ",
  );

/** The e2e fixture's paragraphs (`tests/e2e/fixtures/review-long`), the same seeded text. */
function paragraph(index: number, edited: boolean): string {
  let state = (index + 1) * 2654435761;
  const next = (): number => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  };
  const words: string[] = [];
  while (words.join(" ").length < 138) words.push(WORDS[next() % WORDS.length] as string);
  if (edited && CHANGED.includes(index)) words[4] = "rewritten";
  const sentence = words.join(" ");
  return `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}, as paragraph ${index + 1} says.`;
}

const CHANGED = [45, 225, 405, 585, 765, 945, 1125, 1305];
const KEPT = [135, 315, 495, 675, 855, 1035, 1215, 1395, 1485, 1575, 1665, 1755];

/** Renders the report, as a version of the page does. */
function report(edited: boolean): void {
  const main = document.createElement("main");
  for (let index = 0; index < 1800; index += 1) {
    const p = document.createElement("p");
    p.dataset["paragraph"] = String(index);
    p.textContent = paragraph(index, edited);
    main.append(p);
  }
  document.body.replaceChildren(main);
}

/** The anchor a person's selection of a paragraph's third to seventh words makes. */
function commentOn(index: number): ReviewAnchor {
  const node = document.querySelector(`[data-paragraph="${index}"]`)?.firstChild as Text;
  const words = node.data.split(" ");
  const range = document.createRange();
  range.setStart(node, words.slice(0, 2).join(" ").length + 1);
  range.setEnd(node, words.slice(0, 7).join(" ").length);
  const selection = document.getSelection() as Selection;
  selection.removeAllRanges();
  selection.addRange(range);
  const anchor = describeSelection(document) as ReviewAnchor;
  selection.removeAllRanges();
  return anchor;
}

type Position = { id: string; rect?: AnchorRect; layer: AnchorLayer };

/** Tracks anchors, keeping every report. */
function track(anchors: readonly { id: string; anchor: ReviewAnchor }[]): {
  reports: Position[][];
  latest(): Map<string, Position>;
  stop(): void;
} {
  const reports: Position[][] = [];
  const stop = trackAnchors(document, anchors, (positions) => reports.push(positions));
  return {
    reports,
    latest: () => new Map((reports.at(-1) ?? []).map((position) => [position.id, position])),
    stop,
  };
}

const frames = (count: number): Promise<void> =>
  new Promise((resolve) => {
    const step = (left: number): void => {
      if (left === 0) resolve();
      else requestAnimationFrame(() => step(left - 1));
    };
    step(count);
  });

/** The review layer's work so far, and how many reports the tracker made. */
function work(tracker: { readonly reports: readonly unknown[] }): {
  folds: number;
  resolves: number;
  searches: number;
  reports: number;
} {
  return { ...reviewWork, reports: tracker.reports.length };
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits until `holds` is true, a frame at a time, for at most 5 s. */
async function until(holds: () => boolean): Promise<void> {
  for (let tries = 0; tries < 300 && !holds(); tries += 1) await frames(1);
  expect(holds()).toBe(true);
}

let stopping: (() => void) | undefined;
afterEach(() => {
  stopping?.();
  stopping = undefined;
  document.body.replaceChildren();
  window.scrollTo(0, 0);
});

describe("the anchor tracker's work on a long page (#392, D194 item 1)", () => {
  it("reads the page's text once per change, and does nothing at rest, on scroll or on attributes", async () => {
    report(false);
    const anchors = [...CHANGED, ...KEPT].map((index) => ({
      id: `thr_${index}`,
      anchor: commentOn(index),
    }));
    // The page published again: 8 passages changed, their words nowhere on the page.
    report(true);
    const { folds, resolves } = reviewWork;
    const tracker = track(anchors);
    stopping = tracker.stop;
    await until(() => tracker.reports.length > 0);
    const placed = tracker.latest();
    for (const index of KEPT) {
      expect(placed.get(`thr_${index}`)?.layer, `paragraph ${index}`).toMatch(/selector|text/);
    }
    for (const index of CHANGED) expect(placed.get(`thr_${index}`)?.layer).toBe("none");
    // One read of the page's text, shared by all 20 anchors, each looked for once.
    expect(reviewWork.folds - folds).toBe(1);
    expect(reviewWork.resolves - resolves).toBe(anchors.length);

    // At rest: five seconds, no read, no search, no report.
    let start = work(tracker);
    await wait(5_000);
    expect(work(tracker)).toEqual(start);

    // Scrolling re-reads the places found, looking for nothing.
    window.scrollTo(0, 4_000);
    await until(() => tracker.reports.length > start.reports);
    expect(work(tracker)).toEqual({ ...start, reports: tracker.reports.length });
    const moved = tracker.latest().get(`thr_${KEPT[0]}`);
    expect(moved?.rect?.y).toBeLessThan(placed.get(`thr_${KEPT[0]}`)?.rect?.y ?? 0);

    // An attribute changes: boxes read again, and the misses aren't looked for again.
    start = work(tracker);
    document.body.style.paddingTop = "40px";
    await until(() => tracker.reports.length > start.reports);
    expect(work(tracker)).toEqual({ ...start, reports: tracker.reports.length });

    // The text changes: read once more, each anchor looked for once, a miss found again.
    start = work(tracker);
    const restored = document.querySelector(`[data-paragraph="${CHANGED[0]}"]`) as Element;
    restored.textContent = paragraph(CHANGED[0] as number, false);
    await until(() => tracker.latest().get(`thr_${CHANGED[0]}`)?.layer !== "none");
    await wait(1_000);
    expect(reviewWork.folds - start.folds).toBe(1);
    expect(reviewWork.resolves - start.resolves).toBe(anchors.length);
  }, 30_000);

  it("moves the pins when what is above them grows later, with no timer", async () => {
    // What loads late changes the layout without changing the page's nodes: style rules stand for
    // it here, then an image's own load. The page's own size stays the same throughout.
    document.body.innerHTML = `<style></style><main style="height: 600px; overflow: hidden"><div id="top"><img alt=""></div><p id="words">The sidebar keeps its pins above the fold.</p></main>`;
    const sheet = (document.querySelector("style") as HTMLStyleElement).sheet as CSSStyleSheet;
    const words = (document.getElementById("words") as Element).firstChild as Text;
    const range = document.createRange();
    range.setStart(words, 4);
    range.setEnd(words, 11);
    document.getSelection()?.addRange(range);
    const anchor = describeSelection(document) as ReviewAnchor;
    document.getSelection()?.removeAllRanges();
    const tracker = track([{ id: "thr_1", anchor }]);
    stopping = tracker.stop;
    await until(() => tracker.reports.length > 0);
    const at = (): number => tracker.latest().get("thr_1")?.rect?.y ?? 0;
    // Where the words are drawn now, in the viewport.
    const truth = (): number => Math.round(range.getBoundingClientRect().top);
    expect(at()).toBe(truth());
    // Observing the places found starts with one report of each box: let it pass.
    await frames(5);
    const start = work(tracker);

    // The element holding the words grows: it says so itself, and the pin follows.
    sheet.insertRule("#words { padding-top: 50px }", sheet.cssRules.length);
    await until(() => at() === truth());

    // What is above it grows, and no box the tracker watches resizes: the image's load is what
    // says the layout moved.
    sheet.insertRule("#top { height: 200px }", sheet.cssRules.length);
    await frames(3);
    expect(at()).toBeLessThan(truth());
    (document.querySelector("img") as HTMLImageElement).dispatchEvent(new Event("load"));
    await until(() => at() === truth());
    // None of it read the page's text or looked for the words again.
    expect(reviewWork.folds).toBe(start.folds);
    expect(reviewWork.resolves).toBe(start.resolves);
  });
});

describe("a place in a tab switched by attributes alone (D194 item 1)", () => {
  it("has no pin once its tab isn't shown, though its panel keeps a box, and gets it back", async () => {
    // Panels kept mounted, the hidden one made invisible but still laid out: a switch changes
    // only attributes, so nothing is looked for again, and the box alone would still read.
    document.body.innerHTML = `
      <main>
        <div role="tablist">
          <button role="tab" id="t1" aria-selected="true">Round 1</button>
          <button role="tab" id="t2" aria-selected="false">Round 2</button>
        </div>
        <div role="tabpanel" id="p1" aria-labelledby="t1">
          <p id="words">The first round found the plan sound and the dates workable.</p>
        </div>
        <div role="tabpanel" id="p2" aria-labelledby="t2" style="visibility: hidden">
          <p>The second round asks about the trailer.</p>
        </div>
      </main>`;
    const node = (document.getElementById("words") as HTMLElement).firstChild as Text;
    const range = document.createRange();
    range.setStart(node, node.data.indexOf("plan sound"));
    range.setEnd(node, node.data.indexOf("plan sound") + "plan sound".length);
    const selection = document.getSelection() as Selection;
    selection.removeAllRanges();
    selection.addRange(range);
    const anchor = describeSelection(document) as ReviewAnchor;
    selection.removeAllRanges();
    expect(anchor.context).toEqual({ kind: "tab", label: "Round 1", index: 0 });
    const tracker = track([{ id: "a", anchor }]);
    stopping = tracker.stop;
    await until(() => tracker.latest().get("a")?.rect !== undefined);

    const choose = (shown: 1 | 2): void => {
      for (const index of [1, 2] as const) {
        const tab = document.getElementById(`t${index}`) as HTMLElement;
        const panel = document.getElementById(`p${index}`) as HTMLElement;
        tab.setAttribute("aria-selected", String(index === shown));
        panel.style.visibility = index === shown ? "visible" : "hidden";
      }
    };
    choose(2);
    await until(() => tracker.latest().get("a")?.layer === "none");
    expect(tracker.latest().get("a")?.rect).toBeUndefined();
    choose(1);
    await until(() => tracker.latest().get("a")?.rect !== undefined);
  });
});

describe("the selection's Comment button (D194 item 1)", () => {
  it("is offered as the pointer comes up, not after a pause", async () => {
    document.body.innerHTML = `<main><p id="words">The sidebar keeps its pins above the fold.</p></main>`;
    const told: number[] = [];
    watchSelections(document, (rect) => {
      if (rect) told.push(performance.now());
    });
    await wait(200);
    told.length = 0;
    document.dispatchEvent(new PointerEvent("pointerdown", { isPrimary: true, bubbles: true }));
    const node = (document.getElementById("words") as Element).firstChild as Text;
    const range = document.createRange();
    range.setStart(node, 4);
    range.setEnd(node, 18);
    document.getSelection()?.removeAllRanges();
    document.getSelection()?.addRange(range);
    await wait(300);
    // While the pointer is down the viewer is still choosing: nothing is offered (#257).
    expect(told).toHaveLength(0);
    const up = performance.now();
    window.dispatchEvent(new PointerEvent("pointerup", { isPrimary: true, bubbles: true }));
    await until(() => told.length > 0);
    expect((told[0] as number) - up).toBeLessThan(50);
    document.getSelection()?.removeAllRanges();
  });
});
