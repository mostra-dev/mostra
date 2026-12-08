/**
 * What a CI run runs, and where (D152): the jobs of `pnpm check` (jobs.ts) laid out on machines
 * for one event. The plan job computes it once and every other job reads its part, so a job no
 * change needs never takes a runner, and the rules of what runs when live here, under test,
 * rather than in workflow expressions.
 *
 * - **Scope** is the packages a run checks: `affected` (the change since its base) or `all`.
 * - **Legs** are the machines: `pull-request` legs are Linux, macOS and Windows x64 (WebKit alone
 *   among macOS's browsers), with the release rehearsed on linux-x64 alone unless distribution
 *   files changed; `all` adds Windows arm64, Chromium and Firefox on macOS, and rehearses every
 *   platform.
 *
 * | Event | Scope | Legs |
 * |---|---|---|
 * | `pull_request` | affected | pull-request |
 * | `pull_request` labelled `ci:full` | all | all |
 * | `pull_request`, a bot's draft | nothing runs until it is ready for review |
 * | `merge_group` | affected | all |
 * | `schedule` (main, nightly) | all | all, unless the last nightly run passed on this commit |
 * | `workflow_dispatch` | all, or affected with `full: false` | all |
 *
 * A run on `main` (the nightly, or one by hand there) is the only one that saves caches, and when
 * its Linux legs run on Blacksmith each also runs on GitHub's runners, so both stores stay warm
 * (#86, {@link bothStores}).
 */
import { JOBS, type JobName } from "./jobs.ts";
import { type Plan, touches } from "./plan.ts";
import { GITHUB_RUNNERS, type Runners } from "./runners.ts";

/** The label that asks a pull request for the merge queue's full run on every push. */
export const FULL_LABEL = "ci:full";

/** The event a run is for. */
export interface CiEvent {
  readonly name: "pull_request" | "merge_group" | "schedule" | "workflow_dispatch";
  /** A pull request that is a draft. */
  readonly draft?: boolean;
  /** A pull request a bot opened (Renovate). */
  readonly bot?: boolean;
  /** A pull request's labels. */
  readonly labels?: readonly string[];
  /** `workflow_dispatch`'s `full` input (default true). */
  readonly full?: boolean;
  /** For `schedule`: the last nightly run on this commit passed. */
  readonly alreadyPassed?: boolean;
  /** For `workflow_dispatch`: the run is on `main`, whose runs save the caches. */
  readonly onMain?: boolean;
}

/** What the run checks, before the plan is made. */
export interface CiScope {
  /** The event the run is for. */
  readonly event: CiEvent["name"];
  /** False when the run checks nothing at all (a bot's draft, a nightly run already done). */
  readonly run: boolean;
  readonly reason: string;
  readonly scope: "affected" | "all";
  readonly legs: "pull-request" | "all";
  /** A run on `main`, the only kind that saves caches (the nightly, or one by hand there). */
  readonly saves: boolean;
}

/** Decides the scope from the event alone, so the plan is made with the right base. */
export function ciScope(event: CiEvent): CiScope {
  const saves =
    event.name === "schedule" || (event.name === "workflow_dispatch" && event.onMain === true);
  const of = (
    run: boolean,
    reason: string,
    scope: CiScope["scope"],
    legs: CiScope["legs"],
  ): CiScope => ({ event: event.name, run, reason, scope, legs, saves });
  const none = (reason: string): CiScope => of(false, reason, "affected", "all");
  switch (event.name) {
    case "pull_request":
      if (event.draft && event.bot)
        return none(
          "a bot's draft pull request runs nothing; mark it ready for review (gh pr ready) to run CI",
        );
      return event.labels?.includes(FULL_LABEL)
        ? of(true, `labelled ${FULL_LABEL}`, "all", "all")
        : of(true, "a pull request", "affected", "pull-request");
    case "merge_group":
      return of(true, "the merge queue", "affected", "all");
    case "schedule":
      return event.alreadyPassed
        ? none("the last nightly run already passed on this commit")
        : of(true, "the nightly run on main", "all", "all");
    case "workflow_dispatch":
      return event.full === false
        ? of(true, "started by hand", "affected", "all")
        : of(true, "started by hand, full", "all", "all");
  }
}

