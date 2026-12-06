/**
 * The registry (DATA_MODEL §2, §3): which artifacts and versions exist, which source path each
 * artifact is bound to, and the content-addressed version store on disk. The publish module
 * commits a version through {@link Registry.commit}, one ledger transaction that resolves the
 * artifact's identity, inserts the version, binds the source and appends the events
 * (ARCHITECTURE §3 step 6). `artifact/list` and `artifact/get` read through it.
 */
import {
  type ArtifactDetail,
  type ArtifactManifest,
  type ArtifactRef,
  type ArtifactSummary,
  createDiagnostic,
  RpcError,
  type SubmissionPolicy,
  type VersionSummary,
} from "@mostra/protocol";
import type { Faults } from "../faults.ts";
import { appendEvent, policyInForce } from "../interaction/index.ts";
import { type Ledger, type LedgerDb, type RequestKey, recordResult } from "../ledger/index.ts";
import { openVersionStore, type VersionStore } from "./store.ts";

export { fsyncPath, removeTree, type VersionStore } from "./store.ts";

interface ArtifactRow {
  id: string;
  title: string;
  family: string | null;
  links_json: string;
  policy_json: string | null;
  policy_chosen_json: string | null;
  created_at: string;
  latest_version_id: string | null;
}

interface VersionRow {
  id: string;
  artifact_id: string;
  number: number;
  source_digest: string;
  env_digest: string;
  output_digest: string;
  manifest_json: string;
  forced_codes_json: string | null;
  published_at: string;
  verify_json?: string | null;
  /** When gc collected its files (D140), from `version_collected`; absent or null otherwise. */
  collected_at?: string | null;
}

/** Version rows with their collection, if any (D140 item 14). */
const VERSION_ROWS =
  "SELECT version.*, (SELECT collected_at FROM version_collected WHERE version_id = version.id) AS collected_at FROM version";

/** A version to commit (ARCHITECTURE §3 step 6). */
export interface VersionCommit {
  /** The artifact the publish resolved before building. */
  readonly artifactId: string;
  /**
   * The real path of the source (D51); absent for a version imported from a bundle (RM-01),
   * which binds no path in this home.
   */
  readonly bindingPath: string | undefined;
  /**
   * The number a new version takes when the artifact has no version of that number yet: an
   * imported bundle keeps its number (RM-01, D165 item 3). Absent: the next number.
   */
  readonly number?: number;
  /** The manifest's `id`, when it has one. */
  readonly manifestId: string | undefined;
  readonly versionId: string;
  readonly sourceDigest: string;
  readonly envDigest: string;
  /** Absent when the version already exists (a reuse). */
  readonly outputDigest: string | undefined;
  readonly manifest: ArtifactManifest;
  /** The policy this publish names; it sticks for later publishes that name none (D102). */
  readonly policy: SubmissionPolicy | undefined;
  /** The home's policy (`HomeConfig.submission`, D102). */
  readonly homePolicy?: SubmissionPolicy | undefined;
  readonly forcedCodes: readonly string[];
  /**
   * What verify found for this version (D138 item 4): `pass` only when its verdict had no error
   * and nothing was forced. Absent when no verify ran (a reuse, a repair).
   */
  readonly verify?: { readonly status: "pass" | "fail"; readonly verifyRevision: string };
  /**
   * Whether `path` still claims `artifactId` in its manifest (D51): a moved source no longer does,
   * a copy still does. Runs inside the transaction, so it must be synchronous.
   */
  readonly stillClaims: (path: string, artifactId: string) => boolean;
  /** Test fault points: `publish:in-commit` runs inside the transaction, before it commits. */
  readonly faults?: Faults;
  /**
   * The publish's `requestId` (H-03): its receipt is recorded in the same transaction, so a retry
   * after any crash replays exactly what the first attempt committed.
   */
  readonly request?: RequestKey | undefined;
  /** Runs inside the transaction, after the version and the binding are written. */
  readonly inTransaction?: (db: LedgerDb) => void;
}

