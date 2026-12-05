/// <reference lib="dom" />
/**
 * The client runtime and the shell's trusted controls in Chromium, Firefox and WebKit through
 * the real gateway (WP-07): fields save and survive a closed tab (IN-02), tabs and devices
 * converge or conflict (IN-03), offline edits replay (IN-04), and the trusted Submit records the
 * shell channel with its delivery states (IN-13, SH-02).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect, firefox, test, webkit } from "@playwright/test";
import {
  gotoShell,
  linkFor,
  openInShell,
  publishOwn,
  reopenInShell,
  republish,
  results,
  saved,
  shellReady,
  viewerName,
  watchTyping,
} from "../support/client.ts";
import { Client, readRun, removeTree, startDaemon } from "../support/mostra.ts";

const run = readRun();

test.describe("fields and the trusted Submit", () => {
  test("a field saves as the viewer types, survives a reload, and the trusted Submit sends it on the shell channel", async ({
    page,
  }, info) => {
    const client = await Client.connect(run.socket);
    try {
      const own = await publishOwn(client, run.home, info);
      const viewer = viewerName(info);
      const url = await linkFor(client, own.artifactId, viewer);
      const frame = await openInShell(page, url);
      await expect(page.locator("#mostra-submit")).toHaveText("Send answers");
      await frame.getByTestId("name").fill("Ana");
      await saved(page);
      await page.reload();
      await expect(page.locator("html")).toHaveAttribute("data-shell", "ready", {
        timeout: 20_000,
      });
      const again = page.frameLocator("iframe.mostra-frame");
      await expect(again.getByTestId("name")).toHaveValue("Ana");
      await page.locator("#mostra-submit").click();
      await expect(page.locator("[data-mostra-submission]")).toBeVisible();
      await expect(page.locator("#mostra-submit")).toHaveText("Submitted");
      const submitted = (await results(client, own.artifactId)) as {
        submission: { channel: string; viewer: { name?: string } };
        answers: Record<string, unknown>;
      };
      expect(submitted.submission.channel).toBe("shell");
      expect(submitted.submission.viewer.name).toBe(viewer);
      // The default the viewer saw is in the submission too (D110).
      expect(submitted.answers).toMatchObject({ name: "Ana", color: "red" });
      await expect(again.getByTestId("submit-state")).toHaveText(/submitted|delivered/);
    } finally {
      client.close();
    }
  });
});

/** The page's draft as a fresh browser context (another device) sees it. */
async function valueElsewhere(
  browser: import("@playwright/test").Browser,
  url: string,
  testId: string,
): Promise<string> {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const frame = await openInShell(page, url);
    await saved(page);
    return await frame.getByTestId(testId).inputValue();
  } finally {
    await context.close();
  }
}

test.describe("a page whose browser store never opens (#222)", () => {
  test("starts at once, says past its bound that answers aren't kept on the device, and submits", async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    // The browser holds every IndexedDB open forever, as a busy disk or a stuck profile can, in
    // the shell and in the page's frame alike.
    await page.addInitScript(() => {
      IDBFactory.prototype.open = function open(): IDBOpenDBRequest {
        return {
          result: undefined,
          error: null,
          readyState: "pending",
          onsuccess: null,
          onerror: null,
          onupgradeneeded: null,
          onblocked: null,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        } as unknown as IDBOpenDBRequest;
      };
    });
    const client = await Client.connect(run.socket);
    try {
      const own = await publishOwn(client, run.home, info);
      const url = await linkFor(client, own.artifactId, viewerName(info));
      const frame = await openInShell(page, url);
      // The page took input before its store's bound passed: it never waited for the store.
      await frame.getByTestId("name").fill("Ana");
      const notice = page.locator('[data-mostra-journal="memory"]');
      await expect(notice).toHaveCount(0);
      await expect(notice).toBeVisible({ timeout: 20_000 });
      await expect(notice).toContainText("isn't keeping your answers on this device");
      await saved(page);
      await page.locator("#mostra-submit").click();
      await expect(page.locator("#mostra-submit")).toHaveText("Submitted");
      const submitted = (await results(client, own.artifactId)) as {
        answers: Record<string, unknown>;
      };
      expect(submitted.answers).toMatchObject({ name: "Ana" });
    } finally {
      client.close();
    }
  });
});