/** One machine of a matrix. `runner` is its `runs-on` label. */
export interface Leg {
  readonly runner: string;
  readonly [key: string]: string;
}

/** The release rehearsal (`release-build.yml`): which bundles to build and smoke-test. */
export interface Rehearsal {
  /** The bundle and smoke legs: platform and runner. */
  readonly platforms: readonly Leg[];
  /** The npm path on an older Node.js. */
  readonly npmSmoke: readonly Leg[];
  /** The runner of the jobs that pack, dry-run and check the old-Node.js refusal. */
  readonly linux: string;
  /** Why every platform, or why linux-x64 alone. */
  readonly reason: string;
}

/** The whole layout of a run. Empty lists are jobs the run skips. */
export interface CiMatrix extends CiScope {
  /** The `pnpm check` jobs that apply (the plan's view, for the summary). */
  readonly jobs: readonly JobName[];
  /** `--affected`, or empty for a full run: every job passes it to `pnpm check`. */
  readonly scopeFlag: string;
  /** The cheap Linux checks, together on one machine: `jobs` is their `--job` arguments. */
  readonly static: readonly Leg[];
  readonly unit: readonly Leg[];
  readonly hygiene: readonly Leg[];
  readonly integration: readonly Leg[];
  readonly windows: readonly Leg[];
  readonly e2e: readonly Leg[];
  readonly rust: readonly Leg[];
  readonly conformance: readonly Leg[];
  /** Linux only, where the baselines were made: two machines, each half of the entries. */
  readonly examples: readonly Leg[];
  /** Absent when no published package or distribution file changed. */
  readonly release: Rehearsal | null;
  /** Legs this pull request leaves to the merge queue, which runs every leg (the summary's). */
  readonly deferred: readonly string[];
}

/**
 * GitHub runs at most five macOS jobs at once, on every plan (VERIFIED_FACTS, MT-01), so a pull
 * request gets at most five macOS legs: a sixth would only wait for a free one. They are taken in
 * this order, the rest left to the merge queue, which runs every leg before anything merges.
 */
export const MACOS_PULL_REQUEST_LEGS = 5;

/** The checks that need no browser, real process or Rust toolchain: one machine runs them all. */
const STATIC_JOBS: readonly JobName[] = [
  "format-lint",
  "types",
  "build",
  "boundaries",
  "api",
  "licenses",
  "advisories",
  "docs",
  "commits",
];

/** Integration groups per platform (packages/runtime/vitest.config.ts, D151 item 8). */
const POSIX_GROUPS = [
  "core",
  "remote",
  "remote-access",
  "verify",
  "verify-failures",
  "extensions",
  "clients",
  // The conformance kit's TypeScript reference host, apart from the other clients' suites: beside
  // them on macOS it brought `clients` to its 10-minute deadline (WP-18, as `windows-conformance`).
  "conformance",
  // Its other modes, apart since WP-20's review ports brought Windows arm64 past its deadline.
  "conformance-adapters",
  // The kit's on-demand libraries (WP-19): real installs from a mirror and WebGL pages in verify.
  "kit",
] as const;
const WINDOWS_GROUPS = [
  "windows",
  "windows-publish",
  "windows-gateway",
  "windows-workers",
  "windows-verify",
  "windows-verify-failures",
  "windows-remote",
  "windows-extensions",
  "windows-clients",
  "windows-conformance",
  "windows-conformance-adapters",
  "windows-kit",
] as const;

/**
 * Files whose change the release rehearsal must see on every platform (D142 items 1, 6): what
 * builds, audits or smoke-tests a bundle, what the npm path runs, and every dependency's version.
 */
