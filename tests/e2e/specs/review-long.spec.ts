/**
 * The review layer's cost at rest on a long page (MT-12, #392, D194 item 1), through the real
 * gateway, shell and daemon in Chromium, whose DevTools protocol measures the renderer: a report of
 * about 300,000 characters with comments on words in 20 of its paragraphs idles like a page
 * without them, before and after it is published again with 8 of those passages changed so their
 * words are nowhere on the page. On 1.0.0 the second kept the renderer near 100% busy for good.
 *
 * It measures what a person meets: how busy the renderer is over 10 s at rest, how long a script
 * call into the page takes, and how soon the selection's Comment button appears after the pointer
 * comes up with the CPU slowed four times. Everywhere it holds the page to running no script, layout
 * or style at rest (under 0.1 s in 10 s, whatever the machine's load: 1.0.1's code spent nearly all
 * of them); on Linux, where CI's machines are steady, also to a generous bound on CPU (its renderer
 * under 5% of a CPU). The numbers go into the test's annotations and `numbers.json` in its output.
 */
import { writeFileSync } from "node:fs";
import { type CDPSession, expect, type FrameLocator, type Page, test } from "@playwright/test";
import {
  linkFor,
  openInShell,
  publishOwn,
  republish,
  shellReady,
  viewerName,
} from "../support/client.ts";
import { Client, readRun } from "../support/mostra.ts";

const run = readRun();

/** The paragraphs commented on: 8 whose words change, then 12 whose words stay. */
const CHANGED = [45, 225, 405, 585, 765, 945, 1125, 1305];
const KEPT = [135, 315, 495, 675, 855, 1035, 1215, 1395, 1485, 1575, 1665, 1755];

/** How much CPU the renderer may use at rest: generous, so a loaded runner never fails it. */
const BUSY_BOUND = 0.05;

/** The seconds of script, layout and style the page may spend in 10 s at rest: next to none. */
const WORK_BOUND = 0.1;

/** Selects the third to seventh words of a paragraph, as a person drags across them. */
async function selectPassage(frame: FrameLocator, index: number): Promise<string> {
  return frame.locator(`[data-paragraph="${index}"]`).evaluate((paragraph) => {
    paragraph.scrollIntoView({ block: "center" });
    const node = paragraph.firstChild as Text;
    const words = node.data.split(" ");
    const start = words.slice(0, 2).join(" ").length + 1;
    const end = words.slice(0, 7).join(" ").length;
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    const selection = document.getSelection() as Selection;
    selection.removeAllRanges();
    selection.addRange(range);
    return node.data.slice(start, end);
  });
}

/** Comments on a paragraph's passage through the selection's Comment button. */
async function commentOn(page: Page, frame: FrameLocator, index: number): Promise<void> {
  const words = await selectPassage(frame, index);
  const offer = page.locator("[data-mostra-selection-comment]");
  await expect(offer).toBeVisible();
  await offer.click();
  const composer = page.locator("[data-mostra-review-new] textarea");
  await expect(composer).toBeVisible();
  const text = `About "${words}" (paragraph ${index + 1}).`;
  await composer.fill(text);
  await page.locator("[data-mostra-review-new] [data-mostra-review-post]").click();
  await expect(page.locator("[data-mostra-thread]", { hasText: text })).toBeVisible();
  await frame.locator("html").evaluate(() => document.getSelection()?.removeAllRanges());
}

/** The page's own metrics (its renderer, the frame's included: they share one main thread). */
async function metrics(page: CDPSession): Promise<Record<string, number>> {
  const { metrics: list } = await page.send("Performance.getMetrics");
  return Object.fromEntries(list.map((metric) => [metric.name, metric.value]));
}

/**
 * The page at rest over `ms`: its renderer process's CPU over the wall time (`ProcessTime`, as an
 * activity monitor counts it), its main thread's busy share (`TaskDuration`, wall clock, which a
 * loaded machine stretches), and the seconds it spent running script, laying out and styling,
 * which nothing at rest should cost whatever the machine's load.
 */
