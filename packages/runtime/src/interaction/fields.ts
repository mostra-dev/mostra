/**
 * Fields and documents (D22, D52, D63, D106; ARCHITECTURE §6). A document is a viewer's draft or
 * an artifact's shared state: a map from field ID to value, each field carrying the document
 * revision that last wrote it, under a revision that only grows. A mutation applies its ops
 * together: an op whose field changed after the mutation's base revision is a conflict and leaves
 * the field alone, the others apply under one new revision, and the result is recorded under the
 * mutation's ID so a retry replays it.
 */
import { createHash } from "node:crypto";
import {
  type Actor,
  canonicalJson,
  createDiagnostic,
  FIELD_OPTIONS_MAX_BYTES,
  type FieldConflict,
  type FieldOp,
  type FieldOption,
  type FieldScope,
  type FieldState,
  isFieldId,
  MutationId,
  type MutationResult,
  RpcError,
} from "@mostra/protocol";
import type { Ledger, LedgerDb } from "../ledger/index.ts";
import { appendEvent } from "./events.ts";
import { localViewerId } from "./viewers.ts";

/** The largest field value, as UTF-8 JSON (DATA_MODEL §5). */
export const FIELD_VALUE_MAX_BYTES: number = 1024 * 1024;

/** The largest document: every live field value together (DATA_MODEL §5). */
export const DOCUMENT_MAX_BYTES: number = 16 * 1024 * 1024;

/** A `document` row. */
export interface DocumentRow {
  readonly id: number;
  readonly artifact_id: string;
  readonly scope: FieldScope;
  readonly viewer_id: string | null;
  readonly revision: number;
  readonly epoch: number;
  readonly size: number;
}

/** A `field` row. */
export interface FieldRow {
  readonly document_id: number;
  readonly field_id: string;
  readonly value_json: string;
  readonly deleted: number;
  readonly field_rev: number;
  readonly updated_by_json: string | null;
  readonly updated_at: string;
  readonly sensitive: number;
  readonly label: string | null;
  readonly required: number | null;
  /** The number of the version whose view last wrote the field (D109); null for agents and hosts. */
  readonly version_number: number | null;
  /** The options its value is chosen from, as JSON (`FieldOption[]`), when it names them. */
  readonly options_json: string | null;
}

/**
 * The document for an artifact's state (`viewerId` null) or a viewer's draft, created when
 * `create` is set and it doesn't exist yet.
 */
export function documentFor(
  db: LedgerDb,
  artifactId: string,
  viewerId: string | null,
  create: true,
): DocumentRow;
export function documentFor(
  db: LedgerDb,
  artifactId: string,
  viewerId: string | null,
  create?: false,
): DocumentRow | undefined;
export function documentFor(
  db: LedgerDb,
  artifactId: string,
  viewerId: string | null,
  create = false,
): DocumentRow | undefined {
  const find = (): DocumentRow | undefined =>
    viewerId === null
      ? db.get<DocumentRow>(
          "SELECT * FROM document WHERE artifact_id = ? AND scope = 'artifact'",
          artifactId,
        )
      : db.get<DocumentRow>(
          "SELECT * FROM document WHERE artifact_id = ? AND scope = 'viewer' AND viewer_id = ?",
          artifactId,
          viewerId,
        );
  const found = find();
  if (found || !create) return found;
  db.run(
    "INSERT INTO document (artifact_id, scope, viewer_id) VALUES (?, ?, ?)",
    artifactId,
    viewerId === null ? "artifact" : "viewer",
    viewerId,
  );
  return find() as DocumentRow;
}

/** A live field as the wire carries it. */
export function fieldState(row: FieldRow): FieldState {
  return {
    value: JSON.parse(row.value_json) as unknown,
    revision: String(row.field_rev),
    ...(row.updated_by_json !== null
      ? { updatedBy: JSON.parse(row.updated_by_json) as Actor }
      : {}),
    updatedAt: row.updated_at,
    ...(row.label !== null ? { label: row.label } : {}),
    ...(row.required !== null ? { required: row.required === 1 } : {}),
    ...(row.sensitive === 1 ? { sensitive: true } : {}),
    ...(row.options_json !== null
      ? { options: JSON.parse(row.options_json) as FieldOption[] }
      : {}),
  };
}

