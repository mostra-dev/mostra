/**
 * The one way the repository fetches a pinned binary (the review of MT-10;
 * packages/bundle/scripts/pinned-download.ts), through its command line against a local server:
 * a body cut off part-way is fetched again, a server error is retried and a 404 isn't, and bytes
 * other than the pinned ones are never written.
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fromRoot } from "../lib/repo.ts";

const SCRIPT = fromRoot("packages/bundle/scripts/pinned-download.ts");
const BYTES = Buffer.alloc(256 * 1024, 7);
const PINNED = createHash("sha256").update(BYTES).digest("hex");

/** What the server does on each request to a path, in order; the last repeats. */
const plans = new Map<string, readonly ("cut" | "ok" | "503" | "404" | "other")[]>([
  ["/cut", ["cut", "ok"]],
  ["/busy", ["503", "503", "ok"]],
  ["/missing", ["404", "ok"]],
  ["/other", ["other"]],
]);
const seen = new Map<string, number>();
let server: Server;
let base = "";
const scratch = mkdtempSync(join(tmpdir(), "mostra-pinned-"));

beforeAll(async () => {
  server = createServer((req, res) => {
    const path = req.url ?? "";
    const count = (seen.get(path) ?? 0) + 1;
    seen.set(path, count);
    const plan = plans.get(path) ?? ["404"];
    const step = plan[Math.min(count, plan.length) - 1];
    if (step === "ok") res.writeHead(200, { "content-length": BYTES.length }).end(BYTES);
    else if (step === "other") res.writeHead(200).end(Buffer.alloc(BYTES.length, 8));
    else if (step === "cut") {
      // The answer starts, then the connection drops before the body ends.
      res.writeHead(200, { "content-length": BYTES.length });
      res.write(BYTES.subarray(0, 1024));
      setTimeout(() => res.socket?.destroy(), 50);
    } else res.writeHead(Number(step)).end();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address() as { port: number };
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(() => {
  server.close();
  rmSync(scratch, { recursive: true, force: true });
});

function fetchPinned(
  path: string,
  out: string,
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((done) => {
    execFile(
      process.execPath,
      [SCRIPT, "--url", `${base}${path}`, "--sha256", PINNED, "--out", out],
      (error, stdout, stderr) =>
        done({ code: error ? ((error as { code?: number }).code ?? 1) : 0, stdout, stderr }),
    );
  });
}

describe("a pinned download", () => {
  it("fetches again a body cut off part-way, and writes exactly the pinned bytes", async () => {
    const out = join(scratch, "cut", "tool");
    const ran = await fetchPinned("/cut", out);
    expect(ran.code, ran.stderr).toBe(0);
    expect(seen.get("/cut")).toBe(2);
    expect(readFileSync(out).equals(BYTES)).toBe(true);
    // Nothing half-written is left beside it.
    expect(readdirSync(join(scratch, "cut"))).toEqual(["tool"]);
  });

  it("retries a server error and gives up at once on a 404", async () => {
    const busy = await fetchPinned("/busy", join(scratch, "busy", "tool"));
    expect(busy.code, busy.stderr).toBe(0);
    expect(seen.get("/busy")).toBe(3);
    const missing = await fetchPinned("/missing", join(scratch, "missing", "tool"));
    expect(missing.code).toBe(1);
    expect(missing.stderr).toContain("404");
    expect(seen.get("/missing")).toBe(1);
  }, 30_000);

  it("writes nothing when the bytes aren't the pinned ones", async () => {
    const out = join(scratch, "other", "tool");
    const ran = await fetchPinned("/other", out);
    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain(`not the pinned ${PINNED}`);
    expect(existsSync(join(scratch, "other"))).toBe(false);
  });
});
