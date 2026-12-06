/**
 * The instance (D45, D85, D87): the composition root. It assembles the home, the ledger, the
 * process manager and the protocol server in their start-up order and stops them in reverse. It
 * holds no policy of its own; each rule lives in the module that owns it.
 *
 * ```ts
 * const started = await startInstance({ mode: "daemon", home: "/path/to/home" });
 * if (started.kind === "attached") console.log(`already running as ${started.record.pid}`);
 * else await started.instance.stopped;
 * ```
 */
import { readFileSync, statSync } from "node:fs";
import { mkdir, readFile, rm } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import type { Readable, Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import {
  ARTIFACT_PROGRESS,
  BROWSER_PROTOCOL_REVISIONS,
  type ClientInfo,
  createDiagnostic,
  DEV_NOTIFY,
  type Diagnostic,
  EVENTS_NOTIFY,
  type InstanceInfo,
  type JsonRpcParams,
  type MostraInitializeResult,
  type PortTrustedControlsActivatedParams,
  portAddressingExternalBaseMethod,
  portCaptureScreenshotMethod,
  portIdentityResolveMethod,
  portSecretsGetMethod,
  portTrustedControlsActivatedMethod,
  portTrustedControlsPolicyMethod,
  RpcError,
  relayAuthorProgressMethod,
  themeStackEntry,
  themeStackProblem,
} from "@mostra/protocol";
import { ARTIFACT_THEMES } from "@mostra/themes";
import { createActions } from "../actions/index.ts";
import { createAddressing, resolveBind } from "../addressing/index.ts";
import {
  coverageMatcher,
  createSpaRenderMode,
  type RenderMode,
  readFieldCoverage,
  readLiveSources,
  readServerFunctions,
} from "../builder/index.ts";
import { createDemos, recoverDemos } from "../demos/index.ts";
import {
  createDependencies,
  type Dependencies,
  locateWarmSet,
  recoverDependencies,
  runtimeRoot,
} from "../deps/index.ts";
import { createDev, type Dev, recoverDev } from "../dev/index.ts";
import { createExports } from "../exports/index.ts";
import { faultsFrom } from "../faults.ts";
import { Gate } from "../gate.ts";
import {
  Capabilities,
  CONTROLS_POLICY_TIMEOUT_MS,
  capabilityKey,
  controlsPolicy,
  createGateway,
  type Gateway,
  IDENTITY_TIMEOUT_MS,
  locateShell,
  resolveIdentity,
} from "../gateway/index.ts";
import { createGc, gcMethods } from "../gc/index.ts";
import {
  acquireHome,
  checkPlatform,
  type InstanceRecord,
  markHostConfigured,
  type OwnedHome,
  platformName,
  readHomeSettings,
  resolveHomePath,
  writeHomeSettings,
} from "../home/index.ts";
import {
  type CropViewer,
  createEphemeralBus,
  createInteraction,
  type Interaction,
  redactEvents,
  withAudienceWarnings,
} from "../interaction/index.ts";
import { kitRegistry, themeMethods } from "../kit/index.ts";
import {
  createLink,
  createOwnerAuthor,
  forwardHosted,
  hostedState,
  type Link,
  pauseHandler,
} from "../link/index.ts";
import { createLive, type LatestLive, liveMethods, type StoredLiveValue } from "../live/index.ts";
import type { Environment, Log } from "../log.ts";
import { createPacks, type Packs, packMethods } from "../packs/index.ts";
import { helperPath, type LaunchPipe, realPath } from "../platform/index.ts";
import {
  createPlugins,
  locateBundledPlugins,
  type Plugins,
  pluginMethods,
  testContractVersions,
} from "../plugins/index.ts";
import {
  artifactEnvironment,
  openProcessManager,
  type ProcessManager,
  type ReapedChild,
} from "../processes/index.ts";
import { ProtocolServer, sessionMethods } from "../protocol-server/index.ts";
import {
  artifactMethods,
  canonicalRef,
  createPublisher,
  extractManifest,
  instanceChecks,
  type Publisher,
  versionDamage,
} from "../publish/index.ts";
import { openRegistry } from "../registry/index.ts";
import {
  type Capture,
  type CaptureJob,
  CROP_WAIT_MS,
  captureWith,
  createCropper,
  openBlobs,
  reviewMethods,
} from "../review/index.ts";
import { openSecrets, secretMethods } from "../secrets/index.ts";
import { hasLoginService, type IdleWatch, watchIdle } from "../service/index.ts";
import { createShares, type Shares, shareCacheDir } from "../share/index.ts";
import {
  collectVerifyCaches,
  createRunnerClient,
  createVerifier,
  locateRunner,
  type RunnerClient,
  recoverVerify,
  type SandboxOptions,
  type Verifier,
} from "../verify/index.ts";
import {
  createWorkerPool,
  localLauncher,
  locateWorker,
  socketLauncher,
  type WorkerLauncher,
  type WorkerVersion,
  workerLimits,
} from "../workers/index.ts";

/** The most variables a host's look (`HomeConfig.look.variables`, D181 item 9) may give. */
const HOST_LOOK_VARIABLES_MAX = 256;

/** Options for {@link startInstance}. */
export interface StartInstanceOptions {
  /** `host`: serve `stdio` and live as long as it; `daemon`: serve the socket until stopped. */
  readonly mode: "host" | "daemon";
  /** `--home`. */
  readonly home?: string | undefined;
  /** The environment: `MOSTRA_HOME`, `MOSTRA_RUNTIME_DIR`, XDG variables. Default `process.env`. */
  readonly env?: Environment;
  /** The host's connection, required in `host` mode. */
  readonly stdio?: { readonly input: Readable; readonly output: Writable };
  /** How long a starter waits for a locked home's owner. Default 20 s. */
  readonly waitMs?: number;
  /** How often the socket and the home are checked, in ms (at most 10 s). Default 5 s. */
  readonly checkIntervalMs?: number;
  /** Where warnings and errors are mirrored besides the log, such as stderr. */
  readonly mirror?: (line: string) => void;
  /** `--bind`: the address the gateway listens on; `127.0.0.1` when absent (D99). */
  readonly bind?: string | undefined;
  /** `--url-host`: the host name URLs use; required with a wildcard `--bind` (D99). */
  readonly urlHost?: string | undefined;
  /**
   * `--always-on`: a daemon that never exits for lack of work, as the login service runs it
   * (D62). Without it a daemon exits after 30 idle minutes.
   */
  readonly alwaysOn?: boolean;
}

/** How a stopped instance ended. */
export interface InstanceStop {
  /** Why it stopped. */
  readonly reason: string;
  /** 0 for a requested stop; 3 when the home disappeared; 1 for an unexpected failure. */
  readonly exitCode: number;
  /** The diagnostic, when it stopped because of one. */
  readonly diagnostic?: Diagnostic;
}

/** A running instance that owns its home. */
export interface Instance {
  /** What `mostra/initialize` reports. */
  readonly info: InstanceInfo;
  /** The control socket clients attach to. */
  readonly socketPath: string;
  /** The process manager every child goes through. */
  readonly processes: ProcessManager;
  /** What start-up reaped from an earlier supervisor of this home. */
  readonly reaped: readonly ReapedChild[];
  /** Resolves when the instance has stopped and released its home. */
  readonly stopped: Promise<InstanceStop>;
  /** Stops the instance (D87). Idempotent; resolves with the first stop's outcome. */
  stop(reason: string, exitCode?: number, diagnostic?: Diagnostic): Promise<InstanceStop>;
}

/** The outcome of {@link startInstance}. */
export type StartedInstance =
  | { readonly kind: "owner"; readonly instance: Instance }
  | {
      readonly kind: "attached";
      /** The instance that owns the home. */
      readonly record: InstanceRecord;
      readonly result: MostraInitializeResult;
    };

let version: string | undefined;
/** This runtime's release, from its package.json. */
export function runtimeVersion(): string {
  if (version !== undefined) return version;
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    try {
      const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
        name?: string;
        version?: string;
      };
      if (manifest.name === "@mostra/runtime" && manifest.version) {
        version = manifest.version;
        return version;
      }
    } catch {
      // Keep looking upwards.
    }
    const parent = dirname(dir);
    if (parent === dir) throw new Error("Couldn't find @mostra/runtime's package.json.");
    dir = parent;
  }
}

