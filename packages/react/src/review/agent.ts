/// <reference lib="dom" />
/**
 * The page's review agent: what the shell's review overlay asks the page over
 * the bridge, answered from the page's own DOM. `hitTest` describes what is under a point, in
 * every anchor layer; `locate` finds an anchor again; `track` keeps reporting where anchors are as
 * the page scrolls, resizes and changes. The overlay itself is the shell's: what the page
 * answers places pins and fills anchors, never shows, hides or makes a thread.
 *
 * Frames inside the page: a frame Mostra serves carries the injected agent (`answerParent`), which
 * answers the nested protocol (`NESTED`) from inside it, so its content anchors semantically; a
 * frame of the page's own origin is read directly; any other frame is opaque, and the anchor keeps
 * its coordinates, its frame's selector and the crop.
 */
import type { AnchorLayer, AnchorRect, ReviewAnchor } from "@mostra/protocol";
import {
  contextShown,
  cssPath,
  describe,
  describeSelection,
  documentRect,
  olderFormat,
  type Resolved,
  rangeRect,
  rangeShown,
  resolveAnchor,
  revealContext,
  selectionRange,
} from "./anchors.ts";
import { anchorProviders } from "./registry.ts";
import { onTextChange, textGeneration } from "./text.ts";

/** The nested review protocol's message key: `{ [NESTED]: "hitTest" | "resolve" | "answer", id, … }`. */
export const NESTED = "mostra-review";
/** How long a nested frame has to answer before it counts as not speaking the protocol. */
const NESTED_MS = 400;
/** An opaque frame's anchor box around the point. */
const OPAQUE_BOX = 48;

/** A hit: the anchor, and its box in the document's viewport. */
export interface Hit {
  readonly anchor?: ReviewAnchor;
  readonly rect?: AnchorRect;
}

/** Where an anchor is now, in the document's viewport, and which layer found it. */
export interface Located {
  readonly rect?: AnchorRect;
  readonly layer: AnchorLayer;
}

/**
 * Whether a frame is one Mostra serves: its address is the page's own origin's, so it carries the
 * injected agent, whether it runs there or in an opaque origin the artifact's `sandbox` gives it.
 * Only such a frame is asked about a point or an anchor: a widget of
 * another site the artifact embeds answers for nothing and is told nothing of the anchor.
 */
function servedFrame(frame: HTMLIFrameElement): boolean {
  const view = frame.ownerDocument.defaultView;
  if (!view) return false;
  const src = frame.getAttribute("src");
  if (src === null || src === "" || frame.hasAttribute("srcdoc")) return false;
  try {
    return new URL(src, frame.ownerDocument.baseURI).origin === view.location.origin;
  } catch {
    return false;
  }
}

let asked = 0;
/**
 * Asks a frame Mostra serves over the nested protocol; `undefined` when it isn't one, or doesn't
 * answer in time. An answer counts only from the frame's own window at the page's origin, or at the
 * opaque origin its sandbox gives it (`"null"`), never from a frame of another site.
 */
function askFrame<T>(
  frame: HTMLIFrameElement,
  message: Record<string, unknown>,
): Promise<T | undefined> {
  const target = frame.contentWindow;
  const own = frame.ownerDocument.defaultView?.location.origin;
  if (!target || !servedFrame(frame)) return Promise.resolve(undefined);
  asked += 1;
  const id = `${Date.now()}-${asked}`;
  return new Promise((resolve) => {
    const view = frame.ownerDocument.defaultView;
    const done = (value: T | undefined): void => {
      view?.removeEventListener("message", listener);
      clearTimeout(timer);
      resolve(value);
    };
    const listener = (event: MessageEvent): void => {
      if (event.source !== target) return;
      if (event.origin !== own && event.origin !== "null") return;
      const data = event.data as { [NESTED]?: string; id?: string; answer?: T } | null;
      if (data?.[NESTED] === "answer" && data.id === id) done(data.answer);
    };
    const timer = setTimeout(() => done(undefined), NESTED_MS);
    view?.addEventListener("message", listener);
    // A nested frame's origin isn't known in advance (it may be opaque); what is sent names no
    // secret: a point, or an anchor the page already knows.
    target.postMessage({ ...message, [NESTED]: message["type"], id }, "*");
  });
}

