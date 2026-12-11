/**
 * The deploy (D187 item 3) against a stand-in for Cloudflare's API: the requests it makes, in
 * order, what it uploads, and that it stops at the first failure without printing the token.
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contentType, deploy, manifestOf, workerScript } from "../scripts/deploy.ts";

const WORKER = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");

function site(): string {
  const dir = mkdtempSync(join(tmpdir(), "docs-deploy-"));
  mkdirSync(join(dir, "errors", "MOSTRA_CLI_USAGE"), { recursive: true });
  writeFileSync(join(dir, "index.html"), "<h1>Mostra</h1>");
  writeFileSync(join(dir, "index.md"), "# Mostra");
  writeFileSync(join(dir, "errors", "MOSTRA_CLI_USAGE", "index.html"), "<h1>code</h1>");
  return dir;
}

interface Seen {
  readonly method: string;
  readonly url: string;
  readonly auth: string | null;
  readonly body: unknown;
}

function cloudflare(fail?: string) {
  const seen: Seen[] = [];
  const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers);
    seen.push({
      method: init?.method ?? "GET",
      url,
      auth: headers.get("Authorization"),
      body: init?.body,
    });
    const ok = (result: unknown) => Response.json({ success: true, errors: [], result });
    if (fail !== undefined && url.includes(fail)) {
      return Response.json(
        { success: false, errors: [{ code: 10000, message: "Authentication error" }] },
        { status: 403 },
      );
    }
    if (url.endsWith("/assets-upload-session")) {
      const { manifest } = JSON.parse(String(init?.body)) as {
        manifest: Record<string, { hash: string }>;
      };
      // Cloudflare asks only for what it doesn't hold: here, everything but the Markdown copy.
      const missing = Object.entries(manifest)
        .filter(([path]) => !path.endsWith(".md"))
        .map(([, entry]) => entry.hash);
      return ok({ jwt: "upload-jwt", buckets: [missing] });
    }
    if (url.includes("/workers/assets/upload")) return ok({ jwt: "completion-jwt" });
    return ok({});
  };
  return { seen, fetchImpl };
}

const options = (dist: string, noindex: boolean) => ({
  dist,
  worker: "mostra-docs",
  workerSource: WORKER,
  accountId: "acc",
  token: "secret-token",
  noindex,
});

describe("deploying the docs site", () => {
  it("registers every file, uploads only those asked for, then the Worker with the completion token", async () => {
    const dist = site();
    const { seen, fetchImpl } = cloudflare();
    const uploaded = await deploy(options(dist, false), fetchImpl);
    expect(uploaded).toBe(2);
    expect(seen.map((request) => `${request.method} ${new URL(request.url).pathname}`)).toEqual([
      "POST /client/v4/accounts/acc/workers/scripts/mostra-docs/assets-upload-session",
      "POST /client/v4/accounts/acc/workers/assets/upload",
      "PUT /client/v4/accounts/acc/workers/scripts/mostra-docs",
    ]);
    expect(seen[0]?.auth).toBe("Bearer secret-token");
    // The files go up with the upload session's token, not the account's.
    expect(seen[1]?.auth).toBe("Bearer upload-jwt");
    const script = seen[2]?.body as FormData;
    const metadata = JSON.parse(await (script.get("metadata") as Blob).text()) as {
      assets: { jwt: string; config: { run_worker_first: boolean; html_handling: string } };
      bindings: { name: string }[];
    };
    expect(metadata.assets.jwt).toBe("completion-jwt");
    expect(metadata.assets.config.run_worker_first).toBe(true);
    // `/cli` from `cli/index.html`, the build's one folder per page.
    expect(metadata.assets.config.html_handling).toBe("drop-trailing-slash");
    expect(metadata.bindings.map((binding) => binding.name)).toEqual(["ASSETS"]);
    const code = await (script.get("worker.js") as Blob).text();
    expect(code).toContain("export default");
    expect(code).not.toContain("interface Env");
  });

  it("binds the preview's noindex and turns on its workers.dev address", async () => {
    const { seen, fetchImpl } = cloudflare();
    await deploy({ ...options(site(), true), worker: "mostra-docs-preview" }, fetchImpl);
    const script = seen[2]?.body as FormData;
    const metadata = JSON.parse(await (script.get("metadata") as Blob).text()) as {
      bindings: { name: string; text?: string }[];
    };
    expect(metadata.bindings).toContainEqual({ type: "plain_text", name: "NOINDEX", text: "1" });
    expect(new URL(seen[3]?.url ?? "").pathname).toBe(
      "/client/v4/accounts/acc/workers/scripts/mostra-docs-preview/subdomain",
    );
  });

  it("stops at the first refusal, naming the step and Cloudflare's reason, never the token", async () => {
    const { seen, fetchImpl } = cloudflare("assets-upload-session");
    const failure = deploy(options(site(), false), fetchImpl);
    await expect(failure).rejects.toThrow(
      /Starting the assets upload failed: HTTP 403, 10000 Authentication error/,
    );
    await expect(failure).rejects.not.toThrow(/secret-token/);
    expect(seen).toHaveLength(1);
  });

  it("hashes each file as Cloudflare's manifest expects, and types what it serves", () => {
    const manifest = manifestOf(site());
    expect(Object.keys(manifest).sort()).toEqual([
      "/errors/MOSTRA_CLI_USAGE/index.html",
      "/index.html",
      "/index.md",
    ]);
    expect(manifest["/index.html"]?.hash).toMatch(/^[0-9a-f]{32}$/);
    expect(manifest["/index.html"]?.size).toBe(15);
    expect(contentType("/cli.md")).toBe("text/markdown; charset=utf-8");
    expect(workerScript("const a: number = 1;")).not.toContain(": number");
  });
});
