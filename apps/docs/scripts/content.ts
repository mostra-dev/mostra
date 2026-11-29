/**
 * The site's generated content (AX-07, D187), written into `src/content/docs/` before Astro builds:
 * every topic of the bundled reference (`mostra docs`'s index, the one source WP-15's `docs_search`
 * and this site read, D140 item 17) at the path `docsUrl` links to, the gallery's pages, and the
 * Markdown copy of each generated page for `scripts/finish.ts`. Nothing here is hand-edited:
 * `.gitignore` keeps it out of the repository.
 *
 *   node --conditions=@mostra/source scripts/content.ts
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { type DocsTopic, docsIndex } from "@mostra/mcp";
import { GALLERY, type GalleryEntry, makeOneLikeThis, sourceDir } from "../src/gallery.ts";

export const APP = fileURLToPath(new URL("..", import.meta.url));
export const ROOT = join(APP, "..", "..");
const CONTENT = join(APP, "src", "content", "docs");
/** The Markdown copy of each generated page, by its path on the site (`cli`, `errors/X`). */
export const MARKDOWN = join(APP, ".generated", "markdown");

/** The generated parts of the content tree; everything else in it is written by hand. */
export const GENERATED = [
  "cli.md",
  "templates.md",
  "telemetry.md",
  "self-hosting.md",
  "errors",
  "guide",
  "gallery",
];

/** The release the docs describe: the CLI's version, which every package of the group shares. */
export function releaseVersion(): string {
  return (
    JSON.parse(readFileSync(join(ROOT, "packages", "cli", "package.json"), "utf8")) as {
      version: string;
    }
  ).version;
}

/** YAML for a page's frontmatter: every value a JSON string, which YAML reads as written. */
function frontmatter(fields: Record<string, string | boolean | undefined>): string {
  const lines = Object.entries(fields)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}: ${typeof value === "string" ? JSON.stringify(value) : value}`);
  return `---\n${lines.join("\n")}\n---\n\n`;
}

/**
 * Markdown without its HTML comments (the generated pages' notes), removed until none is left, so
 * a comment opened inside another can't survive one pass (CodeQL's multi-character sanitization).
 */
export function withoutComments(markdown: string): string {
  let text = markdown;
  // Each pass cuts every comment, and an opener never closed with all that follows it, so the
  // text shrinks while an opener is left; one that two cuts joined (`<!<!-- -->--`) goes next pass.
  while (text.includes("<!--")) {
    let kept = "";
    let rest = text;
    for (let open = rest.indexOf("<!--"); open >= 0; open = rest.indexOf("<!--")) {
      kept += rest.slice(0, open);
      const close = rest.indexOf("-->", open + 4);
      rest = close < 0 ? "" : rest.slice(close + 3).replace(/^\n+/, "");
    }
    text = kept + rest;
  }
  return text;
}

/** A Markdown source split into its first heading (the page's title) and the rest. */
function splitTitle(markdown: string): { title: string; body: string } {
  const text = withoutComments(markdown.replace(/^---\n[\s\S]*?\n---\n/, "")).trimStart();
  const match = /^# (.+)\n+/.exec(text);
  if (!match) return { title: "", body: text };
  return { title: (match[1] as string).trim(), body: text.slice(match[0].length) };
}

/** The first sentence-like paragraph of a body, for a page's description. */
function firstParagraph(body: string): string | undefined {
  const paragraph = body
    .split(/\n{2,}/)
    .find((block) => /^[A-Za-z`]/.test(block.trim()) && !block.startsWith("|"));
  if (!paragraph) return undefined;
  const flat = paragraph.replace(/\s+/g, " ").replace(/[`*]/g, "").trim();
  return flat.length > 200 ? `${flat.slice(0, 197)}…` : flat;
}

/**
 * The Skill's relative links as the site's addresses: `references/<name>.md` is `/guide/<name>`,
 * `assets/examples/<name>/` is `/guide/examples/<name>`, `SKILL.md` is `/guide`.
 */
export function guideLinks(markdown: string, inReferences: boolean): string {
  return markdown.replace(/\]\(([^)\s]+)\)/g, (whole, target: string) => {
    if (/^[a-z]+:|^#|^\//.test(target)) return whole;
    const [path = "", anchor] = target.split("#");
    const hash = anchor ? `#${anchor}` : "";
    const clean = path.replace(/^\.\//, "");
    const reference = inReferences
      ? /^([a-z0-9-]+)\.md$/.exec(clean)
      : /^references\/([a-z0-9-]+)\.md$/.exec(clean);
    if (reference) return `](/guide/${reference[1]}${hash})`;
    const example = /^(?:\.\.\/)?assets\/examples\/([a-z0-9-]+)\/?$/.exec(clean);
    if (example) return `](/guide/examples/${example[1]}${hash})`;
    if (/^(?:\.\.\/)?SKILL\.md$/.test(clean)) return `](/guide${hash})`;
    if (path === "") return `](${hash})`;
    return whole;
  });
}

