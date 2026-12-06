/**
 * What a link lets its holder do (MT-08): no more than its scopes, as no one but the person it was
 * made for, on no version but those it allows, for no longer than its lifetime or its owner allows,
 * and through no route or label but its own. A real server and Ada's page, links minted on her
 * desk as an owner's tools do.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  CommentId,
  MutationId,
  resultsListMethod,
  ThreadId,
  viewRevokeMethod,
  viewRotateMethod,
} from "@mostra/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ActionPage } from "../../packages/runtime/test/action-page.ts";
import { Browser, type Opened, openLink } from "../../packages/runtime/test/browser-client.ts";
import { ok } from "../../packages/runtime/test/gateway-home.ts";
import { send } from "../../packages/runtime/test/server-support.ts";
import { eventually } from "../../packages/runtime/test/support.ts";
import { REVISION, startWorld, type World } from "./world.ts";

/** The page's answer to `note`, then the shell's Submit; resolves with the Submit's answer. */
async function answer(browser: Browser, opened: Opened, note: string) {
  const written = await browser.fetchJson(opened.frameOrigin, `/_mostra/v/${REVISION}/fields`, {
    body: {
      mutationId: MutationId.create(),
      scope: "viewer",
      baseRevision: "0",
      viewId: opened.viewId,
      ops: [{ id: "note", value: note }],
    },
    csrf: opened.frameCsrf,
  });
  const submitted = await browser.fetchJson(
    opened.link.shell,
    `/a/${opened.link.artifactId}/_mostra/v/${REVISION}/submit`,
    {
      body: {
        viewId: opened.viewId,
        expectedRevision:
          written.status === 200 ? written.json<{ revision: string }>().revision : "0",
      },
      csrf: opened.shellCsrf,
    },
  );
  return { written, submitted };
}

