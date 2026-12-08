/// <reference lib="dom" />
/**
 * The verify runner (ARCHITECTURE §1, ROUND-3 §9, D138): one warm headless Chromium that renders
 * capability links the supervisor's sandbox minted, each in a fresh browser context, and reports
 * what the page did. It decides what a page's behavior means for the verdict (D72): definite
 * failures are errors, observations warnings or hints, and faults that follow from verify's own
 * refusal of an action are attributed to it. The supervisor decides everything else.
 */
import { existsSync, rmSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import {
  type AnchorLayer,
  type CompareRequest,
  type CompareResult,
  type CropRenderRequest,
  type CropRenderResult,
  createDiagnostic,
  type Diagnostic,
  type ProbedField,
  type RenderRequest,
  type RenderResult,
  RpcError,
  VERIFY_PROBE,
} from "@mostra/protocol";
import pixelmatch from "pixelmatch";
import {
  type Browser,
  type BrowserContext,
  chromium,
  type Frame,
  type Page,
  type Request,
} from "playwright-core";
import { PNG } from "pngjs";
import { COLLISION, watchNetwork } from "./network.ts";
import { dedupe, judge, recorded, settle } from "./observe.ts";
import { recorder } from "./recorder.ts";
import { runSmoke } from "./smoke.ts";

const require = createRequire(import.meta.url);

/** How long the runner keeps its browser without work (ROUND-3 §9): 10 minutes. */
export const RUNNER_IDLE_MS: number = 10 * 60 * 1000;

/**
 * The longest one frame entry may take to report `mostra/ready` before the page is judged never
 * ready. The shell may enter the frame again when its load failed (D157 item 1), and each entry gets
 * this long again: one window for the whole wait ended before a recovery could finish (the second
 * GPT review of MT-02b).
 */
export const READY_WAIT_MS: number = 15_000;

/** What the shell's `<html>` says of the page: `data-shell` and `data-frame-reloads`. */
export interface ShellMarks {
  readonly shell?: string | undefined;
  readonly frameReloads?: string | undefined;
}

/** How a page's wait for readiness ended. */
export type Readiness = "ready" | "error" | "gave-up" | "never";

/**
 * Waits until the shell says the page is ready, or failed (`error`), or gave up loading its frame
 * again (`gave-up`), giving each frame entry `windowMs`. `next(seen, timeoutMs)` resolves the
 * shell's marks once they show an end or a count of entries other than `seen`, or `undefined` past
 * `timeoutMs`; `left()` is what remains of the render's time.
 */
export async function awaitReady(
  next: (seen: string, timeoutMs: number) => Promise<ShellMarks | undefined>,
  left: () => number,
  windowMs: number = READY_WAIT_MS,
): Promise<Readiness> {
  let seen = "";
  for (;;) {
    const marks = await next(seen, Math.max(1, Math.min(windowMs, left())));
    if (marks === undefined) return "never";
    if (marks.shell === "ready") return "ready";
    if (marks.shell === "error") return "error";
    if (marks.frameReloads === "gave-up") return "gave-up";
    // The shell entered the frame again: the new entry gets its own window.
    seen = marks.frameReloads ?? "";
    if (left() <= 0) return "never";
  }
}

/** {@link awaitReady}'s `next` over a page's shell. */
const shellMarks =
  (page: Page) =>
  async (seen: string, timeoutMs: number): Promise<ShellMarks | undefined> => {
    try {
      await page.waitForFunction(
        (before: string) => {
          const data = document.documentElement.dataset;
          return (
            data["shell"] === "ready" ||
            data["shell"] === "error" ||
            data["frameReloads"] === "gave-up" ||
            (data["frameReloads"] ?? "") !== before
          );
        },
        seen,
        { timeout: timeoutMs },
      );
    } catch {
      return undefined;
    }
    return page.evaluate(() => ({
      shell: document.documentElement.dataset["shell"],
      frameReloads: document.documentElement.dataset["frameReloads"],
    }));
  };
/**
 * The verify browser's own switches.
 *
 * - WebRTC sends UDP outside any proxy, so a page drawn behind the egress guard (MT-08) could
 *   still reach the machine's own network with it; WebRTC here uses only connections through the
 *   context's proxy, and none in a context without one. Verify draws and checks pages: none of
 *   its checks needs a peer connection.
 * - (MT-09, #106) On macOS a browser on an external disk is
 * behind the system's privacy control for removable volumes: its separate GPU process can't read
 * the browser's own files there (`icudtl.dat`), exits at its start, and after six tries Chromium
 * ends the browser ("GPU process isn't usable"), so no page renders. The GPU runs inside the
 * browser's own process instead, which reads them; it draws the same pixels with the same
 * renderer, from any disk. (`--disable-gpu-sandbox` alone was tried: it lets one page render, and
 * the browser still ends within a few.)
 */
const BROWSER_ARGS: readonly string[] = [
  "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
  ...(process.platform === "darwin" ? ["--in-process-gpu"] : []),
];

/**
 * How long after its deadline a render is abandoned: its browser context is closed, which ends a
 * page that blocks its own main thread without touching other runs' pages (Opus review finding 5).
 */
const RENDER_ABANDON_MS = 1_000;
/** The time the smoke test leaves before the run's deadline, for the regression stage after it. */
const SMOKE_RESERVE_MS = 5_000;
/**
 * The least time left before the deadline for a render met by a collision to be rendered again:
 * less, and the first render's answer stands.
 */
const AGAIN_RESERVE_MS = 5_000;

/** Options for {@link createRunner}. */
export interface RunnerOptions {
  /** Called when the runner has been idle for `idleMs`: the process exits then. */
  readonly onIdle?: () => void;
  /** How long without work counts as idle; {@link RUNNER_IDLE_MS} by default. */
  readonly idleMs?: number;
  /** For tests only: the browser goes away under the runner after each render. */
  readonly loseBrowser?: boolean;
  /** For tests only: a render fails in the runner itself while this file exists, which it removes. */
  readonly failOnceFile?: string;
  /**
   * For tests only: while this file exists, which the render removes, the render's first script or
   * stylesheet of the artifact's frame fails as a connection collision would (`COLLISION`).
   */
  readonly collideOnceFile?: string;
}

/** The runner of one process. */
export interface Runner {
  /** Renders one capability link in a fresh browser context and reports what the page did. */
  render(request: RenderRequest): Promise<RenderResult>;
  /** Compares two screenshots and writes the difference. */
  compare(request: CompareRequest): Promise<CompareResult>;
  /** Photographs the place a review anchor names, for a comment's crop (WP-20). */
  crop(request: CropRenderRequest): Promise<CropRenderResult>;
  /** Closes the browser. */
  close(): Promise<void>;
}

/** Whether a launch failed because the browser isn't installed. */
function browserMissing(error: unknown): boolean {
  return /Executable doesn't exist|browserType\.launch: .*(not found|ENOENT)/i.test(
    String((error as Error)?.message ?? error),
  );
}

