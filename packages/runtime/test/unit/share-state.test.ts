/**
 * Shared state that moves with a share (MT-09, #232), against a real ledger: `replaceState` makes
 * an artifact's shared state exactly a snapshot, at its revision when that is ahead and under a new
 * one when it isn't (a share made before this release); `refuseElsewhere` refuses a shared-state
 * write where the state doesn't live (a home whose artifact is hosted, a hosted copy that handed
 * it back). The integration suite runs the whole hand-over through the CLI and a real server
 * (`packages/cli/test/integration/share-state.test.ts`).
 */
import { ArtifactId, RpcError } from "@mostra/protocol";
import { describe, expect, it } from "vitest";
import { readEvents } from "../../src/interaction/events.ts";
import { applyMutation, readState, replaceState } from "../../src/interaction/fields.ts";
import { localViewerId } from "../../src/interaction/viewers.ts";
import type { Ledger } from "../../src/ledger/index.ts";
import { addArtifact, freshLedger, mutationId } from "../interaction-support.ts";

const host = { kind: "host" as const };

function write(ledger: Ledger, artifactId: string, id: string, value: unknown): string {
  return ledger.write(
    (db) =>
      applyMutation(db, {
        artifactId,
        scope: "artifact",
        mutationId: mutationId(),
        ops: [{ id, value: value as never }],
        actor: { kind: "agent", id: "agent" },
      }).result.revision,
  );
}

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (error) {
    if (error instanceof RpcError) return error.diagnostic.code;
    throw error;
  }
  return undefined;
}

describe("shared state that moves with a share (#232)", () => {
  it("takes a snapshot ahead of it exactly: its revision, its fields' revisions and writers, and deletes what it lacks", () => {
    const { ledger } = freshLedger();
    const { artifactId } = addArtifact(ledger, { id: ArtifactId.create() });
    write(ledger, artifactId, "gone", 1);
    const snapshot = {
      revision: "7",
      fields: {
        "plan.done": {
          value: { a: true },
          revision: "6",
          updatedBy: { kind: "viewer" as const, name: "Ada" },
          updatedAt: "2026-12-01T10:00:00.000Z",
          label: "Done",
        },
      },
    };
    const moved = ledger.write((db) => replaceState(db, artifactId, snapshot, host));
    expect(moved).toEqual({ revision: 7, changed: true });
    const state = ledger.read((db) => readState(db, artifactId));
    expect(state.revision).toBe("7");
    expect(state.fields).toEqual({
      "plan.done": {
        value: { a: true },
        revision: "6",
        updatedBy: { kind: "viewer", name: "Ada" },
        updatedAt: "2026-12-01T10:00:00.000Z",
        label: "Done",
      },
    });
    const changed = ledger.read((db) =>
      readEvents(db, { filter: { artifacts: [artifactId] }, after: 0, limit: 100 }),
    ).events;
    expect(changed.at(-1)).toMatchObject({
      type: "state.changed",
      payload: {
        revision: "7",
        changes: [
          { id: "plan.done", value: { a: true } },
          { id: "gone", deleted: true },
        ],
      },
    });
    // The same snapshot again changes nothing and appends nothing.
    expect(ledger.write((db) => replaceState(db, artifactId, snapshot, host))).toEqual({
      revision: 7,
      changed: false,
    });
  });

  it("takes a snapshot behind it under a new revision, since a revision never goes back", () => {
    const { ledger } = freshLedger();
    const { artifactId } = addArtifact(ledger, { id: ArtifactId.create() });
    write(ledger, artifactId, "plan.done", { a: true, b: true, c: true });
    write(ledger, artifactId, "plan.done", { a: true, b: true, c: true, d: true });
    // A share made before this release: its hosted copy started empty, so it is behind here.
    const back = {
      revision: "1",
      fields: {
        "plan.done": { value: { z: true }, revision: "1", updatedAt: "2026-12-01T10:00:00.000Z" },
      },
    };
    expect(ledger.write((db) => replaceState(db, artifactId, back, host))).toEqual({
      revision: 3,
      changed: true,
    });
    const state = ledger.read((db) => readState(db, artifactId));
    expect(state.revision).toBe("3");
    // A changed field takes the new revision, so a writer who saw revision 2 is told of it.
    expect(state.fields["plan.done"]).toMatchObject({ value: { z: true }, revision: "3" });
  });

  it("refuses a shared-state write in a home whose artifact is hosted, or in a hosted copy that handed it back", () => {
    const { ledger } = freshLedger();
    const { artifactId } = addArtifact(ledger, { id: ArtifactId.create() });
    write(ledger, artifactId, "plan.done", { a: true });
    ledger.write((db) =>
      db.run(
        "INSERT INTO remote_link (server, linked_at, state) VALUES ('https://api.example', ?, 'signed-in')",
        new Date().toISOString(),
      ),
    );
    ledger.write((db) =>
      db.run(
        "INSERT INTO hosted_artifact (artifact_id, server, hosted_home, route_id, label, shared_at) VALUES (?, 'https://api.example', '', '', '', ?)",
        artifactId,
        new Date().toISOString(),
      ),
    );
    expect(codeOf(() => write(ledger, artifactId, "plan.done", { b: true }))).toBe(
      "MOSTRA_REMOTE_STATE_ELSEWHERE",
    );
    ledger.write((db) =>
      db.run(
        "UPDATE hosted_artifact SET stopped_at = ? WHERE artifact_id = ?",
        new Date().toISOString(),
        artifactId,
      ),
    );
    expect(codeOf(() => write(ledger, artifactId, "plan.done", { b: true }))).toBeUndefined();
    ledger.write((db) =>
      db.run(
        "INSERT INTO state_handback (artifact_id, revision, at) VALUES (?, 2, ?)",
        artifactId,
        new Date().toISOString(),
      ),
    );
    expect(codeOf(() => write(ledger, artifactId, "plan.done", { c: true }))).toBe(
      "MOSTRA_REMOTE_STATE_ELSEWHERE",
    );
    // A viewer's own draft is never refused: only the shared state moves.
    expect(
      codeOf(() =>
        ledger.write((db) => {
          const viewer = { id: localViewerId(db) };
          return applyMutation(db, {
            artifactId,
            scope: "viewer",
            viewerId: viewer.id,
            mutationId: mutationId(),
            ops: [{ id: "answer", value: "yes" }],
            actor: { kind: "viewer", id: viewer.id },
          });
        }),
      ),
    ).toBeUndefined();
    // The state the home holds is what it last took, untouched by the refusals.
    expect(ledger.read((db) => readState(db, artifactId)).fields["plan.done"]).toMatchObject({
      value: { b: true },
    });
  });
});
