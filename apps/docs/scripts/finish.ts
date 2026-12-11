/**
 * After Astro's build (AX-07, D187): every page gets its Markdown copy beside it (`/cli` and
 * `/cli.md`), the generated pages' from `scripts/content.ts`, the hand-written ones from their own
 * source; and the build fails if any address the bundled reference links to (every diagnostic's
 * `docs`, every `mostra docs` topic) has no page, so a link a release makes always resolves, or if
 * a page names any address but the one it is served at (its canonical, `og:url`, the sitemap, the
 * site's own links), so search engines index each page at its one address.
 *
 *   node scripts/finish.ts
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { DEFAULT_DOCS_BASE } from "@mostra/protocol";
import { APP, GENERATED, MARKDOWN, ROOT } from "./content.ts";

const DIST = join(APP, "dist");
const CONTENT = join(APP, "src", "content", "docs");
/** The address the site is built for, as `astro.config.mjs` reads it. */
const SITE = process.env["DOCS_SITE"] ?? DEFAULT_DOCS_BASE;

/** The `.md` and `.mdx` files below `dir`, relative to it. */
function sources(dir: string, prefix = ""): string[] {
  return readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((entry) => {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return sources(dir, path);
    return /\.mdx?$/.test(entry.name) ? [path] : [];
  });
}

