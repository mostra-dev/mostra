## This page's template: dashboard

A page people keep open all week. Its numbers come from `live.ts` and refresh while someone looks; its priority list is shared state that everyone, and you, edit. It has no Submit (policy `none`): it talks to you through that state.

1. Point `live.ts` at the real source and keep the shape the page reads (`Support`). A secret it needs goes in with `mostra secret set HELPDESK_TOKEN` and is read with `secret("HELPDESK_TOKEN")`.
2. Verify and publish. Keep the page reachable while people use it: `mostra daemon install` runs Mostra as a login service, and `mostra doctor` warns when a page like this has none.
3. Write the priorities yourself: `mostra state set . priorities '[{"id":"p-1","title":"Close the refund backlog","done":false}]'`. Pass `--base` with the revision `mostra state get .` printed to write only if no one changed it since you read it.
4. Wake when a person changes them: `mostra wait . --until state:priorities --timeout 1h`.
5. Publish a new version whenever you add a panel: open pages offer it, and the shared list carries over.

To push a value you compute yourself instead of loading it, declare its key in `live.ts` and push it with `mostra push`; `mostra docs guide/long-lived` shows how.
