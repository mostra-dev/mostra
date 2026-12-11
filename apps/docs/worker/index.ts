/**
 * The docs site's Worker (AX-07, D187): it serves the static build (the `ASSETS` binding, run
 * before the assets for every request) and adds what static hosting can't: a Markdown content type
 * for every page's copy (`/cli.md`) and the copy itself to a client that asks for Markdown first,
 * permanent redirects for moved pages and to each page's one address, and the site's security
 * headers. On the preview (`NOINDEX` set) every response says not to index it (D187 item 4).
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

/**
 * A page's own address when `pathname` is another form of it: `/cli.html`, `/cli/`,
 * `/cli/index.html` and `/cli/index` are `/cli`, `/index.html` is `/`. Each page is served and
 * named at that one address (its canonical, the sitemap, every link), and the assets would only
 * redirect the other forms temporarily (307), which search engines don't take as the page's
 * address. The address keeps one leading slash, so a request for `//host/` never becomes a
 * redirect to another site.
 */
export function ownAddress(pathname: string): string | undefined {
  const path = pathname
    .replace(/\/+$/, "")
    .replace(/(?:\/index)?(?:\.html)?$/, "")
    .replace(/^\/*/, "/");
  return path === pathname ? undefined : path;
}

/** Whether a request asks for Markdown before HTML (an agent's `Accept: text/markdown`). */
export function prefersMarkdown(accept: string | null): boolean {
  if (!accept) return false;
  // Each media range with its weight (RFC 9110 §12.5.1: `q` from 0 to 1, 1 when absent).
  const ranges = accept.split(",").map((part, index) => {
    const [type = "", ...parameters] = part.split(";").map((piece) => piece.trim().toLowerCase());
    const q = parameters.find((parameter) => parameter.startsWith("q="));
    const weight = q === undefined ? 1 : Number.parseFloat(q.slice(2));
    return { type, q: Number.isNaN(weight) ? 0 : weight, index };
  });
  // The most specific range that matches a type: the type itself, its `major/*`, then `*/*`.
  const match = (type: string) =>
    ranges.find((range) => range.type === type) ??
    ranges.find((range) => range.type === `${type.split("/")[0]}/*`) ??
    ranges.find((range) => range.type === "*/*");
  // Markdown only when the client names it: a wildcard alone asks for the page.
  const markdown = ranges.find((range) => range.type === "text/markdown");
  if (markdown === undefined || markdown.q <= 0) return false;
  const html = match("text/html");
  if (html === undefined || html.q < markdown.q) return true;
  if (html.q > markdown.q) return false;
  // Equal weights: the one the client names first, a named type before a wildcard.
  return html.type !== "text/html" || markdown.index < html.index;
}

/** The address of a page's Markdown copy. */
export function markdownOf(pathname: string): string {
  const path = pathname.replace(/\.html$/, "").replace(/\/+$/, "");
  return path === "" ? "/index.md" : `${path}.md`;
}

/** Serves one request. */
export async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const own = ownAddress(url.pathname) ?? url.pathname;
  const moved = movedTo(own) ?? (own === url.pathname ? undefined : own);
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
  // A copy or a page that exists: a missing one is the 404 page's HTML, labelled as it is.
  if (response.ok && pathname.endsWith(".md")) {
    headers.set("Content-Type", "text/markdown; charset=utf-8");
    if (page !== undefined) headers.set("Vary", "Accept");
  } else if (response.ok && /\/llms(-full|-small)?\.txt$/.test(pathname)) {
    headers.set("Content-Type", "text/plain; charset=utf-8");
  } else if (response.ok && (headers.get("Content-Type") ?? "").startsWith("text/html")) {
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
