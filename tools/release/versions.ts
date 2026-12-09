/**
 * One version for the release group and its crates (D142 item 7, D143), and the version a pull
 * request's release rehearsal uses.
 *
 *   node tools/release/versions.ts next       the version the pending changesets make
 *   node tools/release/versions.ts plan       `rehearse=` and `version=` lines: what a rehearsal builds
 *   node tools/release/versions.ts rehearse [--version <v>]
 *                                             sets that version (default `next`) in the working
 *                                             tree (CI only)
 *   node tools/release/versions.ts sync       sets the publishable crates to the group's version, and
 *                                             writes each extension contract's own version into its
 *                                             `src/version.ts` and `@mostra/protocol`'s table
 *   node tools/release/versions.ts check      fails when a crate's version isn't the group's, or a
 *                                             contract's version isn't where its code says it
 *
 * A pull request (or `main` before its version pull request) carries changesets for a version
 * npm doesn't have yet, while its package.json files still name the last release, which npm
 * refuses to publish over even in a dry run. So the rehearsal packs, builds and dry-runs the next
 * version: `rehearse` writes it into the runner's checkout, never into a commit. A pull request
 * with no changeset whose version npm already has (it changes a package's tests, say) rehearses
 * the next patch, the least a release of it could be (#69). `sync` runs
 * after `pnpm changeset version` in the version pull request (docs/agents/release.md), since
 * Changesets knows nothing of Cargo. Node.js built-ins only: the release jobs run it.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { walkTree } from "../lib/files.ts";
import { RELEASE_VERSION_PATTERN } from "../lib/release-version.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** A semver bump. */
type Bump = "major" | "minor" | "patch";

const RANK: Readonly<Record<Bump, number>> = { patch: 0, minor: 1, major: 2 };

/** The fixed release group (`.changeset/config.json`). */
export function group(root: string = ROOT): string[] {
  const config = JSON.parse(readFileSync(join(root, ".changeset", "config.json"), "utf8")) as {
    fixed: string[][];
  };
  return config.fixed[0] ?? [];
}

/** The folders that hold the workspace's published packages: the packages and the plugins. */
const PACKAGE_FOLDERS = ["packages", "plugins"] as const;

/** Each workspace package's manifest path, by name, wherever it lives. */
function manifests(root: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const folder of PACKAGE_FOLDERS) {
    if (!existsSync(join(root, folder))) continue;
    for (const dir of readdirSync(join(root, folder))) {
      const path = join(root, folder, dir, "package.json");
      try {
        const name = (JSON.parse(readFileSync(path, "utf8")) as { name: string }).name;
        out.set(name, path);
      } catch {
        // not a package
      }
    }
  }
  return out;
}

/** The group's current version: the SDK's (one version for the whole group). */
export function current(root: string = ROOT): string {
  const path = manifests(root).get("@mostra/sdk");
  if (path === undefined) throw new Error("no @mostra/sdk in packages/");
  return (JSON.parse(readFileSync(path, "utf8")) as { version: string }).version;
}

/** The highest bump the pending changesets ask of the group's packages, if any. */
export function pendingBump(
  root: string = ROOT,
  members: ReadonlySet<string> = new Set(group(root)),
): Bump | undefined {
  let highest: Bump | undefined;
  const dir = join(root, ".changeset");
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".md") || name === "README.md") continue;
    const text = readFileSync(join(dir, name), "utf8");
    const front = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? "";
    for (const line of front.split("\n")) {
      const match = /^\s*["']?([^"':]+)["']?\s*:\s*(major|minor|patch)\s*$/.exec(line);
      if (!match?.[1] || !members.has(match[1])) continue;
      const bump = match[2] as Bump;
      if (highest === undefined || RANK[bump] > RANK[highest]) highest = bump;
    }
  }
  return highest;
}

/** `version` bumped by `bump`, as Changesets bumps it. */
export function bumped(version: string, bump: Bump): string {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) throw new Error(`${version} isn't a release version`);
  const [major, minor, patch] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (bump === "major") return `${major + 1}.0.0`;
  if (bump === "minor") return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

/** The version the pending changesets make, or the current one without any. */
export function next(root: string = ROOT): string {
  const bump = pendingBump(root);
  return bump === undefined ? current(root) : bumped(current(root), bump);
}

/** What a release rehearsal builds: the version, and whether it differs from the tree's. */
export interface Rehearsal {
  readonly rehearse: boolean;
  readonly version: string;
}

