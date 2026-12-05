---
"@mostra/mcp": patch
"@mostra/cli": patch
"@mostra/runtime": patch
---

What an agent learns without the Agent Skill: the MCP server's instructions and the `artifact_create`, `artifact_publish` descriptions, the help of `mostra new`, `verify`, `publish`, `share` and `wait` (a new "Before you run it" section, and `notes` in `--help --json`), and the `AGENTS.md` that `mostra new` writes now say who answers a page (one person, or one answer from each with `scope: "per-viewer"`, or rounds with `epochs`), how to wait for several people (`submitted:all`), to verify before publishing, and to build from the kit's parts in the page's theme. The scaffolded `AGENTS.md` names the Skill as `npx skills add mostra-dev/mostra-plugin`, as everywhere else (#308).
