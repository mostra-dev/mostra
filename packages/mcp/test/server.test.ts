import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { createMcpServerFactory, localWorkspace, type McpServerOptions } from "@mostra/mcp";
import { createDiagnostic, RpcError } from "@mostra/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { fakeDocs, fakeInstance } from "./support.ts";

const opened: { close(): Promise<void> }[] = [];
afterEach(async () => {
  for (const item of opened.splice(0)) await item.close();
});

/** A client connected in process to the server built from `options`, on the era it asks for. */
async function connect(
  options: McpServerOptions,
  era: "modern" | "legacy" = "modern",
): Promise<Client> {
  const handler = createMcpHandler(createMcpServerFactory(options));
  // An MCP Apps host's client: a 2026-07-28 request names its capabilities, and the page's parts
  // are listed only for one that shows MCP Apps (D175 item 5).
  const capabilities = {
    extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } },
  } as never;
  const client = new Client(
    { name: "test-harness", version: "1.2.3" },
    era === "modern" ? { versionNegotiation: { mode: "auto" }, capabilities } : { capabilities },
  );
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://test.local/mcp"), {
      fetch: (url, init) => handler.fetch(new Request(url, init)),
    }),
  );
  opened.push(client, handler);
  return client;
}

function text(result: unknown): string {
  const content = (result as { content: { type: string; text?: string }[] }).content;
  return content.find((block) => block.type === "text")?.text ?? "";
}

function base(answers: Parameters<typeof fakeInstance>[0] = {}) {
  const root = mkdtempSync(join(tmpdir(), "mostra-mcp-"));
  const instance = fakeInstance(answers);
  const options: McpServerOptions = {
    instance,
    workspace: localWorkspace(root),
    docs: fakeDocs,
    version: "0.0.0-test",
  };
  return { root, instance, options };
}

describe("what an agent learns without the Skill (MT-09)", () => {
  it("tells it, in the instructions and the tools, who answers a page, how to wait for them, to verify first and to use the kit", async () => {
    const { options } = base();
    const client = await connect(options);
    const instructions = client.getInstructions() ?? "";
    const { tools } = await client.listTools();
    const described = (name: string): string =>
      tools.find((tool) => tool.name === name)?.description ?? "";
    // A page several people answer: one answer each, or rounds.
    for (const said of [instructions, described("artifact_create"), described("artifact_open")]) {
      expect(said).toContain('scope: "per-viewer"');
    }
    expect(instructions).toContain('{ policy: "epochs" }');
    // How to wait for several people.
    for (const said of [instructions, described("artifact_wait")]) {
      expect(said).toContain("submitted:all");
    }
    // Verify before publishing.
    expect(instructions).toMatch(/artifact_verify[^.]*pass[\s\S]*artifact_publish/);
    expect(described("artifact_publish")).toContain("artifact_verify");
    // Start from the kit's parts and the theme, and from a template.
    expect(instructions).toContain("@mostra/kit");
    expect(instructions).toContain("theme");
    expect(described("artifact_create")).toContain("template");
  });
});

