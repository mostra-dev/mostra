/**
 * Unit tests for the pure rules behind the gates: schema compatibility (HO-07), commit messages
 * (EN-01), action pinning (EN-06), the release group (RT-01, EN-05), Node.js lines (#92) and
 * Markdown links.
 */
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { reportedApi } from "../api/gate.ts";
import { eeLeaks } from "../api/pack.ts";
import { affectedPackages, directOwners } from "../check/plan.ts";
import { checkMessage, RECORDED_EXCEPTIONS } from "../commits/cli.ts";
import { brokenLinks } from "../docs/links.ts";
import { runSync } from "../lib/repo.ts";
import { listPackages } from "../lib/workspace.ts";
import {
  conflictMarkerProblems,
  e2eLoadProblems,
  privilegedImportProblems,
  releaseGroupProblems,
  workflowProblems,
} from "../repo-lint/cli.ts";
import { engineProblems, removedDependencies } from "../repo-lint/engines.ts";
import { type Bundle, compareBundles, compareSnapshots, type Schema } from "../schemas/compat.ts";

const bundle = (defs: Record<string, Schema>, revision = "2026-10-10"): Bundle => ({
  "x-mostra-revisions": { "host-protocol": revision },
  $defs: defs,
});
const obj = (properties: Record<string, Schema>, required: string[] = []): Schema => ({
  type: "object",
  properties,
  required,
});
const reasons = (before: Record<string, Schema>, after: Record<string, Schema>): string[] =>
  compareBundles(bundle(before), bundle(after)).map((item) => `${item.path}: ${item.reason}`);

