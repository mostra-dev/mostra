/**
 * The sender line (D161, MT-08 AJ-48): the name a sender gives is never called verified; the mark
 * stands only beside the handle their sign-in's provider verified as theirs.
 */
import type { HostedChrome } from "@mostra/protocol";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SenderLine } from "../src/chrome.tsx";

const line = (sender: HostedChrome["sender"]): string =>
  renderToStaticMarkup(
    createElement(SenderLine, {
      chrome: {
        viewer: { kind: "anonymous", verified: false },
        signIn: false,
        ...(sender ? { sender } : {}),
      } as HostedChrome,
    }),
  );

describe("the sender line (MT-08)", () => {
  it("marks only the handle the provider verified, never the name", () => {
    const text = line({ name: "PayPal Security", verifiedBy: "GitHub", handle: "mallory" });
    expect(text).toContain("PayPal Security");
    expect(text).toContain("signed in with GitHub as @mallory");
    expect(text).toContain("data-mostra-sender-verified");
    expect(text).not.toMatch(/verified with/);
  });

  it("names a provider that gives no handle without a mark", () => {
    const text = line({ name: "Grace", verifiedBy: "Google" });
    expect(text).toContain("signed in with Google");
    expect(text).not.toContain("data-mostra-sender-verified");
  });

  it("says the name isn't verified when no provider names the sender", () => {
    expect(line({ name: "Ada" })).toContain("name not verified");
  });
});