/** A hand-written page's Markdown copy: its title as the heading, then its body. */
function copyOf(source: string): string {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(source);
  const front = match?.[1] ?? "";
  const title = /^title:\s*(.+)$/m.exec(front)?.[1]?.replace(/^["']|["']$/g, "") ?? "";
  const description = /^description:\s*(.+)$/m.exec(front)?.[1]?.replace(/^["']|["']$/g, "");
  const tagline = /^\s+tagline:\s*(.+)$/m.exec(front)?.[1];
  const body = source
    .slice(match ? match[0].length : 0)
    .replace(
      /^:::(\w+)(?:\[(.+?)\])?\n([\s\S]*?)\n:::$/gm,
      (_all, _kind, label, text) => `> **${label ?? "Note"}:** ${String(text).trim()}`,
    )
    .trim();
  const lead = tagline ?? description;
  return `# ${title}\n\n${lead ? `${lead}\n\n` : ""}${body}\n`;
}

/** The HTML files below `dist`, relative to it (`cli/index.html`). */
function pagesOf(dist: string, prefix = ""): string[] {
  return readdirSync(join(dist, prefix), { withFileTypes: true }).flatMap((entry) => {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return pagesOf(dist, path);
    return entry.name.endsWith(".html") ? [path] : [];
  });
}

/** The address a built page is served at: `cli/index.html` is `/cli`, `index.html` is `/`. */
export function servedAt(page: string): string {
  return `/${page.replace(/(^|\/)index\.html$/, "").replace(/\.html$/, "")}`;
}

/** The built page served at `address` (`/cli` is `cli/index.html`), if the build has one. */
function pageAt(dist: string, address: string): string | undefined {
  const path = address.replace(/^\/+|\/+$/g, "");
  const page = path === "" ? "index.html" : `${path}/index.html`;
  return existsSync(join(dist, page)) ? page : undefined;
}

/**
 * Every link on the site's own pages to an address the site doesn't serve: a page (`/cli` as
 * `cli/index.html`), a copy, an image or a file, anchors and queries left off. Links to other
 * sites aren't followed.
 */
export function brokenLinks(dist: string): string[] {
  const serves = (address: string): boolean => {
    const path = decodeURIComponent(address.split(/[?#]/)[0] ?? "").replace(/^\/+|\/+$/g, "");
    if (path === "") return true;
    const file = join(dist, path);
    return (existsSync(file) && statSync(file).isFile()) || pageAt(dist, path) !== undefined;
  };
  const broken = new Set<string>();
  for (const page of pagesOf(dist)) {
    const html = readFileSync(join(dist, page), "utf8");
    for (const match of html.matchAll(/\s(?:href|src)="(\/[^"/][^"]*|\/)"/g)) {
      const address = match[1] as string;
      if (address.startsWith("//")) continue;
      if (!serves(address)) broken.add(`${page}: ${address}`);
    }
  }
  return [...broken].sort();
}

/**
 * Every place the built site names a page by an address other than the one it is served at, for
 * the site at `site`: a page whose canonical or `og:url` isn't its own address (`/cli`'s is
 * `https://docs.mostradev.com/cli`, never `/cli.html`, which only redirects), a sitemap entry
 * that isn't a page's address, a link to a page's `.html` or trailing-slash form, and a
 * `robots.txt` that doesn't name the sitemap. The 404 page is served at every missing address
 * and named by none.
 */
export function addressProblems(dist: string, site: string): string[] {
  const origin = new URL(site).origin;
  const problems: string[] = [];
  for (const page of pagesOf(dist)) {
    if (page === "404.html") continue;
    const html = readFileSync(join(dist, page), "utf8");
    const own = new URL(servedAt(page), site).href;
    const canonical = /<link rel="canonical" href="([^"]*)"/.exec(html)?.[1];
    if (canonical !== own)
      problems.push(`${page}: canonical ${canonical ?? "missing"}, not ${own}`);
    const url = /<meta property="og:url" content="([^"]*)"/.exec(html)?.[1];
    if (url !== own) problems.push(`${page}: og:url ${url ?? "missing"}, not ${own}`);
    const links = html.replace(/<link rel="canonical"[^>]*>/, "");
    for (const match of links.matchAll(/\shref="([^"]*)"/g)) {
      const href = match[1] as string;
      const local = href.startsWith(`${origin}/`) ? href.slice(origin.length) : href;
      if (!local.startsWith("/") || local.startsWith("//")) continue;
      const path = local.split(/[?#]/)[0] as string;
      if (path.endsWith(".html") || (path !== "/" && path.endsWith("/"))) {
        problems.push(`${page}: links to ${href}, not the page's own address`);
      }
    }
  }
  const sitemaps = readdirSync(dist).filter((file) => /^sitemap-\d+\.xml$/.test(file));
  if (sitemaps.length === 0) problems.push("no sitemap");
  for (const sitemap of sitemaps) {
    for (const match of readFileSync(join(dist, sitemap), "utf8").matchAll(
      /<loc>([^<]*)<\/loc>/g,
    )) {
      const loc = match[1] as string;
      const address = new URL(loc);
      const page = address.origin === origin ? pageAt(dist, address.pathname) : undefined;
      if (page === undefined || new URL(servedAt(page), site).href !== loc) {
        problems.push(`${sitemap}: ${loc} isn't a page's own address`);
      }
    }
  }
  const robots = existsSync(join(dist, "robots.txt"))
    ? readFileSync(join(dist, "robots.txt"), "utf8")
    : "";
  if (!robots.split("\n").includes(`Sitemap: ${new URL("sitemap-index.xml", site).href}`)) {
    problems.push("robots.txt doesn't name the sitemap");
  }
  return problems;
}

/**
 * The site's addresses a Markdown text links to (`https://docs.mostradev.com/self-hosting` is
 * `/self-hosting`, the site's root is `/`), anchors and queries left off: the repository's README
 * links people meeting Mostra to them, so each must have its page (MT-10).
 */
export function siteAddresses(markdown: string): string[] {
  const found = new Set<string>();
  for (const match of markdown.matchAll(
    /https:\/\/docs\.mostradev\.com(?=[/\s)"'<>#?]|$)(\/[^\s)"'<>#?]*)?/g,
  )) {
    const path = (match[1] ?? "/").replace(/\/+$/, "");
    found.add(path === "" ? "/" : path);
  }
  return [...found].sort();
}

/** The address a content file is served at: `how-to/approval.md` is `/how-to/approval`. */
function addressOf(file: string): string {
  const path = file.replace(/\.mdx?$/, "").replace(/(^|\/)index$/, "");
  return path === "" ? "index" : path;
}

if (import.meta.main) {
  let written = 0;
  // The generated pages' copies, as content.ts wrote them.
  for (const file of sources(MARKDOWN)) {
    const address = addressOf(file);
    const target = join(DIST, `${address}.md`);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(join(MARKDOWN, file), target);
    written++;
  }
  // The hand-written pages' copies, from their own source.
  for (const file of sources(CONTENT)) {
    const top = file.split("/")[0] as string;
    if (GENERATED.includes(top) || GENERATED.includes(file)) continue;
    const target = join(DIST, `${addressOf(file)}.md`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, copyOf(readFileSync(join(CONTENT, file), "utf8")));
    written++;
  }
  // Every address a released diagnostic or `mostra docs` topic links to has its page and its copy.
  // And every address the repository's README links people to (MT-10).
  const topics = [
    ...(JSON.parse(readFileSync(join(APP, ".generated", "topics.json"), "utf8")) as string[]),
    ...siteAddresses(readFileSync(join(ROOT, "README.md"), "utf8")).filter((path) => path !== "/"),
  ];
  const missing = topics.filter((path) => {
    const address = path.replace(/^\//, "");
    return pageAt(DIST, path) === undefined || !existsSync(join(DIST, `${address}.md`));
  });
  if (missing.length > 0) {
    console.error(
      `✗ ${missing.length} linked addresses have no page:\n  ${missing.slice(0, 20).join("\n  ")}`,
    );
    process.exit(1);
  }
  for (const file of [
    "llms.txt",
    "llms-full.txt",
    "llms-small.txt",
    "gallery.json",
    "sitemap-index.xml",
    "robots.txt",
  ]) {
    if (!existsSync(join(DIST, file))) {
      console.error(`✗ dist/${file} is missing`);
      process.exit(1);
    }
  }
  const broken = brokenLinks(DIST);
  if (broken.length > 0) {
    console.error(`✗ ${broken.length} links lead nowhere:\n  ${broken.slice(0, 20).join("\n  ")}`);
    process.exit(1);
  }
  const named = addressProblems(DIST, SITE);
  if (named.length > 0) {
    console.error(
      `✗ ${named.length} places name a page by an address it isn't served at:\n  ${named.slice(0, 20).join("\n  ")}`,
    );
    process.exit(1);
  }
  console.log(
    `✓ ${written} Markdown copies; all ${topics.length} linked addresses and every link on the site resolve, and every page is named by its own address, in ${relative(APP, DIST)}`,
  );
}
