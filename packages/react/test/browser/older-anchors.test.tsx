/**
 * Comments made before 0.24.0, and anchors whose format is unknown, never pin on the wrong place
 * (MT-12, D194 item 2). The anchors below are what 0.23.0's own review layer wrote on this page,
 * a questionnaire in tabs as Base UI renders them (generated IDs, only the chosen panel in the
 * page) with words that repeat across tabs: read now, each is placed only where its words stand
 * once with all their recorded surrounding text, else nowhere. 1.0.1 put three of them on other
 * tabs' words (#250's "The trailer" among them). Newer anchors keep a pin through an edit nearby,
 * and words that repeat never take a pin whose own sentence is gone.
 */
import type { ReviewAnchor } from "@mostra/protocol";
import { useId, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import {
  describe as describeAnchor,
  describeSelection,
  resolveAnchor,
} from "../../src/review/anchors.ts";

const TABS = ["Found", "Round 1", "Round 2", "Notes"] as const;

function Panel(props: { readonly name: string }) {
  if (props.name === "Notes") {
    return (
      <div>
        <h3>The trailer</h3>
        <p>Cut it to ninety seconds and lead with the city at night.</p>
      </div>
    );
  }
  return (
    <div>
      {[1, 2, 3].map((n) => (
        <fieldset key={n}>
          <legend>{`${props.name}, question ${n}`}</legend>
          <label>
            <input type="radio" name={`${props.name}.q${n}`} value="yes" />
            Yes
          </label>
          <label>
            <input type="radio" name={`${props.name}.q${n}`} value="no" />
            No
          </label>
        </fieldset>
      ))}
    </div>
  );
}

let choose: (name: string) => void = () => undefined;

/** Tabs as Base UI renders them: generated IDs, only the chosen panel in the page. */
function Tabs() {
  const [chosen, setChosen] = useState<string>("Found");
  choose = (name) => flushSync(() => setChosen(name));
  const base = useId();
  return (
    <main>
      <p>The first round found the plan sound. The trailer is next, after the dates.</p>
      <div role="tablist">
        {TABS.map((name, index) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`base-ui-${base}-tab-${index}`}
            aria-selected={chosen === name}
            onClick={() => setChosen(name)}
          >
            {name}
          </button>
        ))}
      </div>
      {TABS.map((name, index) =>
        chosen === name ? <PanelBox key={name} name={name} index={index} base={base} /> : null,
      )}
      <p>Answers are due Friday. Yes, all of them.</p>
    </main>
  );
}

function PanelBox(props: { readonly name: string; readonly index: number; readonly base: string }) {
  const own = useId();
  return (
    <div
      role="tabpanel"
      id={`base-ui-${own}`}
      aria-labelledby={`base-ui-${props.base}-tab-${props.index}`}
    >
      <div>
        <Panel name={props.name} />
      </div>
    </div>
  );
}

/** What 0.23.0's review layer wrote for comments made on this page (its quotes and paths). */
const WRITTEN_BY_0_23: Readonly<Record<string, ReviewAnchor>> = {
  "the third question of Round 1 (clicked)": {
    selectors: [
      { type: "CssSelector", value: "#base-ui-_r_2_ > div > div > fieldset:nth-of-type(3)" },
      { type: "TextQuoteSelector", exact: "Round 1, question 3 YesNo" },
    ],
  },
  "its Yes (clicked)": {
    selectors: [
      {
        type: "CssSelector",
        value: "#base-ui-_r_2_ > div > div > fieldset:nth-of-type(3) > label:nth-of-type(1)",
      },
      // 0.23.0 took the surrounding text from the words' first place in the page: question 1's.
      {
        type: "TextQuoteSelector",
        exact: "Yes",
        prefix: "1Round 2NotesRound 1, question 1",
        suffix: "NoRound 1, question 2YesNoRound ",
      },
    ],
  },
  "its Yes (selected)": {
    selection: true,
    selectors: [
      {
        type: "CssSelector",
        value: "#base-ui-_r_2_ > div > div > fieldset:nth-of-type(3) > label:nth-of-type(1)",
      },
      {
        type: "TextQuoteSelector",
        exact: "Yes",
        prefix: "estion 2YesNoRound 1, question 3",
        suffix: "NoAnswers are due Friday. Yes, a",
      },
    ],
  },
  "The trailer in Notes (selected, #250)": {
    selection: true,
    selectors: [
      { type: "CssSelector", value: "#base-ui-_r_3_ > div > div > h3" },
      {
        type: "TextQuoteSelector",
        exact: "The trailer",
        prefix: "e dates.FoundRound 1Round 2Notes",
        suffix: "Cut it to ninety seconds and lea",
      },
    ],
  },
  "the Notes heading (clicked)": {
    selectors: [
      { type: "CssSelector", value: "#base-ui-_r_3_ > div > div > h3" },
      {
        type: "TextQuoteSelector",
        exact: "The trailer",
        prefix: "rst round found the plan sound. ",
        suffix: " is next, after the dates.FoundR",
      },
    ],
  },
  // A path through the page's structure, no generated ID: it names Round 2's Yes when that tab
  // is shown, which 1.0.1 took.
  "a Yes by its structural path (clicked)": {
    selectors: [
      {
        type: "CssSelector",
        value:
          "html > body > div > main > div:nth-of-type(2) > div > div > fieldset:nth-of-type(3) > label:nth-of-type(1)",
      },
      {
        type: "TextQuoteSelector",
        exact: "Yes",
        prefix: "1Round 2NotesRound 1, question 1",
        suffix: "NoRound 1, question 2YesNoRound ",
      },
    ],
  },
};