/**
 * A document's live fields (deleted ones left out), by ID. A draft field the page's version
 * doesn't cover is still live: orphans are derived per view, never stored (D109).
 */
export function liveFields(
  db: LedgerDb,
  documentId: number | undefined,
): Record<string, FieldState> {
  if (documentId === undefined) return {};
  const rows = db.all<FieldRow>(
    "SELECT * FROM field WHERE document_id = ? AND deleted = 0 ORDER BY field_id",
    documentId,
  );
  return Object.fromEntries(rows.map((row) => [row.field_id, fieldState(row)]));
}

/** What a mutation needs besides its ops. */
export interface MutationInput {
  readonly artifactId: string;
  readonly scope: FieldScope;
  /** The draft's viewer, for `scope: "viewer"`. */
  readonly viewerId?: string;
  readonly mutationId: string;
  /** The revision the writer last saw; absent writes unconditionally (agents and hosts, D106). */
  readonly baseRevision?: number;
  readonly ops: readonly FieldOp[];
  readonly actor: Actor;
  /** The view a viewer's mutation came from, recorded as its cause. */
  readonly viewId?: string;
  /** The number of that view's version, recorded on each field it writes (D109). */
  readonly versionNumber?: number;
  /** The submit channel a choice came through (D40, D108), recorded as its cause. */
  readonly channel?: "shell" | "artifact";
  /**
   * What the artifact's drafts may hold together, in bytes (MT-08; a hosted home's bound): a draft
   * write that would take them past it is refused, one that shrinks a draft never is.
   */
  readonly draftBytesMax?: number;
  /**
   * `digest`: a draft's change event names each field and its value's SHA-256, never the value
   * (MT-08; a hosted home's): a page rewriting a field grows its draft, not its event log.
   */
  readonly draftEventValues?: "digest";
}

/** A draft write past the drafts' bound (MT-08). */
function draftsFull(max: number): RpcError {
  return new RpcError(
    createDiagnostic("MOSTRA_REMOTE_STORAGE_FULL", {
      message: `This page's drafts hold ${max} bytes together, the most this server keeps for one page (draftBytesPerArtifact); this change would keep more.`,
    }),
  );
}

/** What {@link applyMutation} did, for the caller's follow-ups (mirrors, streams). */
export interface MutationOutcome {
  readonly result: MutationResult;
  /** Whether the document changed (a new revision committed). */
  readonly changed: boolean;
  /** Whether the result was replayed from an earlier attempt. */
  readonly replayed: boolean;
}

function invalid(message: string): RpcError {
  return new RpcError(createDiagnostic("MOSTRA_HOST_INVALID_PARAMS", { message }), -32602);
}

function tooLarge(message: string): RpcError {
  return new RpcError(createDiagnostic("MOSTRA_FIELD_TOO_LARGE", { message }));
}

/** Checks the ops before anything is read: IDs, one change each, JSON values within limits. */
function checkOps(ops: readonly FieldOp[]): Map<string, string | undefined> {
  if (ops.length === 0) throw invalid("A mutation needs at least one op.");
  const encoded = new Map<string, string | undefined>();
  for (const op of ops) {
    if (!isFieldId(op.id)) {
      throw new RpcError(
        createDiagnostic("MOSTRA_FIELD_ID_INVALID", {
          message: `${JSON.stringify(op.id).slice(0, 80)} isn't a field ID.`,
        }),
      );
    }
    if (encoded.has(op.id)) throw invalid(`The field ${op.id} appears twice in one mutation.`);
    const deletes = op.delete === true;
    if (deletes === (op.value !== undefined)) {
      throw invalid(`The op for ${op.id} needs exactly one of value and delete.`);
    }
    if (deletes) {
      encoded.set(op.id, undefined);
      continue;
    }
    let json: string;
    try {
      // The canonical form checks it is JSON that I-JSON can hold; the stored text keeps the
      // writer's order, which reads back as the same value.
      canonicalJson(op.value);
      json = JSON.stringify(op.value);
    } catch {
      throw invalid(`The value of ${op.id} isn't JSON.`);
    }
    if (Buffer.byteLength(json, "utf8") > FIELD_VALUE_MAX_BYTES) {
      throw tooLarge(`The value of ${op.id} is larger than 1 MiB of JSON.`);
    }
    if (
      op.options !== undefined &&
      Buffer.byteLength(JSON.stringify(op.options), "utf8") > FIELD_OPTIONS_MAX_BYTES
    ) {
      throw tooLarge(`The options of ${op.id} are larger than 64 KiB of JSON.`);
    }
    encoded.set(op.id, json);
  }
  return encoded;
}