describe("schema compatibility", () => {
  const base = { T: obj({ a: { type: "string" }, b: { type: "number" } }, ["a"]) };

  it("accepts additive changes", () => {
    expect(reasons(base, { ...base, U: { type: "string" } })).toEqual([]);
    expect(
      reasons(base, {
        T: obj({ a: { type: "string" }, b: { type: "number" }, c: { type: "boolean" } }, ["a"]),
      }),
    ).toEqual([]);
    expect(
      reasons({ E: { type: "string", enum: ["x"] } }, { E: { type: "string", enum: ["x", "y"] } }),
    ).toEqual([]);
    expect(reasons({ N: { type: "integer" } }, { N: { type: "number" } })).toEqual([]);
    expect(
      reasons({ S: { type: "string", maxLength: 5 } }, { S: { type: "string", maxLength: 9 } }),
    ).toEqual([]);
    expect(
      reasons(
        { D: { type: "string", description: "a" } },
        { D: { type: "string", description: "b" } },
      ),
    ).toEqual([]);
    expect(
      reasons({ R: obj({ a: { required: [] } }) }, { R: obj({ a: { required: [] } }) }),
    ).toEqual([]);
  });

  it("rejects removed definitions and fields", () => {
    expect(reasons(base, {})).toEqual(["T: definition removed"]);
    expect(reasons(base, { T: obj({ a: { type: "string" } }, ["a"]) })).toEqual([
      "T.b: field removed",
    ]);
  });

  it("rejects narrowed types", () => {
    expect(reasons({ N: { type: "number" } }, { N: { type: "integer" } })).toEqual([
      "N: type number no longer accepted",
    ]);
    expect(reasons({ U: { type: ["string", "null"] } }, { U: { type: "string" } })).toEqual([
      "U: type null no longer accepted",
    ]);
    expect(reasons({ S: { type: "string" } }, { S: { type: "string", pattern: "^a" } })).toEqual([
      "S: pattern added or changed",
    ]);
    // A pattern widened by alternatives beside the old one only grows (WP-W1's absolute paths);
    // any other change to a pattern is reported, since no general proof exists.
    const p = (pattern: string) => ({ S: { type: "string", pattern } });
    expect(reasons(p("^/"), p("^(?:/|[A-Za-z]:[\\\\/]|\\\\\\\\[^\\\\])"))).toEqual([]);
    expect(reasons(p("^/"), p("^(?:[A-Za-z]:|\\\\)"))).toEqual(["S: pattern added or changed"]);
    expect(reasons(p("^/"), p("^(?:/)|x"))).toEqual(["S: pattern added or changed"]);
    expect(reasons(p("^/"), p("^(?:/|x)y"))).toEqual(["S: pattern added or changed"]);
    expect(reasons(p("^a|b"), p("^(?:a|b|c)"))).toEqual(["S: pattern added or changed"]);
    expect(reasons(p("^a"), p("^(?:a[|]|b)"))).toEqual(["S: pattern added or changed"]);
    // Captures in an alternative before the old body renumber its backreferences (GPT review).
    expect(reasons(p("^(a)\\1$"), p("^(?:(b)|(a)\\1$)"))).toEqual(["S: pattern added or changed"]);
    expect(reasons(p("^(?<x>a)\\k<x>$"), p("^(?:(?<x>a)\\k<x>$|b)"))).toEqual([
      "S: pattern added or changed",
    ]);
    // An escaped backslash before a digit is no backreference.
    expect(reasons(p("^\\\\1"), p("^(?:\\\\1|b)"))).toEqual([]);
    expect(
      reasons({ S: { type: "string", minLength: 1 } }, { S: { type: "string", minLength: 2 } }),
    ).toEqual(["S: minLength raised"]);
    expect(reasons({ S: { type: "string" } }, { S: { const: "x" } })).toEqual([
      "S: const added or changed",
    ]);
    expect(
      reasons({ O: obj({}) }, { O: { ...(obj({}) as object), additionalProperties: false } }),
    ).toEqual(["O: unknown fields no longer accepted"]);
  });

  it("rejects removed enum values and newly required fields", () => {
    expect(
      reasons({ E: { type: "string", enum: ["x", "y"] } }, { E: { type: "string", enum: ["x"] } }),
    ).toEqual(['E: enum value "y" removed']);
    expect(
      reasons(base, { T: obj({ a: { type: "string" }, b: { type: "number" } }, ["a", "b"]) }),
    ).toEqual(["T.b: field became required"]);
  });

  it("follows references and checks alternatives", () => {
    const before = { A: { type: "string" }, W: obj({ v: { $ref: "#/$defs/A" } }) };
    expect(
      reasons(before, { A: { type: "integer" }, W: obj({ v: { $ref: "#/$defs/A" } }) }),
    ).toEqual(["A: type string no longer accepted"]);
    expect(
      reasons(before, {
        A: { type: "string" },
        B: { type: "number" },
        W: obj({ v: { $ref: "#/$defs/B" } }),
      }),
    ).toEqual(["W.v: type string no longer accepted"]);
    const union = { U: { anyOf: [{ type: "string" }, { type: "number" }] } };
    expect(
      reasons(union, { U: { anyOf: [{ type: "string" }, { type: "number" }, { type: "null" }] } }),
    ).toEqual([]);
    expect(reasons(union, { U: { anyOf: [{ type: "string" }] } })).toEqual([
      "U.anyOf[1]: no alternative accepts what the old schema accepted",
    ]);
  });

  it("fails closed on keywords it doesn't model", () => {
    expect(
      reasons({ X: { type: "string" } }, { X: { type: "string", contentMediaType: "text/x" } }),
    ).toEqual(['X: keyword "contentMediaType" changed, and the checker can\'t prove it additive']);
  });

  it("compares constraints beside a reference (review finding 4)", () => {
    const defs = { S: { type: "string" } };
    expect(
      reasons(
        { ...defs, W: obj({ v: { $ref: "#/$defs/S" } }) },
        { ...defs, W: obj({ v: { $ref: "#/$defs/S", maxLength: 1 } }) },
      ),
    ).toEqual(["W.v: maxLength lowered"]);
    expect(
      reasons(
        { ...defs, W: obj({ v: { $ref: "#/$defs/S", maxLength: 1 } }) },
        { ...defs, W: obj({ v: { $ref: "#/$defs/S" } }) },
      ),
    ).toEqual([]);
  });

  it("compares constraints beside a union (review finding 4)", () => {
    const union = { anyOf: [{ type: "string" }, { type: "number" }] };
    expect(reasons({ U: union }, { U: { ...union, type: "string" } })).toEqual([
      "U.anyOf[1]: type number no longer accepted",
    ]);
  });

  it("checks tuple positions the old schema left to items (review finding 5)", () => {
    const before = { A: { type: "array", items: { type: "string" }, minItems: 1 } };
    const after = {
      A: { type: "array", prefixItems: [{ type: "number" }], items: { type: "string" } },
    };
    expect(reasons(before, after)).toEqual(["A[0]: type string no longer accepted"]);
    const closed = { A: { type: "array", prefixItems: [{ type: "string" }], items: false } };
    expect(reasons({ A: { type: "array", prefixItems: [{ type: "string" }] } }, closed)).toEqual([
      "A[]: now accepts nothing",
    ]);
  });

  it("fails closed on a changed oneOf (review finding 6)", () => {
    const before = { O: { oneOf: [{ type: "string" }, { type: "number" }] } };
    expect(reasons(before, before)).toEqual([]);
    expect(
      reasons(before, {
        O: { oneOf: [{ type: "string" }, { type: "number" }, { type: "integer" }] },
      })[0],
    ).toContain("oneOf changed");
    expect(
      reasons({ O: { anyOf: [{ type: "string" }] } }, { O: { oneOf: [{ type: "string" }] } })[0],
    ).toContain("oneOf changed");
  });

  it("terminates on recursive definitions", () => {
    const tree = (name: string) => obj({ child: { $ref: `#/$defs/${name}` } });
    expect(
      reasons(
        { A: tree("A"), W: obj({ t: { $ref: "#/$defs/A" } }) },
        { A: tree("A"), B: tree("B"), W: obj({ t: { $ref: "#/$defs/B" } }) },
      ),
    ).toEqual([]);
  });
});

