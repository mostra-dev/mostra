/**
 * The gallery (KT-09, AX-07, D186): one entry per page Mostra's own sources make, in the order that
 * puts the most people on one page first (M110). Each shows a capture from the committed `verify`
 * baselines (`tests/baselines/<id>/`, made by the examples job, so it changes with every release),
 * the prompt that asked for it, its source, and "Make one like this", a prompt that has the
 * reader's agent start from it. The build writes this list as `/gallery.json` too, which the
 * project site reads for its selection.
 *
 * `live` is a hosted page each visitor answers on their own copy, published from the project's own
 * account after a release; empty until then.
 */

/** One entry. */
export interface GalleryEntry {
  /** Its baselines' directory name, and its page: `/gallery/<id>`. */
  readonly id: string;
  /** A template (`mostra new --template <name>`) or one of the Skill's examples. */
  readonly kind: "template" | "example";
  /** The template's or the example's name. */
  readonly name: string;
  readonly title: string;
  /** One line under the title: what the page does. */
  readonly line: string;
  /** What someone asked their agent for, in their own words. */
  readonly prompt: string;
  /** Whether people keep it open for days (D63), or answer it once. */
  readonly lifetime: "one-off" | "long-lived";
  /** A hosted page that opens live, when one is published. */
  readonly live?: string;
}

/** Every entry, in the gallery's order. */
export const GALLERY: readonly GalleryEntry[] = [
  {
    id: "template-date-poll",
    kind: "template",
    name: "date-poll",
    title: "Pick a date, with the whole team",
    line: "Five people mark which dates work; you see who has answered, and the agent picks the date once everyone has.",
    prompt:
      "Find a date for our team offsite in March. The venue holds the 5th, 6th, 12th, 13th and 19th. Ask Ada, Grace, Alan, Tomás and Lena which ones work for them, and book the one most of us can make once everyone has answered.",
    lifetime: "one-off",
  },
  {
    id: "template-panel",
    kind: "template",
    name: "panel",
    title: "A hiring panel's scorecard",
    line: "Each interviewer scores the candidate alone; the panel's recommendations show only once all four are in.",
    prompt:
      "Collect the panel's scorecards for Maya Okafor's final round: craft, product thinking, collaboration and communication, plus an offer recommendation. Each of the four interviewers fills theirs in before talking to the others. Summarize where we agree once all four are in.",
    lifetime: "one-off",
  },
  {
    id: "template-proposal",
    kind: "template",
    name: "proposal",
    title: "A proposal the client approves",
    line: "The plan, the price and an approval through Mostra's trusted button, hosted so the client can answer while your laptop sleeps.",
    prompt:
      "Turn our onboarding proposal for Northwind into a page Dana can approve: the problem, the four phases, the two packages with prices, and a button to book the kickoff call. Host it so she can answer tonight from her phone.",
    lifetime: "one-off",
  },
  {
    id: "template-questionnaire",
    kind: "template",
    name: "questionnaire",
    title: "A questionnaire for one person",
    line: "Choices, scales, a ranking and free text, with every answer coming back named by its label.",
    prompt:
      "Ask Lena how her first two weeks went: whether she had what she needed on day one, how clear the expectations were, who helped most, and the one thing we should change.",
    lifetime: "one-off",
  },
  {
    id: "template-review",
    kind: "template",
    name: "review",
    title: "Three designs, one choice",
    line: "Candidates side by side with a pixel difference, comments pinned on any of them, and a trusted Choose.",
    prompt:
      "I built three versions of the new sidebar. Put them side by side so Priya can compare them, comment on what she'd change, and choose the one that ships.",
    lifetime: "one-off",
  },
  {
    id: "template-inbox",
    kind: "template",
    name: "inbox",
    title: "Replies with a working Send",
    line: "Drafted replies to edit and send for real, each sent at most once, with secrets that never reach the page.",
    prompt:
      "Draft replies to this morning's emails that need one, and give me a page where I can edit each and send it with one click.",
    lifetime: "one-off",
  },
  {
    id: "template-dashboard",
    kind: "template",
    name: "dashboard",
    title: "A dashboard open all week",
    line: "Numbers that refresh themselves, a chart, and a priority list the team and the agent both edit.",
    prompt:
      "Make the support team a dashboard for this week: open tickets, first response time and satisfaction from the help desk, refreshed every minute, and a priority list we tick off and you keep up to date.",
    lifetime: "long-lived",
  },
  {
    id: "template-tasks",
    kind: "template",
    name: "tasks",
    title: "A team's task board",
    line: "Everyone adds, takes and moves tasks; each change shows who made it, and two edits at once never overwrite each other.",
    prompt:
      "Set up a task board for launch week that the whole team and you can edit: who does what, what's started and what's done. Post your own updates there too.",
    lifetime: "long-lived",
  },
  {
    id: "template-demo",
    kind: "template",
    name: "demo",
    title: "Your app, in a phone, with questions",
    line: "The project's real front end built into the page in a device frame, beside the questions about it.",
    prompt:
      "Show Tomás the new checkout from this branch running in a phone frame, and ask whether it's ready for 10% of shoppers.",
    lifetime: "one-off",
  },
  {
    id: "template-custom",
    kind: "template",
    name: "custom",
    title: "An invitation in its own design",
    line: "No theme and none of the kit: a page in a look of its own that still takes everyone's reply.",
    prompt:
      "Make an invitation for our studio open evening on 12 March that looks like a poster, not a form, and collect who's coming and what they can't eat.",
    lifetime: "one-off",
  },
  {
    id: "example-decision",
    kind: "example",
    name: "decision",
    title: "A decision with a reason",
    line: "Two options with the facts behind each, the recommended one marked, and the reason for the choice.",
    prompt:
      "Two checkout layouts passed review. Ask Ada which one ships on Monday and what she'd change, with the test numbers for each.",
    lifetime: "one-off",
  },
  {
    id: "example-specimen",
    kind: "example",
    name: "specimen",
    title: "Every part of the kit",
    line: "The kit's parts on one page, in the theme a page wears, to see what's there before building.",
    prompt: "Show me every component Mostra's kit has, on one page.",
    lifetime: "one-off",
  },
];

/** Where an entry's source lives in the repository. */
export function sourceDir(entry: GalleryEntry): string {
  return entry.kind === "template"
    ? `templates/${entry.name}`
    : `skills/mostra/assets/examples/${entry.name}`;
}

/**
 * "Make one like this": what the reader gives their own agent to start from this entry, with the
 * CLI pinned to the release the docs describe.
 */
export function makeOneLikeThis(entry: GalleryEntry, version: string): string {
  const cli = `npx -y @mostra/cli@${version}`;
  const start =
    entry.kind === "template"
      ? `Start it with \`${cli} new ./${entry.name} --template ${entry.name}\`, which writes a page that already passes verify`
      : `Start from Mostra's example: \`${cli} docs guide/examples/${entry.name}\` prints its files`;
  return `Use Mostra to make me a page like "${entry.title}". ${start}, then change it for [what you need]. Verify it until it passes, look at both screenshots, publish it, and send me the link.`;
}
