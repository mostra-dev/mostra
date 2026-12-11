/**
 * Starlight's route data for each page (AX-07, D187), with the home page's address as the site
 * serves it. Under `trailingSlash: "never"` Starlight drops the last slash of every canonical, the
 * root's too, so the home page would name `https://docs.mostradev.com`; the sitemap names
 * `https://docs.mostradev.com/`, and a page's canonical and `og:url` are its address exactly.
 */
import { defineRouteMiddleware } from "@astrojs/starlight/route-data";

export const onRequest = defineRouteMiddleware((context) => {
  if (context.site === undefined) return;
  const home = new URL("/", context.site).href;
  const bare = home.slice(0, -1);
  for (const entry of context.locals.starlightRoute.head) {
    const attrs = entry.attrs;
    if (attrs === undefined) continue;
    if (entry.tag === "link" && attrs["rel"] === "canonical" && attrs["href"] === bare) {
      attrs["href"] = home;
    }
    if (entry.tag === "meta" && attrs["property"] === "og:url" && attrs["content"] === bare) {
      attrs["content"] = home;
    }
  }
});
