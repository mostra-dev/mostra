## This page's template: inbox

Drafted replies, each with a real Send button. Send runs `sendReply` in `actions.ts` on this machine, with secrets that never reach the page, at most once per reply: the run's key is also the mail service's idempotency key.

1. Fill `EMAILS` with the real messages and your drafts. Each reply's field is `replies.<email id>`, so keep the IDs the mail service gives.
2. Point `actions.ts` at the real mail API and store its secrets: `mostra secret set MAIL_API` and `mostra secret set MAIL_TOKEN` (each reads the value from standard input). Keep the `dryRun()` branch, so verify never sends anything.
3. Verify, publish and give the person the link. The policy is `none`: there is no Submit, because each Send is the answer.
4. `mostra results .` lists every run with its outcome under `actions`; `mostra wait . --until event:action.succeeded` wakes you when one is sent.
