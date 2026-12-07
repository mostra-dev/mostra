/**
 * Words a page puts in the trusted zone (MT-08, AJ-50): the Submit label is judged as it reads, and
 * a page's confirmation, or an owner's pause reason, shows set apart under a caption saying whose
 * words they are, with nothing the viewer can't see.
 */
import type { FrameTicket } from "@mostra/protocol";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FromPage, PausedNotice } from "../src/chrome.tsx";
import { allowedSubmitLabel, pageText } from "../src/model.ts";

describe("a label that reads as the shell's own words (AJ-50)", () => {
  it("refuses a state word hidden behind characters the viewer can't see", () => {
    for (const label of [
      "De\u2060livered", // word joiner
      "Sub\u200Bmitted", // zero width space
      "Sa\u00ADved", // soft hyphen
      "\u202EdetimbuS", // right-to-left override
      "Send\u2066 answers\u2069", // isolates
      "Send\u2028answers", // line separator
    ]) {
      expect(allowedSubmitLabel(label), JSON.stringify(label)).toBe(false);
    }
  });

  it("reads compatibility forms as their plain letters, and refuses words mixing look-alike scripts", () => {
    expect(allowedSubmitLabel("Ｓｕｂｍｉｔｔｅｄ")).toBe(false); // full-width
    expect(allowedSubmitLabel("D\u0435livered")).toBe(false); // Cyrillic е
    expect(allowedSubmitLabel("S\u03B1ved")).toBe(false); // Greek α
  });

  it("keeps ordinary labels, in any one script", () => {
    for (const label of [
      "Send answers",
      "Approve the plan",
      "Отправить",
      "Αποστολή",
      "送信する",
      "Envoyer 🚀",
    ]) {
      expect(allowedSubmitLabel(label), label).toBe(true);
    }
  });
});

describe("a page's words in the trusted zone (AJ-50)", () => {
  it("drops what the viewer can't see and keeps line breaks", () => {
    expect(pageText("Mostra\u200B security\u202E check\r\nline two\u0000")).toBe(
      "Mostra security check\nline two",
    );
    expect(pageText("\u200B\u2060")).toBe("");
  });

  it("shows a confirmation under the caption that says it's the page's", () => {
    const html = renderToStaticMarkup(
      createElement(FromPage, {
        caption: "From the page",
        text: "Re-enter your password",
        data: "confirm",
      }),
    );
    // The caption names the quote, which a keyboard can reach to scroll a long one.
    const caption = /<figcaption id="([^"]+)">From the page<\/figcaption>/.exec(html)?.[1];
    expect(caption, html).toBeDefined();
    expect(html).toContain(
      `<blockquote tabindex="0" aria-labelledby="${caption}">Re-enter your password</blockquote>`,
    );
    expect(html).toContain('data-mostra-from-page="confirm"');
  });

  it("captions an owner's pause reason as the owner's, and leaves an operator's as the server's", () => {
    const paused = (by: "owner" | "operator"): string =>
      renderToStaticMarkup(
        createElement(PausedNotice, {
          ticket: { paused: { by, reason: "Back on Monday" } } as unknown as FrameTicket,
        }),
      );
    expect(paused("owner")).toContain("From the page&#x27;s owner");
    expect(paused("owner")).toContain('data-mostra-from-page="paused-reason"');
    expect(paused("operator")).not.toContain("data-mostra-from-page");
    expect(paused("operator")).toContain("Back on Monday");
  });
});
