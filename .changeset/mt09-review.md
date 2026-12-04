---
"@mostra/protocol": patch
"@mostra/runtime": patch
"@mostra/mcp": patch
"@mostra/cli": patch
---

After the review of the launch blockers: `share --cloud --keep-hosted-state` takes up hosting where a share was stopped, keeping the hosted copy's state; a share whose link the server refuses changes nothing; `share stop <artifact>` stops its shares even when a server it was hosted on can't be reached, keeping the state there until a later stop; a share left unfinished by a stopped process no longer holds the home's writes. `artifact_open` with `viewer` and `open: true` opens a hosted artifact's personal link. A person's link is reused only while it lives as long as asked (`roster add --ttl`, `artifact_open`). `instance/status` reports `idleExits`, and `@mostra/protocol` exports `isLoopbackHost` and `isLoopbackUrl`, the one rule for this computer's own addresses.