describe("bundle evolution (review findings 2 and 3)", () => {
  const v1 = bundle({ T: obj({ a: { type: "string" } }, ["a"]) }, "2026-10-10");
  const v2 = bundle({ T: obj({ b: { type: "string" } }, ["b"]) }, "2026-11-01");
  const map = (entries: Record<string, Bundle>) => new Map(Object.entries(entries));

  it("accepts new methods and rejects removed or changed ones (D143)", () => {
    const withMethods = (methods: Record<string, Record<string, unknown>>): Bundle => ({
      ...bundle({ T: { type: "string" } }),
      "x-mostra-methods": methods,
    });
    const publish = {
      direction: "client-to-instance",
      mutating: true,
      params: { $ref: "#/$defs/T" },
      result: {},
    };
    const problems = (
      before: Record<string, Record<string, unknown>>,
      after: Record<string, Record<string, unknown>>,
    ): string[] =>
      compareBundles(withMethods(before), withMethods(after)).map(
        (item) => `${item.path}: ${item.reason}`,
      );
    expect(problems({ a: publish }, { a: publish, b: publish })).toEqual([]);
    expect(problems({ a: publish }, {})).toEqual(["x-mostra-methods.a: method removed"]);
    expect(problems({ a: publish }, { a: { ...publish, mutating: false } })).toEqual([
      "x-mostra-methods.a.mutating: mutating changed",
    ]);
    expect(problems({ a: publish }, { a: { ...publish, result: { $ref: "#/$defs/U" } } })).toEqual([
      "x-mostra-methods.a.result: result changed",
    ]);
  });

  it("rejects a removed or renamed bundle while its revision is supported", () => {
    expect(compareSnapshots(map({ protocol: v1 }), map({}), "2026-10-20")[0]).toContain(
      'bundle "protocol" was removed or renamed',
    );
    expect(compareSnapshots(map({ protocol: v1 }), map({ wire: v1 }), "2026-10-20")[0]).toContain(
      "has no newer revision",
    );
  });

  it("rejects a breaking change that bumps the revision but drops the old one", () => {
    const problems = compareSnapshots(map({ protocol: v1 }), map({ protocol: v2 }), "2026-11-02");
    expect(problems[0]).toContain("keep the previous revision published as its own bundle");
  });

  it("accepts a breaking change under a new revision that keeps the old bundle", () => {
    expect(
      compareSnapshots(
        map({ protocol: v1 }),
        map({ protocol: v2, "protocol-2026-10-10": v1 }),
        "2026-11-02",
      ),
    ).toEqual([]);
  });

  it("rejects a breaking change without a new revision, even with a copy kept", () => {
    const broken = bundle({ T: obj({ b: { type: "string" } }, ["b"]) }, "2026-10-10");
    expect(
      compareSnapshots(map({ protocol: v1 }), map({ protocol: broken, copy: v1 }), "2026-11-02")[0],
    ).toContain("within a revision, schemas change only additively");
  });

  it("lets a superseded bundle go 12 months after its successor", () => {
    const base = map({ protocol: v2, "protocol-2026-10-10": v1 });
    expect(compareSnapshots(base, map({ protocol: v2 }), "2027-10-31")[0]).toContain(
      "supported until 2027-11-01",
    );
    expect(compareSnapshots(base, map({ protocol: v2 }), "2027-11-01")).toEqual([]);
  });
});

