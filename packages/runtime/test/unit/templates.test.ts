/**
 * The templates `artifact/create` starts from (AU-06): every name `ARTIFACT_TEMPLATES` lists is a
 * directory in `templates/` with a valid description, notes for the agent and an entry whose
 * manifest takes the new artifact's `id` and title; and a scaffold from each carries its files,
 * its notes in `AGENTS.md`, and nothing of its own description. That each one passes verify is the
 * examples job's (packages/cli/test/examples).
 */
import { readdirSync } from "node:fs";
import { ARTIFACT_TEMPLATES, ArtifactId } from "@mostra/protocol";
import { describe, expect, it } from "vitest";
import { scaffoldFiles } from "../../src/publish/scaffold.ts";
import {
  instantiateEntry,
  isTemplate,
  readTemplate,
  readTemplates,
  templatesDir,
} from "../../src/publish/templates.ts";

describe("the templates (AU-06)", () => {
  it("are exactly the directories of templates/, in ARTIFACT_TEMPLATES' order", () => {
    const dirs = readdirSync(templatesDir(), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    expect(dirs).toEqual([...ARTIFACT_TEMPLATES].sort());
    expect(readTemplates().map((template) => template.name)).toEqual([...ARTIFACT_TEMPLATES]);
    expect(isTemplate("panel")).toBe(true);
    // The deck arrives with WP-21 (D184).
    expect(isTemplate("deck")).toBe(false);
  });

  for (const name of ARTIFACT_TEMPLATES) {
    it(`${name}: describes itself, carries its notes and takes an id and a title`, () => {
      const template = readTemplate(name);
      expect(template.summary.length).toBeGreaterThan(20);
      expect(template.summary.length).toBeLessThanOrEqual(160);
      expect(["one-off", "long-lived"]).toContain(template.lifetime);
      expect(template.notes.startsWith(`## This page's template: ${name}\n`)).toBe(true);
      const entry = template.files.get("index.tsx") as string;
      expect([...template.files.keys()][0]).toBe("index.tsx");
      expect(entry).toContain(`  family: "${template.family}",`);
      // No identity of its own: `artifact/create` writes one.
      expect(entry).not.toMatch(/^ {2}id:/m);
      for (const [path, text] of template.files) {
        expect(path).not.toMatch(/(^|\/)(dist|node_modules)\//);
        expect(text).not.toContain("\u0000");
        expect(text).not.toContain("\r");
      }
      expect(template.files.has("template.json")).toBe(false);
      expect(template.files.has("AGENTS.md")).toBe(false);
    });
  }

  it("writes the id first and the given title, escaped, into the entry's manifest", () => {
    const entry = readTemplate("panel").files.get("index.tsx") as string;
    const id = ArtifactId.create();
    const titled = instantiateEntry(entry, id, 'Scorecard: "Ada", Q3');
    expect(titled).toContain(
      `defineArtifact({\n  id: "${id}",\n  title: "Scorecard: \\"Ada\\", Q3",\n  description:`,
    );
    const kept = instantiateEntry(entry, id);
    expect(kept).toContain(`  id: "${id}",\n  title: "Panel scorecard: Maya Okafor",\n`);
    expect(() => instantiateEntry("export default () => null;\n", id)).toThrow(/defineArtifact/);
  });

  it("scaffolds the template's files, then AGENTS.md with its notes, then CLAUDE.md", () => {
    const template = readTemplate("dashboard");
    const files = scaffoldFiles({
      artifactId: ArtifactId.create(),
      version: "9.9.9",
      template,
    });
    expect([...files.keys()]).toEqual(["index.tsx", "live.ts", "AGENTS.md", "CLAUDE.md"]);
    const agents = files.get("AGENTS.md") as string;
    expect(agents.startsWith("# Support this week\n")).toBe(true);
    expect(agents).toContain(template.notes);
    expect(agents).toContain("npx -y @mostra/cli@9.9.9");
    expect(agents).toContain("mostra new <dir> --template <name>");
    expect(files.get("CLAUDE.md")).toBe("@AGENTS.md\n");
  });

  it("keeps the minimal entry without a template", () => {
    const files = scaffoldFiles({ artifactId: ArtifactId.create(), version: "9.9.9", title: "Q3" });
    expect([...files.keys()]).toEqual(["index.tsx", "AGENTS.md", "CLAUDE.md"]);
    expect(files.get("AGENTS.md")).not.toContain("This page's template");
  });
});
