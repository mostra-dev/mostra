/**
 * The examples job's comparison (EN-03), on any system: a committed baseline matches itself, a
 * changed page doesn't, a different size doesn't, and an ARIA snapshot differs only by its time of
 * day or not at all.
 */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";
import { comparePng, steadyAria } from "../examples/compare.ts";

const BASELINE = fileURLToPath(
  new URL("../../../../tests/baselines/template-review/desktop.png", import.meta.url),
);

/** A copy of the baseline with a block of `size` pixels painted, as a changed page would be. */
function painted(size: number): string {
  const image = PNG.sync.read(readFileSync(BASELINE));
  for (let y = 100; y < 100 + size; y++) {
    for (let x = 100; x < 100 + size; x++) {
      const at = (y * image.width + x) * 4;
      image.data[at] = 230;
      image.data[at + 1] = 51;
      image.data[at + 2] = 18;
      image.data[at + 3] = 255;
    }
  }
  const file = join(mkdtempSync(join(tmpdir(), "compare-")), "actual.png");
  writeFileSync(file, PNG.sync.write(image));
  return file;
}

describe("the examples' comparison with their baselines (EN-03)", () => {
  const diff = () => join(mkdtempSync(join(tmpdir(), "diff-")), "diff.png");

  it("passes a render identical to its baseline", () => {
    expect(comparePng(BASELINE, BASELINE, diff())).toBeUndefined();
  });

  it("passes a handful of changed pixels (anti-aliasing), and refuses a changed block", () => {
    expect(comparePng(painted(10), BASELINE, diff())).toBeUndefined();
    expect(comparePng(painted(80), BASELINE, diff())).toMatch(/% of pixels differ/);
  });

  it("refuses a render of another size", () => {
    const small = new PNG({ width: 10, height: 10 });
    const file = join(mkdtempSync(join(tmpdir(), "compare-")), "small.png");
    writeFileSync(file, PNG.sync.write(small));
    expect(comparePng(file, BASELINE, diff())).toMatch(/^size 10×10/);
  });

  it("compares ARIA snapshots exactly, but for the time of day", () => {
    expect(steadyAria("- text: Updated 5:13:59 PM")).toBe(
      steadyAria("- text: Updated 11:02:07 AM"),
    );
    expect(steadyAria("- text: Updated 05:13")).toBe(steadyAria("- text: Updated 17:40"));
    expect(steadyAria('- heading "Sidebar redesign: which one ships?"')).not.toBe(
      steadyAria('- heading "Sidebar redesign: which one wins?"'),
    );
    expect(steadyAria("- text: Thu 12 March, 18:30")).toBe("- text: Thu 12 March, <time>");
  });
});
