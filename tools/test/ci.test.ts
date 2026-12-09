/**
 * What CI runs, and where (D152): the runner choice, the layout of a run, and the workflow's
 * shape. Each rule here has a seed in its comment's terms: the test goes red when the rule is
 * broken (MT-01's evidence).
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  ciEvent,
  coveringNightly,
  NIGHTLY_COVERS_MS,
  type Nightly,
  nightlyCovers,
  outputLines,
} from "../check/ci.ts";
import { JOBS } from "../check/jobs.ts";
import { ciMatrix, ciScope, FULL_LABEL, MACOS_PULL_REQUEST_LEGS } from "../check/matrix.ts";
import { affectedPackages, type Plan } from "../check/plan.ts";
import {
  BLACKSMITH_LINUX,
  chooseRunners,
  GITHUB_RUNNERS,
  pageStatus,
  type RunnerInputs,
  type Runners,
  usageMinutes,
} from "../check/runners.ts";
import { isReleaseVersion } from "../lib/release-version.ts";
import { fromRoot } from "../lib/repo.ts";
import { listPackages } from "../lib/workspace.ts";

const inputs = (over: Partial<RunnerInputs> = {}): RunnerInputs => ({
  policy: undefined,
  trusted: true,
  status: "UP",
  usage: 100,
  budget: 6000,
  threshold: 0.9,
  ...over,
});

describe("the runner choice (D152)", () => {
  it("uses Blacksmith for Linux while the month's usage is under its threshold", () => {
    const runners = chooseRunners(inputs({ usage: 5399 }));
    expect(runners.pool).toBe("blacksmith");
    expect(runners.linux).toEqual(BLACKSMITH_LINUX);
    // macOS and Windows never leave GitHub's runners.
    expect(runners.macos).toBe(GITHUB_RUNNERS.macos);
    expect(runners.windows).toEqual(GITHUB_RUNNERS.windows);
  });

  it("falls back to GitHub at the threshold, and on every doubt", () => {
    const github = (over: Partial<RunnerInputs>): string => {
      const runners = chooseRunners(inputs(over));
      expect(runners.linux).toEqual(GITHUB_RUNNERS.linux);
      return runners.pool;
    };
    expect(github({ usage: 5400 })).toBe("github");
    expect(github({ usage: 99999 })).toBe("github");
    expect(github({ usage: undefined })).toBe("github");
    expect(github({ status: undefined })).toBe("github");
    expect(github({ status: "HASISSUES" })).toBe("github");
    expect(github({ trusted: false })).toBe("github");
    expect(github({ policy: "github" })).toBe("github");
    expect(github({ policy: "blacksmiths" })).toBe("github");
    expect(github({ budget: Number.NaN })).toBe("github");
    expect(github({ threshold: 0 })).toBe("github");
    expect(github({ threshold: 1.5 })).toBe("github");
  });

  it("lets CI_RUNNERS=blacksmith pass the budget, never a fork's run or an outage", () => {
    expect(chooseRunners(inputs({ policy: "blacksmith", usage: 99999 })).pool).toBe("blacksmith");
    expect(chooseRunners(inputs({ policy: "blacksmith", usage: undefined })).pool).toBe(
      "blacksmith",
    );
    expect(chooseRunners(inputs({ policy: "blacksmith", trusted: false })).pool).toBe("github");
    expect(chooseRunners(inputs({ policy: "blacksmith", status: "DOWN" })).pool).toBe("github");
  });

  it("reads Blacksmith's usage and status, and nothing else", () => {
    expect(usageMinutes('{"summary":{"billing_minutes":12.5}}')).toBe(12.5);
    expect(usageMinutes('{"summary":{"billing_minutes":"12"}}')).toBeUndefined();
    expect(usageMinutes('{"summary":{"billing_minutes":-1}}')).toBeUndefined();
    expect(usageMinutes("not json")).toBeUndefined();
    expect(usageMinutes(undefined)).toBeUndefined();
    expect(pageStatus('{"page":{"status":"UP"}}')).toBe("UP");
    expect(pageStatus('{"page":{}}')).toBeUndefined();
    expect(pageStatus("<html>")).toBeUndefined();
  });
});

const github: Runners = { pool: "github", reason: "test", ...GITHUB_RUNNERS };
const blacksmith: Runners = { ...github, pool: "blacksmith", linux: BLACKSMITH_LINUX };

/** A plan for a change to `files`, affecting `packages`. */
const change = (files: string[], packages: string[]): Plan => ({
  base: "base",
  changed: files,
  packages,
});
const everything: Plan = { base: "base", changed: "all", packages: "all" };

const pr = ciScope({ name: "pull_request" });
const queue = ciScope({ name: "merge_group" });

