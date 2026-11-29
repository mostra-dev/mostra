/**
 * The docs site's Worker (AX-07, D187): what static hosting can't do, through its real handler
 * over a stand-in for the assets binding.
 */
import { describe, expect, it } from "vitest";
import { type Env, handle, markdownOf, movedTo, prefersMarkdown } from "../worker/index.ts";

const FILES: Record<string, { body: string; type: string }> = {
  "/quickstart": { body: "<h1>Quickstart</h1>", type: "text/html; charset=utf-8" },
  "/quickstart.md": { body: "# Quickstart", type: "application/octet-stream" },
  "/errors/MOSTRA_CLI_USAGE": {
    body: "<h1>MOSTRA_CLI_USAGE</h1>",
    type: "text/html; charset=utf-8",
  },
  "/llms.txt": { body: "# Mostra", type: "application/octet-stream" },
  "/": { body: "<h1>Mostra</h1>", type: "text/html; charset=utf-8" },
  "/index.md": { body: "# Mostra", type: "application/octet-stream" },
};

function env(noindex = false): Env {
  return {
    ASSETS: {
      fetch: async (request: Request) => {
        const file = FILES[new URL(request.url).pathname];
        return file
          ? new Response(file.body, { headers: { "Content-Type": file.type } })
          : new Response("not found", { status: 404, headers: { "Content-Type": "text/html" } });
      },
    },
    ...(noindex ? { NOINDEX: "1" } : {}),
  };
}

const get = (path: string, headers: Record<string, string> = {}, noindex = false) =>
  handle(new Request(`https://docs.mostradev.com${path}`, { headers }), env(noindex));

describe("the docs Worker", () => {
  it("serves each page's Markdown copy as Markdown", async () => {
    const response = await get("/quickstart.md");
    expect(response.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
    expect(await response.text()).toBe("# Quickstart");
  });

  it("gives an agent that asks for Markdown first the page's copy, and a browser the page", async () => {
    const agent = await get("/quickstart", { Accept: "text/markdown, text/html;q=0.9" });
    expect(agent.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
    expect(await agent.text()).toBe("# Quickstart");
    expect(agent.headers.get("Vary")).toBe("Accept");
    const browser = await get("/quickstart", { Accept: "text/html,application/xhtml+xml,*/*" });
    expect(await browser.text()).toBe("<h1>Quickstart</h1>");
    expect(browser.headers.get("Link")).toBe(
      '</quickstart.md>; rel="alternate"; type="text/markdown"',
    );
    const root = await get("/", { Accept: "text/markdown" });
    expect(await root.text()).toBe("# Mostra");
  });

  it("serves llms.txt as text", async () => {
    expect((await get("/llms.txt")).headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
  });

  it("redirects moved pages and a diagnostic's code in lower case", async () => {
    const moved = await get("/errors/mostra_cli_usage?x=1");
    expect(moved.status).toBe(301);
    expect(moved.headers.get("Location")).toBe("/errors/MOSTRA_CLI_USAGE?x=1");
    expect(movedTo("/guide/index")).toBe("/guide");
    expect(movedTo("/errors/MOSTRA_CLI_USAGE")).toBeUndefined();
  });

  it("sends the site's security headers on every response, a missing page's too", async () => {
    for (const response of [await get("/quickstart"), await get("/nowhere")]) {
      expect(response.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
      expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(response.headers.get("Strict-Transport-Security")).toContain("max-age=");
    }
    expect((await get("/nowhere")).status).toBe(404);
  });

  it("lets search compile its WebAssembly, and nothing evaluate strings", async () => {
    const policy = (await get("/quickstart")).headers.get("Content-Security-Policy") ?? "";
    const scripts = /script-src ([^;]*)/.exec(policy)?.[1]?.split(" ") ?? [];
    expect(scripts).toContain("'wasm-unsafe-eval'");
    expect(scripts).not.toContain("'unsafe-eval'");
  });

  it("tells search engines not to index the preview, and only the preview", async () => {
    expect((await get("/quickstart", {}, true)).headers.get("X-Robots-Tag")).toBe(
      "noindex, nofollow",
    );
    expect((await get("/quickstart")).headers.get("X-Robots-Tag")).toBeNull();
  });

  it("reads Accept as the client ordered it", () => {
    expect(prefersMarkdown("text/markdown")).toBe(true);
    expect(prefersMarkdown("text/html, text/markdown")).toBe(false);
    expect(prefersMarkdown("*/*")).toBe(false);
    expect(prefersMarkdown(null)).toBe(false);
    expect(markdownOf("/how-to/approval/")).toBe("/how-to/approval.md");
    expect(markdownOf("/cli.html")).toBe("/cli.md");
  });

  it("weighs Accept's q-values, which outrank the order (the Opus review of WP-26, 9)", () => {
    expect(prefersMarkdown("text/markdown;q=0.1, text/html")).toBe(false);
    expect(prefersMarkdown("text/html;q=0.5, text/markdown")).toBe(true);
    expect(prefersMarkdown("text/markdown, text/html;q=0.9")).toBe(true);
    expect(prefersMarkdown("text/markdown;q=0, text/html")).toBe(false);
    // A named type before a wildcard at equal weight, and a wildcard alone never asks for Markdown.
    expect(prefersMarkdown("*/*, text/markdown")).toBe(true);
    expect(prefersMarkdown("text/markdown;q=0.5, */*;q=0.8")).toBe(false);
    expect(prefersMarkdown("text/*")).toBe(false);
  });

  it("labels a missing copy as the 404 page it is, never Markdown (the Opus review of WP-26, 9)", async () => {
    const missing = await get("/nope.md");
    expect(missing.status).toBe(404);
    expect(missing.headers.get("Content-Type")).toBe("text/html");
    expect(missing.headers.get("Link")).toBeNull();
    expect((await get("/nowhere")).headers.get("Link")).toBeNull();
  });
});