/** Where each anchor is with each tab shown: the text of its place, or none. */
const RIGHT: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "the third question of Round 1 (clicked)": { "Round 1": "Round 1, question 3YesNo" },
  "its Yes (clicked)": {},
  "its Yes (selected)": { "Round 1": "Yes in Round 1, question 3" },
  "The trailer in Notes (selected, #250)": { Notes: "The trailer in the heading" },
  "the Notes heading (clicked)": {},
  "a Yes by its structural path (clicked)": {},
};

let root: Root | undefined;
afterEach(() => {
  root?.unmount();
  root = undefined;
  document.body.replaceChildren();
});

/** The place a resolved anchor names, in words a test can compare. */
function placeOf(found: ReturnType<typeof resolveAnchor>): string | undefined {
  if (found.layer === "none") return undefined;
  const element = found.element as Element;
  if (element.localName === "h3") return "The trailer in the heading";
  const legend = element.closest("fieldset")?.querySelector("legend")?.textContent ?? "";
  if (element.localName === "label") return `${element.textContent?.trim()} in ${legend}`;
  return (element.textContent ?? "").replace(/\s+/g, " ").trim();
}

describe("comments made before 0.24.0 (D194 item 2)", () => {
  it("are placed only where their words stand once with their surrounding text, never on another tab", () => {
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    flushSync(() => root?.render(<Tabs />));
    for (const [name, anchor] of Object.entries(WRITTEN_BY_0_23)) {
      for (const tab of TABS) {
        choose(tab);
        const found = resolveAnchor(document, anchor, []);
        expect(placeOf(found), `${name}, ${tab} shown`).toBe(RIGHT[name]?.[tab]);
        // Never by its path or its box.
        expect(found.layer, `${name}, ${tab} shown`).toMatch(/^(text|selector|none)$/);
      }
    }
  });

  it("an anchor whose format a server dropped is never pinned on the wrong place", () => {
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    flushSync(() => root?.render(<Tabs />));
    // A 1.0.2 comment on the closing words of the page, outside any tab.
    const closing = document.querySelectorAll("main > p")[1] as Element;
    const node = closing.firstChild as Text;
    const range = document.createRange();
    range.setStart(node, node.data.indexOf("Yes"));
    range.setEnd(node, node.data.indexOf("Yes") + 3);
    document.getSelection()?.removeAllRanges();
    document.getSelection()?.addRange(range);
    const made = describeSelection(document) as ReviewAnchor;
    document.getSelection()?.removeAllRanges();
    expect(made.format).toBe(2);
    const { format: _format, ...dropped } = made;
    // Read as an older anchor: where its words stand once with all their surrounding text, which
    // ends in the shown tab's last words, so only with the tab it was made beside; never on a Yes
    // of a question.
    for (const tab of TABS) {
      choose(tab);
      const found = resolveAnchor(document, dropped, []);
      if (tab === "Found")
        expect(found.element, tab).toBe(document.querySelectorAll("main > p")[1]);
      else expect(found.element === undefined || found.element.localName === "p", tab).toBe(true);
      expect(found.element?.closest("fieldset") ?? null, tab).toBeNull();
    }
    choose("Found");
    // Its sentence gone, the Yes of the questions are no place for it.
    (document.querySelectorAll("main > p")[1] as Element).textContent = "Answers are due Friday.";
    for (const tab of TABS) {
      choose(tab);
      expect(resolveAnchor(document, dropped, []).layer, tab).toBe("none");
    }
  });
});

describe("newer comments (D194 item 2)", () => {
  it("keep their pin through an edit 50 characters away, and words that repeat draw none once their sentence is gone", () => {
    document.body.innerHTML = `<main>
      <p id="a">The plan for the launch keeps the sidebar where it is, and the review moves to Friday after the dates are known to everyone.</p>
      <p id="b">Another paragraph mentions the sidebar where it is today.</p>
      <p id="c">A third keeps the sidebar where it is as well.</p>
    </main>`;
    const node = (document.getElementById("a") as Element).firstChild as Text;
    const at = node.data.indexOf("the sidebar where it is");
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + "the sidebar where it is".length);
    document.getSelection()?.addRange(range);
    const anchor = describeSelection(document) as ReviewAnchor;
    document.getSelection()?.removeAllRanges();
    // An edit 50 characters after the words: the pin stays on them.
    node.data = node.data.replace("known to everyone", "settled by the team");
    const kept = resolveAnchor(document, anchor, []);
    expect(kept.element?.id).toBe("a");
    // An edit just before them, and the next paragraph's words: still these, the context agreeing.
    node.data = node.data.replace("The plan for the launch keeps", "Our plan keeps");
    expect(resolveAnchor(document, anchor, []).element?.id).toBe("a");
    // The sentence gone: the same words in two other places, with none of their surrounding
    // text, are no place for it.
    (document.getElementById("a") as Element).textContent = "The launch moves to March.";
    expect(resolveAnchor(document, anchor, []).layer).toBe("none");
  });

  it("are written in the current format, an element's quote with its own surrounding text", () => {
    document.body.innerHTML = `<main><p>Yes</p><p>Then a second paragraph.</p><p>Yes</p><p>The last one.</p></main>`;
    const second = document.querySelectorAll("p")[2] as Element;
    const anchor = describeAnchor(second, undefined, []);
    expect(anchor.format).toBe(2);
    expect(anchor.selectors?.find((selector) => selector.type === "TextQuoteSelector")).toEqual({
      type: "TextQuoteSelector",
      exact: "Yes",
      prefix: "YesThen a second paragraph.",
      suffix: "The last one.",
    });
    // Its path gone, its quote names it, not the first Yes.
    const moved: ReviewAnchor = { ...anchor, selectors: anchor.selectors?.slice(1) ?? [] };
    expect(resolveAnchor(document, moved, []).element).toBe(second);
  });
});
