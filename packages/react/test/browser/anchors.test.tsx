/**
 * An anchor's layers and the order they resolve in (RV-02, D183 item 6), in a real browser: a
 * comment's anchor keeps every layer that applies, and each layer taken away leaves the next to
 * find the place: an anchor provider's data, the `data-review-id`, the CSS selector checked by its
 * text quote, the text quote alone, then the box.
 */
import type { ReviewAnchor } from "@mostra/protocol";
import { afterEach, describe, expect, it } from "vitest";
import {
  contextShown,
  describe as describeAnchor,
  describeSelection,
  resolveAnchor,
  revealContext,
} from "../../src/review/anchors.ts";
import { BUILT_IN_PROVIDERS } from "../../src/review/providers.ts";

afterEach(() => {
  document.body.replaceChildren();
});

/** A small page: a section with a review ID around a heading and two paragraphs. */
function page(): HTMLElement {
  document.body.innerHTML = `
    <main>
      <section data-review-id="plan">
        <h2>Spring plan</h2>
        <p id="first">The sidebar keeps its pins above the fold.</p>
        <p>Recents move under projects.</p>
      </section>
      <div data-seat="B2" style="width: 120px; height: 40px">Seat B2</div>
    </main>`;
  return document.getElementById("first") as HTMLElement;
}

describe("an anchor's layers (RV-02)", () => {
  it("records every layer that applies", () => {
    const target = page();
    const anchor = describeAnchor(target, { x: 10, y: 10 }, BUILT_IN_PROVIDERS);
    expect(anchor.reviewId).toBe("plan");
    expect(anchor.selectors?.map((selector) => selector.type)).toEqual(
      expect.arrayContaining(["CssSelector", "TextQuoteSelector"]),
    );
    expect(anchor.rect?.width).toBeGreaterThan(0);
    expect(anchor.viewport?.width).toBe(window.innerWidth);
    expect(anchor.point).toEqual({ x: 10, y: 10 });
  });

  it("resolves in order, each layer taken away leaving the next", () => {
    const target = page();
    const anchor = describeAnchor(target, undefined, BUILT_IN_PROVIDERS);
    const seats = {
      id: "seats",
      kind: "seat",
      serialize: () => undefined,
      resolve: ({ anchor: data, root }: { anchor: Record<string, unknown>; root: Element }) => {
        const seat = root.querySelector(`[data-seat="${String(data["seat"])}"]`);
        return seat ? { element: seat } : undefined;
      },
    };
    const withProvider: ReviewAnchor = {
      ...anchor,
      provider: { id: "seats", kind: "seat", data: { seat: "B2" } },
    };

    // 1. The provider's data, first.
    const byProvider = resolveAnchor(document, withProvider, [seats]);
    expect(byProvider.layer).toBe("provider");
    expect(byProvider.element?.getAttribute("data-seat")).toBe("B2");

    // 2. Its provider gone: the review ID finds the section.
    const byId = resolveAnchor(document, withProvider, []);
    expect(byId.layer).toBe("reviewId");
    expect(byId.element?.getAttribute("data-review-id")).toBe("plan");

    // 3. The review ID gone from the page: the CSS selector, its text quote agreeing.
    document.querySelector("[data-review-id]")?.removeAttribute("data-review-id");
    const bySelector = resolveAnchor(document, anchor, []);
    expect(bySelector.layer).toBe("selector");
    expect(bySelector.element).toBe(target);

    // 4. The paragraph moved (another element at its selector): the text quote finds it.
    const moved = document.createElement("p");
    moved.textContent = "A new first paragraph.";
    target.before(moved);
    target.removeAttribute("id");
    moved.id = "first";
    const byQuote = resolveAnchor(document, anchor, []);
    expect(byQuote.layer).toBe("text");
    expect(byQuote.element).toBe(target);

    // 5. Its words changed too: no place. The box it was made on now holds other content, and a
    // pin there would point at it (MT-09, #250, D190: this step drew the box before).
    target.textContent = "Something else entirely.";
    expect(resolveAnchor(document, anchor, []).layer).toBe("none");

    // 6. An anchor that names no text, field or container (a point on a drawing): the box.
    const { selectors: _selectors, ...pointed } = anchor;
    const byRect = resolveAnchor(document, { ...pointed, reviewId: "gone" }, []);
    expect(byRect.layer).toBe("rect");
    expect(byRect.rect?.width).toBeCloseTo(anchor.rect?.width ?? 0, 0);

    // 7. Nothing left: no place, and the thread stays listed by the shell.
    const { rect: _rect, ...bare } = { ...anchor, selectors: [] };
    expect(resolveAnchor(document, { ...bare, reviewId: "gone" }, []).layer).toBe("none");
  });
});

