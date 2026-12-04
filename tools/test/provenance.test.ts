/**
 * The release's provenance asset (MT-10, D191; packages/bundle/scripts/provenance.ts): the SLSA
 * provenance attestation of a release's archives, written into its assets as
 * `mostra-<version>.intoto.jsonl`. The fixture is Mostra 0.23.0's own attestation, as GitHub's
 * attestation store holds it, with that release's SHA256SUMS.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { fromRoot } from "../lib/repo.ts";

const FIXTURES = fromRoot("tools/test/fixtures/provenance");
const scratch = mkdtempSync(join(tmpdir(), "mostra-provenance-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

function run(
  name: string,
  bundle: string,
  sums: string,
): { code: number; output: string; dir: string } {
  const dir = join(scratch, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "SHA256SUMS"), sums);
  const bundleFile = join(dir, "attestation.json");
  writeFileSync(bundleFile, bundle);
  const result = spawnSync(
    process.execPath,
    [
      fromRoot("packages/bundle/scripts/provenance.ts"),
      "--bundle",
      bundleFile,
      "--assets",
      dir,
      "--version",
      "0.23.0",
    ],
    { encoding: "utf8" },
  );
  return { code: result.status ?? 1, output: `${result.stdout}${result.stderr}`, dir };
}

const bundle = readFileSync(join(FIXTURES, "attestation-0.23.0.json"), "utf8");
const sums = readFileSync(join(FIXTURES, "SHA256SUMS-0.23.0"), "utf8");

describe("the release's provenance asset", () => {
  it("writes the attestation of exactly the release's archives as one JSON line", () => {
    const result = run("good", bundle, sums);
    expect(result.output).toContain("SLSA provenance of the 6 archives, 1 bundle(s)");
    expect(result.code).toBe(0);
    const written = readFileSync(join(result.dir, "mostra-0.23.0.intoto.jsonl"), "utf8");
    expect(written.endsWith("\n")).toBe(true);
    expect(written.trim().split("\n")).toHaveLength(1);
    expect(JSON.parse(written)).toEqual(JSON.parse(bundle));
  });

  it("refuses an archive whose digest isn't the attested one, and one the attestation doesn't name", () => {
    const changed = sums.replace(
      /^[0-9a-f]{64}(?= {2}mostra-0\.23\.0-linux-x64\.tar\.gz)/m,
      "0".repeat(64),
    );
    const wrong = run("wrong-digest", bundle, changed);
    expect(wrong.code).toBe(1);
    expect(wrong.output).toContain("mostra-0.23.0-linux-x64.tar.gz is attested as");
    const extra = run(
      "extra-archive",
      bundle,
      `${sums}${"1".repeat(64)}  mostra-0.23.0-freebsd-x64.tar.gz\n`,
    );
    expect(extra.code).toBe(1);
    expect(extra.output).toContain(
      "mostra-0.23.0-freebsd-x64.tar.gz isn't a subject of the provenance",
    );
  });

  it("refuses a statement that isn't SLSA provenance, and one with no signature", () => {
    const parsed = JSON.parse(bundle) as {
      dsseEnvelope: { payload: string; signatures: unknown[] };
    };
    const statement = JSON.parse(
      Buffer.from(parsed.dsseEnvelope.payload, "base64").toString("utf8"),
    );
    const release = structuredClone(parsed);
    release.dsseEnvelope.payload = Buffer.from(
      JSON.stringify({
        ...statement,
        predicateType: "https://in-toto.io/attestation/release/v0.2",
      }),
    ).toString("base64");
    const notProvenance = run("release-predicate", JSON.stringify(release), sums);
    expect(notProvenance.code).toBe(1);
    expect(notProvenance.output).toContain("not SLSA provenance");
    const unsigned = structuredClone(parsed);
    unsigned.dsseEnvelope.signatures = [];
    const result = run("unsigned", JSON.stringify(unsigned), sums);
    expect(result.code).toBe(1);
    expect(result.output).toContain("statement isn't signed");
  });
});
