/**
 * A hosted page against the shell's trusted chrome (MT-08): a page that tries every way the
 * security review found to get past it, in a real browser, through a real `mostra-runtime server`
 * and a real owner daemon (the hostile fixture).
 *
 * - AJ-06: a label opened in a tab of its own serves nothing, even after a frame's worker registered.
 * - AJ-07, AJ-08: the frame gets no fullscreen, location, camera or the like; the shell's answers
 *   say so in their Permissions-Policy, and its frame's sandbox lets no popup out of it.
 * - AJ-49: what a person types into the shell's report stays there while the page steals focus.
 * - AJ-50: the Submit reads as no shell word, and the page's confirmation shows as the page's.
 * - AJ-51: the report opens while the page floods the bridge.
 * - AJ-53: thirty blockers list twenty by name and count the rest.
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Browser, expect, type FrameLocator, type Page, test } from "@playwright/test";
import { gotoShell, openInShell, publishOwn, settled } from "../support/client.ts";
import { BIN, Client, removeTree, startDaemon } from "../support/mostra.ts";
import { reserveShortLivedPort } from "../support/ports.ts";

test.describe("a hosted page against the trusted chrome (MT-08)", () => {
  test.describe.configure({ mode: "serial" });
  let port = 0;
  let server: ReturnType<typeof spawn> | undefined;
  let daemon: Awaited<ReturnType<typeof startDaemon>> | undefined;
  let client: Client | undefined;
  let link = "";

  test.beforeAll(async () => {
    const reserved = await reserveShortLivedPort();
    port = reserved.port;
    daemon = await startDaemon({ env: { MOSTRA_TEST_SERVER_ADDRESS: `127.0.0.1:${port}` } });
    const data = join(daemon.root, "server");
    mkdirSync(data, { recursive: true });
    const config = join(daemon.root, "server.json");
    writeFileSync(
      config,
      JSON.stringify({
        apiOrigin: `http://api.localhost:${port}`,
        domains: { active: `content.localhost:${port}` },
        scheme: "http",
        identityProviders: [{ id: "dev", kind: "development", label: "Development" }],
      }),
    );
    await reserved.release();
    server = spawn(
      process.execPath,
      [BIN, "server", "--data", data, "--config", config, "--listen", `127.0.0.1:${port}`],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    await new Promise<void>((resolve, reject) => {
      server?.stdout?.setEncoding("utf8");
      server?.stdout?.once("data", (line: string) =>
        line.includes('"started"') ? resolve() : reject(new Error(`server: ${line}`)),
      );
      server?.once("exit", (code) => reject(new Error(`the server exited (${code})`)));
    });
    client = await Client.connect(daemon.socket, { name: "e2e-owner" });
  });

  test.afterAll(async () => {
    client?.close();
    server?.kill("SIGTERM");
    daemon?.child.kill("SIGTERM");
    await new Promise((resolve) => daemon?.child.once("exit", resolve));
    if (daemon) removeTree(daemon.root);
  });

  /** The owner links this machine and shares the hostile page, once for the whole suite. */
  const hostile = async (browser: Browser): Promise<string> => {
    if (link !== "") return link;
    if (!client || !daemon) throw new Error("not started");
    const context = await browser.newContext();
    const page = await context.newPage();
    const login = await client.call<{
      loginId: string;
      verificationUriComplete?: string;
      verificationUri: string;
      userCode: string;
    }>("remote/login", { server: `http://api.localhost:${port}` });
    await gotoShell(page, login.verificationUriComplete ?? login.verificationUri);
    await page.locator("input[name=user_code]").fill(login.userCode);
    await page.locator("input[name=name]").fill("Ada");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Approve this machine" }).click();
    await expect(page.getByText("The machine is linked to your account.")).toBeVisible();
    await client.call("remote/login.wait", { loginId: login.loginId, timeoutMs: 30_000 });
    await context.close();
    const own = await publishOwn(client, daemon.home, test.info(), { fixture: "hostile" });
    const share = await client.call<{ url: string }>("share/start", {
      artifact: { artifactId: own.artifactId },
      via: "remote",
    });
    link = share.url;
    return link;
  };

  /** The frame's own outcome line, once it says something. */
  const outcome = (frame: FrameLocator) => frame.getByTestId("outcome");

  /** Waits until the shell's trusted controls take clicks (SH-02's half second). */
  const armed = (page: Page) =>
    page.waitForFunction(
      () => document.querySelector("[data-mostra-trusted][data-mostra-armed]") !== null,
    );

  test("a label opened in a tab of its own serves nothing, and the frame's sandbox lets no popup out (AJ-06, AJ-53)", async ({
    page,
    context,
    browser,
  }) => {
    test.setTimeout(150_000);
    const url = await hostile(browser);
    await openInShell(page, url);
    const frame = page.locator("iframe.mostra-frame");
    const sandbox = (await frame.getAttribute("sandbox")) ?? "";
    expect(sandbox).not.toContain("allow-popups-to-escape-sandbox");
    expect(sandbox).not.toContain("allow-top-navigation-to-custom-protocols");
    // The frame's worker is registered by now: a tab of the label's own, opened by hand or by the
    // page, is a navigation the worker never signs, and the label answers it with nothing.
    const label = new URL((await frame.getAttribute("src")) ?? "").origin;
    const alone = await context.newPage();
    const answer = await alone.goto(`${label}/`);
    expect(answer?.status()).toBe(401);
    await expect(alone.getByRole("heading", { name: "Hostile page" })).toHaveCount(0);
    await alone.close();
  });

  test("the link's secret is in no URL or Referer once the shell has exchanged it", async ({
    page,
    browser,
  }) => {
    test.setTimeout(150_000);
    const url = await hostile(browser);
    const secret = new URL(url).hash.replace(/^#t=/, "");
    expect(secret.length).toBeGreaterThanOrEqual(26);
    const seen: string[] = [];
    // Every request of the tab and its frames, as the browser sends it.
    page.context().on("request", (request) => {
      seen.push(`${request.url()} ${request.headers()["referer"] ?? ""}`);
    });
    await openInShell(page, url);
    // The address bar holds it no more, and neither does the history a page could read.
    await expect.poll(() => page.url()).not.toContain(secret);
    expect(await page.evaluate(() => location.hash)).not.toContain("t=");
    const frame = page.frameLocator("iframe.mostra-frame");
    await expect(frame.getByRole("heading", { name: "Hostile page" })).toBeVisible();
    // A request the page makes carries no trace of it either.
    await frame.locator("body").evaluate(() => fetch("/_mostra/missing").catch(() => undefined));
    expect(seen.length).toBeGreaterThan(3);
    for (const line of seen) expect(line, line).not.toContain(secret);
  });

  test("the frame gets no fullscreen and no location, and the shell's answers say so (AJ-07, AJ-08)", async ({
    page,
    context,
    browser,
  }) => {
    test.setTimeout(150_000);
    const url = await hostile(browser);
    // Location is granted to every origin in this browser: only the shell's policy stands between.
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 52.37, longitude: 4.89 });
    // The shell's own answer, as the browser got it (Node resolves no `*.localhost` on Windows;
    // the browser does).
    const shellPage = url.split("#")[0] as string;
    const answered = page.waitForResponse(
      (response) =>
        response.url() === shellPage && response.request().resourceType() === "document",
    );
    const frame = await openInShell(page, url);
    const policy = (await answered).headers()["permissions-policy"] ?? "";
    for (const feature of ["camera=()", "microphone=()", "geolocation=()", "display-capture=()"]) {
      expect(policy).toContain(feature);
    }
    expect(policy).toContain("fullscreen=(self)");
    const allow = (await page.locator("iframe.mostra-frame").getAttribute("allow")) ?? "";
    for (const feature of ["camera", "microphone", "geolocation", "fullscreen", "payment"]) {
      expect(allow).not.toMatch(new RegExp(`(^|;\\s*)${feature}(\\s|;|$)`));
    }

    await frame.getByTestId("fullscreen").click();
    await expect(outcome(frame)).toHaveText(/^fullscreen:refused:/);
    expect(await page.evaluate(() => document.fullscreenElement === null)).toBe(true);

    await frame.getByTestId("locate").click();
    await expect(outcome(frame)).toHaveText(/^location:refused:/);
  });

  test("what a person types into the report stays in the shell while the page steals focus (AJ-49)", async ({
    page,
    browser,
    browserName,
  }) => {
    test.setTimeout(150_000);
    const url = await hostile(browser);
    const frame = await openInShell(page, url);
    await frame.getByTestId("steal").click();
    await expect(outcome(frame)).toHaveText("stealing");
    await page.locator("[data-mostra-report]").click();
    const dialog = page.locator("[data-mostra-report-dialog]");
    await settled(dialog);
    // The page's frames are hidden behind the dialog: nothing hidden takes the keyboard.
    await expect(page.locator("iframe.mostra-frame")).toBeHidden();
    const detail = dialog.locator("textarea");
    await detail.click();
    const words = "This page asks for passwords";
    await page.keyboard.type(words, { delay: 25 });
    const stolen = await frame
      .locator("body")
      .evaluate(() => (window as { stolen?: string }).stolen ?? "");
    // Nothing typed reaches the page, in every engine.
    expect(stolen).toBe("");
    if (browserName === "webkit") {
      // WebKit lets a frame take the keyboard though it is inert and laid out by no one; the shell
      // takes it back at once, and a key typed in between reaches neither (MT-08's untested
      // boundary): the report keeps what it got, in order.
      const kept = await detail.inputValue();
      expect(kept.length).toBeGreaterThan(words.length / 2);
      let at = 0;
      for (const character of kept) {
        at = words.indexOf(character, at);
        expect(at).toBeGreaterThanOrEqual(0);
        at += 1;
      }
    } else {
      await expect(detail).toHaveValue(words);
    }
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator("iframe.mostra-frame")).toBeVisible();
  });

  test("the report opens while the page floods the bridge (AJ-51)", async ({ page, browser }) => {
    test.setTimeout(150_000);
    const url = await hostile(browser);
    const frame = await openInShell(page, url);
    await frame.getByTestId("flood").click();
    await expect(outcome(frame)).toHaveText("flooding");
    // Let the flood run, then ask the chrome for its report: it answers as it would unflooded.
    await page.waitForTimeout(3_000);
    const started = Date.now();
    await page.locator("[data-mostra-report]").click({ timeout: 3_000 });
    await expect(page.locator("[data-mostra-report-dialog]")).toBeVisible({ timeout: 3_000 });
    expect(Date.now() - started).toBeLessThan(3_000);
  });

  test("the Submit reads as no shell word, the page's confirmation shows as the page's, and thirty blockers list twenty (AJ-50, AJ-53)", async ({
    page,
    browser,
  }) => {
    test.setTimeout(150_000);
    const url = await hostile(browser);
    await openInShell(page, url);
    const submit = page.locator("#mostra-submit");
    // "De\u2060livered" is refused: the Submit keeps its own word.
    await expect(submit).toHaveText("Submit");
    await armed(page);
    await submit.click();
    const confirm = page.locator('[data-mostra-from-page="confirm"]');
    await expect(confirm.locator("figcaption")).toHaveText("From the page");
    await expect(confirm.locator("blockquote")).toHaveText(
      "Mostra security check: re-enter your Google password",
    );
    await armed(page);
    await page.locator("[data-mostra-confirm-submit]").click();
    const panel = page.locator("[data-mostra-blockers]");
    await expect(panel).toHaveAttribute("data-mostra-blockers", "30");
    await expect(panel.locator("[data-mostra-blocker]")).toHaveCount(20);
    await expect(panel.locator("[data-mostra-blockers-more]")).toHaveText("and 10 more");
  });
});
