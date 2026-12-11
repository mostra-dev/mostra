/**
 * The review layer inside tabs, and the selection's Comment button (MT-09, #250, #257), through the
 * real gateway, shell and verify runner in Chromium, Firefox and WebKit: a comment pinned inside a
 * tab that isn't the default keeps its tab, its crop shows that tab, another tab shows no pin for
 * it, and showing the comment brings its tab back; selected words offer a Comment button that
 * stays readable in every state, in both themes, and stays where it is until the one click that
 * opens the comment box.
 */
import { readFileSync } from "node:fs";
import { expect, type FrameLocator, type Locator, type Page, test } from "@playwright/test";
import { PNG } from "pngjs";
import { linkFor, openInShell, publishOwn, republish, viewerName } from "../support/client.ts";
import { Client, readRun } from "../support/mostra.ts";

const run = readRun();

interface Anchor {
  readonly selectors?: readonly { readonly type: string; readonly value?: string }[];
  readonly context?: { readonly kind: string; readonly label: string; readonly index?: number };
}

interface Comment {
  readonly anchor: Anchor;
  readonly crop: { readonly path: string; readonly state?: string };
}

async function exported(client: Client, artifactId: string): Promise<Comment[]> {
  const answer = await client.call<{ content: string }>("review/export", {
    artifact: { artifactId },
    format: "json",
  });
  return (JSON.parse(answer.content) as { comments: Comment[] }).comments;
}

/** How many of an image's pixels are close to a colour. */
function count(path: string, rgb: readonly [number, number, number]): number {
  const image = PNG.sync.read(readFileSync(path));
  let found = 0;
  for (let at = 0; at < image.data.length; at += 4) {
    const near =
      Math.abs((image.data[at] ?? 0) - rgb[0]) < 24 &&
      Math.abs((image.data[at + 1] ?? 0) - rgb[1]) < 24 &&
      Math.abs((image.data[at + 2] ?? 0) - rgb[2]) < 24;
    if (near) found += 1;
  }
  return found;
}

const MAGENTA = [200, 30, 150] as const;
const GREEN = [20, 160, 60] as const;
const ORANGE = [230, 140, 20] as const;

/** Chooses a tab in the page, as a person does. */
async function choose(frame: FrameLocator, name: string): Promise<void> {
  const tab = frame.getByRole("tab", { name });
  await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
}

/** The WCAG contrast ratio of the Comment button's label against its background, as drawn now. */
async function contrast(button: Locator): Promise<number> {
  return button.evaluate((element) => {
    const style = getComputedStyle(element);
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("no canvas");
    const rgb = (color: string): [number, number, number] => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = "#fff";
      context.fillRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
      return [r ?? 0, g ?? 0, b ?? 0];
    };
    const luminance = ([r, g, b]: [number, number, number]): number => {
      const linear = (c: number): number => {
        const s = c / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
    };
    const fore = luminance(rgb(style.color));
    const back = luminance(rgb(style.backgroundColor));
    return (Math.max(fore, back) + 0.05) / (Math.min(fore, back) + 0.05);
  });
}

/** Selects words of `paragraph` with the mouse, pausing half-way as a person does. */
async function selectWords(page: Page, paragraph: Locator): Promise<void> {
  const box = await paragraph.boundingBox();
  if (!box) throw new Error("no paragraph");
  const y = box.y + Math.min(12, box.height / 2);
  await page.mouse.move(box.x + 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.25, y, { steps: 4 });
  // A pause mid-drag: the words so far hold still longer than the page waits before it reports.
  await page.waitForTimeout(400);
  await page.mouse.move(box.x + box.width * 0.55, y, { steps: 6 });
  await page.mouse.up();
}

