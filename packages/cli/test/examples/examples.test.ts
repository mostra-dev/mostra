/**
 * Every template and every example of the Agent Skill, through the real CLI, as an agent meets
 * them (EN-03, AU-06, LL-06): `mostra new --template <name>` writes a page that `mostra verify`
 * passes with no error and no warning, with its `AGENTS.md` carrying the template's notes; each
 * Skill example passes as it is; and what each renders, its two screenshots and its two ARIA
 * snapshots, matches the baselines committed in `tests/baselines/<entry>/`, which the docs site's
 * gallery shows (D186). The `examples` CI job runs it on Linux, where the baselines were made.
 *
 * `MOSTRA_BASELINES=update` writes what rendered into the baselines instead of comparing (review
 * the images before committing them: docs/agents/update-baselines.md). On a mismatch, the actual
 * renders and a difference image go to `tests/baselines/.actual/<entry>/`, which CI keeps.
 * `MOSTRA_EXAMPLES_SHARD=<i>/<n>` runs every n-th entry from the i-th, so the job can split.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ARTIFACT_TEMPLATES } from "@mostra/protocol";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cli, envelope, type TestHome, testHome } from "../support.ts";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const BASELINES = join(ROOT, "tests", "baselines");
const ACTUAL = join(BASELINES, ".actual");
const UPDATE = process.env["MOSTRA_BASELINES"] === "update";
/** Baselines are made and compared on Linux only: fonts and anti-aliasing differ elsewhere. */
const COMPARE = process.platform === "linux" || UPDATE;
const VERIFY_MS = 300_000;

/** The share of pixels that may differ beyond pixelmatch's per-pixel threshold. */
const MAX_DIFF_RATIO = 0.002;

/** One gallery entry: a template made through `mostra new`, or a Skill example as it stands. */
interface Entry {
  readonly id: string;
  readonly kind: "template" | "example";
  readonly name: string;
}

const SKILL_EXAMPLES = join(ROOT, "skills", "mostra", "assets", "examples");

/** Every entry, in the gallery's order: the templates first, then the Skill's examples. */
export const ENTRIES: readonly Entry[] = [
  ...ARTIFACT_TEMPLATES.map((name): Entry => ({ id: `template-${name}`, kind: "template", name })),
  ...readdirSync(SKILL_EXAMPLES)
    .sort()
    .map((name): Entry => ({ id: `example-${name}`, kind: "example", name })),
];

function shard(entries: readonly Entry[]): readonly Entry[] {
  const spec = process.env["MOSTRA_EXAMPLES_SHARD"];
  if (!spec) return entries;
  const [index, count] = spec.split("/").map(Number) as [number, number];
  return entries.filter((_, position) => position % count === index - 1);
}

let home: TestHome;

beforeAll(() => {
  // A fixed zone, so a page that prints a time renders the same on every runner.
  home = testHome({ TZ: "UTC" });
});

afterAll(async () => {
  await home?.cleanup();
});

interface Verdict {
  readonly status: string;
  readonly diagnostics: readonly { severity: string; code: string; message: string }[];
  readonly screenshots: readonly { viewport: string; path: string }[];
  readonly aria: readonly { viewport: string; path: string }[];
}

/** Makes the entry's artifact directory: through `mostra new`, or a copy of the example. */
async function make(entry: Entry): Promise<string> {
  const dir = join(home.root, "pages", entry.id);
  if (entry.kind === "example") {
    cpSync(join(SKILL_EXAMPLES, entry.name), dir, { recursive: true });
    return dir;
  }
  const created = envelope(
    await cli(["new", dir, "--template", entry.name, "--json"], { env: home.env }),
  );
  expect(created.ok, JSON.stringify(created.error)).toBe(true);
  // The scaffold carries the template's notes, and Claude Code's pointer to them (AX-06).
  const agents = readFileSync(join(dir, "AGENTS.md"), "utf8");
  expect(agents).toContain(`## This page's template: ${entry.name}`);
  expect(agents).toMatch(/npx -y @mostra\/cli@\d+\.\d+\.\d+/);
  expect(readFileSync(join(dir, "CLAUDE.md"), "utf8")).toBe("@AGENTS.md\n");
  expect(readFileSync(join(dir, "index.tsx"), "utf8")).toMatch(/^ {2}id: "art_[0-9A-Z]{26}",$/m);
  return dir;
}

/** Compares one PNG with its baseline; returns a problem, or nothing. */
function comparePng(actual: string, baseline: string, diffOut: string): string | undefined {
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
function steadyAria(text: string): string {
  return text.replace(/\b\d{1,2}:\d{2}(?::\d{2})?(?:\s?[AP]M)?\b/g, "<time>");
}

/** Checks a verdict's renders against the entry's baselines, or writes them under `update`. */
function checkBaselines(entry: Entry, verdict: Verdict): void {
  const dir = join(BASELINES, entry.id);
  const actualDir = join(ACTUAL, entry.id);
  const renders = [
    ...verdict.screenshots.map((shot) => ({ file: `${shot.viewport}.png`, path: shot.path })),
    ...verdict.aria.map((aria) => ({ file: `${aria.viewport}.aria.yml`, path: aria.path })),
  ];
  expect(renders.map((render) => render.file).sort()).toEqual([
    "desktop.aria.yml",
    "desktop.png",
    "mobile.aria.yml",
    "mobile.png",
  ]);
  if (UPDATE) {
    mkdirSync(dir, { recursive: true });
    for (const render of renders) cpSync(render.path, join(dir, render.file));
    return;
  }
  const problems: string[] = [];
  for (const render of renders) {
    const baseline = join(dir, render.file);
    const keep = (): void => {
      mkdirSync(actualDir, { recursive: true });
      cpSync(render.path, join(actualDir, render.file));
    };
    if (!existsSync(baseline)) {
      keep();
      problems.push(`${render.file}: no baseline committed`);
      continue;
    }
    if (render.file.endsWith(".png")) {
      mkdirSync(actualDir, { recursive: true });
      const problem = comparePng(
        render.path,
        baseline,
        join(actualDir, render.file.replace(".png", ".diff.png")),
      );
      if (problem) {
        keep();
        problems.push(`${render.file}: ${problem}`);
      }
    } else if (
      steadyAria(readFileSync(render.path, "utf8")) !== steadyAria(readFileSync(baseline, "utf8"))
    ) {
      keep();
      problems.push(`${render.file}: the ARIA snapshot changed`);
    }
  }
  expect(problems, `renders differ from tests/baselines/${entry.id}`).toEqual([]);
}

describe("every template and example passes verify, as committed (EN-03, AU-06)", () => {
  for (const entry of shard(ENTRIES)) {
    it(
      `${entry.kind} ${entry.name}`,
      async () => {
        const dir = await make(entry);
        const ran = await cli(["verify", dir, "--screenshots", "always", "--json"], {
          env: home.env,
          timeoutMs: VERIFY_MS,
        });
        const result = envelope(ran);
        const verdict = result.result as Verdict;
        expect(verdict.status, ran.stdout).toBe("pass");
        const findings = verdict.diagnostics
          .filter((d) => d.severity === "error" || d.severity === "warning")
          .map((d) => `${d.severity} ${d.code}: ${d.message}`);
        expect(findings).toEqual([]);
        // Nothing still loading where the page should show its data.
        for (const aria of verdict.aria) {
          expect(readFileSync(aria.path, "utf8")).not.toMatch(/Loading/);
        }
        if (COMPARE) checkBaselines(entry, verdict);
      },
      VERIFY_MS + 60_000,
    );
  }
});