/**
 * The version a rehearsal builds: the pending changesets' version; else, when npm already has the
 * tree's version (so even a dry run over it is refused), the next patch (#69); else the tree's own
 * (a version pull request, before its merge publishes it).
 */
export function rehearsal(published: (version: string) => boolean, root: string = ROOT): Rehearsal {
  const bump = pendingBump(root);
  if (bump !== undefined) return { rehearse: true, version: bumped(current(root), bump) };
  const version = current(root);
  return published(version)
    ? { rehearse: true, version: bumped(version, "patch") }
    : { rehearse: false, version };
}

/**
 * Whether npm has `@mostra/sdk` at `version`. A package or version npm doesn't know is false; any
 * other failure (the registry unreachable) throws, so a plan never guesses.
 */
export function onNpm(version: string): boolean {
  const result = spawnSync("npm", ["view", `@mostra/sdk@${version}`, "version", "--json"], {
    encoding: "utf8",
  });
  if (result.status === 0) {
    const text = result.stdout.trim();
    return text !== "" && JSON.parse(text) === version;
  }
  if (/E404|404 Not Found/.test(`${result.stdout}${result.stderr}`)) return false;
  throw new Error(`npm view @mostra/sdk@${version} failed: ${result.stderr.trim()}`);
}

/** The crates that publish (`publish` not `false`), and the ones that are reserved. */
export function crates(root: string = ROOT): { name: string; path: string; publish: boolean }[] {
  const out: { name: string; path: string; publish: boolean }[] = [];
  for (const dir of readdirSync(join(root, "crates"))) {
    const path = join(root, "crates", dir, "Cargo.toml");
    let text: string;
    try {
      text = readFileSync(path, "utf8");
    } catch {
      continue;
    }
    const name = /^name\s*=\s*"([^"]+)"/m.exec(text)?.[1];
    if (!name) continue;
    out.push({ name, path, publish: !/^publish\s*=\s*false/m.test(text) });
  }
  return out;
}

/** The crates that follow the group's version: the host crate, published or not yet. */
const VERSIONED_CRATES = new Set(["mostra-host"]);

function setCrateVersion(root: string, name: string, path: string, version: string): void {
  const text = readFileSync(path, "utf8");
  writeFileSync(path, text.replace(/^version\s*=\s*"[^"]*"/m, `version = "${version}"`));
  const lock = join(root, "Cargo.lock");
  const locked = readFileSync(lock, "utf8");
  writeFileSync(
    lock,
    locked.replace(
      new RegExp(`(\\[\\[package\\]\\]\\nname = "${name}"\\nversion = )"[^"]*"`),
      `$1"${version}"`,
    ),
  );
}

/**
 * The extension contracts (D30, D172): `@mostra/contract-*`, each versioned on its own, outside the
 * fixed group, with the version its pending changesets make.
 */
export function contracts(
  root: string = ROOT,
): { name: string; path: string; version: string; next: string; contract: string }[] {
  const out: { name: string; path: string; version: string; next: string; contract: string }[] = [];
  for (const [name, path] of manifests(root)) {
    if (!name.startsWith("@mostra/contract-")) continue;
    const version = (JSON.parse(readFileSync(path, "utf8")) as { version: string }).version;
    const bump = pendingBump(root, new Set([name]));
    out.push({
      name,
      path,
      version,
      next: bump === undefined ? version : bumped(version, bump),
      contract: name.slice("@mostra/contract-".length),
    });
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** Where a contract's version must also be: its `VERSION`, and the protocol's table. */
const CONTRACT_VERSION_FILE = "src/version.ts";
const PROTOCOL_CONTRACTS = join(
  "packages",
  "protocol",
  "src",
  "plugin",
  "contract-versions.generated.ts",
);

/** The text of `@mostra/protocol`'s table of the contract versions this release implements. */
export function contractTable(versions: readonly { contract: string; version: string }[]): string {
  const entries = [...versions]
    .sort((a, b) => (a.contract < b.contract ? -1 : 1))
    .map(
      ({ contract, version }) =>
        `  ${/^[a-z]+$/.test(contract) ? contract : JSON.stringify(contract)}: ${JSON.stringify(version)},`,
    );
  return `/**
 * Written by \`node tools/release/versions.ts sync\` from each \`@mostra/contract-*\` package's
 * version. Don't edit: the release's version step keeps it equal to the packages.
 */
import type { ContractName } from "../plugins.ts";

/** The version of each contract package this release implements. */
export const CONTRACT_VERSIONS: Readonly<Record<ContractName, string>> = {
${entries.join("\n")}
};
`;
}

/** Writes each contract's version where its code and the protocol read it. */
export function applyContracts(
  root: string = ROOT,
  versionOf: (contract: { version: string; next: string }) => string = (c) => c.version,
): void {
  const all = contracts(root).map((contract) => ({ ...contract, version: versionOf(contract) }));
  for (const contract of all) {
    const manifest = JSON.parse(readFileSync(contract.path, "utf8")) as { version: string };
    if (manifest.version !== contract.version) {
      manifest.version = contract.version;
      writeFileSync(contract.path, `${JSON.stringify(manifest, null, 2)}\n`);
    }
    const file = join(contract.path, "..", CONTRACT_VERSION_FILE);
    const text = readFileSync(file, "utf8");
    writeFileSync(
      file,
      text.replace(
        /(export const VERSION: string = )"[^"]*"/,
        `$1${JSON.stringify(contract.version)}`,
      ),
    );
  }
  writeFileSync(join(root, PROTOCOL_CONTRACTS), contractTable(all));
}

/** The contracts whose version isn't in their `VERSION` or the protocol's table. */
export function contractProblems(root: string = ROOT): string[] {
  const all = contracts(root);
  const problems: string[] = [];
  for (const contract of all) {
    const own = /export const VERSION: string = "([^"]*)"/.exec(
      readFileSync(join(contract.path, "..", CONTRACT_VERSION_FILE), "utf8"),
    )?.[1];
    if (own !== contract.version)
      problems.push(
        `${contract.name} is at ${contract.version}, its VERSION says ${own ?? "nothing"}: run node tools/release/versions.ts sync.`,
      );
  }
  const table = join(root, PROTOCOL_CONTRACTS);
  if (all.length > 0 && (!existsSync(table) || readFileSync(table, "utf8") !== contractTable(all)))
    problems.push(
      `${PROTOCOL_CONTRACTS} doesn't list the contracts' versions: run node tools/release/versions.ts sync.`,
    );
  return problems;
}

