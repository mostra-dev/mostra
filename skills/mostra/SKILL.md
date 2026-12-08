---
name: mostra
description: Communicate visually with the user through Mostra. Use whenever showing or asking works better as a page than as chat text, such as questions to answer, options to choose between, a plan to approve, work to review, a report, a dashboard, a demo, or a page kept up to date. You write an ordinary React page, Mostra verifies it, publishes it behind a private link, and returns the person's answers to you.
license: Apache-2.0
compatibility: Needs a shell that runs `mostra` (or `npx` with Node.js 22.19 or later) on macOS, Linux or Windows, x64 or arm64.
metadata:
  version: "0.24.1"
---

# Mostra

Mostra turns a React page you write into an **artifact**: a web page a person opens from a private link, reads, answers, and acts on. Their answers are saved as they type, submitted once they're done, and come back to you as **results**. You check every page with `verify` before anyone sees it, so you never send a page you haven't looked at.

## Running Mostra

Run `mostra <command>`. When `mostra` isn't on the `PATH`, run `npx -y @mostra/cli@0.24.1 <command>` everywhere this Skill says `mostra`; the first run downloads Mostra's own runtime (no global Node.js needed beyond `npx`). Every command takes `--json` (one JSON envelope on stdout, logs on stderr) and `--help`. `mostra docs <topic>` prints the reference, including every diagnostic code's page (`mostra docs MOSTRA_FIELD_DUPLICATE_ID`). `mostra list` lists the artifacts you've published, and `mostra status` shows the running instance.

When Mostra's tools are in your tool list (`artifact_create`, `artifact_verify` and the rest), use them instead: each step below has its tool, and everything else here holds unchanged. See [references/mcp.md](references/mcp.md).

