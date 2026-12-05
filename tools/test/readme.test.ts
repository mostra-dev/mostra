/**
 * The repository's README (MT-10), held to what it points at: the install commands it shows are
 * rows of the plugin's own install table, generated from the plugin's definition (and tried on
 * each harness by `harness-plugins.yml`); every file and image it names is in the repository; and
 * every anchor it links to is a heading of the file it names. Its `mostra …` commands are checked
 * by `packages/cli/test/unit/readme.test.ts`, its docs addresses by the docs site's build, and its
 * "`await` a human" runs end to end in `tests/e2e/specs/readme.spec.ts`.
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fromRoot } from "../lib/repo.ts";
import { PLUGIN } from "../plugins/definition.ts";
import { installTable } from "../plugins/readme.ts";

const README = readFileSync(fromRoot("README.md"), "utf8");

/** The text of one `## ` section of a Markdown text. */
function section(markdown: string, heading: string): string {
  const start = markdown.indexOf(`\n## ${heading}\n`);
  expect(start, heading).toBeGreaterThan(0);
  const end = markdown.indexOf("\n## ", start + 1);
  return markdown.slice(start, end === -1 ? undefined : end);
}

/** GitHub's heading anchors: lower case, punctuation dropped, spaces to hyphens. */
function anchors(markdown: string): Set<string> {
  return new Set(
    [...markdown.matchAll(/^#{1,6} (.+)$/gm)].map((match) =>
      (match[1] as string)
        .trim()
        .toLowerCase()
        .replace(/[^\w\- ]/g, "")
        .replace(/ /g, "-"),
    ),
  );
}

describe("the README (MT-10)", () => {
  it("shows install commands that are rows of the plugin's install table", () => {
    const tried = section(README, "Try it");
    const shown = [...tried.matchAll(/```sh\n([\s\S]*?)```/g)].flatMap((block) =>
      (block[1] as string).split("\n").filter((line) => line.trim() !== ""),
    );
    expect(shown.length).toBeGreaterThanOrEqual(3);
    const table = installTable(PLUGIN).join("\n");
    for (const command of shown) expect(table, command).toContain(`\`${command}\``);
    // It links to that table on the plugin's repository, under its heading.
    expect(tried).toContain(`https://github.com/${PLUGIN.repositorySlug}#install`);
  });

  it("names only files the repository has, and anchors that are their headings", () => {
    const targets = [
      ...[...README.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1] as string),
      ...[...README.matchAll(/\s(?:src|srcset)="([^"]+)"/g)].map((match) => match[1] as string),
    ].filter((target) => !/^([a-z]+:|\/\/)/i.test(target));
    expect(targets.length).toBeGreaterThan(5);
    const problems: string[] = [];
    for (const target of targets) {
      const [path, anchor] = target.split("#") as [string, string | undefined];
      if (path !== "" && !existsSync(fromRoot(path))) problems.push(`${target}: no such file`);
      else if (anchor !== undefined) {
        const text = path === "" ? README : readFileSync(fromRoot(path), "utf8");
        if (!anchors(text).has(anchor)) problems.push(`${target}: no such heading`);
      }
    }
    expect(problems).toEqual([]);
  });
});