const DISTRIBUTION: readonly RegExp[] = [
  /^\.github\/workflows\/release(-build)?\.yml$/,
  /^\.github\/actions\//,
  /^\.changeset\/config\.json$/,
  /^\.node-version$/,
  /^packages\/bundle\//,
  /^packages\/[^/]+\/package\.json$/,
  /^packages\/sdk\/src\/(bundle\/|runtime\.ts$|setup-main\.ts$|platform\.ts$)/,
  /^packages\/cli\/src\/(bootstrap|node-gate|platform)\.ts$/,
  /^packages\/create-mostra\/src\//,
  // The Windows bundles' launcher and helpers (D150, D151, D153).
  /^crates\/mostra-win\//,
  /^tools\/release\//,
  /^tools\/license-audit\//,
  /^pnpm-lock\.yaml$/,
  /^pnpm-workspace\.yaml$/,
];

/**
 * Files a release carries or checks: a change to any of them runs the rehearsal. The crate is
 * packaged there (`cargo package -p mostra-host`, on Linux), so its sources and Cargo's inputs run
 * it too (Opus review of MT-01, 4); `tools/lib/`, which the release scripts import, makes every run
 * a full one already (plan.ts).
 */
const RELEASE_INPUTS: readonly RegExp[] = [
  ...DISTRIBUTION,
  /^packages\/(?!.*\.md$).+/,
  /^tools\/api\//,
  /^crates\/mostra-host\//,
  /^Cargo\.(toml|lock)$/,
  /^rust-toolchain\.toml$/,
];

/** Release platforms and the runners that build them (D142 item 1): always GitHub's. */
const BUNDLE_PLATFORMS = [
  { platform: "darwin-arm64", runner: "macos-15" },
  { platform: "darwin-x64", runner: "macos-15-intel" },
  { platform: "linux-x64", runner: "ubuntu-24.04" },
  { platform: "linux-arm64", runner: "ubuntu-24.04-arm" },
  { platform: "win32-x64", runner: "windows-2025" },
  { platform: "win32-arm64", runner: "windows-11-arm" },
] as const;

/** `leg` split into `total` machines, each running one part of its tests (`MOSTRA_E2E_SHARD`). */
function shards(leg: Leg, total: number): Leg[] {
  return Array.from({ length: total }, (_, i) => ({
    ...leg,
    shard: `${i + 1}/${total}`,
    part: `${i + 1}of${total}`,
  }));
}

/**
 * Each leg with `cache`, the name its Turborepo cache is kept under (with the runner's OS image,
 * which the setup action adds): one per leg of a job on one image, so two legs never save over
 * each other and a pull request restores the leg's own (Opus review of MT-01, 9).
 */
function cached(job: string, legs: readonly Leg[]): Leg[] {
  return legs.map((leg) => ({
    ...leg,
    cache: [job, leg["job"], leg["group"], leg["browser"], leg["part"]]
      .filter((part) => part !== undefined)
      .join("-"),
  }));
}

/**
 * The Linux legs of a run that saves caches, on both pools when it runs on Blacksmith (#86).
 * Blacksmith's cache actions read and write its own colocated store, never GitHub's, and both
 * stores evict what nobody read for 7 days (VERIFIED_FACTS, MT-02). A nightly run on Blacksmith
 * alone therefore left GitHub's store without Linux caches, and the fallback to GitHub's runners,
 * which comes exactly when Blacksmith's month is used up, started every Linux job cold: an e2e job
 * spent its 25 minutes fetching WebKit's packages from apt, and the integration and unit jobs ran
 * within a minute or two of their limits. So each Linux leg also runs on GitHub's runners (free
 * for a public repository), saving GitHub's store and proving every night that the fallback
 * passes. Its name says `linux-github`; its Turborepo cache keeps the leg's name, the same key in
 * the other store.
 */
function bothStores(scope: CiScope, runners: Runners, legs: readonly Leg[]): Leg[] {
  if (!scope.saves || runners.pool !== "blacksmith") return [...legs];
  const twin = (leg: Leg): Leg =>
    leg["os"] === undefined
      ? { ...leg, runner: GITHUB_RUNNERS.linux.small, names: `${leg["names"]}; GitHub's runners` }
      : { ...leg, os: "linux-github", runner: GITHUB_RUNNERS.linux.large };
  return [...legs, ...legs.filter((leg) => (leg["os"] ?? "linux") === "linux").map(twin)];
}

