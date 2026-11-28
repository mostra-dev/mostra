# Add a template

A template is a page `mostra new <dir> --template <name>` writes, with its notes in the `AGENTS.md` it creates (AU-06). It must pass `mostra verify` exactly as written, because an agent's next step is to verify it.

1. **Name it** in `ARTIFACT_TEMPLATES` (`packages/protocol/src/methods/artifact/create.ts`), in the gallery's order: the templates that put the most people on one page first (M110). The name is stable surface: agents type it.
2. **Write the page** in `templates/<name>/`: an `index.tsx` whose manifest starts with `export const artifact = defineArtifact({` and, on the next line, a one-line `title: "…",` (`mostra new` inserts the artifact's `id` above it and replaces the title when given one), plus any files it needs (`live.ts`, `actions.ts`, a demo's sources). Text files only, with LF line ends: `mostra new` writes a template as text and records it for a retried creation, and the templates' unit test refuses a NUL byte or a CR; an image goes in as an SVG or is drawn in code. Sample data only, no secrets. Server code checks `dryRun()` before any effect.
3. **Describe it** in `templates/<name>/template.json`: `summary` (one line, what the page does), `family` (the manifest's), `lifetime` (`one-off` or `long-lived`).
4. **Write its notes** in `templates/<name>/AGENTS.md`, starting `## This page's template: <name>`: what to change first, the commands to run, what comes back. Every `mostra …` there must parse (`packages/cli/test/unit/skill.test.ts`). These notes are agent-facing prose: Mirza accepts them with the package (D149).
5. **Regenerate the reference**: `pnpm fix` writes `docs/reference/templates.md` (`mostra docs templates`).
6. **Add its gallery entry** in `apps/docs/src/gallery.ts`: title, one line, the prompt someone would give their agent, its lifetime.
7. **Verify it** with `mostra verify templates/<name> --screenshots always`, look at both screenshots, then push: the `examples` job fails with `no baseline committed` and uploads its renders. Review and commit them as `docs/agents/update-baselines.md` says.

**Done when** `pnpm --filter @mostra/runtime test` (the templates' unit test), the `examples` job and the docs job's site build are green, and `mostra new ./x --template <name>` followed by `mostra verify ./x` passes on a fresh home.
