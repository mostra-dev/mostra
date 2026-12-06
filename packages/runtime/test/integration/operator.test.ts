/**
 * The operator ports (HO-09; INTERFACES §18.6; D165 items 7, 9, 14; D167): a real
 * `mostra-runtime server` loads a fixture operator module (`test/fixtures/operator.mjs`) whose
 * every port the test drives through its control server, and an owner instance shares to it.
 * `limits` refuses with its words and, when it doesn't answer, shares fail closed while answers
 * proceed; `events` and `metering` arrive at least once with stable IDs across a restart;
 * `abuse.pushed` reads a pushed version and quarantines it; the report control reaches
 * `abuse.report`; `routing` serves a supplied host and an unknown one gets nothing; `policy`'s
 * chrome and expiry hold; and the server handle pauses, suspends, revokes, drains and removes,
 * each acting on one route or home only.
 */
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { CommentId, MutationId, ThreadId } from "@mostra/protocol";
import Database from "better-sqlite3";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openPage } from "../action-page.ts";
import { Browser, openLink } from "../browser-client.ts";
import { GatewayHome, ok } from "../gateway-home.ts";
import {
  ApiBrowser,
  authorizeUrl,
  located,
  mcpAccessToken,
  pkce,
  register,
  signIn,
} from "../oauth-support.ts";
import { type Call, control } from "../operator-support.ts";
import {
  freePort,
  loopbackFetch,
  ownerEnv,
  ownerSignIn,
  postForm,
  type RunningServer,
  send,
  startServer,
  stopServer,
  testConfig,
} from "../server-support.ts";
import { connectTo, eventually, initializeParams, tempDir } from "../support.ts";

const REVISION = "2026-10-15";
const OPERATOR = fileURLToPath(new URL("../fixtures/operator.mjs", import.meta.url));
const FIXTURES = fileURLToPath(new URL("../fixtures/artifacts", import.meta.url));

/** A 2 × 1 PNG, as a host's `capture` port answers. */
const CROP_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAEElEQVR4nGNQ2f+fgYGBAQAJ7AJ7ZbB2WAAAAABJRU5ErkJggg==";

