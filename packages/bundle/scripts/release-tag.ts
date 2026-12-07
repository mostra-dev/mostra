#!/usr/bin/env node
/**
 * The release's signed tag (MT-10, D191). Each release's tag `v<version>` is an annotated tag the
 * release workflow signs keylessly with Sigstore's gitsign: the signature's short-lived
 * certificate names the workflow that made the release (`release.yml` on `main`), and the
 * signature is recorded in Rekor's public transparency log, so there is no long-lived key to guard
 * or rotate. The tag is made before the GitHub release is published, which then uses it, and
 * immutable releases keep it from moving.
 *
 *   node packages/bundle/scripts/release-tag.ts check --target <sha>
 *   node packages/bundle/scripts/release-tag.ts install --dir <dir>
 *   node packages/bundle/scripts/release-tag.ts sign --target <sha> --gitsign <path>
 *   node packages/bundle/scripts/release-tag.ts verify [--target <sha>] --gitsign <path>
 *
 * `--repo` acts on another checkout than this one (its `origin`, its version): for the tests.
 *
 * - `check` fails when `origin` already holds the tag at another commit, or as a lightweight tag:
 *   the publish job runs it before it attests or drafts anything, so a run that can't sign leaves
 *   no second attestation and no draft of other bytes behind (the review of #334). A tag at
 *   `--target` passes: `sign` verifies it.
 * - `install` downloads the gitsign release binary pinned in `packages/bundle/gitsign.json` for
 *   this machine, refuses any other bytes, and prints its path.
 * - `sign` makes the tag at `--target`, signs it with the run's OIDC identity (`id-token: write`),
 *   verifies it as `verify` does, and pushes it with `GH_TOKEN`. A tag already there is verified
 *   instead (a re-run of the run that pushed it); one at another commit fails the step, since a
 *   release tag never moves: re-run the run that made it.
 * - `verify` fetches the tag from `origin` and checks that it is an annotated tag at `--target`,
 *   that its signature and its Rekor entry hold (`git verify-tag`), and that the certificate names
 *   the release workflow on `main` (`gitsign verify-tag`, which also checks the claims Git can't).
 *
 * Only `node:` imports: this runs in the job that holds the release's OIDC token.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DownloadFailed, installPinned, PinMismatch } from "./pinned-download.ts";

const CHECKOUT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

/** The identity whose certificate signs every release tag: the release workflow on `main`. */
const SIGNER = "https://github.com/mostra-dev/mostra/.github/workflows/release.yml@refs/heads/main";
/** GitHub Actions' OIDC issuer, which Fulcio records in the signing certificate. */
const ISSUER = "https://token.actions.githubusercontent.com";

/** What `origin` holds under a tag's name. */
type RemoteTag =
  | { readonly kind: "absent" }
  | { readonly kind: "present"; readonly object: string; readonly commit: string };

/**
 * What `sign` does about the tag `origin` holds: make it, verify the one already there (a re-run),
 * or stop, since a release tag never moves.
 */
function signPlan(remote: RemoteTag, target: string): "sign" | "verify" | { problem: string } {
  if (remote.kind === "absent") return "sign";
  if (remote.commit !== target)
    return {
      problem: `the tag is already at ${remote.commit}, not this run's ${target}, and a release tag never moves: re-run the failed jobs of the Release run for ${remote.commit} (docs/agents/release.md)`,
    };
  if (remote.object === remote.commit)
    return {
      problem: `the tag at ${target} is a lightweight tag with no signature, and a release tag never moves`,
    };
  return "verify";
}

/** Reads `git ls-remote` lines for a tag and its peeled form. */
function parseRemoteTag(output: string, tag: string): RemoteTag {
  let object: string | undefined;
  let peeled: string | undefined;
  for (const line of output.split("\n")) {
    const [sha, ref] = line.trim().split(/\s+/);
    if (ref === `refs/tags/${tag}`) object = sha;
    else if (ref === `refs/tags/${tag}^{}`) peeled = sha;
  }
  if (!object) return { kind: "absent" };
  return { kind: "present", object, commit: peeled ?? object };
}

