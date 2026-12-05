---
"@mostra/protocol": patch
"@mostra/runtime": patch
"@mostra/cli": patch
---

`mostra share --public` finds `cloudflared` on the PATH of the command that asks, not only on the PATH Mostra's background process started with (#319). When it can't find it, the message names every directory it looked in and the way round it (`MOSTRA_CLOUDFLARED`, then `mostra daemon restart`). `share/start` gains `searchPath`.
