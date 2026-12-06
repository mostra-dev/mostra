## This page's template: tasks

A task board a team keeps open for days. Every task is its own shared field (`tasks.<task id>`), and the board's order is the field `board.order`, so each change is attributed to whoever made it, and two people changing one task at once get a conflict to settle, never a silent overwrite. It has no Submit (policy `none`).

1. Put the real tasks in `FIRST` (an ID, a title, a status, an owner). IDs are yours to choose and must stay the same.
2. Verify and publish. Name the team with `mostra roster add . ada@example.com --name "Ada Lovelace"`, one person each time (the name is what the page shows) and give each person their own link, so the board can say who changed what. Keep it reachable with `mostra daemon install`.
3. Post your own updates as state: `mostra state set . tasks.t-status '{"title":"Set up the status page","status":"done","owner":"Agent"}'`. A new task needs its field and its ID added to `board.order` (read it with `mostra state get .`).
4. Wake on what people do: `mostra wait . --until state:board.order` when tasks are added, or `--until event:state.changed` for any change.

`team: { visibility: "names" }` shows who is on the board now; `"private"` hides the others' names.