describe("what runs when (D152)", () => {
  it("runs nothing for a bot's draft, and everything once it is ready", () => {
    const draft = ciScope({ name: "pull_request", draft: true, bot: true });
    expect(draft.run).toBe(false);
    const matrix = ciMatrix(draft, everything, github);
    expect([matrix.static, matrix.unit, matrix.windows, matrix.e2e].flat()).toEqual([]);
    expect(matrix.release).toBeNull();
    expect(ciScope({ name: "pull_request", draft: false, bot: true }).run).toBe(true);
    // A person's draft runs (D76: work-package drafts get CI while they are built).
    expect(ciScope({ name: "pull_request", draft: true, bot: false }).run).toBe(true);
  });

  it("gives a pull request its affected jobs on the pull-request legs", () => {
    expect(pr).toMatchObject({ run: true, scope: "affected", legs: "pull-request" });
    const matrix = ciMatrix(pr, everything, github);
    expect(matrix.windows.map((leg) => leg["os"])).not.toContain("windows-arm64");
    expect(matrix.e2e.map((leg) => leg["os"])).not.toContain("windows-arm64");
    // unit, hygiene and twelve integration groups (WP-18 gave the conformance kit its own, #225,
    // WP-20 its other modes theirs, and WP-19 the kit's on-demand libraries theirs).
    expect(matrix.windows.length).toBe(14);
    // WebKit on macOS in two parts (MT-10: one took up to 36 of its job's 35 minutes).
    expect(
      matrix.e2e
        .filter((leg) => leg["os"] === "macos")
        .map((leg) => [leg["browser"], leg["shard"]]),
    ).toEqual([
      ["webkit", "1/2"],
      ["webkit", "2/2"],
    ]);
    expect(
      ciMatrix(queue, everything, github).e2e.filter((leg) => leg["os"] === "macos"),
    ).toHaveLength(6);
  });

  it("gives a pull request at most five macOS legs, and the queue the rest", () => {
    const onMacos = (matrix: ReturnType<typeof ciMatrix>) =>
      [matrix.integration, matrix.e2e, matrix.rust, matrix.conformance]
        .flat()
        .filter((leg) => leg["os"] === "macos");
    // A runtime change: WebKit's two parts first, then the suites through real processes; the
    // rest wait for the queue.
    const runtime = change(["packages/runtime/src/a.ts"], ["@mostra/runtime"]);
    const ordinary = ciMatrix(pr, runtime, github);
    expect(onMacos(ordinary)).toHaveLength(MACOS_PULL_REQUEST_LEGS);
    expect(ordinary.integration.filter((leg) => leg["os"] === "macos")).toHaveLength(3);
    expect(ordinary.e2e.filter((leg) => leg["os"] === "macos")).toHaveLength(2);
    expect(ordinary.deferred).toEqual([
      "integration (macos, clients)",
      "integration (macos, remote)",
      "integration (macos, remote-access)",
      "integration (macos, extensions)",
      "integration (macos, conformance)",
      "integration (macos, conformance-adapters)",
      "integration (macos, kit)",
      "rust (macos)",
      "conformance (macos)",
    ]);
    // Linux and Windows x64 keep every leg (WP-W3), and the queue runs them all on macOS and
    // Windows arm64 too.
    expect(ordinary.rust.map((leg) => leg["os"])).toEqual(["linux", "windows-x64"]);
    expect(ordinary.conformance.map((leg) => leg["os"])).toEqual(["linux", "windows-x64"]);
    const queued = ciMatrix(queue, runtime, github);
    expect(onMacos(queued).length).toBeGreaterThan(MACOS_PULL_REQUEST_LEGS);
    for (const legs of [queued.rust, queued.conformance])
      expect(legs.map((leg) => leg["os"])).toEqual([
        "linux",
        "macos",
        "windows-x64",
        "windows-arm64",
      ]);
    expect(queued.deferred).toEqual([]);
    // A crate-only change fits: its macOS legs all stay.
    const crate = ciMatrix(pr, change(["crates/mostra-host/src/lib.rs"], []), github);
    expect(crate.deferred).toEqual([]);
    expect(crate.rust.map((leg) => leg["os"])).toContain("macos");
    expect(crate.conformance.map((leg) => leg["os"])).toContain("macos");
  });

  it("names each leg's Turbo cache apart from every other leg's on its OS (Opus review 9)", () => {
    const matrix = ciMatrix(queue, everything, github);
    const lists = {
      static: matrix.static,
      unit: matrix.unit,
      hygiene: matrix.hygiene,
      integration: matrix.integration,
      windows: matrix.windows,
      e2e: matrix.e2e,
      rust: matrix.rust,
      conformance: matrix.conformance,
    };
    const seen = new Set<string>();
    for (const [list, legs] of Object.entries(lists)) {
      for (const leg of legs) {
        expect(leg["cache"], list).toBeTruthy();
        const key = `${leg["os"] ?? "linux"} ${leg["cache"]}`;
        expect(seen.has(key), `${list}: ${key} twice`).toBe(false);
        seen.add(key);
      }
    }
    expect(matrix.integration.map((leg) => leg["cache"])).toContain("integration-verify-failures");
    expect(matrix.e2e.map((leg) => leg["cache"])).toContain("e2e-firefox-2of2");
  });

  it("gives the merge queue, the nightly run and ci:full every leg", () => {
    for (const scope of [
      queue,
      ciScope({ name: "schedule" }),
      ciScope({ name: "pull_request", labels: [FULL_LABEL] }),
      ciScope({ name: "workflow_dispatch" }),
    ]) {
      const matrix = ciMatrix(scope, everything, github);
      expect(matrix.legs).toBe("all");
      expect(matrix.windows.filter((leg) => leg["os"] === "windows-arm64").length).toBe(14);
      // Windows' slowest engines run in parts, together every test once: Firefox and Chromium on
      // x64 in two each (Chromium since WP-19), emulated Chromium on arm64 in four (WP-18, WP-20).
      const parts = (os: string, browser: string): (string | undefined)[] =>
        matrix.e2e
          .filter((leg) => leg["os"] === os && leg["browser"] === browser)
          .map((leg) => leg["shard"]);
      expect(parts("windows-arm64", "chromium")).toEqual(["1/5", "2/5", "3/5", "4/5", "5/5"]);
      expect(parts("windows-x64", "firefox")).toEqual(["1/2", "2/2"]);
      expect(parts("windows-x64", "chromium")).toEqual(["1/2", "2/2"]);
      expect(parts("linux", "firefox")).toEqual([undefined]);
      // Every engine on macOS in two parts (MT-10).
      for (const browser of ["chromium", "firefox", "webkit"])
        expect(parts("macos", browser)).toEqual(["1/2", "2/2"]);
      expect(matrix.release?.platforms.length).toBe(6);
    }
    expect(queue.scope).toBe("affected");
    expect(ciScope({ name: "schedule" }).scope).toBe("all");
    expect(ciScope({ name: "workflow_dispatch", full: false }).scope).toBe("affected");
  });

  it("skips a nightly run on a commit whose nightly run passed", () => {
    expect(ciScope({ name: "schedule", alreadyPassed: true }).run).toBe(false);
  });

  it("keeps both cache stores warm: a nightly run on Blacksmith runs its Linux legs on GitHub's runners too (#86)", () => {
    const nightly = ciScope({ name: "schedule" });
    const lists = (matrix: ReturnType<typeof ciMatrix>) => ({
      static: matrix.static,
      unit: matrix.unit,
      hygiene: matrix.hygiene,
      integration: matrix.integration,
      e2e: matrix.e2e,
      rust: matrix.rust,
      conformance: matrix.conformance,
    });
    const both = ciMatrix(nightly, everything, blacksmith);
    const alone = ciMatrix(nightly, everything, github);
    for (const [list, legs] of Object.entries(lists(both))) {
      const onBlacksmith = legs.filter((leg) => leg.runner.startsWith("blacksmith"));
      const twins = legs.filter(
        (leg) => leg["os"] === "linux-github" || /GitHub's/.test(leg["names"] ?? ""),
      );
      expect(onBlacksmith.length, list).toBeGreaterThan(0);
      // Every Blacksmith leg has its twin on GitHub's runners, under the same Turborepo cache
      // name: the same key, in the other store.
      expect(twins.map((leg) => leg["cache"]).sort(), list).toEqual(
        onBlacksmith.map((leg) => leg["cache"]).sort(),
      );
      for (const twin of twins) expect(twin.runner, list).toMatch(/^ubuntu-latest$/);
      // macOS and Windows legs are GitHub's already: they get no twin.
      expect(legs.filter((leg) => leg["os"] === "macos").length, list).toBe(
        lists(alone)[list as keyof ReturnType<typeof lists>].filter((leg) => leg["os"] === "macos")
          .length,
      );
    }
    expect(both.windows).toEqual(alone.windows);
    // Leg names, and so the logs and traces their jobs upload, stay unique.
    const names = both.integration.map((leg) => `${leg["os"]} ${leg["group"]}`);
    expect(new Set(names).size).toBe(names.length);
    // A nightly run already on GitHub's runners saves GitHub's store itself.
    expect(
      Object.values(lists(alone))
        .flat()
        .some((leg) => leg["os"] === "linux-github"),
    ).toBe(false);
    // Only runs on main save caches: a pull request or the queue on Blacksmith gets no twin.
    for (const scope of [
      pr,
      queue,
      ciScope({ name: "pull_request", labels: [FULL_LABEL] }),
      ciScope({ name: "workflow_dispatch" }),
    ])
      expect(
        Object.values(lists(ciMatrix(scope, everything, blacksmith)))
          .flat()
          .some((leg) => leg["os"] === "linux-github"),
        scope.reason,
      ).toBe(false);
    expect(
      ciMatrix(
        ciScope({ name: "workflow_dispatch", onMain: true }),
        everything,
        blacksmith,
      ).unit.map((leg) => leg["os"]),
    ).toEqual(["linux", "linux-github"]);
    expect(ciEvent("workflow_dispatch", {}, false, "refs/heads/main")).toMatchObject({
      onMain: true,
    });
    expect(ciEvent("workflow_dispatch", {}, false, "refs/heads/wp/13-share")).not.toHaveProperty(
      "onMain",
    );
  });

  it("repeats a passed nightly run once it is 5½ days old, inside both stores' 7-day eviction even when GitHub starts it late (#86)", () => {
    const now = Date.parse("2026-10-27T03:23:00Z");
    expect(nightlyCovers("2026-10-26T03:23:00Z", now)).toBe(true);
    expect(nightlyCovers(new Date(now - NIGHTLY_COVERS_MS + 60_000).toISOString(), now)).toBe(true);
    expect(nightlyCovers(new Date(now - NIGHTLY_COVERS_MS).toISOString(), now)).toBe(false);
    expect(nightlyCovers("2026-10-19T03:23:00Z", now)).toBe(false);
    expect(nightlyCovers(undefined, now)).toBe(false);
    expect(nightlyCovers("-", now)).toBe(false);
    expect(NIGHTLY_COVERS_MS).toBeLessThan(7 * 24 * 60 * 60 * 1000);
    // Day 0's run started 32 minutes late, day 6's on time: day 6 still runs everything, so the
    // caches are read again before day 7 (the Opus review of MT-02).
    expect(nightlyCovers("2026-10-20T03:55:00Z", Date.parse("2026-10-26T03:33:00Z"))).toBe(false);
  });

  it("counts only a nightly that ran its gates as covering its commit (GPT review of MT-02)", () => {
    const run = (sha: string, day: number, conclusion: string, gates: number): Nightly => ({
      headSha: sha,
      createdAt: `2026-10-${String(day).padStart(2, "0")}T03:23:00Z`,
      conclusion,
      gates,
    });
    // Newest first. The skips since the 20th renew nothing: the 20th's run is what covers.
    const skipping = [
      run("a", 25, "success", 0),
      run("a", 24, "success", 0),
      run("a", 20, "success", 70),
    ];
    expect(coveringNightly(skipping, "a")).toBe("2026-10-20T03:23:00Z");
    expect(nightlyCovers(coveringNightly(skipping, "a"), Date.parse("2026-10-27T03:23:00Z"))).toBe(
      false,
    );
    // A newer nightly on the commit that failed, or was cancelled, means nothing covers it.
    expect(coveringNightly([run("a", 25, "failure", 40), ...skipping], "a")).toBeUndefined();
    expect(coveringNightly([run("a", 25, "cancelled", 0), ...skipping], "a")).toBeUndefined();
    // Another commit's runs don't count, nor does a commit with none.
    expect(coveringNightly([run("b", 26, "success", 70), ...skipping], "a")).toBe(
      "2026-10-20T03:23:00Z",
    );
    expect(coveringNightly(skipping, "c")).toBeUndefined();
    expect(coveringNightly([], "a")).toBeUndefined();
  });

  it("checks no commit messages in the merge queue, whose merges are GitHub's", () => {
    expect(ciMatrix(queue, everything, github).static[0]?.["jobs"]).not.toContain("commits");
    expect(ciMatrix(pr, everything, github).static[0]?.["jobs"]).toContain("--job commits");
  });

  it("starts no machine for a job the change doesn't need", () => {
    const docs = ciMatrix(pr, change(["docs/design/README.md"], []), github);
    expect(docs.static).toHaveLength(1);
    expect(docs.static[0]?.["names"]).toBe("format-lint, boundaries, docs, commits");
    expect([docs.unit, docs.hygiene, docs.integration, docs.windows, docs.e2e].flat()).toEqual([]);
    expect(docs.release).toBeNull();
  });

  it("checks the advisories when a lockfile or their explanations change, and every night (MT-10)", () => {
    const explained = ciMatrix(pr, change(["osv-scanner.toml"], []), github);
    expect(explained.static[0]?.["names"]).toBe("format-lint, boundaries, advisories, commits");
    const locked = ciMatrix(pr, change(["Cargo.lock"], []), github);
    expect(locked.static[0]?.["names"]).toContain("advisories");
    const docs = ciMatrix(pr, change(["docs/design/README.md"], []), github);
    expect(docs.static[0]?.["names"]).not.toContain("advisories");
    expect(ciMatrix(queue, everything, github).static[0]?.["jobs"]).toContain("--job advisories");
  });

  it("runs a change to the dossier's generators as the tools' change alone (#102)", () => {
    const files = ["docs/design/work-packages/WP-28.md", "tools/design/wp_specs.py"];
    const design = ciMatrix(pr, change(files, affectedPackages(listPackages(), files)), github);
    expect(design.static[0]?.["names"]).toContain("docs");
    expect(design.unit.map((leg) => leg["os"])).toEqual(["linux"]);
    // The tools' own suites run on Windows too; nothing of the runtime's does.
    expect(design.windows.map((leg) => `${leg["os"]} ${leg["job"]}`)).toEqual(["windows-x64 unit"]);
    expect([design.hygiene, design.integration, design.e2e].flat()).toEqual([]);
    expect([design.rust, design.conformance].flat()).toEqual([]);
    expect(design.release).toBeNull();
  });

  it("puts Linux jobs on the chosen pool and the rest on GitHub's runners", () => {
    const matrix = ciMatrix(pr, everything, blacksmith);
    expect(matrix.static[0]?.runner).toBe(BLACKSMITH_LINUX.small);
    expect(matrix.unit[0]?.runner).toBe(BLACKSMITH_LINUX.large);
    const integration = matrix.integration.map((leg) => [leg["os"], leg.runner]);
    expect(integration).toContainEqual(["linux", BLACKSMITH_LINUX.large]);
    expect(integration).toContainEqual(["macos", "macos-latest"]);
    expect(new Set(matrix.windows.map((leg) => leg.runner))).toEqual(new Set(["windows-latest"]));
    // A release's bundles build and smoke-test on GitHub's images, whatever the pool.
    expect(matrix.release?.platforms.map((leg) => leg.runner)).toEqual([
      "macos-15",
      "macos-15-intel",
      "ubuntu-24.04",
      "ubuntu-24.04-arm",
      "windows-2025",
      "windows-11-arm",
    ]);
    expect(matrix.release?.npmSmoke.every((leg) => !leg.runner.startsWith("blacksmith"))).toBe(
      true,
    );
  });

  it("rehearses the release on linux-x64 for a package change, on every platform for distribution", () => {
    const code = ciMatrix(pr, change(["packages/cli/src/help.ts"], ["@mostra/cli"]), github);
    expect(code.release?.platforms.map((leg) => leg["platform"])).toEqual(["linux-x64"]);
    for (const file of [
      "pnpm-lock.yaml",
      "packages/bundle/scripts/build.ts",
      "packages/sdk/package.json",
      "packages/sdk/src/bundle/download.ts",
      ".github/workflows/release-build.yml",
      "tools/release/versions.ts",
    ]) {
      const matrix = ciMatrix(pr, change([file], []), github);
      expect(matrix.release?.platforms.length, file).toBe(6);
    }
    expect(ciMatrix(pr, change(["packages/cli/README.md"], []), github).release).toBeNull();
    // The crate is packaged in the rehearsal: a change to it alone, or to Cargo's inputs, runs
    // it on Linux, where `cargo package` runs (Opus review of MT-01, 4).
    for (const file of ["crates/mostra-host/src/lib.rs", "Cargo.lock", "rust-toolchain.toml"]) {
      const matrix = ciMatrix(pr, change([file], []), github);
      expect(
        matrix.release?.platforms.map((leg) => leg["platform"]),
        file,
      ).toEqual(["linux-x64"]);
    }
  });
});