/** What a commit recorded. */
export interface CommittedVersion {
  readonly version: number;
  /** The cursor of the version's `version.published` event. */
  readonly cursor: string;
  readonly reused: boolean;
}

/** The registry of one home. */
export interface Registry {
  readonly store: VersionStore;
  /**
   * The artifact a source would publish as, before building (D51): the manifest's `id`, else the
   * artifact its path is bound to, else a new one. {@link Registry.commit} checks it again.
   */
  identityFor(bindingPath: string, manifestId: string | undefined, generate: () => string): string;
  /** The artifact a source path is bound to, if any (D51). */
  artifactAt(bindingPath: string): string | undefined;
  /** The newest version of an artifact whose recorded verdict passed (D138 item 4). */
  passedVersion(artifactId: string): string | undefined;
  /** The version row of `versionId`, if it was committed. */
  hasVersion(versionId: string): boolean;
  /** Whether this home has the artifact `artifactId`, published here or imported (MT-08). */
  hasArtifact(artifactId: string): boolean;
  /** Commits a version in one ledger transaction. Throws `MOSTRA_PUBLISH_ID_CONFLICT` for a copied ID. */
  commit(input: VersionCommit): CommittedVersion;
  /** The source path an artifact was last published from. */
  sourceOf(artifactId: string): string | undefined;
  /** One committed version: its artifact, number, output digest and manifest (WP-08's workers). */
  version(versionId: string):
    | {
        readonly artifactId: string;
        readonly number: number;
        readonly outputDigest: string;
        readonly manifest: ArtifactManifest;
        /** The error codes `--force` recorded when it was published (D41). */
        readonly forcedCodes: readonly string[];
        /** The verdict it was published on (D138 item 4); absent before verify existed. */
        readonly verify?: { readonly status: "pass" | "fail"; readonly verifyRevision: string };
      }
    | undefined;
  /** Every artifact's latest version, by artifact ID. */
  latestVersions(): ReadonlyMap<string, string>;
  list(filter?: { readonly family?: string }): ArtifactSummary[];
  /** One artifact in full; `MOSTRA_ARTIFACT_NOT_FOUND` when unknown. */
  get(ref: ArtifactRef): ArtifactDetail;
  /** Removes staging, and version directories and snapshots without a ledger row (FAILURE_MODEL §3). */
  recover(): Promise<{ readonly versions: string[]; readonly snapshots: string[] }>;
}

function conflict(message: string): RpcError {
  return new RpcError(createDiagnostic("MOSTRA_PUBLISH_ID_CONFLICT", { message }));
}

function notFound(message: string): RpcError {
  return new RpcError(createDiagnostic("MOSTRA_ARTIFACT_NOT_FOUND", { message }));
}

const versionSummary = (row: VersionRow): VersionSummary => {
  const forced = row.forced_codes_json ? (JSON.parse(row.forced_codes_json) as string[]) : [];
  return {
    id: row.id,
    number: row.number,
    publishedAt: row.published_at,
    sourceDigest: row.source_digest,
    envDigest: row.env_digest,
    outputDigest: row.output_digest,
    ...(forced.length > 0 ? { forcedDiagnostics: forced } : {}),
    ...(row.collected_at ? { collected: row.collected_at } : {}),
  };
};

