/**
 * The review of #405 (MT-12), its findings on the review layer, in a real browser: each case fails
 * on the code the review read.
 */
import type { AnchorLayer, AnchorRect, ReviewAnchor } from "@mostra/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { locate, trackAnchors } from "../../src/review/agent.ts";
import { cssPath, describe as describeAnchor, resolveAnchor } from "../../src/review/anchors.ts";

afterEach(() => {
  document.body.replaceChildren();
});

/** An anchor's place found again with its path broken: what its words alone say. */
function byWords(anchor: ReviewAnchor): ReturnType<typeof resolveAnchor> {
  return resolveAnchor(
    document,
    {
      ...anchor,
      selectors: (anchor.selectors ?? []).map((selector) =>
        selector.type === "CssSelector" ? { type: "CssSelector", value: "#gone" } : selector,
      ),
    },
    [],
  );
}

const frames = (count: number): Promise<void> =>
  new Promise((resolve) => {
    const step = (left: number): void => {
      if (left === 0) resolve();
      else requestAnimationFrame(() => step(left - 1));
    };
    step(count);
  });

describe("the review of #405", () => {
  it("finding 2: a comment on words drawn in upper case keeps its pin, written now or before", () => {
    document.body.innerHTML = `
      <main><p>Read the <span id="label" style="text-transform: uppercase">Plan summary</span> first.</p></main>`;
    const label = document.getElementById("label") as Element;
    // Written now: from the page's text, as it is read again.
    const anchor = describeAnchor(label, undefined, []);
    const quote = anchor.selectors?.find((selector) => selector.type === "TextQuoteSelector");
    expect(quote?.type === "TextQuoteSelector" ? quote.exact : "").toBe("Plan summary");
    expect(resolveAnchor(document, anchor, []).element).toBe(label);
    expect(byWords(anchor).element).toBe(label);
    // Written before 1.0.2, through `innerText`, which drew it in upper case.
    const older: ReviewAnchor = {
      selectors: [
        { type: "TextQuoteSelector", exact: "PLAN SUMMARY", prefix: "Read the", suffix: "first." },
      ],
    };
    expect(resolveAnchor(document, older, []).element).toBe(label);
  });

  it("finding 3: a field's place hidden when tracking starts gets its pin when it is shown", async () => {
    document.body.innerHTML = `
      <main><section id="more" hidden><label>Email <input name="email" /></label></section></main>`;
    const anchor: ReviewAnchor = { stable: { kind: "field", id: "email" }, format: 2 };
    const reports: { id: string; rect?: AnchorRect; layer: AnchorLayer }[][] = [];
    const stop = trackAnchors(document, [{ id: "a", anchor }], (positions) =>
      reports.push(positions),
    );
    try {
      await frames(3);
      expect(reports.at(-1)?.[0]?.layer).toBe("none");
      // Shown by an attribute alone: the page's text doesn't change.
      (document.getElementById("more") as HTMLElement).hidden = false;
      for (let tries = 0; tries < 60 && reports.at(-1)?.[0]?.rect === undefined; tries += 1) {
        await frames(1);
      }
      expect(reports.at(-1)?.[0]?.rect).toBeDefined();
    } finally {
      stop();
    }
  });

  it("finding 4: words in a hidden copy and a shown one land on the shown one", () => {
    // A menu for phones, hidden here, before the one shown, the same words around both.
    document.body.innerHTML = `
      <nav style="display: none">Menu <a>Pricing and plans</a> End</nav>
      <nav>Menu <a id="shown">Pricing and plans</a> End</nav>`;
    const anchor: ReviewAnchor = {
      format: 2,
      selectors: [
        { type: "CssSelector", value: "#gone" },
        { type: "TextQuoteSelector", exact: "Pricing and plans", prefix: "Menu", suffix: "End" },
      ],
    };
    expect(resolveAnchor(document, anchor, []).element).toBe(document.getElementById("shown"));
  });

  it("finding 5: a served frame that finds no words gives no place, never the stored box", async () => {
    document.body.innerHTML = `<main><iframe title="served" style="width: 300px; height: 200px"></iframe></main>`;
    const frame = document.querySelector("iframe") as HTMLIFrameElement;
    const inside = frame.contentDocument as Document;
    inside.body.innerHTML = "<p>Other words now.</p>";
    const selector = cssPath(frame);
    // An anchor written before 0.24.0 inside the frame, its words gone from it.
    const older: ReviewAnchor = {
      frames: [{ selector, served: true }],
      selectors: [{ type: "TextQuoteSelector", exact: "The words that were here" }],
      rect: { x: 10, y: 10, width: 120, height: 20 },
    };
    expect((await locate(document, older)).layer).toBe("none");
    // A frame that can't be asked keeps the box: it is all there is.
    expect(
      (await locate(document, { ...older, frames: [{ selector, served: false }] })).layer,
    ).toBe("rect");
  });

  it("finding 6: a long paragraph quoted in part keeps its pin where its first words repeat", () => {
    const start =
      "The plan covers the spring launch, the city campaign and the new pricing page, each with its own owner, budget and dates that the team agreed on in the last review";
    document.body.innerHTML = `
      <main>
        <p id="first">${start}, and the rest of this paragraph goes on about the launch itself.</p>
        <blockquote>${start}, as someone else wrote later about another plan entirely.</blockquote>
      </main>`;
    const first = document.getElementById("first") as Element;
    const anchor = describeAnchor(first, undefined, []);
    expect(byWords(anchor).element).toBe(first);
  });
});