A link that starts with `http://127.0.0.1` opens only on the computer Mostra runs on. When you run in a cloud sandbox (a chat app's code execution, a remote container), the person can't open it: use Mostra's tools from a connector when you have them, and otherwise say so and offer to share the page ([references/sharing.md](references/sharing.md)).

## Words

| Word | Meaning |
|---|---|
| artifact | One page (or a few, under `pages/`) in its own directory, with a stable `art_…` ID |
| version | One published, immutable build of an artifact. People only ever see versions |
| field | One saved answer with a stable string ID: `useField("budget", 0)` |
| submission | The immutable snapshot of a person's answers, made when they submit |
| capability URL | The private link. Whoever holds it can use the artifact; treat it like a password |
| trusted control | The Submit (and Choose) button Mostra draws outside your page, so the person knows it's real |
| results | The submission as Markdown or JSON: answers by label, choices, comments, actions |

## The loop

Each step ends when its check holds. Don't hand a link out before step 4 passes.

1. **Decide what the person does.** Write one sentence: who it's for, what they do, what comes back to you. Pick the submission policy by who answers: one person, `{ policy: "once", scope: "per-artifact" }` (one submission, then it's closed); several people, one answer each, `{ policy: "once", scope: "per-viewer" }` with a link for each person ([references/teams.md](references/teams.md)); rounds, `epochs` (they can submit again, each round kept); or `none` (a long-lived page that never submits, such as a dashboard or task list: see [references/long-lived.md](references/long-lived.md)). *Done when* the sentence names the answers you need.
2. **Create it.** `mostra new <dir> --title "<title>"` writes `index.tsx` (with the artifact's `id`; keep it) and an `AGENTS.md` for whoever edits it next. When one of Mostra's templates fits the job, start from it instead: `mostra new <dir> --template <name> --title "<title>"` writes a page that already passes verify, with notes for it in its `AGENTS.md`. `mostra docs templates` lists them: a date several people pick, a panel's scorecard, a proposal to approve, a questionnaire, candidates to review, replies to send, a dashboard, a team's task board, a demo of your app, and a page in its own design. *Done when* the directory exists.
3. **Write the page.** Ordinary React 19 and TypeScript with Tailwind CSS 4, no `package.json`, no build config. Every answer is a field with a stable ID:

   ```tsx
   import { defineArtifact, useField, useSubmitControl } from "@mostra/react";

   export const artifact = defineArtifact({
     title: "Sidebar redesign: your call",
     description: "Pick a direction and say why.",
     submission: { policy: "once", scope: "per-artifact" },
     kit: { theme: "studio" },
   });

   export default function Page() {
     const [direction, setDirection] = useField("direction", "", { label: "Direction", required: true });
     const [why, setWhy] = useField("why", "", { label: "Why" });
     useSubmitControl({ label: "Send my choice" });
     // …render radios bound to direction, a textarea bound to why
   }
   ```

   Mostra draws the Submit button in its own frame around your page; `useSubmitControl` names it, and `required` fields block it until they're answered. Make it look considered: name a theme (`kit: { theme: "studio" }`) and build from the kit's parts, which need no install; [references/design.md](references/design.md) has the themes, the parts and the rules for pages people answer. *Done when* every answer you need is a field with a label.
4. **Verify until it passes.** `mostra verify <dir> --screenshots always`. It type-checks, builds, renders the page headlessly, clicks through it, runs an accessibility check and screenshots it at 1280×800 and 390×844. Fix every error, then **open both screenshots and look at them** (about 1,300 and 450 image tokens). Warnings that start with "Observed only" describe what verify saw; judge them, and leave working code alone. *Done when* the status is `pass` and the screenshots show what you meant at both sizes. More in [references/verify.md](references/verify.md).
5. **Publish.** `mostra publish <dir>` prints the version and the capability URL. Publishing again after an edit makes a new version; open pages offer the person the new one, and answers carry over by field ID. *Done when* you have the link.
6. **Hand the link over.** Say who is asking and why, what the page is for, and roughly how long it takes. For the person at this machine, `mostra open <dir> --browser` opens it in their browser, and its output says when none could be opened. For a phone or another person, see [references/sharing.md](references/sharing.md): one link is one person's draft, so give each person their own link. For several people, name them with `mostra roster add` and wait for all of them: [references/teams.md](references/teams.md). *Done when* the person has the link and knows what to do.
7. **Wait for the answer.** `mostra wait <dir> --until submitted --timeout 10m`. Exit code 0 means submitted; 5 means still waiting, with nothing lost: wait again, or continue other work and check later. *Done when* it exits 0.
8. **Read the results.** `mostra results <dir>` prints the submission as Markdown (`--format json` for JSON). Act on it. *Done when* you've used every answer.

## What a page can do

| Need | Use | Reference |
|---|---|---|
| Save an answer, a choice, a note | `useField(id, initial, { label, required, validate })` | [answers.md](references/answers.md) |
| Questions with choices, scales, rankings and text | `Questionnaire`, `Question`, `Choice` from `@mostra/kit/questionnaire` | [answers.md](references/answers.md) |
| A form with validation | `useForm` from `@mostra/react/form` (react-hook-form) | [answers.md](references/answers.md) |
| Name or confirm the trusted Submit | `useSubmitControl({ label, confirm })` | [answers.md](references/answers.md) |
| Let the person ping you without submitting | `useSignal(name).send(payload)`, then `mostra wait <dir> --until signal:<name>` | [answers.md](references/answers.md) |
| Compare candidates and choose one | `ReviewSet`, `Candidate` from `@mostra/kit/review` | [review.md](references/review.md) |
| Read the person's comments, with a picture of each place | `mostra review export <dir> --out ./review` | [review.md](references/review.md) |
| A button that does something real (send, file, deploy) | a `"use server"` function, run with `useAction(fn, { key })` | [server.md](references/server.md) |
| Your project's own front end, live in the page | `demos` in the manifest, `WebDemo` from `@mostra/kit/demo`, `mostra demo build` | [demos.md](references/demos.md) |
| The page as files: a folder, one HTML file, a snapshot | `mostra export <dir> --as static` (or `html`, `snapshot`) | [sharing.md](references/sharing.md#sending-the-page-as-files) |
| Secrets for that code | `mostra secret set NAME`, then `secret("NAME")` in server code | [server.md](references/server.md) |
| Data that updates by itself | `defineLive` in `live.ts`, `useLive(key)` in the page, `mostra push` from you | [long-lived.md](references/long-lived.md) |
| State everyone shares and you can edit | `useField(id, initial, { scope: "artifact" })`, `mostra state set` | [long-lived.md](references/long-lived.md) |
| Show who answered, who is here, who changed what | `RespondentTracker`, `PresenceAvatars`, `LiveCursors`, `Attribution` from `@mostra/kit/team`, or the hooks `useRespondents()`, `usePresence({ cursor })`, a shared field's `meta.updatedBy` | [teams.md](references/teams.md) |
| Several pages, packages, MDX, images | `pages/`, any npm import, `index.mdx`, `public/` | [page.md](references/page.md) |
| A look: a theme, buttons, cards, dialogs, a page's frame | `kit: { theme }`, `@/components/ui/<name>`, `@mostra/kit/layout` | [design.md](references/design.md) |
| Charts, live charts, tables, diagrams, code, math, maps, 3D, whiteboards | the kit's library parts (`@mostra/kit/charts`, `/live-chart`, `/data-table`, `/mermaid`, `/flow`, `/code`, `/math`, `/map`, `/scene`, `/whiteboard`, `/echarts`) | [libraries.md](references/libraries.md) |
| Animation, UI primitives, any other library | the preinstalled libraries | [libraries.md](references/libraries.md) |
| Someone else's component, theme, exporter or command | `mostra add <item>` (shadcn registry items), `mostra plugin add <package>` | [plugins.md](references/plugins.md) |
| Show what Mostra can do ("Should I use Mostra?") | one live page for the person's own work, published, answered and grown with them | [walkthrough.md](references/walkthrough.md) |

## Rules verify enforces

- **Field IDs are stable.** A literal string (`useField("budget", …)`), or a template keyed by your data's own ID for a list (`` useField(`reply.${email.id}`, …) ``); never an array index or a random value. Changing an ID between versions leaves the old answer behind ("Not carried over"). An ID used twice with different types is an error.
- **The manifest is a literal.** `defineArtifact({...})` holds only literal values; Mostra reads it without running your code.
- **Imports stay inside the artifact directory.** Packages install on demand; `@/…` imports from the artifact's root.
- **Server code is opt-in for verify.** Verify never runs a `"use server"` function unless it checks `dryRun()` and skips its side effects. The others are reported as skipped, which is fine.
- **No browser errors.** Uncaught errors, console errors and failed requests to your own origin are errors; a blank page is an error.

## Codes you'll meet most

| Code | What to do |
|---|---|
| `MOSTRA_TYPE_ERROR` | Fix the TypeScript error at the location given |
| `MOSTRA_BUILD_UNRESOLVED` | Import from inside the artifact, or a package by its name |
| `MOSTRA_MANIFEST_NOT_LITERAL` | Write the manifest's values as literals |
| `MOSTRA_LINT_API_CHANGED`, `MOSTRA_KIT_WRONG_BASE` | An older API, or the other base's idiom: `mostra verify <dir> --fix` writes the fix it names |
| `MOSTRA_FIELD_DUPLICATE_ID`, `MOSTRA_FIELD_ID_UNSTABLE` | Give each field one stable ID |
| `MOSTRA_RUNTIME_PAGE_ERROR`, `MOSTRA_CONSOLE_ERROR`, `MOSTRA_RUNTIME_BLANK` | Fix the page's runtime error; look at the screenshot |
| `MOSTRA_VERIFY_ACTION_SKIPPED` | A hint: that action didn't run in verify. Add a `dryRun()` branch if you want it exercised |
| `MOSTRA_SMOKE_NO_EFFECT`, `MOSTRA_REGRESSION_*` | Observed only: check the screenshot, change nothing that works |
| `MOSTRA_PUBLISH_VERIFY_FAILED` | Publish refused because verify failed: run verify and fix its errors |
| `MOSTRA_SUBMIT_NOT_FOUND` | Nothing submitted yet: wait for it |

Every code's page: `mostra docs <CODE>`.

## References

Read the one you need when you need it.

| File | Read it when |
|---|---|
| [references/page.md](references/page.md) | Structuring the artifact: files, manifest, pages, packages, MDX, links out, `window.storage` |
| [references/answers.md](references/answers.md) | Collecting answers: fields, forms, submission policies, signals, choices, `wait` and `results` |
| [references/design.md](references/design.md) | Before writing the page's markup: the themes, the kit's parts and the design rules |
| [references/verify.md](references/verify.md) | Verify fails, or you want to understand a verdict, screenshots or `mostra dev` |
| [references/server.md](references/server.md) | The page must do something real: actions, secrets, idempotency |
| [references/long-lived.md](references/long-lived.md) | A page that lives for days: shared state, live data, `none` policy, always-on |
| [references/sharing.md](references/sharing.md) | Someone other than the person at this machine opens it, or on another device |
| [references/demos.md](references/demos.md) | The page shows your project's own front end (an app it builds), or you send the page as a file with one |
| [references/review.md](references/review.md) | The person compares candidates and chooses one, or comments on the page, and you act on the comments |
| [references/teams.md](references/teams.md) | Several people answer it or work on it together: personal links, waiting for everyone, who is here |
| [references/libraries.md](references/libraries.md) | Showing data, diagrams, code, math, a map, 3D or a whiteboard, using motion or UI primitives, or an import fails |
| [references/plugins.md](references/plugins.md) | Adding a shadcn registry item or a plugin, a license asks for an acknowledgment, or you write a plugin |
| [references/mcp.md](references/mcp.md) | You work through Mostra's tools (`artifact_create` and the rest) instead of the `mostra` command |
| [references/walkthrough.md](references/walkthrough.md) | Show what Mostra can do: the person asks whether to use Mostra, or what it can do |

Four complete artifacts that pass verify, to copy from: [assets/examples/decision/](assets/examples/decision/) (a choice with a reason), [assets/examples/inbox/](assets/examples/inbox/) (drafted replies with real Send actions), [assets/examples/dashboard/](assets/examples/dashboard/) (live data and a shared list) and [assets/examples/specimen/](assets/examples/specimen/) (every part of the kit). The same guide is `mostra docs guide`, and each reference `mostra docs guide/<name>`.