test.describe("a page that opens slowly (#289)", () => {
  test("shows a loading sign over the frame within a second, and takes it away once the page is ready", async ({
    page,
  }, info) => {
    const client = await Client.connect(run.socket);
    try {
      const own = await publishOwn(client, run.home, info);
      const url = await linkFor(client, own.artifactId, viewerName(info));
      // The page's own scripts arrive late, as on a cold first load; the shell's don't.
      await page.route(
        (address) => address.pathname.startsWith("/assets/") && address.pathname.endsWith(".js"),
        async (route) => {
          await new Promise((resolve) => setTimeout(resolve, 4000));
          await route.continue();
        },
      );
      // When the shell's page first shows the sign, from the navigation's start, in its own clock.
      await page.addInitScript(() => {
        const scope = window as unknown as { __loadingAt?: number };
        new MutationObserver((_changes, observer) => {
          if (document.querySelector("[data-mostra-loading]")) {
            scope.__loadingAt = performance.now();
            observer.disconnect();
          }
        }).observe(document, { childList: true, subtree: true });
      });
      await gotoShell(page, url);
      const loading = page.locator("[data-mostra-loading]");
      await expect(loading).toHaveText("Opening the page…");
      // Shown from the first paint: the shell's document carries the sign itself, before any of
      // its scripts run, and it fades in within 300 ms (120 ms, then 180 ms). The time it took here
      // is recorded, since a runner's speed decides it as much as the shell.
      const served = await (await page.request.get(url.split("#")[0] as string)).text();
      expect(served).toContain("data-mostra-loading");
      // Read from the sign the page holds now (the shell replaces the document's own one).
      await expect
        .poll(() =>
          loading.evaluate((element) => {
            const style = getComputedStyle(element);
            const sum =
              Number.parseFloat(style.animationDelay) + Number.parseFloat(style.animationDuration);
            return Number.isFinite(sum) ? sum : Number.POSITIVE_INFINITY;
          }),
        )
        .toBeLessThanOrEqual(0.3);
      const { at, arrived } = await page.evaluate(() => ({
        at: (window as unknown as { __loadingAt?: number }).__loadingAt,
        arrived: (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming)
          .responseStart,
      }));
      expect(at).toBeDefined();
      info.annotations.push({
        type: "timing",
        description: `the sign was in the page ${Math.round(at as number)} ms after the navigation began; the document arrived at ${Math.round(arrived)} ms`,
      });
      await expect
        .poll(() => loading.evaluate((element) => Number(getComputedStyle(element).opacity)))
        .toBe(1);
      // The sign as a person sees it, light and dark, for the pictures (MOSTRA_E2E_SCREENS).
      const screens = process.env["MOSTRA_E2E_SCREENS"];
      if (screens !== undefined) {
        for (const mode of ["light", "dark"] as const) {
          await page.emulateMedia({ colorScheme: mode });
          // The chrome eases between light and dark: the picture is taken once it has.
          await page.waitForTimeout(600);
          await page.screenshot({
            path: join(screens, `${info.project.name}-${mode}-loading.png`),
          });
        }
      }
      await expect(page.locator("html")).not.toHaveAttribute("data-shell", "ready");
      await shellReady(page);
      await expect(loading).toHaveCount(0);
      await expect(page.frameLocator("iframe.mostra-frame").getByTestId("name")).toBeVisible();
    } finally {
      client.close();
    }
  });
});

test.describe("a frame whose first handshake fails (Claude review finding 4)", () => {
  test("connects when it can, saving to Mostra, and the shell says Connecting until then", async ({
    page,
  }, info) => {
    const client = await Client.connect(run.socket);
    try {
      const own = await publishOwn(client, run.home, info);
      // The frame's first two session reads fail, as during a daemon restart. After refusing the
      // second, the handler removes itself, so the reads after it reach the gateway untouched: a
      // request this interception let through instead (`route.continue`) hung in Firefox on
      // Windows until the page gave it up after 10 s, read after read, and the shell never got
      // ready (the trace of CI run 40257246209; the same timeout at this test's `ready` in runs
      // 40119528647 and 40112700618; MT-02). It refuses before it removes itself (removing it
      // first hands back the request it holds, which then can't be refused), so a read that comes
      // in between is handed back, never refused a third time (the Opus review of MT-02). The
      // predicate matches the frame's read only, not the shell's `/a/…/_mostra/session`.
      let failures = 0;
      const sessionRead = (url: URL): boolean => url.pathname === "/_mostra/session";
      const failTwice = async (route: import("@playwright/test").Route): Promise<void> => {
        if (failures >= 2) return route.fallback();
        failures += 1;
        await route.abort("connectionrefused");
        if (failures === 2) await page.unroute(sessionRead, failTwice);
      };
      await page.route(sessionRead, failTwice);
      await gotoShell(page, await linkFor(client, own.artifactId, viewerName(info)));
      await expect(page.locator("[data-mostra-save]")).toHaveAttribute(
        "data-mostra-save",
        "connecting",
      );
      await expect(page.locator("html")).toHaveAttribute("data-shell", "ready", {
        timeout: 20_000,
      });
      // The failures are over: nothing else goes through the test's interception, which once
      // held a save's POST until the test ended (Firefox on Windows, WP-W2).
      await page.unrouteAll({ behavior: "wait" });
      const frame = page.frameLocator("iframe.mostra-frame");
      await expect(frame.getByTestId("mode")).toHaveText("live");
      // WebKit once left the name empty after its fill, and the shell rightly refused the Submit
      // (#85): this fails at the field, with what each document saw of the typing.
      const typing = await watchTyping(page, frame);
      await frame.getByTestId("notes").fill("after a failed start");
      await frame.getByTestId("name").fill("Ana");
      await typing.typed("notes", "after a failed start");
      await typing.typed("name", "Ana");
      await saved(page);
      await page.locator("#mostra-submit").click();
      await expect(page.locator("#mostra-submit")).toHaveText("Submitted");
      const done = (await results(client, own.artifactId)) as { answers: Record<string, unknown> };
      expect(done.answers).toMatchObject({ notes: "after a failed start" });
      expect(failures).toBe(2);
    } finally {
      client.close();
    }
  });
});