/** The frame's document, when it is the page's own origin's and readable. */
function sameOriginDocument(frame: HTMLIFrameElement): Document | undefined {
  try {
    const doc = frame.contentDocument;
    return doc?.body ? doc : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The CSS selector of a frame element in its document: a unique path, as CSS reads it, which an
 * agent reading results can use as it is.
 */
function frameSelector(frame: HTMLIFrameElement): string {
  return cssPath(frame);
}

/**
 * The frame element a selector names. A bare `iframe:nth-of-type(N)` is how anchors before the
 * review named the N-th frame of the whole document, and is still read that way.
 */
function frameBySelector(doc: Document, selector: string): HTMLIFrameElement | undefined {
  const match = /^iframe:nth-of-type\((\d+)\)$/.exec(selector);
  if (match) {
    return doc.querySelectorAll("iframe")[Number(match[1]) - 1] as HTMLIFrameElement | undefined;
  }
  try {
    const element = doc.querySelector(selector);
    return element instanceof HTMLIFrameElement ? element : undefined;
  } catch {
    return undefined;
  }
}

/** The page's place for its own viewport: its size, DPR and scroll. */
function placeOf(view: Window): Pick<ReviewAnchor, "viewport" | "scroll"> {
  return {
    viewport: {
      width: view.innerWidth,
      height: view.innerHeight,
      dpr: view.devicePixelRatio || 1,
    },
    scroll: { x: view.scrollX, y: view.scrollY },
  };
}

/**
 * The words the viewer selected, as a hit: their anchor, and their box in the document's viewport.
 * Empty when nothing is selected.
 */
export function selectionHit(doc: Document): Hit {
  const view = doc.defaultView;
  const anchor = describeSelection(doc);
  if (!anchor?.rect || !view) return {};
  return {
    anchor,
    rect: { ...anchor.rect, x: anchor.rect.x - view.scrollX, y: anchor.rect.y - view.scrollY },
  };
}

/** What is at a point of this document's viewport, every layer, descending into frames. */
export async function hitTest(doc: Document, x: number, y: number): Promise<Hit> {
  const view = doc.defaultView;
  const target = doc.elementFromPoint(x, y);
  if (!target || !view) return {};
  if (target instanceof HTMLIFrameElement) {
    const box = target.getBoundingClientRect();
    const offset = { x: box.left + target.clientLeft, y: box.top + target.clientTop };
    const inner = { x: x - offset.x, y: y - offset.y };
    const selector = frameSelector(target);
    // A frame Mostra serves answers for itself; one of the page's origin is read here.
    const nested =
      (await askFrame<Hit>(target, { type: "hitTest", x: inner.x, y: inner.y })) ??
      (() => {
        const inside = sameOriginDocument(target);
        return inside ? hitTest(inside, inner.x, inner.y) : undefined;
      })();
    const answer = await nested;
    if (answer?.anchor && answer.rect) {
      const rect = { ...answer.rect, x: answer.rect.x + offset.x, y: answer.rect.y + offset.y };
      return {
        anchor: {
          ...answer.anchor,
          frames: [{ selector, served: true }, ...(answer.anchor.frames ?? [])],
          // The top page's own coordinates, so a crop finds the place without the frame's help.
          rect: { ...rect, x: rect.x + view.scrollX, y: rect.y + view.scrollY },
          point: { x: x + view.scrollX, y: y + view.scrollY },
          ...placeOf(view),
        },
        rect,
      };
    }
    // An opaque frame: its coordinates, its selector and the crop say where.
    const rect = {
      x: Math.max(box.left, x - OPAQUE_BOX / 2),
      y: Math.max(box.top, y - OPAQUE_BOX / 2),
      width: Math.min(OPAQUE_BOX, box.width),
      height: Math.min(OPAQUE_BOX, box.height),
    };
    return {
      anchor: {
        selectors: [{ type: "CssSelector", value: selector }],
        frames: [{ selector, served: false }],
        rect: { ...rect, x: rect.x + view.scrollX, y: rect.y + view.scrollY },
        point: { x: x + view.scrollX, y: y + view.scrollY },
        ...placeOf(view),
        label: target.title ? `embedded page "${target.title.slice(0, 60)}"` : "an embedded page",
        // The anchor format (`ReviewAnchor.format`, D194 item 2): an opaque frame's box is its place.
        format: 2,
      },
      rect,
    };
  }
  const anchor = describe(target, { x, y }, anchorProviders());
  const rect = anchor.rect
    ? { ...anchor.rect, x: anchor.rect.x - view.scrollX, y: anchor.rect.y - view.scrollY }
    : (() => {
        const box = target.getBoundingClientRect();
        return { x: box.left, y: box.top, width: box.width, height: box.height };
      })();
  return { anchor, rect };
}

/** Where an anchor is in this document's viewport now, descending into served frames. */
export async function locate(doc: Document, anchor: ReviewAnchor): Promise<Located> {
  const view = doc.defaultView;
  if (!view) return { layer: "none" };
  const [outer, ...rest] = anchor.frames ?? [];
  if (outer) {
    const frame = frameBySelector(doc, outer.selector);
    if (frame && outer.served) {
      const box = frame.getBoundingClientRect();
      const offset = { x: box.left + frame.clientLeft, y: box.top + frame.clientTop };
      // The frame finds its part by its own layers; the outer page's coordinates are left out.
      const {
        rect: _rect,
        point: _point,
        viewport: _viewport,
        scroll: _scroll,
        ...layers
      } = anchor;
      const inner: ReviewAnchor = { ...layers, frames: rest };
      const answer =
        (await askFrame<Located>(frame, { type: "resolve", anchor: inner })) ??
        (await (async () => {
          const inside = sameOriginDocument(frame);
          return inside ? locate(inside, inner) : undefined;
        })());
      if (answer?.rect && answer.layer !== "none" && answer.layer !== "rect") {
        return {
          rect: { ...answer.rect, x: answer.rect.x + offset.x, y: answer.rect.y + offset.y },
          layer: answer.layer,
        };
      }
      // The frame answered that its words, field or part aren't there (or an older anchor's words
      // aren't, which is never placed by its box): no place, never the box where they stood, as
      // on the page itself (D190 item 9, D194 item 6; the review of #405, finding 5).
      if (answer?.layer === "none" && !boxOnly(anchor)) return { layer: "none" };
    }
    // The frame is opaque or its content didn't answer: the anchor's box, if the frame is there.
    if (!anchor.rect) return { layer: "none" };
    return {
      rect: { ...anchor.rect, x: anchor.rect.x - view.scrollX, y: anchor.rect.y - view.scrollY },
      layer: "rect",
    };
  }
  const found = resolveAnchor(doc, anchor, anchorProviders());
  if (!found.rect) return { layer: found.layer };
  return inViewport(view, found);
}

/**
 * Whether an anchor's box is a place of its own: only for one that names no words, field or part
 * of the page, and was written by a release that records the part it is in.
 */
function boxOnly(anchor: ReviewAnchor): boolean {
  const quote = anchor.selectors?.some((selector) => selector.type === "TextQuoteSelector");
  return !quote && !anchor.stable && !anchor.context && !anchor.selection && !olderFormat(anchor);
}

/** Waits for the page to render what a change asked for: two frames, so React has committed. */
function rendered(view: Window): Promise<void> {
  return new Promise((resolve) => {
    const timer = view.setTimeout(resolve, 250);
    view.requestAnimationFrame(() =>
      view.requestAnimationFrame(() => {
        view.clearTimeout(timer);
        resolve();
      }),
    );
  });
}

/**
 * Scrolls an anchor's place to the middle of the viewport; answers whether it was found. A place in
 * a container that isn't shown is shown first, as a person would show it (its tab chosen, its
 * `details` opened, #250), so opening a thread, and its crop, bring the place back.
 */
export async function scrollTo(doc: Document, anchor: ReviewAnchor): Promise<Located> {
  const view = doc.defaultView;
  if (view && anchor.context && (anchor.frames ?? []).length === 0) {
    if (revealContext(doc, anchor.context)) await rendered(view);
  }
  const placed = await locate(doc, anchor);
  if (!view || !placed.rect || placed.layer === "none") return placed;
  const top =
    placed.rect.y + view.scrollY - Math.max(0, (view.innerHeight - placed.rect.height) / 2);
  const left =
    placed.rect.x + view.scrollX - Math.max(0, (view.innerWidth - placed.rect.width) / 2);
  view.scrollTo({ top: Math.max(0, top), left: Math.max(0, left), behavior: "instant" });
  return locate(doc, anchor);
}

/** What the tracker knows of one anchor between measures. */
interface Tracked {
  readonly id: string;
  readonly anchor: ReviewAnchor;
  /** Where it was found, and at which change of the page's text: none yet. */
  found?: Resolved;
  generation?: number;
}

/**
 * What moved since the last measure, least to most: the page scrolled; its size changed; or
 * something on it changed that may show or hide a place (an attribute, an image or a frame that
 * loaded, a box that resized). A change of the page's text is noticed apart, by its generation.
 */
type Moved = "scroll" | "resize" | "change";
const MOVED_ORDER: Readonly<Record<Moved, number>> = { scroll: 0, resize: 1, change: 2 };

/**
 * Keeps telling `report` where each tracked anchor is in the viewport, as the page scrolls,
 * resizes and changes, at most once per animation frame. Returns the function that stops.
 *
 * At rest it does nothing (#392, D194 item 1). An anchor is looked for when tracking starts and
 * again only when the page's text changes (nodes added or removed, text edited), against one copy
 * of that text shared by every anchor; one whose words aren't found isn't looked for again until
 * then. Scrolling and resizing re-read the boxes of the places found (an element, or selected
 * words' range), without searching. An attribute that changes, an image or a frame that loads, a
 * font, a transition's end or a placed element that resizes re-read them too, and look again for
 * places found hidden (a tab not shown, a closed `details`), which may show now. There is no timer.
 */
export function trackAnchors(
  doc: Document,
  anchors: readonly { readonly id: string; readonly anchor: ReviewAnchor }[],
  report: (positions: { id: string; rect?: AnchorRect; layer: AnchorLayer }[]) => void,
): () => void {
  const view = doc.defaultView;
  if (!view || anchors.length === 0) {
    report([]);
    return () => undefined;
  }
  const tracked: Tracked[] = anchors.map(({ id, anchor }) => ({ id, anchor }));
  let scheduled = false;
  let stopped = false;
  let moved: Moved | undefined;
  let last = "";
  // Placed elements that resize move what they hold; the page's own box moves everything.
  const resizes =
    typeof view.ResizeObserver === "function"
      ? new view.ResizeObserver(() => schedule("change"))
      : undefined;
  let observed = new Set<Element>();
  /** Observes the places found, when they changed: observing starts with one callback each. */
  const watchBoxes = (): void => {
    if (!resizes) return;
    const elements = new Set<Element>([doc.documentElement]);
    for (const entry of tracked) {
      const found = entry.found;
      const container = found?.range?.commonAncestorContainer;
      const element =
        found?.element ??
        (container instanceof Element ? container : (container?.parentElement ?? undefined));
      if (element) elements.add(element);
    }
    if (elements.size === observed.size && [...elements].every((element) => observed.has(element)))
      return;
    resizes.disconnect();
    for (const element of elements) resizes.observe(element, { box: "border-box" });
    observed = elements;
  };
  /** Where an anchor's place is now, in the document: its box read again, or none. */
  const boxOf = (found: Resolved): Resolved => {
    if (found.range) {
      return rangeShown(found.range) ? { ...found, rect: rangeRect(found.range) } : HIDDEN_NOW;
    }
    if (found.element && !found.fixed) {
      return found.element.isConnected && found.element.getClientRects().length > 0
        ? { ...found, rect: documentRect(found.element) }
        : HIDDEN_NOW;
    }
    return found;
  };
  const place = async (
    entry: Tracked,
    what: Moved,
    generation: number,
  ): Promise<{ id: string; rect?: AnchorRect; layer: AnchorLayer }> => {
    let where: Located;
    if ((entry.anchor.frames ?? []).length > 0) {
      // A place inside a frame Mostra serves: that frame's agent finds it, from its own text.
      where = await locate(doc, entry.anchor);
    } else {
      let found = entry.found;
      const lookAgain =
        found === undefined ||
        entry.generation !== generation ||
        // A place found hidden may show now; one with no words in this text stays missing.
        (what === "change" && found.layer === "none" && found.hidden === true) ||
        // A stored box scales with the page's width; a provider's box is its own to say.
        (what !== "scroll" && found.fixed === true);
      if (lookAgain) {
        found = resolveAnchor(doc, entry.anchor, anchorProviders());
        entry.found = found;
        entry.generation = generation;
      } else if (found) {
        found = boxOf(found);
        // A tab switched by its attributes alone may leave the panel it hid with a box: the place
        // is in no shown tab or section, so it has none (what resolving it again would say).
        if (
          what !== "scroll" &&
          found.layer !== "none" &&
          entry.anchor.context !== undefined &&
          !contextShown(doc, entry.anchor.context)
        ) {
          found = HIDDEN_NOW;
        }
      }
      where = inViewport(view, found ?? { layer: "none" });
    }
    return {
      id: entry.id,
      ...(where.rect ? { rect: rounded(where.rect) } : {}),
      layer: where.layer,
    };
  };
  const measure = async (): Promise<void> => {
    scheduled = false;
    const what = moved ?? "scroll";
    moved = undefined;
    if (stopped) return;
    const generation = textGeneration(doc);
    const before = tracked.map((entry) => entry.found);
    const positions = await Promise.all(tracked.map((entry) => place(entry, what, generation)));
    if (stopped) return;
    if (tracked.some((entry, index) => entry.found !== before[index])) watchBoxes();
    const text = JSON.stringify(positions);
    if (text === last) return;
    last = text;
    report(positions);
  };
  const schedule = (what: Moved): void => {
    if (stopped) return;
    if (moved === undefined || MOVED_ORDER[what] > MOVED_ORDER[moved]) moved = what;
    if (scheduled) return;
    scheduled = true;
    view.requestAnimationFrame(() => void measure());
  };
  const onScroll = (): void => schedule("scroll");
  const onResize = (): void => schedule("resize");
  const onChange = (): void => schedule("change");
  const stopText = onTextChange(doc, onChange);
  const attributes = new MutationObserver(onChange);
  attributes.observe(doc.documentElement, { subtree: true, attributes: true });
  view.addEventListener("scroll", onScroll, { passive: true, capture: true });
  view.addEventListener("resize", onResize);
  // Images and frames that load late, fonts and transitions move what follows them.
  for (const type of ["load", "transitionend", "animationend"]) {
    doc.addEventListener(type, onChange, { capture: true, passive: true });
  }
  doc.fonts?.addEventListener?.("loadingdone", onChange);
  schedule("change");
  return () => {
    stopped = true;
    stopText();
    attributes.disconnect();
    resizes?.disconnect();
    view.removeEventListener("scroll", onScroll, { capture: true });
    view.removeEventListener("resize", onResize);
    for (const type of ["load", "transitionend", "animationend"]) {
      doc.removeEventListener(type, onChange, { capture: true });
    }
    doc.fonts?.removeEventListener?.("loadingdone", onChange);
  };
}

/** No place now: hidden since it was found. */
const HIDDEN_NOW: Resolved = { layer: "none", hidden: true };

/** A place in the document's coordinates, as the viewport sees it. */
function inViewport(view: Window, found: Resolved): Located {
  if (!found.rect || found.layer === "none") return { layer: "none" };
  return {
    rect: { ...found.rect, x: found.rect.x - view.scrollX, y: found.rect.y - view.scrollY },
    layer: found.layer,
  };
}

/** A rectangle in whole CSS pixels. */
function rounded(rect: AnchorRect): AnchorRect {
  return {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  };
}

/**
 * Answers the nested protocol for this document's parent page: the agent Mostra injects into
 * every HTML page it serves inside an artifact (a served frame) runs it. Only the parent window is
 * answered, at the origin it wrote from.
 */
export function answerParent(): () => void {
  if (window.parent === window) return () => undefined;
  const listener = (event: MessageEvent): void => {
    if (event.source !== window.parent) return;
    const data = event.data as {
      [NESTED]?: string;
      id?: string;
      x?: number;
      y?: number;
      anchor?: ReviewAnchor;
    } | null;
    if (!data || typeof data[NESTED] !== "string" || typeof data.id !== "string") return;
    const reply = (answer: unknown): void =>
      window.parent.postMessage(
        { [NESTED]: "answer", id: data.id, answer },
        event.origin === "null" ? "*" : event.origin,
      );
    if (data[NESTED] === "hitTest" && typeof data.x === "number" && typeof data.y === "number") {
      void hitTest(document, data.x, data.y).then(reply);
    } else if (data[NESTED] === "resolve" && data.anchor) {
      void locate(document, data.anchor).then(reply);
    }
  };
  window.addEventListener("message", listener);
  return () => window.removeEventListener("message", listener);
}

/**
 * How long a selection made without a pointer (the keyboard, a script) holds still before the shell
 * is told of it. One made with a pointer is told as the pointer comes up: it has ended then.
 */
const SELECTION_SETTLE_MS = 150;

/**
 * Follows the words the viewer selects in `doc`: `tell` hears their box in the viewport as it
 * settles, and nothing once the selection ends. Words typed into a
 * field are the viewer's own answer, not the page's, and are never offered.
 */
export function watchSelections(
  doc: Document,
  tell: (rect?: AnchorRect) => void,
  /** Whether a pointer is down in the page as this starts: the drag that made the first selection. */
  pressedAtStart = false,
): void {
  const view = doc.defaultView;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let shown = false;
  // While a pointer is down the viewer is still choosing the words: the shell hears of them once
  // the pointer comes up, so its button stands where the selection ended and stays there while the
  // pointer travels to it.
  let pressed = pressedAtStart;
  const check = (): void => {
    timer = undefined;
    prompt = false;
    if (pressed) return;
    const selection = doc.getSelection();
    const active = doc.activeElement;
    const typing =
      active instanceof HTMLInputElement ||
      active instanceof HTMLTextAreaElement ||
      (active instanceof HTMLElement && active.isContentEditable);
    const range =
      selection && !selection.isCollapsed && selection.rangeCount > 0 && !typing
        ? selection.getRangeAt(0)
        : undefined;
    const box = range && range.toString().trim() !== "" ? range.getBoundingClientRect() : undefined;
    if (box && box.width + box.height > 0) {
      shown = true;
      tell({
        x: Math.round(box.left),
        y: Math.round(box.top),
        width: Math.round(box.width),
        height: Math.round(box.height),
      });
    } else if (shown) {
      shown = false;
      tell();
    }
  };
  // Whether the next check is the one the pointer coming up asked for: a selection change the
  // browser reports after it is the same selection, and doesn't put the check off.
  let prompt = false;
  const later = (): void => {
    if (prompt) return;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(check, SELECTION_SETTLE_MS);
  };
  // At once: the selection the pointer made has ended, and the Comment button appears within
  // 100 ms even on a slow device (D194 item 1).
  const soon = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    prompt = true;
    timer = setTimeout(check, 0);
  };
  doc.addEventListener(
    "pointerdown",
    (event) => {
      if (event.isPrimary) pressed = true;
    },
    { capture: true, passive: true },
  );
  const up = (): void => {
    if (!pressed) return;
    pressed = false;
    soon();
  };
  view?.addEventListener("pointerup", up, { capture: true, passive: true });
  view?.addEventListener("pointercancel", up, { capture: true, passive: true });
  view?.addEventListener("blur", up);
  doc.addEventListener("selectionchange", later);
  // A selection moves with the page under it.
  view?.addEventListener("scroll", () => (shown ? later() : undefined), { passive: true });
  view?.addEventListener("resize", () => (shown ? later() : undefined), { passive: true });
  soon();
}

/** The highlight a crop of selected words draws, as the browser marks a selection. */
const CROP_HIGHLIGHT = "mostra-crop";

/**
 * Marks the words a selection anchor names the way a selection looks, for its crop: exactly those words, part of a line too, where a box would cover whole lines.
 * `false` when the words aren't found or the browser has no CSS Custom Highlight API.
 */
export function highlightSelection(doc: Document, anchor: ReviewAnchor): boolean {
  const view = doc.defaultView as
    | (Window & {
        readonly CSS?: { readonly highlights?: Map<string, unknown> };
        readonly Highlight?: new (...ranges: Range[]) => unknown;
      })
    | null;
  const highlights = view?.CSS?.highlights;
  const Highlight = view?.Highlight;
  const found = anchor.selection ? selectionRange(doc, anchor) : undefined;
  if (!found || !highlights || !Highlight) return false;
  highlights.set(CROP_HIGHLIGHT, new Highlight(found.range));
  const style = doc.createElement("style");
  style.textContent = `::highlight(${CROP_HIGHLIGHT}) { background-color: rgb(35 64 200 / 0.3); }`;
  (doc.head ?? doc.documentElement).append(style);
  return true;
}

/** Whether `element` scrolls along `axis` and has room left to scroll by `delta`. */
function scrolls(element: Element, axis: "x" | "y", delta: number): boolean {
  const style = getComputedStyle(element);
  const overflow = axis === "y" ? style.overflowY : style.overflowX;
  if (overflow !== "auto" && overflow !== "scroll") return false;
  const position = axis === "y" ? element.scrollTop : element.scrollLeft;
  const room =
    axis === "y"
      ? element.scrollHeight - element.clientHeight
      : element.scrollWidth - element.clientWidth;
  return delta < 0 ? position > 0 : position < room - 1;
}

/**
 * Scrolls what is at a point of the viewport by `dx`, `dy` (`mostra/review.scroll`): the nearest
 * element that scrolls that way and has room, else the document, as a wheel would.
 */
export function scrollAt(doc: Document, x: number, y: number, dx: number, dy: number): void {
  const view = doc.defaultView;
  if (!view) return;
  let element: Element | null = doc.elementFromPoint(x, y);
  let left = dx;
  let top = dy;
  while (element && element !== doc.documentElement && element !== doc.body) {
    const byY = top !== 0 && scrolls(element, "y", top);
    const byX = left !== 0 && scrolls(element, "x", left);
    if (byY || byX) {
      element.scrollBy({ left: byX ? left : 0, top: byY ? top : 0, behavior: "instant" });
      if (byY) top = 0;
      if (byX) left = 0;
      if (top === 0 && left === 0) return;
    }
    element = element.parentElement;
  }
  view.scrollBy({ left, top, behavior: "instant" });
}
