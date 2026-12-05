import { isAbsolute, relative } from "node:path";

/**
 * What the `advisories` check judges (MT-10, D191), apart from running OSV-Scanner: the
 * explanations in `osv-scanner.toml` and the scanner's findings. Every advisory OSV knows for a
 * package in a lockfile is either fixed (the lockfile no longer holds an affected version) or
 * explained: an `[[IgnoredVulns]]` entry naming it, with the reason it doesn't reach Mostra's users
 * and the date by which it is reviewed again. An explanation is never open-ended, never for a whole
 * package, and never kept once the advisory it explains is gone.
 */

/** One `[[IgnoredVulns]]` entry of `osv-scanner.toml`. */
export interface Explanation {
  /** The advisory's ID (a GHSA, CVE, RUSTSEC or OSV ID; an alias of it matches too). */
  readonly id: string;
  /** `YYYY-MM-DD`: the explanation stops applying after this day, and the advisory is reported. */
  readonly effectiveUntil: string;
  /** Why the advisory doesn't reach Mostra's users, and what would fix it. */
  readonly reason: string;
  /** The entry's first line in the file, for messages. */
  readonly line: number;
}

/** One advisory against one package version in one lockfile, as OSV-Scanner reports it. */
export interface Finding {
  readonly lockfile: string;
  readonly ecosystem: string;
  readonly name: string;
  readonly version: string;
  readonly id: string;
  readonly aliases: readonly string[];
  readonly summary: string;
  /** The versions OSV names as fixing it, in the order its ranges give them. */
  readonly fixed: readonly string[];
}

/** The longest an explanation may stand before its review: about six months. */
const LONGEST_EXPLANATION_DAYS = 183;

const KEYS = new Set(["id", "effectiveUntil", "reason"]);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A `key = value` line's value: a TOML basic string or a local date, then an optional comment. */
function tomlValue(raw: string): string | undefined {
  const date = /^(\d{4}-\d{2}-\d{2})\s*(#.*)?$/.exec(raw);
  if (date) return date[1];
  const string = /^("(?:[^"\\]|\\.)*")\s*(#.*)?$/.exec(raw);
  if (!string?.[1]) return undefined;
  try {
    return JSON.parse(string[1]) as string;
  } catch {
    return undefined;
  }
}

/**
 * Reads `osv-scanner.toml`. Only what the policy allows is accepted: comments, blank lines and
 * `[[IgnoredVulns]]` tables of `id`, `effectiveUntil` and `reason`, each value on one line. Anything
 * else (a `[[PackageOverrides]]` table, which would hide a whole package, or a key this policy
 * doesn't know) is a problem, so the file stays one explanation per advisory.
 */
export function parseExplanations(text: string): {
  entries: Explanation[];
  problems: string[];
} {
  const entries: Explanation[] = [];
  const problems: string[] = [];
  let current: { line: number; fields: Map<string, string> } | undefined;
  const close = (): void => {
    if (!current) return;
    const { line, fields } = current;
    entries.push({
      id: fields.get("id") ?? "",
      effectiveUntil: fields.get("effectiveUntil") ?? "",
      reason: fields.get("reason") ?? "",
      line,
    });
    current = undefined;
  };
  text.split(/\r?\n/).forEach((rawLine, index) => {
    const line = index + 1;
    const trimmed = rawLine.trim();
    if (trimmed === "" || trimmed.startsWith("#")) return;
    if (trimmed === "[[IgnoredVulns]]") {
      close();
      current = { line, fields: new Map() };
      return;
    }
    const pair = /^([A-Za-z]+)\s*=\s*(.+)$/.exec(trimmed);
    const key = pair?.[1];
    const raw = pair?.[2];
    if (!key || !raw || !current) {
      problems.push(
        `line ${line}: only [[IgnoredVulns]] entries with id, effectiveUntil and reason belong in osv-scanner.toml`,
      );
      return;
    }
    if (!KEYS.has(key)) {
      problems.push(`line ${line}: "${key}" isn't one of id, effectiveUntil and reason`);
      return;
    }
    const value = tomlValue(raw);
    if (value === undefined) {
      problems.push(
        `line ${line}: ${key}'s value must be a one-line "string" or a YYYY-MM-DD date`,
      );
      return;
    }
    if (current.fields.has(key)) problems.push(`line ${line}: ${key} is given twice`);
    current.fields.set(key, value);
  });
  close();
  return { entries, problems };
}

/**
 * The GHSA IDs `osv-scanner.toml` explains, for GitHub's dependency review (`allow-ghsas`): read
 * with the policy's own parser, so every form it accepts is on the list, and nothing when the file
 * has a problem (the review of #334). An npm advisory is explained by its GHSA ID; one explained
 * only by an alias stays refused there, which is the safe side.
 */
