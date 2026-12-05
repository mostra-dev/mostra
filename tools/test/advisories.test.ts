/**
 * The `advisories` check (MT-10, D191): OSV-Scanner over every lockfile, each advisory fixed or
 * explained in `osv-scanner.toml` with a reason and a review date, no explanation outliving its
 * advisory. The policy's rules are unit-tested; the check itself runs the pinned scanner against a
 * lockfile that locks minimist 0.0.8, whose two advisories (GHSA-vh95-rmgr-6w4m and
 * GHSA-xvch-5gv4-984h, prototype pollution) OSV has held since 2020 and 2022.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  describeFindings,
  type Explanation,
  explainedGhsas,
  findingsOf,
  judgeExplanations,
  parseExplanations,
  staleExplanations,
} from "../advisories/policy.ts";
import { fromRoot } from "../lib/repo.ts";

const entry = (fields: Partial<Explanation>): Explanation => ({
  id: "GHSA-aaaa-bbbb-cccc",
  effectiveUntil: "2027-03-01",
  reason: "Only the repository's own tooling runs it, on its own files.",
  line: 1,
  ...fields,
});

describe("the advisories dependency review allows (the review of #334)", () => {
  it("are the GHSA IDs the policy reads, in every form it accepts, and none when it refuses", () => {
    const text = [
      "# a comment",
      "[[IgnoredVulns]]",
      'id = "GHSA-aaaa-bbbb-cccc"',
      "effectiveUntil = 2027-03-01",
      'reason = "One."',
      "",
      "[[IgnoredVulns]]",
      'id="GHSA-dddd-eeee-ffff" # written tightly, with a comment',
      "effectiveUntil=2027-03-01",
      'reason="Two."',
      "",
      "[[IgnoredVulns]]",
      'id = "RUSTSEC-2026-0001"',
      "effectiveUntil = 2027-03-01",
      'reason = "A crate: dependency review knows no RUSTSEC ID."',
    ].join("\n");
    expect(explainedGhsas(text)).toEqual({
      ids: ["GHSA-aaaa-bbbb-cccc", "GHSA-dddd-eeee-ffff"],
      problems: [],
    });
    const refused = explainedGhsas(`${text}\n[[PackageOverrides]]\nname = "x"\n`);
    expect(refused.ids).toEqual([]);
    expect(refused.problems.length).toBeGreaterThan(0);
  });

  it("prints them for the job, and fails when the file breaks the policy", () => {
    const run = (file: string) =>
      spawnSync(process.execPath, [fromRoot("tools/advisories/explained.ts"), file], {
        encoding: "utf8",
      });
    const file = join(mkdtempSync(join(tmpdir(), "mostra-explained-")), "osv-scanner.toml");
    writeFileSync(
      file,
      '[[IgnoredVulns]]\nid="GHSA-aaaa-bbbb-cccc"\neffectiveUntil=2027-03-01\nreason="x"\n',
    );
    expect(run(file)).toMatchObject({ status: 0, stdout: "GHSA-aaaa-bbbb-cccc" });
    writeFileSync(file, "[[PackageOverrides]]\n");
    expect(run(file)).toMatchObject({ status: 1, stdout: "" });
  });
});

describe("osv-scanner.toml's explanations", () => {
  it("reads [[IgnoredVulns]] entries with comments, dates and escaped strings", () => {
    const { entries, problems } = parseExplanations(
      [
        "# Advisories that don't reach Mostra's users (docs/agents/handle-an-advisory.md).",
        "",
        "[[IgnoredVulns]]",
        'id = "GHSA-aaaa-bbbb-cccc" # the dev-only one',
        "effectiveUntil = 2027-03-01",
        'reason = "Only \\"tools\\" run it."',
      ].join("\n"),
    );
    expect(problems).toEqual([]);
    expect(entries).toEqual([
      {
        id: "GHSA-aaaa-bbbb-cccc",
        effectiveUntil: "2027-03-01",
        reason: 'Only "tools" run it.',
        line: 3,
      },
    ]);
  });

  it("refuses a package override, an unknown key, a key outside an entry and a multi-line value", () => {
    const { problems } = parseExplanations(
      [
        'id = "outside"',
        "[[PackageOverrides]]",
        "[[IgnoredVulns]]",
        'id = "GHSA-aaaa-bbbb-cccc"',
        "ignoreUntil = 2027-01-01",
        'reason = """',
      ].join("\n"),
    );
    expect(problems).toEqual([
      "line 1: only [[IgnoredVulns]] entries with id, effectiveUntil and reason belong in osv-scanner.toml",
      "line 2: only [[IgnoredVulns]] entries with id, effectiveUntil and reason belong in osv-scanner.toml",
      'line 5: "ignoreUntil" isn\'t one of id, effectiveUntil and reason',
      'line 6: reason\'s value must be a one-line "string" or a YYYY-MM-DD date',
    ]);
  });

  it("holds each explanation to a reason, a review date at most six months away, and one entry per advisory", () => {
    const today = "2026-12-04";
    expect(judgeExplanations([entry({})], today)).toEqual([]);
    expect(
      judgeExplanations(
        [
          entry({ id: "", line: 1 }),
          entry({ reason: "dev only", line: 5 }),
          entry({ id: "GHSA-2", effectiveUntil: "", line: 9 }),
          entry({ id: "GHSA-3", effectiveUntil: "2026-12-03", line: 13 }),
          entry({ id: "GHSA-4", effectiveUntil: "2027-06-06", line: 17 }),
          entry({ id: "GHSA-4", effectiveUntil: "2027-06-05", line: 21 }),
        ],
        today,
      ),
    ).toEqual([
      "line 1: an entry without an id",
      "line 5 (GHSA-aaaa-bbbb-cccc): give the reason the advisory doesn't reach Mostra's users",
      "line 9 (GHSA-2): give effectiveUntil, the YYYY-MM-DD date it is reviewed by",
      "line 13 (GHSA-3): its explanation ran out on 2026-12-03; fix the advisory or review the reason and set a new date",
      "line 17 (GHSA-4): 2027-06-06 is more than 183 days away; an explanation is reviewed at least twice a year",
      "line 21 (GHSA-4): GHSA-4 is explained twice",
    ]);
  });

  it("finds an explanation stale when no advisory matches it by ID or alias", () => {
    const findings = findingsOf(
      {
        results: [
          {
            source: { path: "/repo/pnpm-lock.yaml" },
            packages: [
              {
                package: { name: "tar", version: "7.5.22", ecosystem: "npm" },
                vulnerabilities: [
                  {
                    id: "GHSA-ph3c-p786-j4rp",
                    aliases: ["CVE-2026-1"],
                    summary: "node-tar: non-finite PAX size",
                    affected: [
                      { ranges: [{ events: [{ introduced: "0" }, { fixed: "7.5.24" }] }] },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      } as never,
      "/repo",
    );
    expect(findings).toEqual([
      {
        lockfile: "pnpm-lock.yaml",
        ecosystem: "npm",
        name: "tar",
        version: "7.5.22",
        id: "GHSA-ph3c-p786-j4rp",
        aliases: ["CVE-2026-1"],
        summary: "node-tar: non-finite PAX size",
        fixed: ["7.5.24"],
      },
    ]);
    expect(describeFindings(findings)).toEqual([
      "pnpm-lock.yaml: tar@7.5.22 (npm)",
      "  GHSA-ph3c-p786-j4rp: node-tar: non-finite PAX size (fixed in 7.5.24)",
    ]);
    const byAlias = entry({ id: "CVE-2026-1" });
    const gone = entry({ id: "GHSA-gone", line: 7 });
    expect(staleExplanations([byAlias, gone], findings)).toEqual([gone]);
  });
});

describe("the advisories check against a lockfile (needs OSV's API)", () => {
  const dir = mkdtempSync(join(tmpdir(), "mostra-advisories-test-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    join(dir, "pnpm-lock.yaml"),
    [
      "lockfileVersion: '9.0'",
      "",
      "importers:",
      "  .:",
      "    dependencies:",
      "      minimist:",
      "        specifier: 0.0.8",
      "        version: 0.0.8",
      "",
      "packages:",
      "  minimist@0.0.8:",
      "    resolution: {integrity: sha512-x}",
      "",
      "snapshots:",
      "  minimist@0.0.8: {}",
      "",
    ].join("\n"),
  );
  const explain = (lines: readonly string[]): void =>
    writeFileSync(join(dir, "osv-scanner.toml"), `${lines.join("\n")}\n`);
  // Dates from the real day: OSV-Scanner judges effectiveUntil by its own clock, never by
  // --today, so a fixed date would turn these tests red the day after it (the review of #334).
  const day = (offset: number): string =>
    new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const TODAY = day(0);
  const UNTIL = day(90);
  const LATE = day(91);
  const explained = (id: string, until = UNTIL): string[] => [
    "[[IgnoredVulns]]",
    `id = "${id}"`,
    `effectiveUntil = ${until}`,
    'reason = "A fixture: the lockfile exists only for this test."',
  ];
  const check = (
    today = TODAY,
    env: NodeJS.ProcessEnv = process.env,
  ): { code: number; output: string } => {
    const result = spawnSync(
      process.execPath,
      [fromRoot("tools/advisories/cli.ts"), "--root", dir, "--today", today],
      { encoding: "utf8", env },
    );
    return { code: result.status ?? 1, output: `${result.stdout}${result.stderr}` };
  };

  it("is red on an advisory neither fixed nor explained, naming it and its fixed version", () => {
    explain(explained("GHSA-vh95-rmgr-6w4m"));
    const result = check();
    expect(result.code).toBe(1);
    expect(result.output).toContain("pnpm-lock.yaml: minimist@0.0.8 (npm)");
    expect(result.output).toContain("GHSA-xvch-5gv4-984h");
    expect(result.output).not.toContain("GHSA-vh95-rmgr-6w4m:");
  });

  it("is green once every advisory is explained, by its ID or an alias", () => {
    explain([...explained("GHSA-vh95-rmgr-6w4m"), "", ...explained("CVE-2021-44906")]);
    const result = check();
    expect(result.output).toContain("✓ advisories");
    expect(result.code).toBe(0);
  });

  it("is red when an explanation runs out, and when one outlives its advisory", () => {
    explain([...explained("GHSA-vh95-rmgr-6w4m"), "", ...explained("CVE-2021-44906")]);
    const late = check(LATE);
    expect(late.code).toBe(1);
    // The policy judges the date as of `--today`; OSV-Scanner itself drops an explanation on the
    // real day after its effectiveUntil, so the advisory is then reported as well.
    expect(late.output).toContain(`its explanation ran out on ${UNTIL}`);
    explain([
      ...explained("GHSA-vh95-rmgr-6w4m"),
      "",
      ...explained("CVE-2021-44906"),
      "",
      ...explained("GHSA-9999-9999-9999"),
    ]);
    const stale = check();
    expect(stale.code).toBe(1);
    expect(stale.output).toContain("Explanations whose advisory no lockfile has any more");
    expect(stale.output).toContain("GHSA-9999-9999-9999");
  });

  it("runs only the pinned scanner: other bytes in its cache are replaced, never run", () => {
    explain(explained("GHSA-vh95-rmgr-6w4m"));
    const cache = join(dir, "cache");
    const { version } = JSON.parse(
      readFileSync(fromRoot("tools/advisories/osv-scanner.json"), "utf8"),
    ) as { version: string };
    const os = { darwin: "darwin", linux: "linux", win32: "windows" }[process.platform as string];
    const arch = { x64: "amd64", arm64: "arm64" }[process.arch as string];
    const name = `osv-scanner_${os}_${arch}${os === "windows" ? ".exe" : ""}`;
    mkdirSync(join(cache, version), { recursive: true });
    // A planted scanner that finds nothing: run, it would turn the check green.
    writeFileSync(join(cache, version, name), "#!/bin/sh\necho '{\"results\":[]}'\n");
    chmodSync(join(cache, version, name), 0o755);
    const result = check(TODAY, { ...process.env, MOSTRA_OSV_SCANNER_CACHE: cache });
    expect(result.code).toBe(1);
    expect(result.output).toContain("GHSA-xvch-5gv4-984h");
  });
});