/**
 * Tabs as Base UI renders them: each tab a button naming its panel, the panel labelled by its tab,
 * generated IDs on both, and only the chosen panel in the page (`keepMounted` off). `choose` swaps
 * the panel, as the library does on a press.
 */
function tabs(): { choose(index: number): void; panel(): Element } {
  const labels = ["Found", "Round 1", "Round 2"];
  document.body.innerHTML = `
    <main>
      <div role="tablist">
        ${labels
          .map(
            (label, index) =>
              `<button role="tab" id="base-ui-_r_${String(index)}_" aria-controls="base-ui-_r_p${String(index)}_" aria-selected="${String(index === 0)}">${label}</button>`,
          )
          .join("")}
      </div>
      <div id="panels"></div>
    </main>`;
  const panels = document.getElementById("panels") as HTMLElement;
  let renders = 0;
  const choose = (index: number): void => {
    renders += 1;
    for (const [at, tab] of [...document.querySelectorAll('[role="tab"]')].entries()) {
      tab.setAttribute("aria-selected", String(at === index));
    }
    // Each render's panel gets a new generated ID, as `useId` gives a new tree.
    const questions = [1, 2, 3]
      .map(
        (n) =>
          `<fieldset><legend>Question ${String(n)} of ${labels[index] ?? ""}</legend>
             <label><input type="radio" name="t${String(index)}.q${String(n)}" value="yes"> Yes</label>
             <label><input type="radio" name="t${String(index)}.q${String(n)}" value="no"> No</label>
           </fieldset>`,
      )
      .join("");
    panels.innerHTML = `<div role="tabpanel" id="base-ui-_r_${String(40 + renders)}_" aria-labelledby="base-ui-_r_${String(index)}_"><div><div>${questions}</div></div></div>`;
  };
  for (const [index, tab] of [...document.querySelectorAll('[role="tab"]')].entries()) {
    tab.addEventListener("click", () => choose(index));
  }
  choose(0);
  return { choose, panel: () => panels.querySelector('[role="tabpanel"]') as Element };
}