/** Creates the runner; its browser starts on the first render. */
export function createRunner(options: RunnerOptions = {}): Runner {
  let browser: Promise<Browser> | undefined;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let busy = 0;
  let axeSource: string | undefined;

  const touch = (): void => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = undefined;
    if (busy > 0 || !options.onIdle) return;
    idleTimer = setTimeout(() => options.onIdle?.(), options.idleMs ?? RUNNER_IDLE_MS);
    idleTimer.unref?.();
  };

  /**
   * The runner's browser, launched on first use and launched again once it is gone. A browser
   * that died under the runner (its process killed, a crash, its files unreadable for a moment) is
   * disconnected; keeping its promise made every later render of this warm runner fail at once,
   * though nothing was wrong with the pages (found by claude.ai's connector, #106's sighting).
   */
  const launch = (): Promise<Browser> => {
    const held = browser;
    if (held) {
      return held.then((open) => {
        if (open.isConnected()) return open;
        if (browser === held) browser = undefined;
        return launch();
      });
    }
    // Every render asks for the browser here, so the check above catches one that died between
    // two renders, whatever killed it.
    const started: Promise<Browser> = chromium
      .launch({ headless: true, args: [...BROWSER_ARGS] })
      .catch((error: unknown) => {
        if (browser === started) browser = undefined;
        if (browserMissing(error)) {
          throw new RpcError(
            createDiagnostic("MOSTRA_ENV_BROWSER_MISSING", {
              message:
                "verify's browser, Playwright's Chromium headless shell, isn't installed for this runtime.",
            }),
          );
        }
        throw error;
      });
    browser = started;
    return started;
  };

  /**
   * For tests only (`MOSTRA_TEST_VERIFY_LOSE_BROWSER`): after each render the browser goes away
   * under the runner, as a crashed browser does, so the next render shows a fresh one is launched.
   */
  const loseBrowser = options.loseBrowser === true;

  const work = async <T>(task: () => Promise<T>): Promise<T> => {
    busy += 1;
    touch();
    try {
      return await task();
    } finally {
      busy -= 1;
      touch();
    }
  };

  return {
    render: (request) =>
      work(async () => {
        axeSource ??= await readFile(require.resolve("axe-core/axe.min.js"), "utf8");
        if (options.failOnceFile !== undefined && existsSync(options.failOnceFile)) {
          rmSync(options.failOnceFile, { force: true });
          // Quoting the link it was loading, as Playwright's own errors do: what the runner says
          // passes through the supervisor's redactor before anyone reads it.
          throw new Error(
            `the runner failed in itself (MOSTRA_TEST_VERIFY_FAIL_ONCE) at ${request.url}`,
          );
        }
        const open = await launch();
        try {
          const collide =
            options.collideOnceFile !== undefined && existsSync(options.collideOnceFile);
          if (collide) rmSync(options.collideOnceFile as string, { force: true });
          const first = await renderBounded(open, request, axeSource, collide);
          // A connection the browser couldn't make for a reason of its own (D157, #132) says
          // nothing of the artifact: the page is rendered once more, in a fresh context, and that
          // render answers. Its findings stand whatever they are, a second collision's included.
          if (
            first.collision === undefined ||
            first.result.timedOut ||
            request.deadline - Date.now() < AGAIN_RESERVE_MS
          )
            return first.result;
          const second = await renderBounded(open, request, axeSource, false);
          return { ...second.result, renderedAgain: first.collision };
        } finally {
          // Closed behind the holder's back, as a crash would: only the browser itself tells it.
          if (loseBrowser) await open.close().catch(() => undefined);
        }
      }),
    compare: (request) => work(() => compareImages(request)),
    crop: (request) =>
      work(async () => {
        const open = await launch();
        const created: { context?: BrowserContext } = {};
        const left = Math.max(1_000, request.deadline - Date.now());
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          return await Promise.race([
            capturePage(open, request, created),
            new Promise<never>((_, reject) => {
              timer = setTimeout(
                () =>
                  reject(
                    new RpcError(
                      createDiagnostic("MOSTRA_VERIFY_TIMEOUT", {
                        message: "The crop took longer than its time.",
                      }),
                    ),
                  ),
                left + RENDER_ABANDON_MS,
              );
            }),
          ]);
        } finally {
          if (timer) clearTimeout(timer);
          await created.context?.close().catch(() => undefined);
        }
      }),
    async close() {
      if (idleTimer) clearTimeout(idleTimer);
      const open = browser;
      browser = undefined;
      if (open) await (await open.catch(() => undefined))?.close();
    },
  };
}

