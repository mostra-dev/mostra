/**
 * Dependencies (D20, D43, D94, D95; DP-01 to DP-05): which packages an artifact's build resolves.
 *
 * - The **warm set** is a pre-built, read-only layout. An artifact that imports only warm packages
 *   builds against it with no install.
 * - **On-demand packages** install through pnpm 10 into the home's shared, content-addressed store
 *   (`deps/store`) and are linked into one layout per lockfile (`deps/locks/<lockDigest>`), whose
 *   `package.json` links every warm package through one `warm` symlink. pnpm resolves each peer
 *   dependency to the warm copy, so React exists once.
 * - Each artifact has a **working lockfile** in the ledger, keyed by its artifact ID (or source
 *   path before its first publish). Every pin is exact, and the lockfile seeds each resolution, so
 *   a republish is reproducible and works offline; publish freezes it into the version.
 * - Installs run in an **install child** in the artifact's source directory with the artifact
 *   environment; lifecycle scripts run there, never in the supervisor.
 *
 * ```ts
 * const deps = createDependencies({ home, ledger, processes, log, env, warm });
 * const resolved = await deps.resolve({ key, sourceDir, artifactDir, artifactPath });
 * // resolved.lock → versions/<id>/lock.yaml; resolved.lockDigest → envDigest; resolved.nodeModules → the build
 * ```
 */
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { lstat, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import {
  type AddedPackage,
  createDiagnostic,
  type DependencyPolicy,
  type DepsAddResult,
  type Diagnostic,
  RpcError,
} from "@mostra/protocol";
import semver from "semver";
import { kitFilesUsed, kitOverrides, kitPeers } from "../builder/index.ts";
import { type Faults, noFaults } from "../faults.ts";
import type { Gate } from "../gate.ts";
import {
  type Ledger,
  type LedgerDb,
  type RequestKey,
  recordedResult,
  recordResult,
} from "../ledger/index.ts";
import type { Environment, Log } from "../log.ts";
import {
  linkDirectory,
  linkTarget,
  replaceDirectoryLink,
  samePath,
  shellWord,
} from "../platform/index.ts";
import type { ProcessManager } from "../processes/index.ts";
import { createInstaller, INSTALL_TIMEOUT_MS, type Installer } from "./installer.ts";
import {
  type Lock,
  type LockLicense,
  layoutKey,
  lockDigest,
  lockText,
  overridesOf,
  parseLock,
  pinnedPackages,
  withExtras,
} from "./lock.ts";
import { scanFileImports, scanImports } from "./scan.ts";
import { type PackageSpec, parseSpec } from "./specifier.ts";
import type { WarmSet } from "./warm.ts";

export { type Lock, type LockLicense, lockDigest, lockText, parseLock } from "./lock.ts";
export { scanImports } from "./scan.ts";
export { packageOf, parseSpec } from "./specifier.ts";
export { locateWarmSet, runtimeRoot, type WarmSet } from "./warm.ts";

/** The marker a complete lock layout carries; a layout without it is rebuilt. */
const LAYOUT_MARKER = ".mostra-layout";

/** Options for {@link createDependencies}. */
export interface DependenciesOptions {
  /** The instance's gate: layout installs hold it shared, so gc never runs beside one (D140). */
  readonly gate?: Gate;
  /** The home's real path; `deps/` lives in it. */
  readonly home: string;
  readonly ledger: Ledger;
  readonly processes: ProcessManager;
  readonly log: Log;
  /** The supervisor's environment: `MOSTRA_OFFLINE`, and the source of the artifact environment. */
  readonly env: Environment;
  readonly warm: WarmSet;
  /** The home's dependency policy, read when it is needed. */
  readonly policy: () => DependencyPolicy;
  /** Default 300 s (FAILURE_MODEL §9). */
  readonly installTimeoutMs?: number;
  /** Test fault points `deps:*`. */
  readonly faults?: Faults;
  /**
   * The plugin gate (WP-16, D172 items 5, 7 and 8): every working lockfile that names plugins
   * passes it before its install scripts run, before it is used and before it is recorded, whoever
   * changed it (`deps/add`, a resolution at `verify` or `publish`, `change`'s own inspector). It is
   * a getter because the plugins module is made after this one, which it uses.
   */
  readonly plugins?: () => PluginGate | undefined;
}

/**
 * What the plugins module answers for a staged lockfile that names plugins: their checks, the
 * disclosure of their licenses before any of their code or scripts run (it calls `staged.ready`
 * once they pass), their entries; and the lockfile's plugins and acknowledgments after it. It
 * throws the refusal (`MOSTRA_PLUGIN_*`, `MOSTRA_LICENSE_UNACCEPTED`), and nothing is recorded.
 */
export interface PluginGate {
  admit(input: {
    readonly target: DependencyTarget;
    readonly staged: StagedChange;
    /** Licenses the caller acknowledged (`--accept-license`). */
    readonly accept: readonly string[];
    /** The command a refusal's fix repeats with `--accept-license`. */
    readonly command: string;
  }): Promise<{
    readonly plugins: readonly string[];
    readonly licenses: Readonly<Record<string, LockLicense>>;
  }>;
}

/** What a build resolves its packages from. */
export interface ResolvedDependencies {
  /** The lockfile's text, written into the version as `lock.yaml`. */
  readonly lock: string;
  /** Its SHA-256, part of `envDigest` (DP-03). */
  readonly lockDigest: string;
  /** The `node_modules` the build links: the warm layout, or the lock's layout. */
  readonly nodeModules: string;
}

/** A resolution, and the step that makes it the artifact's working lockfile. */
export interface Resolution extends ResolvedDependencies {
  /**
   * Inside the transaction that commits the publish: records the lockfile as the working
   * lockfile of `artifactId`, moving a path-keyed one to it. Nothing is recorded when the publish
   * fails, and a working lockfile changed since the resolution read it (by `deps/add`) is kept.
   */
  save(db: LedgerDb, artifactId: string): void;
}

/** One artifact, as dependencies see it. */
export interface DependencyTarget {
  /** The working lockfile's key: {@link lockKey}. */
  readonly key: string;
  /** The artifact's source directory: the install child's working directory (DP-05). */
  readonly artifactDir: string;
  /** The artifact's source path as callers name it, for the `mostra add` command in diagnostics. */
  readonly artifactPath: string;
  /**
   * The kit's base the artifact builds with (`kit.base`, default `base`): the kit modules it uses
   * are read from that base's registry, and the on-demand libraries they import join its packages
   * at the kit's pins (WP-19).
   */
  readonly kitBase?: "base" | "radix";
}

/** What gc collects of the dependency state (D140 item 14). */
export interface DependencyCollection {
  /** The lock layouts, and the bytes only they hold (files the store doesn't share). */
  readonly lockLayouts: {
    readonly count: number;
    readonly bytes: number;
    readonly names: readonly string[];
  };
  /**
   * The store packages no kept lockfile needs. `bytes` is what the store shrank by in a real run
   * (its files are shared between packages, so a dry run can't attribute them) and 0 in a dry run.
   */
  readonly storePackages: {
    readonly count: number;
    readonly bytes: number;
    readonly packages: readonly string[];
    /** Why the store couldn't be pruned; its packages then stay, still indexed. */
    readonly failed?: Diagnostic;
  };
}

/** The dependencies of one instance. */
export interface Dependencies {
  readonly warm: WarmSet;
  /**
   * Resolves the packages the snapshot in `sourceDir` imports into a lockfile and a layout to
   * build with, installing what's missing (or, under the `explicit` policy, refusing it with
   * `MOSTRA_DEP_MISSING`). The caller records it with {@link Resolution.save}.
   */
  resolve(
    target: DependencyTarget & {
      readonly sourceDir: string;
      /**
       * `browser` (MT-08): only Mostra's own packages, the warm set and the kit's libraries at the
       * kit's pins, installed with their scripts held, and no plugin; anything else is refused with
       * `MOSTRA_REMOTE_PAGE_RUNS_CODE` before it is fetched.
       */
      readonly pageCode?: "browser";
    },
  ): Promise<Resolution>;
  /**
   * The `node_modules` a version's server code resolves its packages from at run time (D135):
   * the warm set when the version has no on-demand packages, else the layout of its frozen
   * lockfile, installed again from the store if it was removed. When the warm set moved since the
   * version was built (a runtime with other warm versions), a pinned layout installs the warm
   * packages the version locked at their exact versions, so its server code runs against what it
   * was built with.
   *
   * @throws RpcError `MOSTRA_DEP_OFFLINE`, `MOSTRA_DEP_INSTALL_FAILED` … when a layout can't be made.
   */
  runtimeModules(target: {
    readonly artifactId: string;
    /** The version's directory, holding its `lock.yaml`. */
    readonly versionDir: string;
    /** The artifact's source directory, when it still exists: lifecycle scripts run there. */
    readonly sourceDir?: string;
  }): Promise<string>;
  /**
   * gc's part (D95, D135, D140 item 14): the lock layouts in `deps/locks` that no working
   * lockfile and no lock text in `keep` names (a `pinned-*` layout counts as named by the
   * `lockDigest` its marker records), and the store packages only they need. A dry run lists them;
   * a real run removes the layouts, drops the packages from the store index and runs
   * `pnpm store prune` in the install child. The caller holds the instance's gate alone, so no
   * install runs meanwhile.
   */
  collect(input: {
    /** The `lock.yaml` texts of every version gc keeps. */
    readonly keep: readonly string[];
    readonly dryRun: boolean;
  }): Promise<DependencyCollection>;
  /** `deps/add`: adds packages to the artifact's working lockfile and installs them. */
  add(
    target: DependencyTarget & {
      readonly packages: readonly string[];
      /** Licenses acknowledged for the plugins the change touches (`--accept-license`, D31). */
      readonly accept?: readonly string[];
      readonly request?: RequestKey | undefined;
    },
  ): Promise<DepsAddResult>;
  /**
   * Changes a working lockfile in one step, holding the artifact's (or the home's) queue
   * throughout: resolves `add` (npm specs, as `deps/add` takes them) and drops `remove`, installs
   * the resulting layout, then lets `inspect` look at it and say what the lockfile's plugins and
   * acknowledgments become. Only when `inspect` returns is the working lockfile written, with
   * them, so an install it refuses (a license nobody accepted, a plugin that doesn't load)
   * records nothing. A `request` replays the result recorded for it.
   */
  change<T>(
    target: DependencyTarget & {
      readonly add: readonly string[];
      readonly remove?: readonly string[];
      readonly request?: RequestKey | undefined;
    },
    inspect: (staged: StagedChange) => Promise<StagedOutcome<T>>,
  ): Promise<T>;
  /**
   * The working lockfile of `key` as it stands, and the layout it builds against. With
   * `install: false` nothing is installed: `nodeModules` is the layout only when it is complete
   * with its scripts run, else absent (a lookup that mustn't start an install, such as finding a
   * plugin's command for a word `mostra` doesn't know).
   */
  working(
    target: DependencyTarget,
    options?: { readonly install?: boolean },
  ): Promise<(Omit<StagedChange, "nodeModules"> & { readonly nodeModules?: string }) | undefined>;
}

/** A lockfile change before it is recorded: what `Dependencies.change` hands its inspector. */
export interface StagedChange {
  /** The lockfile as it would be: the resolution's packages, the working lockfile's extras. */
  readonly lock: Lock;
  /** The `node_modules` it builds against (the warm set's without on-demand packages). */
  readonly nodeModules: string;
  /** The packages `add` named, as `deps/add` answers them. */
  readonly added: readonly AddedPackage[];
  /**
   * Runs the lifecycle scripts the staged install deferred (D95's scripts, after the inspector's
   * static checks): call it before loading any of the packages' code. The change runs it anyway
   * before it records anything.
   */
  ready(): Promise<void>;
  /** The working lockfile before the change, when there was one. */
  readonly previous?: Lock;
}

/** What an inspector decides: the lockfile's plugins and acknowledgments, and the call's result. */
export interface StagedOutcome<T> {
  readonly plugins?: readonly string[];
  readonly licenses?: Readonly<Record<string, LockLicense>>;
  /**
   * Files the change writes beside the lockfile (a pack's items): run once the layout is complete
   * with its scripts, just before the lockfile is recorded; `rollback` when recording fails,
   * `commit` once it succeeded. A failure of its own records nothing.
   */
  write?(): Promise<StagedWrite>;
  /** Builds the call's result from the lockfile's digest once it is recorded. */
  result(lockDigest: string): T;
}

/** Files written beside a lockfile change, until the lockfile is recorded. */
export interface StagedWrite {
  commit(): Promise<void>;
  rollback(): Promise<void>;
}

/**
 * At start-up, before any request: removes resolutions and lock layouts a crash left unfinished
 * (a layout is complete only once it carries its marker).
 */
export async function recoverDependencies(options: {
  readonly home: string;
  readonly log: Log;
}): Promise<void> {
  const root = join(options.home, "deps");
  await rm(join(root, "tmp"), { recursive: true, force: true });
  let entries: string[];
  try {
    entries = await readdir(join(root, "locks"));
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!existsSync(join(root, "locks", entry, LAYOUT_MARKER))) {
      options.log.info("deps.layout_removed", { lockDigest: entry, reason: "incomplete" });
      await rm(join(root, "locks", entry), { recursive: true, force: true });
    }
  }
}

