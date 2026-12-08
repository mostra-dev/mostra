#!/usr/bin/env node
/**
 * The GitHub release of a Mostra version, and what the release workflow does about it (EN-05,
 * D142 item 9). The published release is the one source of truth for a version's runtime bundles:
 * npm's `@mostra/sdk` pins exactly its assets, and neither can be changed once published (GitHub's
 * immutable releases, npm's immutable versions). So the release is published, and checked from
 * outside, before anything goes to npm, and a run that finds the release already published only
 * finishes what npm lacks from the release's own assets (Opus review findings 1 and 2).
 *
 *   node packages/bundle/scripts/github-release.ts state --event <name> --ref <ref>
 *   node packages/bundle/scripts/github-release.ts fetch --platform <p> --out <dir>
 *   node packages/bundle/scripts/github-release.ts draft --assets <dir> --notes <file> --target <sha>
 *   node packages/bundle/scripts/github-release.ts publish --assets <dir> --notes <file> --target <sha>
 *   node packages/bundle/scripts/github-release.ts provenance --out <dir>
 *   node packages/bundle/scripts/github-release.ts published
 *   node packages/bundle/scripts/github-release.ts verify --assets <dir>
 *
 * - `state` prints `version=`, `mode=`, `publish=` and `plugin=` lines for `$GITHUB_OUTPUT`. The mode is
 *   `none` (a pull request, the unreleased 0.0.0, changesets pending, or released in full),
 *   `fresh` (no published release and nothing on npm: build, release, publish) or `finish` (the
 *   release is published and npm lacks part of the version: its assets, not a new build). A
 *   version on npm with no published release can't happen in this order and fails closed. Under
 *   `finish` the workflow packs from the release's own tag, so every package npm still lacks is
 *   packed from the very source the published ones were (pnpm's tarballs are reproducible: fixed
 *   times, no owners), and those already on npm compare equal. `plugin` is true when the version
 *   is due or released in full and the harness plugin's repository (`--plugin-repo`) has no tag
 *   for it yet, so a plugin publication that failed after npm finished is finished by the next
 *   run too, whatever npm holds (D162; WP-14's GPT review).
 * - `fetch` downloads one platform's archive and asset record from the published release and
 *   checks the archive against both.
 * - `draft` makes the release a draft (created at `--target` if missing) whose assets are exactly
 *   the local ones: the archives, their records, `SHA256SUMS` and the provenance
 *   (`mostra-<version>.intoto.jsonl`, provenance.ts). A release already published must hold exactly
 *   these assets (a re-run of the same workflow run), else this fails; so does a tag already on
 *   `origin` at another commit, before anything of the draft is replaced.
 * - `publish` checks that the draft holds exactly the local assets (it uploads nothing), then
 *   publishes it, only once `origin` holds the release's signed tag at `--target` (release-tag.ts,
 *   MT-10): GitHub publishes the release on that tag, and immutable releases keep it from moving.
 * - `provenance` downloads the published release's provenance asset into `--out` when it has one
 *   (a run that finishes a release compares its assets with the release's).
 * - `published` prints `published=true` or `published=false` for `$GITHUB_OUTPUT`: a re-run of a
 *   run that published the release in `fresh` mode (its plan's outputs kept) then makes nothing
 *   again, and takes the published release's own provenance, as `finish` does (MT-10).
 * - `verify` checks the published release holds every local asset with the same SHA-256 and that
 *   each archive downloads anonymously at its pinned URL with its size.
 *
 * Only `node:` imports: this runs in the job that holds the release's OIDC token.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { archivesOf, provenanceLines, provenanceName } from "./provenance.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const REPO = "mostra-dev/mostra";
const { values, positionals } = parseArgs({
  options: {
    event: { type: "string" },
    ref: { type: "string" },
    platform: { type: "string" },
    out: { type: "string" },
    assets: { type: "string" },
    notes: { type: "string" },
    target: { type: "string" },
    "plugin-repo": { type: "string" },
  },
  allowPositionals: true,
  strict: true,
});
const command = positionals[0];

function fail(message: string): never {
  console.error(`✗ github release ${command ?? ""}: ${message}`);
  process.exit(1);
}

/**
 * The most a command's output may hold. Node.js's default, 1 MiB, ends a command whose output is
 * longer with ENOBUFS and no exit status: the release listing passed it at 0.24.0 (every release's
 * full notes), which stopped that release's publish job before anything was published.
 */
