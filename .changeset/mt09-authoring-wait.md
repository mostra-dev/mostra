---
"@mostra/protocol": patch
"@mostra/runtime": patch
---

A remote server's operator can tell a chat app's request to build a page that a machine for it is starting: a new optional operator port, `authoring.prepare`, is asked when a request finds no machine connected, and its answer makes the request wait for the machine (at most `relay.authoringWaitMs`, 30 seconds by default) or refuses it as busy. A request that gets no machine that way is refused with the new `MOSTRA_REMOTE_AUTHORING_BUSY`, which carries how long to wait (`retryAfterMs`) instead of advice to link a computer. A server whose operator implements nothing behaves as before.
