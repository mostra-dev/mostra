// Mostra's documentation site (AX-07, D187): Starlight over the content `scripts/content.ts`
// generates from the repository's own sources, built as one folder per page (`/cli` is
// `cli/index.html`), with `llms.txt` from starlight-llms-txt and a Markdown copy of every page
// written by `scripts/finish.ts`. `DOCS_SITE` names the address it is built for: the release's
// `https://docs.mostradev.com`, or the preview's workers.dev address.
//
// Each page has one address, without `.html` or a trailing slash (`/cli`): the Worker serves it
// there (`drop-trailing-slash`) and redirects every other form to it, and its canonical, `og:url`,
// the sitemap and every link name it. A `file` build would make Starlight name `/cli.html`
// instead, an address that only redirects. `scripts/finish.ts` fails the build on any other form.
import starlight from "@astrojs/starlight";
import { defineConfig, passthroughImageService } from "astro/config";
import starlightLlmsTxt from "starlight-llms-txt";

const site = process.env.DOCS_SITE ?? "https://docs.mostradev.com";

export default defineConfig({
  site,
  trailingSlash: "never",
  build: { format: "directory" },
  // No image service: the site's pictures are the gallery's captures, served as they are.
  image: { service: passthroughImageService() },
  integrations: [
    starlight({
      title: "Mostra",
      description:
        "Mostra turns a React page your agent writes into a page people answer, and brings their answers back to the agent.",
      logo: {
        light: "./src/assets/wordmark-colour.svg",
        dark: "./src/assets/wordmark-on-dark.svg",
        replacesTitle: true,
      },
      favicon: "/favicon.svg",
      social: [{ icon: "github", label: "GitHub", href: "https://github.com/mostra-dev/mostra" }],
      customCss: ["@mostra/themes/css/faces.css", "./src/styles/mostra.css"],
      components: {
        Head: "./src/components/Head.astro",
      },
      routeMiddleware: "./src/route-data.ts",
      lastUpdated: false,
      pagination: true,
      sidebar: [
        {
          label: "Start",
          items: [
            { label: "What Mostra is", link: "/" },
            { label: "Quickstart", link: "/quickstart" },
            { label: "Templates", link: "/templates" },
            { label: "Gallery", link: "/gallery" },
          ],
        },
        {
          label: "How to",
          items: [
            { label: "Add a human approval step to an agent", link: "/how-to/approval" },
            { label: "Wait for several people", link: "/how-to/several-people" },
            { label: "A dashboard that updates itself", link: "/how-to/dashboard" },
            { label: "Share a page with someone outside", link: "/how-to/share-outside" },
          ],
        },
        {
          label: "Guide for agents",
          collapsed: true,
          items: [{ autogenerate: { directory: "guide" } }],
        },
        {
          label: "Running Mostra",
          items: [
            { label: "Remote servers and the relay", link: "/remote-servers" },
            { label: "Teams", link: "/teams" },
            { label: "Hosted service (beta)", link: "/hosted" },
            { label: "Self-hosting", link: "/self-hosting" },
            { label: "Security model", link: "/security" },
            { label: "Telemetry", link: "/telemetry" },
          ],
        },
        {
          label: "Reference",
          items: [
            { label: "CLI", link: "/cli" },
            { label: "Diagnostic codes", link: "/errors" },
          ],
        },
      ],
      plugins: [
        starlightLlmsTxt({
          projectName: "Mostra",
          description:
            "Mostra is the agent artifact runtime: an agent writes an ordinary React page, Mostra verifies it, publishes it behind a private link, and returns the answers people give on it to the agent, through the CLI, an MCP server or an SDK.",
          // The diagnostic pages are one per code: llms-full.txt keeps them, llms-small.txt doesn't.
          exclude: ["errors/**"],
        }),
      ],
    }),
  ],
});