const CLIENT: ClientInfo = { name: "mostra-runtime", version: "" };

/** Every port this instance calls when a client registers it (`capabilities.ports`). */
export const SUPPORTED_PORTS: readonly string[] = [
  "identity",
  "submissions",
  "drafts",
  "trustedControls",
  "secrets",
  "addressing",
  "reviews",
  "capture",
];

/** How long a host's `addressing` port has to answer: a page or a minted link waits (D158). */
const ADDRESSING_TIMEOUT_MS = 5_000;

/**
 * Starts an instance for a home (RT-06): the platform gate, then the home's lock, migrations,
 * reaping, the socket and `instance.json`. A daemon starter that finds the home owned attaches
 * to the owner instead. Throws an `RpcError` carrying the diagnostic when it can do neither.
 */
export async function startInstance(options: StartInstanceOptions): Promise<StartedInstance> {
  const gate = checkPlatform();
  if (gate) throw new RpcError(gate);
  if (options.mode === "host" && !options.stdio) throw new Error("host mode needs stdio.");
  // Wrong bind flags fail before the home is touched (D99).
  resolveBind({ bind: options.bind, urlHost: options.urlHost });
  const env = options.env ?? process.env;
  const acquisition = await acquireHome({
    home: resolveHomePath({ home: options.home, env }),
    env,
    mode: options.mode,
    runtimeVersion: runtimeVersion(),
    client: { ...CLIENT, version: runtimeVersion() },
    ...(options.waitMs !== undefined ? { waitMs: options.waitMs } : {}),
    ...(options.mirror ? { mirror: options.mirror } : {}),
  });
  if (acquisition.kind === "attached") {
    acquisition.connection.close();
    return { kind: "attached", record: acquisition.record, result: acquisition.result };
  }
  try {
    return { kind: "owner", instance: await assemble(acquisition.home, options) };
  } catch (error) {
    acquisition.home.release();
    throw error;
  }
}

function sameHome(home: string, path: string): boolean {
  // The client's spelling may differ from the instance's: a link, or on Windows a short (8.3)
  // name or another case (the CLI's `%TEMP%` is often `C:\Users\RUNNER~1\…`, WP-W2). The home is
  // its native real path, and so is the client's once resolved: the file system itself spells
  // both, so they compare exactly. Folding case here would join directories the file system keeps
  // apart: a case-sensitive directory's `Home` and `home`, or a name with the Kelvin sign and one
  // with `k`, which NTFS tells apart and JavaScript's lower case doesn't (Opus review of WP-W2,
  // finding 7).
  try {
    return realPath(path) === home;
  } catch {
    // A path that can't be resolved (it doesn't exist) is compared as written.
    return resolve(path) === home;
  }
}

