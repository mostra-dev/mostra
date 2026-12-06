/**
 * The one-answer warning never turns a method that succeeded into an error (the review of #341):
 * a home setting that can't be read, or a ledger read that fails, while the warning is worked out
 * is logged, and the method's own result goes back as it was.
 */
import { rosterAddMethod } from "@mostra/protocol";
import { describe, expect, it } from "vitest";
import { withAudienceWarnings } from "../../src/interaction/index.ts";
import type { Ledger } from "../../src/ledger/index.ts";
import type { Log } from "../../src/log.ts";
import { handler } from "../../src/protocol-server/index.ts";

describe("the one-answer warning after a method succeeded", () => {
  it("leaves the method's result as it was when the warning can't be worked out", async () => {
    const logged: string[] = [];
    const log: Log = {
      info() {},
      warn: (event) => void logged.push(event),
      error() {},
    };
    const answer = { roster: { round: 1 }, links: [] };
    const failing = (what: string) => () => {
      throw new Error(what);
    };
    for (const options of [
      {
        ledger: {} as Ledger,
        homePolicy: failing("settings.json can't be read"),
        resolve: () => "art_1",
        log,
      },
      {
        ledger: { read: failing("the ledger can't be read") } as unknown as Ledger,
        homePolicy: () => undefined,
        resolve: () => "art_1",
        log,
      },
    ]) {
      const [wrapped] = withAudienceWarnings(options, [
        handler(rosterAddMethod, async () => answer as never),
      ]);
      const result = await wrapped?.handle(
        { artifact: { artifactId: "art_1" }, respondents: [{ ref: "ada" }] },
        {} as never,
      );
      expect(result).toBe(answer);
    }
    expect(logged).toEqual(["audience.warning_failed", "audience.warning_failed"]);
  });
});
