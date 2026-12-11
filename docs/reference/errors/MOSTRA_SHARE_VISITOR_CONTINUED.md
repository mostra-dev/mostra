---
code: MOSTRA_SHARE_VISITOR_CONTINUED
severity: warning
phase: host
---

<!-- Generated from packages/protocol/src/diagnostics/codes by `node tools/docs/diagnostics.ts write`. Edit the area file, not this page. -->

# MOSTRA_SHARE_VISITOR_CONTINUED

A share continues an earlier link's person. Severity: warning. Phase: host.

## What it means

A public link (`--public`) that names no person acts as whoever opens it, and keeps their comments and unsent answers under that identity. When Mostra restarts, a quick tunnel's address ends with it, so Mostra sets each such link up again at a new address, as the same person, and the next `mostra share` of the page returns it. A link that ended at a restart and couldn't be set up again is continued the same way by the next public share of the page, when it is the page's last link, the only one waiting, its time hasn't run out and someone opened it. Mostra reports this so the new link reaches the same person: whoever opens it sees that person's comments and unsent answers.

## How to fix it

Send the link to the person who used the earlier one. To share the page with someone else instead, give them their own identity: `mostra share <page> --public --viewer <their name>`.

## Hint

Give this link to the person who used the page's last link, not someone else: it opens their comments and unsent answers. For someone else, share with --viewer <their name>.