describe("the MCP server", () => {
  it("is stateless: every tool names what it acts on, so another server continues by handles alone (RM-01)", async () => {
    const { options, instance } = base({
      "artifact/publish": () => ({
        artifactId: "art_01JB8Z3QF6S7W3N8D5K2C4V9XG",
        versionId: "ver_0123456789ABCDEFGHJKMNPQRS",
        version: 1,
        cursor: "3",
        reused: false,
      }),
      "results/get": () => ({ submissionId: "sub_x", markdown: "# Results" }),
    });
    const first = await connect(options);
    const { tools } = await first.listTools();
    // The tools that need no handle: they list, search, or make a new artifact of their own.
    const unhandled = new Set(["artifact_list", "docs_search", "artifact_create"]);
    for (const tool of tools) {
      if (unhandled.has(tool.name)) continue;
      const required = tool.inputSchema.required ?? [];
      // A page's own tools name its artifact by ID, and its session past app_open (D175 item 5).
      const handles = tool.name.startsWith("app_")
        ? ["artifactId", ...(tool.name === "app_open" ? ["url"] : ["session"])]
        : undefined;
      if (handles !== undefined) {
        for (const name of handles) expect(required, tool.name).toContain(name);
        continue;
      }
      expect(
        required.some((name) => name === "artifact" || name === "dir"),
        tool.name,
      ).toBe(true);
    }
    await first.callTool({ name: "artifact_publish", arguments: { dir: "/work/page" } });
    // A second server, which saw nothing of the first (a remote endpoint answers each request with
    // a fresh one, D164), reads the same artifact by its ID alone.
    const second = await connect(options);
    const read = await second.callTool({
      name: "artifact_results",
      arguments: { artifact: "art_01JB8Z3QF6S7W3N8D5K2C4V9XG" },
    });
    expect(text(read)).toBe("# Results");
    expect(instance.calls.map((call) => call.params)).toEqual([
      { source: { path: "/work/page" } },
      { artifact: { artifactId: "art_01JB8Z3QF6S7W3N8D5K2C4V9XG" }, format: "md" },
    ]);
  });
  it("lists thirteen tools for the model, then the page's own, with short names, descriptions and input schemas, on both eras", async () => {
    for (const era of ["modern", "legacy"] as const) {
      const client = await connect(base().options, era);
      const { tools } = await client.listTools();
      // What a host shows its model: every tool but those only a page calls (D175 item 5).
      const forModel = tools.filter(
        (tool) =>
          !(
            (tool._meta as { ui?: { visibility?: string[] } } | undefined)?.ui?.visibility ?? [
              "model",
            ]
          ).every((who) => who === "app"),
      );
      expect(tools.slice(forModel.length).map((tool) => tool.name)).toEqual([
        "app_open",
        "app_fields",
        "app_submit",
        "app_signal",
        "app_call",
        "app_run",
        "app_run_status",
        "app_run_cancel",
        "app_live",
        "app_respondents",
        "app_events",
      ]);
      expect(forModel.map((tool) => tool.name)).toEqual([
        "artifact_create",
        "artifact_write",
        "artifact_patch",
        "artifact_verify",
        "artifact_publish",
        "artifact_open",
        "artifact_wait",
        "artifact_results",
        "artifact_list",
        "live_push",
        "state_get",
        "state_patch",
        "docs_search",
      ]);
      for (const tool of tools) {
        expect(tool.name.length).toBeLessThanOrEqual(64);
        expect(tool.description?.length ?? 0).toBeGreaterThan(40);
        expect(tool.inputSchema.type).toBe("object");
      }
      expect(client.getInstructions()).toContain("artifact_verify");
    }
  });

  it("caps artifact_wait at 50 seconds and passes it on in milliseconds", async () => {
    const { options, instance } = base({ wait: () => ({ status: "still_waiting", cursor: "7" }) });
    const client = await connect(options);
    const refused = await client.callTool({
      name: "artifact_wait",
      arguments: {
        artifact: "art_01JZ0000000000000000000000",
        until: "submitted",
        timeoutSeconds: 51,
      },
    });
    expect(refused.isError).toBe(true);
    expect(instance.calls).toHaveLength(0);
    const waited = await client.callTool({
      name: "artifact_wait",
      arguments: { artifact: "art_01JZ0000000000000000000000", until: "submitted", after: "3" },
    });
    expect(JSON.parse(text(waited))).toEqual({ status: "still_waiting", cursor: "7" });
    expect(instance.calls[0]).toEqual({
      method: "wait",
      params: {
        artifact: { artifactId: "art_01JZ0000000000000000000000" },
        until: "submitted",
        after: "3",
        timeoutMs: 50_000,
      },
    });
  });

  it("hands the instance's diagnostic to the model as an isError result", async () => {
    const { options } = base({
      "results/get": () => {
        throw new RpcError(
          createDiagnostic("MOSTRA_SUBMIT_NOT_FOUND", { message: "Nothing submitted yet." }),
        );
      },
    });
    const client = await connect(options);
    const result = await client.callTool({
      name: "artifact_results",
      arguments: { artifact: "my-page" },
    });
    expect(result.isError).toBe(true);
    const body = JSON.parse(text(result)) as {
      error: { code: string; hint?: string; docs: string };
    };
    expect(body.error.code).toBe("MOSTRA_SUBMIT_NOT_FOUND");
    expect(body.error.docs).toContain("MOSTRA_SUBMIT_NOT_FOUND");
  });

  it("resolves relative directories inside the workspace and returns Markdown results", async () => {
    const { options, instance, root } = base({
      "results/get": () => ({ submissionId: "sub_x", markdown: "# Results\n\nBudget: 3" }),
    });
    const client = await connect(options);
    const result = await client.callTool({
      name: "artifact_results",
      arguments: { artifact: "my-page" },
    });
    expect(text(result)).toBe("# Results\n\nBudget: 3");
    expect(instance.calls[0]?.params).toEqual({
      artifact: { path: join(root, "my-page") },
      format: "md",
    });
  });

  it("says when a write drops the entry's artifact id, and writes it as given (D164)", async () => {
    const { options, root } = base();
    const dir = join(root, "page");
    const id = "art_01M6GSAP4PFBS48CBX8G53N2FR";
    await options.workspace.apply(dir, {
      write: [
        {
          path: "index.tsx",
          content: new TextEncoder().encode(
            `export const artifact = defineArtifact({ id: "${id}", title: "A" });\n`,
          ),
        },
      ],
      delete: [],
    });
    const client = await connect(options);
    const kept = await client.callTool({
      name: "artifact_write",
      arguments: {
        dir: "page",
        files: [{ path: "index.tsx", content: `defineArtifact({ id: "${id}", title: "B" })` }],
      },
    });
    expect(JSON.parse(text(kept))).not.toHaveProperty("warnings");
    const dropped = await client.callTool({
      name: "artifact_write",
      arguments: {
        dir: "page",
        files: [{ path: "index.tsx", content: 'defineArtifact({ title: "C" })' }],
      },
    });
    expect(dropped.isError).toBeFalsy();
    const written = JSON.parse(text(dropped)) as {
      written: string[];
      warnings: { code: string; message: string }[];
    };
    expect(written.written).toEqual(["index.tsx"]);
    expect(written.warnings).toMatchObject([{ code: "MOSTRA_ARTIFACT_ID_DROPPED" }]);
    expect(written.warnings[0]?.message).toContain(id);
    // A patch that removes it says so too; one that keeps it, or another file, says nothing.
    await client.callTool({
      name: "artifact_write",
      arguments: { dir: "page", files: [{ path: "index.tsx", content: `id: "${id}"` }] },
    });
    const patched = await client.callTool({
      name: "artifact_patch",
      arguments: { dir: "page", path: "index.tsx", edits: [{ old: `id: "${id}"`, new: "x" }] },
    });
    expect(JSON.parse(text(patched))).toMatchObject({
      warnings: [{ code: "MOSTRA_ARTIFACT_ID_DROPPED" }],
    });
    const other = await client.callTool({
      name: "artifact_write",
      arguments: { dir: "page", files: [{ path: "chart.tsx", content: "export {}" }] },
    });
    expect(JSON.parse(text(other))).not.toHaveProperty("warnings");
  });

  it("creates an artifact in a new workspace folder named after its title", async () => {
    const { options, instance, root } = base({
      "artifact/create": (params) => ({
        artifactId: "art_X",
        dir: params["dir"],
        files: ["index.tsx"],
      }),
    });
    const client = await connect(options);
    await client.callTool({ name: "artifact_create", arguments: { title: "Sidebar: your call" } });
    expect(instance.calls[0]?.params).toEqual({
      dir: join(root, "sidebar-your-call"),
      title: "Sidebar: your call",
    });
  });

  it("returns the screenshots verify marks, as images, and reports its stages as progress", async () => {
    const root = mkdtempSync(join(tmpdir(), "mostra-mcp-shot-"));
    const png = join(root, "1280x800.png");
    writeFileSync(png, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const verdict = {
      status: "fail",
      screenshots: [
        { viewport: "1280x800", path: png, returned: true },
        { viewport: "390x844", path: join(root, "missing.png"), returned: false },
      ],
      diagnostics: [],
    };
    const { options } = base({
      "artifact/verify": (_params, progress) => {
        progress("compile");
        progress("render");
        return verdict;
      },
    });
    const client = await connect(options);
    const stages: string[] = [];
    const result = await client.callTool(
      { name: "artifact_verify", arguments: { dir: "/tmp/x" } },
      { onprogress: (update) => stages.push(String(update.message)) },
    );
    const content = result.content as { type: string; data?: string; mimeType?: string }[];
    expect(JSON.parse(text(result)).status).toBe("fail");
    expect(content.filter((block) => block.type === "image")).toEqual([
      { type: "image", mimeType: "image/png", data: "iVBORw==" },
    ]);
    expect(stages).toEqual(["verify: compile", "verify: render"]);
  });

  it("tells whoever counts sessions which client each server instance serves", async () => {
    const told: unknown[] = [];
    const { options } = base({ "artifact/list": () => ({ artifacts: [] }) });
    const client = await connect({ ...options, onClient: (client) => told.push(client) });
    await client.callTool({ name: "artifact_list", arguments: {} });
    await client.callTool({ name: "artifact_list", arguments: {} });
    // Over HTTP each request is its own instance; over stdio one connection is (counted per process).
    expect(told.length).toBeGreaterThan(0);
    for (const client of told) expect(client).toEqual({ name: "test-harness", version: "1.2.3" });
  });

  it("serves the reference as resources and through docs_search", async () => {
    const { options } = base({ "artifact/list": () => ({ artifacts: [] }) });
    const client = await connect(options);
    const { resources } = await client.listResources();
    expect(resources.map((resource) => resource.uri)).toEqual(
      expect.arrayContaining(["mostra://docs/guide", "mostra://docs/guide/answers"]),
    );
    expect(resources.map((resource) => resource.uri)).not.toContain(
      "mostra://docs/MOSTRA_FIELD_DUPLICATE_ID",
    );
    const read = await client.readResource({ uri: "mostra://docs/MOSTRA_FIELD_DUPLICATE_ID" });
    expect((read.contents[0] as { text: string }).text).toContain("Two fields share one ID");
    const search = await client.callTool({
      name: "docs_search",
      arguments: { query: "submit button" },
    });
    expect(JSON.parse(text(search)).hits[0]).toMatchObject({
      topic: "guide/answers",
      uri: "mostra://docs/guide/answers",
    });
    const whole = await client.callTool({ name: "docs_search", arguments: { topic: "guide" } });
    expect(text(whole)).toContain("Every answer is a field");
  });

  it("gives one person their link from the roster (#183), and the default link otherwise", async () => {
    const link = { url: "http://127.0.0.1:1/a/art_X#t=s", tokenId: "tok_1", scopes: ["view"] };
    const { options, instance } = base({
      "view/default": () => link,
      "roster/add": () => ({
        roster: { round: 1, complete: false, visibility: "private", counts: {}, respondents: [] },
        links: [{ ref: "ada@example.com", link }],
      }),
    });
    const client = await connect(options);
    await client.callTool({
      name: "artifact_open",
      arguments: { artifact: "art_01JZ0000000000000000000000" },
    });
    await client.callTool({
      name: "artifact_open",
      arguments: {
        artifact: "art_01JZ0000000000000000000000",
        viewer: { ref: "ada@example.com", name: "Ada" },
      },
    });
    // Each link, then the version it opens, for an inline page (D175 item 1); one person's link
    // is the roster's, with the owner's own link beside it for the inline page (#318).
    expect(instance.calls.map((call) => call.method)).toEqual([
      "view/default",
      "artifact/get",
      "roster/add",
      "view/default",
      "artifact/get",
    ]);
    expect(instance.calls[2]?.params).toMatchObject({
      respondents: [{ ref: "ada@example.com", name: "Ada" }],
    });
  });

  it("opens one person's hosted link as itself, which this home's launch tickets don't know (the review of #321, finding 3)", async () => {
    const hosted = {
      url: "https://content.example/a/rte_X#t=s",
      tokenId: "tok_hosted",
      scopes: ["view"],
    };
    const own = { url: "http://127.0.0.1:1/a/art_X#t=o", tokenId: "tok_own", scopes: ["view"] };
    const { options } = base({
      "view/default": () => own,
      "artifact/get": () => {
        throw new Error("no version facts");
      },
      "roster/add": () => ({
        roster: { round: 1, complete: false, visibility: "private", counts: {}, respondents: [] },
        links: [{ ref: "ada@example.com", link: hosted }],
      }),
      "view/launch": () => {
        throw new RpcError(
          createDiagnostic("MOSTRA_HYGIENE_TOKEN_INVALID", { message: "No such link here." }),
        );
      },
    });
    const opened: string[] = [];
    const client = await connect({
      ...options,
      browser: {
        open: async (url) => {
          opened.push(url);
          return true;
        },
      },
    });
    const result = await client.callTool({
      name: "artifact_open",
      arguments: {
        artifact: "art_01JZ0000000000000000000000",
        viewer: { ref: "ada@example.com", name: "Ada" },
        open: true,
      },
    });
    expect(result.isError).not.toBe(true);
    expect(opened).toEqual([hosted.url]);
  });

  it("reports a none page's shared state, since it takes no submissions (#115)", async () => {
    const id = "art_01M6H4VZWXKQ9R8SX367CB4F8F";
    const detail = (policy: unknown) => ({
      id,
      title: "Tasks",
      links: [],
      mode: "spa",
      policy,
      createdAt: "2026-11-03T00:00:00.000Z",
      versions: [],
    });
    const none = (message: string) => {
      throw new RpcError(createDiagnostic("MOSTRA_SUBMIT_NOT_FOUND", { message }));
    };
    const { options } = base({
      "artifact/get": () => detail({ policy: "none" }),
      "state/get": () => ({ revision: "3", fields: { "tasks.done": ["```js\nx\n```"] } }),
      "results/get": () => none("no submission"),
    });
    const read = async (opts: McpServerOptions): Promise<string> => {
      const { contents } = await (await connect(opts)).readResource({
        uri: `mostra://artifacts/${id}/report`,
      });
      return (contents[0] as { text: string }).text;
    };
    const report = await read(options);
    expect(report).toContain("## Shared state");
    expect(report).toContain("at revision 3");
    expect(report).toContain('"tasks.done"');
    expect(report).toContain("(none: it takes no submissions)");
    // A fence the values can't close (D101).
    expect(report).toMatch(/````json/);

    const once = base({
      "artifact/get": () => detail({ policy: "once", scope: "per-artifact" }),
      "results/get": () => none("no submission"),
    });
    const plain = await read(once.options);
    expect(plain).not.toContain("## Shared state");
    expect(plain).toContain("(none yet)");
    expect(once.instance.calls.map((call) => call.method)).not.toContain("state/get");
  });

  it("tells onClient of a client that only lists tools, on both eras (Opus review finding 2)", async () => {
    for (const era of ["modern", "legacy"] as const) {
      const seen: { name: string; version?: string }[] = [];
      const { options } = base();
      const client = await connect({ ...options, onClient: (info) => seen.push(info) }, era);
      await client.listTools();
      await client.close();
      expect(seen.length, era).toBeGreaterThan(0);
      expect(seen[0], era).toEqual({ name: "test-harness", version: "1.2.3" });
    }
  });

  it("judges a dropped id on the whole change: a case-changed entry, a deleted one, a swapped one (Opus review of WP-15, finding 4)", async () => {
    const id = "art_01M6GSAP4PFBS48CBX8G53N2FR";
    const page = `export const artifact = defineArtifact({ id: "${id}", title: "A" });\n`;
    const warned = async (args: Record<string, unknown>): Promise<boolean> => {
      const { options, root } = base();
      const dir = join(root, "page");
      await options.workspace.apply(dir, {
        write: [{ path: "index.tsx", content: new TextEncoder().encode(page) }],
        delete: [],
      });
      const client = await connect(options);
      const result = await client.callTool({
        name: "artifact_write",
        arguments: { dir: "page", ...args },
      });
      expect(result.isError).toBeFalsy();
      return "warnings" in (JSON.parse(text(result)) as object);
    };
    const bare = "export default function Page() { return null; }";
    expect(await warned({ files: [{ path: "Index.tsx", content: bare }] })).toBe(true);
    expect(
      await warned({ files: [{ path: "index.jsx", content: bare }], deletes: ["index.tsx"] }),
    ).toBe(true);
    expect(await warned({ files: [], deletes: ["index.tsx"] })).toBe(true);
    // Swapped for another entry that keeps the id, or another file changed: nothing to say.
    expect(
      await warned({
        files: [{ path: "index.mdx", content: `---\nid: ${id}\n---\n` }],
        deletes: ["index.tsx"],
      }),
    ).toBe(false);
    expect(await warned({ files: [{ path: "chart.tsx", content: bare }] })).toBe(false);
  });

  it("serves in tools/list exactly the input schemas the published bundle holds, on both eras (D32; Opus review of WP-15, finding 9)", async () => {
    // Clients freeze what tools/list serves; the bundle is what the api job's snapshot check
    // holds to additive changes, so the two must be one.
    const bundle = JSON.parse(
      readFileSync(new URL("../schemas/mcp-tools.schema.json", import.meta.url), "utf8"),
    ) as { $defs: Record<string, Record<string, unknown>> };
    const idOf = (name: string): string =>
      name
        .split("_")
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join("")
        .concat("Input");
    for (const era of ["modern", "legacy"] as const) {
      const { tools } = await (await connect(base().options, era)).listTools();
      for (const tool of tools) {
        const { $schema: _ignored, ...served } = tool.inputSchema as Record<string, unknown>;
        expect(served, `${era} ${tool.name}`).toEqual(bundle.$defs[idOf(tool.name)]);
      }
    }
  });
});
