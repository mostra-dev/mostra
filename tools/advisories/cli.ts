#!/usr/bin/env node
/**
 * The `advisories` check (MT-10, D191): OSV-Scanner over every lockfile in the repository
 * (`pnpm-lock.yaml`, `Cargo.lock`, and any lockfile added later), against `osv-scanner.toml`.
 * It passes only when every advisory OSV knows for a locked version is fixed or explained, every
 * explanation holds the policy (tools/advisories/policy.ts) and none outlives its advisory.
 *
 *   node tools/advisories/cli.ts [--root <dir>] [--config <osv-scanner.toml>] [--today <YYYY-MM-DD>]
 *
 * `--root` scans another tree (its own `osv-scanner.toml` unless `--config` names one), and
 * `--today` judges the review dates as of another day: both for the check's own tests.
 *
 * OSV-Scanner is the release binary pinned in osv-scanner.json, downloaded once per version into
 * `node_modules/.cache/osv-scanner/` and refused unless its SHA-256 matches the pin, so the check
 * runs the same scanner locally, in CI and on every platform. It asks OSV's API (api.osv.dev), so
 * it needs the network; a scanner that fails fails the check.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { fromRoot, ROOT } from "../lib/repo.ts";
import {
  describeFindings,
  findingsOf,
  judgeExplanations,
  type OsvScan,
  parseExplanations,
  staleExplanations,
} from "./policy.ts";

interface Pin {
  readonly version: string;
  readonly sha256: Readonly<Record<string, string>>;
}

/** Ends the check with one message: the scanner or its pin failed, so nothing was judged. */
function stop(message: string): never {
  console.error(`✗ advisories: ${message}`);
  process.exit(1);
}

const PIN = JSON.parse(readFileSync(fromRoot("tools/advisories/osv-scanner.json"), "utf8")) as Pin;

/** The release asset of this machine's platform, as OSV-Scanner's releases name them. */
function assetName(platform: string): string {
  const [os, arch] = platform.split("-") as [string, string];
  const goos = { darwin: "darwin", linux: "linux", win32: "windows" }[os];
  const goarch = { x64: "amd64", arm64: "arm64" }[arch];
  if (!goos || !goarch) stop(`OSV-Scanner has no release binary pinned for ${platform}.`);
  return `osv-scanner_${goos}_${goarch}${goos === "windows" ? ".exe" : ""}`;
}

const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

/**
 * The pinned OSV-Scanner for this machine: from the cache when its bytes still match the pin,
 * else downloaded from its GitHub release, checked, and moved into place in one rename.
 */
async function scanner(): Promise<string> {
  const platform = `${process.platform}-${process.arch}`;
  const expected = PIN.sha256[platform];
  if (!expected) stop(`OSV-Scanner ${PIN.version} has no pin for ${platform} (osv-scanner.json).`);
  const name = assetName(platform);
  // MOSTRA_OSV_SCANNER_CACHE moves the cache, for the test that plants other bytes there.
  const dir = join(
    process.env["MOSTRA_OSV_SCANNER_CACHE"] ?? fromRoot("node_modules", ".cache", "osv-scanner"),
    PIN.version,
  );
  const file = join(dir, name);
  if (existsSync(file) && sha256(readFileSync(file)) === expected) return file;
  const url = `https://github.com/google/osv-scanner/releases/download/v${PIN.version}/${name}`;
  let bytes: Buffer | undefined;
  for (let attempt = 1; attempt <= 3 && !bytes; attempt++) {
    const response = await fetch(url, { redirect: "follow" }).catch(() => undefined);
    if (response?.ok) bytes = Buffer.from(await response.arrayBuffer());
    else if (attempt < 3) await new Promise((done) => setTimeout(done, attempt * 2000));
  }
  if (!bytes) stop(`Couldn't download OSV-Scanner ${PIN.version} from ${url}.`);
  const actual = sha256(bytes);
  if (actual !== expected)
    stop(`${url} is ${actual}, not the pinned ${expected}; nothing was run (osv-scanner.json).`);
  mkdirSync(dir, { recursive: true });
  const partial = `${file}.${process.pid}.partial`;
  writeFileSync(partial, bytes);
  chmodSync(partial, 0o755);
  renameSync(partial, file);
  return file;
}

/** One recursive scan of the repository (`.gitignore`d paths skipped) with `config`. */
function scan(binary: string, config: string, root: string): OsvScan {
  const result = spawnSync(
    binary,
    ["scan", "source", "--recursive", "--config", config, "--format", "json", "."],
    { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
  );
  // 0: nothing found; 1: advisories found. Anything else (127: a bad config or a failed query;
  // 128: no lockfile at all) is the scanner failing, never a pass.
  if (result.status !== 0 && result.status !== 1)
    stop(
      `osv-scanner exited ${result.status ?? result.signal}: ${(result.stderr || result.error?.message || "").trim()}`,
    );
  try {
    return JSON.parse(result.stdout) as OsvScan;
  } catch {
    stop(`osv-scanner's output isn't JSON: ${result.stdout.slice(0, 200)}`);
  }
}

const { values } = parseArgs({
  options: { root: { type: "string" }, config: { type: "string" }, today: { type: "string" } },
  strict: true,
});
const root = values.root ? resolve(values.root) : ROOT;
const config = values.config ? resolve(values.config) : join(root, "osv-scanner.toml");
const today = values.today ?? new Date().toISOString().slice(0, 10);

const { entries, problems } = parseExplanations(
  existsSync(config) ? readFileSync(config, "utf8") : "",
);
problems.push(...judgeExplanations(entries, today));

const binary = await scanner();
const scratch = mkdtempSync(join(tmpdir(), "mostra-advisories-"));
let everything: OsvScan;
let remaining: OsvScan;
try {
  // Without explanations, to find those no advisory needs any more; then as the policy reads.
  const empty = join(scratch, "none.toml");
  writeFileSync(empty, "");
  everything = scan(binary, empty, root);
  remaining = existsSync(config) ? scan(binary, config, root) : everything;
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

const all = findingsOf(everything, root);
const open = findingsOf(remaining, root);
const stale = staleExplanations(entries, all);

if (open.length > 0 || stale.length > 0 || problems.length > 0) {
  const lines = [`✗ advisories (OSV-Scanner ${PIN.version}, ${today}):`];
  if (open.length > 0)
    lines.push(
      "",
      `${open.length} advisories are neither fixed nor explained. Take a fixed version, or explain each in osv-scanner.toml (docs/agents/handle-an-advisory.md):`,
      ...describeFindings(open).map((line) => `  ${line}`),
    );
  if (stale.length > 0)
    lines.push(
      "",
      "Explanations whose advisory no lockfile has any more; remove them:",
      ...stale.map((entry) => `  line ${entry.line}: ${entry.id}`),
    );
  if (problems.length > 0)
    lines.push("", "osv-scanner.toml:", ...problems.map((problem) => `  ${problem}`));
  console.error(lines.join("\n"));
  process.exit(1);
}
console.log(
  `✓ advisories: ${all.length} advisories known in the lockfiles, every one fixed or explained (${entries.length} explanations; OSV-Scanner ${PIN.version})`,
);
