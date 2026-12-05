---
"@mostra/protocol": patch
"@mostra/mcp": patch
"@mostra/runtime": patch
---

A link `artifact_open` makes for one person (`viewer`) now names them as an expected respondent, through the roster, so a page's respondent tracker shows them and `artifact_wait` with `until: "submitted:all"` returns once everyone you made a link for has submitted (#183). Asking again for the same person gives their link again. In a chat app, the inline view of such a link is a card saying whose link it is, with the link to copy and a button that shows the page as you see it, instead of a refusal (#318); the tool's answer says whose the link is and, for a link on this computer's own address, that it opens only here. `wait --until submitted:all` on an artifact with nobody expected is refused at once with `MOSTRA_TEAM_ROSTER_EMPTY`, naming `submitted:<N>`, instead of waiting until it times out.