/** The digest a mutation ID is recorded with: everything the mutation asked, as canonical JSON. */
function mutationDigest(input: MutationInput): string {
  return createHash("sha256")
    .update(
      canonicalJson({
        artifactId: input.artifactId,
        scope: input.scope,
        viewerId: input.viewerId ?? null,
        baseRevision: input.baseRevision ?? null,
        ops: input.ops,
      }),
    )
    .digest("hex");
}

function conflictOf(row: FieldRow): FieldConflict {
  return {
    id: row.field_id,
    revision: String(row.field_rev),
    ...(row.deleted === 1 ? { deleted: true as const } : { value: JSON.parse(row.value_json) }),
    ...(row.updated_by_json !== null
      ? { updatedBy: JSON.parse(row.updated_by_json) as Actor }
      : {}),
    updatedAt: row.updated_at,
  };
}

/**
 * The result a mutation ID recorded, when this exact mutation was applied before, or `undefined`
 * for a new one; the same ID with other contents is `MOSTRA_FIELD_MUTATION_ID_REUSED` (D106).
 * Callers check it before any other rule, so a retry of a committed mutation always replays.
 */
export function replayedMutation(db: LedgerDb, input: MutationInput): MutationResult | undefined {
  const recorded = db.get<{ params_digest: string; result_json: string }>(
    "SELECT params_digest, result_json FROM mutation WHERE id = ?",
    input.mutationId,
  );
  if (!recorded) return undefined;
  if (recorded.params_digest !== mutationDigest(input)) {
    throw new RpcError(
      createDiagnostic("MOSTRA_FIELD_MUTATION_ID_REUSED", {
        message: `The mutation ID ${input.mutationId} was used for another change.`,
      }),
    );
  }
  return JSON.parse(recorded.result_json) as MutationResult;
}

/**
 * Applies a mutation inside the caller's write transaction (D22, IN-01, LL-01). The mutation ID
 * replays its recorded result; the same ID with other contents is
 * `MOSTRA_FIELD_MUTATION_ID_REUSED`. Each changed field takes the new revision; each conflict
 * names what the field holds now. Changes append `draft.changed` or `state.changed`, conflicts
 * `draft.conflict` or `state.conflict`, with sensitive values left out (D52).
 */
