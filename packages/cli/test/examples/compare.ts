/**
 * How the examples job compares a render with its committed baseline (EN-03): the ARIA snapshots
 * exactly, the screenshots within a small pixel tolerance for anti-aliasing. Nothing a page shows
 * may change from run to run: a live page says how long ago its data loaded ("Updated just
 * now"), never the clock time (the Opus review of WP-26, findings 2 and 3).
 */
import { readFileSync, writeFileSync } from "node:fs";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";

/**
 * The share of a screenshot's pixels that may differ from its baseline: none. Renders on CI's
 * Linux are identical from run to run (every template and example measured 0.0000% across three
 * runs, WP-26), and pixelmatch's per-pixel threshold already absorbs colour noise no one could
 * see, so any pixel beyond it is a change. The suite prints every comparison's measured share.
 */
export const MAX_DIFF_RATIO = 0;

/** One screenshot's comparison: the share of pixels that differ, and a problem when too many do. */
export interface PngComparison {
  readonly ratio: number;
  readonly problem?: string;
}

/** Compares one PNG with its baseline, writing the difference when it fails. */
export function comparePng(actual: string, baseline: string, diffOut: string): PngComparison {
  const a = PNG.sync.read(readFileSync(actual));
  const b = PNG.sync.read(readFileSync(baseline));
  if (a.width !== b.width || a.height !== b.height) {
    return {
      ratio: 1,
      problem: `size ${a.width}×${a.height}, the baseline's ${b.width}×${b.height}`,
    };
  }
  const diff = new PNG({ width: a.width, height: a.height });
  const changed = pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold: 0.1 });
  const ratio = changed / (a.width * a.height);
  if (ratio <= MAX_DIFF_RATIO) return { ratio };
  writeFileSync(diffOut, PNG.sync.write(diff));
  return { ratio, problem: `${(ratio * 100).toFixed(2)}% of pixels differ` };
}

/** Compares one ARIA snapshot with its baseline: exactly, line ends aside. */
export function compareAria(actual: string, baseline: string): string | undefined {
  const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
  return read(actual) === read(baseline) ? undefined : "the ARIA snapshot changed";
}