/** The working lockfile's key: the artifact ID when there is one, else its source path. */
export function lockKey(artifactId: string | undefined, bindingPath: string): string {
  return artifactId ?? `path:${bindingPath}`;
}

/**
 * Whether Mostra is offline (D95): `MOSTRA_OFFLINE` is set, or no network interface has a
 * routable address (link-local addresses don't reach a registry).
 */
export function isOffline(env: Environment): boolean {
  const flag = env["MOSTRA_OFFLINE"];
  if (flag !== undefined && flag !== "" && !/^(?:0|false|no)$/i.test(flag)) return true;
  return !Object.values(networkInterfaces()).some((addresses) =>
    (addresses ?? []).some(
      (address) =>
        !address.internal &&
        !address.address.startsWith("169.254.") &&
        !/^fe[89ab]/i.test(address.address),
    ),
  );
}

/** Serializes work per key; one supervisor, so in-process order is the order. */
class KeyedQueue {
  readonly #tails = new Map<string, Promise<unknown>>();
  run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const next = (this.#tails.get(key) ?? Promise.resolve()).then(task, task);
    const tail = next.then(
      () => undefined,
      () => undefined,
    );
    this.#tails.set(key, tail);
    void tail.then(() => {
      if (this.#tails.get(key) === tail) this.#tails.delete(key);
    });
    return next;
  }
}

interface WorkingLock {
  readonly lock: Lock;
  /** Packages added through `deps/add`, kept whether or not the source imports them. */
  readonly added: readonly string[];
}

const fail = (code: Parameters<typeof createDiagnostic>[0], message: string): RpcError =>
  new RpcError(createDiagnostic(code, { message }));

/** Creates the dependencies of one instance. */
export function createDependencies(options: DependenciesOptions): Dependencies {
  const { ledger, log, warm } = options;
  const faults = options.faults ?? noFaults;
  const root = join(options.home, "deps");
  const dirs = {
    store: join(root, "store"),
    cache: join(root, "cache"),
    state: join(root, "state"),
    locks: join(root, "locks"),
    tmp: join(root, "tmp"),
  };
  let installer: Installer | undefined;
  const install = (): Installer =>
    (installer ??= createInstaller({
      processes: options.processes,
      log,
      dirs,
      env: options.env,
      timeoutMs: options.installTimeoutMs ?? INSTALL_TIMEOUT_MS,
    }));
  const byArtifact = new KeyedQueue();
  const byLayout = new KeyedQueue();
  const offline = (): boolean => isOffline(options.env);

  // Every warm package as a link through the layout's `warm` symlink (D95).
  const warmLinks = Object.fromEntries(
    Object.keys(warm.packages).map((name) => [name, `link:warm/${name}`]),
  );
  const manifestOf = (
    packages: Readonly<Record<string, string>>,
    overrides: Readonly<Record<string, string>> = {},
  ): string =>
    `${JSON.stringify(
      {
        name: "mostra-artifact-dependencies",
        private: true,
        dependencies: Object.fromEntries(
          Object.entries({ ...warmLinks, ...packages }).sort(([a], [b]) => (a < b ? -1 : 1)),
        ),
        // The kit's overrides for its on-demand libraries (WP-19), which pnpm records in the
        // lockfile, so a layout installs from it again only with the same ones.
        ...(Object.keys(overrides).length > 0 ? { pnpm: { overrides } } : {}),
      },
      null,
      2,
    )}\n`;

  const readWorking = (key: string): WorkingLock | undefined => {
    const row = ledger.read((db) =>
      db.get<{ lock_text: string; added_json: string }>(
        "SELECT lock_text, added_json FROM dependency_lock WHERE key = ?",
        key,
      ),
    );
    return row
      ? { lock: parseLock(row.lock_text), added: JSON.parse(row.added_json) as string[] }
      : undefined;
  };
  /** A working lockfile's stored text, or `null` without one. */
  const rowText = (key: string): string | null =>
    ledger.read(
      (db) =>
        db.get<{ lock_text: string }>("SELECT lock_text FROM dependency_lock WHERE key = ?", key)
          ?.lock_text ?? null,
    );
  /** Versions of `name` the home's store holds, from the store index. */
  const stored = (name: string): string[] =>
    ledger
      .read((db) =>
        db.all<{ version: string }>("SELECT version FROM dependency_package WHERE name = ?", name),
      )
      .map((row) => row.version);

  const sameRecord = (a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>) =>
    JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

  /**
   * Resolves a new lockfile in a scratch project: the pins stay exactly as they are, `additions`
   * resolve through `pnpm add --save-exact`, and the previous installer lockfile seeds the graph.
   * Packages without a pin or an addition leave the lockfile.
   */
  const resolveLock = async (input: {
    readonly key: string;
    readonly artifactDir: string;
    readonly pins: Readonly<Record<string, string>>;
    readonly additions: readonly PackageSpec[];
    readonly previous: string | undefined;
    /** pnpm's overrides for the resolution: the kit's, for an artifact using its libraries. */
    readonly overrides?: Readonly<Record<string, string>>;
  }): Promise<Lock> => {
    const isOff = offline();
    const additions = input.additions;
    if (isOff) {
      // Offline, only the store can answer (DP-04). When no version it holds can match, say so at
      // once; otherwise pnpm resolves the spec as given from its metadata cache, so tags and the
      // release age still mean what they mean online.
      for (const spec of additions) {
        const versions = stored(spec.name);
        const range = spec.range !== undefined && semver.validRange(spec.range) ? spec.range : "*";
        if (semver.maxSatisfying(versions, range) === null) {
          throw fail(
            "MOSTRA_DEP_OFFLINE",
            `Mostra is offline and the home's package store doesn't hold ${spec.name}${spec.range ? `@${spec.range}` : ""}.`,
          );
        }
      }
    }
    await mkdir(dirs.tmp, { recursive: true });
    const work = join(dirs.tmp, `resolve-${randomBytes(6).toString("hex")}`);
    await mkdir(work);
    try {
      await linkDirectory(warm.nodeModules, join(work, "warm"));
      await writeFile(join(work, "package.json"), manifestOf(input.pins, input.overrides));
      if (input.previous !== undefined)
        await writeFile(join(work, "pnpm-lock.yaml"), input.previous);
      const outcome = await install().run({
        command:
          additions.length > 0
            ? [
                "add",
                ...additions.map((spec) => (spec.range ? `${spec.name}@${spec.range}` : spec.name)),
                "--save-exact",
                "--lockfile-only",
              ]
            : ["install", "--lockfile-only", "--no-frozen-lockfile"],
        dir: work,
        cwd: input.artifactDir,
        offline: isOff,
        // A resolution writes only a lockfile: nothing it fetches may run a script (a git
        // dependency's `prepare`, WP-16 review R03 finding 8), whose license nobody has seen yet.
        scripts: false,
        releaseAge: {
          exempt: additions.filter((spec) => spec.exact !== undefined).map((spec) => spec.name),
        },
        ownerRef: input.key,
      });
      if (!outcome.ok) throw new RpcError(outcome.diagnostic);
      const manifest = JSON.parse(await readFile(join(work, "package.json"), "utf8")) as {
        dependencies?: Record<string, string>;
      };
      const packages = Object.fromEntries(
        Object.entries(manifest.dependencies ?? {}).filter(([name]) => !(name in warm.packages)),
      );
      if (Object.keys(packages).length === 0) return { warm: warm.packages, packages: {} };
      return {
        warm: warm.packages,
        packages,
        pnpm: await readFile(join(work, "pnpm-lock.yaml"), "utf8"),
      };
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  };

  /** Points a layout's `warm` symlink at the current warm set (the runtime may have moved). */
  const relinkWarm = async (dir: string): Promise<void> => {
    const link = join(dir, "warm");
    const target = await linkTarget(link);
    if (target !== undefined && samePath(target, warm.nodeModules)) return;
    await replaceDirectoryLink(warm.nodeModules, link);
  };

  /** A layout's marker, or `undefined` when it has none or it can't be read. */
  const markerOf = async (dir: string): Promise<{ scripts?: string } | undefined> => {
    try {
      return JSON.parse(await readFile(join(dir, LAYOUT_MARKER), "utf8")) as { scripts?: string };
    } catch {
      return undefined;
    }
  };

  /**
   * The layout of `lock`, installed from the store (and the registry for what the store lacks)
   * into `deps/locks/<lockDigest>` unless it is already complete.
   */
  const ensureLayout = (
    lock: Lock,
    digest: string,
    target: { readonly key: string; readonly artifactDir: string },
    scripts = true,
  ): Promise<string> =>
    byLayout.run(digest, async () => {
      const dir = join(dirs.locks, digest);
      const nodeModules = join(dir, "node_modules");
      if (existsSync(join(dir, LAYOUT_MARKER))) {
        await relinkWarm(dir);
        // A layout installed with its scripts deferred (WP-16) runs them the first time anyone
        // needs it whole: a plugin whose licenses were accepted, a build, a worker.
        if (scripts && (await markerOf(dir))?.scripts === "pending") {
          const outcome = await install().rebuild({
            dir,
            cwd: target.artifactDir,
            ownerRef: target.key,
          });
          if (!outcome.ok) {
            // Scripts that failed part-way leave a layout nobody can trust: it is made again.
            await rm(dir, { recursive: true, force: true });
            throw new RpcError(outcome.diagnostic);
          }
          await writeFile(
            join(dir, LAYOUT_MARKER),
            `${JSON.stringify({ lockDigest: digest, installer: install().version })}\n`,
          );
          log.info("deps.layout_scripts_ran", { lockDigest: digest });
        }
        return nodeModules;
      }
      const pnpm = lock.pnpm as string;
      const isOff = offline();
      if (isOff) {
        const missing = pinnedPackages(pnpm).find(
          ({ name, version }) => !stored(name).includes(version),
        );
        if (missing) {
          throw fail(
            "MOSTRA_DEP_OFFLINE",
            `Mostra is offline and the home's package store doesn't hold ${missing.name}@${missing.version}.`,
          );
        }
      }
      await rm(dir, { recursive: true, force: true });
      await mkdir(dir, { recursive: true });
      try {
        await linkDirectory(warm.nodeModules, join(dir, "warm"));
        await writeFile(join(dir, "package.json"), manifestOf(lock.packages, overridesOf(pnpm)));
        await writeFile(join(dir, "pnpm-lock.yaml"), pnpm);
        const outcome = await install().run({
          command: ["install", "--frozen-lockfile"],
          dir,
          cwd: target.artifactDir,
          offline: isOff,
          releaseAge: false,
          ownerRef: target.key,
          ...(scripts ? {} : { scripts: false as const }),
        });
        if (!outcome.ok) throw new RpcError(outcome.diagnostic);
        // The store index first, then the marker: a crash between them leaves an incomplete
        // layout (removed at the next start) over packages the store does hold, never a complete
        // layout whose packages the index doesn't know (D80 review finding 5).
        const now = new Date().toISOString();
        ledger.write((db) => {
          for (const { name, version } of pinnedPackages(pnpm)) {
            db.run(
              "INSERT OR IGNORE INTO dependency_package (name, version, stored_at) VALUES (?, ?, ?)",
              name,
              version,
              now,
            );
          }
        });
        faults.at("deps:before-marker");
        await writeFile(
          join(dir, LAYOUT_MARKER),
          `${JSON.stringify({
            lockDigest: digest,
            installer: install().version,
            ...(scripts ? {} : { scripts: "pending" }),
          })}\n`,
        );
      } catch (error) {
        await rm(dir, { recursive: true, force: true });
        throw error;
      }
      log.info("deps.layout_installed", {
        lockDigest: digest,
        packages: Object.keys(lock.packages),
      });
      return nodeModules;
    });

  /**
   * A layout for a version whose locked warm packages the current warm set no longer holds at
   * those versions: each such package installs at its locked version, the others link to the warm
   * set as usual, and the version's installer lockfile seeds the rest of the graph.
   */
  const ensurePinnedLayout = (
    lock: Lock,
    digest: string,
    drifted: readonly string[],
    target: { readonly key: string; readonly artifactDir: string },
  ): Promise<string> => {
    const name = `pinned-${lockDigest(`${digest}\n${JSON.stringify(warm.packages)}`)}`;
    return byLayout.run(name, async () => {
      const dir = join(dirs.locks, name);
      const nodeModules = join(dir, "node_modules");
      if (existsSync(join(dir, LAYOUT_MARKER))) {
        await relinkWarm(dir);
        return nodeModules;
      }
      const pinnedWarm = Object.fromEntries(
        Object.keys(lock.warm).map((pkg) => [
          pkg,
          drifted.includes(pkg) ? (lock.warm[pkg] as string) : `link:warm/${pkg}`,
        ]),
      );
      const isOff = offline();
      if (isOff) {
        const missing = drifted.find((pkg) => !stored(pkg).includes(lock.warm[pkg] as string));
        if (missing) {
          throw fail(
            "MOSTRA_DEP_OFFLINE",
            `Mostra is offline, and this version's server code needs ${missing}@${lock.warm[missing]}, which the warm set no longer holds and the home's package store doesn't.`,
          );
        }
      }
      await rm(dir, { recursive: true, force: true });
      await mkdir(dir, { recursive: true });
      try {
        await linkDirectory(warm.nodeModules, join(dir, "warm"));
        await writeFile(
          join(dir, "package.json"),
          `${JSON.stringify(
            {
              name: "mostra-artifact-dependencies",
              private: true,
              dependencies: Object.fromEntries(
                Object.entries({ ...pinnedWarm, ...lock.packages }).sort(([a], [b]) =>
                  a < b ? -1 : 1,
                ),
              ),
              ...(Object.keys(overridesOf(lock.pnpm)).length > 0
                ? { pnpm: { overrides: overridesOf(lock.pnpm) } }
                : {}),
            },
            null,
            2,
          )}\n`,
        );
        if (lock.pnpm !== undefined) await writeFile(join(dir, "pnpm-lock.yaml"), lock.pnpm);
        const outcome = await install().run({
          command: ["install", "--no-frozen-lockfile"],
          dir,
          cwd: target.artifactDir,
          offline: isOff,
          // Every version here was accepted when the version was published.
          releaseAge: false,
          ownerRef: target.key,
        });
        if (!outcome.ok) throw new RpcError(outcome.diagnostic);
        const now = new Date().toISOString();
        const pinned = await readFile(join(dir, "pnpm-lock.yaml"), "utf8").catch(() => "");
        ledger.write((db) => {
          for (const { name: pkg, version } of pinnedPackages(pinned)) {
            db.run(
              "INSERT OR IGNORE INTO dependency_package (name, version, stored_at) VALUES (?, ?, ?)",
              pkg,
              version,
              now,
            );
          }
        });
        await writeFile(
          join(dir, LAYOUT_MARKER),
          `${JSON.stringify({ lockDigest: digest, pinned: drifted, installer: install().version })}\n`,
        );
      } catch (error) {
        await rm(dir, { recursive: true, force: true });
        throw error;
      }
      log.info("deps.pinned_layout_installed", { lockDigest: digest, pinned: drifted });
      return nodeModules;
    });
  };

  /** Settles a lockfile: its text, digest and layout. */
  const settle = async (
    lock: Lock,
    target: { readonly key: string; readonly artifactDir: string },
    scripts = true,
  ): Promise<ResolvedDependencies> => {
    const text = lockText(lock);
    const digest = lockDigest(text);
    const nodeModules =
      Object.keys(lock.packages).length === 0
        ? warm.nodeModules
        : await ensureLayout(lock, layoutKey(lock), target, scripts);
    return { lock: text, lockDigest: digest, nodeModules };
  };

  const runtimeModules = async (target: {
    readonly artifactId: string;
    readonly versionDir: string;
    readonly sourceDir?: string;
  }): Promise<string> => {
    const text = await readFile(join(target.versionDir, "lock.yaml"), "utf8");
    const lock = parseLock(text);
    const digest = layoutKey(lock);
    const where = { key: target.artifactId, artifactDir: target.sourceDir ?? target.versionDir };
    // Mostra's own packages always come from this runtime: they aren't on a registry to pin.
    const drifted = Object.keys(lock.warm)
      .filter((pkg) => !pkg.startsWith("@mostra/"))
      .filter((pkg) => warm.packages[pkg] !== lock.warm[pkg]);
    if (drifted.length > 0) return ensurePinnedLayout(lock, digest, drifted, where);
    if (Object.keys(lock.packages).length === 0) return warm.nodeModules;
    return ensureLayout(lock, digest, where);
  };

  /** gc's part (D140 item 14); see {@link Dependencies.collect}. */
  const collect = async (input: {
    readonly keep: readonly string[];
    readonly dryRun: boolean;
  }): Promise<DependencyCollection> => {
    const working = ledger.read((db) =>
      db
        .all<{ lock_text: string }>("SELECT lock_text FROM dependency_lock")
        .map((row) => row.lock_text),
    );
    const texts = [...working, ...input.keep];
    const named = new Set<string>();
    for (const text of texts) {
      try {
        named.add(layoutKey(parseLock(text)));
      } catch {
        // A lockfile Mostra can't read names no layout it could keep.
      }
    }
    const needed = new Set<string>();
    const need = (pnpm: string | undefined): void => {
      if (pnpm === undefined) return;
      for (const { name, version } of pinnedPackages(pnpm)) needed.add(`${name}@${version}`);
    };
    for (const text of texts) {
      try {
        need(parseLock(text).pnpm);
      } catch {
        // A lockfile Mostra can't read names no package it could keep.
      }
    }
    const entries = await readdir(dirs.locks).catch(() => [] as string[]);
    const layouts: string[] = [];
    let layoutBytes = 0;
    for (const name of entries.sort()) {
      const dir = join(dirs.locks, name);
      let digest = name;
      try {
        const marker = JSON.parse(await readFile(join(dir, LAYOUT_MARKER), "utf8")) as {
          lockDigest?: unknown;
        };
        if (typeof marker.lockDigest === "string") digest = marker.lockDigest;
      } catch {
        // Unfinished: recovery at start removes it, never gc.
        continue;
      }
      if (named.has(digest)) {
        // A kept pinned layout needs its own installer lockfile's packages too.
        need(await readFile(join(dir, "pnpm-lock.yaml"), "utf8").catch(() => undefined));
        continue;
      }
      layouts.push(name);
      layoutBytes += await unsharedBytes(dir);
    }
    const unneeded = ledger
      .read((db) =>
        db.all<{ name: string; version: string }>("SELECT name, version FROM dependency_package"),
      )
      .map((row) => `${row.name}@${row.version}`)
      .filter((id) => !needed.has(id))
      .sort();
    let storeBytes = 0;
    let failed: Diagnostic | undefined;
    let pruned = unneeded;
    if (!input.dryRun) {
      for (const name of layouts) {
        await rm(join(dirs.locks, name), { recursive: true, force: true });
        log.info("deps.layout_collected", { layout: name });
      }
      if (existsSync(dirs.store) && (layouts.length > 0 || unneeded.length > 0)) {
        const before = await apparentBytes(dirs.store);
        const scratch = join(dirs.tmp, `prune-${randomBytes(6).toString("hex")}`);
        await mkdir(scratch, { recursive: true });
        try {
          const outcome = await install().prune({ dir: scratch, ownerRef: "gc" });
          if (!outcome.ok) failed = outcome.diagnostic;
        } finally {
          await rm(scratch, { recursive: true, force: true });
        }
        storeBytes = Math.max(0, before - (await apparentBytes(dirs.store)));
      }
      // The index says what the store holds (offline answers, DP-04): a package leaves it only
      // once the prune that removed it succeeded.
      if (failed) {
        log.warn("deps.prune_failed", { diagnostic: failed });
        pruned = [];
      } else if (unneeded.length > 0) {
        ledger.write((db) => {
          for (const id of unneeded) {
            const at = id.lastIndexOf("@");
            db.run(
              "DELETE FROM dependency_package WHERE name = ? AND version = ?",
              id.slice(0, at),
              id.slice(at + 1),
            );
          }
        });
      }
    }
    return {
      lockLayouts: { count: layouts.length, bytes: layoutBytes, names: layouts },
      storePackages: {
        count: pruned.length,
        bytes: storeBytes,
        packages: pruned,
        ...(failed ? { failed } : {}),
      },
    };
  };

  /**
   * The kit's on-demand set (its optional peers, each pinned) and, of it, what the kit's modules
   * the artifact uses import: every kit file the artifact reaches (`@mostra/kit/<module>`, `@/…` it
   * has no copy of), and of their imports the kit's peers (WP-19).
   */
  const kitSet = (): {
    readonly pins: ReadonlyMap<string, string>;
    readonly overrides: Readonly<Record<string, string>>;
    /**
     * The overrides a resolution of these packages takes: the kit's whenever one of them is of
     * the kit's on-demand set, however the artifact reaches it (a kit module, its own copy of one,
     * its own import), so the advisories they answer stay answered (Opus review of WP-19, 6).
     */
    overridesFor(names: Iterable<string>): Readonly<Record<string, string>>;
  } => {
    const kitDir = join(warm.nodeModules, "@mostra", "kit");
    const pins = kitPeers(kitDir);
    const overrides = kitOverrides(kitDir);
    return {
      pins,
      overrides,
      overridesFor: (names) => ([...names].some((name) => pins.has(name)) ? overrides : {}),
    };
  };

  const kitLibraries = async (
    sourceDir: string,
    base: "base" | "radix",
  ): Promise<{
    readonly needs: ReadonlyMap<string, string>;
    readonly pins: ReadonlyMap<string, string>;
    overridesFor(names: Iterable<string>): Readonly<Record<string, string>>;
  }> => {
    const kitDir = join(warm.nodeModules, "@mostra", "kit");
    const { pins, overridesFor } = kitSet();
    const needs = new Map<string, string>();
    const registry = join(kitDir, "registry", base);
    if (pins.size === 0 || !existsSync(registry)) return { needs, pins, overridesFor };
    for (const file of kitFilesUsed(sourceDir, registry)) {
      for (const name of await scanFileImports(file)) {
        const pin = pins.get(name);
        if (pin !== undefined) needs.set(name, pin);
      }
      // A kit module's registry item names everything it needs, its libraries' own on-demand
      // peers too (three.js for react-three-fiber), which its imports don't show.
      const module = /[\\/]components[\\/]mostra[\\/]([a-z][a-z0-9-]*)\.tsx$/.exec(file)?.[1];
      const item = module === undefined ? undefined : join(registry, `mostra-${module}.json`);
      if (item === undefined || !existsSync(item)) continue;
      const { dependencies = [] } = JSON.parse(await readFile(item, "utf8")) as {
        dependencies?: string[];
      };
      for (const entry of dependencies) {
        const at = entry.lastIndexOf("@");
        const name = at > 0 ? entry.slice(0, at) : entry;
        const pin = pins.get(name);
        if (pin !== undefined) needs.set(name, pin);
      }
    }
    return { needs, pins, overridesFor };
  };

  return {
    warm,

    runtimeModules: (target) =>
      options.gate ? options.gate.shared(() => runtimeModules(target)) : runtimeModules(target),

    collect,

    resolve: (target) =>
      byArtifact.run(target.key, async () => {
        const imports = await scanImports(target.sourceDir);
        // The kit modules the artifact uses import their on-demand libraries (MapLibre, three.js,
        // Excalidraw): those join its packages at the versions the kit pins (D65, WP-19).
        const kitNeeds = await kitLibraries(target.sourceDir, target.kitBase ?? "base");
        const working = readWorking(target.key);
        const added = (working?.added ?? []).filter((name) => !(name in warm.packages));
        const needed = [
          ...new Set([
            ...[...imports.keys()].filter((name) => !(name in warm.packages)),
            ...added,
            ...[...kitNeeds.needs.keys()].filter((name) => !(name in warm.packages)),
          ]),
        ].sort();
        if (target.pageCode === "browser") {
          // Only Mostra's own packages build a `browser`-only page (MT-08): another package's
          // install scripts, or a stylesheet of it a Tailwind build loads, could run its code.
          const foreign = needed.filter((name) => !kitNeeds.pins.has(name));
          if (foreign.length > 0) {
            throw new RpcError(
              createDiagnostic("MOSTRA_REMOTE_PAGE_RUNS_CODE", {
                message: `This page brings packages Mostra doesn't ship (${foreign.slice(0, 5).join(", ")}), and this machine builds only pages that run nothing of their own outside a browser.`,
              }),
            );
          }
          if ((working?.lock.plugins ?? []).length > 0) {
            throw new RpcError(
              createDiagnostic("MOSTRA_REMOTE_PAGE_RUNS_CODE", {
                message:
                  "This page brings plugins, and this machine builds only pages that run nothing of their own outside a browser.",
              }),
            );
          }
        }
        const pinned = working?.lock.packages ?? {};
        // A library a kit module the artifact uses needs comes at the kit's pin, whatever pinned
        // it before (a bare `mostra add` of it once took the newest): the module was built and
        // checked with that version (Opus review of WP-19, finding 5).
        const offPin = (name: string): boolean => {
          const pin = kitNeeds.needs.get(name);
          return pin !== undefined && pinned[name] !== undefined && pinned[name] !== pin;
        };
        const missing = needed.filter((name) => pinned[name] === undefined || offPin(name));
        // Packages of the kit's on-demand set install with the kit's overrides (WP-19); others
        // keep none.
        const overrides = kitNeeds.overridesFor(needed);
        if (missing.length > 0 && options.policy() === "explicit") {
          const first = missing[0] as string;
          const site = imports.get(first);
          // The command adds the kit's libraries at its pins (Opus review of WP-19, finding 5).
          const specs = missing.map((name) => {
            const pin = kitNeeds.pins.get(name);
            return pin !== undefined ? `${name}@${pin}` : name;
          });
          const command = `mostra add ${specs.map(shellWord).join(" ")} --artifact ${shellWord(target.artifactPath)}`;
          throw new RpcError(
            createDiagnostic("MOSTRA_DEP_MISSING", {
              message: `${missing.join(", ")} ${missing.length === 1 ? "isn't" : "aren't"} in the warm set or the artifact's lockfile, and this home's dependency policy is explicit.`,
              ...(site ? { location: site } : {}),
              fix: { kind: "command", command },
            }),
          );
        }
        const pins = Object.fromEntries(
          needed
            .filter((name) => pinned[name] !== undefined && !offPin(name))
            .map((name) => [name, pinned[name] as string]),
        );
        let lock: Lock;
        if (needed.length === 0) {
          lock = { warm: warm.packages, packages: {} };
        } else if (
          missing.length === 0 &&
          working?.lock.pnpm !== undefined &&
          sameRecord(pins, pinned) &&
          sameRecord(working.lock.warm, warm.packages) &&
          sameRecord(overridesOf(working.lock.pnpm), overrides)
        ) {
          // Exactly the working lockfile: nothing to resolve, and it works offline.
          lock = working.lock;
        } else {
          lock = await resolveLock({
            key: target.key,
            artifactDir: target.artifactDir,
            pins,
            additions: missing.map((name) => {
              // A library of the kit's on-demand set (a kit module needs it, or the artifact
              // imports it itself, such as another deck.gl package) comes at the version the kit
              // was built and checked with, so the set's packages agree (WP-19).
              const pin = kitNeeds.pins.get(name);
              return (pin !== undefined ? parseSpec(`${name}@${pin}`) : undefined) ?? { name };
            }),
            previous: working?.lock.pnpm,
            overrides,
          });
        }
        // Plugins and acknowledgments (WP-16) are carried as they are; a lockfile that names
        // plugins passes the gate again, since its packages may have moved (D172 item 5).
        lock = withExtras(lock, working?.lock);
        const resolved =
          target.pageCode === "browser"
            ? // Mostra's own packages, their scripts held all the same (MT-08).
              await settle(lock, target, false)
            : await admitted(target, lock, working?.lock, [], () => {
                const names = (lock.plugins ?? []).map(shellWord).join(" ");
                return `mostra plugin add ${names} --artifact ${shellWord(target.artifactPath)}`;
              });
        const seen = rowText(target.key);
        return {
          ...resolved,
          save(db, artifactId) {
            const current = db.get<{ lock_text: string; added_json: string }>(
              "SELECT lock_text, added_json FROM dependency_lock WHERE key = ?",
              target.key,
            );
            // deps/add changed it after this resolution read it: the newer lockfile stays.
            if ((current?.lock_text ?? null) !== seen) return;
            const now = new Date().toISOString();
            if (target.key !== artifactId) {
              db.run("DELETE FROM dependency_lock WHERE key = ?", target.key);
            }
            db.run(
              "INSERT INTO dependency_lock (key, lock_text, added_json, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET lock_text = excluded.lock_text, added_json = excluded.added_json, updated_at = excluded.updated_at",
              artifactId,
              resolved.lock,
              JSON.stringify([...new Set(added)].sort()),
              now,
            );
          },
        };
      }),

    add: (target) =>
      byArtifact.run(target.key, async () => {
        const request = target.request;
        const recorded =
          request === undefined
            ? undefined
            : ledger.read((db) => recordedResult<DepsAddResult>(db, request));
        if (recorded !== undefined) return recorded;
        // A change of an artifact with plugins (an upgrade of one, or a package that moves their
        // tree) runs nothing before the gate admits it (WP-16 review R01 finding 1); one without
        // installs as it always did, its packages the agent's own choice (D20).
        const plugins = (readWorking(target.key)?.lock.plugins ?? []).length > 0;
        const staged = await stage(target, target.packages, [], !plugins);
        const resolved = await admitted(
          target,
          staged.lock,
          staged.working?.lock,
          target.accept ?? [],
          () =>
            `mostra add ${target.packages.map(shellWord).join(" ")} --artifact ${shellWord(target.artifactPath)}`,
        );
        const result: DepsAddResult = {
          packages: staged.packages,
          lockDigest: resolved.lockDigest,
        };
        ledger.write((db) => {
          writeRow(db, target.key, resolved.lock, staged.names);
          if (request !== undefined) recordResult(db, request, result);
        });
        return result;
      }),

    change: (target, inspect) =>
      byArtifact.run(target.key, async () => {
        const request = target.request;
        if (request !== undefined) {
          const recorded = ledger.read((db) => recordedResult<never>(db, request));
          if (recorded !== undefined) return recorded;
        }
        // Nothing of a new package runs before its inspector accepted it: the layout installs
        // without lifecycle scripts, which `ready` runs (once its licenses are accepted, WP-16).
        const staged = await stage(target, target.add, target.remove ?? [], false);
        let ready: Promise<void> | undefined;
        const complete = (): Promise<void> =>
          (ready ??= settle(staged.lock, target).then(() => undefined));
        const outcome = await inspect({
          lock: staged.lock,
          nodeModules: staged.resolved.nodeModules,
          added: staged.packages,
          ready: complete,
          ...(staged.working ? { previous: staged.working.lock } : {}),
        });
        await complete();
        const text = lockText(withOutcome(staged.lock, outcome));
        const result = outcome.result(lockDigest(text));
        const written = await outcome.write?.();
        try {
          ledger.write((db) => {
            writeRow(db, target.key, text, staged.names);
            if (request !== undefined) recordResult(db, request, result);
          });
        } catch (problem) {
          await written?.rollback();
          throw problem;
        }
        await written?.commit();
        return result;
      }),

    working: async (target, workingOptions) => {
      const working = readWorking(target.key);
      if (working === undefined) return undefined;
      const base = {
        lock: working.lock,
        added: [],
        ready: async () => undefined,
        previous: working.lock,
      };
      if (workingOptions?.install === false) {
        const nodeModules = await installedLayout(working.lock);
        return nodeModules !== undefined ? { ...base, nodeModules } : base;
      }
      // The working lockfile was admitted when it was recorded: its layout installs with its
      // scripts, as it did then.
      const resolved = await settle(working.lock, target);
      return { ...base, nodeModules: resolved.nodeModules };
    },
  };

  /**
   * Settles `lock` for use: a lockfile without plugins as it always settled; one with plugins with
   * its scripts held, through the plugin gate, which runs them once it admitted the plugins, and
   * with the plugins and acknowledgments the gate answers (a host's pre-acceptance is recorded
   * there). Without a gate (an instance with no plugins module) it fails closed.
   */
  async function admitted(
    target: DependencyTarget,
    lock: Lock,
    previous: Lock | undefined,
    accept: readonly string[],
    command: () => string,
  ): Promise<ResolvedDependencies> {
    if ((lock.plugins ?? []).length === 0) return settle(lock, target);
    const gate = options.plugins?.();
    if (gate === undefined) {
      throw fail(
        "MOSTRA_PLUGIN_FAILED",
        "This lockfile names plugins, and this instance has no plugins module to check them.",
      );
    }
    const held = await settle(lock, target, false);
    let ready: Promise<void> | undefined;
    const runScripts = (): Promise<void> => {
      ready ??= settle(lock, target).then(() => undefined);
      return ready;
    };
    const outcome = await gate.admit({
      target,
      staged: {
        lock,
        nodeModules: held.nodeModules,
        added: [],
        ready: runScripts,
        ...(previous !== undefined ? { previous } : {}),
      },
      accept,
      command: command(),
    });
    await runScripts();
    const text = lockText(withOutcome(lock, outcome));
    return { lock: text, lockDigest: lockDigest(text), nodeModules: held.nodeModules };
  }

  /** `lock`'s packages with an outcome's plugins and acknowledgments. */
  function withOutcome(
    lock: Lock,
    outcome: {
      readonly plugins?: readonly string[];
      readonly licenses?: Readonly<Record<string, LockLicense>>;
    },
  ): Lock {
    const { plugins: _plugins, licenses: _licenses, ...packages } = lock;
    const plugins = [...(outcome.plugins ?? [])];
    const licenses = { ...(outcome.licenses ?? {}) };
    return {
      ...packages,
      ...(plugins.length > 0 ? { plugins } : {}),
      ...(Object.keys(licenses).length > 0 ? { licenses } : {}),
    };
  }

  /** The `node_modules` of `lock` when it is installed complete, scripts run; else `undefined`. */
  async function installedLayout(lock: Lock): Promise<string | undefined> {
    if (Object.keys(lock.packages).length === 0) return warm.nodeModules;
    const dir = join(dirs.locks, layoutKey(lock));
    const marker = await markerOf(dir);
    if (marker === undefined || marker.scripts === "pending") return undefined;
    return join(dir, "node_modules");
  }

  /**
   * Resolves a change of a working lockfile without recording it: `add` (npm specs) resolve, the
   * packages in `remove` leave it (they stay only where the source imports them, at the next
   * resolution), and the layout is installed.
   */
  async function stage(
    target: DependencyTarget,
    add: readonly string[],
    remove: readonly string[],
    scripts = true,
  ): Promise<{
    readonly lock: Lock;
    readonly resolved: ResolvedDependencies;
    readonly packages: AddedPackage[];
    /** The packages added on purpose, kept whatever the source imports. */
    readonly names: string[];
    readonly working: WorkingLock | undefined;
  }> {
    const kit = kitSet();
    const specs: PackageSpec[] = [];
    for (const text of add) {
      const spec = parseSpec(text);
      if (!spec) {
        throw fail(
          "MOSTRA_DEP_SPEC_INVALID",
          `"${text}" isn't a registry package spec (name, name@version, name@range or name@tag).`,
        );
      }
      // A bare name of the kit's on-demand set comes at the kit's pin, as a kit module needs it
      // (Opus review of WP-19, finding 5); a version or range named is the caller's.
      const pin = spec.range === undefined ? kit.pins.get(spec.name) : undefined;
      specs.push((pin !== undefined ? parseSpec(`${spec.name}@${pin}`) : undefined) ?? spec);
    }
    for (const spec of specs) {
      const version = warm.packages[spec.name];
      if (version === undefined || spec.range === undefined) continue;
      const fits = semver.validRange(spec.range)
        ? semver.satisfies(version, spec.range)
        : spec.range === "latest";
      if (!fits) {
        throw fail(
          "MOSTRA_DEP_WARM_CONFLICT",
          `${spec.name} is in the warm set at ${version}, which every artifact uses; ${spec.name}@${spec.range} can't replace it.`,
        );
      }
    }
    const working = readWorking(target.key);
    const pinned = working?.lock.packages ?? {};
    const dropped = new Set(remove);
    const onDemand = specs.filter((spec) => !(spec.name in warm.packages));
    // A bare name that is already pinned keeps its pin; anything else resolves now.
    const additions = onDemand.filter(
      (spec) => spec.range !== undefined || pinned[spec.name] === undefined,
    );
    const additionNames = new Set(additions.map((spec) => spec.name));
    const pins = Object.fromEntries(
      Object.entries(pinned).filter(
        ([name]) => !additionNames.has(name) && !(name in warm.packages) && !dropped.has(name),
      ),
    );
    const unchanged =
      additions.length === 0 &&
      !Object.keys(pinned).some((name) => dropped.has(name)) &&
      working !== undefined &&
      sameRecord(working.lock.warm, warm.packages);
    let lock: Lock =
      unchanged && working !== undefined
        ? working.lock
        : Object.keys(pins).length === 0 && additions.length === 0
          ? { warm: warm.packages, packages: {} }
          : await resolveLock({
              key: target.key,
              artifactDir: target.artifactDir,
              pins,
              additions,
              previous: working?.lock.pnpm,
              // The kit's overrides wherever its on-demand set is among the packages.
              overrides: kit.overridesFor([...Object.keys(pins), ...additions.map((a) => a.name)]),
            });
    lock = withExtras(lock, working?.lock);
    const resolved = await settle(lock, target, scripts);
    const names = [
      ...(working?.added ?? []).filter((name) => !dropped.has(name)),
      ...onDemand.map((spec) => spec.name),
    ];
    const packages: AddedPackage[] = specs.map((spec) => {
      const warmVersion = warm.packages[spec.name];
      return warmVersion !== undefined
        ? { name: spec.name, version: warmVersion, warm: true }
        : { name: spec.name, version: lock.packages[spec.name] as string, warm: false };
    });
    return { lock, resolved, packages, names, working };
  }

  /** Writes a working lockfile's row inside a transaction. */
  function writeRow(db: LedgerDb, key: string, text: string, added: readonly string[]): void {
    db.run(
      "INSERT INTO dependency_lock (key, lock_text, added_json, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET lock_text = excluded.lock_text, added_json = excluded.added_json, updated_at = excluded.updated_at",
      key,
      text,
      JSON.stringify([...new Set(added)].sort()),
      new Date().toISOString(),
    );
  }
}

/** The bytes of the files under `dir` that nothing else links to (a layout's own files). */
async function unsharedBytes(dir: string): Promise<number> {
  let total = 0;
  for (const info of await files(dir)) if (info.nlink <= 1) total += info.size;
  return total;
}

/** The apparent size of a tree, counting each inode once. */
async function apparentBytes(dir: string): Promise<number> {
  const seen = new Set<number>();
  let total = 0;
  for (const info of await files(dir)) {
    if (seen.has(info.ino)) continue;
    seen.add(info.ino);
    total += info.size;
  }
  return total;
}

/** The regular files under `dir`, as `lstat` sees them; symbolic links are never followed. */
async function files(dir: string): Promise<{ size: number; nlink: number; ino: number }[]> {
  const found: { size: number; nlink: number; ino: number }[] = [];
  const walk = async (path: string): Promise<void> => {
    const entries = await readdir(path, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const child = join(path, entry.name);
      if (entry.isDirectory()) await walk(child);
      else if (entry.isFile()) {
        const info = await lstat(child).catch(() => undefined);
        if (info) found.push({ size: info.size, nlink: info.nlink, ino: info.ino });
      }
    }
  };
  await walk(dir);
  return found;
}
