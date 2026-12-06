/**
 * The public-surface gate for one package (REPO_STANDARDS §6 `api`, EN-04):
 *
 * 1. API Extractor writes (locally) or compares (CI) the committed report `etc/<name>.api.md` and
 *    fails on any warning, including undocumented public exports.
 * 2. A report that differs from the base needs a changeset naming the package.
 * 3. publint and are-the-types-wrong check the packed tarball.
 * 4. The packing check: nothing packed comes from `ee/` (D118, EN-09; `pack.ts`).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { changedFiles } from "../check/plan.ts";
import { fromRoot, mergeBase, readAtRevision, runSync } from "../lib/repo.ts";
import type { WorkspacePackage } from "../lib/workspace.ts";
import { packCheck } from "./pack.ts";

/** The committed API report's path, relative to the repository root. */
export function reportPath(pkg: WorkspacePackage): string {
  const unscoped = pkg.name.replace(/^@[^/]+\//, "");
  return `${pkg.dir}/etc/${unscoped}.api.md`;
}

/**
 * Every committed API report of a package: the main entry's, and one per subpath the package
 * lists in `"mostra-tools": { "apiReports": [...] }` (`./operator` gives
 * `etc/<name>-operator.api.md`). The key isn't `"mostra"`, which a package's manifest keeps for
 * a plugin's manifest (D30).
 */
export function reportPaths(pkg: WorkspacePackage, root: string = fromRoot()): string[] {
  const unscoped = pkg.name.replace(/^@[^/]+\//, "");
  const manifest = JSON.parse(readFileSync(join(root, pkg.dir, "package.json"), "utf8")) as {
    "mostra-tools"?: { apiReports?: string[] };
  };
  return [
    reportPath(pkg),
    ...(manifest["mostra-tools"]?.apiReports ?? []).map(
      (subpath) => `${pkg.dir}/etc/${unscoped}-${subpath.replace(/^\.\//, "")}.api.md`,
    ),
  ];
}

/** Whether a changeset added or edited since `base` releases `packageName`. */
export function hasChangeset(packageName: string, files: readonly string[], root: string): boolean {
  for (const file of files) {
    if (!/^\.changeset\/[^/]+\.md$/.test(file) || file.endsWith("README.md")) continue;
    const path = join(root, file);
    if (!existsSync(path)) continue;
    const frontmatter = /^---\n([\s\S]*?)\n---/.exec(readFileSync(path, "utf8"))?.[1] ?? "";
    for (const line of frontmatter.split("\n")) {
      const key = /^\s*["']?([^"':]+)["']?\s*:/.exec(line)?.[1];
      if (key === packageName) return true;
    }
  }
  return false;
}

/**
 * A report as an API, without what API Extractor writes about the report itself: up to 7.59 it
 * closed every report of a package with no `@packageDocumentation` comment with a note saying so,
 * and from 7.60 it doesn't (MT-10). A report whose only difference is that note describes the same
 * API, so it needs no changeset; the rule doesn't move a contract's own version for it (D172 item 1).
 */
export function reportedApi(report: string | undefined): string | undefined {
  return report?.replace(
    /\n\/\/ \(No @packageDocumentation comment for this package\)\n\n?/g,
    "\n",
  );
}

/**
 * The changeset rule: when the API report differs from the base, some changeset since the base
 * must name the package. Returns a problem, or `undefined` when the rule holds.
 */
export function changesetProblem(
  pkg: WorkspacePackage,
  base: string | undefined,
  root: string = fromRoot(),
): string | undefined {
  if (base === undefined) return undefined;
  const path = reportPaths(pkg, root).find((candidate) => {
    const current = existsSync(join(root, candidate))
      ? readFileSync(join(root, candidate), "utf8")
      : undefined;
    return reportedApi(current) !== reportedApi(readAtRevision(base, candidate));
  });
  if (path === undefined) return undefined;
  if (hasChangeset(pkg.name, changedFiles(base), root)) return undefined;
  return `${path} changed since ${base.slice(0, 10)} without a changeset for ${pkg.name}. Run \`pnpm changeset\` and describe the change.`;
}

/** Runs the whole gate for `pkg` and returns the problems found. */
export function apiGate(pkg: WorkspacePackage): string[] {
  const problems: string[] = [];
  const dir = fromRoot(pkg.dir);
  const ci = process.env["CI"] === "true" || process.env["GITHUB_ACTIONS"] === "true";

  const extractor = runSync("node", [
    fromRoot("tools/ts6/api-report.mjs"),
    dir,
    ci ? "ci" : "local",
  ]);
  process.stdout.write(extractor.stdout);
  process.stderr.write(extractor.stderr);
  if (extractor.code !== 0) problems.push(`API Extractor failed for ${pkg.name} (see above).`);

  const changeset = changesetProblem(pkg, mergeBase());
  if (changeset) problems.push(changeset);

  const publint = runSync(
    fromRoot("tools/node_modules/.bin/publint"),
    ["--strict", "--pack", "pnpm"],
    {
      cwd: dir,
    },
  );
  if (publint.code !== 0) problems.push(`publint: ${(publint.stdout + publint.stderr).trim()}`);
  else console.log("✓ publint");

  const attw = runSync(
    fromRoot("tools/node_modules/.bin/attw"),
    ["--pack", ".", "--profile", "esm-only", "--format", "table-flipped", "--no-emoji"],
    { cwd: dir },
  );
  if (attw.code !== 0) problems.push(`are-the-types-wrong: ${(attw.stdout + attw.stderr).trim()}`);
  else console.log("✓ are-the-types-wrong");

  const leaks = packCheck(dir);
  if (leaks.length > 0) problems.push(...leaks.map((leak) => `${pkg.name} ${leak}`));
  else console.log("✓ nothing of ee/ packed");

  for (const file of readdirSync(dir)) if (file.endsWith(".tgz")) runSync("rm", [join(dir, file)]);
  return problems;
}
