#!/usr/bin/env node
/**
 * The GitHub release's notes (EN-05): the release's own notes when `docs/releases/<version>.md`
 * holds them (written for people meeting Mostra, as 1.0.0's are, D192), then each fixed-group
 * package's `CHANGELOG.md` section for the release's version (written by `changeset version`), then
 * how to install and check the bundles, their provenance and the signed tag (D191).
 *
 *   node packages/bundle/scripts/notes.ts > notes.md
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { packageDir, workspacePackages } from "./workspace.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const config = JSON.parse(readFileSync(join(ROOT, ".changeset", "config.json"), "utf8")) as {
  fixed: string[][];
};
const names = config.fixed[0] ?? [];
/** Each workspace package's directory by name, under `packages/` or `plugins/`, from its manifest. */
const dirs = workspacePackages(ROOT);
const dirOf = (name: string): string => packageDir(dirs, name);
const version = (
  JSON.parse(readFileSync(join(dirOf("@mostra/sdk"), "package.json"), "utf8")) as {
    version: string;
  }
).version;

/** The `## <version>` section of a changelog, without its heading. */
function section(text: string): string | undefined {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => line.trim() === `## ${version}`);
  if (start === -1) return undefined;
  const end = lines.findIndex((line, index) => index > start && line.startsWith("## "));
  return lines
    .slice(start + 1, end === -1 ? undefined : end)
    .join("\n")
    .trim();
}

/** The release's own notes, written by hand for a release that needs more than its changelogs. */
const written = join(ROOT, "docs", "releases", `${version}.md`);
const parts: string[] = existsSync(written)
  ? [readFileSync(written, "utf8").trimEnd(), "", "---", "", "The changes in each package:", ""]
  : [`# Mostra ${version}`, ""];
for (const name of names) {
  const file = join(dirOf(name), "CHANGELOG.md");
  const body = existsSync(file) ? section(readFileSync(file, "utf8")) : undefined;
  if (body) parts.push(`## ${name}`, "", body, "");
}
parts.push(
  "## Install",
  "",
  "```sh",
  "npm create mostra@latest my-artifact",
  "```",
  "",
  "The runtime bundles below carry Mostra's own Node.js, so nothing else needs Node.js. To install one by hand, check it first:",
  "",
  "```sh",
  "sha256sum -c SHA256SUMS --ignore-missing   # shasum -a 256 -c on macOS",
  `gh attestation verify mostra-${version}-<platform>.tar.gz --repo mostra-dev/mostra \\`,
  "  --cert-identity https://github.com/mostra-dev/mostra/.github/workflows/release.yml@refs/heads/main",
  "```",
  "",
  `then extract it and run its \`bin/mostra-setup\` once. Add \`--bundle mostra-${version}.intoto.jsonl\`, this release's provenance, to verify offline. The tag \`v${version}\` is signed with gitsign by the release workflow: [SECURITY.md](https://github.com/mostra-dev/mostra/blob/main/SECURITY.md#verifying-a-release) says how to verify it.`,
  "",
);
process.stdout.write(parts.join("\n"));