async function assemble(home: OwnedHome, options: StartInstanceOptions): Promise<Instance> {
  const { log } = home;
  const environment = options.env ?? process.env;
  const faults = faultsFrom(environment);
  const { manager, reaped } = await openProcessManager({
    ledger: home.ledger,
    log,
    redactor: home.redactor,
    faults,
  });
  const registry = await openRegistry({ home: home.path, ledger: home.ledger });
  const recovered = await registry.recover();
  if (recovered.versions.length > 0 || recovered.snapshots.length > 0) {
    log.info("publish.recovered", { ...recovered });
  }
  await recoverDependencies({ home: home.path, log });
  // What a stopped instance left of verify: sandboxes, unfinished builds, orphan files (D138 item 1).
  await recoverVerify(home.path, log);
  // And of `mostra dev`: its sessions' mirrors, builds and scratch ledgers (D140 item 12).
  await recoverDev(home.path, log);
  await recoverDemos(home.path);
  // Building and serving go through the render mode (D19 seam 5): SPA, v1's only one. Made on
  // first use, like the publisher, so a runtime missing its build packages still starts.
  let spa: RenderMode | undefined;
  const renderMode = (): RenderMode => {
    spa ??= createSpaRenderMode({
      processes: manager,
      log,
      env: environment,
      faults,
      // Tests shorten the 180 s build limit to exercise MOSTRA_BUILD_TIMEOUT.
      ...(Number(environment["MOSTRA_TEST_BUILD_TIMEOUT_MS"]) > 0
        ? { timeoutMs: Number(environment["MOSTRA_TEST_BUILD_TIMEOUT_MS"]) }
        : {}),
    });
    return spa;
  };
  // Built on first use: a runtime without its warm set still starts and says what's missing.
  let dependencies: Dependencies | undefined;
  // gc runs alone; publishes, verify runs and installs share the gate (D140 item 14).
  const gate = new Gate();
  const getDependencies = (): Dependencies =>
    (dependencies ??= createDependencies({
      gate,
      home: home.path,
      ledger: home.ledger,
      processes: manager,
      log,
      env: environment,
      warm: locateWarmSet(environment),
      policy: () => readHomeSettings(home.path).dependencies ?? "auto",
      faults,
      // Every lockfile that names plugins passes their gate (WP-16, D172 item 5).
      plugins: () => getPlugins(),
      // Tests shorten the 300 s install limit to exercise MOSTRA_DEP_TIMEOUT.
      ...(Number(environment["MOSTRA_TEST_INSTALL_TIMEOUT_MS"]) > 0
        ? { installTimeoutMs: Number(environment["MOSTRA_TEST_INSTALL_TIMEOUT_MS"]) }
        : {}),
    }));
  // Suites of other features publish without verify's gate; the switch is loud (D138).
  const unverifiedPublish = Boolean(environment["MOSTRA_TEST_UNVERIFIED_PUBLISH"]);
  if (unverifiedPublish) log.warn("instance.test_unverified_publish", {});
  // Plugins and packs (WP-16, D30, D31): made on first use, like the dependencies they change.
  let plugins: Plugins | undefined;
  const getPlugins = (): Plugins =>
    (plugins ??= createPlugins({
      home: home.path,
      dependencies: getDependencies(),
      processes: manager,
      log,
      env: environment,
      policy: () => readHomeSettings(home.path).licenses,
      runtimeVersion: runtimeVersion(),
      // The first-party plugins every home has (D175 item 3), found, never imported.
      bundled: locateBundledPlugins(environment),
      // Tests stand in a runtime that serves other contract versions (plugins.test.ts).
      ...(environment["MOSTRA_TEST_CONTRACT_VERSIONS"]
        ? { implemented: testContractVersions(environment["MOSTRA_TEST_CONTRACT_VERSIONS"]) }
        : {}),
    }));
  let packs: Packs | undefined;
  const getPacks = (): Packs =>
    (packs ??= createPacks({
      dependencies: getDependencies(),
      plugins: getPlugins(),
      log,
      env: environment,
      // The kit's items are the warm set's kit (D181 item 7): what `@/…` resolves into too.
      kitRegistry: (base) => {
        try {
          return kitRegistry(locateWarmSet(environment).nodeModules, base);
        } catch {
          return undefined; // No warm set: no kit, and a bare name is an npm package.
        }
      },
      // Tests point GitHub registries at a local fake (packs.test.ts).
      ...(environment["MOSTRA_TEST_GITHUB_API"] && environment["MOSTRA_TEST_GITHUB_RAW"]
        ? {
            github: {
              api: environment["MOSTRA_TEST_GITHUB_API"],
              raw: environment["MOSTRA_TEST_GITHUB_RAW"],
            },
          }
        : {}),
    }));
  let publisher: Publisher | undefined;
  const getPublisher = (): Publisher => {
    if (publisher) return publisher;
    publisher = createPublisher({
      gate,
      registry,
      ledger: home.ledger,
      dependencies: getDependencies(),
      renderMode: renderMode(),
      runtimeVersion: runtimeVersion(),
      log,
      faults,
      homePolicy: () => readHomeSettings(home.path).submission,
      homeTheme: () => readHomeSettings(home.path).look?.theme,
      verifier: getVerifier,
      unverified: unverifiedPublish,
      demos: getDemos(),
    });
    return publisher;
  };
  // Web demos (D185): their builds, one at a time per demo folder, kept by their inputs' digest.
  let demos: ReturnType<typeof createDemos> | undefined;
  const getDemos = (): ReturnType<typeof createDemos> => {
    demos ??= createDemos({ home: home.path, processes: manager, log, env: environment });
    return demos;
  };
  // verify (WP-09, D138): the runner child with its warm browser, and the sandbox each run serves
  // its build from. Made on first use, like the publisher.
  const revisions = servedRevisions(environment["MOSTRA_TEST_BROWSER_REVISION_NEXT"], log);
  let runner: RunnerClient | undefined;
  let verifier: Verifier | undefined;
  // What a sandbox needs of the instance: verify's runs and `mostra dev`'s sessions (D138, D140).
  const sandboxOptions = (): SandboxOptions => {
    const workerLocation = locateWorker(environment, runtimeRoot());
    return {
      home: home.path,
      log,
      redactor: home.redactor,
      processes: manager,
      runtimeVersion: runtimeVersion(),
      worker: { entry: workerLocation.entry, nodeArgs: workerLocation.nodeArgs },
      modules: (target) => getDependencies().runtimeModules(target),
      secrets,
      env: artifactEnvironment(environment),
      shellDir: locateShell(environment),
      revisions,
      serverEntry: (dir) => renderMode().serverEntry(dir),
      damage: (dir) => versionDamage(dir),
    };
  };
  const getVerifier = (): Verifier => {
    if (verifier) return verifier;
    const located = locateRunner(environment, runtimeRoot());
    runner = createRunnerClient({
      processes: manager,
      log,
      env: environment,
      entry: located.entry,
      nodeArgs: located.nodeArgs,
      browsers: located.browsers,
    });
    verifier = createVerifier({
      home: home.path,
      ledger: home.ledger,
      registry,
      log,
      redactor: home.redactor,
      runner,
      sandbox: sandboxOptions(),
      // Tests shorten verify's 120 s and its smoke test's 200 interactions.
      limits: {
        ...(Number(environment["MOSTRA_TEST_VERIFY_TIMEOUT_MS"]) > 0
          ? { timeoutMs: Number(environment["MOSTRA_TEST_VERIFY_TIMEOUT_MS"]) }
          : {}),
        ...(Number(environment["MOSTRA_TEST_SMOKE_INTERACTIONS"]) > 0
          ? { smokeInteractions: Number(environment["MOSTRA_TEST_SMOKE_INTERACTIONS"]) }
          : {}),
      },
      // verify clears the artifact's park, for its calls and its live producers (D133).
      clearPark: (artifactId) => {
        pool.clear(artifactId);
        live.unpark(artifactId);
      },
    });
    return verifier;
  };
  // The hosts that always provide a port (`HomeConfig.ports`, D105), by client name.
  const expectedOwners = (port: string): string[] =>
    Object.entries(readHomeSettings(home.path).expectedPorts ?? {})
      .filter(([, ports]) => ports.includes(port))
      .map(([owner]) => owner);
  // The gateway (WP-05): leased ports, capability links and sessions, static versions.
  const clockOffset = testClockOffset(environment["MOSTRA_TEST_CLOCK_OFFSET_MS"], log);
  const addressing = createAddressing({
    ledger: home.ledger,
    log,
    bind: resolveBind({ bind: options.bind, urlHost: options.urlHost }),
  });
  const capabilities = new Capabilities({
    ledger: home.ledger,
    log,
    key: capabilityKey(home.path, log),
    // Tests move the gateway's clock to check link lifetimes (LL-05, HY-03).
    now: () => Date.now() + clockOffset,
    shellOrigin: () => gateway.shellOrigin(),
    // Launch tickets only for links whose shell address the gateway serves now (D158).
    servesShell: (origin) => gateway.servesShell(origin),
  });
  // The interaction core (WP-06): drafts, state, submissions, the outbox, events and waits. Its
  // host connections are the protocol server's, built below.
  // The home's crops (WP-20): results name each one by its absolute path, which an agent reads.
  const blobs = openBlobs(home.path);
  const interaction: Interaction = createInteraction({
    ledger: home.ledger,
    crops: (sha256) => blobs.path(sha256),
    log,
    faults,
    hosts: {
      registrants: (port) => server.registrants(port),
      call: (session, method, params, timeoutMs) =>
        server.callSession(session, method, params as JsonRpcParams, timeoutMs),
      notify: (session, method, params) => server.notify(session, method, params as JsonRpcParams),
      drained: (session) => server.drained(session),
    },
    // The hosts that always provide the submissions port (D105).
    expectedHosts: () =>
      Object.entries(readHomeSettings(home.path).expectedPorts ?? {})
        .filter(([, ports]) => ports.includes("submissions"))
        .map(([owner]) => owner),
    artifacts: { resolve: (ref) => registry.get(canonicalRef(ref)).id },
    // Which field IDs each version covers (D109); versions are immutable, so it is read once.
    coverage: (() => {
      const cache = new Map<string, (fieldId: string) => boolean>();
      return (versionId: string) => {
        let matcher = cache.get(versionId);
        if (!matcher) {
          matcher = coverageMatcher(readFieldCoverage(registry.store.versionDir(versionId)));
          if (cache.size >= 512) cache.delete(cache.keys().next().value as string);
          cache.set(versionId, matcher);
        }
        return matcher;
      };
    })(),
    // Tests shorten the 30 s port-call limit to exercise a host that never answers.
    ...(Number(environment["MOSTRA_TEST_PORT_TIMEOUT_MS"]) > 0
      ? { portTimeoutMs: Number(environment["MOSTRA_TEST_PORT_TIMEOUT_MS"]) }
      : {}),
  });
  // The review layer (WP-20): crops captured after each thread commits, by the host's `capture`
  // port or by the verify runner's browser (HO-11), kept in the home's `blobs/`.
  const cropsScratch = join(home.path, "cache", "crops");
  /** Renders a crop of this home's version from the answers given, by the verify runner. */
  const renderCrop = async (job: {
    readonly artifactId: string;
    readonly versionId: string;
    readonly threadId: string;
    readonly anchor: CaptureJob["anchor"];
    readonly draft: Readonly<Record<string, unknown>>;
    readonly state: Readonly<Record<string, unknown>>;
    readonly viewer: CropViewer;
    readonly live: readonly StoredLiveValue[];
    readonly confined?: boolean;
  }): Promise<{ readonly png: Uint8Array; readonly width: number; readonly height: number }> => {
    await mkdir(cropsScratch, { recursive: true, mode: 0o700 });
    const out = join(cropsScratch, `${job.threadId}-${Date.now()}.png`);
    try {
      const cropped = await getVerifier().crop({
        artifactId: job.artifactId,
        versionId: job.versionId,
        versionDir: registry.store.versionDir(job.versionId),
        viewport: {
          width: Math.round(Math.min(Math.max(job.anchor.viewport?.width ?? 1280, 320), 2560)),
          height: Math.round(Math.min(Math.max(job.anchor.viewport?.height ?? 800, 320), 2560)),
        },
        anchor: job.anchor,
        draft: job.draft,
        state: job.state,
        viewer: job.viewer,
        live: job.live,
        ...(job.confined === true ? { confined: true } : {}),
        out,
      });
      return { png: await readFile(cropped.path), width: cropped.width, height: cropped.height };
    } finally {
      await rm(out, { force: true }).catch(() => undefined);
    }
  };
  const defaultCapture: Capture = async (job) => ({
    ...(await renderCrop({
      ...job,
      ...interaction.viewerAnswers(job.artifactId, job.viewerId),
      live: live.stored(job.artifactId),
    })),
    source: "default",
  });
  /** The host's `capture` port, when one is registered (HO-11). */
  const hostCapture = (): Capture | undefined => {
    const registrant = server.registrants("capture").at(-1);
    if (!registrant) return undefined;
    return async (job) => {
      const answer = await server.callSession(
        registrant.session,
        portCaptureScreenshotMethod.method,
        {
          artifactId: job.artifactId,
          versionId: job.versionId,
          viewId: job.viewId,
          viewerId: job.viewerId,
          threadId: job.threadId,
          anchor: job.anchor,
        } as unknown as JsonRpcParams,
        PORT_TIMEOUT_MS,
      );
      const parsed = portCaptureScreenshotMethod.result.safeParse(answer);
      if (!parsed.success) throw new Error("the host's capture answer isn't a crop");
      return {
        png: Buffer.from(parsed.data.png, "base64"),
        width: parsed.data.width,
        height: parsed.data.height,
        source: "host",
      };
    };
  };
  const cropper = createCropper({
    log,
    blobs,
    capture: captureWith({ log, fallback: defaultCapture, host: hostCapture }),
    pending: (which) => interaction.pendingCrops(which),
    record: (threadId, outcome) => interaction.setCrop(threadId, outcome),
    // Tests shorten the pauses between a crop's attempts.
    ...(Number(environment["MOSTRA_TEST_CROP_PAUSE_MS"]) > 0
      ? { pauseMs: Number(environment["MOSTRA_TEST_CROP_PAUSE_MS"]) }
      : {}),
  });
  interaction.onThread((_job, change) => {
    if (change === "created") cropper.kick();
  });
  // Server code (WP-08): secrets, the worker pool, action runs and live sources. Every secret the
  // home holds is protected from the log and the event log before anything runs.
  const stopRedactingEvents = redactEvents(home.redactor);
  const secrets = openSecrets({
    home: home.path,
    redactor: home.redactor,
    log,
    port: () => {
      const registrant = server.registrants("secrets").at(-1);
      if (!registrant) return undefined;
      return async (request) => {
        const value = await server.callSession(
          registrant.session,
          portSecretsGetMethod.method,
          request as unknown as JsonRpcParams,
          PORT_TIMEOUT_MS,
        );
        return typeof value === "string" ? value : null;
      };
    },
  });
  // Tests shorten the one-minute lease a page's interest in a run or live source holds.
  const testLease = Number(environment["MOSTRA_TEST_INTEREST_LEASE_MS"]);
  const bus = createEphemeralBus(testLease > 0 ? { leaseMs: testLease } : {});
  // The local launcher forks workers from this home's versions; tests prove the seam with a worker
  // host started on its own, reached over a socket (D124).
  const workerSocket = environment["MOSTRA_TEST_WORKER_HOST"];
  const located = locateWorker(environment, runtimeRoot());
  const launcher: WorkerLauncher = workerSocket
    ? socketLauncher(workerSocket)
    : localLauncher({
        processes: manager,
        home: home.path,
        workerEntry: located.entry,
        nodeArgs: located.nodeArgs,
        // A version's packages run from the layout it was built against (D135).
        modules: (target) => getDependencies().runtimeModules(target),
      });
  if (workerSocket) log.warn("workers.test_host", { socket: workerSocket });
  const workerVersions = new Map<string, WorkerVersion | null>();
  /** What a version's worker needs, or `null` for a version without server code (RT-05). */
  const workerVersion = (versionId: string): WorkerVersion | undefined => {
    const cached = workerVersions.get(versionId);
    if (cached !== undefined) return cached ?? undefined;
    const version = registry.version(versionId);
    const dir = registry.store.versionDir(versionId);
    // The render mode says what a worker loads from a version (D19 seam 5).
    const served = version ? renderMode().serverEntry(dir) : undefined;
    const entry = served === undefined ? undefined : relative(dir, served);
    if (!version || entry === undefined) {
      if (version) workerVersions.set(versionId, null);
      return undefined;
    }
    const source = registry.sourceOf(version.artifactId);
    const sourceDir = source ? sourceDirectory(source) : undefined;
    const resolved: WorkerVersion = {
      artifactId: version.artifactId,
      ref: { versionId, outputDigest: version.outputDigest, locator: `home:versions/${versionId}` },
      entry,
      limits: workerLimits(version.manifest),
      functions: readServerFunctions(dir),
      ...(sourceDir ? { sourceDir } : {}),
    };
    workerVersions.set(versionId, resolved);
    return resolved;
  };
  const testIdleMs = Number(environment["MOSTRA_TEST_WORKER_IDLE_MS"]);
  const pool = createWorkerPool({
    launcher,
    log,
    // The artifact's allowlisted environment (D95), never the supervisor's secrets (D124).
    env: artifactEnvironment(environment),
    bridge: {
      request: (worker, method, params, call) =>
        actions.bridge.request(worker, method, params, call),
      log: (worker, line) => actions.bridge.log(worker, line),
      liveValue: (worker, params) => live.produced(worker, params),
    },
    onCrash: (crash) => {
      actions.crashed(crash);
      live.crashed(crash);
      try {
        interaction.workerCrashed(crash);
      } catch (error) {
        log.error("workers.crash_record_failed", { error });
      }
    },
    ...(testIdleMs > 0 ? { idleMsOverride: testIdleMs } : {}),
    // Tests shorten the 1 s first backoff to crash a worker into its park quickly.
    ...(Number(environment["MOSTRA_TEST_WORKER_BACKOFF_MS"]) > 0
      ? { backoffMinMs: Number(environment["MOSTRA_TEST_WORKER_BACKOFF_MS"]) }
      : {}),
    // Tests shorten the 60 s a worker has to answer its start, and seed a start that never ends.
    ...(Number(environment["MOSTRA_TEST_WORKER_START_TIMEOUT_MS"]) > 0
      ? { startTimeoutMs: Number(environment["MOSTRA_TEST_WORKER_START_TIMEOUT_MS"]) }
      : {}),
    faults,
  });
  const actions = createActions({
    // Server code's `state` of a hosted artifact acts on its hosted home (D165 item 1); the link
    // is made below, and asked only once runs start.
    hostedState: (artifactId) => hostedState(link, artifactId),
    interaction,
    pool,
    bus,
    secrets,
    redactor: home.redactor,
    log,
    version: workerVersion,
  });
  // Versions are immutable, so each one's live sources are read from its registry once. Which
  // version is each artifact's latest is read from the ledger once, then kept up to date from
  // `version.published`, so a reconcile costs nothing per artifact without live sources, however
  // many the home holds (D132; Opus review 2).
  const liveSourcesOf = new Map<string, ReturnType<typeof readLiveSources>>();
  const sourcesOf = (versionId: string): ReturnType<typeof readLiveSources> => {
    let sources = liveSourcesOf.get(versionId);
    if (!sources) {
      sources = readLiveSources(registry.store.versionDir(versionId));
      liveSourcesOf.set(versionId, sources);
    }
    return sources;
  };
  /** The latest version of each artifact whose latest version defines live sources. */
  const latestWithLive = new Map<string, string>();
  const noteLatest = (artifactId: string, versionId: string): void => {
    if (sourcesOf(versionId).length > 0) latestWithLive.set(artifactId, versionId);
    else latestWithLive.delete(artifactId);
  };
  for (const [artifactId, versionId] of registry.latestVersions())
    noteLatest(artifactId, versionId);
  const latestLive = (artifactId: string): LatestLive | undefined => {
    const versionId = latestWithLive.get(artifactId);
    return versionId ? { versionId, sources: sourcesOf(versionId) } : undefined;
  };
  const live = createLive({
    // A hosted artifact's live sources: produced here while its hosted pages want them, their
    // values kept on its hosted home (D165 items 1 and 4). The link is made below.
    extraInterest: () => link.liveInterest(),
    forward: (artifactId, versionId, produced) => link.forwardLive(artifactId, versionId, produced),
    ledger: home.ledger,
    log,
    bus,
    pool,
    interaction,
    latest: latestLive,
    redactor: home.redactor,
    artifactsWithLive: () => [...latestWithLive.keys()],
    version: workerVersion,
    ...(testLease > 0 ? { reconcileMs: Math.max(100, testLease / 4) } : {}),
  });
  // A new latest version moves its artifact's producers to it (ARCHITECTURE §7).
  const stopWatchingPublishes = interaction.onPublished((artifactId, versionId) => {
    noteLatest(artifactId, versionId);
    live.reconcile();
  });
  // Runs a stopped instance left open end now (D24: never retried).
  actions.recover();

  const shellDir = locateShell(environment);
  if (shellDir === undefined)
    log.warn("gateway.shell_missing", { code: "MOSTRA_ENV_SHELL_MISSING" });
  const traceRequests = Boolean(environment["MOSTRA_TEST_REQUEST_LOG"]);
  if (traceRequests) log.warn("instance.test_request_log", {});
  // Shares run the local fakes instead of Tailscale and cloudflared (tests and the kit only).
  if (environment["MOSTRA_TEST_TUNNELS"]) log.warn("instance.test_tunnels", {});
  const gateway: Gateway = createGateway({
    ledger: home.ledger,
    log,
    ...(traceRequests ? { traceRequests } : {}),
    addressing,
    capabilities,
    artifacts: {
      get: (ref) => registry.get(canonicalRef(ref)),
      versionDir: (versionId) => registry.store.versionDir(versionId),
      damage: (versionId) => versionDamage(registry.store.versionDir(versionId)),
    },
    shellDir,
    interaction,
    actions,
    live,
    bus,
    hostStyles: () => readHomeSettings(home.path).look?.variables,
    parked: (versionId) =>
      pool.status().some((w) => w.versionId === versionId && w.state === "parked"),
    revisions,
    controls: (artifact) =>
      controlsPolicy({
        artifact,
        log,
        home: () => readHomeSettings(home.path).submitChannels,
        expected: () => expectedOwners("trustedControls"),
        registrant: () => server.registrants("trustedControls").at(-1),
        call: (session, params) =>
          server.callSession(
            session,
            portTrustedControlsPolicyMethod.method,
            params as unknown as JsonRpcParams,
            CONTROLS_POLICY_TIMEOUT_MS,
          ),
      }),
    // Who a browser is, for links without a viewer (D143 item 2).
    identity: (input) =>
      resolveIdentity({
        ...input,
        log,
        // A host that is connected but serves no identity port (it stopped serving one, and its
        // record says it still does) isn't away: the home's default holds (Opus review of
        // WP-12, finding 7).
        expected: () => {
          const connected = server.connectedClients();
          return expectedOwners("identity").filter((owner) => !connected.has(owner));
        },
        registrant: () => server.registrants("identity").at(-1),
        call: (session, params) =>
          server.callSession(
            session,
            portIdentityResolveMethod.method,
            params as JsonRpcParams,
            IDENTITY_TIMEOUT_MS,
          ),
      }),
    // A host's external addresses for an artifact's links and frame (HO-10, D158 item 6).
    externalBase: {
      registered: () => server.registrants("addressing").length > 0,
      ask: async (input) => {
        const registrant = server.registrants("addressing").at(-1);
        if (!registrant) return { kind: "away" };
        try {
          const answer = await server.callSession(
            registrant.session,
            portAddressingExternalBaseMethod.method,
            input as unknown as JsonRpcParams,
            ADDRESSING_TIMEOUT_MS,
          );
          const parsed = portAddressingExternalBaseMethod.result.safeParse(answer);
          if (!parsed.success) {
            log.warn("gateway.addressing_invalid", {
              owner: registrant.owner,
              artifactId: input.artifactId,
            });
            return { kind: "failed" };
          }
          return parsed.data === null
            ? { kind: "none" }
            : { kind: "base", base: parsed.data, owner: registrant.owner };
        } catch (error) {
          log.warn("gateway.addressing_failed", {
            owner: registrant.owner,
            artifactId: input.artifactId,
            error: (error as Error).message,
          });
          return { kind: "failed" };
        }
      },
    },
    crops: (sha256) => blobs.read(sha256),
    beforeSubmit: (page) =>
      cropper.settled(interaction.pendingCropsOf(page.artifactId, page.viewerId), CROP_WAIT_MS),
    activated: (event) => {
      // Best effort and never retried, like draft mirrors (D105, D108): the change is durable.
      for (const registrant of server.registrants("trustedControls")) {
        const params: PortTrustedControlsActivatedParams = {
          artifactId: event.artifactId,
          control: event.control,
          viewer: interaction.viewer(event.viewerId),
          viewId: event.viewId,
          detail: event.detail,
        };
        server
          .callSession(
            registrant.session,
            portTrustedControlsActivatedMethod.method,
            params as unknown as JsonRpcParams,
            CONTROLS_POLICY_TIMEOUT_MS,
          )
          .catch((error: unknown) =>
            log.warn("gateway.activated_failed", {
              owner: registrant.owner,
              error: (error as Error).message,
            }),
          );
      }
    },
  });
  // The owner's side of remote servers (WP-29, D165): sign-in, the bindings, hosted deliveries
  // imported into this home's outbox, the sync cursor, and version pushes.
  const link: Link = createLink({
    home: home.path,
    ledger: home.ledger,
    log,
    env: environment,
    runtimeVersion: runtimeVersion(),
    protect: (value) => home.redactor.protect(value),
    importSubmission: (envelope, source) => interaction.importSubmission(envelope, source),
    versionDir: (versionId) => registry.store.versionDir(versionId),
    actions,
    liveChanged: () => live.reconcile(),
    now: () => Date.now() + clockOffset,
    // Remote MCP's authoring runs here, on this home's own protocol server (D165 item 5).
    author: (from, params, mode) => author(from, params, mode),
  });
  const author = createOwnerAuthor({
    home: home.path,
    env: environment,
    log,
    runtimeVersion: runtimeVersion(),
    protocol: () => server,
    hostedOn: (artifactId) => link.hostedServers(artifactId),
    // A hosted page's comment's crop (D183 item 4): rendered here, where the version is, and kept
    // in this home's blobs too, so the submission's results, imported here, name a crop that exists.
    crop: async (request, how) => {
      const detail = registry.get(canonicalRef({ artifactId: request.artifactId }));
      if (detail.versions.every((version) => version.id !== request.versionId)) {
        throw new Error("This home has no such version of the artifact.");
      }
      // The owner's host's `capture` port first, as for this home's own comments, else its
      // verify runner, from the answers the hosted home sent.
      const cropped = await captureWith({
        log,
        fallback: async (job) => ({
          ...(await renderCrop({
            ...job,
            draft: request.draft,
            state: request.state,
            // As the hosted home names the comment's viewer: never this home's owner for anyone
            // else (WP-20's review, finding 2); a server before it named nobody.
            viewer: request.viewer ?? { owner: false },
            live: request.live ?? [],
            // On a machine an operator's key links, the page draws behind the egress guard (MT-08).
            confined: how.confined,
          })),
          source: "default",
        }),
        host: hostCapture,
      })(request);
      await blobs.put(cropped.png);
      return cropped;
    },
    // A relayed verify's stages go back to the server that asked (#157), best effort.
    progress: (to, params) =>
      void link.forward(to, relayAuthorProgressMethod, params).catch(() => undefined),
  });
  const stopPushingPublishes = interaction.onPublished((artifactId, versionId) =>
    link.published(artifactId, versionId),
  );
  // Shares (WP-13, D158): tunnels to the gateway's faces, each with a link of its own.
  const shares: Shares = createShares({
    ledger: home.ledger,
    log,
    gateway,
    capabilities,
    interaction,
    artifacts: { get: (ref) => registry.get(canonicalRef(ref)) },
    processes: manager,
    environment,
    toolEnvironment: artifactEnvironment(environment),
    cacheDir: shareCacheDir(home.path),
    now: () => Date.now() + clockOffset,
    // Shares to a remote server go through the owner's link (D165, INTERFACES §18.2).
    remote: link.shares(),
    ...(environment["MOSTRA_TEST_SHARE_PROBE_MS"] !== undefined
      ? { probeMs: Number(environment["MOSTRA_TEST_SHARE_PROBE_MS"]) }
      : {}),
    ...(environment["MOSTRA_TEST_SHARE_SWEEP_MS"] !== undefined
      ? { sweepMs: Number(environment["MOSTRA_TEST_SHARE_SWEEP_MS"]) }
      : {}),
  });
  let gatewayStarted = false;
  let idle: IdleWatch | undefined;
  const info: InstanceInfo = {
    version: runtimeVersion(),
    home: home.path,
    platform: platformName(),
    pid: process.pid,
    mode: options.mode,
  };

  let stopping: Promise<InstanceStop> | undefined;
  let markStopped: (stop: InstanceStop) => void = () => {};
  const stopped = new Promise<InstanceStop>((done) => {
    markStopped = done;
  });

  // `mostra dev`'s sessions (D140 item 12), each owned by the connection that started it.
  const dev: Dev = createDev({
    home: home.path,
    log,
    registry,
    renderMode,
    dependencies: getDependencies,
    gate,
    sandbox: sandboxOptions,
    bindAddress: addressing.bindAddress,
    faults,
    homeTheme: () => readHomeSettings(home.path).look?.theme,
    notify: (session, method, params) =>
      server.notify(session, method, params as unknown as JsonRpcParams),
  });
  const server: ProtocolServer = new ProtocolServer({
    log,
    describe: () => info,
    servesHome: (path) => sameHome(home.path, path),
    // A host's settings persist in the home's config.json for every later client (D95, D102,
    // D105).
    configureHome: (config, client) => {
      // A home's default stack is written as a manifest's is: one that can't be built is refused
      // now, not at the next publish. It is for every page that names no theme, so it names only
      // what every page has: the built-in themes and "host". A `./file.css` would be looked for in
      // each artifact, and a plugin's theme exists only where that plugin is installed (Opus
      // review of WP-18, finding 13).
      const lookTheme = config.look?.theme;
      const lookStack =
        lookTheme === undefined ? [] : typeof lookTheme === "string" ? [lookTheme] : lookTheme;
      const notEveryPage = lookStack.find((text) => {
        const entry = themeStackEntry(text);
        return (
          entry?.kind === "file" ||
          (entry?.kind === "theme" && !Object.hasOwn(ARTIFACT_THEMES, entry.id))
        );
      });
      const lookProblem =
        lookTheme === undefined
          ? undefined
          : notEveryPage !== undefined
            ? `it names ${notEveryPage}, which not every page has; a home's stack names the built-in themes (${Object.keys(ARTIFACT_THEMES).join(", ")}) and "host"`
            : themeStackProblem(lookStack);
      if (lookProblem !== undefined) {
        throw new RpcError(
          createDiagnostic("MOSTRA_HOST_INVALID_PARAMS", {
            message: `home.look.theme can't be built: ${lookProblem}.`,
          }),
        );
      }
      const lookVariables = Object.keys(config.look?.variables ?? {}).length;
      if (lookVariables > HOST_LOOK_VARIABLES_MAX) {
        throw new RpcError(
          createDiagnostic("MOSTRA_HOST_INVALID_PARAMS", {
            message: `home.look.variables has ${lookVariables} variables; a host's look takes at most ${HOST_LOOK_VARIABLES_MAX}.`,
          }),
        );
      }
      const current = readHomeSettings(home.path);
      const expectedPorts = { ...(current.expectedPorts ?? {}) };
      if (config.ports !== undefined) {
        if (config.ports.length === 0) delete expectedPorts[client.name];
        else expectedPorts[client.name] = [...new Set(config.ports)].sort();
      }
      const change = {
        ...(config.dependencies !== undefined ? { dependencies: config.dependencies } : {}),
        ...(config.submission !== undefined ? { submission: config.submission } : {}),
        ...(config.ports !== undefined ? { expectedPorts } : {}),
        ...(config.submitChannels !== undefined
          ? { submitChannels: [...new Set(config.submitChannels)].sort() }
          : {}),
        ...(config.licenses !== undefined
          ? { licenses: { accept: [...new Set(config.licenses.accept)].sort() } }
          : {}),
        ...(config.look !== undefined ? { look: config.look } : {}),
      };
      if (Object.keys(change).length === 0) return;
      writeHomeSettings(home.path, change);
      log.info("home.settings_written", {
        client: client.name,
        ...(config.dependencies !== undefined ? { dependencies: config.dependencies } : {}),
        ...(config.submission !== undefined ? { submission: config.submission } : {}),
        ...(config.ports !== undefined ? { ports: config.ports } : {}),
        ...(config.submitChannels !== undefined ? { submitChannels: config.submitChannels } : {}),
        ...(config.licenses !== undefined ? { licenses: config.licenses.accept } : {}),
        ...(config.look !== undefined
          ? {
              look: {
                ...(config.look.theme !== undefined ? { theme: config.look.theme } : {}),
                variables: Object.keys(config.look.variables ?? {}).length,
              },
            }
          : {}),
      });
    },
    // A host's home never sends the standalone CLI's telemetry (D140 item 4).
    markHostConfigured: (client) => {
      if (markHostConfigured(home.path, client.name))
        log.info("home.host_configured", { client: client.name });
    },
    // The ports this instance calls (D143 item 1); `addressing` arrives with WP-13, `reviews` and
    // `capture` with WP-20, `pty` with WP-23.
    supportedPorts: SUPPORTED_PORTS,
    notifications: [EVENTS_NOTIFY, ARTIFACT_PROGRESS, DEV_NOTIFY],
    onInitialized: (session) => interaction.connected(session),
    onClosed: (session) => interaction.disconnected(session),
    redact: (text) => home.redactor.redact(text),
    // A page that takes one answer in total says so where a second person or a public link can
    // reach it (MT-09): in the results of the commands that made that so.
    handlers: withAudienceWarnings(
      {
        ledger: home.ledger,
        homePolicy: () => readHomeSettings(home.path).submission,
        resolve: (ref) => registry.get(canonicalRef(ref)).id,
        log,
      },
      [
        ...artifactMethods({
          registry,
          publisher: getPublisher,
          // The page's front end as files (D185 items 7, 8), made in a plugin child.
          // The whole export holds the instance's gate shared, as a bundle's does (D140 item 14):
          // gc never collects the version or empties its scratch view under it (review of WP-24,
          // finding 6).
          exportFront: (params, signal) =>
            getPublisher().withHome(() =>
              createExports({
                home: home.path,
                ledger: home.ledger,
                log,
                env: environment,
                runtimeVersion: runtimeVersion(),
                exportable: (ref) => getPublisher().exportable(ref),
                sourceOf: (artifactId) => registry.sourceOf(artifactId),
                localViewer: () => interaction.viewerOf(undefined),
                liveValues: (artifactId) => live.stored(artifactId),
                demos: getDemos(),
              }).run(params, signal),
            ),
          link: (artifactId) => gateway.defaultLink(artifactId),
          // Any publish clears the artifact's park, a reused version too (FAILURE_MODEL §2): its
          // calls and its live producers both start again.
          published: (artifactId) => {
            pool.clear(artifactId);
            live.unpark(artifactId);
          },
          notify: (session, method, params) => {
            server.notify(session, method, params as JsonRpcParams);
          },
          dependenciesAdded: (artifact) => dev.dependenciesChanged(artifact),
        }),
        ...pluginMethods({
          plugins: getPlugins,
          publisher: getPublisher,
          log,
          dependenciesChanged: (artifact) => dev.dependenciesChanged(artifact),
          versionOwner: (versionId) => registry.version(versionId)?.artifactId,
          cacheDir: join(home.path, "cache", "mcp-app"),
        }),
        ...themeMethods({
          homeTheme: () => readHomeSettings(home.path).look?.theme,
          artifact: (ref) =>
            getPublisher().withArtifact(ref, async ({ target, source }) => {
              const text = await readFile(join(source.root, source.entry), "utf8");
              const manifest = extractManifest(source.entry, text).manifest ?? {
                title: source.entry,
              };
              // The working lockfile's plugins, from a layout already installed: listing installs nothing.
              const working = await getDependencies()
                .working(target, { install: false })
                .catch(() => undefined);
              return {
                manifest,
                sourceDir: source.root,
                ...(working?.nodeModules !== undefined
                  ? {
                      plugins: {
                        names: working.lock.plugins ?? [],
                        nodeModules: working.nodeModules,
                      },
                    }
                  : {}),
              };
            }),
        }),
        ...packMethods({
          packs: getPacks,
          publisher: getPublisher,
          dependenciesChanged: (artifact) => dev.dependenciesChanged(artifact),
        }),
        ...dev.methods(),
        // A hosted artifact's roster is its hosted home's, like its state (D165 item 1, D168).
        ...forwardHosted(link, (ref) => registry.get(canonicalRef(ref)).id, gateway.methods()),
        ...shares.methods(),
        ...link.methods(),
        // A hosted artifact's state and live values act on its hosted home (D165 item 1).
        ...forwardHosted(link, (ref) => registry.get(canonicalRef(ref)).id, interaction.methods()),
        // Pausing acts here and on every server the artifact is hosted on (D165 item 14).
        pauseHandler(link, (ref) => registry.get(canonicalRef(ref)).id, interaction.pause),
        ...secretMethods(secrets, (ref) => registry.get(canonicalRef(ref)).id),
        // `review export` (RV-05): crops named where the home keeps them, or copied beside the export.
        ...reviewMethods({
          artifact: (ref) => {
            const found = registry.get(canonicalRef(ref));
            return { id: found.id, title: found.title };
          },
          submission: (artifactId, submissionId) => {
            const results = interaction.resultsOf(submissionId);
            if (results?.artifact.id !== artifactId) return undefined;
            return {
              at: results.submission.at,
              viewer: results.submission.viewer,
              version: results.submission.version,
              comments: results.comments,
              choices: results.choices.map((choice) => ({
                ...choice,
                viewer: results.submission.viewer,
              })),
            };
          },
          current: (artifactId) => ({
            comments: interaction.artifactComments(artifactId, (sha) => blobs.path(sha)),
            choices: interaction.artifactChoices(artifactId),
          }),
        }),
        ...gcMethods(
          createGc({
            ledger: home.ledger,
            registry,
            log,
            gate,
            dependencies: getDependencies,
            // Verify's caches outlive the process that wrote them: gc reads them from the home
            // whether or not verify ran since this instance started (GPT review finding 7).
            caches: (dryRun) =>
              verifier ? verifier.collect(dryRun) : collectVerifyCaches(home.path, { dryRun }),
            now: () => Date.now() + clockOffset,
            locksInUse: () => dev.locks(),
            faults,
          }),
        ),
        ...forwardHosted(
          link,
          (ref) => registry.get(canonicalRef(ref)).id,
          liveMethods(live, (ref) => registry.get(canonicalRef(ref)).id),
        ),
        ...sessionMethods({
          describe: () => info,
          startedAt: home.startedAt,
          socketPath: () => server.socketPath ?? home.socketPath,
          connections: () => server.connections,
          processes: () => manager.list(),
          gateway: () =>
            gatewayStarted
              ? {
                  bind: addressing.bindAddress,
                  shell: gateway.shellOrigin(),
                  artifacts: [...gateway.artifactOrigins()].map(([artifactId, origin]) => ({
                    artifactId,
                    origin,
                  })),
                  faces: [...gateway.faces()],
                }
              : undefined,
          shares: () => shares.active(),
          links: () => link.status(),
          deliveries: () => interaction.deliveries(),
          workers: () => pool.status(),
          idleExitAt: () => idle?.exitAt(),
          // A daemon only: one started always-on has no idle watch, and a login service keeps it.
          ...(options.mode === "daemon"
            ? {
                idleExits: () => idle !== undefined && !hasLoginService(home.path, environment),
              }
            : {}),
          checks: (deep) =>
            instanceChecks({
              deep,
              ledger: home.ledger,
              registry,
              shellDir,
              warm: () => locateWarmSet(environment),
            }),
          shutdown: (reason) => void instance.stop(reason, 0),
        }),
      ],
    ),
  });

  const instance: Instance = {
    info,
    get socketPath() {
      return server.socketPath ?? home.socketPath;
    },
    processes: manager,
    reaped,
    stopped,
    stop(reason, exitCode = 0, diagnostic) {
      stopping ??= (async () => {
        log.info("instance.stopping", { reason, exitCode, ...(diagnostic ? { diagnostic } : {}) });
        idle?.stop();
        stopWatchingPublishes();
        stopPushingPublishes();
        await link.stop();
        live.stop();
        await cropper.stop();
        interaction.stop();
        // Before any child stops: on Windows the pipe's helper is a child, and it hands clients
        // the answers already sent (the `mostra/shutdown` reply among them) before it exits.
        await server.close();
        await dev.stopAll();
        await shares.close();
        await gateway.close();
        await pool.stopAll();
        await runner?.close();
        bus.close();
        stopRedactingEvents();
        try {
          await manager.stopAll();
        } catch (error) {
          log.error("instance.children_stop_failed", { error });
        }
        home.release();
        const outcome: InstanceStop = diagnostic
          ? { reason, exitCode, diagnostic }
          : { reason, exitCode };
        log.info("instance.stopped", { reason, exitCode });
        markStopped(outcome);
        return outcome;
      })();
      return stopping;
    },
  };

  try {
    await gateway.start();
    gatewayStarted = true;
    // On Windows the helper serves the owner-only pipe, as a child like any other (RT-10).
    const launchPipe: LaunchPipe = async (name) => {
      const child = await manager.spawn({
        kind: "control-pipe",
        ownerRef: home.path,
        command: helperPath(),
        args: ["pipe", name],
        channel: true,
      });
      if (!child.channel) throw new Error("The control pipe's helper has no channel.");
      return { channel: child.channel, exited: child.exited, stop: () => child.stop(2000) };
    };
    await server.listen(home.socketPath, options.checkIntervalMs, {
      launchPipe,
      onMoved: (path) => {
        faults.at("endpoint:moved");
        home.publish(options.mode, path);
        log.warn("home.endpoint_moved", { socket: path });
      },
    });
    // Deliveries pending from before a restart go out again (FAILURE_MODEL §4).
    interaction.start();
    // Crops a restart cut short are captured now (WP-20).
    cropper.kick();
    // Producers that `always` run, and those hosts subscribe to, start now (LL-04).
    live.start();
    // Every server this home is signed in to is dialled again (D165 item 2).
    link.start();
    // Tailnet and Funnel shares come back; what can't continue ends, with its reason (D158).
    void shares.recover().catch((error: unknown) => log.error("share.recover_failed", { error }));
    home.publish(options.mode, server.socketPath ?? home.socketPath);
    // A host-spawned instance marks its home as a host's (D140 item 4).
    if (options.mode === "host" && markHostConfigured(home.path, "mostra-runtime host"))
      log.info("home.host_configured", { client: "mostra-runtime host" });
  } catch (error) {
    // Undo what started before the home is released, so no listener or child outlives it.
    live.stop();
    await cropper.stop();
    interaction.stop();
    await server.close();
    await gateway.close();
    await pool.stopAll();
    await manager.stopAll();
    bus.close();
    stopRedactingEvents();
    throw error;
  }
  // A daemon exits after 30 idle minutes unless it was started always-on (D62, RT-08); a
  // host-spawned instance lives as long as its stdio.
  if (options.mode === "daemon" && !options.alwaysOn) {
    const testIdle = Number(environment["MOSTRA_TEST_IDLE_EXIT_MS"]);
    idle = watchIdle({
      ...(testIdle > 0 ? { idleMs: testIdle } : {}),
      busy: () => ({
        clients: server.connections,
        views: bus.activeViews(),
        deliveries: interaction.deliveries().reduce((sum, owner) => sum + owner.pending, 0),
        runs: actions.activity(),
        producers: live.activity(),
        subscriptions: interaction.subscriptionCount(),
        devSessions: dev.count(),
        // An active share keeps a daemon from its idle exit (D133, WP-13).
        shares: shares.count(),
        // A home with a login service is always-on, whoever started its daemon (D133).
        loginService: hasLoginService(home.path, environment) ? 1 : 0,
      }),
      onIdle: () => {
        log.info("instance.idle_exit", {});
        void instance.stop("idle", 0);
      },
    });
  }
  home.watch((diagnostic) => {
    log.error("instance.home_gone", { message: diagnostic.message });
    server.refuse(diagnostic);
    void instance.stop("home gone", 3, diagnostic);
  }, options.checkIntervalMs);
  if (options.mode === "host" && options.stdio) {
    server.serve("stdio", options.stdio.input, options.stdio.output, () => {
      void instance.stop("the host closed stdio", 0);
    });
  }
  log.info("instance.started", {
    mode: options.mode,
    pid: process.pid,
    socket: server.socketPath ?? home.socketPath,
    shell: gateway.shellOrigin(),
  });
  return instance;
}