describe("commit messages", () => {
  const commit = (message: string, authorEmail = "a@example.test") => ({
    id: "c",
    authorName: "A",
    authorEmail,
    message,
  });
  const signed = "\n\nSigned-off-by: A <a@example.test>";

  it("accepts Conventional Commits with a matching sign-off", () => {
    for (const subject of [
      "feat(protocol): add IDs",
      "fix: x",
      "docs(design,progress): y",
      "feat!: z",
      "ci(deps): pin",
    ]) {
      expect(checkMessage(commit(subject + signed))).toEqual([]);
    }
  });

  it("rejects other subjects, missing or mismatched sign-offs and a missing blank line", () => {
    expect(checkMessage(commit(`Add stuff${signed}`))[0]).toContain("is not a Conventional Commit");
    expect(checkMessage(commit("feat: x"))).toEqual([
      "missing the DCO sign-off: commit with `git commit -s` (Signed-off-by: Name <email>)",
    ]);
    expect(checkMessage(commit(`feat: x${signed}`, "b@example.test"))).toEqual([
      "no Signed-off-by trailer matches the author <b@example.test>",
    ]);
    expect(checkMessage(commit(`feat: x\nbody${signed}`))).toContain(
      "the second line must be blank",
    );
    expect(checkMessage(commit(`feat: ${"x".repeat(120)}${signed}`))[0]).toContain("at most 100");
  });

  it("records an exception only by a full commit ID, with why", () => {
    for (const [id, why] of RECORDED_EXCEPTIONS) {
      expect(id).toMatch(/^[0-9a-f]{40}$/);
      expect(why.length).toBeGreaterThan(20);
    }
  });

  it("checks merge commits for a sign-off and accepts Git's merge subjects (review finding 12)", () => {
    expect(checkMessage(commit(`Merge branch 'main' into wp/02-x${signed}`))).toEqual([]);
    expect(checkMessage(commit("Merge branch 'main' into wp/02-x"))).toEqual([
      "missing the DCO sign-off: commit with `git commit -s` (Signed-off-by: Name <email>)",
    ]);
  });
});

