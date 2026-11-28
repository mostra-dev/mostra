## This page's template: proposal

A proposal a client or a colleague reads and approves: the problem, the plan, the packages, an approval through the trusted Submit, and a real action (asking for the kickoff call) that runs on this machine. It is made to be hosted, so the person can answer from anywhere while this machine sleeps.

1. Write the real problem, `PHASES`, `PACKAGES` and `SLOTS`. Name the trusted Submit for what approving does.
2. Point `actions.ts` at the real service, and store its secrets with `mostra secret set CALENDAR_API` (and `CALENDAR_TOKEN`); the value is read from standard input and never enters the page. Keep the `dryRun()` branch, so verify never calls the service.
3. Verify and publish, then host it: `mostra login <server>` once, then `mostra share . --cloud`, which prints the hosted link. Every later `mostra publish .` goes to the server too.
4. Send the link, then `mostra wait . --until submitted --timeout 3d`. The approval waits on the server while this machine is off and reaches `mostra results .` when Mostra runs here again.

The manifest's `hosted` key decides how the action behaves on the server: `actions: "link"` lets anyone with the link press it, and `offline: { actions: "queue", limit: "72h" }` keeps a press while this machine is off and runs it once when it's back.