describe("what a link lets its holder do (MT-08)", () => {
  let world: World;

  beforeAll(async () => {
    world = await startWorld();
    // A second version of Ada's page, so a link can name the first alone.
    const { ada } = world;
    const dir = ada.dir;
    writeFileSync(join(dir, "second.ts"), "export const second = 2;\n");
    ok(await ada.owner.client.call("artifact/publish", { source: { path: dir } }, 240_000));
    await eventually(async () => {
      const status = ok<{ links: { pendingPushes: number }[] }>(
        await ada.owner.client.call("remote/status", {}),
      );
      return status.links[0]?.pendingPushes === 0;
    }, 60_000);
  }, 600_000);

  afterAll(async () => {
    await world?.stop();
  });

  it("lets a view-only link submit, comment and run nothing, and read no one else's answer", async () => {
    const { ada } = world;
    // Someone with the page's ordinary link answers first.
    const other = new Browser();
    const answered = await answer(
      other,
      await openLink(other, ada.url),
      "the other person's secret",
    );
    expect(answered.submitted.status, answered.submitted.body).toBe(200);

    const viewOnly = await ada.mint({ scopes: ["view"] });
    const browser = new Browser();
    const opened = await openLink(browser, viewOnly.url);
    expect(opened.page.status).toBe(200);
    const mine = await answer(browser, opened, "mine");
    expect(mine.written.status).toBe(403);
    expect(mine.submitted.status).toBe(403);
    const thread = await browser.fetchJson(
      opened.link.shell,
      `/a/${opened.link.artifactId}/_mostra/v/${REVISION}/review/threads`,
      {
        body: {
          viewId: opened.viewId,
          threadId: ThreadId.create(),
          commentId: CommentId.create(),
          anchor: {
            rect: { x: 1, y: 1, width: 10, height: 10 },
            viewport: { width: 1280, height: 800, dpr: 1 },
          },
          text: "A comment the link may not make",
        },
        csrf: opened.shellCsrf,
      },
    );
    expect(thread.status).toBe(403);
    const run = await new ActionPage(browser, opened).run("actions.ts#echo", ["run"]);
    expect(run.status).toBe(403);
    const call = await new ActionPage(browser, opened).call("actions.ts#echo", ["call"]);
    expect(call.status).toBe(403);
    // What the page reads holds nothing of the other person's answer.
    const seen = await new ActionPage(browser, opened).poll(undefined, 0);
    expect(seen.status).toBe(200);
    expect(seen.body).not.toContain("the other person's secret");
  }, 120_000);

  it("acts as the person a link was made for, and as no one else", async () => {
    const { ada } = world;
    const bos = await ada.mint({ viewer: { ref: "bo", name: "Bo Diaz" } });
    const browser = new Browser();
    const opened = await openLink(browser, bos.url);
    // Naming oneself otherwise changes nothing of who the link is.
    await browser.fetchJson(
      opened.link.shell,
      `/a/${opened.link.artifactId}/_mostra/session/name`,
      {
        body: { name: "Cy Young" },
        csrf: opened.shellCsrf,
      },
    );
    const done = await answer(browser, opened, "Bo's answer");
    expect(done.submitted.status, done.submitted.body).toBe(200);
    const listed = await ada.desk.call(resultsListMethod, {
      artifact: { artifactId: ada.artifactId },
    });
    const results = listed.results as unknown as {
      answers: Record<string, unknown>;
      submission?: { viewer?: Record<string, unknown> };
    }[];
    const bo = results.find((result) => result.answers["note"] === "Bo's answer");
    expect(bo?.submission?.viewer).toMatchObject({ ref: "bo" });
    expect(JSON.stringify(bo?.submission?.viewer)).not.toContain("Cy Young");
  }, 120_000);

  it("opens only the versions a link allows", async () => {
    const { ada } = world;
    const first = await ada.mint({ version: 1 });
    const browser = new Browser();
    await openLink(browser, first.url, 1);
    await expect(openLink(new Browser(), first.url, 2)).rejects.toThrow(/ticket: 403/);
    // The page's ordinary link opens either.
    await openLink(new Browser(), ada.url, 1);
    await openLink(new Browser(), ada.url, 2);
  }, 120_000);

  it("refuses a short-lived link on the server once its time is up", async () => {
    const { ada } = world;
    const brief = await ada.mint({ ttl: "3s" });
    const early = new Browser();
    const opened = await openLink(early, brief.url);
    await new Promise((resolve) => setTimeout(resolve, 4_000));
    await expect(openLink(new Browser(), brief.url)).rejects.toThrow(/exchange: 410/);
    // The session it opened ends with it.
    const ticket = await early.fetchJson(
      opened.link.shell,
      `/a/${opened.link.artifactId}/_mostra/ticket`,
      {
        body: {},
        csrf: opened.shellCsrf,
      },
    );
    expect(ticket.status).toBe(410);
  }, 120_000);

  it("ends a revoked link's shell sessions and open frames at once, and leaves a rotated secret dead everywhere", async () => {
    const { ada } = world;
    const minted = await ada.mint();
    const browser = new Browser();
    const opened = await openLink(browser, minted.url);
    await ada.desk.call(viewRevokeMethod, { tokenId: minted.tokenId });
    const ticket = await browser.fetchJson(
      opened.link.shell,
      `/a/${opened.link.artifactId}/_mostra/ticket`,
      {
        body: {},
        csrf: opened.shellCsrf,
      },
    );
    expect(ticket.status).toBe(410);
    const write = await answer(browser, opened, "after the revocation");
    expect(write.written.status).toBe(410);
    await expect(openLink(new Browser(), minted.url)).rejects.toThrow(/exchange: 410/);

    const rotating = await ada.mint();
    const before = new Browser();
    const old = await openLink(before, rotating.url);
    const rotated = await ada.desk.call(viewRotateMethod, { tokenId: rotating.tokenId });
    await expect(openLink(new Browser(), rotating.url)).rejects.toThrow(/exchange: 4\d\d/);
    const stale = await before.fetchJson(
      old.link.shell,
      `/a/${old.link.artifactId}/_mostra/ticket`,
      {
        body: {},
        csrf: old.shellCsrf,
      },
    );
    expect(stale.status).toBeGreaterThanOrEqual(400);
    await openLink(new Browser(), rotated.url);
  }, 120_000);

  it("binds a frame ticket to its route and label, and spends it once", async () => {
    const { ada, grace } = world;
    const browser = new Browser();
    const opened = await openLink(browser, ada.url);
    const ticketOf = async () =>
      browser
        .fetchJson(opened.link.shell, `/a/${opened.link.artifactId}/_mostra/ticket`, {
          body: {},
          csrf: opened.shellCsrf,
        })
        .then((answer) => answer.json<{ src: string }>().src);
    // Grace's page's label, with a ticket Ada's route gave.
    const graceLabel = (await openLink(new Browser(), grace.url)).frameOrigin;
    const ticket = new URL(await ticketOf()).hash.slice(3);
    const elsewhere = await new Browser().fetchJson(graceLabel, "/_mostra/enter", {
      body: { ticket },
    });
    expect(elsewhere.status).toBeGreaterThanOrEqual(400);
    // At its own label it enters once, and never again.
    const own = new URL(await ticketOf()).hash.slice(3);
    const entered = await new Browser().fetchJson(opened.frameOrigin, "/_mostra/enter", {
      body: { ticket: own },
    });
    expect(entered.status).toBe(200);
    const again = await new Browser().fetchJson(opened.frameOrigin, "/_mostra/enter", {
      body: { ticket: own },
    });
    expect(again.status).toBeGreaterThanOrEqual(400);
    // A label serves its page to a frame session of its own only.
    const bare = await send(world.port, new URL(opened.frameOrigin).host, "/");
    expect(bare.status).toBe(401);
  }, 120_000);
});