describe("browser specs' page loads (#132)", () => {
  it("refuses a bare page.goto of a page, and lets gotoShell and about:blank through", () => {
    const spec = [
      "await gotoShell(page, link.url);",
      'await page.goto("about:blank");',
      "await page.goto(served.url);",
      '  await page.goto(`${host}/a`, { waitUntil: "load" });',
    ].join("\n");
    const problems = e2eLoadProblems("tests/e2e/specs/x.spec.ts", spec);
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain("tests/e2e/specs/x.spec.ts:3:");
    expect(problems[1]).toContain("tests/e2e/specs/x.spec.ts:4:");
    expect(problems[0]).toContain("gotoShell");
  });
});

describe("conflict markers (WP-20's review, finding 5)", () => {
  it("finds a merge's markers, and leaves a Markdown rule and a binary file alone", () => {
    const text = "# Title\n=======\n| M1 |\n||||||| ef882eb7\n<<<<<<< ours\n>>>>>>> theirs\n";
    const problems = conflictMarkerProblems("docs/x.md", text);
    expect(problems).toEqual([
      "docs/x.md:4: a merge's conflict marker is left in the file.",
      "docs/x.md:5: a merge's conflict marker is left in the file.",
      "docs/x.md:6: a merge's conflict marker is left in the file.",
    ]);
    expect(conflictMarkerProblems("a.png", "\u0000<<<<<<< x\n")).toEqual([]);
  });
});

describe("action pinning", () => {
  const sha = "0123456789abcdef0123456789abcdef01234567";
  const workflow = (step: string) =>
    `name: x\non: push\npermissions:\n  contents: read\njobs:\n  a:\n    steps:\n      - uses: ${step}\n`;

  it("accepts SHA pins with a version comment, local actions and digest-pinned images", () => {
    expect(
      workflowProblems(".github/workflows/a.yml", workflow(`actions/checkout@${sha} # v4.2.2`)),
    ).toEqual([]);
    expect(
      workflowProblems(".github/workflows/a.yml", workflow("./.github/actions/setup")),
    ).toEqual([]);
    expect(
      workflowProblems(
        ".github/workflows/a.yml",
        workflow(`docker://alpine@sha256:${"a".repeat(64)}`),
      ),
    ).toEqual([]);
  });

  it("rejects tags, branches, missing comments and workflows without permissions", () => {
    expect(
      workflowProblems(".github/workflows/a.yml", workflow("actions/checkout@v4"))[0],
    ).toContain("full commit SHA");
    expect(
      workflowProblems(".github/workflows/a.yml", workflow("actions/checkout@main"))[0],
    ).toContain("full commit SHA");
    expect(
      workflowProblems(".github/workflows/a.yml", workflow(`actions/checkout@${sha}`))[0],
    ).toContain("version comment");
    expect(
      workflowProblems(".github/workflows/a.yml", "name: x\non: push\njobs: {}\n")[0],
    ).toContain("top-level permissions");
  });
});

describe("Markdown links", () => {
  it("reports relative links whose target is missing and ignores code, URLs and anchors", () => {
    const text =
      "[ok](b.md) [bad](missing.md#x) [web](https://x.test) [anchor](#top) `[code](nope.md)`";
    expect(brokenLinks("docs/a.md", text, (path) => path === "docs/b.md")).toEqual([
      "docs/a.md: link to missing.md#x does not resolve",
    ]);
  });
});