describe("comments inside tabs and other hidden parts (MT-09, #250)", () => {
  it("never take a generated ID into the CSS path", () => {
    for (const id of [":r1:", "«r2»", "_r_3_", "base-ui-_r_6_", "radix-_r_7_", "radix-:r8:"]) {
      document.body.innerHTML = `<main><div id="${id}"><div><p>Point here</p></div></div></main>`;
      const value = describeAnchor(document.querySelector("p") as Element, undefined, [])
        .selectors?.[0];
      expect(value?.type).toBe("CssSelector");
      expect(value?.type === "CssSelector" ? value.value : "").not.toContain(id);
    }
    document.body.innerHTML = `<main><div id="plan"><p>Point here</p></div></main>`;
    const own = describeAnchor(document.querySelector("p") as Element, undefined, [])
      .selectors?.[0];
    expect(own?.type === "CssSelector" ? own.value : "").toBe("#plan > p");
  });

  it("keep their tab and field, draw no place on another tab, and come back with their tab", () => {
    const page = tabs();
    page.choose(1);
    const question = page.panel().querySelectorAll("fieldset")[2] as Element;
    const anchor = describeAnchor(question, undefined, []);
    expect(anchor.context).toEqual({ kind: "tab", label: "Round 1", index: 1 });
    expect(anchor.stable).toEqual({ kind: "field", id: "t1.q3", tag: "fieldset", up: 2 });
    const css = anchor.selectors?.find((selector) => selector.type === "CssSelector");
    expect(css?.type === "CssSelector" ? css.value : "").not.toContain("base-ui");
    expect(resolveAnchor(document, anchor, []).element).toBe(question);

    // Another tab: its third question stands where this one stood, and gets no pin.
    page.choose(2);
    expect(resolveAnchor(document, anchor, []).layer).toBe("none");
    expect(contextShown(document, anchor.context as NonNullable<ReviewAnchor["context"]>)).toBe(
      false,
    );

    // Shown again, as a person would show it: the same question, in a new render of its panel.
    expect(revealContext(document, anchor.context as NonNullable<ReviewAnchor["context"]>)).toBe(
      true,
    );
    const again = resolveAnchor(document, anchor, []);
    expect(again.element?.querySelector("legend")?.textContent).toBe("Question 3 of Round 1");
    expect(again.element).not.toBe(question);
    // The field alone finds the same question: the page's own name for it, whatever its path.
    const byField = resolveAnchor(
      document,
      { stable: anchor.stable as NonNullable<ReviewAnchor["stable"]> },
      [],
    );
    expect(byField.element).toBe(again.element);
    // Already shown: nothing to do.
    expect(revealContext(document, anchor.context as NonNullable<ReviewAnchor["context"]>)).toBe(
      false,
    );
  });

  it("an older anchor through a generated ID finds its place or none, never another tab's", () => {
    const page = tabs();
    page.choose(1);
    // What a comment made before this release kept: a path through the panel's generated ID.
    const old: ReviewAnchor = {
      selectors: [
        {
          type: "CssSelector",
          value: `#${CSS.escape(page.panel().id)} > div > div > fieldset:nth-of-type(3)`,
        },
        { type: "TextQuoteSelector", exact: "Question 3 of Round 1 Yes No" },
      ],
      rect: { x: 8, y: 200, width: 300, height: 60 },
    };
    // Its path through a generated ID is ignored (D194 item 2): its words, which stand once with
    // all their surrounding text, are its place.
    const found = resolveAnchor(document, old, []);
    expect(found.layer).toBe("text");
    expect(found.element).toBe(page.panel().querySelectorAll("fieldset")[2]);
    page.choose(2);
    expect(resolveAnchor(document, old, []).layer).toBe("none");
  });

  it("keep a details' summary or a part the page names, and open the details again", () => {
    document.body.innerHTML = `
      <main>
        <details><summary>Older rounds</summary><p data-mostra-anchor="old-note">Kept for the record.</p></details>
        <section data-mostra-context="Appendix" hidden><p>An appendix line.</p></section>
      </main>`;
    const note = document.querySelector("p") as Element;
    (document.querySelector("details") as HTMLDetailsElement).open = true;
    const anchor = describeAnchor(note, undefined, []);
    expect(anchor.context).toEqual({ kind: "details", label: "Older rounds" });
    expect(anchor.stable).toEqual({ kind: "anchor", id: "old-note" });
    (document.querySelector("details") as HTMLDetailsElement).open = false;
    expect(resolveAnchor(document, anchor, []).layer).toBe("none");
    expect(revealContext(document, anchor.context as NonNullable<ReviewAnchor["context"]>)).toBe(
      true,
    );
    expect(resolveAnchor(document, anchor, []).element).toBe(note);

    const line = document.querySelectorAll("p")[1] as Element;
    const named = describeAnchor(line, undefined, []);
    expect(named.context).toEqual({ kind: "named", label: "Appendix" });
    expect(resolveAnchor(document, named, []).layer).toBe("none");
  });
});

