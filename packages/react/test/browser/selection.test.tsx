/**
 * Selected words read from around the selection only (MT-12, #392, D194 item 1): the quote, prefix
 * and suffix an anchor keeps are exactly those 1.0.1 read from the whole page's folded text, on
 * pages of every shape (whitespace of every kind, inline elements, scripts and styles, selections
 * from and to element boundaries), so anchors made before and after read alike.
 */
import type { ReviewAnchor } from "@mostra/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { describeSelection } from "../../src/review/anchors.ts";
import { reviewWork } from "../../src/review/text.ts";

afterEach(() => {
  document.body.replaceChildren();
  document.getSelection()?.removeAllRanges();
});

/** 1.0.1's quote of a selection: the whole body folded, character by character. */
function quoteBefore(
  doc: Document,
  range: Range,
): { exact: string; prefix: string; suffix: string } {
  const body = doc.body;
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  let text = "";
  const at: { node: Text; offset: number }[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement?.localName;
    if (parent === "script" || parent === "style" || parent === "noscript") continue;
    const data = (node as Text).data;
    for (let offset = 0; offset < data.length; offset += 1) {
      const char = data[offset] as string;
      if (/\s/.test(char)) {
        if (text === "" || text.endsWith(" ")) continue;
        text += " ";
      } else {
        text += char;
      }
      at.push({ node: node as Text, offset });
    }
  }
  const firstWhere = (holds: (index: number) => boolean): number => {
    let low = 0;
    let high = at.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (holds(middle)) high = middle;
      else low = middle + 1;
    }
    return low;
  };
  const place = (index: number, edge: 0 | 1): number => {
    const point = at[index] as { node: Text; offset: number };
    return range.comparePoint(point.node, point.offset + edge);
  };
  const start = firstWhere((index) => place(index, 0) >= 0);
  const end = firstWhere((index) => place(index, 1) > 0);
  return {
    exact: text.slice(start, end).trim().slice(0, 2048),
    prefix: text.slice(0, start).trimEnd().slice(-32).trimStart(),
    suffix: text.slice(end).trimStart().slice(0, 32).trimEnd(),
  };
}

/** A seeded generator, so a failure names a page that can be made again. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
}

const PIECES = ["plan", "the", "pins", "keeps", "sidebar", "fold", "Yes", "No", "1,200", "€40"];
const SPACES = [" ", "  ", "\n", "\t", "\u00a0", " \n  ", ""];

/** A page of blocks, inline elements, scripts and styles, its text and whitespace of every kind. */
function page(random: () => number): void {
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
  const words = (count: number): string =>
    Array.from({ length: count }, () => `${pick(SPACES)}${pick(PIECES)}`).join("") + pick(SPACES);
  const blocks: string[] = [];
  for (let block = 0; block < 12; block += 1) {
    const inner: string[] = [];
    for (let part = 0; part < 4; part += 1) {
      const roll = random();
      if (roll < 0.15) inner.push(`<b>${words(2)}</b>`);
      else if (roll < 0.25) inner.push(`<i>${words(1)}<span>${words(2)}</span></i>`);
      else if (roll < 0.3)
        inner.push(`<script>var x = "${pick(PIECES)} ${pick(PIECES)}";</script>`);
      else if (roll < 0.33) inner.push(`<style>.x { content: "${pick(PIECES)}" }</style>`);
      else if (roll < 0.36) inner.push("<span></span>");
      else inner.push(words(3));
    }
    const tag = pick(["p", "div", "li", "h3"]);
    blocks.push(`<${tag}>${inner.join("")}</${tag}>${pick(SPACES)}`);
  }
  document.body.innerHTML = `${pick(SPACES)}<main>${blocks.join("")}</main>${pick(SPACES)}`;
}

/** Every boundary point a selection can take: in each text node, and between each node's children. */
function points(): { node: Node; offset: number }[] {
  const all: { node: Node; offset: number }[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ALL);
  for (let node: Node | null = document.body; node; node = walker.nextNode()) {
    const length =
      node.nodeType === Node.TEXT_NODE ? (node as Text).length : node.childNodes.length;
    for (let offset = 0; offset <= length; offset += 1) all.push({ node, offset });
  }
  return all;
}

describe("selected words read from around them (D194 item 1)", () => {
  it("keep the quote, prefix and suffix 1.0.1 read from the whole page", () => {
    let compared = 0;
    for (let seed = 1; seed <= 40; seed += 1) {
      const random = seeded(seed);
      page(random);
      const all = points();
      for (let pick = 0; pick < 25; pick += 1) {
        const a = all[Math.floor(random() * all.length)] as { node: Node; offset: number };
        const b = all[Math.floor(random() * all.length)] as { node: Node; offset: number };
        const range = document.createRange();
        range.setStart(a.node, a.offset);
        range.setEnd(a.node, a.offset);
        if (range.comparePoint(b.node, b.offset) >= 0) range.setEnd(b.node, b.offset);
        else range.setStart(b.node, b.offset);
        const selection = document.getSelection() as Selection;
        selection.removeAllRanges();
        selection.addRange(range);
        const expected = quoteBefore(document, selection.getRangeAt(0));
        const anchor = describeSelection(document) as ReviewAnchor | undefined;
        if (expected.exact === "") {
          expect(anchor, `seed ${seed}, pick ${pick}`).toBeUndefined();
          continue;
        }
        const quote = anchor?.selectors?.find((selector) => selector.type === "TextQuoteSelector");
        expect(quote, `seed ${seed}, pick ${pick}`).toEqual({
          type: "TextQuoteSelector",
          exact: expected.exact,
          ...(expected.prefix !== "" ? { prefix: expected.prefix } : {}),
          ...(expected.suffix !== "" ? { suffix: expected.suffix } : {}),
        });
        compared += 1;
      }
    }
    // Most picks select words: the comparison isn't vacuous.
    expect(compared).toBeGreaterThan(500);
  });

  it("read the selection's surroundings, not the page, on a long page", () => {
    const main = document.createElement("main");
    for (let index = 0; index < 2_000; index += 1) {
      const p = document.createElement("p");
      p.textContent = `Paragraph ${index} keeps its words where they were written, line after line.`;
      main.append(p);
    }
    document.body.replaceChildren(main);
    const node = main.children[1_000]?.firstChild as Text;
    const range = document.createRange();
    range.setStart(node, 15);
    range.setEnd(node, 30);
    document.getSelection()?.addRange(range);
    const expected = quoteBefore(document, range);
    const { folds } = reviewWork;
    const anchor = describeSelection(document) as ReviewAnchor;
    expect(anchor.selectors?.[1]).toEqual({ type: "TextQuoteSelector", ...expected });
    // The page's whole text isn't read for a selection.
    expect(reviewWork.folds).toBe(folds);
  });
});