describe("operator ports (HO-09)", () => {
  let port: number;
  let controlPort: number;
  let server: RunningServer;
  let data: string;
  const owner = new GatewayHome();
  let operator: ReturnType<typeof control>;

  const start = async (extra: Record<string, string> = {}) => {
    server = await startServer({
      data,
      port,
      config: testConfig(port, { operator: OPERATOR }),
      env: {
        ...extra,
        MOSTRA_TEST_OPERATOR_PORT: String(controlPort),
        MOSTRA_TEST_OPERATOR_DISPATCH_MS: "100",
        MOSTRA_TEST_METER_WINDOW_MS: "300",
        // A session's activity is written at most this often, so an open page keeps its link.
        MOSTRA_TEST_SESSION_TOUCH_MS: "200",
        MOSTRA_TEST_GRANT_RECHECK_MS: "500",
      },
    });
    expect(server.status.status, server.stderr()).toBe("started");
    operator = control(controlPort);
  };

  /**
   * Publishes a fresh copy of a fixture (a new artifact each time), under `once` per viewer so
   * every browser may answer, and shares it to the server; answers the share or the refusal.
   */
  const share = async (fixture = "single-mdx", entry = "page.mdx") => {
    const dir = join(tempDir(`op-${fixture}`), fixture);
    cpSync(join(FIXTURES, fixture), dir, { recursive: true });
    const receipt = ok<{ artifactId: string }>(
      await owner.client.call(
        "artifact/publish",
        {
          source: { path: entry ? join(dir, entry) : dir },
          policy: { policy: "once", scope: "per-viewer" },
        },
        120_000,
      ),
    );
    const answer = await owner.client.call(
      "share/start",
      { artifact: { artifactId: receipt.artifactId }, via: "remote" },
      60_000,
    );
    return { receipt, answer };
  };

  /** The route of a hosted link (`/a/<routeId>`). */
  const routeOf = (url: string): string =>
    (/\/a\/(rte_[0-9A-Z]{26})/.exec(new URL(url).pathname) as RegExpExecArray)[1] as string;

  /** Answers a hosted page's field and submits it through the shell; the submit's answer. */
  const answer = async (url: string, value: string) => {
    const browser = new Browser();
    const opened = await openLink(browser, url);
    const fields = await browser.fetchJson(opened.frameOrigin, `/_mostra/v/${REVISION}/fields`, {
      body: {
        mutationId: MutationId.create(),
        scope: "viewer",
        baseRevision: "0",
        viewId: opened.viewId,
        ops: [{ id: "answer", value }],
      },
      csrf: opened.frameCsrf,
    });
    expect(fields.status, fields.body).toBe(200);
    const revision = fields.json<{ revision: string }>().revision;
    const api = `${new URL(url).pathname}/_mostra`;
    return {
      browser,
      opened,
      submit: () =>
        browser.fetchJson(opened.link.shell, `${api}/v/${REVISION}/submit`, {
          body: { viewId: opened.viewId, expectedRevision: revision },
          csrf: opened.shellCsrf,
        }),
    };
  };

  beforeAll(async () => {
    port = await freePort();
    controlPort = await freePort();
    data = tempDir("operator-data");
    await start();
    await owner.start({ env: ownerEnv(port) });
    await ownerSignIn(owner.client, port, "Ada");
  }, 120_000);

  // Every case starts from an operator that allows everything and answers at once.
  beforeEach(async () => {
    await operator.set({
      limits: {},
      events: "ok",
      metering: "ok",
      routing: {},
      linkHost: null,
      policy: {},
      pushed: null,
      accounts: {},
      statuses: {},
      providers: [],
      credentials: {},
    });
  });

  afterAll(async () => {
    await owner.stop();
    await stopServer(server);
  });

  it("refuses a share with the operator's words, and fails closed while it doesn't answer", async () => {
    await operator.set({
      limits: { share: { code: "PLAN_LIMIT", message: "Your plan hosts three pages." } },
    });
    const refused = await share();
    expect(refused.answer.result).toBeUndefined();
    expect(JSON.stringify(refused.answer.error)).toContain("MOSTRA_REMOTE_LIMIT_REACHED");
    expect(JSON.stringify(refused.answer.error)).toContain("Your plan hosts three pages.");

    await operator.set({ limits: { share: "hang" } });
    const started = Date.now();
    const hung = await share();
    expect(JSON.stringify(hung.answer.error)).toContain("MOSTRA_REMOTE_OPERATOR_UNAVAILABLE");
    // The operator has 2 s (INTERFACES §18.6); nothing waited much past it.
    expect(Date.now() - started).toBeLessThan(15_000);
    const asked = await operator.calls("limits");
    expect(asked.some((call) => call.payload["operation"] === "share")).toBe(true);

    await operator.set({ limits: {} });
  }, 120_000);

  it("names a limit's numbers in its refusal (#271), and how many homes are open only to the operator (#270)", async () => {
    // With the limit's numbers (#271): the message names them in units a person reads, and the
    // diagnostic carries them for an agent, all the way to the owner's own client.
    const figures = { name: "storage", unit: "bytes", limit: 50e6, used: 48.2e6, requested: 3.1e6 };
    await operator.set({
      limits: {
        share: { code: "PLAN_LIMIT", message: "Your plan holds 50 MB.", limit: figures },
      },
    });
    const counted = await share();
    const diagnostic = (counted.answer.error as { data: { message: string; limit?: unknown } })
      .data;
    expect(diagnostic.message).toBe(
      "Your plan holds 50 MB. The storage limit is 50 MB; 48.2 MB is used, and this needs 3.1 MB more.",
    );
    expect(diagnostic.limit).toEqual(figures);
    await operator.set({ limits: {} });

    // How many homes are open is the operator's to read, through its handle; the public health
    // route says only that the server is up (#270).
    const { answer: shared } = await share();
    ok(shared);
    const opened = await operator.handle("openHomes");
    expect(opened.status).toBe(200);
    expect((opened.json as { result: number }).result).toBeGreaterThanOrEqual(1);
    expect(JSON.parse((await send(port, `api.localhost:${port}`, "/health")).body)).toEqual({
      status: "ok",
    });
  }, 120_000);

  it("lets views and submissions through while `limits` doesn't answer, and refuses one it refuses", async () => {
    const { answer: shared } = await share();
    const url = ok<{ url: string }>(shared).url;
    await operator.set({ limits: { view: "hang", submit: "hang" } });
    const page = await answer(url, "through the silence");
    const submitted = await page.submit();
    expect(submitted.status, submitted.body).toBe(200);

    await operator.set({
      limits: {
        submit: { code: "CLOSED", message: "This page isn't accepting answers right now." },
      },
    });
    const second = await answer(url, "refused");
    const refused = await second.submit();
    expect(refused.status).toBe(403);
    expect(refused.json<{ code: string }>().code).toBe("MOSTRA_REMOTE_LIMIT_REACHED");
    await operator.set({ limits: {} });
  }, 120_000);

  it("delivers events and meter batches at least once, with stable IDs across a restart", async () => {
    await operator.set({ events: "fail", metering: "fail" });
    const earlierAttempts = (await operator.calls("events.attempt")).length;
    const { answer: shared } = await share();
    const url = ok<{ url: string }>(shared).url;
    const page = await answer(url, "kept for the operator");
    const submitted = await page.submit();
    expect(submitted.status, submitted.body).toBe(200);
    const submissionId = submitted.json<{ id: string }>().id;
    // The operator refuses for now: the server keeps trying the oldest event, in order, under
    // the same ID each time.
    let tried: string[] = [];
    await eventually(
      async () => {
        tried = (await operator.calls("events.attempt"))
          .slice(earlierAttempts)
          .map((call) => String(call.payload["eventId"]));
        return tried.length >= 2;
      },
      30_000,
      `a retried event (data ${data})`,
    );
    expect(tried[1]).toBe(tried[0]);
    await eventually(
      async () => (await operator.calls("metering.attempt")).length >= 1,
      30_000,
      "a meter batch",
    );

    // A restart in the middle: what wasn't delivered is still there, under the same IDs.
    await stopServer(server);
    await start();
    await operator.set({ events: "ok", metering: "ok" });
    await eventually(
      async () =>
        (await operator.calls("events")).some(
          (call) =>
            call.payload["kind"] === "submission.accepted" &&
            (call.payload["payload"] as { submission: { id: string } }).submission.id ===
              submissionId,
        ),
      30_000,
      "the submission's event delivered after the restart",
    );
    const deliveredIds = (await operator.calls("events")).map((call) =>
      String(call.payload["eventId"]),
    );
    expect(deliveredIds).toContain(tried[0]);
    const delivered = (await operator.calls("events")).find(
      (call) =>
        call.payload["kind"] === "submission.accepted" &&
        (call.payload["payload"] as { submission: { id: string } }).submission.id === submissionId,
    ) as Call;
    expect(delivered.payload["routeId"]).toBe(routeOf(url));
    expect(String(delivered.payload["label"])).toMatch(/^[0-9a-hjkmnp-tv-z]{26}$/);
    const results = delivered.payload["payload"] as { submission: { id: string } };
    expect(results.submission.id).toBe(submissionId);

    await eventually(
      async () => (await operator.calls("metering")).length >= 1,
      30_000,
      "a meter batch delivered",
    );
    const counters = (await operator.calls("metering")).flatMap(
      (call) => call.payload["counters"] as { name: string; dimensions?: Record<string, string> }[],
    );
    const views = counters.filter((counter) => counter.name === "views");
    expect(views.length).toBeGreaterThan(0);
    for (const view of views) expect(view.dimensions?.["viewerKey"]).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(counters.some((counter) => counter.name === "submissions")).toBe(true);
    // Every batch ID delivered once is delivered under the ID it was first tried with.
    const firstTried = (await operator.calls("metering.attempt"))[0]?.payload["batchId"];
    expect((await operator.calls("metering")).map((call) => call.payload["batchId"])).toContain(
      firstTried,
    );
  }, 180_000);

  it("reads a pushed version, quarantines it on the operator's word, and releases it", async () => {
    await operator.set({ pushed: "quarantine" });
    const { answer: shared } = await share();
    const url = ok<{ url: string }>(shared).url;
    await eventually(
      async () => (await operator.calls("abuse.pushed")).length > 0,
      30_000,
      "the after-push hook",
    );
    const pushed = (await operator.calls("abuse.pushed")).at(-1) as Call;
    expect(pushed.payload["routeId"]).toBe(routeOf(url));
    expect(Number(pushed.payload["firstFileBytes"])).toBeGreaterThan(0);
    // Quarantined: no frame, the neutral "under review" answer, the data kept.
    await eventually(
      async () => {
        const browser = new Browser();
        try {
          await openLink(browser, url);
          return false;
        } catch (error) {
          return String(error).includes("MOSTRA_REMOTE_UNDER_REVIEW");
        }
      },
      15_000,
      "the quarantine",
    );
    await operator.set({ pushed: undefined });
    const released = await operator.handle("release", { routeId: routeOf(url) });
    expect(released.status, JSON.stringify(released.json)).toBe(200);
    await answer(url, "after the review");
  }, 120_000);

  it("sends the report control to `abuse.report` and holds `policy`'s chrome and expiry", async () => {
    await operator.set({
      policy: {
        footer: "Never enter passwords on pages sent to you.",
        afterSubmit: "Your agent can send pages like this.",
        interstitial: { kind: "external", message: "You are leaving for a page someone sent." },
      },
    });
    const { answer: shared } = await share();
    const url = ok<{ url: string }>(shared).url;
    const browser = new Browser();
    const opened = await openLink(browser, url);
    const api = `${new URL(url).pathname}/_mostra`;
    const ticket = await browser.fetchJson(opened.link.shell, `${api}/ticket`, {
      body: {},
      csrf: opened.shellCsrf,
    });
    const hosted = ticket.json<{
      hosted: {
        footer?: string;
        afterSubmit?: string;
        interstitial?: { kind: string };
        sender?: { name: string };
      };
    }>().hosted;
    expect(hosted.footer).toBe("Never enter passwords on pages sent to you.");
    expect(hosted.afterSubmit).toBe("Your agent can send pages like this.");
    expect(hosted.interstitial?.kind).toBe("external");
    expect(hosted.sender?.name).toBe("Ada");

    const reported = await browser.fetchJson(opened.link.shell, `${api}/report`, {
      body: { reason: "phishing", detail: "It asks for a bank password." },
      csrf: opened.shellCsrf,
    });
    expect(reported.status, reported.body).toBe(202);
    const report = (await operator.calls("abuse.report")).at(-1) as Call;
    expect(report.payload["routeId"]).toBe(routeOf(url));
    expect(report.payload["reason"]).toBe("phishing");

    // An idle expiry of one second: the link is revoked at its next use, 410.
    await operator.set({ policy: { idleExpiry: "1s" } });
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    const late = await browser.fetchJson(opened.link.shell, `${api}/ticket`, {
      body: {},
      csrf: opened.shellCsrf,
    });
    expect(late.status, late.body).toBe(410);
    await operator.set({ policy: {} });
  }, 120_000);

  it("counts a page's load time and errors where the operator's policy asks, once per session, keeping nothing (#167)", async () => {
    await operator.set({ metering: "ok", policy: { performance: { report: true } } });
    const { answer: shared } = await share();
    const url = ok<{ url: string }>(shared).url;
    const browser = new Browser();
    const opened = await openLink(browser, url);
    const api = `${new URL(url).pathname}/_mostra`;
    const ticket = await browser.fetchJson(opened.link.shell, `${api}/ticket`, {
      body: {},
      csrf: opened.shellCsrf,
    });
    const { hosted, version } = ticket.json<{
      hosted: { performance?: true };
      version: { id: string };
    }>();
    expect(hosted.performance).toBe(true);
    const send = (body: unknown) =>
      browser.fetchJson(opened.link.shell, `${api}/performance`, { body, csrf: opened.shellCsrf });
    // Malformed is refused; a report outside the bounds names nothing.
    expect((await send({ versionId: version.id, loadMs: -1, errors: 0 })).status).toBe(400);
    expect((await send({ versionId: version.id, loadMs: 320, errors: 2 })).status).toBe(204);
    // A second report of the same session counts nothing.
    expect((await send({ versionId: version.id, loadMs: 9_000, errors: 5 })).status).toBe(204);
    const counted = async () =>
      (await operator.calls("metering"))
        .flatMap(
          (call) =>
            call.payload["counters"] as {
              name: string;
              value: number;
              dimensions?: Record<string, string>;
            }[],
        )
        .filter((counter) => counter.name.startsWith("page."));
    await eventually(
      async () => (await counted()).some((counter) => counter.name === "page.errors"),
      30_000,
      "the page's report counted",
    );
    const pages = await counted();
    expect(pages.filter((counter) => counter.name === "page.loads")).toEqual([
      expect.objectContaining({ value: 1, dimensions: { versionId: version.id, bucket: "500" } }),
    ]);
    expect(pages.filter((counter) => counter.name === "page.errors")).toEqual([
      expect.objectContaining({ value: 2, dimensions: { versionId: version.id } }),
    ]);
    // Nothing of the viewer or the request travels with the counters.
    expect(JSON.stringify(pages)).not.toMatch(/viewerKey|127\.0\.0\.1|vwr_|vw_/);
    // Without the policy the shell is told nothing, and a report counts nothing.
    await operator.set({ policy: {} });
    const other = new Browser();
    const second = await openLink(other, url);
    const quiet = await other.fetchJson(second.link.shell, `${api}/ticket`, {
      body: {},
      csrf: second.shellCsrf,
    });
    expect(quiet.json<{ hosted: { performance?: true } }>().hosted.performance).toBeUndefined();
    const before = (await counted()).length;
    const ignored = await other.fetchJson(second.link.shell, `${api}/performance`, {
      body: { versionId: version.id, loadMs: 100, errors: 0 },
      csrf: second.shellCsrf,
    });
    expect(ignored.status).toBe(204);
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    expect((await counted()).length).toBe(before);
  }, 120_000);

  it("serves a host the operator supplies, mints links on it, and gives an unknown host nothing", async () => {
    const { answer: shared } = await share();
    const url = ok<{ url: string }>(shared).url;
    const routeId = routeOf(url);
    const home = String(
      (await operator.calls("limits")).find((call) => call.payload["home"] !== undefined)?.payload[
        "home"
      ],
    );
    const chosen = `survey.content.localhost:${port}`;
    const outside = `pages.acme.localhost:${port}`;
    await operator.set({
      routing: {
        [chosen]: { route: { home, routeId } },
        [outside]: { shell: { domain: outside, home } },
      },
      linkHost: outside,
    });
    // A link minted now goes on the operator's host, and opens there with its frames under the
    // operator's domain, framed only by its shells.
    const { answer: later } = await share();
    const minted = new URL(ok<{ url: string }>(later).url);
    expect(minted.host).toBe(outside);
    const browser = new Browser();
    const opened = await openLink(browser, minted.href);
    expect(new URL(opened.frameOrigin).host).toMatch(
      new RegExp(`^[0-9a-hjkmnp-tv-z]{26}\\.pages\\.acme\\.localhost:${port}$`),
    );
    expect(opened.page.header("content-security-policy")).toContain(
      `frame-ancestors 'self' http://${outside}`,
    );
    // The operator's domain serves only the routes of the home it was given for, and a host it
    // answers for is bound to that home forever.
    const recorded = (await operator.calls("routing.resolve")).map((call) => call.payload["host"]);
    expect(recorded).toContain(outside);
    const unknown = await send(port, `stranger.localhost:${port}`, `/a/${routeId}`);
    expect(unknown.status).toBe(421);
    const unknownLabel = await send(port, `nobody.content.localhost:${port}`, "/");
    expect(unknownLabel.status).toBe(421);
    // The chosen label shows the route's shell; another route's path there gets nothing.
    const page = await send(port, chosen, `/a/${routeId}`);
    expect(page.status, page.body).toBe(200);
    // Another route of the same home: the chosen host shows its one route only.
    const other = await send(port, chosen, `/a/${routeOf(minted.href)}`);
    expect(other.status).toBe(404);
    await operator.set({ routing: {}, linkHost: null });
  }, 120_000);

  it("pauses, suspends, revokes, drains and removes through the handle, and the owner can't undo an operator's pause", async () => {
    const { receipt, answer: shared } = await share();
    const url = ok<{ url: string; tokenId: string }>(shared).url;
    const routeId = routeOf(url);
    const artifact = { artifactId: receipt.artifactId };

    // The operator's pause: views keep working and say so, answers are refused with the draft
    // kept, and only the operator resumes it.
    const pausedByOperator = await operator.handle("pause", routeId, "Under review");
    expect(pausedByOperator.status, JSON.stringify(pausedByOperator.json)).toBe(200);
    const paused = await answer(url, "while paused");
    const refused = await paused.submit();
    expect(refused.status).toBe(423);
    expect(refused.json<{ code: string }>().code).toBe("MOSTRA_SUBMIT_PAUSED");
    const ticket = await paused.browser.fetchJson(
      paused.opened.link.shell,
      `${new URL(url).pathname}/_mostra/ticket`,
      { body: {}, csrf: paused.opened.shellCsrf },
    );
    expect(ticket.json<{ paused?: { by: string } }>().paused?.by).toBe("operator");
    const undo = await owner.client.call("artifact/pause", { artifact, paused: false }, 30_000);
    expect(JSON.stringify(undo.error)).toContain("MOSTRA_REMOTE_PAUSED_BY_OPERATOR");
    expect((await operator.handle("resume", routeId)).status).toBe(200);
    const after = await paused.submit();
    expect(after.status, after.body).toBe(200);

    // The owner's own pause, from its instance: the same refusal, and the owner resumes it.
    const own = ok<{ paused: boolean; by?: string }>(
      await owner.client.call(
        "artifact/pause",
        { artifact, paused: true, reason: "Closed" },
        30_000,
      ),
    );
    expect(own).toEqual({ paused: true, by: "owner" });
    const later = await answer(url, "owner paused");
    expect((await later.submit()).status).toBe(423);
    ok(await owner.client.call("artifact/pause", { artifact, paused: false }, 30_000));
    expect((await later.submit()).status).toBe(200);

    // A suspended home serves nothing, and comes back on resumeHome.
    const home = String(
      (await operator.calls("limits")).find((call) => call.payload["routeId"] === routeId)?.payload[
        "home"
      ],
    );
    expect((await operator.handle("suspendHome", home, "Terms")).status).toBe(200);
    const shellHost = new URL(url).host;
    const suspended = await send(port, shellHost, `/a/${routeId}`);
    expect(suspended.status).toBe(403);
    expect(suspended.body).toContain("MOSTRA_REMOTE_HOME_SUSPENDED");
    expect((await operator.handle("resumeHome", home)).status).toBe(200);
    expect((await send(port, shellHost, `/a/${routeId}`)).status).toBe(200);

    // A drained home answers "moving" until released.
    expect((await operator.handle("drainHome", home)).status).toBe(200);
    const moving = await send(port, shellHost, `/a/${routeId}`);
    expect(moving.status).toBe(503);
    expect(moving.body).toContain("MOSTRA_REMOTE_HOME_MOVING");
    expect((await operator.handle("releaseHome", home)).status).toBe(200);
    await eventually(
      async () => (await send(port, shellHost, `/a/${routeId}`)).status === 200,
      30_000,
      "the released home",
    );

    // A restore from a backup: the home rotates its incarnation before it answers anyone, and its
    // owner, meeting the new incarnation, records the regression once (FAILURE_MODEL §11.2).
    const regressions = async (): Promise<number> =>
      ok<{ events: unknown[] }>(
        await owner.client.call("events/read", { filter: { types: ["remote.regressed"] } }),
      ).events.length;
    const before = await regressions();
    expect((await operator.handle("restored", home)).status).toBe(200);
    await eventually(async () => (await regressions()) === before + 1, 60_000, "remote.regressed");
    expect((await send(port, shellHost, `/a/${routeId}`)).status).toBe(200);

    // Revoking: one link, then every link of the route.
    const second = ok<{ url: string; tokenId: string }>(
      await owner.client.call("share/start", { artifact, via: "remote" }, 60_000),
    );
    expect((await operator.handle("revokeLink", second.tokenId)).status).toBe(200);
    await expect(openLink(new Browser(), second.url)).rejects.toThrow(/410/);
    await answer(url, "the first link still works");
    const revoked = await operator.handle("revokeLinks", routeId);
    expect((revoked.json as { result: number }).result).toBeGreaterThanOrEqual(1);
    await expect(openLink(new Browser(), url)).rejects.toThrow(/410/);

    // Removal: the route is gone, its label is never served again.
    const label = new URL(
      (
        await openLink(
          new Browser(),
          ok<{ url: string }>(
            await owner.client.call("share/start", { artifact, via: "remote" }, 60_000),
          ).url,
        )
      ).frameOrigin,
    ).host;
    const removed = await operator.handle("remove", routeId);
    expect(removed.status, JSON.stringify(removed.json)).toBe(200);
    expect((await send(port, shellHost, `/a/${routeId}`)).status).toBe(404);
    expect((await send(port, label, "/")).status).toBe(421);
  }, 180_000);

  it("removing a hosted artifact removes its comments' crops, which show what its viewers answered (D183 item 4)", async () => {
    const { answer: shared } = await share();
    const url = ok<{ url: string }>(shared).url;
    const host = await connectTo(owner.daemon.status.socket as string);
    try {
      ok(
        await host.call(
          "mostra/initialize",
          initializeParams({ client: { name: "crop-host", version: "1" }, ports: ["capture"] }),
        ),
      );
      const browser = new Browser();
      const opened = await openLink(browser, url);
      const api = `${new URL(url).pathname}/_mostra/v/2026-10-15`;
      const threadId = ThreadId.create();
      const made = await browser.fetchJson(opened.link.shell, `${api}/review/threads`, {
        body: {
          viewId: opened.viewId,
          threadId,
          commentId: CommentId.create(),
          anchor: { rect: { x: 0, y: 0, width: 100, height: 40 } },
          text: "Remove me with the page.",
        },
        csrf: opened.shellCsrf,
      });
      expect(made.status, made.body).toBe(200);
      const call = await host.next(
        (message) => message.method === "port/capture.screenshot",
        30_000,
      );
      host.sendRaw(
        JSON.stringify({
          jsonrpc: "2.0",
          id: call.id,
          result: { png: CROP_PNG, width: 2, height: 1 },
        }),
      );
      const blobs = join(data, "homes", await homeOf(), "blobs");
      await eventually(
        async () => existsSync(blobs) && readdirSync(blobs).some((name) => name.endsWith(".png")),
        30_000,
        "the crop kept by the hosted home",
      );
      const removed = await operator.handle("remove", routeOf(url));
      expect(removed.status, JSON.stringify(removed.json)).toBe(200);
      expect(readdirSync(blobs).filter((name) => name.endsWith(".png"))).toEqual([]);
    } finally {
      host.close();
    }
  }, 120_000);

  /** The owner's hosted home, from the server's directory. */
  const homeOf = async (): Promise<string> => {
    const account = ok<{ links: { account: { id: string } }[] }>(
      await owner.client.call("remote/status", {}),
    ).links[0]?.account.id;
    const db = new Database(join(data, "server.sqlite"), { readonly: true, fileMustExist: true });
    try {
      return (
        db.prepare("SELECT id FROM home WHERE owner_account_id = ?").get(account) as { id: string }
      ).id;
    } finally {
      db.close();
    }
  };

  /** An MCP call over `/mcp` with a bearer token: its status and body. */
  const mcpCall = (bearer: string) =>
    send(port, `api.localhost:${port}`, "/mcp", {
      method: "POST",
      headers: {
        authorization: `Bearer ${bearer}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });

  it("lets a suspended home use /mcp no more than its pages (Fable review, 1)", async () => {
    const token = await mcpAccessToken(port, "Ada");
    expect((await mcpCall(token)).status).toBe(200);
    const home = await homeOf();
    expect((await operator.handle("suspendHome", home, "Terms")).status).toBe(200);
    const refused = await mcpCall(token);
    expect(refused.status).toBe(403);
    expect(refused.body).toContain("MOSTRA_REMOTE_HOME_SUSPENDED");
    expect((await operator.handle("resumeHome", home)).status).toBe(200);
    expect((await mcpCall(token)).status).toBe(200);
  }, 120_000);

  it("counts a page opened inline in a chat host as a view, as a browser's is (review finding R02-16)", async () => {
    await operator.set({ metering: "ok" });
    const { receipt, answer: shared } = await share();
    const url = ok<{ url: string }>(shared).url;
    const token = await mcpAccessToken(port, "Ada");
    // The inline page's first call: its view, opened through the app channel, as the account.
    const opened = await send(port, `api.localhost:${port}`, "/mcp", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "app_open", arguments: { artifactId: receipt.artifactId, url } },
      }),
    });
    expect(opened.status, opened.body).toBe(200);
    expect(opened.body).toContain('"session"');
    await eventually(
      async () =>
        (await operator.calls("metering"))
          .flatMap((call) => call.payload["counters"] as { name: string; artifactId?: string }[])
          .some((counter) => counter.name === "views" && counter.artifactId === receipt.artifactId),
      30_000,
      "the inline view counted",
    );
  }, 120_000);

  it("suspends an account on the operator's word: its MCP calls, refreshes and binding (Fable review, 6)", async () => {
    const token = await mcpAccessToken(port, "Ada");
    expect((await mcpCall(token)).status).toBe(200);
    const account = ok<{ links: { account: { id: string } }[] }>(
      await owner.client.call("remote/status", {}),
    ).links[0]?.account.id as string;
    expect(account).toBe("op:ada");
    await operator.set({ statuses: { [account]: "suspended" } });
    // The owner is told no for now, never signed out: its refresh token stays good, so it comes
    // back by itself once the operator lifts the suspension (second Fable review, 1).
    const states = new Set<string>();
    const sampling = setInterval(() => {
      void owner.client.call("remote/status", {}).then((answer) => {
        const state = (answer.result as { links?: { state: string }[] } | undefined)?.links?.[0]
          ?.state;
        if (state !== undefined) states.add(state);
      });
    }, 200);
    // Asked within the recheck bound, then refused everywhere the account acts.
    await eventually(async () => (await mcpCall(token)).status === 403, 10_000, "/mcp refused");
    await eventually(
      async () =>
        ok<{ links: { state: string }[] }>(await owner.client.call("remote/status", {})).links[0]
          ?.state !== "connected",
      30_000,
      "the binding closed",
    );
    expect((await operator.calls("accounts.status")).length).toBeGreaterThan(0);
    // Long enough for the owner to redial and refresh while suspended.
    await new Promise((resolve) => setTimeout(resolve, 4_000));
    clearInterval(sampling);
    expect([...states]).not.toContain("signed-out");
    // The operator lifts it: the account acts again, and the owner's binding comes back.
    await operator.set({ statuses: {} });
    await eventually(async () => (await mcpCall(token)).status === 200, 10_000, "/mcp again");
    await eventually(
      async () =>
        ok<{ links: { state: string }[] }>(await owner.client.call("remote/status", {})).links[0]
          ?.state === "connected",
      90_000,
      "the binding back",
    );
  }, 180_000);

  it("approves a device code through the development form only as the operator resolves it (Fable review, 5)", async () => {
    const pending = async () => {
      const started = await postForm(port, "/oauth/device", { client_id: "mostra-cli" });
      return JSON.parse(started.body) as { device_code: string; user_code: string };
    };
    const poll = async (deviceCode: string) =>
      JSON.parse(
        (
          await postForm(port, "/oauth/token", {
            client_id: "mostra-cli",
            grant_type: "urn:ietf:params:oauth:grant-type:device_code",
            device_code: deviceCode,
          })
        ).body,
      ) as { error?: string };
    const approve = (userCode: string, name: string) =>
      postForm(
        port,
        "/device",
        { user_code: userCode, name, provider: "dev", decision: "approve" },
        { origin: `http://api.localhost:${port}` },
      );
    // A made-up code resolves nobody: the operator isn't asked and no account is made (second
    // Fable review, 5).
    const resolvedBefore = (await operator.calls("accounts.resolve")).length;
    const madeUp = await approve("ZZZZ-ZZZZ", "Nobody");
    expect(madeUp.status).toBe(400);
    expect((await operator.calls("accounts.resolve")).length).toBe(resolvedBefore);
    // The operator refuses this person: the form links nothing.
    await operator.set({ accounts: { mallory: { refused: { message: "Not on this server." } } } });
    const refused = await pending();
    const answer = await approve(refused.user_code, "Mallory");
    expect(answer.status).toBe(403);
    expect(answer.body).toContain("Not on this server.");
    expect((await poll(refused.device_code)).error).toBe("authorization_pending");
    // While the operator supplies providers of its own, the page offers no development form, and
    // a post of one is refused too.
    await operator.set({
      accounts: {},
      providers: [{ id: "acme", label: "Acme SSO", behaviour: "ok" }],
    });
    const hidden = await pending();
    expect((await approve(hidden.user_code, "Grace")).status).toBe(400);
    expect((await poll(hidden.device_code)).error).toBe("authorization_pending");
    await operator.set({ providers: [] });
  }, 60_000);

  it("offers no page sign-in on a host the operator supplies, and refuses one started there (AJ-28)", async () => {
    const home = await homeOf();
    const outside = `pages.tenant.localhost:${port}`;
    await operator.set({
      routing: { [outside]: { shell: { domain: outside, home } } },
      linkHost: outside,
    });
    try {
      const { answer: shared } = await share();
      const url = ok<{ url: string }>(shared).url;
      expect(new URL(url).host).toBe(outside);
      const browser = new Browser();
      const link = new URL(url);
      const api = `${link.pathname}/_mostra`;
      const shell = `${link.protocol}//${link.host}`;
      const exchange = await browser.fetchJson(shell, `${api}/session`, {
        body: { token: link.hash.slice("#t=".length) },
      });
      expect(exchange.status, exchange.body).toBe(200);
      browser.shells.set(`${shell}${link.pathname}`, exchange.json<{ session: string }>().session);
      const csrf = exchange.json<{ csrf: string }>().csrf;
      const ticket = await browser.fetchJson(shell, `${api}/ticket`, { body: {}, csrf });
      expect(ticket.status, ticket.body).toBe(200);
      expect(ticket.json<{ hosted?: { signIn?: boolean } }>().hosted?.signIn).toBe(false);
      const started = await browser.fetchJson(shell, `${api}/session/signin/start`, {
        body: { challenge: "c".repeat(43) },
        csrf,
      });
      expect(started.status).toBe(403);
      expect(started.body).toContain("MOSTRA_HYGIENE_ORIGIN_REFUSED");
      // Nor does the authorization server take that host's shell as one of its own clients.
      const authorize = await send(
        port,
        `api.localhost:${port}`,
        `/oauth/authorize?${new URLSearchParams({
          response_type: "code",
          client_id: `http://${outside}/_mostra/signin`,
          redirect_uri: `http://${outside}/_mostra/signin`,
          code_challenge: "c".repeat(43),
          code_challenge_method: "S256",
          state: "s",
        })}`,
      );
      expect(authorize.status).toBe(400);
      expect(authorize.headers["location"]).toBeUndefined();
    } finally {
      await operator.set({ routing: {}, linkHost: null });
    }
    // On the server's own domain, the same kind of page offers it.
    const { answer: own } = await share();
    const ownLink = new URL(ok<{ url: string }>(own).url);
    expect(ownLink.host).toBe(`content.localhost:${port}`);
    const browser = new Browser();
    const shell = `${ownLink.protocol}//${ownLink.host}`;
    const api = `${ownLink.pathname}/_mostra`;
    const exchange = await browser.fetchJson(shell, `${api}/session`, {
      body: { token: ownLink.hash.slice("#t=".length) },
    });
    browser.shells.set(`${shell}${ownLink.pathname}`, exchange.json<{ session: string }>().session);
    const ticket = await browser.fetchJson(shell, `${api}/ticket`, {
      body: {},
      csrf: exchange.json<{ csrf: string }>().csrf,
    });
    expect(ticket.json<{ hosted?: { signIn?: boolean } }>().hosted?.signIn).toBe(true);
  }, 120_000);

  it("links no instance for an operator's key used on /mcp first (Fable review, 3)", async () => {
    const key = "op-key-bob-3a9c7e1f5d2b8a4c6e0f";
    await operator.set({
      credentials: { [key]: { account: "op:bob", scope: ["mostra"], subject: "laptop" } },
    });
    expect((await mcpCall(key)).status).toBe(200);
    const links = (): { id: string; is_default: number }[] => {
      const db = new Database(join(data, "server.sqlite"), { readonly: true, fileMustExist: true });
      try {
        return db
          .prepare("SELECT id, is_default FROM instance_link WHERE account_id = ?")
          .all("op:bob") as { id: string; is_default: number }[];
      } finally {
        db.close();
      }
    };
    expect(links()).toEqual([]);
    // Its binding links one, never the account's default (MT-08): a machine an operator's key
    // links builds no chat app's pages.
    const cell = new GatewayHome();
    await cell.start({ env: ownerEnv(port) });
    try {
      const linked = ok<{ instanceId: string; default: boolean }>(
        await cell.client.call("remote/link", { server: `http://api.localhost:${port}`, key }),
      );
      expect(linked.default).toBe(false);
      expect(links()).toEqual([{ id: linked.instanceId, is_default: 0 }]);
    } finally {
      await cell.stop();
    }
  }, 120_000);

  it("finishes a removal cut off between the home's ledger and the directory (Fable review, 4)", async () => {
    await stopServer(server);
    await start({ MOSTRA_TEST_FAULTS: "remove:after-purge:throw-once" });
    const shared = await share();
    const url = ok<{ url: string }>(shared.answer).url;
    const routeId = routeOf(url);
    const shellHost = new URL(url).host;
    const directory = () =>
      new Database(join(data, "server.sqlite"), { readonly: true, fileMustExist: true });
    const routeRow = () => {
      const db = directory();
      try {
        return db
          .prepare("SELECT id, home_id, label FROM artifact_route WHERE id = ?")
          .get(routeId) as { id: string; home_id: string; label: string } | undefined;
      } finally {
        db.close();
      }
    };
    const before = routeRow();
    expect(before).toBeDefined();
    // Cut off after the home's purge: the route serves nothing meanwhile.
    expect((await operator.handle("remove", routeId)).status).not.toBe(200);
    expect((await send(port, shellHost, `/a/${routeId}`)).status).toBe(404);
    // The next call finishes it from the recorded plan: the route and its links' index go, and its
    // label stays issued, never to be given again.
    expect((await operator.handle("remove", routeId)).status).toBe(200);
    expect(routeRow()).toBeUndefined();
    const db = directory();
    try {
      expect(
        (
          db.prepare("SELECT COUNT(*) AS n FROM hosted_token WHERE route_id = ?").get(routeId) as {
            n: number;
          }
        ).n,
      ).toBe(0);
      expect(
        db.prepare("SELECT 1 FROM label_issued WHERE label = ?").get(before?.label),
      ).toBeDefined();
    } finally {
      db.close();
    }
    await stopServer(server);
    await start();
  }, 180_000);

  it("asks for the operator's identity providers at every sign-in, bounded, and checks what they name", async () => {
    const api = `http://api.localhost:${port}`;
    const page = async (): Promise<string> =>
      (await new ApiBrowser(port, `api.localhost:${port}`).ask("GET", "/device")).body;
    expect(await page()).not.toContain("Acme SSO");
    // A provider the operator turns on is offered at the next sign-in, with no restart (D167).
    await operator.set({
      providers: [{ id: "acme", label: "Acme SSO", behaviour: "ok", who: "acme-person" }],
    });
    expect(await page()).toContain("Continue with Acme SSO");
    const who = new ApiBrowser(port, `api.localhost:${port}`);
    const toProvider = located(await who.ask("GET", "/signin/acme/start?next=/device"));
    expect(`${toProvider.origin}${toProvider.pathname}`).toBe(`${api}/signin/acme/callback`);
    const signedIn = located(await who.ask("GET", `${toProvider.pathname}${toProvider.search}`));
    expect(signedIn.pathname).toBe("/device");
    const resolved = (await operator.calls("accounts.resolve")).at(-1);
    expect(resolved?.payload["provider"]).toBe("acme");
    // An answer naming nobody signs nobody in.
    await operator.set({ providers: [{ id: "acme", label: "Acme SSO", behaviour: "bad" }] });
    const bad = new ApiBrowser(port, `api.localhost:${port}`);
    const back = located(await bad.ask("GET", "/signin/acme/start?next=/device"));
    const refused = await bad.ask("GET", `${back.pathname}${back.search}`);
    expect(refused.status).toBe(400);
    expect(bad.jar.has("mostra-signin")).toBe(false);
    // A provider that never answers is given up on inside the authorization server's 10 s.
    await operator.set({ providers: [{ id: "acme", label: "Acme SSO", behaviour: "hang" }] });
    const started = Date.now();
    const hung = await new ApiBrowser(port, `api.localhost:${port}`).ask(
      "GET",
      "/signin/acme/start?next=/device",
    );
    expect(hung.status).toBe(503);
    expect(Date.now() - started).toBeLessThan(10_000);
    // A provider's own words for its button (an operator's request 19): exactly them, linking to its
    // start; one without reads "Continue with" its label; words the page can't show aren't used.
    // No line about passwords on the sign-in page or the device page.
    await operator.set({
      providers: [
        { id: "email", label: "email", button: "Log in with email", behaviour: "ok" },
        { id: "acme", label: "Acme SSO", behaviour: "ok" },
        { id: "odd", label: "Odd", button: "x".repeat(65), behaviour: "ok" },
        // Words that show nothing, and a label read backwards: never on the page (the review of
        // #357, findings 3 and 4).
        { id: "blank", label: "Blank", button: "\u2800\u2800", behaviour: "ok" },
        { id: "filler", label: "\u3164", behaviour: "ok" },
        { id: "reversed", label: "\u202eBUHtiG", behaviour: "ok" },
      ],
    });
    const words = await page();
    expect(words).toContain("Continue with Blank");
    expect(words).not.toContain("\u2800");
    expect(words).toContain("Continue with filler");
    expect(words).toContain("Continue with reversed");
    expect(words).not.toContain("\u202e");
    // Each refusal is logged by the provider's ID, never its words (finding 6).
    const log = server.stderr();
    for (const id of ["odd", "blank"]) {
      expect(log).toMatch(new RegExp(`signin\\.button_refused[^\\n]*"provider":"${id}"`));
    }
    for (const id of ["filler", "reversed"]) {
      expect(log).toMatch(new RegExp(`signin\\.label_refused[^\\n]*"provider":"${id}"`));
    }
    expect(log).not.toContain("x".repeat(65));
    expect(words).toMatch(
      /href="\/signin\/email\/start\?next=[^"]*"[^>]*>(?:<[^>]+>)*\s*Log in with email\s*</,
    );
    expect(words).not.toContain("Continue with email");
    expect(words).toContain("Continue with Acme SSO");
    expect(words).toContain("Continue with Odd");
    expect(words).not.toContain("x".repeat(65));
    expect(words).not.toMatch(/password/i);
    // Turned off, it's gone at once.
    await operator.set({ providers: [] });
    expect(await page()).not.toContain("Acme SSO");
    expect(
      (await new ApiBrowser(port, `api.localhost:${port}`).ask("GET", "/signin/acme/start")).status,
    ).toBe(404);
  }, 60_000);

  it("sends a person to the operator's first sign-in step and resumes there, once", async () => {
    const api = `http://api.localhost:${port}`;
    await operator.set({
      accounts: { grace: { step: { url: "https://operator.example/welcome" } } },
    });
    const redirect = "https://client.example/callback";
    const clientId = await register(port, redirect, "Step test client");
    const who = new ApiBrowser(port, `api.localhost:${port}`);
    const { challenge } = pkce();
    const first = await who.ask("GET", authorizeUrl(api, clientId, redirect, challenge));
    // The provider names Grace; the operator asks for a step first, on its own origin.
    const step = await signIn(who, first, "Grace");
    expect(step.origin).toBe("https://operator.example");
    const back = new URL(step.searchParams.get("mostra_return") as string);
    expect(`${back.origin}${back.pathname}`).toBe(`${api}/signin/return`);
    expect(back.searchParams.get("step")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // The browser's own sign-in cookie, kept to try the return again after it was used.
    const flow = [...who.jar].find(([name]) => name.includes("flow")) as [string, string];
    expect(flow).toBeDefined();
    // The person does what the step asks; the operator now answers with the account.
    await operator.set({ accounts: { grace: { account: "op:grace", status: "active" } } });
    const resumed = located(await who.ask("GET", `${back.pathname}${back.search}`));
    expect(resumed.pathname).toBe("/oauth/authorize/continue");
    const asked = (await operator.calls("accounts.resolve")).filter(
      (call) => call.payload["subject"] === "grace",
    );
    expect(asked).toHaveLength(2);
    // A step's return is single-use, even in the browser that started it with its cookie back,
    // and bound to that browser: another browser holding the link gets nothing.
    who.jar.set(flow[0], flow[1]);
    const again = await who.ask("GET", `${back.pathname}${back.search}`);
    expect(again.status).toBe(400);
    const stranger = new ApiBrowser(port, `api.localhost:${port}`);
    expect((await stranger.ask("GET", `${back.pathname}${back.search}`)).status).toBe(400);
    await operator.set({ accounts: {} });
  }, 60_000);

  it("links an always-on instance with an operator-issued key on /host, /files and /mcp, and counts MCP calls by client", async () => {
    const api = `http://api.localhost:${port}`;
    const key = "op-key-7f3c2a9e5b1d4c8a6e0f2b3d";
    await operator.set({
      credentials: { [key]: { account: "op:ada", scope: ["mostra"], subject: "cell-1" } },
    });
    const cell = new GatewayHome();
    await cell.start({ env: ownerEnv(port) });
    try {
      // A key the operator didn't issue links nothing.
      const refused = await cell.client.call("remote/link", {
        server: api,
        key: "op-key-not-issued-by-the-operator-0000",
      });
      expect(
        (refused as { error?: { data?: { code?: string } } }).error?.data?.code,
        JSON.stringify(refused),
      ).toBe("MOSTRA_REMOTE_LOGIN_FAILED");
      // A machine an operator's key links is never the account's default (MT-08): asking for it
      // is refused, never silently ignored.
      const asked = await cell.client.call("remote/link", { server: api, key, default: true });
      expect(
        (asked as { error?: { data?: { code?: string } } }).error?.data?.code,
        JSON.stringify(asked),
      ).toBe("MOSTRA_HOST_INVALID_PARAMS");
      const linked = ok<{
        account: { id: string };
        instanceId: string;
        default: boolean;
      }>(await cell.client.call("remote/link", { server: api, key }));
      expect(linked.account.id).toBe("op:ada");
      expect(linked.instanceId).toMatch(/^lnk_/);
      expect(linked.default).toBe(false);
      await eventually(async () => {
        const links = ok<{ links: { state: string }[] }>(
          await cell.client.call("remote/status", {}),
        ).links;
        return links[0]?.state === "connected";
      }, 30_000);
      // The binding and the version files run on the key: the instance hosts a page.
      const dir = join(tempDir("op-key"), "single-mdx");
      cpSync(join(FIXTURES, "single-mdx"), dir, { recursive: true });
      const receipt = ok<{ artifactId: string }>(
        await cell.client.call(
          "artifact/publish",
          { source: { path: join(dir, "page.mdx") } },
          120_000,
        ),
      );
      const shared = ok<{ url: string }>(
        await cell.client.call(
          "share/start",
          { artifact: { artifactId: receipt.artifactId }, via: "remote" },
          60_000,
        ),
      );
      expect(new URL(shared.url).pathname).toMatch(/^\/a\/rte_/);
      const resources = (await operator.calls("accounts.authenticate")).map(
        (call) => call.payload["resource"],
      );
      expect(resources).toContain("host");
      expect(resources).toContain("files");
      // MCP takes the key too, and each call is counted under the client's `clientInfo` name.
      const client = new Client({ name: "acme-agent", version: "1.0.0" });
      await client.connect(
        new StreamableHTTPClientTransport(new URL(`${api}/mcp`), {
          requestInit: { headers: { Authorization: `Bearer ${key}` } },
          fetch: loopbackFetch,
        }),
      );
      // The model's thirteen, beside a page's own app-only tools (D175 item 5).
      const listed = (await client.listTools()).tools;
      expect(listed.filter((tool) => !tool.name.startsWith("app_")).length).toBe(13);
      await client.close();
      expect(
        (await operator.calls("accounts.authenticate")).map((call) => call.payload["resource"]),
      ).toContain("mcp");
      await eventually(async () => {
        const counters = (await operator.calls("metering")).flatMap(
          (call) =>
            call.payload["counters"] as { name: string; dimensions?: Record<string, string> }[],
        );
        return counters.some(
          (counter) =>
            counter.name === "mcp.calls" && counter.dimensions?.["client"] === "acme-agent",
        );
      }, 20_000);
      // The key is kept only in the home's owner-only credentials file: no ledger, log or other
      // file of the home holds it.
      const holding = readdirSync(cell.home.home, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name))
        .filter((file) => readFileSync(file).includes(key));
      expect(holding.map((file) => file.slice(cell.home.home.length))).toEqual([
        expect.stringMatching(/[\\/]keys[\\/]remote[\\/][^\\/]+\.json$/),
      ]);
      // The operator revokes the key: the binding closes within the bound, and stays closed.
      await operator.set({ credentials: {} });
      await eventually(async () => {
        const links = ok<{ links: { state: string }[] }>(
          await cell.client.call("remote/status", {}),
        ).links;
        return links[0]?.state !== "connected";
      }, 30_000);
    } finally {
      await operator.set({ credentials: {} });
      await cell.stop();
    }
  }, 240_000);

  /**
   * Publishes the MDX fixture with a line of its own, so its client build holds files no other
   * case's versions hold, under `once` per viewer, and shares it; `again` publishes a second
   * version of it (shared already, so pushed too).
   */
  const shareUnique = async (word: string) => {
    const dir = join(tempDir(`op-unique-${word}`), "single-mdx");
    cpSync(join(FIXTURES, "single-mdx"), dir, { recursive: true });
    const entry = join(dir, "page.mdx");
    const original = readFileSync(entry, "utf8");
    // A value of its own on the page, so its build's chunk is this version's alone.
    writeFileSync(
      entry,
      `${original}\nexport const marker = "${word}-${Date.now()}";\n\n{marker}\n`,
    );
    const receipt = ok<{ artifactId: string; versionId: string }>(
      await owner.client.call(
        "artifact/publish",
        { source: { path: entry }, policy: { policy: "once", scope: "per-viewer" } },
        120_000,
      ),
    );
    const url = ok<{ url: string }>(
      await owner.client.call(
        "share/start",
        { artifact: { artifactId: receipt.artifactId }, via: "remote" },
        60_000,
      ),
    ).url;
    const again = async (): Promise<{ versionId: string }> => {
      writeFileSync(
        entry,
        `${original}\nexport const marker = "${word}-again-${Date.now()}";\n\n{marker}\n`,
      );
      return ok<{ versionId: string }>(
        await owner.client.call(
          "artifact/publish",
          { source: { path: entry }, policy: { policy: "once", scope: "per-viewer" } },
          120_000,
        ),
      );
    };
    return { receipt, url, again };
  };

  it("names the version being pushed in `limits`' query, the same in every round of one push (MT-03)", async () => {
    const before = (await operator.calls("limits")).length;
    const { receipt, again } = await shareUnique("rounds");
    const pushes = async (operation: string) =>
      (await operator.calls("limits"))
        .slice(before)
        .filter(
          (call) =>
            call.payload["operation"] === operation &&
            call.payload["artifact"] === receipt.artifactId,
        );
    // Its client files were new to the home: the first round answered `missing`, the owner
    // uploaded them and pushed again, and each round asked about the same version.
    const rounds = await pushes("version.push");
    expect(rounds.length).toBeGreaterThanOrEqual(2);
    for (const round of rounds) expect(round.payload["versionId"]).toBe(receipt.versionId);
    const stored = await pushes("storage");
    expect(stored.length).toBe(rounds.length);
    for (const round of stored) {
      expect(round.payload["versionId"]).toBe(receipt.versionId);
      expect(Number(round.payload["quantity"])).toBeGreaterThan(0);
    }
    // And the output it names, the same in every round (MT-08): another output of the same
    // version is asked about as such.
    const outputs = new Set([...rounds, ...stored].map((call) => call.payload["outputDigest"]));
    expect(outputs.size).toBe(1);
    expect([...outputs][0]).toMatch(/^[0-9a-f]{64}$/);
    // A second version names its own.
    const second = await again();
    expect(second.versionId).not.toBe(receipt.versionId);
    await eventually(
      async () =>
        (await pushes("version.push")).some(
          (call) => call.payload["versionId"] === second.versionId,
        ),
      60_000,
      "the second version's push",
    );
  }, 180_000);

  it("refuses a fresh visit to a link idle past its idle expiry, and opens one used inside it (MT-03)", async () => {
    const { answer: shared } = await share();
    const url = ok<{ url: string }>(shared).url;
    await operator.set({ policy: { idleExpiry: "3s" } });
    // Viewed, then viewed again inside the idle time by another browser: it opens.
    await openLink(new Browser(), url);
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    await openLink(new Browser(), url);
    // Idle past it: a browser that never opened the link exchanges it for a session of its own,
    // and is still refused, since the link's last view is older than the idle time.
    await new Promise((resolve) => setTimeout(resolve, 3_500));
    const fresh = await openLink(new Browser(), url).then(
      () => "opened",
      (error: unknown) => String(error),
    );
    expect(fresh).toContain("ticket: 410");
    expect(fresh).toContain("MOSTRA_HYGIENE_TOKEN_REVOKED");
    // Revoked for good: an earlier browser is refused too.
    const later = await openLink(new Browser(), url).then(
      () => "opened",
      (error: unknown) => String(error),
    );
    expect(later).toContain("410");
    await operator.set({ policy: {} });
  }, 120_000);

  it("keeps a link in use past its idle time: an open page's activity counts, not only its views (MT-03)", async () => {
    const { answer: shared } = await share();
    const url = ok<{ url: string }>(shared).url;
    await operator.set({ policy: { idleExpiry: "3s" } });
    const page = await openPage(url);
    // The page stays open and in use for longer than the idle time, with no new view.
    for (let tick = 0; tick < 7; tick += 1) {
      expect((await page.poll()).status).toBe(200);
      await new Promise((resolve) => setTimeout(resolve, 700));
    }
    // Its next frame ticket (a reload, a version switch, D157's recovery) still opens.
    const { link, shellCsrf } = page.opened;
    const ticket = await page.browser.fetchJson(
      link.shell,
      `/a/${link.artifactId}/_mostra/ticket`,
      {
        body: {},
        csrf: shellCsrf,
      },
    );
    expect(ticket.status, ticket.body).toBe(200);
    await operator.set({ policy: {} });
  }, 120_000);

  it("meters the bytes a home holds, falling when a removal frees them (MT-03)", async () => {
    const home = await homeOf();
    const heldAfter = async (since: number): Promise<number | undefined> => {
      const batches = (await operator.calls("metering")).slice(since);
      const values = batches.flatMap((call) =>
        (call.payload["counters"] as { name: string; home?: string; value: number }[]).filter(
          (counter) => counter.name === "bytes.held" && counter.home === home,
        ),
      );
      return values.at(-1)?.value;
    };
    // What the home holds already (earlier cases' versions), once a window has said it.
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    const before = (await heldAfter(0)) ?? 0;
    const start = (await operator.calls("metering")).length;
    const { url } = await shareUnique("held");
    // The pushed version's files are held as well: a later window says more.
    let held = 0;
    await eventually(
      async () => {
        const value = await heldAfter(start);
        if (value === undefined) return false;
        held = value;
        return value > before;
      },
      30_000,
      `bytes.held above ${before} for the home`,
    );
    // Removing the route frees the files only it named: a later window reports less.
    const atRemoval = (await operator.calls("metering")).length;
    const removed = await operator.handle("remove", routeOf(url));
    expect(removed.status, JSON.stringify(removed.json)).toBe(200);
    await eventually(
      async () => {
        const value = await heldAfter(atRemoval);
        return value !== undefined && value < held;
      },
      30_000,
      `bytes.held below ${held} after the removal`,
    );
    // Uploads are still summed apart: `bytes.stored` counted the pushed files once.
    const stored = (await operator.calls("metering"))
      .slice(start)
      .flatMap((call) => call.payload["counters"] as { name: string; home?: string }[])
      .filter((counter) => counter.name === "bytes.stored" && counter.home === home);
    expect(stored.length).toBeGreaterThan(0);
  }, 180_000);
});
