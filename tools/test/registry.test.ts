/**
 * The hosted service's "beta" label and its registry entry (WP-26): the docs pages about the
 * hosted service and `server.json` say "beta" exactly while the plugin's definition does
 * (`remoteMcp.beta`), so the label comes off in one change and these tests name every place that
 * change touches; and the registry check refuses each way `server.json` can drift.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fromRoot } from "../lib/repo.ts";
import { PLUGIN } from "../plugins/definition.ts";
import { REGISTRY_NAME, registryIcon, registryProblems } from "../registry/check.ts";

/**
 * Every place the docs site names the hosted service: its page, sharing to it, remote servers,
 * the quickstart, and the sidebar's entry for it (the Opus review of WP-26, finding 7).
 */
const PLACES = [
  ...["hosted.md", "how-to/share-outside.md", "remote-servers.md", "quickstart.md"].map((page) =>
    join("apps", "docs", "src", "content", "docs", page),
  ),
  join("apps", "docs", "astro.config.mjs"),
];

describe("the hosted service's beta label", () => {
  const beta = PLUGIN.features.remoteMcp.enabled && PLUGIN.features.remoteMcp.beta;
  for (const place of PLACES) {
    it(`${place} says "beta" exactly while remoteMcp.beta is on`, () => {
      const text = readFileSync(fromRoot(...place.split(/[\\/]/)), "utf8");
      expect(/\bbeta\b/i.test(text)).toBe(beta);
    });
  }
});

/** A copy of what the registry check reads, with `server.json` changed by `edit`. */
function root(edit: (server: Record<string, unknown>) => void): string {
  const dir = mkdtempSync(join(tmpdir(), "registry-"));
  cpSync(fromRoot("tools", "registry", "schemas"), join(dir, "tools", "registry", "schemas"), {
    recursive: true,
  });
  cpSync(fromRoot("packages", "cli", "package.json"), join(dir, "packages", "cli", "package.json"));
  if (PLUGIN.icon !== undefined) cpSync(fromRoot(PLUGIN.icon), join(dir, PLUGIN.icon));
  const server = JSON.parse(readFileSync(fromRoot("server.json"), "utf8")) as Record<
    string,
    unknown
  >;
  edit(server);
  writeFileSync(join(dir, "server.json"), JSON.stringify(server));
  return dir;
}

describe("server.json, the MCP Registry's entry", () => {
  it("holds as committed", () => {
    expect(registryProblems()).toEqual([]);
  });

  it("is refused when its name, version, package or remote drift", () => {
    expect(registryProblems(root((s) => (s["name"] = "io.github.someone/mostra")))).toEqual(
      expect.arrayContaining([expect.stringContaining(`want ${REGISTRY_NAME}`)]),
    );
    expect(registryProblems(root((s) => (s["version"] = "0.0.1")))).toEqual(
      expect.arrayContaining([expect.stringContaining("versions.ts sync")]),
    );
    expect(
      registryProblems(
        root((s) => (s["remotes"] = [{ type: "sse", url: "https://example.com/sse" }])),
      ),
    ).toEqual(expect.arrayContaining([expect.stringContaining("the plugin's remote MCP server")]));
    expect(
      registryProblems(
        root((s) => (s["description"] = "Pages your agent writes and people answer.")),
      ),
    ).toEqual(expect.arrayContaining([expect.stringContaining("beta")]));
    expect(registryProblems(root((s) => (s["description"] = "x".repeat(101))))).toEqual(
      expect.arrayContaining([expect.stringContaining("registry's schema")]),
    );
  });

  it("names the plugin's icon, as the plugin's repository serves it (D193 item 2)", () => {
    const expected = registryIcon();
    const icon = "icon" in expected ? expected.icon : undefined;
    expect(icon).toEqual({
      src: "https://raw.githubusercontent.com/mostra-dev/mostra-plugin/main/assets/icon.png",
      mimeType: "image/png",
      sizes: ["512x512"],
    });
    const iconProblem = expect.arrayContaining([expect.stringContaining("the plugin's icon")]);
    // No icon: the registry shows none.
    expect(registryProblems(root((s) => delete s["icons"]))).toEqual(iconProblem);
    // Another address, another size, or a second icon.
    for (const edit of [
      { src: "https://raw.githubusercontent.com/mostra-dev/mostra/main/icon.png" },
      { sizes: ["1024x1024"] },
      { mimeType: "image/webp" },
    ])
      expect(
        registryProblems(root((s) => (s["icons"] = [{ ...(icon as object), ...edit }]))),
      ).toEqual(iconProblem);
    expect(registryProblems(root((s) => (s["icons"] = [icon, icon])))).toEqual(iconProblem);
    // The same icon with its keys in another order is the same icon (the review of #389).
    const { src, mimeType, sizes } = icon as { src: string; mimeType: string; sizes: string[] };
    expect(registryProblems(root((s) => (s["icons"] = [{ sizes, mimeType, src }])))).toEqual([]);
    // A plugin icon that can't be read is a problem the check names, never a crash.
    const missing = root(() => {});
    rmSync(join(missing, PLUGIN.icon as string));
    expect(registryProblems(missing)).toEqual(
      expect.arrayContaining([expect.stringContaining("the plugin's icon, can't be read")]),
    );
    // A size the registry's schema refuses is refused by the schema too.
    expect(
      registryProblems(root((s) => (s["icons"] = [{ ...(icon as object), sizes: ["big"] }]))),
    ).toEqual(expect.arrayContaining([expect.stringContaining("registry's schema")]));
  });
});
