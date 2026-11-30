/**
 * The owner's answer to relayed authoring (INTERFACES §18.8, D165 item 5): what of this machine a
 * server may read through `port/relay.author`. A screenshot is a PNG verify wrote, and nothing else
 * of verify's cache crosses the relay (Fable review of WP-30, 10); directories stay inside the MCP
 * workspace.
 */
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createOwnerAuthor } from "../../src/link/index.ts";
import { silentLog } from "../../src/log.ts";

/** A minimal PNG: its signature and one IHDR chunk's worth of bytes. */
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(25),
]);

describe("relayed authoring on the owner", () => {
  const home = mkdtempSync(join(tmpdir(), "owner-author-"));
  const runs = join(home, "cache", "verify", "runs", "run-1");
  mkdirSync(runs, { recursive: true });
  writeFileSync(join(runs, "desktop.png"), PNG);
  writeFileSync(join(runs, "ledger.sqlite"), "SQLite format 3\u0000 a run's scratch ledger");
  writeFileSync(join(runs, "key.png"), "a run's key, named to pass for a screenshot");
  writeFileSync(join(home, "outside.png"), PNG);
  // A link needs a privilege on Windows a test runner may lack: the case runs where it can be made.
  let linked = true;
  try {
    symlinkSync(join(home, "outside.png"), join(runs, "linked.png"));
  } catch {
    linked = false;
  }
  const author = createOwnerAuthor({
    home,
    env: { MOSTRA_MCP_WORKSPACE: join(home, "work") },
    log: silentLog,
    runtimeVersion: "0.0.0",
    protocol: () => undefined,
    hostedOn: () => [],
  });
  const screenshot = (path: string) =>
    author("https://api.example", { method: "verify/screenshot", params: { path } }, "full");

  it("returns a screenshot verify wrote", async () => {
    expect(await screenshot(join(runs, "desktop.png"))).toEqual({ png: PNG.toString("base64") });
  });

  it("returns nothing else of verify's cache, nor what a link inside it leads to", async () => {
    for (const name of ["ledger.sqlite", "key.png", ...(linked ? ["linked.png"] : [])]) {
      expect(await screenshot(join(runs, name)), name).toEqual({});
    }
    expect(await screenshot(join(home, "outside.png"))).toEqual({});
  });

  it("tells a relayed verify its source's fingerprint, which changes with the files, and never outside the workspace (#157)", async () => {
    const dir = join(home, "work", "page");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "index.tsx"), "export default () => null;");
    const fingerprint = async (at: string) =>
      (await author(
        "https://api.example",
        { method: "workspace/fingerprint", params: { dir: at } },
        "full",
      )) as { fingerprint?: string };
    const first = await fingerprint("page");
    expect(first.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(await fingerprint("page")).toEqual(first);
    writeFileSync(join(dir, "index.tsx"), "export default () => 'edited, and longer';");
    expect((await fingerprint("page")).fingerprint).not.toBe(first.fingerprint);
    await expect(fingerprint(home)).rejects.toThrow();
  });

  it("writes nothing outside the workspace through a link inside it to a directory not made yet (AJ-42)", async () => {
    const work = join(home, "work");
    const outside = join(home, "elsewhere");
    mkdirSync(work, { recursive: true });
    mkdirSync(outside, { recursive: true });
    try {
      symlinkSync(outside, join(work, "escape"), "dir");
    } catch {
      return; // no link can be made here (Windows without the privilege)
    }
    const answer = author(
      "https://api.example",
      {
        method: "workspace/apply",
        params: {
          dir: "escape/LaunchAgents",
          write: [{ path: "agent.plist", content: Buffer.from("<plist/>").toString("base64") }],
        },
      },
      "full",
    );
    await expect(answer).rejects.toThrow(/workspace/);
    expect(existsSync(join(outside, "LaunchAgents"))).toBe(false);
  });
});