describe("the page's own names for a place, after the review of #341 (MT-09)", () => {
  it("find again the option commented on, never the group's first (finding 1)", () => {
    document.body.innerHTML = `
      <fieldset><legend>Which day?</legend>
        <label><input type="radio" name="day" value="tue"> Tuesday</label>
        <label><input type="radio" name="day" value="wed"> Wednesday</label>
        <label><input type="radio" name="day" value="thu"> Thursday</label>
      </fieldset>`;
    const wednesday = document.querySelectorAll("input")[1] as Element;
    const anchor = describeAnchor(wednesday, undefined, []);
    expect(anchor.stable).toEqual({ kind: "field", id: "day", value: "wed", index: 1 });
    // The page's structure changes, so the CSS path finds nothing: the field's own name still does.
    const moved: ReviewAnchor = { ...anchor, selectors: [{ type: "CssSelector", value: "#gone" }] };
    expect(resolveAnchor(document, moved, []).element).toBe(wednesday);
    // The option is gone: no place, never another option.
    wednesday.closest("label")?.remove();
    expect(resolveAnchor(document, moved, []).layer).toBe("none");
  });

  it("find again the element commented on around a field, never a larger one (finding 2)", () => {
    document.body.innerHTML = `
      <div class="page"><div class="card"><div class="question">
        <p>How was the week?</p><input name="week" />
      </div></div></div>`;
    const question = document.querySelector(".question") as Element;
    const anchor = describeAnchor(question, undefined, []);
    expect(anchor.stable).toEqual({ kind: "field", id: "week", tag: "div", up: 1 });
    expect(resolveAnchor(document, anchor, []).element).toBe(question);
    const card = document.querySelector(".card") as Element;
    const cardAnchor = describeAnchor(card, undefined, []);
    expect(cardAnchor.stable).toEqual({ kind: "field", id: "week", tag: "div", up: 2 });
    expect(resolveAnchor(document, cardAnchor, []).element).toBe(card);
    // Without its path, the field's own name still names the question, not the page around it.
    const moved: ReviewAnchor = { ...anchor, selectors: [] };
    expect(resolveAnchor(document, moved, []).element).toBe(question);
  });

  it("keep a closed details' own summary where it is shown (finding 8)", () => {
    document.body.innerHTML = `
      <main><details><summary>Older rounds</summary><p>Kept.</p></details></main>`;
    const summary = document.querySelector("summary") as Element;
    const details = document.querySelector("details") as Element;
    for (const element of [summary, details]) {
      const anchor = describeAnchor(element, undefined, []);
      expect(anchor.context).toBeUndefined();
      expect(resolveAnchor(document, anchor, []).element).toBe(element);
    }
    // Inside an enclosing tab, its context is that tab's.
    document.body.innerHTML = `
      <div role="tablist"><button role="tab" id="t1">Round 1</button></div>
      <div role="tabpanel" aria-labelledby="t1"><details><summary>Notes</summary></details></div>`;
    const inTab = describeAnchor(document.querySelector("summary") as Element, undefined, []);
    expect(inTab.context).toEqual({ kind: "tab", label: "Round 1", index: 0 });
  });
});

/** Selects the words `words` inside `element`'s first text. */
function select(element: Element, words: string): void {
  const node = element.firstChild as Text;
  const start = node.data.indexOf(words);
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, start + words.length);
  const selection = document.getSelection() as Selection;
  selection.removeAllRanges();
  selection.addRange(range);
}

describe("selected words (WP-20, after Mirza's review)", () => {
  it("anchor as the words themselves, found again as those words, inside their element or anywhere", () => {
    const target = page();
    select(target, "keeps its pins");
    const anchor = describeSelection(document) as ReviewAnchor;
    expect(anchor.selection).toBe(true);
    expect(anchor.reviewId).toBe("plan");
    const quote = anchor.selectors?.find((selector) => selector.type === "TextQuoteSelector");
    expect(quote).toMatchObject({
      exact: "keeps its pins",
      prefix: expect.stringContaining("sidebar"),
    });
    // The box is the words', narrower than their paragraph.
    const paragraph = target.getBoundingClientRect();
    expect(anchor.rect?.width).toBeLessThan(paragraph.width);
    expect(anchor.rect?.width).toBeGreaterThan(0);
    // Found again as those words: their own box, before the review ID's section.
    const again = resolveAnchor(document, anchor, BUILT_IN_PROVIDERS);
    expect(again.layer).toBe("selector");
    expect(Math.round(again.rect?.width ?? 0)).toBe(Math.round(anchor.rect?.width ?? -1));
    // Words moved to another element, whitespace changed: still found, as text in the page.
    document.body.innerHTML = `<main><p>Our   sidebar
      keeps its pins above the fold, the plan says.</p></main>`;
    const moved = resolveAnchor(document, anchor, BUILT_IN_PROVIDERS);
    expect(moved.layer).toBe("text");
    expect(moved.rect?.width).toBeGreaterThan(0);
    // The words in two places: the one whose context matches.
    document.body.innerHTML = `<main><p id="a">Other keeps its pins too.</p>
      <p id="b">The sidebar keeps its pins above the fold.</p></main>`;
    const twice = resolveAnchor(document, anchor, BUILT_IN_PROVIDERS);
    expect(twice.element?.closest("p")?.id).toBe("b");
  });

  it("describe nothing without a selection", () => {
    page();
    document.getSelection()?.removeAllRanges();
    expect(describeSelection(document)).toBeUndefined();
  });
});