/** How much of the page around the anchor a crop shows, in CSS pixels. */
const CROP_MARGIN = 24;

/**
 * A context's proxy for a page built `browser`-only (MT-08): every request of the context, its
 * workers' included, through the runtime's egress guard, loopback too (Chromium otherwise sends
 * loopback straight: `<-loopback>` takes it out of the bypass list).
 */
function egressOf(proxy: string | undefined): { proxy?: { server: string; bypass: string } } {
  return proxy === undefined ? {} : { proxy: { server: proxy, bypass: "<-loopback>" } };
}
/** The smallest and largest crop. */
const CROP_MIN = { width: 240, height: 140 };
const CROP_MAX = { width: 1280, height: 900 };

/**
 * Renders a capability link like `render` and photographs the place an anchor names: the page's
 * own resolution of the anchor where its client runtime offers one (`__mostraVerify.anchor`,
 * scrolled into view), else the anchor's box, scrolled to. The crop keeps a margin around the place
 * and outlines it, so the person reading it later sees exactly what was pointed at.
 */
async function capturePage(
  browser: Browser,
  request: CropRenderRequest,
  created: { context?: BrowserContext },
): Promise<CropRenderResult> {
  const context = await browser.newContext({
    viewport: { width: request.viewport.width, height: request.viewport.height },
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
    // Light or dark as the viewer saw it: the shell follows the device's setting, and tells the
    // page (D181 item 9).
    colorScheme: request.anchor.appearance ?? "light",
    ...egressOf(request.proxy),
  });
  created.context = context;
  try {
    await context.clock.setFixedTime(request.clockMs);
    const page = await context.newPage();
    context.on("page", (other) => {
      if (other !== page) void other.close().catch(() => undefined);
    });
    const left = (): number => request.deadline - Date.now();
    const network = watchNetwork(page, () => artifactFrame(page), "crop");
    await page.goto(request.url, { waitUntil: "commit", timeout: Math.max(1000, left()) });
    const readiness = await awaitReady(shellMarks(page), left).catch(() => "never" as const);
    const frame = artifactFrame(page);
    if (readiness !== "ready" || !frame) {
      throw new RpcError(
        createDiagnostic("MOSTRA_RUNTIME_NOT_READY", {
          message: "The page didn't get ready for its crop.",
        }),
      );
    }
    await frame.evaluate(() => document.fonts.ready.then(() => true)).catch(() => false);
    // As verify does: the page's requests answered and its DOM quiet, so a crop shows the data the
    // page loads, not its loading state (WP-20's review, finding 2).
    await settle(frame, network, request.deadline);
    // Where the anchor is in the frame's viewport, after it is scrolled into view.
    const placed = (await frame
      .evaluate(
        async ({ probeName, anchor }) => {
          const probe = (
            globalThis as unknown as Record<string, { anchor?: (a: unknown) => Promise<unknown> }>
          )[probeName];
          return probe?.anchor ? probe.anchor(anchor) : undefined;
        },
        { probeName: VERIFY_PROBE, anchor: request.anchor as unknown as Record<string, unknown> },
      )
      .catch(() => undefined)) as
      | {
          rect?: { x: number; y: number; width: number; height: number };
          layer?: AnchorLayer;
          highlighted?: boolean;
        }
      | undefined;
    let rect = placed?.rect;
    let layer: AnchorLayer = placed?.layer ?? "rect";
    // An older page, whose client runtime has no probe to ask: the anchor's box, in document
    // coordinates, scrolled to. A page that answered without a place has none: its crop says so
    // rather than showing another place (MT-09, #250).
    if (!rect && placed === undefined && request.anchor.rect) {
      const box = request.anchor.rect;
      const scrolled = await frame.evaluate(
        ({ y, height }) => {
          window.scrollTo({
            top: Math.max(0, y + height / 2 - window.innerHeight / 2),
            behavior: "instant",
          });
          return { x: window.scrollX, y: window.scrollY };
        },
        { y: box.y, height: box.height },
      );
      rect = { x: box.x - scrolled.x, y: box.y - scrolled.y, width: box.width, height: box.height };
      layer = "rect";
    }
    if (!rect) {
      throw new RpcError(
        createDiagnostic("MOSTRA_REVIEW_ANCHOR_LOST", {
          message: "No layer of the anchor found its place.",
        }),
      );
    }
    await page.waitForTimeout(100);
    const view = request.viewport;
    const width = Math.min(
      Math.max(rect.width + CROP_MARGIN * 2, CROP_MIN.width),
      CROP_MAX.width,
      view.width,
    );
    const height = Math.min(
      Math.max(rect.height + CROP_MARGIN * 2, CROP_MIN.height),
      CROP_MAX.height,
      view.height,
    );
    const clip = {
      x: Math.min(Math.max(0, rect.x + rect.width / 2 - width / 2), view.width - width),
      y: Math.min(Math.max(0, rect.y + rect.height / 2 - height / 2), view.height - height),
      width,
      height,
    };
    const shot = await page.screenshot({ clip, animations: "disabled", caret: "hide" });
    const image = PNG.sync.read(shot);
    // Selected words carry the page's own highlight, as the viewer saw their selection: a box
    // would cover whole lines the words only begin or end in (Mirza's review of WP-20).
    if (placed?.highlighted !== true) {
      outline(image, {
        x: Math.round(rect.x - clip.x),
        y: Math.round(rect.y - clip.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      });
    }
    const png = PNG.sync.write(image);
    await writeFile(request.out, png);
    return { path: request.out, width: image.width, height: image.height, layer };
  } finally {
    await context.close().catch(() => undefined);
  }
}

/** Draws a 2-pixel outline in the brand's blue around a box, inside the image. */
function outline(image: PNG, box: { x: number; y: number; width: number; height: number }): void {
  const set = (x: number, y: number): void => {
    if (x < 0 || y < 0 || x >= image.width || y >= image.height) return;
    const at = (y * image.width + x) * 4;
    image.data[at] = 0x23;
    image.data[at + 1] = 0x40;
    image.data[at + 2] = 0xc8;
    image.data[at + 3] = 0xff;
  };
  const left = box.x - 2;
  const top = box.y - 2;
  const right = box.x + box.width + 1;
  const bottom = box.y + box.height + 1;
  for (let t = 0; t < 2; t += 1) {
    for (let x = left; x <= right; x += 1) {
      set(x, top + t);
      set(x, bottom - t);
    }
    for (let y = top; y <= bottom; y += 1) {
      set(left + t, y);
      set(right - t, y);
    }
  }
}

/** The artifact's frame: the shell's only child frame. */
function artifactFrame(page: Page): Frame | undefined {
  return page.frames().find((frame) => frame.parentFrame() === page.mainFrame());
}

/**
 * For tests only (`MOSTRA_TEST_VERIFY_COLLIDE_ONCE`): the first script or stylesheet the artifact's
 * frame loads fails, and the network watch takes it for a collision, which Playwright can't make
 * (its aborts have no `ERR_NO_BUFFER_SPACE`).
 */
async function collideOnce(page: Page, standIns: Set<Request>): Promise<void> {
  let done = false;
  await page.route("**/*", async (route) => {
    const request = route.request();
    let artifact = false;
    try {
      artifact = request.frame().parentFrame() === page.mainFrame();
    } catch {
      artifact = false; // A service worker's request has no frame.
    }
    const asset = request.resourceType() === "script" || request.resourceType() === "stylesheet";
    if (done || !artifact || !asset || new URL(request.url()).pathname.startsWith("/_mostra/")) {
      await route.fallback();
      return;
    }
    done = true;
    standIns.add(request);
    await route.abort("addressunreachable");
  });
}

/** What the frame shows: whether any element has a visible box of nonzero area (D138 item 3). */
function showsSomething(): boolean {
  // Visible through its ancestors too: `checkVisibility` with these options is false when the
  // element has no box (an ancestor is `display: none`), is `visibility: hidden`, or it or any
  // ancestor has opacity 0 (CSSOM View; GPT review finding 5: a wrapper at opacity 0 hides
  // children whose own opacity is 1).
  const visible = (element: Element): boolean => {
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    return element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  for (const element of document.querySelectorAll("img, svg, canvas, video")) {
    if (visible(element)) return true;
  }
  if (!document.body) return false;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.textContent?.trim() || !node.parentElement || !visible(node.parentElement)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rect = range.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return true;
  }
  return false;
}

/** Whether a PNG is one uniform color. */
export function uniform(png: Buffer): boolean {
  const image = PNG.sync.read(png);
  const { data } = image;
  for (let offset = 4; offset < data.length; offset += 4) {
    if (
      data[offset] !== data[0] ||
      data[offset + 1] !== data[1] ||
      data[offset + 2] !== data[2] ||
      data[offset + 3] !== data[3]
    )
      return false;
  }
  return true;
}

/**
 * Waits for `work`, and gives up on it `graceMs` past `deadline`: `abandon()` is called (for a
 * render, closing its context, which ends a page whose code blocks its main thread) and `late` is
 * the answer, also when `work` then fails because of the abandon. A failure before that is
 * `work`'s own and is thrown (Opus review finding 5).
 */
export async function bounded<T>(
  work: Promise<T>,
  options: {
    readonly deadline: number;
    readonly late: T;
    readonly abandon: () => Promise<unknown> | undefined;
    readonly graceMs?: number;
  },
): Promise<T> {
  let abandoning = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const abandoned = new Promise<T>((done) => {
    timer = setTimeout(
      () => {
        abandoning = true;
        const closing = Promise.resolve(options.abandon()).catch(() => undefined);
        void Promise.race([closing, new Promise((wait) => setTimeout(wait, 2000))]).then(() =>
          done(options.late),
        );
      },
      Math.max(0, options.deadline - Date.now()) + (options.graceMs ?? RENDER_ABANDON_MS),
    );
  });
  const guarded = work.catch((error: unknown) => {
    if (abandoning) return options.late;
    throw error;
  });
  try {
    return await Promise.race([guarded, abandoned]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Renders one capability link, and abandons it when it is still running past its deadline: its
 * context is closed (the page's renderer with it), and the render reports it ran out of time.
 */
async function renderBounded(
  browser: Browser,
  request: RenderRequest,
  axeSource: string,
  collide: boolean,
): Promise<{ result: RenderResult; collision?: string }> {
  const created: { context?: BrowserContext; collision?: () => string | undefined } = {};
  const result = await bounded(renderPage(browser, request, axeSource, created, collide), {
    deadline: request.deadline,
    late: { ready: false, findings: [], timedOut: true, timingsMs: {} },
    abandon: () => created.context?.close(),
  });
  const collision = created.collision?.();
  return collision === undefined ? { result } : { result, collision };
}

/** Renders one capability link and reports what the page did. */
async function renderPage(
  browser: Browser,
  request: RenderRequest,
  axeSource: string,
  created: { context?: BrowserContext; collision?: () => string | undefined },
  collide: boolean,
): Promise<RenderResult> {
  const started = Date.now();
  const timings: Record<string, number> = {};
  const findings: Diagnostic[] = [];
  const viewport = request.viewport.name;
  const location = { viewport };
  let timedOut = false;
  const left = (): number => request.deadline - Date.now();
  const context: BrowserContext = await browser.newContext({
    viewport: { width: request.viewport.width, height: request.viewport.height },
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
    ...egressOf(request.proxy),
  });
  created.context = context;
  try {
    // The same instant for every render of a run (D138 item 4): `Date` is fixed, timers run.
    await context.clock.setFixedTime(request.clockMs);
    await context.addInitScript(recorder);
    const page = await context.newPage();
    // A popup (window.open, target=_blank) is closed at once: verify follows no link out.
    context.on("page", (other) => {
      if (other !== page) void other.close().catch(() => undefined);
    });
    const standIns = new Set<Request>();
    if (collide) await collideOnce(page, standIns);
    const network = watchNetwork(page, () => artifactFrame(page), viewport, standIns);
    // The shell page's own load can meet a collision as well (#132): Playwright then throws.
    let loaded: string | undefined;
    created.collision = () => network.collision() ?? loaded;

    try {
      await page.goto(request.url, { waitUntil: "commit", timeout: Math.max(1000, left()) });
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      if (!text.includes(COLLISION)) throw error;
      loaded = `document GET /a/… failed (${COLLISION})`;
      findings.push(
        createDiagnostic("MOSTRA_RUNTIME_NOT_READY", {
          message: `The browser couldn't connect to the page (${COLLISION}).`,
          location,
        }),
      );
      return { ready: false, findings, timedOut: false, timingsMs: timings };
    }
    const readiness = await awaitReady(shellMarks(page), left).catch(() => "never" as const);
    const ready = readiness === "ready";
    if (readiness === "never") timedOut = left() <= 0;
    timings["ready"] = Date.now() - started;
    const frame = artifactFrame(page);
    if (!ready || !frame) {
      const shellError = await page
        .evaluate(() => document.documentElement.dataset["shellError"] ?? "")
        .catch(() => "");
      findings.push(
        createDiagnostic("MOSTRA_RUNTIME_NOT_READY", {
          message: `The page didn't report it was ready${shellError ? ` (the shell reported ${shellError})` : ""}.`,
          location,
        }),
      );
      if (frame)
        findings.push(
          ...judge(await recorded(frame), { kind: "load" }, network.skippedSince(0), viewport),
        );
      findings.push(...network.findings());
      return { ready: false, findings: dedupe(findings), timedOut, timingsMs: timings };
    }

    await frame.evaluate(() => document.fonts.ready.then(() => true)).catch(() => false);
    await settle(frame, network, request.deadline);
    timings["settled"] = Date.now() - started;

    let screenshot: RenderResult["screenshot"];
    let shot: Buffer | undefined;
    if (request.collect.screenshot) {
      const path = join(request.outDir, `${request.name}.png`);
      shot = await page.screenshot({ path, animations: "disabled", caret: "hide" });
      screenshot = { path, width: request.viewport.width, height: request.viewport.height };
      timings["screenshot"] = Date.now() - started;
    }
    // Blank only when nothing has a visible box and the picture is one color (D138 item 3).
    const shows = await frame.evaluate(showsSomething).catch(() => true);
    if (!shows && shot && uniform(shot)) {
      findings.push(
        createDiagnostic("MOSTRA_RUNTIME_BLANK", {
          message:
            "The page reported ready but shows nothing: no visible text, image, SVG, canvas or video, and its screenshot is one color.",
          location,
        }),
      );
    }

    let aria: RenderResult["aria"];
    if (request.collect.aria) {
      const text = await frame
        .locator("body")
        .ariaSnapshot({ timeout: Math.max(1000, Math.min(10_000, left())) })
        .catch(() => {
          if (left() <= 0) timedOut = true;
          return "";
        });
      // The supervisor writes it, through the instance's redactor (Opus review finding 8).
      const path = join(request.outDir, `${request.name}.aria.yml`);
      aria = { path, text };
      timings["aria"] = Date.now() - started;
    }

    let fields: readonly ProbedField[] | undefined;
    if (request.collect.fields) {
      fields = await frame
        .evaluate(
          (name) =>
            ((globalThis as unknown as Record<string, { fields?: () => unknown } | undefined>)[
              name
            ]?.fields?.() ?? []) as ProbedField[],
          VERIFY_PROBE,
        )
        .catch(() => []);
    }

    if (request.collect.axe && left() <= 0) timedOut = true;
    if (request.collect.axe && left() > 0) {
      findings.push(...(await runAxe(frame, axeSource, viewport)));
      timings["axe"] = Date.now() - started;
    }

    // Faults while loading, judged before the smoke test adds its own.
    const loadEntries = await recorded(frame);
    findings.push(...judge(loadEntries, { kind: "load" }, network.skippedSince(0), viewport));

    let smoke: RenderResult["smoke"];
    if (request.collect.smoke && left() > 0) {
      const outcome = await runSmoke({
        page,
        frame,
        network,
        viewport,
        from: loadEntries.length,
        maxInteractions: request.collect.smoke.maxInteractions,
        // The smoke test stops between interactions at its budget, which leaves the regression
        // stage its time: stopping there is the budget's hint, never a timeout (Opus review
        // finding 6).
        deadline: Math.min(
          request.deadline - SMOKE_RESERVE_MS,
          Date.now() + request.collect.smoke.maxMs,
        ),
      });
      findings.push(...outcome.findings);
      smoke = {
        interactions: outcome.interactions,
        stateChanges: outcome.stateChanges,
        skipped: network.skippedSince(0),
        budget: outcome.budget,
        settleTimeouts: outcome.settleTimeouts,
      };
      timings["smoke"] = Date.now() - started;
    }
    findings.push(...network.findings());
    return {
      ready: true,
      findings: dedupe(findings),
      ...(screenshot ? { screenshot } : {}),
      ...(aria ? { aria } : {}),
      ...(fields ? { fields } : {}),
      ...(smoke ? { smoke } : {}),
      timedOut,
      timingsMs: timings,
    };
  } finally {
    await context.close().catch(() => undefined);
  }
}

interface AxeResult {
  readonly violations: readonly {
    readonly id: string;
    readonly impact?: string | null;
    readonly help: string;
    readonly nodes: readonly { readonly target: readonly unknown[] }[];
  }[];
}

/**
 * axe-core's violations in the frame (axe's `incomplete` results aren't reported): critical and
 * serious are warnings, moderate and minor hints (D138 item 3). Injected unmodified.
 */
async function runAxe(frame: Frame, source: string, viewport: string): Promise<Diagnostic[]> {
  try {
    await frame.evaluate(source);
    const result = (await frame.evaluate(() =>
      (
        globalThis as unknown as {
          axe: { run(context: unknown, options: unknown): Promise<unknown> };
        }
      ).axe.run(document, { resultTypes: ["violations"] }),
    )) as AxeResult;
    return result.violations.map((violation) => {
      const targets = violation.nodes.slice(0, 3).map((node) => node.target.map(String).join(" "));
      const serious = violation.impact === "critical" || violation.impact === "serious";
      return createDiagnostic(serious ? "MOSTRA_A11Y_SERIOUS" : "MOSTRA_A11Y_MINOR", {
        message: `axe ${violation.id} (${violation.impact ?? "unrated"}): ${violation.help}. Found at ${targets.join(", ")}${violation.nodes.length > 3 ? " and more" : ""}.`,
        location: { viewport, ...(targets[0] ? { selector: targets[0] } : {}) },
        count: Math.max(1, violation.nodes.length),
      });
    });
  } catch {
    return [];
  }
}

/** Compares two screenshots with pixelmatch's perceptual threshold and writes the difference. */
export async function compareImages(request: CompareRequest): Promise<CompareResult> {
  const a = PNG.sync.read(await readFile(request.a));
  const b = PNG.sync.read(await readFile(request.b));
  if (a.width !== b.width || a.height !== b.height) return { ratio: 1, sizeChanged: true };
  const diff = new PNG({ width: a.width, height: a.height });
  const changed = pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold: 0.1 });
  await writeFile(request.diff, PNG.sync.write(diff));
  return { ratio: changed / (a.width * a.height), sizeChanged: false };
}