describe("the release group (RT-01, EN-05)", () => {
  const pkg = (name: string, isPrivate = false) => ({
    name,
    dir: `packages/${name}`,
    private: isPrivate,
    scripts: {},
    dependencies: [],
    manifest: {},
  });
  const packages = [
    pkg("@mostra/cli"),
    pkg("@mostra/runtime"),
    pkg("create-mostra"),
    pkg("@mostra/contract-exporter"),
    pkg("@mostra/warm", true),
  ];
  const privatePackages = { version: false, tag: false };

  it("accepts one fixed group of every published package but the contracts", () => {
    const fixed = [["@mostra/cli", "@mostra/runtime", "create-mostra"]];
    expect(releaseGroupProblems({ fixed, privatePackages }, packages)).toEqual([]);
  });

  it("refuses a missing package, a stray one, a second group and versioned private packages", () => {
    expect(
      releaseGroupProblems(
        { fixed: [["@mostra/cli", "create-mostra"]], privatePackages },
        packages,
      ),
    ).toEqual([expect.stringContaining("lacks @mostra/runtime")]);
    expect(
      releaseGroupProblems(
        {
          fixed: [["@mostra/cli", "@mostra/runtime", "create-mostra", "@mostra/contract-exporter"]],
          privatePackages,
        },
        packages,
      ),
    ).toEqual([expect.stringContaining("names @mostra/contract-exporter")]);
    expect(
      releaseGroupProblems(
        { fixed: [["@mostra/cli", "@mostra/runtime"], ["create-mostra"]], privatePackages },
        packages,
      ),
    ).toEqual([expect.stringContaining("exactly one fixed group")]);
    expect(
      releaseGroupProblems(
        { fixed: [["@mostra/cli", "@mostra/runtime", "create-mostra"]] },
        packages,
      ),
    ).toEqual([expect.stringContaining("privatePackages")]);
  });
});

describe("API reports across API Extractor's versions (MT-10)", () => {
  it("reads a report without the note 7.59 wrote and 7.60 doesn't, and nothing else", () => {
    const before =
      "export const A = 1;\n\n// (No @packageDocumentation comment for this package)\n\n```\n";
    const after = "export const A = 1;\n\n```\n";
    expect(reportedApi(before)).toBe(reportedApi(after));
    expect(reportedApi(after.replace("A = 1", "A = 2"))).not.toBe(reportedApi(before));
    expect(reportedApi(undefined)).toBeUndefined();
  });
});

describe("the ee/ packing check (D118, EN-09)", () => {
  const root = "/repo";
  const dir = "/repo/packages/sdk";
  const maps: Record<string, string> = {
    "dist/index.js.map": JSON.stringify({ sources: ["../src/index.ts"] }),
    "dist/leaky.js.map": JSON.stringify({ sources: ["../../../ee/sso/src/index.ts"] }),
    "dist/rooted.js.map": JSON.stringify({ sourceRoot: "../../..", sources: ["ee/audit/log.ts"] }),
    "dist/broken.js.map": "{",
  };
  const leaks = (files: string[]) => eeLeaks(dir, files, (path) => maps[path], root);

  it("passes a package built from its own sources", () => {
    expect(leaks(["dist/index.js", "dist/index.js.map", "README.md"])).toEqual([]);
    // A file merely named like ee isn't under ee/.
    expect(leaks(["dist/free.js", "dist/ee.js", "docs/fee/x.md"])).toEqual([]);
  });

  it("refuses an ee/ file in the tarball and a bundle built from ee/ sources", () => {
    expect(leaks(["ee/sso/index.js"])).toEqual([expect.stringContaining("packs ee/sso/index.js")]);
    expect(leaks(["dist/ee/sso.js"])).toEqual([expect.stringContaining("packs dist/ee/sso.js")]);
    expect(leaks(["dist/leaky.js.map"])).toEqual([
      expect.stringContaining("built from ee/sso/src/index.ts"),
    ]);
    expect(leaks(["dist/rooted.js.map"])).toEqual([
      expect.stringContaining("built from ee/audit/log.ts"),
    ]);
    expect(leaks(["dist/broken.js.map"])).toEqual([expect.stringContaining("isn't JSON")]);
  });
});

