#!/usr/bin/env node
/**
 * The templates reference (AU-06): `docs/reference/templates.md`, generated from each template's
 * `template.json` and `AGENTS.md` in `templates/`, in the order `@mostra/protocol`'s
 * `ARTIFACT_TEMPLATES` lists them. `mostra docs templates`, `docs_search` and the docs site read it.
 *
 *   node --conditions=@mostra/source tools/docs/templates.ts write   regenerate it
 *   node --conditions=@mostra/source tools/docs/templates.ts check   fail when it is stale
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { fail, fromRoot } from "../lib/repo.ts";

const { ARTIFACT_TEMPLATES } = (await import(
  pathToFileURL(fromRoot("packages/protocol/src/methods/artifact/create.ts")).href
)) as { ARTIFACT_TEMPLATES: readonly string[] };

/** One template's own description. */
interface TemplateInfo {
  readonly summary: string;
  readonly family: string;
  readonly lifetime: "one-off" | "long-lived";
}

/** The reference page for the templates in `dir`. */
export function templatesMarkdown(dir: string, names: readonly string[]): string {
  const present = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const listed = [...names].sort();
  if (present.join() !== listed.join()) {
    throw new Error(
      `templates/ holds ${present.join(", ")}, but ARTIFACT_TEMPLATES lists ${listed.join(", ")}.`,
    );
  }
  const templates = names.map((name) => {
    const root = join(dir, name);
    const info = JSON.parse(readFileSync(join(root, "template.json"), "utf8")) as TemplateInfo;
    if (!existsSync(join(root, "index.tsx")))
      throw new Error(`templates/${name} has no index.tsx.`);
    const notes = readFileSync(join(root, "AGENTS.md"), "utf8").trimEnd();
    return { name, info, notes };
  });
  const lines = [
    "# Templates",
    "",
    "`mostra new <dir> --template <name>` starts a page from one of these (with Mostra's tools, `artifact_create` with `template`). Each passes `mostra verify` as it is, writes its own notes into the `AGENTS.md` it creates, and is yours to change completely. Without a template, `mostra new` writes a minimal page.",
    "",
    "| Template | What it is | Lives |",
    "|---|---|---|",
    ...templates.map(
      ({ name, info }) =>
        `| [\`${name}\`](#${name}) | ${info.summary} | ${info.lifetime === "long-lived" ? "Long-lived: open for days" : "One-off"} |`,
    ),
    "",
  ];
  for (const { name, info, notes } of templates) {
    const body = notes.replace(/^## .*\n+/, "");
    lines.push(
      `## ${name}`,
      "",
      info.summary,
      "",
      "```sh",
      `mostra new ./my-page --template ${name} --title "<the page's title>"`,
      "```",
      "",
      body,
      "",
    );
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

if (import.meta.main) {
  const file = fromRoot("docs/reference/templates.md");
  const text = templatesMarkdown(fromRoot("templates"), ARTIFACT_TEMPLATES);
  const mode = process.argv[2];
  if (mode === "write") {
    writeFileSync(file, text);
    console.log(`✓ wrote ${ARTIFACT_TEMPLATES.length} templates to docs/reference/templates.md`);
  } else if (mode === "check") {
    const current = existsSync(file) ? readFileSync(file, "utf8") : "";
    if (current !== text) {
      fail(
        ["docs/reference/templates.md doesn't match templates/."],
        "Run `pnpm fix` and commit the result.",
      );
    }
    console.log(`✓ docs/reference/templates.md matches the ${ARTIFACT_TEMPLATES.length} templates`);
  } else {
    fail(["usage: node tools/docs/templates.ts write|check"], "Unknown mode.");
  }
}
