/**
 * The examples job's comparison (EN-03), on any system: a committed baseline matches itself, a
 * changed page doesn't, a different size doesn't, and an ARIA snapshot matches only exactly, a
 * changed time on a page included (the Opus review of WP-26, finding 2).
 */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";
import { compareAria, comparePng } from "../examples/compare.ts";

const BASELINE = fileURLToPath(
  new URL("../../../../tests/baselines/template-review/desktop.png", import.meta.url),
);

const scratch = (name: string): string => join(mkdtempSync(join(tmpdir(), "compare-")), name);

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
  const file = scratch("actual.png");
  writeFileSync(file, PNG.sync.write(image));
  return file;
}

/** A copy of the baseline with every pixel's colour moved by `by`, under any eye's notice. */
function shifted(by: number): string {
  const image = PNG.sync.read(readFileSync(BASELINE));
  for (let at = 0; at < image.data.length; at += 4) {
    for (let channel = 0; channel < 3; channel++) {
      const value = image.data[at + channel] ?? 0;
      image.data[at + channel] = value > 127 ? value - by : value + by;
    }
  }
  const file = scratch("shifted.png");
  writeFileSync(file, PNG.sync.write(image));
  return file;
}

/** An ARIA snapshot file with this text. */
function aria(text: string): string {
  const file = scratch("render.aria.yml");
  writeFileSync(file, text);
  return file;
}

describe("the examples' comparison with their baselines (EN-03)", () => {
  it("passes a render identical to its baseline, measuring no difference", () => {
    expect(comparePng(BASELINE, BASELINE, scratch("diff.png"))).toEqual({ ratio: 0 });
  });

  it("passes colour noise no one could see, and refuses one changed pixel", () => {
    expect(comparePng(shifted(2), BASELINE, scratch("diff.png"))).toEqual({ ratio: 0 });
    const changed = comparePng(painted(1), BASELINE, scratch("diff.png"));
    expect(changed.problem).toMatch(/% of pixels differ/);
    expect(changed.ratio).toBeGreaterThan(0);
  });

  it("refuses a render of another size", () => {
    const small = new PNG({ width: 10, height: 10 });
    const file = scratch("small.png");
    writeFileSync(file, PNG.sync.write(small));
    expect(comparePng(file, BASELINE, scratch("diff.png")).problem).toMatch(/^size 10×10/);
  });

  it("matches ARIA snapshots exactly: a changed time or heading is a change", () => {
    const slots = "- radio: Mon 10 March, 10:00\n";
    expect(compareAria(aria(slots), aria(slots))).toBeUndefined();
    expect(compareAria(aria(slots.replaceAll("\n", "\r\n")), aria(slots))).toBeUndefined();
    expect(compareAria(aria("- radio: Mon 10 March, 11:00\n"), aria(slots))).toBe(
      "the ARIA snapshot changed",
    );
    expect(
      compareAria(aria('- heading "Which one ships?"\n'), aria('- heading "Which one wins?"\n')),
    ).toBe("the ARIA snapshot changed");
  });
});
