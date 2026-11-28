---
"@mostra/protocol": minor
"@mostra/runtime": minor
"@mostra/cli": minor
"@mostra/mcp": minor
"create-mostra": minor
"@mostra/conformance": minor
---

`mostra new <dir> --template <name>` starts a page from one of ten templates, each of which passes `mostra verify` as it is: `date-poll`, `panel`, `proposal`, `questionnaire`, `review`, `inbox`, `dashboard`, `tasks`, `demo` and `custom`. The `AGENTS.md` it writes carries the template's own notes, `mostra docs templates` lists them and what each is for, and `artifact_create` takes the same names (`ARTIFACT_TEMPLATES` in `@mostra/protocol`). Diagnostics now link to the docs site at `https://docs.mostradev.com` (`DEFAULT_DOCS_BASE`); links earlier releases made keep working. `@mostra/cli` names its MCP Registry entry (`mcpName`: `com.mostradev/mostra`). The conformance kit adds `long-lived.dashboard` and `long-lived.tasks`, the long-lived scenarios of a dashboard kept open all week and a team's board.
