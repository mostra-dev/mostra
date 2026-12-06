/**
 * A tally kept before MT-08's batches (ledger migration 22): its viewers go on seeing every answer
 * counted until now, and its revision never goes back, until the next batch moves it (D189 item 7).
 */
import { join } from "node:path";
import { VersionId } from "@mostra/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { tallyState } from "../../src/interaction/tally.ts";
import { type Ledger, openLedger } from "../../src/ledger/index.ts";
import { MIGRATIONS } from "../../src/ledger/migrations.ts";
import { silentLog } from "../../src/log.ts";
import { tempDir } from "../support.ts";

const opened: Ledger[] = [];

/** The ledger in `storeDir`, with the migrations before `before` (all when undefined). */
function ledgerAt(storeDir: string, before?: number): Ledger {
  const upTo =
    before === undefined
      ? MIGRATIONS.length
      : MIGRATIONS.findIndex((migration) => migration.version === before);
  const opening = openLedger({
    storeDir,
    runtimeVersion: "1.0.0",
    owner: { pid: process.pid, startTime: "boot/1" },
    log: silentLog,
    migrations: MIGRATIONS.slice(0, upTo),
  });
  if (!opening.ok) throw new Error("locked");
  opened.push(opening.ledger);
  return opening.ledger;
}

afterEach(() => {
  for (const ledger of opened.splice(0)) ledger.close();
});

describe("a tally kept before batches (MT-08, ledger migration 22)", () => {
  it("shows viewers the counts they saw, at a revision that never goes back", () => {
    const storeDir = join(tempDir("tally-upgrade"), "store");
    const artifactId = "art_01M8PQTALLYUPGRADE00000000";
    const before = ledgerAt(storeDir, 22);
    before.write((db) => {
      db.run(
        "INSERT INTO artifact (id, title, family, links_json, policy_json, created_at, latest_version_id) VALUES (?, 'Poll', 'questionnaire', '[]', '{}', ?, NULL)",
        artifactId,
        new Date().toISOString(),
      );
      const id = VersionId.fromSha256(new Uint8Array(32).fill(7));
      db.run(
        "INSERT INTO version (id, artifact_id, number, source_digest, env_digest, output_digest, manifest_json, forced_codes_json, published_at) VALUES (?, ?, 1, ?, ?, ?, ?, NULL, ?)",
        id,
        artifactId,
        "a".repeat(64),
        "b".repeat(64),
        "c".repeat(64),
        JSON.stringify({ title: "Poll", tally: [{ field: "vote", choices: ["yes", "no"] }] }),
        new Date().toISOString(),
      );
      db.run("UPDATE artifact SET latest_version_id = ? WHERE id = ?", id, artifactId);
      // 37 answers counted before the upgrade: 20 yes, 17 no.
      db.run(
        "INSERT INTO tally (artifact_id, field_id, choice, count) VALUES (?, 'vote', 'yes', 20), (?, 'vote', 'no', 17)",
        artifactId,
        artifactId,
      );
    });
    before.close();
    opened.splice(opened.indexOf(before), 1);

    const after = ledgerAt(storeDir);
    const seen = after.read((db) => tallyState(db, artifactId, "vote"));
    expect(seen?.revision).toBe("37");
    expect(seen?.value).toMatchObject({ counts: { yes: 20, no: 17 }, total: 37 });
    // The owner reads the same, every answer counted.
    expect(after.read((db) => tallyState(db, artifactId, "vote", true))?.revision).toBe("37");
  });
});
