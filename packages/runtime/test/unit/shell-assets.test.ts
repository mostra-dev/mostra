/**
 * The shell's files as a remote server's front serves them on every user-content domain (#269):
 * what the shell runs, never a source map a build left beside it.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { shellAssetResponse } from "../../src/gateway/index.ts";
import { tempDir } from "../support.ts";

describe("the shell's files on a remote server's front (#269)", () => {
  it("serves the shell's scripts and never a source map beside them", async () => {
    const dir = tempDir("shell-assets");
    mkdirSync(join(dir, "assets"), { recursive: true });
    writeFileSync(join(dir, "index.html"), "<!doctype html>");
    writeFileSync(join(dir, "assets", "index-abc.js"), "console.log(1);");
    writeFileSync(join(dir, "assets", "index-abc.js.map"), '{"sourcesContent":["secret"]}');
    const ask = (path: string) =>
      shellAssetResponse(dir, new Request(`https://usercontent.example/_mostra/shell${path}`));
    const script = await ask("/assets/index-abc.js");
    expect(script?.status).toBe(200);
    expect(await ask("/assets/index-abc.js.map")).toBeUndefined();
    expect(await ask("/index.html")).toBeUndefined();
  });
});
