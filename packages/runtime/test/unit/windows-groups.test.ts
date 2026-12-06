/**
 * The Windows legs run every integration suite (WP-W2, D146): their groups partition
 * `test/integration`, so a new suite can't be left off Windows by accident, and a suite that runs
 * twice would cost a machine for nothing. The macOS and Linux groups partition it too (MT-01).
 */
import { readdirSync } from "node:fs";
import { matchesGlob } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { INTEGRATION_GROUPS } from "../../vitest.config.ts";

const suites = readdirSync(fileURLToPath(new URL("../integration", import.meta.url)))
  .filter((name) => name.endsWith(".test.ts"))
  .map((name) => `test/integration/${name}`)
  .sort();

describe("the Windows integration groups (WP-W2)", () => {
  it("run every suite exactly once", () => {
    const windows = Object.entries(INTEGRATION_GROUPS).filter(([name]) =>
      name.startsWith("windows"),
    );
    expect(windows.length).toBeGreaterThan(1);
    const counts = new Map<string, number>();
    for (const [name, group] of windows) {
      expect(group.exclude, name).toEqual([]);
      for (const file of group.include) {
        expect(file, `${name} names ${file}, which isn't a suite`).toMatch(
          /^test\/integration\/[\w-]+\.test\.ts$/,
        );
        counts.set(file, (counts.get(file) ?? 0) + 1);
      }
    }
    expect([...counts.keys()].sort()).toEqual(suites);
    for (const [file, count] of counts) expect(count, file).toBe(1);
  });
});

describe("the macOS and Linux integration groups (MT-01)", () => {
  it("run every suite exactly once", () => {
    const groups = [
      "core",
      "remote",
      "remote-access",
      "verify",
      "verify-failures",
      "extensions",
      "kit",
      // The kit through verify, beside the conformance kit's reference host (WP-19).
      "conformance",
      // What verify makes of page errors and a field used twice, beside its other modes (MT-09).
      "conformance-adapters",
    ].map((name) => [name, INTEGRATION_GROUPS[name]] as const);
    const member = (group: { include: string[]; exclude: string[] }, file: string): boolean =>
      group.include.some((glob) => matchesGlob(file, glob)) &&
      !group.exclude.some((glob) => matchesGlob(file, glob));
    for (const file of suites) {
      const owners = groups.filter(([, group]) => group && member(group, file)).map(([n]) => n);
      expect(owners, file).toHaveLength(1);
    }
    expect(INTEGRATION_GROUPS["clients"]?.include).toEqual([]);
  });

  it("run the dependency installs with the plugins and packs, not in `core` (#197)", () => {
    // `core` ran at its 10-minute deadline on slow macOS runners, `deps` its largest suite
    // (101-133 s); it is built like the plugins and packs suites (a real daemon, a real pnpm
    // install child, a local registry), whose group had the room. Windows partitions on its own.
    const deps = "test/integration/deps.test.ts";
    expect(INTEGRATION_GROUPS["extensions"]?.include).toContain(deps);
    expect(INTEGRATION_GROUPS["core"]?.exclude).toContain(deps);
    expect(INTEGRATION_GROUPS["windows"]?.include).toContain(deps);
    expect(INTEGRATION_GROUPS["windows-extensions"]?.include).not.toContain(deps);
  });
});
