/**
 * Pages built `browser`-only (MT-08): on a machine an operator's key links, a chat app's page is
 * built and hosted only when nothing it brings runs outside a browser. Its client code still runs
 * in verify's browser, behind the egress guard; nothing else of it ever runs on that machine:
 *
 * - no server functions or actions, and no live sources (`live.ts`): the build's own record of
 *   them refuses the page before verify starts any worker;
 * - no demo build, no terminal, no plugin: the manifest and the lockfile refuse it before anything
 *   is built or installed;
 * - no package beyond Mostra's own: the warm set and the kit's libraries at the kit's pins, which
 *   Mostra ships and checks, install with their scripts held; any other npm package (whose install
 *   scripts or stylesheets could run code in the build) is refused;
 * - no Tailwind `@plugin` or `@config`, which load a JavaScript module into the build: every file
 *   the build reads as a stylesheet is read for them, as CSS reads it, before the build.
 *
 * Each refusal is `MOSTRA_REMOTE_PAGE_RUNS_CODE`, naming what the page brings, so the agent knows
 * to leave it out or to build the page on the person's own linked computer.
 */

import { existsSync } from "node:fs";
import { lstat, open, readFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { createDiagnostic, type Diagnostic, RpcError } from "@mostra/protocol";

/**
 * The session attribute that runs a session's verify, publish and create `browser`-only: set by
 * the owner's relayed authoring for a machine an operator's key links, never by any client.
 */
export const PAGE_CODE_ATTRIBUTE = "mostra.pageCode";

/** How a request may build: the page's code and all, or only what runs in a browser. */
export type PageCode = "run" | "browser";

/** The refusal of a page that brings `what` of its own to run outside a browser. */
export function pageRunsCode(what: string): Diagnostic {
  return createDiagnostic("MOSTRA_REMOTE_PAGE_RUNS_CODE", {
    message: `This page brings ${what}, and this machine builds only pages that run nothing of their own outside a browser.`,
  });
}

/** {@link pageRunsCode} as an error to throw. */
export function refusePageCode(what: string): RpcError {
  return new RpcError(pageRunsCode(what));
}

/**
 * Whether a stylesheet holds an at-rule that loads a JavaScript module into a Tailwind build
 * (`@plugin`, `@config`), read as CSS reads it: comments gone and escapes decoded, so
 * `@\70lugin` is `@plugin` and a comment that names one is no rule.
 */
export function cssLoadsCode(text: string): boolean {
  return /@(plugin|config)(?![\w-])/i.test(cssPlain(text));
}

/** A file larger than this, which the build reads as source, isn't read here: it is refused. */
const FILE_READ_MAX = 16 * 1024 * 1024;

/** The script extensions a `"use server"` module or a live source may have. */
const SCRIPT = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

/**
 * What a built version's record says it brings to run outside a browser (MT-08), or `undefined`:
 * server functions or actions, live sources, or any server build at all.
 */
export function serverCodeOf(
  registry: {
    readonly actions: readonly { readonly id: string }[];
    readonly liveSources?: readonly { readonly key: string }[];
  },
  server: boolean,
): string | undefined {
  const action = registry.actions[0];
  if (action !== undefined) return `server functions or actions (${action.id})`;
  const live = registry.liveSources?.[0];
  if (live !== undefined) return `a live source (live.ts: ${live.key})`;
  return server ? "server code" : undefined;
}

/**
 * What a built version directory brings to run outside a browser (its `registry.json` and server
 * build), or `undefined`. A directory whose record can't be read counts as bringing server code.
 */
export async function versionServerCode(dir: string): Promise<string | undefined> {
  let registry: { actions?: { id: string }[]; liveSources?: { key: string }[] };
  try {
    registry = JSON.parse(await readFile(join(dir, "registry.json"), "utf8")) as typeof registry;
  } catch {
    return "server code";
  }
  const server = await lstat(join(dir, "server", "entry.mjs")).then(
    () => true,
    () => false,
  );
  return serverCodeOf(
    {
      actions: registry.actions ?? [],
      ...(registry.liveSources ? { liveSources: registry.liveSources } : {}),
    },
    server,
  );
}

/**
 * What a template's files bring to run outside a browser (MT-08), or `undefined`: `"use server"`
 * modules, a live source, or an at-rule that loads code. Its demos and terminals are the
 * manifest's, which the caller reads.
 */
export function templatePageCode(files: ReadonlyMap<string, string>): string | undefined {
  for (const [path, text] of files) {
    if (SCRIPT.test(path) && /^live\.[a-z]+$/.test(path)) return "a live source (live.ts)";
    if (SCRIPT.test(path) && /["']use server["']/.test(text))
      return `server functions or actions (${path})`;
    if (STYLESHEET.test(path) && cssLoadsCode(text))
      return `a Tailwind @plugin or @config (${path})`;
  }
  return undefined;
}

/** Files Vite builds as stylesheets, whatever imports them. */
const STYLESHEET = /\.(css|less|sass|scss|styl|stylus|pcss|postcss|sss)$/i;

/**
 * A module specifier Vite builds as a stylesheet: Vite tests its CSS languages on the whole ID,
 * query included, so `./notes.txt?x.css` is built as CSS from `notes.txt`.
 */
const CSS_REQUEST = /\.(css|less|sass|scss|styl|stylus|pcss|postcss|sss)(?:$|\?)/i;

/** Scripts and documents whose `new URL(…, import.meta.url)` Vite builds as an asset. */
const MODULE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|md|mdx)$/i;

/**
 * A stylesheet's text as CSS reads it, for the reference check: comments gone and escapes decoded
 * (`\\69 mport` is `import`, `\\2f` a `/`), so no spelling hides a reference.
 */
function cssPlain(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?(?:\*\/|$)/g, " ")
    .replace(
      /\\([0-9a-fA-F]{1,6})[ \t\n\r\f]?|\\([\s\S])/g,
      (_all, hex: string | undefined, char: string) => {
        if (hex === undefined) return char;
        const code = Number.parseInt(hex, 16);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "\uFFFD";
      },
    );
}

/**
 * What a stylesheet names: what the build reads as stylesheets (`@import`, `@reference`, a CSS
 * module's `composes … from`), what Tailwind's scanner reads as text (`@source`, `source(…)`), and
 * its URLs.
 */
function cssReferences(text: string): { imports: string[]; sources: string[]; urls: string[] } {
  const plain = cssPlain(text);
  const imports: string[] = [];
  const sources: string[] = [];
  const urls: string[] = [];
  for (const found of plain.matchAll(
    /@(import|reference|source)(?![\w-])\s*(?:not\s+)?(?:url\(\s*)?(["']?)([^"'\s;)]*)\2/gi,
  )) {
    const target = found[3] ?? "";
    // Tailwind's `@source inline("…")` names classes, not a file.
    if ((found[1] ?? "").toLowerCase() === "source") {
      if (!/^inline\(/i.test(target)) sources.push(target);
    } else imports.push(target);
  }
  for (const found of plain.matchAll(/\burl\(\s*(["']?)([^"')]*?)\1\s*\)/gi))
    urls.push(found[2] ?? "");
  for (const set of plain.matchAll(/image-set\(([^)]*)\)/gi)) {
    for (const found of (set[1] ?? "").matchAll(/(["'])(.*?)\1/g)) urls.push(found[2] ?? "");
  }
  // Tailwind's `source(…)` (on an `@import` or `@tailwind`) names a directory its scanner reads,
  // and a CSS module's `composes: … from "…"` a stylesheet the build reads.
  for (const found of plain.matchAll(/\bsource\(\s*(["']?)([^"')]*?)\1\s*\)/gi)) {
    const target = (found[2] ?? "").trim();
    if (target.toLowerCase() !== "none") sources.push(target === "" ? "." : target);
  }
  for (const found of plain.matchAll(/\bcomposes\s*:[^;{}]*?\bfrom\s+(["'])([^"']*)\1/gi)) {
    imports.push(found[2] ?? "");
  }
  return { imports, sources, urls };
}

/**
 * The page's own file a stylesheet's import or a module's specifier names, if any: relative to the
 * naming file, from the page's root for `@/` (the build's alias), and a bare name relative to the
 * stylesheet first, as the build's CSS resolvers read it; a query is no part of the file.
 */
function ownFile(
  root: string,
  from: string,
  target: string,
  bare: "relative" | "package",
): string | undefined {
  const path = target.split("?")[0] ?? target;
  if (path === "") return undefined;
  const resolved = path.startsWith("@/")
    ? resolve(root, path.slice(2))
    : path.startsWith(".") || bare === "relative"
      ? resolve(dirname(join(root, from)), path)
      : undefined;
  if (resolved === undefined) return undefined;
  const between = relative(root, resolved);
  if (between === "" || between.startsWith("..") || isAbsolute(between)) return undefined;
  return between.split("\\").join("/");
}

/** Whether `target`, named by the file at `from` (both under `root`), resolves to `root` or inside it. */
function inside(root: string, from: string, target: string): boolean {
  const resolved = resolve(dirname(join(root, from)), target);
  const between = relative(root, resolved);
  return !between.startsWith("..") && !isAbsolute(between);
}

/** Whether a build here may not read what a stylesheet imports. */
function importRefused(root: string, from: string, target: string): boolean {
  if (target === "") return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || /^[/\\~]/.test(target)) return true;
  if (target.startsWith(".")) return !inside(root, from, target);
  // A package's stylesheet, resolved among the build's packages: never one that climbs out.
  return target.split(/[/\\]/).includes("..") || target.includes("\\");
}

/**
 * Whether a build here may not read the module a script names: as a stylesheet's import, but a
 * scheme other than `file:` (`node:`, `https:`, `data:`) names no file of this machine.
 */
function moduleRefused(root: string, from: string, target: string): boolean {
  if (/^file:/i.test(target)) return true;
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) && !/^[a-z]:[/\\]/i.test(target)) return false;
  return importRefused(root, from, target);
}

/** Whether a build here may not read the file a stylesheet's or a module's URL names. */
function urlRefused(root: string, from: string, target: string): boolean {
  const url = target.trim();
  if (url === "" || url.startsWith("#") || url.startsWith("//")) return false;
  if (/^(data|https?):/i.test(url)) return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith("\\")) return true;
  if (url.startsWith("/")) {
    // A path from the page's root (its `public/` or its own files), never the machine's.
    const path = url.split(/[?#]/)[0] ?? url;
    return (
      !(existsSync(join(root, "public", path)) || existsSync(join(root, path))) ||
      !inside(root, "index", `.${path}`)
    );
  }
  return !inside(root, from, url.split(/[?#]/)[0] ?? url);
}

/**
 * Why the page's files bring something a `browser`-only build mustn't take (MT-08, D189 item 3),
 * or `undefined`. Every file is read whatever its extension, since a stylesheet's `@import` can
 * name any of them:
 * - an at-rule that loads a JavaScript module into the build (Tailwind's `@plugin` and `@config`,
 *   in any spelling);
 * - a stylesheet's import or URL, or a module's `new URL(…, import.meta.url)`, that names a file
 *   outside the page's own files: the build's own resolvers would read it, from another page's
 *   directory or anywhere else on the machine. A stylesheet another one imports is judged as one.
 */
export async function fileBringsCode(
  dir: string,
  files: readonly string[],
): Promise<string | undefined> {
  const listed = new Set(files);
  // The files the build reads as source: scripts, documents, stylesheets and the JSON that maps
  // modules. Images, fonts and other assets are copied, never read as source.
  const texts = new Map<string, string>();
  const read = async (path: string): Promise<string | undefined | { tooLarge: true }> => {
    if (texts.has(path)) return texts.get(path);
    // One open file, judged and read through its handle: what is read is what was judged. The
    // snapshot is the publisher's own copy, its links already copied as the files they name.
    const handle = await open(join(dir, path), "r").catch(() => undefined);
    if (handle === undefined) return undefined;
    try {
      const info = await handle.stat();
      if (!info.isFile()) return undefined;
      if (info.size > FILE_READ_MAX) return { tooLarge: true };
      // Read as bytes, whatever they hold: a NUL or a byte that isn't UTF-8 hides nothing.
      const bytes = await handle.readFile();
      if (bytes.length > FILE_READ_MAX) return { tooLarge: true };
      const text = bytes.toString("latin1");
      texts.set(path, text);
      return text;
    } finally {
      await handle.close();
    }
  };
  const tooLarge = (path: string): string => `a file too large to read (${path})`;
  for (const path of files) {
    if (!(MODULE.test(path) || STYLESHEET.test(path) || /\.json$/i.test(path))) continue;
    const text = await read(path);
    if (typeof text === "object") return tooLarge(path);
  }
  const named = (path: string, target: string): string =>
    `a file outside its own (${path}: ${target.slice(0, 200)})`;

  // What the build reads as stylesheets: every stylesheet, every file a script imports as CSS
  // (by its extension or its query), and every file a stylesheet imports, whatever its extension.
  const stylesheets = [...texts.keys()].filter((path) => STYLESHEET.test(path));
  // The build and the type check read every module a script names, and a type check every file a
  // triple-slash reference names: none may name one outside the page (a package's name is the
  // build's to resolve among its packages, never one that climbs out).
  for (const [path, text] of texts) {
    if (!MODULE.test(path)) continue;
    for (const found of text.matchAll(
      /(?:\bfrom|\bimport|\bimport\s*\(|\brequire\s*\(|\bexport\s*\*\s*from)\s*(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1|\/\/\/\s*<reference\s+(?:path|types|lib)\s*=\s*(["'])([^"'\n]*)\3/g,
    )) {
      const literal = found[2] ?? found[4] ?? "";
      const target = found[1] === "`" ? (literal.split("${")[0] ?? "") : literal;
      // An escape could spell any path (`\\x2f` is a `/`): no module's name needs one.
      if (target.includes("\\")) return named(path, literal);
      if (target !== "" && moduleRefused(dir, path, target)) return named(path, literal);
      if (CSS_REQUEST.test(target)) {
        const own = ownFile(dir, path, target, "package");
        if (own !== undefined && listed.has(own)) stylesheets.push(own);
      }
    }
  }
  const judged = new Set<string>();
  while (stylesheets.length > 0) {
    const path = stylesheets.pop() as string;
    if (judged.has(path)) continue;
    judged.add(path);
    const text = await read(path);
    if (typeof text === "object") return tooLarge(path);
    if (text === undefined) continue;
    if (cssLoadsCode(text)) return `a Tailwind @plugin or @config (${path})`;
    const { imports, sources, urls } = cssReferences(text);
    for (const target of imports) {
      if (importRefused(dir, path, target)) return named(path, target);
      // Tailwind's and Vite's CSS resolvers read a bare name relative to the stylesheet first.
      const own = ownFile(dir, path, target, "relative");
      if (own !== undefined && listed.has(own)) stylesheets.push(own);
    }
    for (const target of sources) if (importRefused(dir, path, target)) return named(path, target);
    for (const target of urls) if (urlRefused(dir, path, target)) return named(path, target);
  }
  // `import.meta.glob` lists the files its patterns match while the build runs: a pattern from
  // the build's root (`/…`) or the file stays inside the page's staging, one that climbs out never.
  for (const [path, text] of texts) {
    if (!MODULE.test(path)) continue;
    for (const call of text.matchAll(
      /import\.meta\.glob\w*\s*(?:<[^>]*>)?\s*\(([\s\S]{0,2000}?)\)/g,
    )) {
      for (const found of (call[1] ?? "").matchAll(/(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1/g)) {
        const pattern = (found[2] ?? "").replace(/^!/, "");
        if (pattern.includes("\\") || /^[a-z][a-z0-9+.-]*:/i.test(pattern))
          return named(path, pattern);
        // The part before the first wildcard is the directory the glob walks.
        const base = pattern.split(/[*?{[]/)[0] ?? "";
        const from = base.startsWith("/") ? "index" : path;
        if (!inside(dir, from, base.startsWith("/") ? `.${base}` : base || ".")) {
          return named(path, pattern);
        }
      }
    }
  }
  // A type check reads what a `tsconfig.json` names (`extends`, `references`, `paths`, `files`),
  // and the build and the type check what a `package.json` maps (`imports`, `exports`, `types`),
  // so none of it may name a file outside the page either. Each string is read as JSON reads it
  // (`\\u002f` is a `/`); one JSON can't read refuses the page.
  for (const [path, text] of texts) {
    if (!/(^|\/)([jt]sconfig[^/]*|package)\.json$/i.test(path)) continue;
    for (const found of text.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
      let value: string;
      try {
        value = JSON.parse(`"${found[1] ?? ""}"`) as string;
      } catch {
        return named(path, found[1] ?? "");
      }
      if (/^(file|link|portal):/i.test(value)) return named(path, value);
      if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^[a-z]:[/\\]/i.test(value)) continue;
      if (!/[/\\]/.test(value) && !value.startsWith(".")) continue;
      if (/^[/\\~]/.test(value) || /^[a-z]:/i.test(value)) return named(path, value);
      if (!inside(dir, path, value.replace(/\*.*$/, "x"))) return named(path, value);
    }
  }

  for (const [path, text] of texts) {
    if (!MODULE.test(path)) continue;
    for (const found of text.matchAll(
      /new\s+URL\(\s*(["'`])((?:(?!\1)[^\\]|\\.)*?)\1\s*,\s*import\.meta\.url/g,
    )) {
      const literal = found[2] ?? "";
      // A template's part before its first `${…}` is where Vite's glob starts.
      const target = found[1] === "`" ? (literal.split("${")[0] ?? "") : literal;
      if (target.includes("\\")) return named(path, literal);
      // A template that starts with `${…}` names nothing Vite reads at build.
      if (target !== "" && urlRefused(dir, path, target)) return named(path, literal);
    }
  }
  return undefined;
}