export function applyMutation(db: LedgerDb, input: MutationInput): MutationOutcome {
  if ((input.scope === "viewer") !== (input.viewerId !== undefined)) {
    throw new Error("A draft mutation names its viewer, and only a draft mutation does.");
  }
  const encoded = checkOps(input.ops);
  const digest = mutationDigest(input);
  const replay = replayedMutation(db, input);
  if (replay) return { result: replay, changed: false, replayed: true };

  if (input.scope === "artifact") refuseElsewhere(db, input.artifactId);
  const document = documentFor(db, input.artifactId, input.viewerId ?? null, true);
  const revision = document.revision + 1;
  const now = new Date().toISOString();
  const applied: string[] = [];
  const conflicts: FieldConflict[] = [];
  const changes: Record<string, unknown>[] = [];
  let size = document.size;
  const writes: (() => void)[] = [];
  for (const op of input.ops) {
    const row = db.get<FieldRow>(
      "SELECT * FROM field WHERE document_id = ? AND field_id = ?",
      document.id,
      op.id,
    );
    if (input.baseRevision !== undefined && row && row.field_rev > input.baseRevision) {
      conflicts.push(conflictOf(row));
      continue;
    }
    applied.push(op.id);
    const json = encoded.get(op.id);
    // A field's size in its document is its value and its options, while it holds a value (the
    // options a page names are stored with it, Opus review of WP-18, finding 8).
    const oldSize =
      row && row.deleted === 0
        ? Buffer.byteLength(row.value_json, "utf8") +
          Buffer.byteLength(row.options_json ?? "", "utf8")
        : 0;
    const sensitive = op.sensitive ?? (row ? row.sensitive === 1 : false);
    if (json === undefined) {
      // Deleting what isn't there changes nothing and needs no new revision.
      if (!row || row.deleted === 1) continue;
      size -= oldSize;
      writes.push(() =>
        db.run(
          "UPDATE field SET value_json = 'null', deleted = 1, field_rev = ?, updated_by_json = ?, updated_at = ?, version_number = ? WHERE document_id = ? AND field_id = ?",
          revision,
          JSON.stringify(input.actor),
          now,
          input.versionNumber ?? null,
          document.id,
          op.id,
        ),
      );
      changes.push({ id: op.id, deleted: true });
      continue;
    }
    const label = op.label ?? row?.label ?? null;
    const required = op.required !== undefined ? (op.required ? 1 : 0) : (row?.required ?? null);
    const options =
      op.options !== undefined ? JSON.stringify(op.options) : (row?.options_json ?? null);
    size += Buffer.byteLength(json, "utf8") + Buffer.byteLength(options ?? "", "utf8") - oldSize;
    writes.push(() =>
      db.run(
        `INSERT INTO field (document_id, field_id, value_json, deleted, field_rev, updated_by_json, updated_at, sensitive, label, required, version_number, options_json)
         VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (document_id, field_id) DO UPDATE SET value_json = excluded.value_json, deleted = 0,
           field_rev = excluded.field_rev, updated_by_json = excluded.updated_by_json,
           updated_at = excluded.updated_at, sensitive = excluded.sensitive, label = excluded.label,
           required = excluded.required, version_number = excluded.version_number,
           options_json = excluded.options_json`,
        document.id,
        op.id,
        json,
        revision,
        JSON.stringify(input.actor),
        now,
        sensitive ? 1 : 0,
        label,
        required,
        input.versionNumber ?? null,
        options,
      ),
    );
    changes.push(
      sensitive
        ? { id: op.id, sensitive: true }
        : input.scope === "viewer" && input.draftEventValues === "digest"
          ? { id: op.id, digest: createHash("sha256").update(json).digest("hex") }
          : { id: op.id, value: JSON.parse(json) as unknown },
    );
  }
  if (size > DOCUMENT_MAX_BYTES) {
    throw tooLarge(
      `This change would make the ${input.scope === "viewer" ? "draft" : "artifact state"} larger than 16 MiB.`,
    );
  }
  if (input.scope === "viewer" && input.draftBytesMax !== undefined && size > document.size) {
    const held =
      db.get<{ n: number }>(
        "SELECT COALESCE(SUM(size), 0) AS n FROM document WHERE artifact_id = ? AND scope = 'viewer'",
        input.artifactId,
      )?.n ?? 0;
    if (held - document.size + size > input.draftBytesMax) throw draftsFull(input.draftBytesMax);
  }

  const changed = writes.length > 0;
  for (const write of writes) write();
  if (changed) {
    db.run("UPDATE document SET revision = ?, size = ? WHERE id = ?", revision, size, document.id);
  }
  const current = changed ? revision : document.revision;
  const causation = {
    mutationId: input.mutationId,
    ...(input.viewId !== undefined ? { viewId: input.viewId } : {}),
    ...(input.channel !== undefined ? { channel: input.channel } : {}),
  };
  const subject =
    input.scope === "viewer" ? { viewerId: input.viewerId as string, epoch: document.epoch } : {};
  if (changed) {
    appendEvent(db, {
      artifactId: input.artifactId,
      type: input.scope === "viewer" ? "draft.changed" : "state.changed",
      actor: input.actor,
      causation,
      payload: { ...subject, revision: String(current), changes },
    });
  }
  if (conflicts.length > 0) {
    appendEvent(db, {
      artifactId: input.artifactId,
      type: input.scope === "viewer" ? "draft.conflict" : "state.conflict",
      actor: input.actor,
      causation,
      payload: {
        ...subject,
        revision: String(current),
        base: String(input.baseRevision),
        fields: conflicts.map((conflict) => ({ id: conflict.id, revision: conflict.revision })),
      },
    });
  }
  const result: MutationResult = { revision: String(current), applied, conflicts };
  db.run(
    "INSERT INTO mutation (id, document_id, params_digest, result_json, applied_at) VALUES (?, ?, ?, ?, ?)",
    input.mutationId,
    document.id,
    digest,
    JSON.stringify(result),
    now,
  );
  return { result, changed, replayed: false };
}

