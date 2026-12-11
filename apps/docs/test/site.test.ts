/**
 * The site as it builds (AX-07, D187): every address a release links to has its page and its
 * Markdown copy, the agents' files are there, the gallery's data names this release, a
 * diagnostic's link from an earlier release resolves at the same path, and every page is named by
 * the one address it is served at. Built once, by the real build (`pnpm --filter @mostra/docs
 * site`'s three steps).
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_DOCS_BASE } from "@mostra/protocol";
import { beforeAll, describe, expect, it } from "vitest";
import { APP, ROOT, releaseVersion } from "../scripts/content.ts";
import { addressProblems, brokenLinks, servedAt, siteAddresses } from "../scripts/finish.ts";

const DIST = join(APP, "dist");
const read = (path: string): string => readFileSync(join(DIST, path), "utf8");

beforeAll(() => {
  const node = (script: string) =>
    execFileSync(process.execPath, ["--conditions=@mostra/source", script], {
      cwd: APP,
      stdio: "pipe",
    });
  node("scripts/content.ts");
  execFileSync(
    process.execPath,
    [join(APP, "node_modules", "astro", "bin", "astro.mjs"), "build"],
    {
      cwd: APP,
      stdio: "pipe",
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: "1" },
    },
  );
  node("scripts/finish.ts");
}, 300_000);

describe("the docs site's build", () => {
  it("has a page and a Markdown copy at every address the release's diagnostics and topics link to", () => {
    const topics = JSON.parse(
      readFileSync(join(APP, ".generated", "topics.json"), "utf8"),
    ) as string[];
    expect(topics.length).toBeGreaterThan(200);
    for (const path of topics) {
      const address = path.replace(/^\//, "");
      expect(existsSync(join(DIST, address, "index.html")), `${path}`).toBe(true);
      expect(existsSync(join(DIST, `${address}.md`)), `${path}.md`).toBe(true);
    }
    // A link the previous release made, at the same path under the new base.
    expect(read("errors/MOSTRA_CLI_USAGE.md")).toMatch(/^# MOSTRA_CLI_USAGE\n/);
    expect(read("errors/MOSTRA_CLI_USAGE/index.html")).toContain("MOSTRA_CLI_USAGE");
    // And every link on the site's own pages leads somewhere it serves.
    expect(brokenLinks(DIST)).toEqual([]);
  });

  it("names every page by the one address it is served at: canonical, og:url, sitemap, links", () => {
    expect(addressProblems(DIST, DEFAULT_DOCS_BASE)).toEqual([]);
    const head = (page: string, pattern: RegExp) => pattern.exec(read(page))?.[1];
    for (const [page, address] of [
      ["index.html", "https://docs.mostradev.com/"],
      ["cli/index.html", "https://docs.mostradev.com/cli"],
      ["errors/MOSTRA_CLI_USAGE/index.html", "https://docs.mostradev.com/errors/MOSTRA_CLI_USAGE"],
      ["how-to/approval/index.html", "https://docs.mostradev.com/how-to/approval"],
    ] as const) {
      expect(new URL(servedAt(page), DEFAULT_DOCS_BASE).href).toBe(address);
      expect(head(page, /<link rel="canonical" href="([^"]*)"/), page).toBe(address);
      expect(head(page, /<meta property="og:url" content="([^"]*)"/), page).toBe(address);
    }
    expect(read("sitemap-0.xml")).toContain("<loc>https://docs.mostradev.com/cli</loc>");
    expect(read("robots.txt")).toContain("Sitemap: https://docs.mostradev.com/sitemap-index.xml\n");
    // The sidebar links each page by that address too.
    expect(read("quickstart/index.html")).toContain('href="/how-to/approval"');
    expect(read("quickstart/index.html")).not.toContain('href="/how-to/approval.html"');
  });

  it("finds a page named by another form of its address", () => {
    const dist = mkdtempSync(join(tmpdir(), "docs-addresses-"));
    mkdirSync(join(dist, "cli"));
    const page = (canonical: string, link: string) =>
      `<link rel="canonical" href="${canonical}"/><meta property="og:url" content="${canonical}"/><a href="${link}">`;
    writeFileSync(join(dist, "index.html"), page("https://docs.mostradev.com/", "/cli"));
    writeFileSync(
      join(dist, "cli", "index.html"),
      page("https://docs.mostradev.com/cli.html", "/index.html"),
    );
    writeFileSync(
      join(dist, "sitemap-0.xml"),
      "<loc>https://docs.mostradev.com/</loc><loc>https://docs.mostradev.com/cli/</loc>",
    );
    expect(addressProblems(dist, "https://docs.mostradev.com")).toEqual([
      "cli/index.html: canonical https://docs.mostradev.com/cli.html, not https://docs.mostradev.com/cli",
      "cli/index.html: og:url https://docs.mostradev.com/cli.html, not https://docs.mostradev.com/cli",
      "cli/index.html: links to /index.html, not the page's own address",
      "sitemap-0.xml: https://docs.mostradev.com/cli/ isn't a page's own address",
      "robots.txt doesn't name the sitemap",
    ]);
  });

  it("has a page and a copy at every address the repository's README links to (MT-10)", () => {
    const addresses = siteAddresses(readFileSync(join(ROOT, "README.md"), "utf8"));
    expect(addresses).toContain("/self-hosting");
    for (const path of addresses.filter((one) => one !== "/")) {
      const address = path.replace(/^\//, "");
      expect(existsSync(join(DIST, address, "index.html")), path).toBe(true);
      expect(existsSync(join(DIST, `${address}.md`)), `${path}.md`).toBe(true);
    }
  });

  it("reads the site's addresses out of Markdown, anchors and queries left off", () => {
    expect(
      siteAddresses(
        "[a](https://docs.mostradev.com) [b](https://docs.mostradev.com/guide/mcp#inline) " +
          "<https://docs.mostradev.com/errors/> https://docs.mostradev.com/cli?x=1 " +
          "[c](https://mostradev.com/use) [d](https://docs.mostradev.com.example/x)",
      ),
    ).toEqual(["/", "/cli", "/errors", "/guide/mcp"]);
    expect(siteAddresses("https://docs.mostradev.com.example/x")).toEqual([]);
  });

  it("writes llms.txt and its full and small sets, and every hand-written page's copy", () => {
    expect(read("llms.txt")).toMatch(/^# Mostra\n/);
    expect(read("llms-full.txt").length).toBeGreaterThan(100_000);
    expect(existsSync(join(DIST, "llms-small.txt"))).toBe(true);
    for (const page of [
      "index",
      "quickstart",
      "security",
      "remote-servers",
      "teams",
      "hosted",
      "how-to/approval",
    ]) {
      expect(read(`${page}.md`)).toMatch(/^# \S/);
    }
    // Each page names its copy in its head.
    expect(read("quickstart/index.html")).toContain(
      '<link rel="alternate" type="text/markdown" href="/quickstart.md">',
    );
  });

  it("covers the telemetry event list, the templates and the remote server's pages", () => {
    expect(read("telemetry.md")).toContain("cli.command");
    expect(read("templates.md")).toContain("--template panel");
    expect(read("self-hosting.md").length).toBeGreaterThan(1000);
  });

  it("writes the gallery's data for this release, every capture beside it", () => {
    const gallery = JSON.parse(read("gallery.json")) as {
      version: string;
      entries: {
        id: string;
        capture: { desktop: string; mobile: string };
        makeOneLikeThis: string;
      }[];
    };
    expect(gallery.version).toBe(releaseVersion());
    expect(gallery.entries.length).toBeGreaterThanOrEqual(12);
    for (const entry of gallery.entries) {
      expect(existsSync(join(DIST, entry.capture.desktop)), entry.id).toBe(true);
      expect(existsSync(join(DIST, entry.capture.mobile)), entry.id).toBe(true);
      expect(entry.makeOneLikeThis).toContain(`@mostra/cli@${gallery.version}`);
      expect(existsSync(join(DIST, "gallery", entry.id, "index.html")), entry.id).toBe(true);
    }
  });
});
