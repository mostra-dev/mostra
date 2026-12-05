/**
 * The release's signed tag (MT-10, D191; packages/bundle/scripts/release-tag.ts), run against a
 * scratch repository and its bare `origin`, with a stand-in for gitsign that speaks Git's X.509
 * signing protocol (`--status-fd`, `-bsau`, `--verify`) and gitsign's `verify-tag`: its signature
 * is a digest of what it signs, and the identity it "signed as" comes from the environment, so a
 * test can sign as another workflow. The real gitsign, Fulcio and Rekor are proven by the release
 * candidate's own tag (docs/progress/PROGRESS-MT-10.md).
 */
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { fromRoot } from "../lib/repo.ts";

const SIGNER = "https://github.com/mostra-dev/mostra/.github/workflows/release.yml@refs/heads/main";

const FAKE_GITSIGN = `#!/usr/bin/env node
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const args = process.argv.slice(2);
const digest = (bytes) => createHash("sha256").update(bytes).digest("base64");
const stdin = () => readFileSync(0);
if (args[0] === "version") { console.log("gitsign v0.0.0-fake"); process.exit(0); }
if (args[0] === "verify-tag") {
  const identity = args[args.indexOf("--certificate-identity") + 1];
  const signedAs = process.env.FAKE_SIGNED_AS || "${SIGNER}";
  if (identity !== signedAs) { console.error("none of the expected identities matched"); process.exit(1); }
  console.error("Validated Certificate claims: true"); process.exit(0);
}
if (args.includes("-bsau")) {
  const payload = stdin();
  process.stdout.write("-----BEGIN SIGNED MESSAGE-----\\n" + digest(payload) + "\\n-----END SIGNED MESSAGE-----\\n");
  process.stderr.write("\\n[GNUPG:] SIG_CREATED D 1 8 00 0 fake\\n");
  process.exit(0);
}
if (args.includes("--verify")) {
  const sig = readFileSync(args[args.indexOf("--verify") + 1], "utf8");
  const ok = sig.includes(digest(stdin()));
  process.stdout.write(ok ? "\\n[GNUPG:] GOODSIG fake fake\\n" : "\\n[GNUPG:] BADSIG fake fake\\n");
  process.exit(ok ? 0 : 1);
}
process.exit(2);
`;

