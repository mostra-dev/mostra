/**
 * After Astro's build (AX-07, D187): every page gets its Markdown copy beside it (`/cli` and
 * `/cli.md`), the generated pages' from `scripts/content.ts`, the hand-written ones from their own
 * source; and the build fails if any address the bundled reference links to (every diagnostic's
 * `docs`, every `mostra docs` topic) has no page, so a link a release makes always resolves.
 *
 *   node scripts/finish.ts
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { APP, GENERATED, MARKDOWN, ROOT } from "./content.ts";

const DIST = join(APP, "dist");
const CONTENT = join(APP, "src", "content", "docs");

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

/**
 * Every link on the site's own pages to an address the site doesn't serve: a page (`/cli` as
 * `cli.html`, `/gallery` as `gallery.html`), a copy, an image or a file, anchors and queries left
 * off. Links to other sites aren't followed.
 */
export function brokenLinks(dist: string): string[] {
  const pages = (function walk(prefix: string): string[] {
    return readdirSync(join(dist, prefix), { withFileTypes: true }).flatMap((entry) => {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) return walk(path);
      return entry.name.endsWith(".html") ? [path] : [];
    });
  })("");
  const serves = (address: string): boolean => {
    const path = decodeURIComponent(address.split(/[?#]/)[0] ?? "").replace(/^\/+|\/+$/g, "");
    if (path === "") return true;
    return [path, `${path}.html`, `${path}/index.html`].some((candidate) =>
      existsSync(join(dist, candidate)),
    );
  };
  const broken = new Set<string>();
  for (const page of pages) {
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
    return !existsSync(join(DIST, `${address}.html`)) || !existsSync(join(DIST, `${address}.md`));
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
  console.log(
    `✓ ${written} Markdown copies; all ${topics.length} linked addresses and every link on the site resolve in ${relative(APP, DIST)}`,
  );
}
