---
"@mostra/protocol": patch
"@mostra/cli": patch
---

`mostra publish`, `mostra roster add` and `mostra open --viewer` now say when a link opens only on this computer (its address is `127.0.0.1`), and, while no login service keeps Mostra running, that the links stop answering after 30 idle minutes: a warning, `MOSTRA_SHARE_LINKS_LOCAL`, on stderr and in `--json`'s `warnings`, naming `mostra share --cloud --respondent` and `mostra daemon install` (#287, #297). `roster add` no longer says "Send each person their own link" for such links, and names the share command for its people instead.