/** The longest test clock offset accepted: ten years. */
const MAX_CLOCK_OFFSET_MS = 10 * 365 * 24 * 60 * 60 * 1000;

/**
 * `MOSTRA_TEST_CLOCK_OFFSET_MS`, the forward move of the gateway's clock that tests use to check
 * link lifetimes. Only a whole number of milliseconds from 0 to ten years counts: a negative one
 * would keep expiring links alive and a huge one would break every date. An offset in use is
 * logged, so a forgotten one is visible.
 */
function testClockOffset(value: string | undefined, log: Log): number {
  if (value === undefined || value === "") return 0;
  const offset = Number(value);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > MAX_CLOCK_OFFSET_MS) {
    log.warn("instance.test_clock_ignored", { value });
    return 0;
  }
  if (offset > 0) log.warn("instance.test_clock", { offsetMs: offset });
  return offset;
}

/**
 * The browser-protocol revisions the gateway serves: every one Mostra shipped, plus, in tests, a
 * newer test-only revision (`MOSTRA_TEST_BROWSER_REVISION_NEXT`), so a version frozen at today's
 * revision is proven against a gateway at the next one (VR-10, D111). A value that isn't a dated
 * revision newer than the newest is ignored and logged.
 */
function servedRevisions(next: string | undefined, log: Log): readonly string[] {
  const shipped: readonly string[] = BROWSER_PROTOCOL_REVISIONS;
  if (next === undefined || next === "") return shipped;
  const newest = shipped.at(-1) ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(next) || next <= newest) {
    log.warn("instance.test_revision_ignored", { next });
    return shipped;
  }
  log.warn("instance.test_revision", { next });
  return [...shipped, next];
}

/** How long a host's `secrets` port has to answer (FAILURE_MODEL §9). */
const PORT_TIMEOUT_MS = 30_000;

/** The directory of an artifact's source: the directory itself, or a single file's directory. */
function sourceDirectory(path: string): string | undefined {
  try {
    return statSync(path).isDirectory() ? path : dirname(path);
  } catch {
    return undefined;
  }
}
