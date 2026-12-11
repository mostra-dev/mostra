/// <reference lib="dom" />
/**
 * The page's text, as the review layer searches it for quotes (MT-12, #392, D194 item 1): read
 * once per change of that text and shared by every anchor, never once per anchor per measure.
 *
 * The text is kept without its whitespace (`dense`). A quote is compared without its spaces too,
 * because where the spaces fall depends on how the text was read: an element's quote was taken
 * from `innerText`, which puts a line break between blocks that `textContent` runs together
 * ("Question 3 Yes No" against "Question 3YesNo"), and a selection's from the folded text nodes.
 * The map back to the page holds one entry per text node, where its text starts, never one object
 * per character; a character's place inside its node is found by reading that node alone.
 *
 * The text changes only when nodes or their text do (`childList`, `characterData`): an observer
 * counts those changes, so a reader knows whether the text it holds is still the page's, and the
 * anchor tracker learns when to search again. Records not yet delivered are taken on every read,
 * so a change made just before a read is never missed.
 *
 * ```ts
 * const text = readText(document);           // folded at most once per change of the text
 * const at = text.dense.indexOf("keepsitspins");
 * const range = denseRange(text, at, at + 12); // the words in the page, as a Range
 * ```
 */

/** The page's text without whitespace, and where each text node's part of it starts. */
export interface PageText {
  /** Which change of the page's text this is: it moves whenever nodes or their text change. */
  readonly generation: number;
  /**
   * Every character of the page's text nodes but whitespace, in document order and in lower case
   * ({@link comparable}): compare quotes with it through `comparable`.
   */
  readonly dense: string;
  /** The text nodes read, in document order (none inside `script`, `style` or `noscript`). */
  readonly nodes: readonly Text[];
  /** Where each node's characters start in `dense`; one more entry ends the last node. */
  readonly starts: Int32Array;
}

/** A whitespace character, as the review layer folds and drops them. */
const SPACE = /\s/;

/** Everything but whitespace. */
export function withoutSpaces(text: string): string {
  return text.replace(/\s+/g, "");
}

/**
 * Lower case, character for character: a character whose lower case is longer keeps its own case,
 * so offsets in the result are offsets in the text.
 */
function lowerInPlace(text: string): string {
  const lower = text.toLowerCase();
  // Lower case only ever grows a character: the same length means none did.
  if (lower.length === text.length) return lower;
  let out = "";
  for (const char of text) {
    const one = char.toLowerCase();
    out += one.length === char.length ? one : char;
  }
  return out;
}

/**
 * A quote's text as the page's `dense` text is compared: without whitespace, and without case,
 * since a quote read through `innerText` (anchors before 1.0.2) took CSS's `text-transform`
 * (`uppercase`) that the page's text nodes don't have (the review of #405, finding 2).
 */
export function comparable(text: string): string {
  return lowerInPlace(withoutSpaces(text));
}

/** Whether a text node is read: text inside a script, a style or `noscript` isn't the page's. */
export function readable(node: Node): boolean {
  const parent = node.parentElement?.localName;
  return parent !== "script" && parent !== "style" && parent !== "noscript";
}

/** The filter that reads only {@link readable} text nodes. */
const TEXT_FILTER: NodeFilter = {
  acceptNode: (node) => (readable(node) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
};

/** A walker over the readable text nodes under `root`. */
export function textWalker(root: Node): TreeWalker {
  const doc = root.ownerDocument ?? (root as Document);
  return doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, TEXT_FILTER);
}

/** What the review layer keeps per document: its text's changes, and the text last read. */
interface Watch {
  generation: number;
  text?: PageText;
  readonly observer: MutationObserver;
  readonly listeners: Set<() => void>;
}

const watches = new WeakMap<Document, Watch>();

/**
 * The review layer's work, counted: how many times a page's whole text was read (`folds`), an
 * anchor was looked for from scratch (`resolves`) and a quote was searched for in the text
 * (`searches`). Tests hold the tracker to its budget with these (D194 item 1): no work at rest.
 */
export const reviewWork = { folds: 0, resolves: 0, searches: 0 };

/** Notes a batch of the observer's records: any of them is a change of the text. */
function changed(watch: Watch, records: readonly MutationRecord[]): void {
  if (records.length === 0) return;
  watch.generation += 1;
  for (const listener of watch.listeners) listener();
}

