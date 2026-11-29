# @mostra/docs

Mostra's documentation site, `docs.mostradev.com` (AX-07, D187). Astro Starlight over content this repository already holds, so nothing is written twice: the generated references (`docs/reference/`: the CLI, the templates, telemetry, self-hosting and every diagnostic code), the Agent Skill as the guide, the templates and the gallery, plus the hand-written pages in `src/content/docs/` (the home page, the quickstart, the how-tos, remote servers, teams, the hosted service, the security model).

## What it owns

- **Every address a release links to resolves.** Each diagnostic's `docs` link and each `mostra docs` topic's URL (`packages/mcp/src/docs.ts`'s index, under `DEFAULT_DOCS_BASE`) has its page and its Markdown copy; `scripts/finish.ts` fails the build on one that hasn't. The GitHub Pages redirect site (`scripts/pages.ts`) sends the earlier address's every path to the same path here.
- **A Markdown copy of every page** at its path plus `.md`, linked from each page's head and served as `text/markdown`; `llms.txt`, `llms-full.txt` and `llms-small.txt` from starlight-llms-txt.
- **The gallery's one list** (`src/gallery.ts`), written out as `/gallery.json` for the project site. Captures come from `tests/baselines/`, the examples job's committed renders.
- **The Worker** (`worker/index.ts`): the Markdown type, a client asking for Markdown getting the copy, redirects, the security headers, `noindex` on the preview.
- **The deploy** (`scripts/deploy.ts`): Cloudflare's direct-upload API with Node.js built-ins only, because its job holds the deploy token.

## Public interface

None: the site is the interface. Its addresses are stable surface (D37): a page that moves gets a redirect in `worker/index.ts`'s `MOVED`, and a diagnostic's page never moves.

## Commands

- `pnpm --filter @mostra/docs site`: `scripts/content.ts`, `astro build`, `scripts/finish.ts`, into `dist/`. The docs CI job runs it.
- `pnpm --filter @mostra/docs test`: the Worker, the deploy against a stand-in for Cloudflare, the redirect site and the gallery's data.
- Production deploys from the release workflow (`release.yml`'s `docs (build)` and `docs` jobs), built from the release's tag, in the `release` environment; `.github/workflows/docs.yml` deploys the preview and the GitHub Pages redirect site from `main`. `deploy.ts` runs where the token is: Node.js built-ins only, no import of anything installed.

## Gotchas

- Generated content is written into `src/content/docs/` before each build and kept out of git (`.gitignore`): edit its sources, never the copies.
- A new gallery entry needs its baselines committed first (`docs/agents/update-baselines.md`); the build refuses one without them.
- The pages about the hosted service say "beta" exactly while `tools/plugins/definition.ts`'s `remoteMcp.beta` is on (`tools/test/registry.test.ts`).
- Frontmatter values with a colon are quoted: Starlight reads frontmatter as YAML.
