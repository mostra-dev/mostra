---
"@mostra/protocol": patch
"@mostra/verify": patch
"@mostra/runtime": patch
---

`verify`'s smoke test ends when the page is still: a control its own interaction removed (a questionnaire's "Add a comment" button, which becomes the box it opens) no longer holds the smoke test for a minute, so a questionnaire's smoke test takes seconds, and the box it reveals is used too. The verdict's `smoke.settleTimeouts` counts interactions whose wait for the page reached its limit, and a page that never settles after any of them gets the hint `MOSTRA_SMOKE_SLOW_SETTLE`, naming what held it.