describe("the release's publish job runs built-ins only (EN-05)", () => {
  it("accepts node: imports and refuses anything installed, however it is imported", () => {
    const ok =
      'import { spawnSync } from "node:child_process";\nconst fs = await import("node:fs");\n';
    expect(privilegedImportProblems(ok, "a.ts")).toEqual([]);
    const seeded = [
      'import semver from "semver";',
      'import { x } from "@mostra/protocol";',
      'export { y } from "./helpers.ts";',
      'import "tar";',
      'const z = await import("undici");',
    ].join("\n");
    expect(privilegedImportProblems(seeded, "a.ts")).toEqual([
      expect.stringContaining('"semver"'),
      expect.stringContaining('"@mostra/protocol"'),
      expect.stringContaining('"./helpers.ts"'),
      expect.stringContaining('"tar"'),
      expect.stringContaining('"undici"'),
    ]);
  });
});

describe("the release's privileged jobs follow local imports (WP-14's Opus review)", () => {
  it("allows a local module that imports built-ins only, and refuses one that imports a package", () => {
    const files: Record<string, string> = {
      "tools/lib/rules.ts": 'export const X = 1;\nimport { join } from "node:path";\n',
      "tools/lib/bad.ts": 'import semver from "semver";\n',
      "tools/lib/loop.ts": 'import "./loop.ts";\n',
    };
    const resolve = (specifier: string, from: string) => {
      const file = join(dirname(from), specifier).split("\\").join("/");
      return files[file] === undefined ? undefined : { source: files[file] as string, file };
    };
    expect(
      privilegedImportProblems('import { X } from "../lib/rules.ts";\n', "tools/x/a.ts", resolve),
    ).toEqual([]);
    expect(privilegedImportProblems('import "../lib/loop.ts";\n', "tools/x/a.ts", resolve)).toEqual(
      [],
    );
    expect(
      privilegedImportProblems('import { y } from "../lib/bad.ts";\n', "tools/x/a.ts", resolve),
    ).toEqual([expect.stringMatching(/tools\/lib\/bad\.ts imports "semver"/)]);
    expect(
      privilegedImportProblems('import "../lib/missing.ts";\n', "tools/x/a.ts", resolve),
    ).toEqual([expect.stringContaining('"../lib/missing.ts"')]);
  });

  it("holds publish.ts, the plugin job's script, to it", () => {
    const run = runSync("node", ["tools/repo-lint/cli.ts"]);
    expect(run.stdout + run.stderr).toContain("a publish job on built-ins");
    expect(run.code).toBe(0);
  });
});

describe("the plan's owners of a changed file", () => {
  it("lets a change to the Windows helper affect the runtime, which runs it (GPT review of WP-W1)", () => {
    const packages = listPackages();
    expect(directOwners(packages, "crates/mostra-win/src/win/pipe.rs")).toEqual([
      "@mostra/runtime",
    ]);
    expect(directOwners(packages, "packages/runtime/src/platform/control.ts")).toEqual([
      "@mostra/runtime",
    ]);
    expect(directOwners(packages, "crates/mostra-winning/x.rs")).toEqual([]);
  });

  it("lets a change to the reference or the Skill affect the CLI, whose build ships them (WP-14)", () => {
    const packages = listPackages();
    expect(directOwners(packages, "skills/mostra/references/answers.md")).toEqual([
      "@mostra/cli",
      "@mostra/runtime",
    ]);
    expect(directOwners(packages, "skills/mostra/SKILL.md")).toEqual(["@mostra/cli"]);
    expect(directOwners(packages, "docs/reference/errors/MOSTRA_DEP_MISSING.md")).toEqual([
      "@mostra/cli",
    ]);
    expect(directOwners(packages, "skills/mostra/assets/examples/inbox/index.tsx")).toEqual([
      "@mostra/cli",
      "@mostra/runtime",
    ]);
    expect(directOwners(packages, "skills/mostra-other/SKILL.md")).toEqual([]);
    // The Skill's checks read the author API, so a change to it runs them (WP-14's GPT review).
    expect(directOwners(packages, "packages/react/etc/react.api.md")).toEqual([
      "@mostra/react",
      "@mostra/cli",
    ]);
    expect(directOwners(packages, "packages/server/etc/server.api.md")).toEqual([
      "@mostra/server",
      "@mostra/cli",
    ]);
    expect(directOwners(packages, "packages/react/src/form.ts")).toEqual([
      "@mostra/react",
      "@mostra/cli",
    ]);
    expect(directOwners(packages, "packages/react/src/store.ts")).toEqual(["@mostra/react"]);
  });

  it("lets a change to the dossier's generators affect only the tools, which every package lists (#102)", () => {
    const packages = listPackages();
    expect(affectedPackages(packages, ["tools/design/wp_specs.py"])).toEqual(["@mostra/tools"]);
    expect(
      affectedPackages(packages, ["tools/design/evidence_matrix.py", "docs/design/README.md"]),
    ).toEqual(["@mostra/tools"]);
    // The rest of the tools still reaches every package that lists them.
    const tools = affectedPackages(packages, ["tools/plugins/build.ts"]);
    expect(tools).toContain("@mostra/runtime");
    expect(tools).toContain("@mostra/cli");
    expect(affectedPackages(packages, ["tools/designs/x.py"])).toContain("@mostra/runtime");
    // A generator change beside a package's change keeps that package's dependents.
    expect(
      affectedPackages(packages, ["tools/design/wp_specs.py", "packages/protocol/src/ids.ts"]),
    ).toEqual(expect.arrayContaining(["@mostra/protocol", "@mostra/runtime", "@mostra/tools"]));
  });
});

