---
"@mostra/runtime": patch
---

A hosted home's `home.activeSeconds` counts the time it works: from a request that carries work (a push, an authoring call, a relayed run, a view, a submission, a state change) until its idle window (`homes.idleCloseMinutes`) passes with no other, and while it serves an open page. An owner that is connected and idle adds nothing after that window: the binding's heartbeat keeps the connection, not the home, and counts neither as work nor as `relay.messages`. Operators who read active time see it drop for idle connected owners; the counter's name is unchanged (#251).