function watchOf(doc: Document): Watch {
  let watch = watches.get(doc);
  if (watch) return watch;
  const created: Watch = {
    generation: 0,
    listeners: new Set(),
    observer: new MutationObserver((records) => changed(created, records)),
  };
  created.observer.observe(doc, { subtree: true, childList: true, characterData: true });
  watches.set(doc, created);
  watch = created;
  return watch;
}

/** The generation of the page's text now, counting changes whose records are still queued. */
export function textGeneration(doc: Document): number {
  const watch = watchOf(doc);
  changed(watch, watch.observer.takeRecords());
  return watch.generation;
}

/**
 * Calls `listener` after each change of the page's text (nodes added, removed or their text
 * changed); returns the function that stops. Attribute changes aren't text changes.
 */
export function onTextChange(doc: Document, listener: () => void): () => void {
  const watch = watchOf(doc);
  watch.listeners.add(listener);
  return () => watch.listeners.delete(listener);
}

/** The page's text now: the copy read at this generation, or read once more if it changed. */
export function readText(doc: Document): PageText {
  const generation = textGeneration(doc);
  const watch = watchOf(doc);
  if (watch.text?.generation === generation) return watch.text;
  reviewWork.folds += 1;
  const root = doc.body ?? doc.documentElement;
  const nodes: Text[] = [];
  const parts: string[] = [];
  const starts: number[] = [];
  let length = 0;
  const walker = textWalker(root);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const part = withoutSpaces((node as Text).data);
    nodes.push(node as Text);
    starts.push(length);
    parts.push(part);
    length += part.length;
  }
  starts.push(length);
  const text: PageText = {
    generation,
    dense: lowerInPlace(parts.join("")),
    nodes,
    starts: Int32Array.from(starts),
  };
  watch.text = text;
  return text;
}

/** The index of the node holding dense character `at`: the last whose start is at or before it. */
function nodeIndexAt(text: PageText, at: number): number {
  let low = 0;
  let high = text.nodes.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((text.starts[middle] as number) <= at) low = middle;
    else high = middle - 1;
  }
  // The last of the nodes starting there: those before it, whitespace alone, hold nothing.
  return low;
}

/** Where in its node's own text the `skip`-th character that isn't whitespace stands. */
function rawOffset(data: string, skip: number): number {
  let seen = 0;
  for (let offset = 0; offset < data.length; offset += 1) {
    if (SPACE.test(data[offset] as string)) continue;
    if (seen === skip) return offset;
    seen += 1;
  }
  return data.length;
}

/** The page's characters `from` to `to` (dense offsets, `to` excluded), as a Range. */
export function denseRange(text: PageText, from: number, to: number): Range | undefined {
  if (from < 0 || to <= from || to > text.dense.length) return undefined;
  const first = nodeIndexAt(text, from);
  const last = nodeIndexAt(text, to - 1);
  const startNode = text.nodes[first];
  const endNode = text.nodes[last];
  if (!startNode || !endNode || !startNode.isConnected || !endNode.isConnected) return undefined;
  const range = (startNode.ownerDocument as Document).createRange();
  range.setStart(startNode, rawOffset(startNode.data, from - (text.starts[first] as number)));
  range.setEnd(endNode, rawOffset(endNode.data, to - 1 - (text.starts[last] as number)) + 1);
  return range;
}

/**
 * Where an element's text is in the page's dense text: from its first readable text node's start
 * to its last one's end; `undefined` when it holds no text the page reads.
 */
export function denseSpan(text: PageText, element: Element): [number, number] | undefined {
  const doc = element.ownerDocument;
  const inside = doc.createRange();
  inside.selectNodeContents(element);
  // The first node not before the element's contents, and the first after them.
  const firstFrom = (holds: (index: number) => boolean): number => {
    let low = 0;
    let high = text.nodes.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (holds(middle)) high = middle;
      else low = middle + 1;
    }
    return low;
  };
  // Read at this generation, every node is still in the page: any removal is a change of the text.
  const place = (index: number): number => inside.comparePoint(text.nodes[index] as Text, 0);
  const first = firstFrom((index) => place(index) >= 0);
  const after = firstFrom((index) => place(index) > 0);
  if (after <= first) return undefined;
  return [text.starts[first] as number, text.starts[after] as number];
}