describe("the plan job's event and outputs", () => {
  it("reads a pull request's draft, author and labels", () => {
    expect(
      ciEvent(
        "pull_request",
        {
          pull_request: {
            draft: true,
            user: { type: "Bot" },
            labels: [{ name: "dependencies" }, { name: FULL_LABEL }],
          },
        },
        false,
      ),
    ).toEqual({
      name: "pull_request",
      draft: true,
      bot: true,
      labels: ["dependencies", FULL_LABEL],
    });
    expect(ciEvent("workflow_dispatch", { inputs: { full: "false" } }, false)).toEqual({
      name: "workflow_dispatch",
      full: false,
    });
    expect(() => ciEvent("push", {}, false)).toThrow(/doesn't know/);
  });

  it("writes one output per part the workflow reads", () => {
    const workflow = parse(readFileSync(fromRoot(".github/workflows/ci.yml"), "utf8")) as {
      jobs: { plan: { outputs: Record<string, string> } };
    };
    const written = outputLines(ciMatrix(pr, everything, github)).map(
      (line) => line.split("=")[0] ?? "",
    );
    for (const name of written)
      expect(workflow.jobs.plan.outputs[name], name).toBe(`\${{ steps.plan.outputs.${name} }}`);
  });
});

interface Job {
  needs?: string | string[];
  if?: string;
  "runs-on"?: string;
  uses?: string;
  "timeout-minutes"?: number | string;
  steps?: { name?: string; if?: string; run?: string; "timeout-minutes"?: number }[];
}

describe("the CI workflow's shape (D152)", () => {
  const workflow = parse(readFileSync(fromRoot(".github/workflows/ci.yml"), "utf8")) as {
    on: Record<string, unknown>;
    jobs: Record<string, Job>;
  };
  const jobs = workflow.jobs;

  it("makes ci-ok wait for every other job", () => {
    const needs = jobs["ci-ok"]?.needs;
    expect([...(Array.isArray(needs) ? needs : [needs])].sort()).toEqual(
      Object.keys(jobs)
        .filter((name) => name !== "ci-ok")
        .sort(),
    );
  });

  it("ends a hung test run before its job's limit, so the failure steps keep its logs (#55)", () => {
    // A job GitHub cancels for its own limit runs no `if: failure()` step; a step's limit kills
    // every process of the step before anything looks at them. So `--deadline` reports first,
    // then the step's limit, then the job's, each with room for the one before it to finish.
    for (const [name, room] of [
      ["integration", 3],
      ["windows", 9],
    ] as const) {
      const job = jobs[name] as Job;
      const steps = job.steps ?? [];
      const at = steps.findIndex((step) => step.run?.includes("tools/check/cli.ts") ?? false);
      const step = steps[at];
      const deadline = Number(/--deadline (\d+)/.exec(step?.run ?? "")?.[1]);
      const stepLimit = step?.["timeout-minutes"] ?? Number.POSITIVE_INFINITY;
      const jobLimit = Number(job["timeout-minutes"]);
      expect(deadline, name).toBeGreaterThan(0);
      expect(stepLimit - deadline, name).toBeGreaterThanOrEqual(2);
      expect(jobLimit - stepLimit, name).toBeGreaterThanOrEqual(room);
      // The logs the deadline keeps are uploaded after it.
      expect(
        steps
          .slice(at + 1)
          .some((later) => later.if === "failure()" && later.name?.includes("logs")),
        name,
      ).toBe(true);
    }
  });

  it("hands every Mostra variable a job sets to the tasks Turbo runs", () => {
    // Turbo passes a task only the variables turbo.json names; MOSTRA_E2E_LOG_DIR once never
    // reached the e2e suites, so a failed leg kept nothing (MT-02).
    const turbo = JSON.parse(readFileSync(fromRoot("turbo.json"), "utf8")) as {
      globalPassThroughEnv?: string[];
      globalEnv?: string[];
      tasks: Record<string, { env?: string[]; passThroughEnv?: string[] }>;
    };
    const known = new Set([
      ...(turbo.globalPassThroughEnv ?? []),
      ...(turbo.globalEnv ?? []),
      ...Object.values(turbo.tasks).flatMap((task) => [
        ...(task.env ?? []),
        ...(task.passThroughEnv ?? []),
      ]),
    ]);
    // A check job of plain steps (rust) runs with the whole environment; Turbo's tasks don't.
    const viaTurbo = (run: string): boolean => {
      const named = /--job "?\$?([A-Za-z0-9-]+)"?/.exec(run)?.[1];
      if (named === "JOB") return true; // the Windows legs' unit, hygiene and integration
      return JOBS.some((check) => check.name === named && check.tasks !== undefined);
    };
    const handed: string[] = [];
    for (const [name, job] of Object.entries(jobs)) {
      const steps = job.steps ?? [];
      const jobEnv = (job as { env?: Record<string, string> }).env ?? {};
      for (const step of steps) {
        if (!step.run?.includes("tools/check/cli.ts") || !viaTurbo(step.run)) continue;
        const env = { ...jobEnv, ...((step as { env?: Record<string, string> }).env ?? {}) };
        for (const key of Object.keys(env))
          if (key.startsWith("MOSTRA_")) handed.push(`${name}: ${key}`);
      }
    }
    // The e2e legs and the integration legs both hand their log directories over.
    expect(handed).toContain("e2e: MOSTRA_E2E_LOG_DIR");
    expect(handed).toContain("integration: MOSTRA_TEST_LOG_DIR");
    expect(handed.filter((entry) => !known.has(entry.split(": ")[1] as string))).toEqual([]);
  });

  it("hands Windows PowerShell its module analysis cache through Turbo (#196)", () => {
    // Turbo's strict mode drops every variable turbo.json doesn't name, and its built-in list has
    // neither. Without PSModuleAnalysisCachePath (the runner image's prebuilt cache) each
    // powershell.exe a test starts spends 22-30 s rebuilding it, against 0.5 s (VERIFIED_FACTS).
    const turbo = JSON.parse(readFileSync(fromRoot("turbo.json"), "utf8")) as {
      globalPassThroughEnv?: string[];
    };
    expect(turbo.globalPassThroughEnv).toEqual(
      expect.arrayContaining(["PSModuleAnalysisCachePath", "PSModulePath"]),
    );
  });

  it("keeps the e2e daemons' logs and ledgers from a failed run (#39)", () => {
    const steps = (jobs["e2e"] as Job).steps ?? [];
    const run = steps.find((step) => step.run?.includes("--job e2e"));
    expect((run as { env?: Record<string, string> } | undefined)?.env?.["MOSTRA_E2E_LOG_DIR"]).toBe(
      `\${{ runner.temp }}/mostra-e2e-logs`,
    );
    const kept = steps.find((step) => step.name?.includes("logs and ledgers"));
    expect(kept?.if).toBe("failure()");
    expect((kept as { with?: Record<string, string> } | undefined)?.with?.["path"]).toBe(
      `\${{ runner.temp }}/mostra-e2e-logs`,
    );
  });

  it("passes ci-ok only on results known to be good", () => {
    const step = jobs["ci-ok"]?.steps?.find((step) => step.name === "All gates passed");
    expect(step?.run).toBe("node tools/check/starved.ts verdict");
    // The step as CI runs it, over `toJSON(needs)`: the plan, then gates with these results.
    const passes = (results: readonly string[]): boolean =>
      spawnSync("bash", ["-e", "-c", step?.run as string], {
        cwd: fromRoot(),
        env: {
          ...process.env,
          NEEDS: JSON.stringify({
            plan: { result: "success" },
            ...Object.fromEntries(results.map((result, i) => [`gate${i}`, { result }])),
          }),
        },
        stdio: "ignore",
      }).status === 0;
    expect(passes(["success", "skipped", "success"])).toBe(true);
    // A leg that never got a runner is `abandoned` (#90's run 40529498029, a macOS leg): it fails
    // unless the starved job retried it and the retry passed (#210, tools/test/starved.test.ts).
    for (const bad of [
      "failure",
      "cancelled",
      "abandoned",
      "timed_out",
      "",
      "a-result-github-adds",
    ]) {
      expect(passes(["success", bad, "success"]), bad).toBe(false);
    }
    expect(passes([])).toBe(true);
    expect(
      spawnSync("bash", ["-e", "-c", step?.run as string], {
        cwd: fromRoot(),
        env: { ...process.env, NEEDS: "{}" },
        stdio: "ignore",
      }).status,
    ).not.toBe(0);
  });

  it("never lets ci-ok skip when the plan failed", () => {
    expect(jobs["ci-ok"]?.if).toBe(
      "always() && (needs.plan.result != 'success' || needs.plan.outputs.run == 'true')",
    );
  });

  it("runs every job but the plan on the machines the plan lists", () => {
    for (const [name, job] of Object.entries(jobs)) {
      if (["plan", "ci-ok", "dependency-review", "starved"].includes(name)) continue;
      // A retry twin runs the legs the starved job hands it (#210, tools/test/starved.test.ts).
      if (name.endsWith("-retry")) {
        expect(job.if, name).toContain(`needs.starved.outputs.${name.slice(0, -"-retry".length)}`);
        continue;
      }
      if (job.uses) {
        expect(job.if, name).toContain(`needs.plan.outputs.${name}`);
        continue;
      }
      expect(job["runs-on"], name).toBe(`\${{ matrix.leg.runner }}`);
      expect(job.if, name).toBe(`needs.plan.outputs.${name} != '[]'`);
    }
  });

  it("rehearses the release as a rehearsal; release.yml builds it as a release (every platform)", () => {
    const release = parse(readFileSync(fromRoot(".github/workflows/release.yml"), "utf8")) as {
      jobs: Record<string, Job & { with?: Record<string, unknown> }>;
    };
    const ciCall = jobs["release"] as Job & { with?: Record<string, unknown> };
    expect(ciCall.with?.["rehearsal"]).toBe(true);
    const releaseCall = release.jobs["build"];
    expect(releaseCall?.uses).toBe("./.github/workflows/release-build.yml");
    expect(releaseCall?.with?.["rehearsal"] ?? false).toBe(false);
    const platforms = JSON.parse(String(releaseCall?.with?.["platforms"])) as {
      platform: string;
    }[];
    // Every platform a bundle exists for (`BUNDLE_PLATFORMS`), Windows' since WP-W3 (D146): the
    // release needs each one's bundle, and CI's full rehearsal builds the same list.
    const every = [
      "darwin-arm64",
      "darwin-x64",
      "linux-arm64",
      "linux-x64",
      "win32-arm64",
      "win32-x64",
    ];
    expect(platforms.map((leg) => leg.platform).sort()).toEqual(every);
    const full = ciMatrix(queue, everything, github).release;
    expect(full?.platforms.map((leg) => leg["platform"]).sort()).toEqual(every);
    const npm = JSON.parse(String(releaseCall?.with?.["npm-smoke"])) as { platform: string }[];
    expect(npm.map((leg) => leg.platform).sort()).toEqual(
      [...(full?.npmSmoke ?? [])].map((leg) => leg["platform"]).sort(),
    );
    expect(npm.map((leg) => leg.platform)).toEqual(
      expect.arrayContaining(["win32-x64", "win32-arm64"]),
    );
  });

  it("saves caches only on main, and every job that restores Turbo's cache saves it there", () => {
    interface Step {
      uses?: string;
      if?: string;
      id?: string;
      with?: Record<string, unknown>;
    }
    // Saved only on main: the condition requires it, and nothing in it can lift the requirement.
    const onMain = (condition: string | undefined): boolean =>
      condition?.includes("github.ref == 'refs/heads/main'") === true && !condition.includes("||");
    const check = (where: string, list: Step[]): void => {
      for (const step of list) {
        const uses = step.uses ?? "";
        // `actions/cache` itself saves on every run, pull requests' included.
        expect(uses.startsWith("actions/cache@"), `${where}: ${uses}`).toBe(false);
        if (uses.startsWith("actions/cache/save@")) expect(onMain(step.if), where).toBe(true);
        if (uses.startsWith("Swatinem/rust-cache@"))
          expect(step.with?.["save-if"], where).toBe(`\${{ github.ref == 'refs/heads/main' }}`);
      }
    };
    for (const action of ["setup", "browsers"]) {
      const file = parse(
        readFileSync(fromRoot(`.github/actions/${action}/action.yml`), "utf8"),
      ) as {
        runs: { steps: Step[] };
      };
      check(action, file.runs.steps);
    }
    for (const [name, job] of Object.entries(jobs)) {
      const steps = ((job as { steps?: Step[] }).steps ?? []) as Step[];
      check(name, steps);
      const setup = steps.find((step) => step.uses === "./.github/actions/setup");
      if (!setup || name === "plan") continue;
      expect(setup.id, name).toBe("setup");
      // The leg's own cache name, from the plan (Opus review 9).
      expect(setup.with?.["job"], name).toBe(`\${{ matrix.leg.cache }}`);
      const saves = steps.filter(
        (step) =>
          step.uses?.startsWith("actions/cache/save@") &&
          step.with?.["key"] === `\${{ steps.setup.outputs.turbo-key }}`,
      );
      expect(saves.length, `${name} restores Turbo's cache and never saves it`).toBeGreaterThan(0);
      // Also after a failed run, never a cancelled one: Turbo caches only the tasks that passed,
      // so a cold run that fails still leaves them for the next (the Opus review of MT-02).
      for (const save of saves) expect(save.if, name).toMatch(/^\$\{\{ !cancelled\(\) && /);
    }
  });

  it("bounds every network call the runner choice makes, so a hung vendor means GitHub (Opus review 3)", () => {
    const action = parse(readFileSync(fromRoot(".github/actions/runners/action.yml"), "utf8")) as {
      runs: { steps: { run?: string }[] };
    };
    const script = action.runs.steps.map((step) => step.run ?? "").join("\n");
    const curls = script.split("\n").filter((line) => /\bcurl\b/.test(line));
    expect(curls.length).toBeGreaterThan(0);
    for (const line of curls) expect(line, line.trim()).toMatch(/--max-time \d+/);
    const calls = [...script.matchAll(/(\S+\s+)?"\$dir\/blacksmith" (\w+)/g)];
    expect(calls.map((call) => call[2])).toEqual(["auth", "usage"]);
    for (const call of calls) expect(call[1]?.trim(), call[0]).toMatch(/^timeout$|^\d+$/);
    expect(script).toMatch(/timeout 30 "\$dir\/blacksmith" auth/);
    expect(script).toMatch(/timeout 30 "\$dir\/blacksmith" usage/);
  });

  it("is triggered by pull requests ready for review, the queue, the night and hand only", () => {
    expect(Object.keys(workflow.on).sort()).toEqual(
      ["merge_group", "pull_request", "schedule", "workflow_dispatch"].sort(),
    );
    expect((workflow.on["pull_request"] as { types: string[] }).types).toContain(
      "ready_for_review",
    );
  });
});

describe("the release's harness plugin (D162, WP-14's Opus review)", () => {
  interface Step {
    id?: string;
    name?: string;
    if?: string;
    uses?: string;
    run?: string;
    env?: Record<string, string>;
    with?: Record<string, unknown>;
  }
  interface ReleaseJob {
    needs?: string | string[];
    if?: string;
    environment?: string;
    uses?: string;
    with?: Record<string, unknown>;
    outputs?: Record<string, string>;
    steps?: Step[];
  }
  const load = (file: string) =>
    parse(readFileSync(fromRoot(file), "utf8")) as { jobs: Record<string, ReleaseJob> };
  const release = load(".github/workflows/release.yml").jobs;
  const build = load(".github/workflows/release-build.yml").jobs;
  const text = (job: ReleaseJob | undefined): string => JSON.stringify(job ?? {});
  /** A GitHub Actions expression, `${{ inner }}`, as the workflow writes it. */
  const expression = (inner: string): string => `$\{{ ${inner} }}`;

  it("keeps the deploy key away from installed code: the key's job installs nothing", () => {
    // `plugin-build` installs and builds with no secret and no environment; `plugin` holds the
    // key and runs only checked-out scripts on Node.js (repo lint holds those to built-ins).
    const builder = release["plugin-build"];
    const publisher = release["plugin"];
    expect(builder?.environment).toBeUndefined();
    expect(text(builder)).not.toMatch(/secrets\./);
    expect(publisher?.environment).toBe("release");
    expect(text(publisher)).toContain("secrets.PLUGIN_DEPLOY_KEY");
    for (const step of publisher?.steps ?? []) {
      expect(step.uses ?? "", step.name).not.toMatch(/\.\/\.github\/actions\/setup/);
      expect(step.run ?? "", step.name).not.toMatch(/\b(pnpm|npm|npx|yarn|corepack)\b/);
    }
    // The tree it publishes is the one the build job checked.
    expect(text(publisher)).toContain("needs.plugin-build.outputs.digest");
    expect(text(publisher)).toMatch(/sha256sum --check/);
  });

  it("builds the CLI and discloses the plugin's telemetry endpoint from one value", () => {
    // The plan reads the endpoint once; the bundles, the npm packages and the plugin's README all
    // take that one value, so the README never says "no usage data" of a CLI that sends some.
    const plan = text(release["plan"]);
    expect(plan).toContain("vars.MOSTRA_RELEASE_TELEMETRY_ENDPOINT");
    expect(release["build"]?.with?.["telemetry-endpoint"]).toBe(
      expression("needs.plan.outputs.telemetry-endpoint"),
    );
    const builds = Object.values(build)
      .flatMap((job) => job.steps ?? [])
      .filter((step) => /bundle\/scripts\/build\.ts|turbo run build/.test(step.run ?? ""));
    expect(builds.length).toBe(2);
    for (const step of builds)
      expect(step.env?.["MOSTRA_RELEASE_TELEMETRY_ENDPOINT"], step.name).toBe(
        expression("inputs.telemetry-endpoint"),
      );
    const pluginBuild = (release["plugin-build"]?.steps ?? []).find((step) =>
      (step.run ?? "").includes("tools/plugins/cli.ts build"),
    );
    expect(pluginBuild?.env?.["MOSTRA_RELEASE_TELEMETRY_ENDPOINT"]).toBe(
      expression("needs.plan.outputs.telemetry-endpoint"),
    );
    // Turbo hands the CLI's build the variable, and hashes it.
    const cli = JSON.parse(readFileSync(fromRoot("packages/cli/turbo.json"), "utf8")) as {
      tasks: { build: { env?: string[] } };
    };
    expect(cli.tasks.build.env).toContain("MOSTRA_RELEASE_TELEMETRY_ENDPOINT");
  });

  it("refuses to publish a release without the telemetry endpoint (#383, D193 item 1)", () => {
    const plan = release["plan"];
    const steps = plan?.steps ?? [];
    const at = steps.findIndex((step) => step.name === "A release carries the telemetry endpoint");
    const guard = steps[at];
    // After the plan, on the value the builds take, in a run that publishes the packages or the
    // plugin (whose README discloses the endpoint, the review of #389): a run with nothing to
    // publish (a docs redeploy by hand) still passes with no variable.
    expect(at).toBeGreaterThan(steps.findIndex((step) => step.id === "plan"));
    expect(guard?.if).toBe(
      "steps.plan.outputs.publish == 'true' || steps.plan.outputs.plugin == 'true'",
    );
    expect(release["plugin-build"]?.if).toContain("needs.plan.outputs.plugin == 'true'");
    expect(guard?.env?.["TELEMETRY_ENDPOINT"]).toBe(
      expression("steps.plan.outputs.telemetry-endpoint"),
    );
    expect(plan?.outputs?.["telemetry-endpoint"]).toBe(
      expression("steps.plan.outputs.telemetry-endpoint"),
    );
    // The step as the release runs it, from the repository's root (it reads the CLI's own rule).
    const run = (endpoint: string | undefined) => {
      const env: Record<string, string> = { ...process.env } as Record<string, string>;
      delete env["TELEMETRY_ENDPOINT"];
      if (endpoint !== undefined) env["TELEMETRY_ENDPOINT"] = endpoint;
      return spawnSync("bash", ["-e", "-c", guard?.run as string], {
        cwd: fromRoot(),
        env,
        encoding: "utf8",
      });
    };
    const passed = run("https://telemetry.mostradev.com/v1/events");
    expect(passed.status, passed.stderr).toBe(0);
    expect(passed.stdout).toContain("https://telemetry.mostradev.com/v1/events");
    for (const bad of [
      undefined,
      "",
      "none",
      "https://",
      "http://telemetry.example/v1/events",
      // Loopback http: is the CLI's, for tests, never a release's.
      "http://127.0.0.1:9/v1/events",
      // The CLI takes no credentials (and the log never shows them).
      "https://user:secret-token@telemetry.example/v1/events",
      // Addresses the URL parser rewrites: the CLI would send elsewhere than the variable says.
      "https://telemetry.example/v1 events",
      " https://telemetry.example/v1/events",
      "HTTPS://Telemetry.Example/v1/events",
    ]) {
      const refused = run(bad);
      expect(refused.status, String(bad)).not.toBe(0);
      expect(refused.stdout, String(bad)).toContain(
        "::error::The repository variable MOSTRA_RELEASE_TELEMETRY_ENDPOINT",
      );
      expect(refused.stdout + refused.stderr).not.toContain("secret-token");
    }
  });

  it("accepts exactly the release versions the tools accept", () => {
    const guard = (release["plugin-build"]?.steps ?? [])
      .map((step) => step.run ?? "")
      .map((run) => /=~ \^(.+)\$ \]\]/.exec(run)?.[1])
      .find((found) => found !== undefined);
    expect(guard).toBeDefined();
    const workflow = new RegExp(`^${(guard as string).replaceAll("\\\\", "\\")}$`);
    for (const version of [
      "1.2.3",
      "0.8.0",
      "1.2.3-rc.1",
      "1.2.3+build",
      "1.2",
      "v1.2.3",
      "1.2.3-",
    ])
      expect(workflow.test(version), version).toBe(isReleaseVersion(version));
  });
});