/** Opens the registry over a home's ledger and version store. */
export async function openRegistry(options: {
  readonly home: string;
  readonly ledger: Ledger;
}): Promise<Registry> {
  const { ledger } = options;
  const store = await openVersionStore(options.home);

  const boundArtifact = (db: LedgerDb, path: string): string | undefined =>
    db.get<{ artifact_id: string }>("SELECT artifact_id FROM source_binding WHERE path = ?", path)
      ?.artifact_id;

  const summary = (
    db: LedgerDb,
    row: ArtifactRow,
  ): { summary: ArtifactSummary; latest: VersionRow | undefined } => {
    const latest = row.latest_version_id
      ? db.get<VersionRow>(`${VERSION_ROWS} WHERE id = ?`, row.latest_version_id)
      : undefined;
    const manifest = latest ? (JSON.parse(latest.manifest_json) as ArtifactManifest) : undefined;
    const source = db.get<{ path: string }>(
      "SELECT path FROM source_binding WHERE artifact_id = ? ORDER BY bound_at DESC, path LIMIT 1",
      row.id,
    )?.path;
    const result: ArtifactSummary = {
      id: row.id,
      title: row.title,
      ...(manifest?.description !== undefined ? { description: manifest.description } : {}),
      ...(row.family !== null ? { family: row.family } : {}),
      links: JSON.parse(row.links_json) as ArtifactSummary["links"],
      mode: manifest?.mode ?? "spa",
      ...(row.policy_json ? { policy: JSON.parse(row.policy_json) as SubmissionPolicy } : {}),
      ...(source !== undefined ? { source } : {}),
      createdAt: row.created_at,
      ...(latest ? { latestVersion: versionSummary(latest) } : {}),
    };
    return { summary: result, latest };
  };

  return {
    store,
    identityFor(bindingPath, manifestId, generate) {
      if (manifestId !== undefined) return manifestId;
      return ledger.read((db) => boundArtifact(db, bindingPath)) ?? generate();
    },
    artifactAt(bindingPath) {
      return ledger.read((db) => boundArtifact(db, bindingPath));
    },
    passedVersion(artifactId) {
      return ledger.read(
        (db) =>
          db.get<{ id: string }>(
            "SELECT id FROM version WHERE artifact_id = ? AND json_extract(verify_json, '$.status') = 'pass' ORDER BY number DESC LIMIT 1",
            artifactId,
          )?.id,
      );
    },
    hasVersion(versionId) {
      return ledger.read(
        (db) => db.get("SELECT 1 FROM version WHERE id = ?", versionId) !== undefined,
      );
    },
    hasArtifact(artifactId) {
      return ledger.read(
        (db) => db.get("SELECT 1 FROM artifact WHERE id = ?", artifactId) !== undefined,
      );
    },
    commit(input) {
      return ledger.write((db) => {
        const now = new Date().toISOString();
        // Identity (D51): the manifest's id wins; a path bound elsewhere follows it; a moved source
        // rebinds; a copy that still claims the id is a conflict.
        if (input.manifestId !== undefined && input.bindingPath !== undefined) {
          const others = db.all<{ path: string }>(
            "SELECT path FROM source_binding WHERE artifact_id = ? AND path != ?",
            input.manifestId,
            input.bindingPath,
          );
          for (const { path } of others) {
            if (input.stillClaims(path, input.manifestId)) {
              throw conflict(
                `${input.bindingPath} and ${path} both claim the artifact ID ${input.manifestId}.`,
              );
            }
            db.run("DELETE FROM source_binding WHERE path = ?", path);
          }
        }
        const resolved =
          input.manifestId ??
          (input.bindingPath === undefined ? undefined : boundArtifact(db, input.bindingPath)) ??
          input.artifactId;
        if (resolved !== input.artifactId) {
          throw new RpcError(
            createDiagnostic("MOSTRA_PUBLISH_SOURCE_CHANGED", {
              message: `The artifact ${input.bindingPath} belongs to changed while it was being published.`,
            }),
          );
        }

        let artifact = db.get<ArtifactRow>("SELECT * FROM artifact WHERE id = ?", input.artifactId);
        if (!artifact) {
          db.run(
            "INSERT INTO artifact (id, title, family, links_json, policy_json, created_at, latest_version_id) VALUES (?, ?, ?, ?, ?, ?, NULL)",
            input.artifactId,
            input.manifest.title,
            input.manifest.family ?? null,
            JSON.stringify(input.manifest.links ?? []),
            null,
            now,
          );
          appendEvent(db, {
            artifactId: input.artifactId,
            type: "artifact.created",
            payload: { title: input.manifest.title, family: input.manifest.family ?? null },
          });
          artifact = db.get<ArtifactRow>(
            "SELECT * FROM artifact WHERE id = ?",
            input.artifactId,
          ) as ArtifactRow;
        }

        const existing = db.get<VersionRow>("SELECT * FROM version WHERE id = ?", input.versionId);
        let number: number;
        let cursor: string | undefined;
        if (existing) {
          number = existing.number;
          // Publishing a collected version's exact source restored its files (D140 item 14).
          db.run("DELETE FROM version_collected WHERE version_id = ?", input.versionId);
          if (artifact.latest_version_id === input.versionId) {
            cursor = db
              .get<{ cursor: number }>(
                "SELECT MAX(cursor) AS cursor FROM event WHERE artifact_id = ? AND type = 'version.published' AND json_extract(payload_json, '$.versionId') = ?",
                input.artifactId,
                input.versionId,
              )
              ?.cursor?.toString();
          }
        } else {
          if (input.outputDigest === undefined)
            throw new Error("A new version needs its output digest.");
          const free =
            input.number !== undefined &&
            db.get(
              "SELECT 1 FROM version WHERE artifact_id = ? AND number = ?",
              input.artifactId,
              input.number,
            ) === undefined;
          number =
            free && input.number !== undefined
              ? input.number
              : (db.get<{ next: number }>(
                  "SELECT COALESCE(MAX(number), 0) + 1 AS next FROM version WHERE artifact_id = ?",
                  input.artifactId,
                )?.next ?? 1);
          db.run(
            "INSERT INTO version (id, artifact_id, number, source_digest, env_digest, output_digest, manifest_json, forced_codes_json, published_at, verify_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            input.versionId,
            input.artifactId,
            number,
            input.sourceDigest,
            input.envDigest,
            input.outputDigest,
            JSON.stringify(input.manifest),
            input.forcedCodes.length > 0 ? JSON.stringify(input.forcedCodes) : null,
            now,
            input.verify ? JSON.stringify(input.verify) : null,
          );
        }
        if (cursor === undefined) {
          // A new version, or an earlier one published again: it becomes the latest (D09).
          cursor = appendEvent(db, {
            artifactId: input.artifactId,
            type: "version.published",
            payload: {
              versionId: input.versionId,
              number,
              forcedCodes: [...input.forcedCodes],
              ...(existing ? { republished: true } : {}),
            },
          });
        }
        const manifest = existing
          ? (JSON.parse(existing.manifest_json) as ArtifactManifest)
          : input.manifest;
        // D102: the policy in force, resolved at each publish and stored: this publish's policy, or
        // the one an earlier publish chose, then the home's, then the manifest's request.
        const chosen =
          input.policy ??
          (artifact.policy_chosen_json === null
            ? undefined
            : (JSON.parse(artifact.policy_chosen_json) as SubmissionPolicy));
        const policy = policyInForce(chosen, input.homePolicy, manifest.submission);
        db.run(
          "UPDATE artifact SET title = ?, family = ?, links_json = ?, policy_json = ?, policy_chosen_json = ?, latest_version_id = ? WHERE id = ?",
          manifest.title,
          manifest.family ?? null,
          JSON.stringify(manifest.links ?? []),
          JSON.stringify(policy),
          chosen === undefined ? null : JSON.stringify(chosen),
          input.versionId,
          input.artifactId,
        );
        if (input.bindingPath !== undefined) {
          db.run(
            "INSERT INTO source_binding (path, artifact_id, bound_at) VALUES (?, ?, ?) ON CONFLICT(path) DO UPDATE SET artifact_id = excluded.artifact_id, bound_at = excluded.bound_at",
            input.bindingPath,
            input.artifactId,
            now,
          );
        }
        input.inTransaction?.(db);
        const committed = { version: number, cursor, reused: existing !== undefined };
        if (input.request !== undefined) {
          const receipt = {
            artifactId: input.artifactId,
            versionId: input.versionId,
            ...committed,
            ...(input.forcedCodes.length > 0 ? { forcedDiagnostics: [...input.forcedCodes] } : {}),
          };
          recordResult(db, input.request, receipt);
        }
        input.faults?.at("publish:in-commit");
        return committed;
      });
    },
    version(versionId) {
      return ledger.read((db) => {
        const row = db.get<VersionRow>("SELECT * FROM version WHERE id = ?", versionId);
        return row
          ? {
              artifactId: row.artifact_id,
              number: row.number,
              outputDigest: row.output_digest,
              manifest: JSON.parse(row.manifest_json) as ArtifactManifest,
              forcedCodes: row.forced_codes_json
                ? (JSON.parse(row.forced_codes_json) as string[])
                : [],
              ...(row.verify_json
                ? {
                    verify: JSON.parse(row.verify_json) as {
                      status: "pass" | "fail";
                      verifyRevision: string;
                    },
                  }
                : {}),
            }
          : undefined;
      });
    },
    latestVersions() {
      return ledger.read(
        (db) =>
          new Map(
            db
              .all<{ id: string; latest_version_id: string }>(
                "SELECT id, latest_version_id FROM artifact WHERE latest_version_id IS NOT NULL",
              )
              .map((row) => [row.id, row.latest_version_id]),
          ),
      );
    },
    sourceOf(artifactId) {
      return ledger.read(
        (db) =>
          db.get<{ path: string }>(
            "SELECT path FROM source_binding WHERE artifact_id = ? ORDER BY bound_at DESC, path LIMIT 1",
            artifactId,
          )?.path,
      );
    },
    list(filter = {}) {
      return ledger.read((db) => {
        const rows = db.all<ArtifactRow & { published_at: string }>(
          `SELECT artifact.*, version.published_at FROM artifact
           JOIN version ON version.id = artifact.latest_version_id
           ${filter.family !== undefined ? "WHERE artifact.family = ?" : ""}
           ORDER BY (SELECT MAX(cursor) FROM event
                     WHERE event.artifact_id = artifact.id AND event.type = 'version.published') DESC,
                    artifact.id`,
          ...(filter.family !== undefined ? [filter.family] : []),
        );
        return rows.map((row) => summary(db, row).summary);
      });
    },
    get(ref) {
      return ledger.read((db) => {
        const id =
          "artifactId" in ref ? ref.artifactId : (boundArtifact(db, ref.path) ?? undefined);
        const row =
          id === undefined
            ? undefined
            : db.get<ArtifactRow>("SELECT * FROM artifact WHERE id = ?", id);
        if (!row) {
          throw notFound(
            "artifactId" in ref
              ? `No artifact ${ref.artifactId} was published in this home.`
              : `No artifact was published from ${ref.path} in this home.`,
          );
        }
        const { summary: base, latest } = summary(db, row);
        const versions = db
          .all<VersionRow>(`${VERSION_ROWS} WHERE artifact_id = ? ORDER BY number DESC`, row.id)
          .map(versionSummary);
        return {
          ...base,
          manifest: latest
            ? (JSON.parse(latest.manifest_json) as ArtifactManifest)
            : { title: row.title },
          versions,
        };
      });
    },
    async recover() {
      const known = ledger.read((db) => ({
        // A collected version's files are what gc removes; one an interrupted gc left behind goes
        // now (D140 item 14).
        versions: new Set(
          db
            .all<{ id: string }>(
              "SELECT id FROM version WHERE id NOT IN (SELECT version_id FROM version_collected)",
            )
            .map((row) => row.id),
        ),
        snapshots: new Set(
          db
            .all<{ artifact_id: string; source_digest: string }>(
              "SELECT artifact_id, source_digest FROM version WHERE id NOT IN (SELECT version_id FROM version_collected)",
            )
            .map((row) => `${row.artifact_id}/${row.source_digest}.tar.zst`),
        ),
      }));
      return store.sweep(known);
    },
  };
}