const FENCES: Readonly<Record<string, string>> = {
  ".css": "css",
  ".html": "html",
  ".js": "js",
  ".json": "json",
  ".md": "md",
  ".mjs": "js",
  ".ts": "ts",
  ".tsx": "tsx",
};

/** The files below `dir`, relative, sorted, without a local build's output. */
function filesBelow(dir: string, prefix = ""): string[] {
  return readdirSync(join(dir, prefix), { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((entry) => {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        return entry.name === "dist" || entry.name === "node_modules" ? [] : filesBelow(dir, path);
      }
      return [path];
    });
}

/** Each file as a fenced block under its path, the fence longer than any run of backticks in it. */
function codeFiles(dir: string, files: readonly string[]): string {
  return files
    .map((file) => {
      const text = readFileSync(join(dir, file), "utf8").trimEnd();
      const ext = file.slice(file.lastIndexOf("."));
      const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
      const fence = "`".repeat(longest + 1);
      return `### \`${file}\`\n\n${fence}${FENCES[ext] ?? ""} title="${file}"\n${text}\n${fence}\n`;
    })
    .join("\n");
}

/** Writes a page and its Markdown copy. `path` is its address on the site, without a leading `/`. */
function page(
  path: string,
  fields: { title: string; description?: string | undefined; extension?: "md" | "mdx" } & Record<
    string,
    string | boolean | undefined
  >,
  body: string,
  markdown: string = body,
): void {
  const { extension = "md", ...rest } = fields;
  const file = join(CONTENT, `${path}.${extension}`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, frontmatter(rest) + body.trimEnd() + "\n");
  const copy = join(MARKDOWN, `${path}.md`);
  mkdirSync(dirname(copy), { recursive: true });
  writeFileSync(copy, `# ${fields.title}\n\n${markdown.trimEnd()}\n`);
}

/** A reference topic's page at the path its URL names. */
function topicPage(topic: DocsTopic, skillDir: string): void {
  const path = new URL(topic.url).pathname.replace(/^\/+/, "").replace(/\/+$/, "");
  if (topic.files !== undefined) {
    // A Skill example: every file of it, as code.
    const name = path.split("/").at(-1) as string;
    const dir = join(skillDir, "assets");
    const body = [
      `One of the four complete pages the Agent Skill copies from. It passes \`mostra verify\` as it is, and \`mostra docs ${topic.topic}\` prints these files. In the gallery: [${name}](/gallery).`,
      "",
      codeFiles(dir, topic.files),
    ].join("\n");
    page(
      path,
      { title: topic.title, description: `The Skill's example "${name}", every file of it.` },
      body,
    );
    return;
  }
  const source = readFileSync(topic.file, "utf8");
  const { title, body } = splitTitle(source);
  const isGuide = topic.topic === "guide" || topic.topic.startsWith("guide/");
  const text = isGuide ? guideLinks(body, topic.topic !== "guide") : body;
  const isError = /^MOSTRA_[A-Z0-9_]+$/.test(topic.topic);
  page(
    path === "guide" ? "guide/index" : path,
    {
      title: isError ? topic.topic : title || topic.title,
      description: firstParagraph(text),
      ...(isError ? { slug: path } : {}),
    },
    text,
  );
}

/** The index of every diagnostic code, by area. */
function errorsIndex(topics: readonly DocsTopic[]): void {
  const codes = topics.filter((topic) => /^MOSTRA_[A-Z0-9_]+$/.test(topic.topic));
  const byArea = new Map<string, DocsTopic[]>();
  for (const code of codes) {
    const area = code.topic.split("_")[1] as string;
    byArea.set(area, [...(byArea.get(area) ?? []), code]);
  }
  const body = [
    "Every diagnostic Mostra reports has a stable code, `MOSTRA_<AREA>_<NAME>`, a hint and a page here. `mostra docs <CODE>` prints the same page, and every diagnostic links to it.",
    "",
    ...[...byArea].flatMap(([area, list]) => [
      `## ${area.charAt(0)}${area.slice(1).toLowerCase()}`,
      "",
      ...list.map((code) => `- [\`${code.topic}\`](/errors/${code.topic}): ${code.title}`),
      "",
    ]),
  ].join("\n");
  page(
    "errors/index",
    { title: "Diagnostic codes", description: `All ${codes.length} codes.` },
    body,
  );
}

/** The gallery's own pages: the grid, and one page per entry. */
function gallery(version: string): void {
  const publicDir = join(APP, "public", "gallery");
  rmSync(publicDir, { recursive: true, force: true });
  const cards: string[] = [];
  const index: string[] = [];
  for (const entry of GALLERY) {
    const baselines = join(ROOT, "tests", "baselines", entry.id);
    for (const shot of ["desktop.png", "mobile.png"]) {
      if (!existsSync(join(baselines, shot))) {
        throw new Error(
          `The gallery entry ${entry.id} has no ${shot} in tests/baselines/${entry.id}: the examples job makes it (docs/agents/update-baselines.md).`,
        );
      }
    }
    mkdirSync(join(publicDir, entry.id), { recursive: true });
    for (const shot of ["desktop.png", "mobile.png"]) {
      cpSync(join(baselines, shot), join(publicDir, entry.id, shot));
    }
    entryPage(entry, version);
    cards.push(
      `<a class="gallery-card" href="/gallery/${entry.id}"><img src="/gallery/${entry.id}/desktop.png" alt="${escapeHtml(entry.title)}: the page at desktop width" loading="lazy" width="1280" height="800" /><strong>${escapeHtml(entry.title)}</strong><span>${escapeHtml(entry.line)}</span></a>`,
    );
    index.push(`- [${entry.title}](/gallery/${entry.id}): ${entry.line}`);
  }
  const intro =
    "Pages Mostra's own templates and examples make, each with the prompt that asked for it, its source, and a prompt that has your agent make one like it. Every capture is what `mostra verify` rendered for this release.";
  const walkthrough =
    "Not sure what to ask for? Point your agent at the [walkthrough](/guide/walkthrough): it builds one live page for your own work and shows you what Mostra does.";
  page(
    "gallery/index",
    { title: "Gallery", description: intro, extension: "mdx", tableOfContents: false },
    `${intro}\n\n${walkthrough}\n\n<div class="gallery-grid">\n${cards.join("\n")}\n</div>\n`,
    `${intro}\n\n${walkthrough}\n\n${index.join("\n")}\n`,
  );
  writeFileSync(
    join(APP, "public", "gallery.json"),
    `${JSON.stringify(
      {
        version,
        entries: GALLERY.map((entry) => ({
          ...entry,
          page: `/gallery/${entry.id}`,
          capture: {
            desktop: `/gallery/${entry.id}/desktop.png`,
            mobile: `/gallery/${entry.id}/mobile.png`,
          },
          source: `https://github.com/mostra-dev/mostra/tree/v${version}/${sourceDir(entry)}`,
          makeOneLikeThis: makeOneLikeThis(entry, version),
        })),
      },
      null,
      2,
    )}\n`,
  );
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function entryPage(entry: GalleryEntry, version: string): void {
  const dir = join(ROOT, sourceDir(entry));
  const files = filesBelow(dir).filter((file) => file !== "template.json");
  const make = makeOneLikeThis(entry, version);
  const how =
    entry.kind === "template"
      ? `The template \`${entry.name}\`: \`mostra new <dir> --template ${entry.name}\` writes it, with its notes in the \`AGENTS.md\` it creates.`
      : `The Skill's example \`${entry.name}\`: \`mostra docs guide/examples/${entry.name}\` prints it.`;
  const lifetime =
    entry.lifetime === "long-lived"
      ? "People keep this page open for days: it has no Submit, and talks to the agent through shared state."
      : "People answer this page once, and the agent reads their answers with `mostra results`.";
  const live = entry.live
    ? `\n<a class="sl-link-button" href="${entry.live}">Open it live</a> Your answers are your own: no one else sees them.\n`
    : "";
  const body = [
    'import CopyBlock from "../../../components/CopyBlock.astro";',
    "",
    entry.line,
    "",
    `<div class="gallery-shots"><img src="/gallery/${entry.id}/desktop.png" alt="${escapeHtml(entry.title)} at desktop width" width="1280" height="800" /><img src="/gallery/${entry.id}/mobile.png" alt="${escapeHtml(entry.title)} on a phone" width="390" height="844" /></div>`,
    live,
    "## The prompt",
    "",
    `<CopyBlock text={${JSON.stringify(entry.prompt)}} label="Copy the prompt" />`,
    "",
    "## Make one like this",
    "",
    "Give this to your own agent, with what you need in place of the brackets:",
    "",
    `<CopyBlock text={${JSON.stringify(make)}} label="Copy" />`,
    "",
    `${how} ${lifetime}`,
    "",
    "## The source",
    "",
    codeFiles(dir, files),
  ].join("\n");
  const markdown = [
    entry.line,
    "",
    `![${entry.title} at desktop width](/gallery/${entry.id}/desktop.png)`,
    "",
    ...(entry.live ? [`Open it live: ${entry.live}`, ""] : []),
    "## The prompt",
    "",
    `> ${entry.prompt}`,
    "",
    "## Make one like this",
    "",
    `> ${make}`,
    "",
    `${how} ${lifetime}`,
    "",
    "## The source",
    "",
    codeFiles(dir, files),
  ].join("\n");
  page(
    `gallery/${entry.id}`,
    { title: entry.title, description: entry.line, extension: "mdx" },
    body,
    markdown,
  );
}