/**
 * Refuses a write to an artifact's shared state where it doesn't live now (MT-09, #232): in the
 * owner's home while the artifact is shared to a server (or a share is starting), whose hosted
 * copy holds it; in a hosted copy that handed it back when its share stopped. Never applied here
 * alone, so nothing written is lost when it moves.
 */
export function refuseElsewhere(db: LedgerDb, artifactId: string): void {
  const hosted = db.get<{ server: string }>(
    "SELECT server FROM hosted_artifact WHERE artifact_id = ? AND stopped_at IS NULL LIMIT 1",
    artifactId,
  );
  if (hosted) {
    throw new RpcError(
      createDiagnostic("MOSTRA_REMOTE_STATE_ELSEWHERE", {
        message: `This artifact is shared to ${hosted.server}, where its shared state lives now: change it there (mostra state set reaches it), or bring it home with mostra share stop ${artifactId}. A server older than this release keeps it until it is updated.`,
      }),
    );
  }
  if (db.get("SELECT 1 FROM state_handback WHERE artifact_id = ?", artifactId)) {
    throw new RpcError(
      createDiagnostic("MOSTRA_REMOTE_STATE_ELSEWHERE", {
        message:
          "This page's shared answers went back to its owner when the share ended, so a change made here isn't kept.",
      }),
    );
  }
}

/** An artifact's shared state as `state/get` reads it: its revision and live fields. */
export interface StateSnapshot {
  readonly revision: string;
  readonly fields: Readonly<Record<string, FieldState>>;
}

/** An artifact's shared state: its revision and live fields (`state/get`'s answer). */
export function readState(db: LedgerDb, artifactId: string): StateSnapshot {
  const document = documentFor(db, artifactId, null);
  return { revision: String(document?.revision ?? 0), fields: liveFields(db, document?.id) };
}

/**
 * Makes an artifact's shared state exactly `snapshot`, inside the caller's transaction (MT-09,
 * #232): a share's seed on the hosted home, and the state a stopped share hands back to its
 * owner. The document takes the snapshot's revision, and each field its own revision and writer,
 * when that revision is ahead of the document's; a document already at or past it (a share made
 * before this release, whose hosted copy started empty) takes the snapshot's fields under a new
 * revision instead, since a revision never goes back. A field the snapshot lacks is deleted.
 * Appends `state.changed` when anything changed. Never refused by {@link refuseElsewhere}: it is
 * how the state moves.
 */
