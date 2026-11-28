/**
 * The docs site's Worker (AX-07, D187): it serves the static build (the `ASSETS` binding, run
 * before the assets for every request) and adds what static hosting can't: a Markdown content type
 * for every page's copy (`/cli.md`) and the copy itself to a client that asks for Markdown first,
 * redirects for moved pages, and the site's security headers. On the preview (`NOINDEX` set) every
 * response says not to index it (D187 item 4).
 *
 * Written in the subset of TypeScript Node.js strips to JavaScript, so the deploy job uploads it
 * with Node.js built-ins alone (`scripts/deploy.ts`).
 */

/** What the Worker is bound to. */
export interface Env {
  readonly ASSETS: { fetch(request: Request): Promise<Response> };
  /** `"1"` on the preview Worker. */
  readonly NOINDEX?: string;
}

/** Pages that moved, old address to new. A diagnostic's page never moves: its code is stable. */
export const MOVED: Readonly<Record<string, string>> = {
  "/guide/index": "/guide",
  "/index": "/",
};

/**
 * The site's headers. Its scripts are its own and Starlight's inline theme switch; search
 * (Pagefind) compiles WebAssembly, which `'wasm-unsafe-eval'` allows without allowing `eval`.
 */
const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), interest-cohort=()",
  "Cross-Origin-Opener-Policy": "same-origin",
};

/** Where `pathname` moved to, if it did: a listed page, or a diagnostic's code written in lower case. */
export function movedTo(pathname: string): string | undefined {
  const listed = MOVED[pathname];
  if (listed !== undefined) return listed;
  const code = /^\/errors\/(mostra_[a-z0-9_]+)(\.md)?$/.exec(pathname);
  if (code) return `/errors/${(code[1] as string).toUpperCase()}${code[2] ?? ""}`;
  return undefined;
}

/** Whether a request asks for Markdown before HTML (an agent's `Accept: text/markdown`). */
export function prefersMarkdown(accept: string | null): boolean {
  if (!accept) return false;
  const kinds = accept.split(",").map((part) => part.split(";")[0]?.trim().toLowerCase() ?? "");
  const markdown = kinds.indexOf("text/markdown");
  const html = kinds.indexOf("text/html");
  return markdown >= 0 && (html < 0 || markdown < html);
}

/** The address of a page's Markdown copy. */
export function markdownOf(pathname: string): string {
  const path = pathname.replace(/\.html$/, "").replace(/\/+$/, "");
  return path === "" ? "/index.md" : `${path}.md`;
}

/** Serves one request. */
export async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const moved = movedTo(url.pathname);
  if (moved !== undefined) {
    return finish(
      new Response(null, { status: 301, headers: { Location: `${moved}${url.search}` } }),
      url.pathname,
      env,
    );
  }
  const wantsMarkdown =
    (request.method === "GET" || request.method === "HEAD") &&
    !url.pathname.endsWith(".md") &&
    !/\.[a-z0-9]+$/i.test(url.pathname) &&
    prefersMarkdown(request.headers.get("Accept"));
  if (wantsMarkdown) {
    const copy = await env.ASSETS.fetch(
      new Request(new URL(markdownOf(url.pathname), url), { method: request.method }),
    );
    if (copy.ok) return finish(copy, markdownOf(url.pathname), env, url.pathname);
  }
  return finish(await env.ASSETS.fetch(request), url.pathname, env);
}

/** Adds the content type, the security headers and the Markdown copy's link to a response. */
function finish(response: Response, pathname: string, env: Env, page?: string): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value);
  if (pathname.endsWith(".md")) {
    headers.set("Content-Type", "text/markdown; charset=utf-8");
    if (page !== undefined) headers.set("Vary", "Accept");
  } else if (/\/llms(-full|-small)?\.txt$/.test(pathname)) {
    headers.set("Content-Type", "text/plain; charset=utf-8");
  } else if ((headers.get("Content-Type") ?? "").startsWith("text/html")) {
    headers.set("Link", `<${markdownOf(pathname)}>; rel="alternate"; type="text/markdown"`);
    headers.set("Vary", "Accept");
  }
  if (env.NOINDEX === "1") headers.set("X-Robots-Tag", "noindex, nofollow");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default { fetch: handle };