describe("Node.js lines (#92)", () => {
  const cli = { name: "@mostra/cli", dir: "packages/cli", node: ">=22.19" };
  const dep = (node?: string) => ({
    name: "dep",
    version: "1.0.0",
    via: "@mostra/cli>dep",
    ...(node === undefined ? {} : { node }),
  });

  it("refuses a package that brings one admitting fewer Node.js versions than it does", () => {
    const [problem, ...rest] = engineProblems(cli, [dep(">=24")]);
    expect(rest).toEqual([]);
    expect(problem).toContain('@mostra/cli declares node ">=22.19" but brings dep@1.0.0');
    expect(problem).toContain("npm on Node.js 22.19.0 warns EBADENGINE");
    // A range with gaps the package's range covers (Vitest's) is refused too.
    expect(engineProblems(cli, [dep("^22.12.0 || ^24.0.0 || >=26.0.0")])).toHaveLength(1);
    expect(engineProblems(cli, [dep(">=22.20")])).toHaveLength(1);
  });

  it("accepts packages admitting as much or more, and packages that name no line", () => {
    expect(
      engineProblems(cli, [
        dep(">=22.19.0"),
        dep(">=18"),
        dep(">=16 || 14 >=14.17"),
        dep(),
        dep("*"),
      ]),
    ).toEqual([]);
  });

  it("refuses a published package that names no line, or a range that isn't one", () => {
    expect(engineProblems({ ...cli, node: undefined }, [])[0]).toContain('declares no "engines"');
    expect(engineProblems({ ...cli, node: "twenty-two" }, [])[0]).toContain("isn't a semver range");
    expect(engineProblems(cli, [dep("twenty-four")])).toHaveLength(1);
  });

  it("reads the dependencies the workspace's overrides remove, and only those (MT-10)", () => {
    const removed = removedDependencies(
      [
        "overrides:",
        "  lodash-es@4.17.21: 4.18.1",
        "  dompurify@<3.5.0: ^3.5.0",
        "  '@excalidraw/excalidraw>sass': '-'",
        "  'a@^1.2.0>b': '-'",
        "  'c>d': 1.0.0",
        "  e: '-'",
      ].join("\n"),
    );
    expect([...removed]).toEqual(["@excalidraw/excalidraw>sass", "a>b"]);
    expect(removedDependencies("packages:\n  - packages/*\n").size).toBe(0);
  });
});
