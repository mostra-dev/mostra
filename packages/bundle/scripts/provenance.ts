#!/usr/bin/env node
/**
 * The release's provenance, attached to the GitHub release (MT-10, D191). The release workflow
 * attests the six bundle archives in one SLSA build provenance attestation (`actions/attest`), which
 * GitHub keeps in its attestation store; this writes that attestation's Sigstore bundle into the
 * release's assets as `mostra-<version>.intoto.jsonl`, one bundle per line, so the provenance travels
 * with the release (OpenSSF Scorecard's Signed-Releases check reads `*.intoto.jsonl` assets) and
 * anyone can check an archive against it offline:
 *
 *   gh attestation verify mostra-<version>-<platform>.tar.gz --repo mostra-dev/mostra \
 *     --bundle mostra-<version>.intoto.jsonl
 *
 *   node packages/bundle/scripts/provenance.ts --bundle <attestation bundle> --assets <dir> [--version <v>]
 *
 * It refuses a bundle that isn't a DSSE-signed in-toto statement of SLSA provenance, or whose
 * subjects aren't exactly the archives `SHA256SUMS` in `--assets` lists, with those digests.
 *
 * Only `node:` imports: this runs in the job that holds the release's OIDC token.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

/** The predicate the release's attestation carries. */
const SLSA_PROVENANCE = "https://slsa.dev/provenance/v1";

/** The asset's name for a version. */
export const provenanceName = (version: string): string => `mostra-${version}.intoto.jsonl`;

interface Statement {
  readonly _type?: string;
  readonly predicateType?: string;
  readonly subject?: readonly { readonly name?: string; readonly digest?: { sha256?: string } }[];
}

/** The archives `SHA256SUMS` lists, by name. */
export function archivesOf(sums: string): Map<string, string> {
  const archives = new Map<string, string>();
  for (const line of sums.split("\n")) {
    const match = /^([0-9a-f]{64}) [ *]?(\S+\.tar\.gz)$/.exec(line.trim());
    if (match?.[1] && match[2]) archives.set(match[2], match[1]);
  }
  return archives;
}

/**
 * The attestation bundles of `text` (one JSON document, or JSON lines), each checked: a Sigstore
 * bundle whose DSSE envelope holds an in-toto statement of SLSA provenance. Returns the bundles as
 * JSON lines and every problem found; the subjects, together, must be exactly `archives`.
 */
export function provenanceLines(
  text: string,
  archives: ReadonlyMap<string, string>,
): { lines: string[]; problems: string[] } {
  const problems: string[] = [];
  const trimmed = text.trim();
  let documents: unknown[];
  try {
    documents =
      trimmed.startsWith("{") && !trimmed.includes("\n{")
        ? [JSON.parse(trimmed)]
        : trimmed
            .split("\n")
            .filter(Boolean)
            .map((line) => JSON.parse(line));
  } catch (error) {
    return {
      lines: [],
      problems: [`the attestation bundle isn't JSON: ${(error as Error).message}`],
    };
  }
  if (documents.length === 0) problems.push("the attestation bundle is empty");
  const subjects = new Map<string, string>();
  for (const [index, document] of documents.entries()) {
    const bundle = document as {
      mediaType?: string;
      dsseEnvelope?: { payloadType?: string; payload?: string; signatures?: unknown[] };
      verificationMaterial?: unknown;
    };
    const where = `bundle ${index + 1}`;
    if (!bundle.mediaType?.startsWith("application/vnd.dev.sigstore.bundle"))
      problems.push(`${where} isn't a Sigstore bundle (mediaType ${bundle.mediaType})`);
    if (!bundle.verificationMaterial) problems.push(`${where} has no verification material`);
    const envelope = bundle.dsseEnvelope;
    if (envelope?.payloadType !== "application/vnd.in-toto+json" || !envelope.payload) {
      problems.push(`${where} holds no in-toto statement`);
      continue;
    }
    if (!Array.isArray(envelope.signatures) || envelope.signatures.length === 0)
      problems.push(`${where}'s statement isn't signed`);
    let statement: Statement;
    try {
      statement = JSON.parse(Buffer.from(envelope.payload, "base64").toString("utf8")) as Statement;
    } catch {
      problems.push(`${where}'s statement isn't JSON`);
      continue;
    }
    if (statement.predicateType !== SLSA_PROVENANCE)
      problems.push(`${where} is a ${statement.predicateType} statement, not SLSA provenance`);
    for (const subject of statement.subject ?? [])
      if (subject.name && subject.digest?.sha256) subjects.set(subject.name, subject.digest.sha256);
  }
  for (const [name, digest] of archives) {
    const attested = subjects.get(name);
    if (!attested) problems.push(`${name} isn't a subject of the provenance`);
    else if (attested !== digest)
      problems.push(`${name} is attested as ${attested}, but SHA256SUMS has ${digest}`);
  }
  for (const name of subjects.keys())
    if (!archives.has(name))
      problems.push(`the provenance names ${name}, which isn't a release archive`);
  if (archives.size === 0) problems.push("SHA256SUMS lists no archive");
  return { lines: documents.map((document) => JSON.stringify(document)), problems };
}

if (import.meta.main) {
  const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
  const { values } = parseArgs({
    options: {
      bundle: { type: "string" },
      assets: { type: "string" },
      version: { type: "string" },
    },
    strict: true,
  });
  const fail = (message: string): never => {
    console.error(`✗ provenance: ${message}`);
    process.exit(1);
  };
  if (!values.bundle || !values.assets) fail("--bundle and --assets are required.");
  const version =
    values.version ??
    (
      JSON.parse(readFileSync(join(ROOT, "packages", "sdk", "package.json"), "utf8")) as {
        version: string;
      }
    ).version;
  const assets = resolve(values.assets as string);
  const archives = archivesOf(readFileSync(join(assets, "SHA256SUMS"), "utf8"));
  const { lines, problems } = provenanceLines(
    readFileSync(values.bundle as string, "utf8"),
    archives,
  );
  if (problems.length > 0) fail(problems.join("; "));
  const file = join(assets, provenanceName(version));
  writeFileSync(file, `${lines.join("\n")}\n`);
  console.log(
    `✓ ${file}: SLSA provenance of the ${archives.size} archives, ${lines.length} bundle(s)`,
  );
}
