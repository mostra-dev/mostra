/**
 * What a page's actions take (MT-08): an action its page didn't open to anyone with the link takes
 * no one who isn't signed in or invited; a run asked for twice runs once; a paused page runs and
 * takes nothing (423). A real server, real owners, the runs relayed to them.
 */
import { artifactPauseMethod, MutationId, type RunState } from "@mostra/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ActionPage, resultOf } from "../../packages/runtime/test/action-page.ts";
import { Browser, openLink } from "../../packages/runtime/test/browser-client.ts";
import { REVISION, startWorld, type World } from "./world.ts";

describe("what a page's actions take (MT-08)", () => {
  let world: World;

  beforeAll(async () => {
    world = await startWorld();
  }, 600_000);

  afterAll(async () => {
    await world?.stop();
  });

  const visit = async (url: string): Promise<ActionPage> => {
    const browser = new Browser();
    return new ActionPage(browser, await openLink(browser, url));
  };

  it("refuses an action its page didn't open to anyone with the link to a viewer no one named", async () => {
    // Grace's page keeps its actions for people who signed in or were invited (the default).
    const anonymous = await visit(world.grace.url);
    const run = await anonymous.run("actions.ts#echo", ["anyone"]);
    expect(run.status).toBe(403);
    expect(run.body).toContain("MOSTRA_REMOTE_SIGN_IN_REQUIRED");
    const call = await anonymous.call("actions.ts#echo", ["anyone"]);
    expect(call.status).toBe(403);
    expect(call.body).toContain("MOSTRA_REMOTE_SIGN_IN_REQUIRED");
    // A person she invited runs it.
    const invited = await world.grace.mint({ viewer: { ref: "hedy", name: "Hedy" } });
    const hedy = await visit(invited.url);
    const ran = await hedy.run("actions.ts#echo", ["invited"]);
    expect(ran.status, ran.body).toBe(200);
    expect((await hedy.settled(ran.json<RunState>().runId, 60_000)).status).toBe("succeeded");
  }, 180_000);

  it("runs a run asked for twice once, whoever asks again", async () => {
    // Ada's page opens its actions to anyone with the link.
    const first = await visit(world.ada.url);
    const second = await visit(world.ada.url);
    const asked = await first.run("actions.ts#echo", ["once"], "approve");
    expect(asked.status, asked.body).toBe(200);
    const runId = asked.json<RunState>().runId;
    const again = await second.run("actions.ts#echo", ["twice"], "approve");
    expect(again.status, again.body).toBe(200);
    expect(again.json<RunState>().runId).toBe(runId);
    // The same request sent again (its client key) is the same run too.
    const repeated = await first.run("actions.ts#echo", ["once"], undefined, "ck-repeat-0001");
    const repeatedAgain = await first.run("actions.ts#echo", ["once"], undefined, "ck-repeat-0001");
    expect(repeatedAgain.json<RunState>().runId).toBe(repeated.json<RunState>().runId);
    const settled = await first.settled(runId, 60_000);
    expect(settled.status).toBe("succeeded");
    // It ran with the first request's arguments: the second only joined it.
    expect(await resultOf(settled)).toMatchObject({ args: ["once"] });
  }, 180_000);

  it("refuses runs and answers on a paused page with 423, and takes them again once resumed", async () => {
    const { ada } = world;
    const page = await visit(ada.url);
    await ada.desk.call(artifactPauseMethod, {
      artifact: { artifactId: ada.artifactId },
      paused: true,
      reason: "Checking it over",
    });
    try {
      const run = await page.run("actions.ts#echo", ["while paused"]);
      expect(run.status).toBe(423);
      expect(run.body).toContain("MOSTRA_ACTION_PAUSED");
      const call = await page.call("actions.ts#echo", ["while paused"]);
      expect(call.status).toBe(423);
      const written = await page.browser.fetchJson(
        page.opened.frameOrigin,
        `/_mostra/v/${REVISION}/fields`,
        {
          body: {
            mutationId: MutationId.create(),
            scope: "viewer",
            baseRevision: "0",
            viewId: page.opened.viewId,
            ops: [{ id: "note", value: "kept while paused" }],
          },
          csrf: page.opened.frameCsrf,
        },
      );
      // A person's typing is kept; the answer waits.
      expect(written.status, written.body).toBe(200);
      const submitted = await page.browser.fetchJson(
        page.opened.link.shell,
        `/a/${page.opened.link.artifactId}/_mostra/v/${REVISION}/submit`,
        {
          body: {
            viewId: page.opened.viewId,
            expectedRevision: written.json<{ revision: string }>().revision,
          },
          csrf: page.opened.shellCsrf,
        },
      );
      expect(submitted.status).toBe(423);
      expect(submitted.body).toContain("MOSTRA_SUBMIT_PAUSED");
    } finally {
      await ada.desk.call(artifactPauseMethod, {
        artifact: { artifactId: ada.artifactId },
        paused: false,
      });
    }
    const resumed = await page.run("actions.ts#echo", ["resumed"]);
    expect(resumed.status, resumed.body).toBe(200);
  }, 180_000);
});