const scratch = mkdtempSync(join(tmpdir(), "mostra-release-tag-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

/** A checkout releasing `version`, with a bare `origin`, and the stand-in gitsign. */
function setup(name: string, version = "9.9.9"): { repo: string; origin: string; gitsign: string } {
  const repo = join(scratch, name);
  const origin = join(scratch, `${name}.git`);
  mkdirSync(join(repo, "packages", "sdk"), { recursive: true });
  writeFileSync(join(repo, "packages", "sdk", "package.json"), JSON.stringify({ version }));
  git(scratch, "init", "--quiet", "--bare", origin);
  git(repo, "init", "--quiet", "--initial-branch", "main");
  git(repo, "-c", "user.name=t", "-c", "user.email=t@example.com", "add", ".");
  git(
    repo,
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@example.com",
    "commit",
    "--quiet",
    "-m",
    "one",
  );
  git(repo, "remote", "add", "origin", origin);
  git(repo, "push", "--quiet", "origin", "main");
  const gitsign = join(scratch, `${name}-gitsign`);
  writeFileSync(gitsign, FAKE_GITSIGN);
  chmodSync(gitsign, 0o755);
  return { repo, origin, gitsign };
}

function tag(
  command: "check" | "sign" | "verify",
  repo: string,
  gitsign: string,
  target: string | undefined,
  env: Record<string, string> = {},
): { code: number; output: string } {
  const result = spawnSync(
    process.execPath,
    [
      fromRoot("packages/bundle/scripts/release-tag.ts"),
      command,
      "--repo",
      repo,
      "--gitsign",
      gitsign,
      ...(target ? ["--target", target] : []),
    ],
    { encoding: "utf8", env: { ...process.env, GH_TOKEN: "test-token", ...env } },
  );
  return { code: result.status ?? 1, output: `${result.stdout}${result.stderr}` };
}

describe.skipIf(process.platform === "win32")("the release's signed tag", () => {
  it("signs an annotated tag at the release's commit, verifies it and pushes it", () => {
    const { repo, origin, gitsign } = setup("fresh");
    const head = git(repo, "rev-parse", "HEAD");
    const result = tag("sign", repo, gitsign, head);
    expect(result.output).toContain(`✓ v9.9.9 at ${head}: an annotated tag signed by ${SIGNER}`);
    expect(result.output).toContain("✓ pushed v9.9.9");
    expect(result.code).toBe(0);
    expect(git(origin, "cat-file", "-t", "v9.9.9")).toBe("tag");
    expect(git(origin, "rev-parse", "v9.9.9^{commit}")).toBe(head);
    expect(git(origin, "cat-file", "-p", "v9.9.9")).toContain("-----BEGIN SIGNED MESSAGE-----");
  });

  it("verifies the tag a re-run finds at its commit, and refuses one at another commit", () => {
    const { repo, gitsign } = setup("rerun");
    const first = git(repo, "rev-parse", "HEAD");
    expect(tag("sign", repo, gitsign, first).code).toBe(0);
    const again = tag("sign", repo, gitsign, first);
    expect(again.output).toContain("already signed and pushed");
    expect(again.code).toBe(0);
    git(
      repo,
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.com",
      "commit",
      "--quiet",
      "--allow-empty",
      "-m",
      "two",
    );
    const moved = tag("sign", repo, gitsign, git(repo, "rev-parse", "HEAD"));
    expect(moved.code).toBe(1);
    expect(moved.output).toContain("a release tag never moves");
    expect(moved.output).toContain(first);
  });

  it("refuses a lightweight tag, and a tag another identity signed", () => {
    const light = setup("lightweight");
    const head = git(light.repo, "rev-parse", "HEAD");
    git(light.repo, "tag", "v9.9.9", head);
    git(light.repo, "push", "--quiet", "origin", "v9.9.9");
    const signLight = tag("sign", light.repo, light.gitsign, head);
    expect(signLight.code).toBe(1);
    expect(signLight.output).toContain("lightweight tag with no signature");
    const verifyLight = tag("verify", light.repo, light.gitsign, head);
    expect(verifyLight.code).toBe(1);
    expect(verifyLight.output).toContain("not an annotated tag");

    const other = setup("other-signer");
    const otherHead = git(other.repo, "rev-parse", "HEAD");
    const signed = tag("sign", other.repo, other.gitsign, otherHead, {
      FAKE_SIGNED_AS:
        "https://github.com/someone/else/.github/workflows/release.yml@refs/heads/main",
    });
    expect(signed.code).toBe(1);
    expect(signed.output).toContain(`isn't signed by ${SIGNER}`);
    expect(git(other.origin, "tag", "--list")).toBe("");
  });

  it("checks before anything is made: a free tag or one at this commit pass, one elsewhere fails (the review of #334)", () => {
    const { repo, gitsign } = setup("check");
    const first = git(repo, "rev-parse", "HEAD");
    const free = tag("check", repo, gitsign, first);
    expect(free.code, free.output).toBe(0);
    expect(free.output).toContain("isn't on origin yet");
    expect(tag("sign", repo, gitsign, first).code).toBe(0);
    const same = tag("check", repo, gitsign, first);
    expect(same.code, same.output).toBe(0);
    expect(same.output).toContain("at this run's commit");
    git(
      repo,
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.com",
      "commit",
      "--quiet",
      "--allow-empty",
      "-m",
      "later push to main",
    );
    const elsewhere = tag("check", repo, gitsign, git(repo, "rev-parse", "HEAD"));
    expect(elsewhere.code).toBe(1);
    expect(elsewhere.output).toContain("a release tag never moves");
    expect(elsewhere.output).toContain(first);
  });

  it("refuses a tag whose signature doesn't match what it signs", () => {
    const { repo, origin, gitsign } = setup("tampered");
    const head = git(repo, "rev-parse", "HEAD");
    {
      const signed = tag("sign", repo, gitsign, head);
      expect(signed.code, signed.output).toBe(0);
    }
    // The same signature over another message: a tag object rewritten by hand.
    const body = git(origin, "cat-file", "-p", "v9.9.9").replace("Mostra 9.9.9", "Mostra 9.9.8");
    const forged = spawnSync("git", ["mktag"], {
      cwd: origin,
      input: `${body}\n`,
      encoding: "utf8",
    });
    const object = forged.stdout.trim();
    git(origin, "update-ref", "refs/tags/v9.9.9", object);
    git(repo, "tag", "--delete", "v9.9.9");
    const result = tag("verify", repo, gitsign, head);
    expect(result.code).toBe(1);
    expect(result.output).toContain("git verify-tag v9.9.9 refused its signature");
  });
});