test.describe("a frame whose load fails (D157, #66)", () => {
  // A frame's document that never arrives (Chromium's ERR_NO_BUFFER_SPACE on Windows, where its
  // random local ports collide with closed connections) shows the browser's error page, which never
  // greets the shell: the shell enters the frame again with a new ticket.
  const enter = (url: URL): boolean => url.pathname === "/_mostra/enter";
  // The frame's own session read, not the shell's `/a/…/_mostra/session`.
  const sessionRead = (url: URL): boolean => url.pathname === "/_mostra/session";
  // D157 item 1 bounds the re-entries of a frame that doesn't greet, at three (RELOAD_LIMIT in
  // `packages/shell/src/viewer.tsx`); it doesn't promise how many a slow runner needs: a reloaded
  // frame that greets later than the shell's 6 s wait is entered once more (#174).
  const RELOAD_LIMIT = 3;
  /** How many times the shell entered the frame again: at least one, within the bound. */
  const reEntries = async (page: import("@playwright/test").Page): Promise<number> => {
    const count = Number(await page.locator("html").getAttribute("data-frame-reloads"));
    expect(count, "the shell's re-entries (data-frame-reloads)").toBeGreaterThanOrEqual(1);
    expect(count, "the shell's re-entries (data-frame-reloads)").toBeLessThanOrEqual(RELOAD_LIMIT);
    if (count > 1) {
      test.info().annotations.push({
        type: "issue",
        description: `#174: the reloaded frame greeted late and the shell entered it ${count} times`,
      });
    }
    return count;
  };

  test("is loaded again, and the page works as if it had loaded the first time", async ({
    page,
  }, info) => {
    test.setTimeout(90_000);
    const client = await Client.connect(run.socket);
    try {
      const own = await publishOwn(client, run.home, info);
      let refused = 0;
      const refuseOnce = async (route: import("@playwright/test").Route): Promise<void> => {
        if (refused >= 1) return route.fallback();
        refused += 1;
        await route.abort("connectionrefused");
        await page.unroute(enter, refuseOnce);
      };
      await page.route(enter, refuseOnce);
      await gotoShell(page, await linkFor(client, own.artifactId, viewerName(info)));
      await expect(page.locator("html")).toHaveAttribute("data-shell", "ready", {
        timeout: 45_000,
      });
      await reEntries(page);
      await page.unrouteAll({ behavior: "wait" });
      const frame = page.frameLocator("iframe.mostra-frame");
      await expect(frame.getByTestId("mode")).toHaveText("live");
      const typing = await watchTyping(page, frame);
      await frame.getByTestId("notes").fill("after a failed load");
      await frame.getByTestId("name").fill("Ana");
      await typing.typed("notes", "after a failed load");
      await typing.typed("name", "Ana");
      await saved(page);
      await page.locator("#mostra-submit").click();
      await expect(page.locator("#mostra-submit")).toHaveText("Submitted");
      const done = (await results(client, own.artifactId)) as { answers: Record<string, unknown> };
      expect(done.answers).toMatchObject({ notes: "after a failed load", name: "Ana" });
      expect(refused).toBe(1);
    } finally {
      client.close();
    }
  });

  test("a trusted Submit judges the draft the page confirmed, though the shell's stream lags (#194, #85)", async ({
    page,
  }, info) => {
    test.setTimeout(90_000);
    const client = await Client.connect(run.socket);
    try {
      const own = await publishOwn(client, run.home, info);
      // The shell's own stream and polls answer nothing, as a stream held back under load or
      // just reopened with its page: only a read of where the view stands now answers.
      let held = 0;
      await page.route("**/a/*/_mostra/v/*/events**", async (route) => {
        if (route.request().url().includes("wait=0")) return route.fallback();
        held += 1;
        await new Promise<void>(() => undefined);
      });
      await gotoShell(page, await linkFor(client, own.artifactId, viewerName(info)));
      await expect(page.locator("html")).toHaveAttribute("data-shell", "ready", {
        timeout: 45_000,
      });
      const frame = page.frameLocator("iframe.mostra-frame");
      const typing = await watchTyping(page, frame);
      await frame.getByTestId("name").fill("Ana");
      await typing.typed("name", "Ana");
      await saved(page);
      await page.locator("#mostra-submit").click();
      // The required answer is in the draft the page confirmed: nothing blocks, and it is sent.
      await expect(page.locator("#mostra-submit")).toHaveText("Submitted", { timeout: 20_000 });
      await expect(page.locator("[data-mostra-blockers]")).toHaveCount(0);
      const done = (await results(client, own.artifactId)) as { answers: Record<string, unknown> };
      expect(done.answers).toMatchObject({ name: "Ana" });
      expect(held).toBeGreaterThan(0);
    } finally {
      await page.unrouteAll({ behavior: "ignoreErrors" });
      client.close();
    }
  });

  test("whose document comes up without a layout is entered again, and works (#152)", async ({
    page,
  }, info) => {
    test.setTimeout(90_000);
    const client = await Client.connect(run.socket);
    try {
      const own = await publishOwn(client, run.home, info);
      // The page's first document has no layout at all, as Chromium left a hosted frame whose
      // embedding page loaded again under load (#152): its root has no box, though the window has
      // a size. Every later document of the tab is laid out as usual.
      await page.addInitScript(() => {
        if (window.parent === window || location.pathname !== "/") return;
        if (sessionStorage.getItem("mostra-e2e-unpainted") !== null) return;
        sessionStorage.setItem("mostra-e2e-unpainted", "1");
        const hide = (): void => {
          document.documentElement.style.display = "none";
        };
        if (document.documentElement) hide();
        else {
          new MutationObserver((_, observer) => {
            if (!document.documentElement) return;
            hide();
            observer.disconnect();
          }).observe(document, { childList: true });
        }
      });
      await gotoShell(page, await linkFor(client, own.artifactId, viewerName(info)));
      await expect(page.locator("html")).toHaveAttribute("data-shell", "ready", {
        timeout: 45_000,
      });
      await expect(page.locator("html")).toHaveAttribute("data-frame-repaints", "1");
      const frame = page.frameLocator("iframe.mostra-frame");
      await expect(frame.getByTestId("mode")).toHaveText("live");
      await expect(frame.getByTestId("notes")).toBeVisible();
      const typing = await watchTyping(page, frame);
      await frame.getByTestId("notes").fill("after a blank frame");
      await frame.getByTestId("name").fill("Ana");
      await typing.typed("notes", "after a blank frame");
      await typing.typed("name", "Ana");
      await saved(page);
      await page.locator("#mostra-submit").click();
      await expect(page.locator("#mostra-submit")).toHaveText("Submitted");
      const done = (await results(client, own.artifactId)) as { answers: Record<string, unknown> };
      expect(done.answers).toMatchObject({ notes: "after a blank frame", name: "Ana" });
    } finally {
      client.close();
    }
  });

  test("is loaded again as often as it needs within the bound when the reloaded frame greets late (#174)", async ({
    page,
  }, info) => {
    // A slow runner, made deterministic: the first load fails, and the reloaded frame's session
    // read answers only after 12 s, so it greets past the shell's 6 s wait and the shell enters
    // it once more. D157 item 1 allows that; the page then works as if it had loaded the first
    // time. Pinning one re-entry failed this way on slow Windows runners (#174).
    test.setTimeout(120_000);
    const client = await Client.connect(run.socket);
    try {
      const own = await publishOwn(client, run.home, info);
      let refused = 0;
      const refuseOnce = async (route: import("@playwright/test").Route): Promise<void> => {
        if (refused >= 1) return route.fallback();
        refused += 1;
        await route.abort("connectionrefused");
        await page.unroute(enter, refuseOnce);
      };
      let delayed = 0;
      const delayOnce = async (route: import("@playwright/test").Route): Promise<void> => {
        if (delayed >= 1) return route.fallback();
        delayed += 1;
        await new Promise((resolve) => setTimeout(resolve, 12_000));
        // The shell has replaced that frame by now, so its request may be gone.
        await route.fallback().catch(() => undefined);
      };
      await page.route(enter, refuseOnce);
      await page.route(sessionRead, delayOnce);
      await gotoShell(page, await linkFor(client, own.artifactId, viewerName(info)));
      await expect(page.locator("html")).toHaveAttribute("data-shell", "ready", {
        timeout: 90_000,
      });
      expect(await reEntries(page)).toBeGreaterThanOrEqual(2);
      await page.unrouteAll({ behavior: "ignoreErrors" });
      const frame = page.frameLocator("iframe.mostra-frame");
      await expect(frame.getByTestId("mode")).toHaveText("live");
      const typing = await watchTyping(page, frame);
      await frame.getByTestId("notes").fill("after a late greeting");
      await frame.getByTestId("name").fill("Ana");
      await typing.typed("notes", "after a late greeting");
      await typing.typed("name", "Ana");
      await saved(page);
      await page.locator("#mostra-submit").click();
      await expect(page.locator("#mostra-submit")).toHaveText("Submitted");
      const done = (await results(client, own.artifactId)) as { answers: Record<string, unknown> };
      expect(done.answers).toMatchObject({ notes: "after a late greeting", name: "Ana" });
      expect(refused).toBe(1);
      expect(delayed).toBe(1);
    } finally {
      client.close();
    }
  });

  test("isn't replaced when it greets while its new ticket is on its way (the GPT review of MT-02b)", async ({
    page,
  }, info) => {
    test.setTimeout(90_000);
    const client = await Client.connect(run.socket);
    try {
      const own = await publishOwn(client, run.home, info);
      // The frame's handshake fails for 10 s, so it greets late (its page retries after 0.5, 1, 2,
      // 4 and 8 s), and the shell asks for a ticket to load it again meanwhile; that request is
      // held until the frame has greeted, then answered.
      const started = Date.now();
      const failForAWhile = async (route: import("@playwright/test").Route): Promise<void> => {
        if (Date.now() - started > 10_000) return route.fallback();
        await route.abort("connectionrefused");
      };
      await page.route(sessionRead, failForAWhile);
      let tickets = 0;
      const ticketRequest = (url: URL): boolean => url.pathname.endsWith("/ticket");
      await page.route(ticketRequest, async (route) => {
        tickets += 1;
        if (tickets === 1) return route.fallback();
        await expect(page.locator("html")).toHaveAttribute("data-shell", "ready", {
          timeout: 40_000,
        });
        await route.fallback().catch(() => undefined);
      });
      await gotoShell(page, await linkFor(client, own.artifactId, viewerName(info)));
      const view = await page.locator("iframe.mostra-frame").getAttribute("data-mostra-view");
      await expect(page.locator("html")).toHaveAttribute("data-frame-reloads", "1", {
        timeout: 30_000,
      });
      await expect(page.locator("html")).toHaveAttribute("data-shell", "ready", {
        timeout: 40_000,
      });
      await page.unroute(sessionRead, failForAWhile);
      // Every ticket that came after the greeting was dropped: the same frame stays, and works.
      // How many the shell asked for isn't the guarantee: a held ticket that ran out of its 10 s
      // is an attempt of its own, so a slow runner asked for a third (#174). The bound is the
      // first entry's and RELOAD_LIMIT more.
      await page.waitForTimeout(3_000);
      expect(await page.locator("iframe.mostra-frame").getAttribute("data-mostra-view")).toBe(view);
      expect(tickets).toBeGreaterThanOrEqual(2);
      expect(tickets).toBeLessThanOrEqual(1 + RELOAD_LIMIT);
      const frame = page.frameLocator("iframe.mostra-frame");
      await frame.getByTestId("notes").fill("kept in the frame that greeted");
      await saved(page);
      await page.unrouteAll({ behavior: "ignoreErrors" });
    } finally {
      client.close();
    }
  });

  test("gives up within its bound when its new tickets never answer (the GPT review of MT-02b)", async ({
    page,
  }, info) => {
    test.setTimeout(150_000);
    const client = await Client.connect(run.socket);
    try {
      const own = await publishOwn(client, run.home, info);
      const enter = (url: URL): boolean => url.pathname === "/_mostra/enter";
      await page.route(enter, (route) => route.abort("connectionrefused"));
      // Every ticket after the first is held and never answered.
      let tickets = 0;
      await page.route(
        (url) => url.pathname.endsWith("/ticket"),
        async (route) => {
          tickets += 1;
          if (tickets === 1) return route.fallback();
          await new Promise(() => undefined);
        },
      );
      await gotoShell(page, await linkFor(client, own.artifactId, viewerName(info)));
      await expect(page.locator("html")).toHaveAttribute("data-frame-reloads", "gave-up", {
        timeout: 120_000,
      });
      await expect(
        page.getByText("This page didn't load. Reload this page to try again."),
      ).toBeVisible();
      expect(tickets).toBe(4);
      await page.unrouteAll({ behavior: "ignoreErrors" });
    } finally {
      client.close();
    }
  });

  test("gets its whole budget again when the viewer switches to a newer version (the second GPT review of MT-02b)", async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    const client = await Client.connect(run.socket);
    try {
      const own = await publishOwn(client, run.home, info);
      // Every entry of version 1 is refused until the shell gives up; then version 2 is published,
      // the viewer switches, and its first entry is refused too: it must be loaded again.
      let refusing = true;
      let afterSwitch = 0;
      await page.route(
        (url) => url.pathname === "/_mostra/enter",
        async (route) => {
          if (refusing) return route.abort("connectionrefused");
          afterSwitch += 1;
          if (afterSwitch === 1) return route.abort("connectionrefused");
          return route.fallback();
        },
      );
      await gotoShell(page, await linkFor(client, own.artifactId, viewerName(info)));
      await expect(page.locator("html")).toHaveAttribute("data-frame-reloads", "gave-up", {
        timeout: 120_000,
      });
      await republish(client, own, (text) =>
        text.replace(/title: "Client runtime fixture[^"]*"/, 'title: "Client runtime fixture 2"'),
      );
      await expect(page.locator('[data-mostra-banner="2"]')).toBeVisible({ timeout: 15_000 });
      refusing = false;
      await page.locator("[data-mostra-switch]").click();
      await expect(page.locator("html")).toHaveAttribute("data-shell", "ready", {
        timeout: 45_000,
      });
      await expect(page.locator("html")).toHaveAttribute("data-shell-version", "2");
      expect(afterSwitch).toBe(2);
      await page.unrouteAll({ behavior: "ignoreErrors" });
    } finally {
      client.close();
    }
  });

  test("is loaded again a few times, then the viewer is told", async ({ page }, info) => {
    test.setTimeout(150_000);
    const client = await Client.connect(run.socket);
    try {
      const own = await publishOwn(client, run.home, info);
      let refused = 0;
      await page.route(enter, async (route) => {
        refused += 1;
        await route.abort("connectionrefused");
      });
      await gotoShell(page, await linkFor(client, own.artifactId, viewerName(info)));
      await expect(page.locator("html")).toHaveAttribute("data-frame-reloads", "gave-up", {
        timeout: 120_000,
      });
      await expect(
        page.getByText("This page didn't load. Reload this page to try again."),
      ).toBeVisible();
      // The first load and three more, then nothing.
      expect(refused).toBe(4);
      await page.waitForTimeout(8_000);
      expect(refused).toBe(4);
      await page.unrouteAll({ behavior: "wait" });
    } finally {
      client.close();
    }
  });
});

