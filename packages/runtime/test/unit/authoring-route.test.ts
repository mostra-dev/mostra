/**
 * Where a chat app's authoring goes (MT-08): the machine that holds a page; else the person's
 * chosen machine when its owner turned authoring on and it is connected; else a connected machine
 * an operator runs, which builds pages with no code of their own; else nowhere, saying why. A
 * machine whose owner never chose (`off`, or an owner older than MT-08) is sent nothing.
 */
import { describe, expect, it } from "vitest";
import { routeAuthoring } from "../../src/server/authoring.ts";
import type { AuthoringLink } from "../../src/server/hosted.ts";

const link = (
  linkId: string,
  mode: AuthoringLink["mode"],
  session: number | undefined,
  isDefault = false,
): AuthoringLink => ({ linkId, mode, session, isDefault, linkedAt: "2026-11-30T00:00:00.000Z" });

const where = (links: AuthoringLink[], pinned?: string): string => {
  const route = routeAuthoring(links, pinned);
  return "refused" in route ? route.refused.diagnostic.code : route.linkId;
};

describe("routing a chat app's authoring (MT-08)", () => {
  const laptop = (mode: AuthoringLink["mode"], session?: number) =>
    link("laptop", mode, session, true);
  const cell = (session?: number) => link("cell", "browser", session);

  it("sends a new page to the person's chosen machine while it is connected and builds pages", () => {
    expect(where([laptop("full", 1), cell(2)])).toBe("laptop");
  });

  it("sends a new page to the operator's machine when the person's is away or never chose", () => {
    expect(where([laptop("full", undefined), cell(2)])).toBe("cell");
    expect(where([laptop("off", 1), cell(2)])).toBe("cell");
    expect(where([laptop(undefined, 1), cell(2)])).toBe("cell");
    expect(where([cell(2)])).toBe("cell");
  });

  it("sends nothing to a machine whose owner didn't choose, and says why", () => {
    expect(where([laptop("off", 1)])).toBe("MOSTRA_REMOTE_AUTHORING_OFF");
    expect(where([laptop(undefined, 1)])).toBe("MOSTRA_REMOTE_AUTHORING_OFF");
    expect(where([laptop("full", undefined)])).toBe("MOSTRA_REMOTE_NO_INSTANCE");
    expect(where([link("other", "full", 1)])).toBe("MOSTRA_REMOTE_NO_INSTANCE");
    expect(where([])).toBe("MOSTRA_REMOTE_NO_INSTANCE");
  });

  it("keeps a page with the machine that holds it, and never moves it to another", () => {
    expect(where([laptop("full", 1), cell(2)], "cell")).toBe("cell");
    expect(where([laptop("full", undefined), cell(2)], "laptop")).toBe("MOSTRA_REMOTE_NO_INSTANCE");
    expect(where([laptop("off", 1), cell(2)], "laptop")).toBe("MOSTRA_REMOTE_NO_INSTANCE");
    expect(where([cell(2)], "gone")).toBe("MOSTRA_REMOTE_NO_INSTANCE");
  });

  it("tells the agent a page that needs no machine can be made again, when one is there to make it", () => {
    const message = (links: AuthoringLink[]) => {
      const route = routeAuthoring(links, "laptop");
      return "refused" in route ? route.refused.diagnostic.message : "";
    };
    expect(message([laptop("full", undefined), cell(2)])).toContain("made again now as a new page");
    expect(message([laptop("full", undefined), cell(undefined)])).not.toContain("new page");
    expect(message([laptop("full", undefined)])).not.toContain("new page");
  });
});