async function atRest(
  page: Page,
  session: CDPSession,
  ms: number,
): Promise<{ cpu: number; busy: number; work: number }> {
  const before = await metrics(session);
  const started = Date.now();
  await page.waitForTimeout(ms);
  const wall = (Date.now() - started) / 1000;
  const after = await metrics(session);
  const delta = (name: string): number => (after[name] ?? 0) - (before[name] ?? 0);
  return {
    cpu: delta("ProcessTime") / wall,
    busy: delta("TaskDuration") / wall,
    work: delta("ScriptDuration") + delta("LayoutDuration") + delta("RecalcStyleDuration"),
  };
}

/** How long a trivial script call into the page's frame takes, in milliseconds. */
async function scriptCall(frame: FrameLocator): Promise<number> {
  const started = Date.now();
  await frame.locator("html").evaluate(() => document.querySelectorAll("p").length);
  return Date.now() - started;
}

/**
 * How soon the Comment button appears after the pointer comes up at the end of a selection, in
 * milliseconds, timed in the browser: the page notes when the pointer comes up, the shell when
 * the button is added.
 */
async function buttonDelay(page: Page, frame: FrameLocator, index: number): Promise<number> {
  await page.evaluate(() => {
    const marks = window as unknown as { shownAt?: number };
    delete marks.shownAt;
    const observer = new MutationObserver(() => {
      if (document.querySelector("[data-mostra-selection-comment]")) {
        marks.shownAt = Date.now();
        observer.disconnect();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  const paragraph = frame.locator(`[data-paragraph="${index}"]`);
  await paragraph.evaluate((element) => {
    element.scrollIntoView({ block: "center" });
    const marks = window as unknown as { upAt?: number };
    delete marks.upAt;
    addEventListener("pointerup", () => (marks.upAt = Date.now()), { capture: true, once: true });
  });
  const box = await paragraph.boundingBox();
  if (!box) throw new Error("no paragraph");
  const y = box.y + Math.min(10, box.height / 2);
  await page.mouse.move(box.x + 4, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, y, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator("[data-mostra-selection-comment]")).toBeVisible();
  const shown = await page.evaluate(() => (window as unknown as { shownAt?: number }).shownAt);
  const up = await paragraph.evaluate(() => (window as unknown as { upAt?: number }).upAt);
  if (shown === undefined || up === undefined) throw new Error("no marks");
  await frame.locator("html").evaluate(() => document.getSelection()?.removeAllRanges());
  await expect(page.locator("[data-mostra-selection-comment]")).toHaveCount(0);
  return shown - up;
}

test.describe("comments cost nothing at rest on a long page (MT-12, #392, D194 item 1)", () => {
  test("a long page with 20 comments idles, their words found or not, and offers a comment at once", async ({
    page,
    browserName,
  }, info) => {
    test.skip(browserName !== "chromium", "the renderer is measured through Chromium's DevTools");
    test.setTimeout(600_000);
    const client = await Client.connect(run.socket);
    try {
      const own = await publishOwn(client, run.home, info, { fixture: "review-long" });
      const url = await linkFor(client, own.artifactId, viewerName(info));
      await page.setViewportSize({ width: 1280, height: 900 });
      let frame = await openInShell(page, url);
      await expect(page.locator("html")).toHaveAttribute("data-shell", "ready");
      for (const index of [...CHANGED, ...KEPT]) await commentOn(page, frame, index);
      await expect(page.locator("[data-mostra-thread]")).toHaveCount(20);
      // At rest means after the crops: each is a thread the shell shows again when it lands.
      await expect(page.locator('[data-mostra-crop="captured"]')).toHaveCount(20, {
        timeout: 300_000,
      });
      // At rest as a person reading the page is: the comments panel closed, nothing focused (a
      // caret blinking in the composer is the shell's own drawing, not the page's).
      await page.keyboard.press("Escape");
      const close = page.locator("[aria-label='Close comments']");
      if (await close.isVisible()) await close.click();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      // What the last comments set going settles first: their pictures fetched and drawn, the
      // thread list read again, the collector after 20 posts.
      await page.waitForTimeout(10_000);
      const session = await page.context().newCDPSession(page);
      await session.send("Performance.enable");
      const numbers: Record<string, number> = {};
      const note = (name: string, value: number): void => {
        numbers[name] = value;
        console.log(`${name}: ${value}`);
        writeFileSync(info.outputPath("numbers.json"), `${JSON.stringify(numbers, null, 2)}\n`);
      };
      const found = await atRest(page, session, 10_000);
      note("renderer CPU at rest, words on the page", found.cpu);
      note("main thread busy at rest, words on the page", found.busy);
      note("script, layout and style at rest, words on the page (s in 10 s)", found.work);
      note("script call, words on the page (ms)", await scriptCall(frame));

      // The same page published again, 8 of the commented passages changed.
      await republish(client, own, (source) =>
        source.replace("const EDITED = false;", "const EDITED = true;"),
      );
      const reloaded = Date.now();
      await page.reload();
      // On 1.0.0 the page's own work delayed even the shell's readiness.
      await shellReady(page, 180_000);
      note("shell ready after the reload, 8 passages changed (ms)", Date.now() - reloaded);
      frame = page.frameLocator("iframe.mostra-frame");
      await expect(frame.locator('[data-paragraph="1799"]')).toBeAttached();
      await expect(page.locator("[data-mostra-comment-button]")).toHaveAttribute(
        "title",
        /20 open comments/,
      );
      // At rest, as before the page was published again: it has placed what it can, and what a
      // reload sets going (the panel's pictures, fonts, the page laid out on a slow machine) has
      // settled. CI's macOS runner was still laying the long page out 2 s after the reload.
      await page.waitForTimeout(10_000);
      const after = await page.context().newCDPSession(page);
      await after.send("Performance.enable");
      const changed = await atRest(page, after, 10_000);
      note("renderer CPU at rest, 8 passages changed", changed.cpu);
      note("main thread busy at rest, 8 passages changed", changed.busy);
      note("script, layout and style at rest, 8 passages changed (s in 10 s)", changed.work);
      note("script call, 8 passages changed (ms)", await scriptCall(frame));

      // The 8 changed passages' threads say their place wasn't found, the other 12 don't, and
      // none offers to show a place that isn't there (D194 item 2).
      await page.locator("[data-mostra-comment-button]").click();
      await expect(page.locator("[data-mostra-thread]")).toHaveCount(20);
      await expect(page.locator("[data-mostra-thread-lost]")).toHaveCount(CHANGED.length);
      await expect(page.locator("[data-mostra-thread-lost]").first()).toHaveText(
        "Its place wasn't found on this version of the page; the picture shows where it was.",
      );
      await expect(page.locator("[data-mostra-pin-lost]")).toHaveCount(CHANGED.length);
      for (const index of CHANGED) {
        await expect(
          page.locator("[data-mostra-thread]", { hasText: `(paragraph ${index + 1})` }),
        ).toContainText("Its place wasn't found");
      }
      await page.keyboard.press("Escape");
      if (await close.isVisible()) await close.click();

      // The selection's Comment button, the CPU slowed four times.
      await after.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      const delays: number[] = [];
      for (const index of [10, 610, 1210]) delays.push(await buttonDelay(page, frame, index));
      console.log(`Comment button delays, CPU ×4 (ms): ${delays.join(", ")}`);
      await after.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      note(
        "Comment button after the pointer comes up, CPU ×4 (ms, worst of 3)",
        Math.max(...delays),
      );

      for (const [name, value] of Object.entries(numbers)) {
        info.annotations.push({
          type: "measure",
          description: `${name}: ${name.includes("at rest") && !name.includes("(s") ? `${(value * 100).toFixed(1)}%` : value}`,
        });
      }
      expect(found.work).toBeLessThan(WORK_BOUND);
      expect(changed.work).toBeLessThan(WORK_BOUND);
      // CI's Linux machines are steady enough for a bound on CPU; elsewhere it is recorded.
      if (process.platform === "linux" || process.env["MOSTRA_E2E_MEASURE"] === "1") {
        expect(found.cpu).toBeLessThan(BUSY_BOUND);
        expect(changed.cpu).toBeLessThan(BUSY_BOUND);
      }
    } finally {
      client.close();
    }
  });
});
