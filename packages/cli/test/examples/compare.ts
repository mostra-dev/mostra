/**
 * How the examples job compares a render with its committed baseline (EN-03): both screenshots
 * within a small pixel tolerance, both ARIA snapshots exactly but for the time of day.
 */
import { readFileSync, writeFileSync } from "node:fs";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";

/** The share of a screenshot's pixels that may differ from its baseline: antialiasing, never a change. */
export const MAX_DIFF_RATIO = 0.002;

/** Compares one PNG with its baseline; returns a problem, or nothing, writing the difference then. */
export function comparePng(actual: string, baseline: string, diffOut: string): string | undefined {
  const a = PNG.sync.read(readFileSync(actual));
  const b = PNG.sync.read(readFileSync(baseline));
  if (a.width !== b.width || a.height !== b.height) {
    return `size ${a.width}×${a.height}, the baseline's ${b.width}×${b.height}`;
  }
  const diff = new PNG({ width: a.width, height: a.height });
  const changed = pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold: 0.1 });
  const ratio = changed / (a.width * a.height);
  if (ratio <= MAX_DIFF_RATIO) return undefined;
  writeFileSync(diffOut, PNG.sync.write(diff));
  return `${(ratio * 100).toFixed(2)}% of pixels differ`;
}

/**
 * An ARIA snapshot with the time of day taken out. A live page shows when its data last loaded
 * ("Updated 5:13 PM"), and verify renders with the clock fixed at the run's start (D138), so that
 * one line differs every run; everything else in the snapshot must match exactly. The pixels'
 * tolerance absorbs the few glyphs it changes in the screenshots.
 */
export function steadyAria(text: string): string {
  return text.replace(/\b\d{1,2}:\d{2}(?::\d{2})?(?:\s?[AP]M)?\b/g, "<time>");
}