test.describe("the suites' recovery when Playwright loses a ready frame (#135)", () => {
  test("loading the shell's page afresh where it is keeps the view, what it saved, and a working Submit", async ({
    page,
  }, info) => {
    const client = await Client.connect(run.socket);
    try {
      const own = await publishOwn(client, run.home, info);
      const frame = await openInShell(
        page,
        await linkFor(client, own.artifactId, viewerName(info)),
      );
      await frame.getByTestId("name").fill("Ana");
      await saved(page);
      await reopenInShell(page);
      const again = page.frameLocator("iframe.mostra-frame");
      await expect(again.getByTestId("name")).toHaveValue("Ana");
      const typing = await watchTyping(page, again);
      await again.getByTestId("notes").fill("after a fresh load");
      await typing.typed("notes", "after a fresh load");
      await saved(page);
      await page.locator("#mostra-submit").click();
      await expect(page.locator("#mostra-submit")).toHaveText("Submitted");
      const done = (await results(client, own.artifactId)) as { answers: Record<string, unknown> };
      expect(done.answers).toMatchObject({ name: "Ana", notes: "after a fresh load" });
    } finally {
      client.close();
    }
  });
});

test.describe("a closed tab loses nothing (IN-02)", () => {
  test("an edit still inside the debounce is sent when the tab closes (visibilitychange, pagehide)", async ({
    browser,
  }, info) => {
    const client = await Client.connect(run.socket);
    try {
      const own = await publishOwn(client, run.home, info);
      const url = await linkFor(client, own.artifactId, viewerName(info));
      const context = await browser.newContext();
      const page = await context.newPage();
      const frame = await openInShell(page, url);
      await frame.getByTestId("notes").fill("typed just before closing");
      await page.close({ runBeforeUnload: true });
      // Another device has no journal of this one: the value reached Mostra itself.
      await expect
        .poll(() => valueElsewhere(browser, url, "notes"), { timeout: 15_000 })
        .toBe("typed just before closing");
      await context.close();
    } finally {
      client.close();
    }
  });

  test("an edit the tab couldn't send is journaled and sent when the browser opens the artifact again", async ({
    browserName,
  }, info) => {
    test.setTimeout(120_000);
    // A daemon of this test's own, so Mostra can be made unreachable and come back on the same
    // home and ports (D62), and a browser profile of its own that outlives the browser.
    let daemon = await startDaemon();
    let client = await Client.connect(daemon.socket);
    const profile = mkdtempSync(join(tmpdir(), "mostra-e2e-profile-"));
    // Everything the test opens is closed in its cleanup whatever failed: a context left open
    // holds its profile, which Windows then refuses to remove, and that refusal replaced the
    // test's own failure (CI run 40524581425, MT-02).
    const opened: { close(): Promise<void> }[] = [];
    // Stops the daemon once: a daemon already stopped (the test failed while Mostra was down)
    // never says `exit` again, and the cleanup would wait for it forever.
    const stop = async (): Promise<void> => {
      client.close();
      const child = daemon.child;
      if (child.exitCode !== null || child.signalCode !== null) return;
      const exited = new Promise((resolve) => child.once("exit", resolve));
      child.kill("SIGTERM");
      await exited;
    };
    try {
      const own = await publishOwn(client, daemon.home, info);
      const url = await linkFor(client, own.artifactId, viewerName(info));
      const engine = { chromium, firefox, webkit }[browserName];
      // Another device, to see what Mostra itself holds.
      const browser = await engine.launch();
      opened.push(browser);
      const first = await engine.launchPersistentContext(profile);
      opened.push(first);
      const page = first.pages()[0] ?? (await first.newPage());
      const frame = await openInShell(page, url);
      await stop();
      // Mostra is gone: the edit can't be saved, not even as the browser closes.
      await frame.getByTestId("notes").fill("kept in the journal");
      await frame.getByTestId("notes").blur();
      await expect(frame.getByTestId("notes-save")).toHaveText("offline");
      await first.close();
      daemon = await startDaemon({ root: daemon.root });
      client = await Client.connect(daemon.socket);
      expect(await valueElsewhere(browser, url, "notes")).toBe("");
      // The browser opens the artifact again: the page replays the journal it left.
      const second = await engine.launchPersistentContext(profile);
      opened.push(second);
      const next = second.pages()[0] ?? (await second.newPage());
      const again = await openInShell(next, url);
      await expect(again.getByTestId("notes")).toHaveValue("kept in the journal");
      await saved(next);
      expect(await valueElsewhere(browser, url, "notes")).toBe("kept in the journal");
      await second.close();
      await browser.close();
    } finally {
      for (const each of opened.reverse()) await each.close().catch(() => undefined);
      await stop();
      removeTree(daemon.root);
      // A browser's last process may hold a file for a moment after it closed (Windows).
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  });
});

test.describe("tabs and devices converge (IN-03)", () => {
  test("two tabs and two devices editing different fields converge through the event stream", async ({
    browser,
  }, info) => {
    const client = await Client.connect(run.socket);
    try {
      const own = await publishOwn(client, run.home, info);
      const url = await linkFor(client, own.artifactId, viewerName(info));
      const laptop = await browser.newContext();
      const phone = await browser.newContext();
      const [one, two] = [await laptop.newPage(), await laptop.newPage()];
      const three = await phone.newPage();
      const frames = [
        await openInShell(one, url),
        await openInShell(two, url),
        await openInShell(three, url),
      ];
      await frames[0]?.getByTestId("name").fill("from tab one");
      await frames[1]?.getByTestId("color").fill("from tab two");
      await frames[2]?.getByTestId("notes").fill("from the phone");
      for (const frame of frames) {
        await expect(frame.getByTestId("name")).toHaveValue("from tab one");
        await expect(frame.getByTestId("color")).toHaveValue("from tab two");
        await expect(frame.getByTestId("notes")).toHaveValue("from the phone");
      }
      for (const page of [one, two, three]) await saved(page);
      await laptop.close();
      await phone.close();
    } finally {
      client.close();
    }
  });

  test("one field edited in two places surfaces a conflict with both values, and keeping mine wins everywhere", async ({
    browser,
  }, info) => {
    const client = await Client.connect(run.socket);
    try {
      const own = await publishOwn(client, run.home, info);
      const url = await linkFor(client, own.artifactId, viewerName(info));
      const laptop = await browser.newContext();
      const phone = await browser.newContext();
      const mine = await laptop.newPage();
      const theirs = await phone.newPage();
      const myFrame = await openInShell(mine, url);
      const theirFrame = await openInShell(theirs, url);
      // My laptop loses the network while the phone saves the same field; when it comes back,
      // the browser says so (`online`) and the page sends what it kept. A request refused by a
      // route instead left the page in its retry backoff, which grows while the phone saves: on
      // a slower machine (Windows' legs, WP-W2) the next retry came after the test's wait.
      await laptop.setOffline(true);
      await myFrame.getByTestId("name").fill("mine");
      await expect(myFrame.getByTestId("name-save")).toHaveText("offline");
      await theirFrame.getByTestId("name").fill("theirs");
      await saved(theirs);
      await laptop.setOffline(false);
      await expect(myFrame.getByTestId("name-conflict")).toBeVisible({ timeout: 15_000 });
      await expect(myFrame.getByTestId("name-theirs")).toHaveText("theirs");
      await expect(myFrame.getByTestId("name")).toHaveValue("mine");
      await expect(mine.locator("[data-mostra-save]")).toHaveAttribute(
        "data-mostra-save",
        "conflict",
      );
      await myFrame.getByTestId("name-keep").click();
      await saved(mine);
      await expect(theirFrame.getByTestId("name")).toHaveValue("mine");
      await expect(myFrame.getByTestId("name-conflict")).toHaveCount(0);
      await laptop.close();
      await phone.close();
    } finally {
      client.close();
    }
  });
});

test.describe("offline edits (IN-04)", () => {
  test("edits made offline are journaled and replay in order when the page is back", async ({
    page,
  }, info) => {
    const client = await Client.connect(run.socket);
    try {
      const own = await publishOwn(client, run.home, info);
      const url = await linkFor(client, own.artifactId, viewerName(info));
      const frame = await openInShell(page, url);
      const sent: string[] = [];
      page.on("request", (request) => {
        if (request.url().endsWith("/fields") && request.method() === "POST") {
          const ops = (request.postDataJSON() as { ops: { id: string; value: unknown }[] }).ops;
          sent.push(ops.map((op) => `${op.id}=${String(op.value)}`).join("+"));
        }
      });
      await page.route("**/_mostra/v/*/fields", (route) => route.abort());
      await frame.getByTestId("name").fill("first");
      await frame.getByTestId("name").blur();
      await frame.getByTestId("color").fill("second");
      await frame.getByTestId("color").blur();
      await frame.getByTestId("name").fill("third");
      await frame.getByTestId("name").blur();
      await expect(frame.getByTestId("name-save")).toHaveText("offline");
      sent.length = 0;
      await page.unroute("**/_mostra/v/*/fields");
      await saved(page);
      // Each mutation went once, in the order it was made; the newest value of a field won.
      const first = sent.findIndex((ops) => ops.includes("name=first"));
      const second = sent.findIndex((ops) => ops.includes("color=second"));
      const third = sent.findIndex((ops) => ops.includes("name=third"));
      expect(first).toBeGreaterThanOrEqual(0);
      expect(second).toBeGreaterThan(first);
      expect(third).toBeGreaterThan(second);
      await page.reload();
      const again = page.frameLocator("iframe.mostra-frame");
      await expect(again.getByTestId("name")).toHaveValue("third");
      await expect(again.getByTestId("color")).toHaveValue("second");
    } finally {
      client.close();
    }
  });

  test("edits made offline against a version since replaced replay as that version's, then map by ID or become orphans", async ({
    page,
  }, info) => {
    // Two publishes, each a real build (see versions.spec.ts).
    test.slow();
    const client = await Client.connect(run.socket);
    try {
      const own = await publishOwn(client, run.home, info);
      const frame = await openInShell(
        page,
        await linkFor(client, own.artifactId, viewerName(info)),
      );
      await page.route("**/_mostra/v/*/fields", (route) => route.abort());
      await frame.getByTestId("name").fill("Ana offline");
      await frame.getByTestId("notes").fill("a note for version 1");
      await frame.getByTestId("notes").blur();
      await expect(frame.getByTestId("notes-save")).toHaveText("offline");
      // Version 2 has no "notes" field; it is published while the edits wait.
      await republish(client, own, (text) =>
        text.replace(
          'const [notes, setNotes, notesMeta] = useField("notes", "", { label: "Notes" });',
          'const [notes, setNotes] = useState(""); const notesMeta = { save: "saved" };',
        ),
      );
      await expect(page.locator('[data-mostra-banner="2"]')).toBeVisible({ timeout: 10_000 });
      // Back online: the journal replays as version 1's view, which had both fields.
      await page.unroute("**/_mostra/v/*/fields");
      await saved(page);
      // Switching maps "name" by its ID; "notes" is kept as an orphan, never mapped by position.
      await expect(page.locator('[data-mostra-banner-orphans="1"]')).toBeVisible();
      await page.locator("[data-mostra-switch]").click();
      const v2 = page.frameLocator("iframe.mostra-frame");
      await expect(v2.getByTestId("version")).toHaveText("2", { timeout: 15_000 });
      await expect(v2.getByTestId("name")).toHaveValue("Ana offline");
      await expect(page.locator("[data-mostra-orphan=notes]")).toContainText(
        "a note for version 1",
      );
      await page.locator("#mostra-submit").click();
      await expect(page.locator("#mostra-submit")).toHaveText("Submitted");
      const done = (await results(client, own.artifactId)) as {
        answers: Record<string, unknown>;
        orphaned: { id: string; value: unknown; fromVersion: number }[];
      };
      expect(done.answers).toMatchObject({ name: "Ana offline" });
      expect(done.orphaned).toEqual([
        expect.objectContaining({ id: "notes", value: "a note for version 1", fromVersion: 1 }),
      ]);
    } finally {
      client.close();
    }
  });

  test("edits a closed tab left against version 1 replay as version 1's after version 2 is published (Claude review finding 12)", async ({
    browserName,
  }, info) => {
    test.setTimeout(150_000);
    // The tab closes with its edit unsent (Mostra is down), version 2 drops the field, and the
    // browser opens the artifact again at version 2: the journal it left is replayed as the view
    // it was made in, so the answer is version 1's, not carried over, never mapped to version 2.
    let daemon = await startDaemon();
    let client = await Client.connect(daemon.socket);
    const profile = mkdtempSync(join(tmpdir(), "mostra-e2e-profile-"));
    // Everything the test opens is closed in its cleanup whatever failed: a context left open
    // holds its profile, which Windows then refuses to remove, and that refusal replaced the
    // test's own failure (CI run 40524581425, MT-02).
    const opened: { close(): Promise<void> }[] = [];
    // Stops the daemon once: a daemon already stopped (the test failed while Mostra was down)
    // never says `exit` again, and the cleanup would wait for it forever.
    const stop = async (): Promise<void> => {
      client.close();
      const child = daemon.child;
      if (child.exitCode !== null || child.signalCode !== null) return;
      const exited = new Promise((resolve) => child.once("exit", resolve));
      child.kill("SIGTERM");
      await exited;
    };
    try {
      const own = await publishOwn(client, daemon.home, info);
      const url = await linkFor(client, own.artifactId, viewerName(info));
      const engine = { chromium, firefox, webkit }[browserName];
      const first = await engine.launchPersistentContext(profile);
      opened.push(first);
      const page = first.pages()[0] ?? (await first.newPage());
      const frame = await openInShell(page, url);
      await expect(frame.getByTestId("version")).toHaveText("1");
      await stop();
      await frame.getByTestId("notes").fill("left by version 1");
      await frame.getByTestId("notes").blur();
      await expect(frame.getByTestId("notes-save")).toHaveText("offline");
      await first.close();
      daemon = await startDaemon({ root: daemon.root });
      client = await Client.connect(daemon.socket);
      await republish(client, own, (text) =>
        text.replace(
          'const [notes, setNotes, notesMeta] = useField("notes", "", { label: "Notes" });',
          'const [notes, setNotes] = useState(""); const notesMeta = { save: "saved" };',
        ),
      );
      const second = await engine.launchPersistentContext(profile);
      opened.push(second);
      const next = second.pages()[0] ?? (await second.newPage());
      const again = await openInShell(next, url);
      await expect(again.getByTestId("version")).toHaveText("2");
      // The replayed answer is version 1's, shown as not carried over.
      await expect(next.locator("[data-mostra-orphan=notes]")).toContainText("left by version 1", {
        timeout: 15_000,
      });
      await again.getByTestId("name").fill("Ana");
      await saved(next);
      await next.locator("#mostra-submit").click();
      await expect(next.locator("#mostra-submit")).toHaveText("Submitted");
      const done = (await results(client, own.artifactId)) as {
        orphaned: { id: string; value: unknown; fromVersion: number }[];
      };
      expect(done.orphaned).toEqual([
        expect.objectContaining({ id: "notes", value: "left by version 1", fromVersion: 1 }),
      ]);
      await second.close();
    } finally {
      for (const each of opened.reverse()) await each.close().catch(() => undefined);
      await stop();
      removeTree(daemon.root);
      // A browser's last process may hold a file for a moment after it closed (Windows).
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  });
});
