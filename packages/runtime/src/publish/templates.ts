/**
 * The templates `artifact/create` (`mostra new --template <name>`) starts from (AU-06, D187): each is
 * an ordinary artifact in the repository's `templates/<name>/`, verified in CI as it stands, and
 * carried by this package's build as `dist/templates/`. A template's own `template.json` (its
 * summary, family and lifetime) and `AGENTS.md` (its notes for the agent) are read here and never
 * copied; every other file is copied as it is, but for the entry, which gains the new artifact's
 * `id` and, when one is given, its title.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { ARTIFACT_TEMPLATES, type ArtifactTemplate } from "@mostra/protocol";
import { runtimeRoot } from "../platform/index.ts";

/** A template's own description, from its `template.json`. */
export interface TemplateInfo {
  readonly name: ArtifactTemplate;
  /** One sentence: what the page is and what comes back. */
  readonly summary: string;
  /** The manifest family its entry declares. */
  readonly family: string;
  /** Whether the page ends in a submission or lives on (D63). */
  readonly lifetime: "one-off" | "long-lived";
}

/** A template as `artifact/create` writes it. */
export interface Template extends TemplateInfo {
  /** Its files by path (`/`-separated), the entry `index.tsx` first, the rest sorted. */
  readonly files: ReadonlyMap<string, string>;
  /** Its notes for the agent, a Markdown section the scaffolded `AGENTS.md` carries. */
  readonly notes: string;
}

/** The files of a template that describe it rather than belong to the page. */
const OWN_FILES = new Set(["template.json", "AGENTS.md"]);
/** Directories a template's folder may hold from a local build, never part of it. */
const SKIPPED_DIRS = new Set(["dist", "node_modules"]);

/**
 * Where the templates are: this build's copy, or the repository's when the runtime runs from its
 * source (tests, a development checkout).
 */
export function templatesDir(): string {
  const here = fileURLToPath(import.meta.url);
  const root = runtimeRoot();
  const built = join(root, "dist", "templates");
  return here.includes(`${sep}dist${sep}`) && existsSync(built)
    ? built
    : join(root, "..", "..", "templates");
}

/** Whether `name` is one of this release's templates. */
export function isTemplate(name: string): name is ArtifactTemplate {
  return (ARTIFACT_TEMPLATES as readonly string[]).includes(name);
}

function filesBelow(dir: string, prefix = ""): string[] {
  return readdirSync(join(dir, prefix), { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .flatMap((entry) => {
      const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) return SKIPPED_DIRS.has(entry.name) ? [] : filesBelow(dir, path);
      if (!entry.isFile()) return [];
      return prefix === "" && OWN_FILES.has(entry.name) ? [] : [path];
    });
}

/** Reads one template, whole, from `dir` (default {@link templatesDir}). */
export function readTemplate(name: ArtifactTemplate, dir: string = templatesDir()): Template {
  const root = join(dir, name);
  const info = JSON.parse(readFileSync(join(root, "template.json"), "utf8")) as Omit<
    TemplateInfo,
    "name"
  >;
  const paths = filesBelow(root);
  const ordered = ["index.tsx", ...paths.filter((path) => path !== "index.tsx")];
  if (!paths.includes("index.tsx")) {
    throw new Error(`The template ${name} has no index.tsx.`);
  }
  const files = new Map(
    ordered.map((path) => [path, readFileSync(join(root, ...path.split("/")), "utf8")]),
  );
  return {
    name,
    summary: info.summary,
    family: info.family,
    lifetime: info.lifetime,
    files,
    notes: readFileSync(join(root, "AGENTS.md"), "utf8").trimEnd(),
  };
}

/** Every template of this release, in {@link ARTIFACT_TEMPLATES}' order. */
export function readTemplates(dir: string = templatesDir()): Template[] {
  return ARTIFACT_TEMPLATES.map((name) => readTemplate(name, dir));
}

/** The line in a template's entry that opens its manifest; the next line names its title. */
const MANIFEST_OPEN = "export const artifact = defineArtifact({\n";
const TITLE_LINE = /^ {2}title: ("(?:[^"\\]|\\.)*"),\n/;

/**
 * A template's entry for a new artifact: its manifest gains `id` as its first key, and its title
 * becomes `title` when one is given. A template's entry opens its manifest with
 * `export const artifact = defineArtifact({` and names its title on the next line, as a string
 * literal on one line (a unit test holds every template to it).
 */
export function instantiateEntry(entry: string, id: string, title?: string): string {
  const at = entry.indexOf(MANIFEST_OPEN);
  if (at < 0) throw new Error("A template's entry must open its manifest with defineArtifact({.");
  const head = entry.slice(0, at + MANIFEST_OPEN.length);
  const rest = entry.slice(at + MANIFEST_OPEN.length);
  const match = TITLE_LINE.exec(rest);
  if (!match) throw new Error("A template's manifest must name its title on its first line.");
  const titleLine = `  title: ${title === undefined ? (match[1] as string) : JSON.stringify(title)},\n`;
  return `${head}  id: ${JSON.stringify(id)},\n${titleLine}${rest.slice(match[0].length)}`;
}