/** The wordmarks, from @mostra/themes, where the site's header finds them. */
function marks(): void {
  const from = join(ROOT, "packages", "themes", "marks");
  const to = join(APP, "src", "assets");
  mkdirSync(to, { recursive: true });
  for (const mark of ["wordmark-colour.svg", "wordmark-on-dark.svg"]) {
    cpSync(join(from, mark), join(to, mark));
  }
  cpSync(join(from, "mark-colour.svg"), join(APP, "public", "favicon.svg"));
  // The home page shows the gallery's first entry, as verify rendered it for this release.
  const first = GALLERY[0] as GalleryEntry;
  cpSync(join(ROOT, "tests", "baselines", first.id, "desktop.png"), join(to, "hero.png"));
}

if (import.meta.main) {
  for (const part of GENERATED) rmSync(join(CONTENT, part), { recursive: true, force: true });
  rmSync(MARKDOWN, { recursive: true, force: true });
  const referenceDir = join(ROOT, "docs", "reference");
  const skillDir = join(ROOT, "skills", "mostra");
  const topics = docsIndex(referenceDir, skillDir);
  for (const topic of topics) topicPage(topic, skillDir);
  errorsIndex(topics);
  const version = releaseVersion();
  gallery(version);
  marks();
  writeFileSync(
    join(APP, ".generated", "topics.json"),
    `${JSON.stringify(
      topics.map((topic) => new URL(topic.url).pathname),
      null,
      2,
    )}\n`,
  );
  console.log(
    `✓ ${topics.length} reference topics and ${GALLERY.length} gallery entries into ${relative(ROOT, CONTENT)} (Mostra ${version})`,
  );
}
