---
"@mostra/runtime": patch
"@mostra/protocol": patch
---

A restart no longer hides a person's own comments and answers from them. A public link through a Cloudflare quick tunnel is set up again after a restart at a new address, as the same person, and the next `mostra share` of the page returns it (`MOSTRA_SHARE_VISITOR_CONTINUED`). A link that ended by a restart or its tunnel and couldn't be set up again is continued by the next public share of the page when it was the page's last link, the only one waiting, its time hasn't run out and someone opened it. A share that would leave an earlier link's person's comments or unsent answers out of sight says so and names the `--viewer` reference that keeps them (`MOSTRA_SHARE_VISITOR_HIDDEN`).
