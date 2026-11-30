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
 *   of the page is read for them before the build, since a stylesheet can import any file.
 *
 * Each refusal is `MOSTRA_REMOTE_PAGE_RUNS_CODE`, naming what the page brings, so the agent knows
 * to leave it out or to build the page on the person's own linked computer.
 */
import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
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
 * Whether a text holds what could be an at-rule that loads a JavaScript module into a Tailwind
 * build. Read as it is, with nothing skipped: a comment or a string in one language is text in
 * another, so a page that only mentions `@plugin` or `@config` is refused too, as is any at-rule
 * name written with an escape (`@\70lugin`).
 */
export function loadsCode(text: string): boolean {
  return /@(plugin|config)(?![\w-])/i.test(text) || text.includes("@\\");
}

/** A file larger than this can't be read for at-rules here, so it counts as loading code. */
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
    if (loadsCode(text)) return `a Tailwind @plugin or @config (${path})`;
  }
  return undefined;
}

/**
 * The first of `files` (paths relative to `dir`) whose text holds an at-rule that loads a
 * JavaScript module into the build, or `undefined`. Every file is read, whatever its extension: a
 * stylesheet's `@import` can name any file of the page.
 */
export async function fileLoadingCode(
  dir: string,
  files: readonly string[],
): Promise<string | undefined> {
  for (const path of files) {
    const at = join(dir, path);
    const info = await lstat(at);
    if (!info.isFile()) continue;
    if (info.size > FILE_READ_MAX) return path;
    // Read as bytes, whatever they hold: a NUL or a byte that isn't UTF-8 hides no at-rule.
    if (loadsCode((await readFile(at)).toString("latin1"))) return path;
  }
  return undefined;
}
