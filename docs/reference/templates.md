# Templates

`mostra new <dir> --template <name>` starts a page from one of these (with Mostra's tools, `artifact_create` with `template`). Each passes `mostra verify` as it is, writes its own notes into the `AGENTS.md` it creates, and is yours to change completely. Without a template, `mostra new` writes a minimal page.

| Template | What it is | Lives |
|---|---|---|
| [`date-poll`](#date-poll) | A team form: several named people mark which dates work and pick a favourite, and you wait until everyone has answered. | One-off |
| [`panel`](#panel) | A scorecard several named people fill in on their own, and you wait until everyone has answered. | One-off |
| [`proposal`](#proposal) | A proposal someone approves, with a real action, made to be hosted so it keeps taking answers while your machine is off. | One-off |
| [`questionnaire`](#questionnaire) | Questions with choices, scales, a ranking and free text, answered once by one person. | One-off |
| [`review`](#review) | Candidates side by side, comments pinned on any of them, and a trusted choice. | One-off |
| [`inbox`](#inbox) | Drafted replies the person edits and sends with real Send buttons, each run at most once. | One-off |
| [`dashboard`](#dashboard) | A dashboard open all week: live numbers that refresh themselves, a chart, and a priority list shared with you. | Long-lived: open for days |
| [`tasks`](#tasks) | A team task board everyone and you edit, with each change attributed and conflicts shown, never overwritten. | Long-lived: open for days |
| [`demo`](#demo) | Your project's own front end, built into the page in a phone frame, with questions about it. | One-off |
| [`custom`](#custom) | A page in its own design, with no theme and none of the kit, that still takes answers. | One-off |

## date-poll

A team form: several named people mark which dates work and pick a favourite, and you wait until everyone has answered.

```sh
mostra new ./my-page --template date-poll --title "<the page's title>"
```

A team form. Several named people each mark which dates work for them and pick a favourite; their favourites are counted on the page as answers arrive, and you wait until everyone has answered.

1. Put the real dates in `DATES`, and the same IDs in the manifest's `tally.choices`. Once anyone has answered, keep each date's `id`: answers carry over by it.
2. Verify and publish, then name the people and give each their own link: `mostra roster add . ada@example.com --name "Ada Lovelace"`, one person each time (the name is what the page shows). One link is one person. The favourites count shows once `minTotal` people have answered (3 here): set it to the group's size.
3. Wait for everyone: `mostra wait . --until submitted:all --timeout 1h`. Exit 5 means still waiting, with nothing lost.
4. Read every answer with `mostra results . --all`, pick the date, and tell the people.

`team: { visibility: "names" }` shows each person who has answered; `"counts"` shows only the numbers, `"private"` nothing of the others.

## panel

A scorecard several named people fill in on their own, and you wait until everyone has answered.

```sh
mostra new ./my-page --template panel --title "<the page's title>"
```

A scorecard several named people fill in on their own: a candidate, a vendor, a pitch, a design. Each scores the same areas and gives a recommendation; the page counts how many have sent theirs, and shows the panel's recommendations once all are in.

1. Put what is being judged in the title and "The candidate" section, the real areas in `AREAS`, and the real options in `RECOMMENDATIONS`, with the same values in the manifest's `tally.choices`. Set the tally's `minTotal` to the panel's size, so no one sees how the others voted before everyone has.
2. Verify and publish, then name the panel and give each person their own link: `mostra roster add . ada@example.com --name "Ada Lovelace"`, one person each time (the name is what the page shows).
3. Wait for everyone: `mostra wait . --until submitted:all --timeout 1d`. Exit 5 means still waiting, with nothing lost; `mostra roster get .` shows who hasn't sent theirs yet.
4. Read every scorecard with `mostra results . --all`, and summarize where the panel agrees and where it doesn't.

## proposal

A proposal someone approves, with a real action, made to be hosted so it keeps taking answers while your machine is off.

```sh
mostra new ./my-page --template proposal --title "<the page's title>"
```

A proposal a client or a colleague reads and approves: the problem, the plan, the packages, an approval through the trusted Submit, and a real action (asking for the kickoff call) that runs on this machine. It is made to be hosted, so the person can answer from anywhere while this machine sleeps.

1. Write the real problem, `PHASES`, `PACKAGES` and `SLOTS`. Name the trusted Submit for what approving does.
2. Point `actions.ts` at the real service, and store its secrets with `mostra secret set CALENDAR_API` (and `CALENDAR_TOKEN`); the value is read from standard input and never enters the page. Keep the `dryRun()` branch, so verify never calls the service.
3. Verify and publish, then host it: `mostra login <server>` once, then `mostra share . --cloud`, which prints the hosted link. Every later `mostra publish .` goes to the server too.
4. Send the link, then `mostra wait . --until submitted --timeout 3d`. The approval waits on the server while this machine is off and reaches `mostra results .` when Mostra runs here again.

The manifest's `hosted` key decides how the action behaves on the server: `actions: "link"` lets anyone with the link press it, and `offline: { actions: "queue", limit: "72h" }` keeps a press while this machine is off and runs it once when it's back.

## questionnaire

Questions with choices, scales, a ranking and free text, answered once by one person.

```sh
mostra new ./my-page --template questionnaire --title "<the page's title>"
```

Questions for one person: choices, scales, a ranking and free text, in sections, built on `@mostra/kit/questionnaire`. Every answer is the field `onboarding.<question id>`, and results name each answer by the words the person saw.

1. Rewrite the title, the description (how many questions and how long they take) and the questions for the real purpose. Mark the ones you can't act without as `required`.
2. Verify, publish, give the person the link, then `mostra wait . --until submitted` and `mostra results .`.

For one submission from each of several people, use `submission: { policy: "once", scope: "per-viewer" }` and name them with `mostra roster add`; the `date-poll` and `panel` templates show that. For a second round, publish a new artifact that links to this one (`links: [{ rel: "round-of", artifact: "<this artifact's id>" }]`).

## review

Candidates side by side, comments pinned on any of them, and a trusted choice.

```sh
mostra new ./my-page --template review --title "<the page's title>"
```

Candidates side by side: the person compares them, pins comments on anything they see, and chooses one with Mostra's trusted Choose button. The choice is the field `review.sidebar.choice`.

1. Replace the three candidates with the real ones: components you built, screenshots in `public/`, or your project's own front end as a demo (`mostra docs guide/demos`). Give each `Candidate` a stable `id` and a short `label`; the button reads "Choose Grouped".
2. Mark the parts people will talk about with `data-review-id`, so a comment on them names that ID.
3. Verify, publish, give the person the link, then `mostra wait . --until submitted`.
4. Read the choice with `mostra results .`, and every comment with a picture of its place with `mostra review export . --out ./review`. Open the crops before you change anything.

`layout="compare"` shows two to four side by side with a pixel Difference view; `"gallery"` shows every candidate in a grid; `"focus"` one at a time.

## inbox

Drafted replies the person edits and sends with real Send buttons, each run at most once.

```sh
mostra new ./my-page --template inbox --title "<the page's title>"
```

Drafted replies, each with a real Send button. Send runs `sendReply` in `actions.ts` on this machine, with secrets that never reach the page, at most once per reply: the run's key is also the mail service's idempotency key.

1. Fill `EMAILS` with the real messages and your drafts. Each reply's field is `replies.<email id>`, so keep the IDs the mail service gives.
2. Point `actions.ts` at the real mail API and store its secrets: `mostra secret set MAIL_API` and `mostra secret set MAIL_TOKEN` (each reads the value from standard input). Keep the `dryRun()` branch, so verify never sends anything.
3. Verify, publish and give the person the link. The policy is `none`: there is no Submit, because each Send is the answer.
4. `mostra results .` lists every run with its outcome under `actions`; `mostra wait . --until event:action.succeeded` wakes you when one is sent.

## dashboard

A dashboard open all week: live numbers that refresh themselves, a chart, and a priority list shared with you.

```sh
mostra new ./my-page --template dashboard --title "<the page's title>"
```

A page people keep open all week. Its numbers come from `live.ts` and refresh while someone looks; its priority list is shared state that everyone, and you, edit. It has no Submit (policy `none`): it talks to you through that state.

1. Point `live.ts` at the real source and keep the shape the page reads (`Support`). A secret it needs goes in with `mostra secret set HELPDESK_TOKEN` and is read with `secret("HELPDESK_TOKEN")`.
2. Verify and publish. Keep the page reachable while people use it: `mostra daemon install` runs Mostra as a login service, and `mostra doctor` warns when a page like this has none.
3. Write the priorities yourself: `mostra state set . priorities '[{"id":"p-1","title":"Close the refund backlog","done":false}]'`. Pass `--base` with the revision `mostra state get .` printed to write only if no one changed it since you read it.
4. Wake when a person changes them: `mostra wait . --until state:priorities --timeout 1h`.
5. Publish a new version whenever you add a panel: open pages offer it, and the shared list carries over.

To push a value you compute yourself instead of loading it, declare its key in `live.ts` and push it with `mostra push`; `mostra docs guide/long-lived` shows how.

## tasks

A team task board everyone and you edit, with each change attributed and conflicts shown, never overwritten.

```sh
mostra new ./my-page --template tasks --title "<the page's title>"
```

A task board a team keeps open for days. Every task is its own shared field (`tasks.<task id>`), and the board's order is the field `board.order`, so each change is attributed to whoever made it, and two people changing one task at once get a conflict to settle, never a silent overwrite. It has no Submit (policy `none`).

1. Put the real tasks in `FIRST` (an ID, a title, a status, an owner). IDs are yours to choose and must stay the same.
2. Verify and publish. Name the team with `mostra roster add . ada@example.com --name "Ada Lovelace"`, one person each time (the name is what the page shows) and give each person their own link, so the board can say who changed what. Keep it reachable with `mostra daemon install`.
3. Post your own updates as state: `mostra state set . tasks.t-status '{"title":"Set up the status page","status":"done","owner":"Agent"}'`. A new task needs its field and its ID added to `board.order` (read it with `mostra state get .`).
4. Wake on what people do: `mostra wait . --until state:board.order` when tasks are added, or `--until event:state.changed` for any change.

`team: { visibility: "names" }` shows who is on the board now; `"private"` hides the others' names.

## demo

Your project's own front end, built into the page in a phone frame, with questions about it.

```sh
mostra new ./my-page --template demo --title "<the page's title>"
```

Your project's own front end, built into the page and shown in a phone frame beside the questions about it. Mostra builds it at verify and publish (`demos` in the manifest), keeps the built files with the version, and serves them beside the page, so it works the same on this machine, through a share, on a server and in an export.

1. Point `demos.checkout` at your project: `source` is its folder relative to this directory (for example `"../web"`), `build` its build command (`["pnpm", "build"]`), `output` the folder the build writes. Then delete `app/`, which is only a stand-in.
2. Build for the path Mostra serves the demo at, which the build reads from `MOSTRA_DEMO_BASE`: Vite's `base: process.env.MOSTRA_DEMO_BASE`, Next.js's `basePath` with `output: "export"`, a router's `basename`. A demo has no server of its own: its data is fixtures or mock files.
3. `mostra demo build .` builds it now and prints the outcome; then verify until it passes, with the demo in both screenshots.
4. Publish, give the person the link, `mostra wait . --until submitted`, and read `mostra results .` and `mostra review export . --out ./review` for the comments pinned on the demo.

`routing: "hash"` keeps a demo working when the page is sent as a file (`mostra export . --as static`); `mostra docs guide/demos` has the rest.

## custom

A page in its own design, with no theme and none of the kit, that still takes answers.

```sh
mostra new ./my-page --template custom --title "<the page's title>"
```

A page in its own design: no theme and none of the kit, only `styles.css` over Tailwind's baseline. Start here when the person's brand, or a look you were asked to match, matters more than Mostra's themes. Fields, the trusted Submit and counts by choice work the same as on any page.

1. Replace the invitation with your page, and `styles.css` with your design. Plain CSS works as it is; a file that uses `@theme` or `@apply` needs `@import "tailwindcss";` as its first line, or a place in the manifest's `kit.theme` stack.
2. Keep every answer a field with a stable ID and a label, and give every input a real `<label>`.
3. Verify, and look at both screenshots: with no theme, contrast and the phone layout are yours to check. Verify's accessibility check reports text below contrast.
4. Publish. For one person, hand out the link. For several people, name each with `mostra roster add . ada@example.com --name "Ada Lovelace"` and give each their own link: on this one-answer-per-person page, a shared link would show one person's answers to the next. Then wait with `mostra wait . --until submitted:all`.

To keep your design but borrow a part, use the kit's parts anyway (`@/components/ui/button`) and restyle them with `className`; `mostra add button` copies a part here to edit.
