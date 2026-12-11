/**
 * Who a public link acted for (#394, D194 item 8), against the real ledger: a link minted for a
 * person is theirs; one minted for no one is whoever opened it, as long as that is one person. A
 * link is a bearer token, and on a home whose host names each opener (its identity port), several
 * people may open one link: continuing any of them would show them another's comments and unsent
 * answers, so such a link has no person to continue.
 */
import { afterEach, describe, expect, it } from "vitest";
import { openView, viewerForHost, viewerForLink } from "../../src/interaction/viewers.ts";
import type { Ledger } from "../../src/ledger/index.ts";
import { personOf } from "../../src/share/people.ts";
import { addArtifact, freshLedger } from "../interaction-support.ts";
import { closeBeforeRemoval } from "../support.ts";

let ledger: Ledger | undefined;
afterEach(() => {
  const opened = ledger;
  if (opened) closeBeforeRemoval(() => opened.close());
  ledger = undefined;
});

/** A link of the artifact, minted for `viewerId` or for no one. */
function token(
  db: Parameters<Parameters<Ledger["write"]>[0]>[0],
  id: string,
  artifactId: string,
  viewerId?: string,
): void {
  db.run(
    "INSERT INTO token (id, secret_hash, artifact_id, scopes_json, viewer_id, created_at, shell_origin) VALUES (?, ?, ?, '[]', ?, ?, 'http://127.0.0.1:1')",
    id,
    `hash-${id}`,
    artifactId,
    viewerId ?? null,
    new Date().toISOString(),
  );
}

describe("who a public link acted for (#394, D194 item 8)", () => {
  it("is the person it was minted for, its one opener, or no one when several opened it", () => {
    ledger = freshLedger().ledger;
    const { artifactId, versions } = addArtifact(ledger, { id: "art_people", versions: 1 });
    const versionId = versions[0] as string;
    const people = ledger.write((db) => {
      const named = viewerForHost(db, { ref: "ada", name: "Ada" });
      token(db, "tok_named", artifactId, named);
      token(db, "tok_unopened", artifactId);
      token(db, "tok_one", artifactId);
      const visitor = viewerForLink(db, "tok_one", "Shared link");
      openView(db, { artifactId, versionId, viewerId: visitor, tokenId: "tok_one" });
      openView(db, { artifactId, versionId, viewerId: visitor, tokenId: "tok_one" });
      token(db, "tok_two", artifactId);
      const bo = viewerForHost(db, { ref: "bo", name: "Bo" });
      const cy = viewerForHost(db, { ref: "cy", name: "Cy" });
      openView(db, { artifactId, versionId, viewerId: bo, tokenId: "tok_two" });
      openView(db, { artifactId, versionId, viewerId: cy, tokenId: "tok_two" });
      return { named, visitor };
    });
    ledger.read((db) => {
      expect(personOf(db, "tok_named")).toBe(people.named);
      expect(personOf(db, "tok_unopened")).toBeUndefined();
      // Opened twice, by one person: that person.
      expect(personOf(db, "tok_one")).toBe(people.visitor);
      // Opened by two people the host named: no one to continue.
      expect(personOf(db, "tok_two")).toBeUndefined();
    });
  });
});