test.describe("comments inside tabs, and the selection's Comment button (MT-09, #250, #257)", () => {
  test("a comment in a tab keeps its tab, its crop and no pin elsewhere; the Comment button is readable and still until one click", async ({
    page,
  }, info) => {
    test.setTimeout(240_000);
    const client = await Client.connect(run.socket);
    try {
      const own = await publishOwn(client, run.home, info, { fixture: "review-tabs" });
      const url = await linkFor(client, own.artifactId, viewerName(info));
      await page.setViewportSize({ width: 1280, height: 900 });
      const frame = await openInShell(page, url);
      await expect(page.locator("html")).toHaveAttribute("data-shell", "ready");

      // #250: a comment on the third question of the tab "Round 1".
      await choose(frame, "Round 1");
      const question = frame.getByText("Round 1, question 3", { exact: true });
      await question.scrollIntoViewIfNeeded();
      await page.locator("[data-mostra-comment-button]").click();
      await expect(page.locator("[data-mostra-review-surface]")).toBeVisible();
      const box = await question.boundingBox();
      if (!box) throw new Error("no question");
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      const composer = page.locator("[data-mostra-review-new] textarea");
      await expect(composer).toBeVisible();
      await composer.fill("This one needs a date.");
      await page.locator("[data-mostra-review-new] [data-mostra-review-post]").click();
      const card = page.locator("[data-mostra-thread]", { hasText: "This one needs a date." });
      await expect(card).toBeVisible();
      await expect(card.locator("[data-mostra-thread-context]")).toHaveText(
        "In the tab \u201cRound 1\u201d",
      );

      // Its anchor keeps the tab, and no generated ID.
      const [comment] = await exported(client, own.artifactId);
      expect(comment?.anchor.context).toEqual({ kind: "tab", label: "Round 1", index: 1 });
      const css = comment?.anchor.selectors?.find((one) => one.type === "CssSelector")?.value;
      expect(css ?? "").not.toMatch(/base-ui|_r_|«|:r/);

      // Its crop shows Round 1's panel, rendered afresh with that tab open: never the default tab.
      await expect(page.locator('[data-mostra-crop="captured"]')).toHaveCount(1, {
        timeout: 90_000,
      });
      const path = (await exported(client, own.artifactId))[0]?.crop.path;
      if (!path) throw new Error("no crop");
      expect(count(path, MAGENTA), "the crop shows Round 1's panel").toBeGreaterThan(2000);
      expect(count(path, GREEN), "and none of the default tab's").toBe(0);

      // Another tab: its third question stands where this one stood, and gets no pin.
      await page
        .locator(
          "[data-mostra-review-panel] [data-mostra-review-close], [aria-label='Close comments']",
        )
        .first()
        .click();
      await choose(frame, "Round 2");
      await frame.getByTestId("r2-panel").scrollIntoViewIfNeeded();
      await expect(frame.getByTestId("r2-panel")).toBeVisible();
      await page.waitForTimeout(600);
      await expect(page.locator("[data-mostra-pin]")).toHaveCount(0);
      await frame.locator("html").evaluate(() => window.scrollBy(0, 200));
      await page.waitForTimeout(400);
      await expect(page.locator("[data-mostra-pin]")).toHaveCount(0);

      // Showing the comment brings its tab back, and its pin.
      await page.locator("[data-mostra-comment-button]").click();
      await page.locator("[data-mostra-thread] .mostra-pin-static").first().click();
      await expect(frame.getByRole("tab", { name: "Round 1" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(page.locator("[data-mostra-pin]")).toHaveCount(1);
      expect(count(path, ORANGE)).toBe(0);
      await page.keyboard.press("Escape");

      // #257, in both themes: words selected on the page offer a Comment button, readable at rest,
      // on hover and pressed, which stays where it first stood until the one click that opens the
      // comment box.
      for (const mode of ["light", "dark"] as const) {
        const toggle = page.locator("[data-mostra-appearance]").first();
        if ((await toggle.getAttribute("data-mostra-appearance")) !== mode) await toggle.click();
        await expect(toggle).toHaveAttribute("data-mostra-appearance", mode);
        const panel = page.locator("[aria-label='Close comments']");
        if (await panel.isVisible()) await panel.click();
        await choose(frame, "Found");
        // Every place the button stands, by its centre, from the moment it first shows: a press may
        // scale it about its centre, never move it.
        await page.evaluate(() => {
          const seen: string[] = [];
          (window as unknown as { seenPlaces: string[] }).seenPlaces = seen;
          // Until the press ends: what follows the click (the comment box opening) is another
          // matter. Its entrance (a fade up of 4 px) is left out.
          let pressed = false;
          addEventListener("pointerup", () => (pressed = true), { capture: true, once: true });
          const look = (): void => {
            if (pressed) return;
            const button = document.querySelector("[data-mostra-selection-comment]");
            if (button && button.getAnimations().length === 0) {
              const at = button.getBoundingClientRect();
              const place = `${Math.round(at.left + at.width / 2)},${Math.round(at.top + at.height / 2)}`;
              if (seen.at(-1) !== place) seen.push(place);
            }
            requestAnimationFrame(look);
          };
          requestAnimationFrame(look);
        });
        const note = frame.getByTestId("note");
        await note.scrollIntoViewIfNeeded();
        await selectWords(page, note);
        const offer = page.locator("[data-mostra-selection-comment]");
        await expect(offer).toBeVisible();
        await page.waitForTimeout(500);
        const rest = await contrast(offer);
        expect(rest, `${mode}: at rest`).toBeGreaterThanOrEqual(4.5);
        // The pointer travels to it, as a person's does, and rests on it.
        const at = await offer.boundingBox();
        if (!at) throw new Error("no offer");
        await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2, { steps: 12 });
        await page.waitForTimeout(500);
        expect(await contrast(offer), `${mode}: on hover`).toBeGreaterThanOrEqual(4.5);
        await page.mouse.down();
        await page.waitForTimeout(400);
        expect(await contrast(offer), `${mode}: pressed`).toBeGreaterThanOrEqual(4.5);
        await page.mouse.up();
        // The one click opened the comment box.
        const box257 = page.locator("[data-mostra-review-new] textarea");
        await expect(box257, `${mode}: the comment box`).toBeVisible();
        const places = await page.evaluate(
          () => (window as unknown as { seenPlaces: string[] }).seenPlaces,
        );
        expect(places, `${mode}: the button never moved`).toHaveLength(1);
        await page
          .locator("[data-mostra-review-new]")
          .getByRole("button", { name: "Cancel" })
          .click();
        await frame.locator("html").evaluate(() => document.getSelection()?.removeAllRanges());
        await expect(page.locator("[data-mostra-selection-comment]")).toHaveCount(0);
      }
    } finally {
      client.close();
    }
  });
});

/** Selects `words` in the frame's element `testId`, as a drag across them would. */
async function selectIn(frame: FrameLocator, testId: string, words: string): Promise<void> {
  await frame.getByTestId(testId).evaluate((element, wanted) => {
    const node = element.firstChild as Text;
    const at = node.data.indexOf(wanted);
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + wanted.length);
    const selection = document.getSelection() as Selection;
    selection.removeAllRanges();
    selection.addRange(range);
  }, words);
}

/** The box of `words` in the frame's element `testId`, in the shell page's coordinates. */
async function wordsBox(
  page: Page,
  frame: FrameLocator,
  testId: string,
  words: string,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const frameBox = await page.locator("iframe.mostra-frame").boundingBox();
  if (!frameBox) throw new Error("no frame");
  const inner = await frame.getByTestId(testId).evaluate((element, wanted) => {
    const node = element.firstChild as Text;
    const at = node.data.indexOf(wanted);
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + wanted.length);
    const box = range.getBoundingClientRect();
    return { x: box.left, y: box.top, width: box.width, height: box.height };
  }, words);
  return { ...inner, x: inner.x + frameBox.x, y: inner.y + frameBox.y };
}