const OUTPUT_LIMIT = 256 * 1024 * 1024;

/** Runs a command; its stdout, or `undefined` when it fails and `allowFailure` is set. */
function run(cmd: string, args: readonly string[], allowFailure = false): string | undefined {
  const result = spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", maxBuffer: OUTPUT_LIMIT });
  if (result.status === 0 && !result.error) return result.stdout;
  if (allowFailure) return undefined;
  const why = result.error ? result.error.message : (result.stderr || result.stdout).trim();
  fail(`${cmd} ${args.join(" ")} failed: ${why.slice(0, 2_000)}`);
}

const version = (
  JSON.parse(readFileSync(join(ROOT, "packages", "sdk", "package.json"), "utf8")) as {
    version: string;
  }
).version;
const tag = `v${version}`;
const group = (
  JSON.parse(readFileSync(join(ROOT, ".changeset", "config.json"), "utf8")) as {
    fixed: string[][];
  }
).fixed[0] as string[];

/** A release as GitHub's API reports it. */
interface Release {
  readonly id: number;
  readonly draft: boolean;
  readonly tag_name: string;
  readonly assets: readonly { id: number; name: string; digest?: string; size: number }[];
}

/**
 * The release of `tag`, drafts included: GitHub's API names a draft by the tag it will be published
 * on, whether or not that tag exists yet (since MT-10 the signed tag is pushed before the draft is
 * published).
 */
function release(): Release | undefined {
  // Only what this script reads of each release, one per line: the full listing carries every
  // release's notes and grows with each release.
  const out = run("gh", [
    "api",
    "--paginate",
    `repos/${REPO}/releases?per_page=100`,
    "--jq",
    ".[] | {id, draft, tag_name, assets: [.assets[] | {id, name, digest, size}]}",
  ]);
  const releases = (out as string)
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as Release);
  return releases.find((candidate) => candidate.tag_name === tag);
}

/** The commit `origin`'s tag points at, annotated (peeled) or lightweight; none when it has none. */
function tagCommit(): string | undefined {
  const out = run("git", [
    "ls-remote",
    "--tags",
    "origin",
    `refs/tags/${tag}`,
    `refs/tags/${tag}^{}`,
  ]);
  const lines = (out as string).split("\n").map((line) => line.trim().split(/\s+/));
  return (
    lines.find(([, ref]) => ref === `refs/tags/${tag}^{}`)?.[0] ??
    lines.find(([, ref]) => ref === `refs/tags/${tag}`)?.[0]
  );
}

/** The commit `origin`'s tag points at when it is an annotated tag, which a signed one is. */
function annotatedTagCommit(): string | undefined {
  const out = run("git", [
    "ls-remote",
    "--tags",
    "origin",
    `refs/tags/${tag}`,
    `refs/tags/${tag}^{}`,
  ]);
  const lines = (out as string).split("\n").map((line) => line.trim().split(/\s+/));
  return lines.find(([, ref]) => ref === `refs/tags/${tag}^{}`)?.[0];
}

/**
 * Whether the release is published. The signed tag is pushed before the draft is published
 * (release-tag.ts), so the tag alone no longer says so: GitHub's API answers a published release by
 * its tag and nothing for a draft. Anything but that answer or "not found" fails closed.
 */
