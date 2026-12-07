---
"@mostra/protocol": patch
"@mostra/runtime": patch
"@mostra/cli": patch
"@mostra/mcp": patch
---

A page that takes one answer in total says so where more than one person can reach it. When a page whose submission is `once` for the whole artifact gains a second person (the roster's second entry, a second personal link from `open --new --viewer`, `artifact_open` with `viewer` or `share --respondent`) or a public link, `roster add`, `open`, `share` and `publish` warn with `MOSTRA_SUBMIT_ONCE_SHARED`: the first answer closes it for everyone. The warning names the two fixes (`scope: "per-viewer"`, or `epochs`) and reaches the MCP tools' results too. `verify` hints `MOSTRA_SUBMIT_ONCE_UNSCOPED` for `submission: { policy: "once" }` with no scope. The default stays; `scope: "per-artifact"` says one answer in total is meant, and ends the warning. The results of `roster/add`, `view/url`, `share/start` and `artifact/publish` gain `warnings`, and the templates for one person (`questionnaire`, `proposal`, `review`, `demo`) name their scope.
