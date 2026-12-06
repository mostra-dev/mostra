/**
 * What `artifact/create` (`mostra new`) writes into an empty directory: the entry with the
 * artifact's generated `id`, or a template's files with the `id` in its entry (AU-06), an
 * `AGENTS.md` for the agent that edits it next (AX-06, WP-14), carrying the template's notes when it
 * has one, and a `CLAUDE.md` that imports it, since Claude Code loads a subdirectory's `CLAUDE.md`
 * when it works there but not its `AGENTS.md`. Every file is source like any other: it is in the
 * version's snapshot and its digest.
 */
import { instantiateEntry, type Template } from "./templates.ts";

/** What a new artifact's files are made from. */
export interface ScaffoldInput {
  readonly artifactId: string;
  /**
   * The title the caller gave or, for an artifact without a template, its directory's name; a
   * template keeps its own title when none is given.
   */
  readonly title?: string;
  /** This runtime's release, which `npx -y @mostra/cli@<version>` pins. */
  readonly version: string;
  /** The template it starts from (AU-06); none writes the minimal entry. */
  readonly template?: Template;
}

function entry({ artifactId, title = "Mostra artifact" }: ScaffoldInput): string {
  return [
    'import { Page } from "@mostra/kit/layout";',
    'import { defineArtifact } from "@mostra/react";',
    "",
    "export const artifact = defineArtifact({",
    `  id: ${JSON.stringify(artifactId)},`,
    `  title: ${JSON.stringify(title)},`,
    '  // The look: Mostra\'s studio or arcata theme, your own layers after it, or "none".',
    '  kit: { theme: "studio" },',
    "});",
    "",
    "export default function Artifact() {",
    "  return <Page title={artifact.title} />;",
    "}",
    "",
  ].join("\n");
}

/** A Markdown heading's text: one line, nothing that reads as Markdown syntax at its start. */
function headingText(title: string): string {
  const line = title.replace(/\s+/g, " ").trim();
  return line === "" ? "Mostra artifact" : line;
}

/** The title the entry declares: the one given, else the template's own. */
function titleOf(input: ScaffoldInput): string {
  if (input.title !== undefined) return input.title;
  const text = input.template?.files.get("index.tsx") ?? "";
  const match = /^ {2}title: ("(?:[^"\\]|\\.)*"),$/m.exec(text);
  return match ? (JSON.parse(match[1] as string) as string) : "Mostra artifact";
}

function agents(input: ScaffoldInput): string {
  const { version, template } = input;
  return [
    `# ${headingText(titleOf(input))}`,
    "",
    "This directory is a Mostra artifact: a page people open from a private link, read, answer and act on. Their answers come back to you as results.",
    "",
    ...(template ? [template.notes, ""] : []),
    "## Work on it",
    "",
    "1. Edit `index.tsx`: ordinary React 19 and TypeScript with Tailwind CSS 4, with no `package.json` or build configuration. Its look is the theme `kit.theme` names; build from the kit's parts (`@/components/ui/button`, `@mostra/kit/layout`, `@mostra/kit/questionnaire`), which need no install.",
    "2. Run `mostra verify .` until it reports `pass`, and look at both screenshots it lists (`--screenshots always` lists them every time).",
    "3. Run `mostra publish .`. It prints the private link: whoever holds it can use the page.",
    "4. Give the link to the person, saying who is asking and why. Then run `mostra wait . --until submitted` and `mostra results .`.",
    '   For several people, name each one: `mostra roster add . ada --name "Ada"` prints their own link, and `mostra wait . --until submitted:all` waits for all of them; `mostra results . --all` reads every answer. Links on `127.0.0.1` open only on this computer: `mostra share . --cloud --respondent ada` reaches people elsewhere.',
    "",
    `Where \`mostra\` isn't installed, run \`npx -y @mostra/cli@${version}\` in its place.`,
    "",
    "## Keep in mind",
    "",
    '- Every answer is a field with an ID that stays the same on every render and in every version: `useField("budget", 0, { label: "Budget" })`, or a template on your data\'s own ID for a list. Answers carry over to a new version by ID.',
    "- Keep the `id` in `defineArtifact`: it is this artifact's identity. Manifest values are literals.",
    '- Say who answers in `defineArtifact`: one person, `submission: { policy: "once", scope: "per-artifact" }`; several people, one answer each, `{ policy: "once", scope: "per-viewer" }`; rounds, `{ policy: "epochs" }`. Under once for the whole page, the first answer closes it for everyone.',
    '- Code that must run on this machine (send, save, call an API) goes in a module that starts with `"use server"`; live data in `live.ts`; static files in `public/`.',
    "- Imports stay inside this directory, or name an npm package.",
    "",
    "## More",
    "",
    "`mostra docs guide` is the full guide to writing artifacts, and `mostra docs <CODE>` explains any diagnostic. The same guide is the Mostra Agent Skill: `npx skills add mostra-dev/mostra-plugin`.",
    "",
    "Another page can start from one of Mostra's templates, each of which passes verify as it is: `mostra new <dir> --template <name>`. `mostra docs templates` lists them and what each is for.",
    "",
  ].join("\n");
}

/**
 * The files of a new artifact, by path, in the order `artifact/create` reports them: the entry and
 * a template's other files, then `AGENTS.md` and `CLAUDE.md`.
 */
export function scaffoldFiles(input: ScaffoldInput): Map<string, string> {
  const { template } = input;
  const page: [string, string][] = template
    ? [...template.files].map(([path, text]): [string, string] => [
        path,
        path === "index.tsx" ? instantiateEntry(text, input.artifactId, input.title) : text,
      ])
    : [["index.tsx", entry(input)]];
  return new Map([...page, ["AGENTS.md", agents(input)], ["CLAUDE.md", "@AGENTS.md\n"]]);
}
