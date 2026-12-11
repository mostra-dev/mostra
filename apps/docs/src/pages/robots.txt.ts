/**
 * The site's `robots.txt` (AX-07, D187): every crawler may read every page, and the sitemap is
 * named, as an absolute address of the site the build is for. The preview says the same: its
 * Worker sends `noindex` on every response (D187 item 4), which a crawler sees only if it may read.
 */
import type { APIRoute } from "astro";

export const GET: APIRoute = ({ site }) => {
  const lines = ["User-agent: *", "Allow: /"];
  if (site !== undefined) lines.push("", `Sitemap: ${new URL("sitemap-index.xml", site).href}`);
  return new Response(`${lines.join("\n")}\n`, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