export function explainedGhsas(text: string): { ids: string[]; problems: string[] } {
  const { entries, problems } = parseExplanations(text);
  if (problems.length > 0) return { ids: [], problems };
  return {
    ids: entries.map((entry) => entry.id).filter((id) => /^GHSA(-[0-9a-z]{4}){3}$/.test(id)),
    problems,
  };
}

/** Days from `from` to `to`, both `YYYY-MM-DD`. */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * Each explanation's own problems on `today` (`YYYY-MM-DD`): an ID, a reason that says something,
 * a review date that is a real day, not past and no further than {@link LONGEST_EXPLANATION_DAYS},
 * and one entry per advisory.
 */
export function judgeExplanations(entries: readonly Explanation[], today: string): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const where = `line ${entry.line}${entry.id ? ` (${entry.id})` : ""}`;
    if (!entry.id) problems.push(`${where}: an entry without an id`);
    else if (seen.has(entry.id)) problems.push(`${where}: ${entry.id} is explained twice`);
    seen.add(entry.id);
    if (entry.reason.trim().length < 20)
      problems.push(`${where}: give the reason the advisory doesn't reach Mostra's users`);
    if (!DATE.test(entry.effectiveUntil) || Number.isNaN(Date.parse(entry.effectiveUntil))) {
      problems.push(`${where}: give effectiveUntil, the YYYY-MM-DD date it is reviewed by`);
      continue;
    }
    const days = daysBetween(today, entry.effectiveUntil);
    if (days < 0)
      problems.push(
        `${where}: its explanation ran out on ${entry.effectiveUntil}; fix the advisory or review the reason and set a new date`,
      );
    else if (days > LONGEST_EXPLANATION_DAYS)
      problems.push(
        `${where}: ${entry.effectiveUntil} is more than ${LONGEST_EXPLANATION_DAYS} days away; an explanation is reviewed at least twice a year`,
      );
  }
  return problems;
}

/** The fixed versions OSV gives for a vulnerability record, de-duplicated. */
function fixedVersions(vulnerability: OsvVulnerability): string[] {
  const fixed = new Set<string>();
  for (const affected of vulnerability.affected ?? [])
    for (const range of affected.ranges ?? [])
      for (const event of range.events ?? []) if (event.fixed) fixed.add(event.fixed);
  return [...fixed];
}

/** The parts of OSV-Scanner's `--format json` output the check reads. */
export interface OsvScan {
  readonly results?: readonly {
    readonly source: { readonly path: string };
    readonly packages?: readonly {
      readonly package: {
        readonly name: string;
        readonly version: string;
        readonly ecosystem: string;
      };
      readonly vulnerabilities?: readonly OsvVulnerability[];
    }[];
  }[];
}

interface OsvVulnerability {
  readonly id: string;
  readonly aliases?: readonly string[];
  readonly summary?: string;
  readonly affected?: readonly {
    readonly ranges?: readonly { readonly events?: readonly { readonly fixed?: string }[] }[];
  }[];
}

/** Every finding of a scan, with lockfile paths relative to `root`. */
export function findingsOf(scan: OsvScan, root: string): Finding[] {
  const findings: Finding[] = [];
  for (const result of scan.results ?? []) {
    const path = result.source.path;
    const lockfile = (isAbsolute(path) ? relative(root, path) : path).replaceAll("\\", "/");
    for (const { package: pkg, vulnerabilities } of result.packages ?? [])
      for (const vulnerability of vulnerabilities ?? [])
        findings.push({
          lockfile,
          ecosystem: pkg.ecosystem,
          name: pkg.name,
          version: pkg.version,
          id: vulnerability.id,
          aliases: vulnerability.aliases ?? [],
          summary: vulnerability.summary ?? "",
          fixed: fixedVersions(vulnerability),
        });
  }
  return findings;
}

/**
 * The explanations no advisory of `everything` (a scan without them) matches by ID or alias: the
 * advisory is fixed or withdrawn, so the explanation goes too.
 */
export function staleExplanations(
  entries: readonly Explanation[],
  everything: readonly Finding[],
): Explanation[] {
  const known = new Set(everything.flatMap((finding) => [finding.id, ...finding.aliases]));
  return entries.filter((entry) => entry.id && !known.has(entry.id));
}

/** One line per finding, grouped by package version, for the check's failure message. */
export function describeFindings(findings: readonly Finding[]): string[] {
  const byPackage = new Map<string, Finding[]>();
  for (const finding of findings) {
    const key = `${finding.lockfile}: ${finding.name}@${finding.version} (${finding.ecosystem})`;
    byPackage.set(key, [...(byPackage.get(key) ?? []), finding]);
  }
  const lines: string[] = [];
  for (const [key, list] of [...byPackage].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(key);
    for (const finding of list)
      lines.push(
        `  ${finding.id}: ${finding.summary}${finding.fixed.length > 0 ? ` (fixed in ${finding.fixed.join(", ")})` : " (no fixed version)"}`,
      );
  }
  return lines;
}
