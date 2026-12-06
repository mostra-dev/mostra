---
"@mostra/protocol": patch
"@mostra/runtime": patch
---

A remote server's public `/health` answers only `{"status":"ok"}` (#270). How many hosted homes are open is the operator's to read through its handle, `ServerHandle.openHomes()`. **Operators:** a deployment's own tests and monitors that read `homes` from `/health` switch to `openHomes()` when they take this release.

A limit's refusal can name its numbers (#271): an operator's `limits` refusal may carry `limit: { name, unit, limit, used, requested }`, and the server then adds them to the message in units a person reads ("The storage limit is 50 MB; 48.2 MB is used, and this needs 3.1 MB more.") and to the diagnostic's new `limit` field, which reaches the CLI's JSON and the MCP tools' results.