/** Sets every group package, versioned crate and the Skill's CLI pins to `version`. */
export function apply(version: string, root: string = ROOT): void {
  const members = new Set(group(root));
  for (const [name, path] of manifests(root)) {
    if (!members.has(name)) continue;
    const manifest = JSON.parse(readFileSync(path, "utf8")) as { version: string };
    manifest.version = version;
    writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`);
  }
  for (const crate of crates(root)) {
    if (VERSIONED_CRATES.has(crate.name)) setCrateVersion(root, crate.name, crate.path, version);
  }
  for (const file of skillFiles(root)) {
    const text = readFileSync(file, "utf8");
    const pinned = text
      .replace(SKILL_CLI_PIN, `$1${version}`)
      .replace(SKILL_METADATA_VERSION, `$1${version}$2`);
    if (pinned !== text) writeFileSync(file, pinned);
  }
  setServerJsonVersion(root, version);
}

/**
 * The MCP Registry's entry (`server.json`, WP-26) names the release it describes, and its npm
 * package the CLI at that release: both move with the group. Only those strings change, so the
 * file keeps everything else it holds (its icon, MT-11) and the layout the formatter gave it;
 * should a plain edit of the text reach anything else, the entry is written out whole, in the
 * formatter's layout.
 */
function setServerJsonVersion(root: string, version: string): void {
  const path = join(root, "server.json");
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    // A checkout from before the entry has none (one read, no check before it: CodeQL's race).
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  const server = JSON.parse(text) as {
    version: string;
    packages?: { registryType: string; version?: string }[];
  };
  const wanted = structuredClone(server);
  wanted.version = version;
  for (const pkg of wanted.packages ?? []) if (pkg.registryType === "npm") pkg.version = version;
  const edited = text.replace(/("version":\s*")[^"\\]*(")/g, `$1${version}$2`);
  writeFileSync(
    path,
    isDeepStrictEqual(JSON.parse(edited), wanted)
      ? edited
      : formattedJson(`${JSON.stringify(wanted, null, 2)}\n`),
  );
}

/**
 * JSON in the repository formatter's layout (Biome, with the repository's configuration, on
 * stdin), so a file written out whole passes `format-lint` (the review of #389); as given when the
 * formatter can't run (a rehearsal's checkout before an install), which `format-lint` then reports.
 */
function formattedJson(text: string): string {
  const biome = join(ROOT, "node_modules", "@biomejs", "biome", "bin", "biome");
  if (!existsSync(biome)) return text;
  const formatted = spawnSync(
    process.execPath,
    [biome, "format", "--stdin-file-path=server.json"],
    { cwd: ROOT, input: text, encoding: "utf8" },
  );
  return formatted.status === 0 && formatted.stdout.trim() !== "" ? formatted.stdout : text;
}

/**
 * The Agent Skill's pins (WP-14): `npx -y @mostra/cli@<version>` wherever its Markdown runs the
 * CLI, and `metadata.version` in its frontmatter. They name the release they ship in, so an agent
 * runs the CLI the Skill describes.
 */
const SKILL_CLI_PIN = new RegExp(`(@mostra/cli@)(${RELEASE_VERSION_PATTERN})`, "g");
const SKILL_METADATA_VERSION = /(^ {2}version: ")(?:[^"]*)("$)/m;

/** Every Markdown file of the Skill. */
function skillFiles(root: string): string[] {
  const dir = join(root, "skills", "mostra");
  if (!existsSync(dir)) return [];
  return walkTree(dir)
    .filter((entry) => entry.kind === "file" && entry.path.endsWith(".md"))
    .map((entry) => join(dir, entry.path));
}

/** The Skill's pins that don't name the group's version. */
export function skillPinProblems(root: string = ROOT): string[] {
  const version = current(root);
  const problems: string[] = [];
  let pins = 0;
  for (const file of skillFiles(root)) {
    const text = readFileSync(file, "utf8");
    const name = relative(root, file);
    for (const match of text.matchAll(SKILL_CLI_PIN)) {
      pins += 1;
      if (match[2] !== version)
        problems.push(
          `${name} runs @mostra/cli@${match[2]}, the release group is at ${version}: run node tools/release/versions.ts sync.`,
        );
    }
    const own = /^ {2}version: "([^"]*)"$/m.exec(text)?.[1];
    if (name.endsWith("SKILL.md") && own !== version)
      problems.push(
        `${name}'s metadata.version is ${own ?? "missing"}, the release group is at ${version}: run node tools/release/versions.ts sync.`,
      );
  }
  if (skillFiles(root).length > 0 && pins === 0)
    problems.push(
      "The Skill pins no @mostra/cli version: agents without mostra installed need one.",
    );
  return problems;
}