function published(): boolean {
  const result = spawnSync("gh", ["api", `repos/${REPO}/releases/tags/${tag}`, "--jq", ".draft"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  if (result.status === 0) return result.stdout.trim() === "false";
  if (/HTTP 404|Not Found/i.test(`${result.stderr}${result.stdout}`)) return false;
  fail(`couldn't read the release ${tag}: ${(result.stderr || result.stdout).trim()}`);
}

/** The group's packages npm already has at this version. */
/**
 * The group's packages npm already has at this version, read from the registry itself. `npm view`
 * reads a copy npm's CDN may keep for minutes after a publish (VERIFIED_FACTS, WP-15), so a push to
 * `main` just after a release saw two of 0.24.1's packages missing and planned to finish a release
 * that was whole; the query string bypasses that copy. A registry that can't be read fails the
 * plan, never counts as "not on npm".
 */
async function onNpm(): Promise<string[]> {
  const have: string[] = [];
  for (const name of group) {
    const url = `https://registry.npmjs.org/${name.replaceAll("/", "%2f")}?nocache=${Date.now()}`;
    let found: boolean | undefined;
    for (let attempt = 1; attempt <= 3 && found === undefined; attempt++) {
      const response = await fetch(url, {
        headers: { accept: "application/vnd.npm.install-v1+json" },
        signal: AbortSignal.timeout(30_000),
      }).catch(() => undefined);
      if (response?.status === 404) found = false;
      else if (response?.ok) {
        const packument = (await response.json()) as { versions?: Record<string, unknown> };
        found = packument.versions?.[version] !== undefined;
      } else await new Promise((done) => setTimeout(done, attempt * 2000));
    }
    if (found === undefined) fail(`npm's registry didn't answer for ${name}; nothing is decided.`);
    if (found) have.push(name);
  }
  return have;
}

const sha256 = (file: string): string =>
  createHash("sha256").update(readFileSync(file)).digest("hex");

/**
 * The release's files in `dir`: every archive and asset record of this version, SHA256SUMS, and
 * the provenance (from 0.24.0, MT-10).
 */
function localAssets(dir: string): Map<string, string> {
  const files = readdirSync(dir).filter(
    (name) =>
      name === "SHA256SUMS" ||
      name === provenanceName(version) ||
      (name.startsWith(`mostra-${version}-`) && /\.(tar\.gz|json)$/.test(name)),
  );
  if (!files.includes("SHA256SUMS")) fail(`${dir} has no SHA256SUMS.`);
  if (files.filter((name) => name.endsWith(".tar.gz")).length === 0)
    fail(`${dir} has no archives.`);
  return new Map(files.map((name) => [name, sha256(join(dir, name))]));
}

/** Every difference between the release's assets and the local files. */
function assetProblems(published: Release, local: Map<string, string>): string[] {
  const problems: string[] = [];
  for (const [name, digest] of local) {
    const asset = published.assets.find((candidate) => candidate.name === name);
    if (!asset) problems.push(`${name} is missing`);
    else if (asset.digest !== `sha256:${digest}`)
      problems.push(`${name} is ${asset.digest ?? "without a digest"}, not sha256:${digest}`);
  }
  for (const asset of published.assets)
    if (!local.has(asset.name)) problems.push(`${asset.name} isn't one of this run's assets`);
  return problems;
}

const RELEASED = "released in full";

/** Whether the harness plugin's repository has this version's tag (anonymous, public). */
function pluginTagged(): boolean {
  const repo = values["plugin-repo"];
  if (!repo) fail("--plugin-repo is required.");
  return (
    run("git", ["ls-remote", "--exit-code", "--tags", repo, `refs/tags/${tag}`], true) !== undefined
  );
}

/**
 * Whether this version's source has the plugin generator: the checkout's for a version about to
 * be released, its tag's for one already released (fetched, shallow, without its tags).
 */
function hasGenerator(fresh: boolean): boolean {
  const generator = "tools/plugins/cli.ts";
  if (fresh) return existsSync(join(ROOT, generator));
  run("git", ["fetch", "--quiet", "--no-tags", "--depth", "1", "origin", `refs/tags/${tag}`]);
  return run("git", ["cat-file", "-e", `FETCH_HEAD:${generator}`], true) !== undefined;
}

async function state(): Promise<void> {
  const pending = readdirSync(join(ROOT, ".changeset")).filter(
    (name) => name.endsWith(".md") && name !== "README.md",
  ).length;
  const lines = (mode: string, why: string): void => {
    // The plugin follows a version that is published or about to be, never one that isn't due,
    // and only one whose source has the generator (0.7.0 and older have none: the Opus review's
    // finding 7, which saw every push to main start the release environment for nothing).
    const due = mode !== "none" || why === RELEASED;
    const pluginState = !due
      ? "not due"
      : pluginTagged()
        ? "published"
        : hasGenerator(mode === "fresh")
          ? "to publish"
          : "none in this version's source";
    const plugin = pluginState === "to publish";
    console.log(`version=${version}`);
    console.log(`mode=${mode}`);
    console.log(`publish=${mode === "none" ? "false" : "true"}`);
    console.log(`plugin=${plugin ? "true" : "false"}`);
    console.error(`release state of ${version}: ${mode} (${why}); plugin: ${pluginState}`);
  };
  const mode = await (async (): Promise<[string, string]> => {
    if (values.event !== "push" || values.ref !== "refs/heads/main")
      return ["none", "only a push to main publishes"];
    if (version === "0.0.0") return ["none", "0.0.0 is the unreleased version"];
    if (pending > 0) return ["none", `${pending} changesets pending`];
    const done = published();
    const have = await onNpm();
    if (done && have.length === group.length) return ["none", RELEASED];
    if (done)
      return ["finish", `npm lacks ${group.filter((name) => !have.includes(name)).join(", ")}`];
    if (have.length > 0)
      fail(
        `npm has ${have.join(", ")} at ${version} but the GitHub release ${tag} isn't published; this workflow never publishes npm first, so look before anything else is published.`,
      );
    return ["fresh", "nothing published yet"];
  })();
  lines(...mode);
}

function fetchAssets(): void {
  if (!values.platform || !values.out) fail("--platform and --out are required.");
  const out = resolve(values.out);
  const base = `mostra-${version}-${values.platform}`;
  run("gh", [
    "release",
    "download",
    tag,
    "--repo",
    REPO,
    "--dir",
    out,
    "--pattern",
    `${base}.tar.gz`,
    "--pattern",
    `${base}.json`,
  ]);
  const record = JSON.parse(readFileSync(join(out, `${base}.json`), "utf8")) as {
    sha256: string;
  };
  const digest = sha256(join(out, `${base}.tar.gz`));
  if (digest !== record.sha256)
    fail(`${base}.tar.gz is ${digest}, not ${record.sha256} as its record says.`);
  const published = release();
  const asset = published?.assets.find((candidate) => candidate.name === `${base}.tar.gz`);
  if (asset?.digest !== `sha256:${digest}`)
    fail(`${base}.tar.gz on the release is ${asset?.digest}, not sha256:${digest}.`);
  console.log(`✓ fetched ${base} from the published release ${tag}: ${digest}`);
}

/**
 * The draft of the release, holding exactly the local assets; `true` when the release is already
 * published with exactly them (a re-run of the run that published it).
 */
function draft(): void {
  if (!values.assets || !values.notes || !values.target)
    fail("--assets, --notes and --target are required.");
  const dir = resolve(values.assets);
  const local = localAssets(dir);
  if (!local.has(provenanceName(version)))
    fail(
      `${dir} has no ${provenanceName(version)}: every release carries its provenance (provenance.ts).`,
    );
  let current = release();
  if (current && !current.draft) {
    // A re-run of the run that published it: the same assets, or the pins would name others.
    const problems = assetProblems(current, local);
    if (problems.length > 0) fail(`${tag} is published with other assets: ${problems.join("; ")}.`);
    console.log(`✓ ${tag} is already published with exactly these assets`);
    return;
  }
  // A tag already at another commit is a release this run can't make (a release tag never moves):
  // stop before the draft's assets are replaced with bytes built from another commit.
  const at = tagCommit();
  if (at !== undefined && at !== values.target)
    fail(
      `${tag} is already at ${at}, not this run's ${values.target}: re-run the failed jobs of the Release run for ${at} (docs/agents/release.md).`,
    );
  if (!current) {
    run("gh", [
      "release",
      "create",
      tag,
      "--repo",
      REPO,
      "--draft",
      "--target",
      values.target,
      "--title",
      `Mostra ${version}`,
      "--notes-file",
      resolve(values.notes),
    ]);
  }
  // Nothing published names a draft's assets yet, so they may be replaced: a run that failed
  // while uploading left some behind.
  run("gh", [
    "release",
    "upload",
    tag,
    "--repo",
    REPO,
    "--clobber",
    ...[...local.keys()].map((name) => join(dir, name)),
  ]);
  current = release();
  for (const asset of current?.assets ?? [])
    if (!local.has(asset.name))
      run("gh", ["api", "-X", "DELETE", `repos/${REPO}/releases/assets/${asset.id}`]);
  current = release();
  if (!current) fail(`${tag} vanished while its assets were uploaded.`);
  const problems = assetProblems(current, local);
  if (problems.length > 0)
    fail(`the draft ${tag} doesn't hold this run's assets: ${problems.join("; ")}.`);
  console.log(`✓ the draft ${tag} holds exactly this run's ${local.size} assets`);
}

function publish(): void {
  if (!values.assets || !values.target) fail("--assets and --target are required.");
  const local = localAssets(resolve(values.assets));
  const current = release();
  if (current && !current.draft) {
    // A re-run of the run that published it: the same assets, or the pins would name others.
    const problems = assetProblems(current, local);
    if (problems.length > 0) fail(`${tag} is published with other assets: ${problems.join("; ")}.`);
    console.log(`✓ ${tag} is already published with exactly these assets`);
    return;
  }
  // The draft `draft` made, checked, never uploaded again (the review of #334).
  if (!current) fail(`${tag} has no draft: make it first (github-release.ts draft).`);
  const problems = assetProblems(current, local);
  if (problems.length > 0)
    fail(`the draft ${tag} doesn't hold this run's assets: ${problems.join("; ")}.`);
  // The release is published on the signed tag, which release-tag.ts made and verified at this
  // run's commit; GitHub's own tag would be a lightweight one at --target.
  const commit = annotatedTagCommit();
  if (commit === undefined)
    fail(
      `origin has no annotated ${tag}: sign it first (release-tag.ts sign), never publish without it.`,
    );
  if (commit !== values.target)
    fail(
      `${tag} is at ${commit}, not ${values.target}: this run's draft doesn't belong to that tag.`,
    );
  run("gh", ["release", "edit", tag, "--repo", REPO, "--draft=false", "--latest"]);
  console.log(`✓ published ${tag} on its signed tag`);
}

/** The published release's provenance asset, when it has one, checked against SHA256SUMS. */
function fetchProvenance(): void {
  if (!values.out) fail("--out is required.");
  const out = resolve(values.out);
  const current = release();
  if (!current || current.draft) fail(`${tag} isn't published.`);
  const name = provenanceName(version);
  if (!current.assets.some((asset) => asset.name === name)) {
    console.log(`${tag} has no ${name} (released before MT-10)`);
    return;
  }
  run("gh", [
    "release",
    "download",
    tag,
    "--repo",
    REPO,
    "--dir",
    out,
    "--pattern",
    name,
    "--clobber",
  ]);
  const sums = join(out, "SHA256SUMS");
  if (!existsSync(sums)) fail(`${out} has no SHA256SUMS to check ${name} against.`);
  const { problems } = provenanceLines(
    readFileSync(join(out, name), "utf8"),
    archivesOf(readFileSync(sums, "utf8")),
  );
  if (problems.length > 0)
    fail(`${name} doesn't attest this release's archives: ${problems.join("; ")}`);
  console.log(`✓ fetched ${name} from the published release ${tag}`);
}

async function verify(): Promise<void> {
  if (!values.assets) fail("--assets is required.");
  const dir = resolve(values.assets);
  const local = localAssets(dir);
  const current = release();
  if (!current || current.draft) fail(`${tag} isn't published.`);
  const problems = assetProblems(current, local);
  if (problems.length > 0) fail(`${tag} doesn't hold this run's assets: ${problems.join("; ")}.`);
  // What an installer does, without credentials: each of the release's own archives (equal to
  // this run's, just checked) answers at its pinned URL with its size.
  for (const { name, size } of current.assets) {
    if (!name.endsWith(".tar.gz")) continue;
    const url = `https://github.com/${REPO}/releases/download/${tag}/${encodeURIComponent(name)}`;
    let response: Response | undefined;
    for (let attempt = 1; attempt <= 5; attempt++) {
      response = await fetch(url, { method: "HEAD", redirect: "follow" }).catch(() => undefined);
      if (response?.ok) break;
      await new Promise((done) => setTimeout(done, attempt * 2000));
    }
    if (!response?.ok) fail(`${url} doesn't download (${response?.status ?? "no answer"}).`);
    const length = Number(response.headers.get("content-length"));
    if (length !== size) fail(`${url} answers ${length} bytes, not ${size}.`);
    console.log(`✓ ${url}: ${length} bytes`);
  }
  console.log(`✓ ${tag} is published with exactly this run's ${local.size} assets`);
}

if (command === "state") await state();
else if (command === "fetch") fetchAssets();
else if (command === "draft") draft();
else if (command === "publish") publish();
else if (command === "provenance") fetchProvenance();
else if (command === "published") console.log(`published=${published() ? "true" : "false"}`);
else if (command === "verify") await verify();
else fail("usage: github-release.ts state|fetch|draft|publish|provenance|verify …");