const { values, positionals } = parseArgs({
  options: {
    dir: { type: "string" },
    target: { type: "string" },
    gitsign: { type: "string" },
    repo: { type: "string" },
  },
  allowPositionals: true,
  strict: true,
  args: import.meta.main ? process.argv.slice(2) : [],
});
const command = positionals[0];
const ROOT = values.repo ? resolve(values.repo) : CHECKOUT;

function fail(message: string): never {
  console.error(`✗ release tag ${command ?? ""}: ${message}`);
  process.exit(1);
}

/** Runs a command in the repository; its stdout, or a failure naming it. */
function run(
  cmd: string,
  args: readonly string[],
  options: { env?: NodeJS.ProcessEnv; allowFailure?: boolean } = {},
): { ok: boolean; stdout: string; stderr: string } {
  const result = spawnSync(cmd, args, {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, ...options.env },
  });
  const ok = result.status === 0;
  if (!ok && !options.allowFailure)
    fail(
      `${cmd} ${args.join(" ")} failed: ${(result.stderr || result.stdout || result.error?.message || "").trim()}`,
    );
  return { ok, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

/** The version this checkout releases, as `github-release.ts` reads it. */
const version = (): string =>
  (
    JSON.parse(readFileSync(join(ROOT, "packages", "sdk", "package.json"), "utf8")) as {
      version: string;
    }
  ).version;
const tagName = (): string => `v${version()}`;

/** Git with gitsign as its X.509 signer, so `tag -s` and `verify-tag` go through it. */
const gitWith = (gitsign: string): string[] => [
  "-c",
  "gpg.format=x509",
  "-c",
  `gpg.x509.program=${gitsign}`,
];

async function install(): Promise<void> {
  if (!values.dir) fail("--dir is required.");
  const pin = JSON.parse(
    readFileSync(join(CHECKOUT, "packages", "bundle", "gitsign.json"), "utf8"),
  ) as {
    version: string;
    sha256: Record<string, string>;
  };
  const platform = `${process.platform}-${process.arch}`;
  const expected = pin.sha256[platform];
  if (!expected) fail(`gitsign ${pin.version} has no pin for ${platform} (gitsign.json).`);
  const os = process.platform === "darwin" ? "darwin" : "linux";
  const arch = process.arch === "x64" ? "amd64" : "arm64";
  const url = `https://github.com/sigstore/gitsign/releases/download/v${pin.version}/gitsign_${pin.version}_${os}_${arch}`;
  const file = join(resolve(values.dir), "gitsign");
  let actual: string;
  try {
    actual = (await installPinned(url, expected, file, { executable: true })).sha256;
  } catch (error) {
    if (error instanceof DownloadFailed || error instanceof PinMismatch) fail(error.message);
    throw error;
  }
  const shown = run(file, ["version"]).stdout.split("\n")[0]?.trim();
  console.log(file);
  console.error(`✓ gitsign ${pin.version} (${shown}), sha256 ${actual}`);
}

/** What `origin` holds for the tag now. */
function remoteTag(): RemoteTag {
  const tag = tagName();
  const out = run("git", [
    "ls-remote",
    "--tags",
    "origin",
    `refs/tags/${tag}`,
    `refs/tags/${tag}^{}`,
  ]);
  return parseRemoteTag(out.stdout, tag);
}

/** Checks the local tag: annotated, at `target` when given, signed by the release workflow. */
function verifyLocal(gitsign: string, target: string | undefined): void {
  const tag = tagName();
  const kind = run("git", ["cat-file", "-t", `refs/tags/${tag}`]).stdout.trim();
  if (kind !== "tag") fail(`${tag} is a ${kind}, not an annotated tag: it carries no signature.`);
  const commit = run("git", ["rev-parse", `refs/tags/${tag}^{commit}`]).stdout.trim();
  if (target && commit !== target) fail(`${tag} is at ${commit}, not ${target}.`);
  // The signature and its Rekor entry; Git passes no identity, so the claims come next.
  const git = run("git", [...gitWith(gitsign), "verify-tag", tag], { allowFailure: true });
  if (!git.ok)
    fail(`git verify-tag ${tag} refused its signature: ${(git.stderr || git.stdout).trim()}`);
  const claims = run(
    gitsign,
    ["verify-tag", tag, "--certificate-identity", SIGNER, "--certificate-oidc-issuer", ISSUER],
    { allowFailure: true },
  );
  if (!claims.ok)
    fail(
      `gitsign verify-tag ${tag} refused it: it isn't signed by ${SIGNER}: ${(claims.stderr || claims.stdout).trim()}`,
    );
  console.log(`✓ ${tag} at ${commit}: an annotated tag signed by ${SIGNER} (${ISSUER}), in Rekor`);
}

function fetchTag(): void {
  const tag = tagName();
  run("git", ["fetch", "--quiet", "--no-tags", "origin", `+refs/tags/${tag}:refs/tags/${tag}`]);
}

function check(): void {
  const tag = tagName();
  if (!values.target) fail("--target is required.");
  const plan = signPlan(remoteTag(), values.target);
  if (typeof plan === "object") fail(`${tag}: ${plan.problem}.`);
  console.log(
    plan === "sign"
      ? `✓ ${tag} isn't on origin yet: this run signs it`
      : `✓ ${tag} is on origin at this run's commit: this run verifies it`,
  );
}

function sign(): void {
  const tag = tagName();
  if (!values.target || !values.gitsign) fail("--target and --gitsign are required.");
  const gitsign = resolve(values.gitsign);
  const target = values.target;
  const plan = signPlan(remoteTag(), target);
  if (typeof plan === "object") fail(`${tag}: ${plan.problem}.`);
  if (plan === "verify") {
    fetchTag();
    verifyLocal(gitsign, target);
    console.log(`✓ ${tag} was already signed and pushed by this release's run`);
    return;
  }
  run(
    "git",
    [
      ...gitWith(gitsign),
      "-c",
      "user.name=github-actions[bot]",
      "-c",
      "user.email=41898282+github-actions[bot]@users.noreply.github.com",
      "tag",
      "--sign",
      "--message",
      `Mostra ${version()}`,
      tag,
      target,
    ],
    { env: { GITSIGN_TOKEN_PROVIDER: "github-actions" } },
  );
  verifyLocal(gitsign, target);
  const token = process.env["GH_TOKEN"];
  if (!token) fail("GH_TOKEN is required to push the tag.");
  // As actions/checkout authenticates: a header for github.com only, never a URL with the token.
  const header = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`;
  run("git", [
    "-c",
    `http.https://github.com/.extraheader=${header}`,
    "push",
    "--quiet",
    "origin",
    `refs/tags/${tag}:refs/tags/${tag}`,
  ]);
  const local = run("git", ["rev-parse", `refs/tags/${tag}`]).stdout.trim();
  const remote = remoteTag();
  if (remote.kind !== "present" || remote.object !== local)
    fail(`origin doesn't hold the tag object ${local} that was pushed.`);
  console.log(`✓ pushed ${tag} (${local})`);
}

function verify(): void {
  const tag = tagName();
  if (!values.gitsign) fail("--gitsign is required.");
  const remote = remoteTag();
  if (remote.kind === "absent") fail(`origin has no ${tag}.`);
  fetchTag();
  verifyLocal(resolve(values.gitsign), values.target);
}

if (import.meta.main) {
  if (command === "check") check();
  else if (command === "install") await install();
  else if (command === "sign") sign();
  else if (command === "verify") verify();
  else fail("usage: release-tag.ts install|sign|verify …");
}