/** The versioned crates whose version isn't the group's. */
export function crateProblems(root: string = ROOT): string[] {
  const version = current(root);
  return crates(root)
    .filter((crate) => VERSIONED_CRATES.has(crate.name))
    .flatMap((crate) => {
      const own = /^version\s*=\s*"([^"]*)"/m.exec(readFileSync(crate.path, "utf8"))?.[1];
      return own === version
        ? []
        : [
            `${crate.name} is at ${own}, the release group at ${version}: run node tools/release/versions.ts sync.`,
          ];
    });
}

if (import.meta.main) {
  const command = process.argv[2];
  if (command === "next") console.log(next());
  else if (command === "plan") {
    // For CI's plan: the version a release rehearsal builds (D143, #69).
    const plan = rehearsal(onNpm);
    console.log(`rehearse=${plan.rehearse}`);
    console.log(`version=${plan.version}`);
  } else if (command === "rehearse") {
    const at = process.argv.indexOf("--version");
    const version = at > 0 ? process.argv[at + 1] : next();
    if (version === undefined || !/^\d+\.\d+\.\d+$/.test(version)) {
      console.error(`rehearse: "${version}" isn't a release version`);
      process.exit(2);
    }
    apply(version);
    // Each contract rehearses the version its own pending changesets make.
    applyContracts(ROOT, (contract) => contract.next);
    console.log(`rehearsing ${version}`);
  } else if (command === "sync") {
    apply(current());
    applyContracts();
    console.log(
      `crates and the Skill at ${current()}; the extension contracts at their own versions`,
    );
  } else if (command === "check") {
    const problems = [...crateProblems(), ...skillPinProblems(), ...contractProblems()];
    for (const problem of problems) console.error(problem);
    process.exitCode = problems.length > 0 ? 1 : 0;
  } else {
    console.error("usage: versions.ts next | plan | rehearse [--version <v>] | sync | check");
    process.exitCode = 2;
  }
}
