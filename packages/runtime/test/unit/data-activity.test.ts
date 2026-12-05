/**
 * What a hosted home's `home.activeSeconds` counts (#251, MT-09), after the review of #341: only
 * the tenant's own work, once its home opened for it, and every moment a page is held open,
 * whatever the operator's metering window. The server's own errands (an operator's action, an
 * event it writes) keep a home open without counting, and a request the open refuses (a home
 * moving) counts nothing.
 */
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { silentLog } from "../../src/log.ts";
import { type DataDirectory, openDataDirectory } from "../../src/server/data.ts";
import { tempDir } from "../support.ts";

const TICK_MS = 20;
const IDLE_MS = 200;
const closing: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close();
});

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function serve(): Promise<{
  data: DataDirectory<{ readonly serving: { on: boolean } }>;
  serving: { on: boolean };
}> {
  const dir = join(tempDir("activity-data"), "data");
  const serving = { on: false };
  const data = await openDataDirectory<{ readonly serving: { on: boolean } }>({
    dir,
    runtimeVersion: "1.0.0",
    owner: { pid: process.pid, startTime: "boot/1" },
    log: silentLog,
    env: {},
    markIntervalMs: TICK_MS,
    idleCloseMs: IDLE_MS,
    assembler: {
      assemble: async () => ({ serving }),
      disassemble: async () => {},
      busy: (assembled) => assembled.serving.on,
      serving: (assembled) => assembled.serving.on,
      incarnation: () => "",
    },
  });
  closing.push(() => data.close());
  data.directory.write((db) => {
    db.run(
      "INSERT INTO account (id, name, status, created_at) VALUES ('acct_1', NULL, 'active', ?)",
      new Date(0).toISOString(),
    );
    db.run(
      "INSERT INTO home (id, owner_account_id, data_path, created_at) VALUES ('hom_1', 'acct_1', 'homes/hom_1', ?)",
      new Date(0).toISOString(),
    );
  });
  return { data, serving };
}

const activeMs = (data: DataDirectory<unknown>, from: number, to: number): number =>
  data
    .takeActive(from, to)
    .filter((entry) => entry.home === "hom_1")
    .reduce((sum, entry) => sum + entry.ms, 0);

describe("what a hosted home's active time counts (#251, the review of #341)", () => {
  it("counts no time for the server's own errands, and a tenant's request once it opened", async () => {
    const { data } = await serve();
    const start = Date.now();
    // An operator's action or an event the server writes: the home opens, nothing counts.
    await data.home("hom_1");
    await wait(50);
    expect(activeMs(data, start, Date.now())).toBe(0);
    // A page's request: it counts.
    const asked = Date.now();
    await data.home("hom_1", true);
    await wait(50);
    expect(activeMs(data, asked, Date.now())).toBeGreaterThan(0);
  });

  it("counts nothing for a request the open refuses (a home moving)", async () => {
    const { data } = await serve();
    await data.drain("hom_1");
    const start = Date.now();
    await expect(data.home("hom_1", true)).rejects.toThrow();
    await wait(50);
    expect(activeMs(data, start, start + 10 * IDLE_MS)).toBe(0);
  });

  it("counts a page held open for a window longer than the idle window, all of it", async () => {
    const { data, serving } = await serve();
    await data.home("hom_1");
    serving.on = true;
    const start = Date.now();
    // Five idle windows with the page open, then one window taken: the whole span counts.
    await wait(5 * IDLE_MS);
    const end = Date.now();
    serving.on = false;
    const ms = activeMs(data, start, end);
    expect(ms).toBeGreaterThan(end - start - 3 * TICK_MS);
    expect(ms).toBeLessThanOrEqual(end - start);
  });
});
