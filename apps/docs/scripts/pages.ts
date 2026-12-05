#!/usr/bin/env node
/**
 * The GitHub Pages redirect site (AX-07, D187 item 5): every link a released version made to the
 * earlier docs address (`https://mostra-dev.github.io/mostra/<path>`, the `docs` of every
 * diagnostic and `mostra docs` topic) keeps resolving, to the same path on `docs.mostradev.com`.
 * GitHub Pages sends no redirects, so each known path gets a page with a meta refresh, a canonical
 * link and a visible link, and `404.html` forwards any other path by script.
 *
 *   node --conditions=@mostra/source apps/docs/scripts/pages.ts --out <dir>
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { docsIndex } from "@mostra/mcp";
import { ROOT } from "./content.ts";

/** The earlier address's path under its host, which GitHub Pages serves the project site at. */
export const OLD_PREFIX = "/mostra";
/** Where everything now lives. */
export const NEW_BASE = "https://docs.mostradev.com";

function escapeAttribute(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

/** The page that sends a visitor of one old path to its new address. */
export function redirectPage(target: string): string {
  const href = escapeAttribute(target);
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    `<title>Moved to ${href}</title>`,
    `<link rel="canonical" href="${href}">`,
    `<meta http-equiv="refresh" content="0; url=${href}">`,
    '<meta name="robots" content="noindex">',
    "</head>",
    "<body>",
    `<p>Mostra's documentation moved to <a href="${href}">${href}</a>.</p>`,
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

/** The page GitHub Pages shows for any path it has no page for: it forwards the same path. */
export function notFoundPage(): string {
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    "<title>Mostra's documentation moved</title>",
    '<meta name="robots" content="noindex">',
    "<script>",
    `var path = location.pathname.replace(/^${OLD_PREFIX.replace("/", "\\/")}(?=\\/|$)/, "");`,
    `location.replace(${JSON.stringify(NEW_BASE)} + path + location.search + location.hash);`,
    "</script>",
    "</head>",
    "<body>",
    `<p>Mostra's documentation moved to <a href="${NEW_BASE}">${NEW_BASE}</a>.</p>`,
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

/** Writes the site for `paths` (the new site's paths, `/cli`, `/errors/MOSTRA_X`) into `out`. */
export function writeRedirectSite(out: string, paths: readonly string[]): number {
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "index.html"), redirectPage(`${NEW_BASE}/`));
  writeFileSync(join(out, "404.html"), notFoundPage());
  // No Jekyll: GitHub Pages serves the files as they are.
  writeFileSync(join(out, ".nojekyll"), "");
  // Each path as a file and as a folder's index: GitHub Pages answers `/mostra/guide` from
  // `guide.html`, or, where `guide/` is a folder too (`/guide/<topic>`), may send the client to
  // `/mostra/guide/` first, which only `guide/index.html` answers without the script-only 404
  // (the Opus review of WP-26, finding 8).
  for (const path of paths) {
    const relative = path.replace(/^\/+/, "");
    const page = redirectPage(`${NEW_BASE}${path}`);
    for (const file of [join(out, `${relative}.html`), join(out, relative, "index.html")]) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, page);
    }
  }
  return paths.length;
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { out: { type: "string" } } });
  if (!values.out) {
    console.error("usage: node --conditions=@mostra/source apps/docs/scripts/pages.ts --out <dir>");
    process.exit(2);
  }
  const topics = docsIndex(join(ROOT, "docs", "reference"), join(ROOT, "skills", "mostra"));
  const paths = topics.map((topic) => new URL(topic.url).pathname);
  const count = writeRedirectSite(values.out, paths);
  console.log(`✓ ${count} redirect pages and a 404 that forwards the rest, in ${values.out}`);
}
