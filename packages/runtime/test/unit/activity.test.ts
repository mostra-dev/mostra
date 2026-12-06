import { describe, expect, it } from "vitest";
import { ActivityClock, keepsAliveOnly } from "../../src/server/activity.ts";

describe("how long a hosted home works (MT-09, #251)", () => {
  it("counts from work until its idle window passes, and each millisecond once", () => {
    const clock = new ActivityClock();
    clock.mark(1_000, 10_000);
    // A window that ends before the span does takes only its own part.
    expect(clock.take(0, 5_000)).toBe(4_000);
    // A window taken again (a flush after a stop) takes nothing twice.
    expect(clock.take(0, 5_000)).toBe(0);
    // More work extends the span; the next window takes the rest.
    clock.mark(8_000, 10_000);
    expect(clock.take(5_000, 60_000)).toBe(13_000);
    // Nothing after the span ends.
    expect(clock.take(60_000, 120_000)).toBe(0);
    expect(clock.spent(120_000)).toBe(true);
  });

  it("keeps two spans in one window apart, and counts the gap between them as nothing", () => {
    const clock = new ActivityClock();
    clock.mark(0, 1_000);
    clock.mark(5_000, 1_000);
    expect(clock.take(0, 10_000)).toBe(2_000);
  });

  it("counts nothing of a span outside the window asked for (a sleep the meter skips)", () => {
    const clock = new ActivityClock();
    clock.mark(0, 10_000);
    expect(clock.take(6_000, 20_000)).toBe(4_000);
  });

  it("tells a heartbeat from work", () => {
    expect(keepsAliveOnly('{"jsonrpc":"2.0","method":"mostra/ping"}')).toBe(true);
    expect(keepsAliveOnly('{"method":"mostra/ping","jsonrpc":"2.0","params":{}}')).toBe(true);
    // A request that happens to be named so, an answer, or anything else is work.
    expect(keepsAliveOnly('{"jsonrpc":"2.0","id":1,"method":"mostra/ping"}')).toBe(false);
    expect(keepsAliveOnly('{"jsonrpc":"2.0","id":1,"result":{}}')).toBe(false);
    expect(keepsAliveOnly('{"jsonrpc":"2.0","method":"relay/run.update","params":{}}')).toBe(false);
    expect(keepsAliveOnly("not json mostra/ping")).toBe(false);
  });
});