/** Whether a pin stands at the words: its middle inside their box, a pin's size around it. */
async function pinAt(
  page: Page,
  box: { x: number; y: number; width: number; height: number },
): Promise<boolean> {
  const pin = await page.locator("[data-mostra-pin]").first().boundingBox();
  if (!pin) return false;
  const x = pin.x + pin.width / 2;
  const y = pin.y + pin.height / 2;
  return (
    x >= box.x - pin.width &&
    x <= box.x + box.width + pin.width &&
    y >= box.y - pin.height &&
    y <= box.y + box.height + pin.height
  );
}

test.describe("pins keep their place across versions (MT-12, D194 item 3)", () => {
  test("a comment in the second tab stays on its words when a tab is added before it and a component above it", async ({
    page,
  }, info) => {
    test.setTimeout(240_000);
    const client = await Client.connect(run.socket);
    try {
      const own = await publishOwn(client, run.home, info, { fixture: "review-stable" });
      const url = await linkFor(client, own.artifactId, viewerName(info));
      await page.setViewportSize({ width: 1280, height: 900 });
      let frame = await openInShell(page, url);
      await expect(page.locator("html")).toHaveAttribute("data-shell", "ready");
      const words = "the dates people can make";
      await choose(frame, "Round 1");
      await selectIn(frame, "asked", words);
      const offer = page.locator("[data-mostra-selection-comment]");
      await expect(offer).toBeVisible();
      await offer.click();
      const composer = page.locator("[data-mostra-review-new] textarea");
      await expect(composer).toBeVisible();
      await composer.fill("Which dates?");
      await page.locator("[data-mostra-review-new] [data-mostra-review-post]").click();
      await expect(page.locator("[data-mostra-thread]", { hasText: "Which dates?" })).toBeVisible();
      await frame.locator("html").evaluate(() => document.getSelection()?.removeAllRanges());
      await expect(page.locator("[data-mostra-pin]")).toHaveCount(1);
      await expect
        .poll(async () => pinAt(page, await wordsBox(page, frame, "asked", words)))
        .toBe(true);

      // The next version: a tab before "Round 1", and a component above the paragraph.
      await republish(client, own, (source) =>
        source.replace("const ADDED = false;", "const ADDED = true;"),
      );
      await page.reload();
      await expect(page.locator("html")).toHaveAttribute("data-shell", "ready", {
        timeout: 20_000,
      });
      frame = page.frameLocator("iframe.mostra-frame");
      await expect(frame.getByRole("tab", { name: "Preface" })).toBeVisible();
      await choose(frame, "Round 1");
      await expect(frame.getByText("New since the last version.")).toBeVisible();
      await expect(page.locator("[data-mostra-pin]")).toHaveCount(1);
      await expect
        .poll(async () => pinAt(page, await wordsBox(page, frame, "asked", words)))
        .toBe(true);
      // Its place was found: the card says nothing of a lost place.
      await page.locator("[data-mostra-comment-button]").click();
      await expect(page.locator("[data-mostra-thread]", { hasText: "Which dates?" })).toBeVisible();
      await expect(page.locator("[data-mostra-thread-lost]")).toHaveCount(0);
    } finally {
      client.close();
    }
  });
});