/** Lays a plan out for a scope and the run's runners. */
export function ciMatrix(scope: CiScope, plan: Plan, runners: Runners): CiMatrix {
  const applies = new Set(
    scope.run ? JOBS.filter((job) => job.applies(plan)).map((job) => job.name) : [],
  );
  const all = scope.legs === "all";
  const has = (name: JobName): boolean => applies.has(name);
  // The merge queue's commits are GitHub's own merges; each pull request's commits were checked
  // in its own run, which the queue requires.
  const staticJobs = STATIC_JOBS.filter(
    (name) => has(name) && !(name === "commits" && scope.event === "merge_group"),
  );
  const posix = [
    { os: "linux", runner: runners.linux.large },
    { os: "macos", runner: runners.macos },
  ];
  const windowsOs = [
    { os: "windows-x64", runner: runners.windows.x64 },
    ...(all ? [{ os: "windows-arm64", runner: runners.windows.arm64 }] : []),
  ];
  const windows = windowsOs.flatMap(({ os, runner }) => [
    ...(has("unit") ? [{ os, runner, job: "unit", group: "windows" }] : []),
    ...(has("hygiene") ? [{ os, runner, job: "hygiene", group: "windows" }] : []),
    ...(has("integration")
      ? WINDOWS_GROUPS.map((group) => ({ os, runner, job: "integration", group }))
      : []),
  ]);
  // One engine per machine (WP-12). Windows: Chromium and Firefox on x64, Chromium on arm64
  // (Playwright's Windows browsers are x64 builds, emulated on arm64; WebKit stays off Windows,
  // D151 item 8, M38).
  const e2e = has("e2e")
    ? [
        ...posix.flatMap(({ os, runner }) =>
          // A pull request runs only WebKit on macOS, the engine closest to Safari; Chromium and
          // Firefox there are the engines Linux already runs, and wait for the merge queue, since
          // GitHub runs at most five macOS jobs at once. Every engine on macOS runs in two parts:
          // with MT-08's isolation suites WebKit took 28 to 36 minutes of its job's 35, Firefox 31
          // to 36 and Chromium 24 to 28, and WebKit or Firefox was cancelled at the limit in four
          // merge-queue runs of 2026-12-06 and -07 (47711202242, 47741556140, 47771970087).
          (os === "macos" && !all ? ["webkit"] : ["chromium", "firefox", "webkit"]).flatMap(
            (browser) =>
              os === "macos" ? shards({ os, runner, browser }, 2) : [{ os, runner, browser }],
          ),
        ),
        // Windows runs one test at a time, so its slowest engines are split across machines:
        // Firefox on x64 (7 min alone), and emulated Chromium on arm64 in four parts (five, below): in three, its
        // third took the job's whole 25 minutes with WP-20's review suites (merge queue 45463515020,
        // 17.5 minutes of tests after 7 of setup), as its second of two had with WP-18's kit suite.
        // Each part takes whole spec files dealt by their length (tests/e2e/support/parts.ts).
        // Chromium on x64 in two parts too: with WP-19's kit suites (its library pages and AC-08's
        // live chart) it reached the job's 25 minutes in one (PR #255's run 45982399448), and
        // emulated Chromium on arm64 in five with them: in four, a part passed its 925 s of tests
        // after a five-minute install and met the job's 25 minutes (PR #255's queue run 46158071139).
        ...shards({ os: "windows-x64", runner: runners.windows.x64, browser: "chromium" }, 2),
        ...shards({ os: "windows-x64", runner: runners.windows.x64, browser: "firefox" }, 2),
        ...(all
          ? shards({ os: "windows-arm64", runner: runners.windows.arm64, browser: "chromium" }, 5)
          : []),
      ]
    : [];
  const integration = has("integration")
    ? posix.flatMap(({ os, runner }) => POSIX_GROUPS.map((group) => ({ os, runner, group })))
    : [];
  // The crate and the kit run on Windows too (WP-W3): x64 on pull requests, arm64 in the queue.
  const rust = has("rust") ? [...posix, ...windowsOs] : [];
  const conformance = has("conformance") ? [...posix, ...windowsOs] : [];
  // macOS legs in the order they are kept: Safari's engine (both its parts, so a pull request
  // never runs half of WebKit), the suites through real processes, then the remote server's suites and the plugins', packs' and dependencies' (platform-neutral
  // network and install code Linux and Windows still run, WP-29, WP-16, WP-17), the conformance
  // kit's TypeScript reference host (a host's view, the same on every platform, WP-18), the kit's
  // on-demand libraries (installs and pages, the same on every platform, WP-19), the Rust crate and
  // the conformance kit (POSIX like Linux, where they still run).
  const remoteGroup = (leg: Leg): boolean =>
    String(leg["group"]).startsWith("remote") ||
    leg["group"] === "extensions" ||
    String(leg["group"]).startsWith("conformance") ||
    leg["group"] === "kit";
  const macos: { readonly list: string; readonly leg: Leg }[] = [
    ...e2e.map((leg) => ({ list: "e2e", leg })),
    ...integration.filter((leg) => !remoteGroup(leg)).map((leg) => ({ list: "integration", leg })),
    ...integration.filter(remoteGroup).map((leg) => ({ list: "integration", leg })),
    ...rust.map((leg) => ({ list: "rust", leg })),
    ...conformance.map((leg) => ({ list: "conformance", leg })),
  ].filter(({ leg }) => leg["os"] === "macos");
  const dropped = new Set<Leg>(
    all ? [] : macos.slice(MACOS_PULL_REQUEST_LEGS).map(({ leg }) => leg),
  );
  const keep = (legs: readonly Leg[]): Leg[] => legs.filter((leg) => !dropped.has(leg));
  const deferred = macos
    .filter(({ leg }) => dropped.has(leg))
    .map(({ list, leg }) => {
      const detail = leg["group"] ?? leg["browser"];
      return `${list} (macos${detail ? `, ${detail}` : ""})`;
    });
  const twins = (legs: readonly Leg[]): Leg[] => bothStores(scope, runners, legs);
  return {
    ...scope,
    jobs: [...applies],
    scopeFlag: scope.scope === "affected" ? "--affected" : "",
    static: cached(
      "static",
      twins(
        staticJobs.length > 0
          ? [
              {
                runner: runners.linux.small,
                jobs: staticJobs.map((name) => `--job ${name}`).join(" "),
                names: staticJobs.join(", "),
              },
            ]
          : [],
      ),
    ),
    unit: cached("unit", twins(has("unit") ? [{ os: "linux", runner: runners.linux.large }] : [])),
    hygiene: cached(
      "hygiene",
      twins(has("hygiene") ? [{ os: "linux", runner: runners.linux.large }] : []),
    ),
    integration: cached("integration", twins(keep(integration))),
    windows: cached("windows", windows),
    e2e: cached("e2e", twins(keep(e2e))),
    rust: cached("rust", twins(keep(rust))),
    conformance: cached("conformance", twins(keep(conformance))),
    examples: cached(
      "examples",
      twins(has("examples") ? shards({ os: "linux", runner: runners.linux.large }, 2) : []),
    ),
    release: scope.run ? rehearsal(plan, all, runners) : null,
    deferred,
  };
}

function rehearsal(plan: Plan, all: boolean, runners: Runners): Rehearsal | null {
  if (!touches(plan, RELEASE_INPUTS)) return null;
  const every = all || touches(plan, DISTRIBUTION);
  const linuxX64 = BUNDLE_PLATFORMS.filter((leg) => leg.platform === "linux-x64");
  return {
    platforms: every ? BUNDLE_PLATFORMS : linuxX64,
    npmSmoke: every
      ? [
          { platform: "linux-x64", runner: "ubuntu-24.04" },
          { platform: "darwin-arm64", runner: "macos-15" },
          { platform: "win32-x64", runner: "windows-2025" },
          { platform: "win32-arm64", runner: "windows-11-arm" },
        ]
      : [{ platform: "linux-x64", runner: "ubuntu-24.04" }],
    linux: runners.linux.large,
    reason: every
      ? all
        ? "every platform: this run checks everything"
        : "every platform: distribution files changed"
      : "linux-x64 only: no distribution file changed (the merge queue rehearses every platform)",
  };
}