export function replaceState(
  db: LedgerDb,
  artifactId: string,
  snapshot: StateSnapshot,
  actor: Actor,
): { readonly revision: number; readonly changed: boolean } {
  const target = Number(snapshot.revision);
  if (!Number.isSafeInteger(target) || target < 0) {
    throw invalid(`The shared state's revision ${JSON.stringify(snapshot.revision)} isn't one.`);
  }
  const entries = Object.entries(snapshot.fields);
  let size = 0;
  const encoded = new Map<string, { json: string; options: string | null }>();
  for (const [id, field] of entries) {
    if (!isFieldId(id)) {
      throw new RpcError(
        createDiagnostic("MOSTRA_FIELD_ID_INVALID", {
          message: `${JSON.stringify(id).slice(0, 80)} isn't a field ID.`,
        }),
      );
    }
    const json = JSON.stringify(field.value ?? null);
    if (Buffer.byteLength(json, "utf8") > FIELD_VALUE_MAX_BYTES) {
      throw tooLarge(`The value of ${id} is larger than 1 MiB of JSON.`);
    }
    const options = field.options !== undefined ? JSON.stringify(field.options) : null;
    size += Buffer.byteLength(json, "utf8") + Buffer.byteLength(options ?? "", "utf8");
    encoded.set(id, { json, options });
  }
  if (size > DOCUMENT_MAX_BYTES) throw tooLarge("The shared state is larger than 16 MiB.");
  const document = documentFor(db, artifactId, null, true);
  const rows = new Map(
    db
      .all<FieldRow>("SELECT * FROM field WHERE document_id = ?", document.id)
      .map((row) => [row.field_id, row]),
  );
  const same = (row: FieldRow | undefined, id: string, field: FieldState): boolean => {
    const mine = encoded.get(id);
    return (
      row !== undefined &&
      row.deleted === 0 &&
      mine !== undefined &&
      canonicalJson(JSON.parse(row.value_json)) === canonicalJson(JSON.parse(mine.json)) &&
      row.label === (field.label ?? null) &&
      row.required === (field.required === undefined ? null : field.required ? 1 : 0) &&
      row.sensitive === (field.sensitive === true ? 1 : 0) &&
      row.options_json === mine.options
    );
  };
  const changedIds = entries
    .filter(([id, field]) => !same(rows.get(id), id, field))
    .map(([id]) => id);
  const removed = [...rows.values()].filter(
    (row) => row.deleted === 0 && !(row.field_id in snapshot.fields),
  );
  const changed = changedIds.length > 0 || removed.length > 0;
  if (!changed && target <= document.revision) {
    return { revision: document.revision, changed: false };
  }
  // The snapshot's own revisions where they are ahead of this document; else a new revision.
  const exact = target > document.revision;
  const revision = exact ? target : document.revision + 1;
  const now = new Date().toISOString();
  const changes: Record<string, unknown>[] = [];
  for (const [id, field] of entries) {
    const mine = encoded.get(id) as { json: string; options: string | null };
    const own = Number(field.revision);
    const fieldRev =
      exact && Number.isSafeInteger(own) && own >= 0 && own <= revision ? own : revision;
    const moved = changedIds.includes(id);
    if (!moved && !exact) continue;
    db.run(
      `INSERT INTO field (document_id, field_id, value_json, deleted, field_rev, updated_by_json, updated_at, sensitive, label, required, version_number, options_json)
       VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, ?, NULL, ?)
       ON CONFLICT (document_id, field_id) DO UPDATE SET value_json = excluded.value_json, deleted = 0,
         field_rev = excluded.field_rev, updated_by_json = excluded.updated_by_json,
         updated_at = excluded.updated_at, sensitive = excluded.sensitive, label = excluded.label,
         required = excluded.required, version_number = NULL, options_json = excluded.options_json`,
      document.id,
      id,
      mine.json,
      fieldRev,
      JSON.stringify(field.updatedBy ?? actor),
      field.updatedAt ?? now,
      field.sensitive === true ? 1 : 0,
      field.label ?? null,
      field.required === undefined ? null : field.required ? 1 : 0,
      mine.options,
    );
    if (moved) {
      changes.push(
        field.sensitive === true
          ? { id, sensitive: true }
          : { id, value: JSON.parse(mine.json) as unknown },
      );
    }
  }
  for (const row of removed) {
    db.run(
      "UPDATE field SET value_json = 'null', deleted = 1, field_rev = ?, updated_by_json = ?, updated_at = ?, version_number = NULL WHERE document_id = ? AND field_id = ?",
      revision,
      JSON.stringify(actor),
      now,
      document.id,
      row.field_id,
    );
    changes.push({ id: row.field_id, deleted: true });
  }
  db.run("UPDATE document SET revision = ?, size = ? WHERE id = ?", revision, size, document.id);
  appendEvent(db, {
    artifactId,
    type: "state.changed",
    actor,
    payload: { revision: String(revision), changes },
  });
  return { revision, changed };
}

/**
 * Writes a viewer's answers into a sandbox's scratch ledger before any page loads (WP-20): the
 * draft of the scratch ledger's local viewer, whom every sandbox link acts as, and the artifact
 * state. Nothing here reaches the home's own ledger.
 */
export function seedAnswers(
  ledger: Ledger,
  artifactId: string,
  seed: {
    readonly draft?: Readonly<Record<string, unknown>>;
    readonly state?: Readonly<Record<string, unknown>>;
  },
  /** Whose draft: the home's local user unless named. */
  viewerId?: string,
): void {
  ledger.write((db) => {
    const actor = { kind: "mostra" as const };
    const ops = (fields: Readonly<Record<string, unknown>>) =>
      Object.entries(fields).map(([id, value]) => ({ id, value: value as FieldOp["value"] }));
    if (seed.draft && Object.keys(seed.draft).length > 0) {
      applyMutation(db, {
        artifactId,
        scope: "viewer",
        viewerId: viewerId ?? localViewerId(db),
        mutationId: MutationId.create(),
        ops: ops(seed.draft),
        actor,
      });
    }
    if (seed.state && Object.keys(seed.state).length > 0) {
      applyMutation(db, {
        artifactId,
        scope: "artifact",
        mutationId: MutationId.create(),
        ops: ops(seed.state),
        actor,
      });
    }
  });
}
