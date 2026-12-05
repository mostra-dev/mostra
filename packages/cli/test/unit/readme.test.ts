/**
 * The repository's README (MT-10): every `mostra …` it shows, in its code and its prose, parses
 * under the command definitions and names only flags and wait conditions this release has, and
 * the hooks its sample uses are `@mostra/react`'s. The commands' run as people meet them is
 * `tests/e2e/specs/readme.spec.ts`. Mechanism only: the wording is Mirza's to accept (D149).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { docsIndex } from "../../src/docs.ts";
import { flagProblems, parsesAsShown, shownCommands, shownProblem } from "../commands.ts";

const README = readFileSync(
  fileURLToPath(new URL("../../../../README.md", import.meta.url)),
  "utf8",
);
const REACT_INDEX = fileURLToPath(new URL("../../../react/src/index.ts", import.meta.url));

describe("the README's commands (MT-10)", () => {
  it("shows commands that parse as shown", () => {
    const shown = shownCommands(README);
    // The six steps of "`await` a human", their results command, and the prose's own.
    expect(shown.length).toBeGreaterThanOrEqual(7);
    expect(shown.filter((command) => !parsesAsShown(command))).toEqual([]);
  });

  it("names only flags and wait conditions this release has", () => {
    const topics = new Set(docsIndex().map((topic) => topic.topic));
    const problems = [
      ...flagProblems(README),
      ...shownCommands(README).flatMap((command) => shownProblem(command, topics) ?? []),
    ];
    expect(problems).toEqual([]);
  });

  it("imports in its sample only what @mostra/react exports", () => {
    const exported = readFileSync(REACT_INDEX, "utf8");
    const imports = [...README.matchAll(/import \{([^}]+)\} from "@mostra\/react";/g)].flatMap(
      (match) => (match[1] as string).split(",").map((name) => name.trim()),
    );
    expect(imports.length).toBeGreaterThan(0);
    for (const name of imports) expect(exported, name).toMatch(new RegExp(`\\b${name}\\b`));
  });
});
