/**
 * Between accounts (MT-08): what one account holds is refused to another, through every way in
 * (the binding, the hosted shell's routes, version files, a page's live channel, remote MCP): on
 * the binding and through MCP exactly as what doesn't exist, and at another account's route one
 * account's link and session count for nothing at all. A label once removed never serves anyone's
 * page again. (A route that was never issued answers 404 where an issued one asks for its link:
 * MT-08 files it, since a route's ID is 130 random bits a person learns only from its link.)
 */

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { artifactGetMethod, RpcError, resultsGetMethod } from "@mostra/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Browser, openLink } from "../../packages/runtime/test/browser-client.ts";
import { ok } from "../../packages/runtime/test/gateway-home.ts";
import { send } from "../../packages/runtime/test/server-support.ts";
import { REVISION, routeOf, shape, startWorld, tool, type World } from "./world.ts";

/** An ID of each kind that no one was ever given. */
const NOWHERE = {
  artifact: "art_01M8PQN0WHERE0000000000000",
  route: "rte_01M8PQN0WHERE0000000000000",
};

/** What a binding call answered: its refusal's code and words, IDs aside. */
async function refusal(call: Promise<unknown>): Promise<{ code: string; words: string }> {
  try {
    await call;
  } catch (error) {
    if (error instanceof RpcError) {
      return { code: error.diagnostic.code, words: shape(error.diagnostic.message) };
    }
    throw error;
  }
  throw new Error("the call was answered");
}

/** Every file under `dir`. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

describe("between accounts (MT-08)", () => {
  let world: World;

  beforeAll(async () => {
    world = await startWorld();
  }, 600_000);

  afterAll(async () => {
    await world?.stop();
  });

  it("refuses another account's artifact on the binding exactly as one that doesn't exist", async () => {
    const { ada, grace } = world;
    for (const method of [artifactGetMethod, resultsGetMethod] as const) {
      const theirs = await refusal(
        ada.desk.call(method as typeof artifactGetMethod, {
          artifact: { artifactId: grace.artifactId },
        }),
      );
      const none = await refusal(
        ada.desk.call(method as typeof artifactGetMethod, {
          artifact: { artifactId: NOWHERE.artifact },
        }),
      );
      expect(theirs, method.method).toEqual(none);
    }
    // The account's own artifact is its own.
    const own = await ada.desk.call(artifactGetMethod, {
      artifact: { artifactId: ada.artifactId },
    });
    expect(own.id).toBe(ada.artifactId);
  });

  it("takes one account's link at another account's route for no link at all", async () => {
    const { ada, grace, apex } = world;
    const at = async (secret: string) => {
      const answer = await new Browser().fetchJson(apex, `/a/${grace.routeId}/_mostra/session`, {
        body: { token: secret },
        // Each attempt from an address of its own: the guessing limit is per address (AJ-04).
        headers: { "x-forwarded-for": `198.51.100.${String(1 + Math.floor(Math.random() * 200))}` },
      });
      return { status: answer.status, body: shape(answer.body) };
    };
    const adas = await at(new URL(ada.url).hash.slice("#t=".length));
    expect(adas.status).toBe(401);
    // A well-formed secret no one was given: what Ada's real one is worth here.
    expect(adas).toEqual(await at("Z".repeat(26)));
    // A shell session one route gave is no session at another account's route.
    const browser = new Browser();
    await openLink(browser, ada.url);
    const session = browser.shells.get(`${apex}/a/${ada.routeId}`) as string;
    const ticket = (shellSession: string | undefined) =>
      send(world.port, new URL(apex).host, `/a/${grace.routeId}/_mostra/ticket`, {
        method: "POST",
        headers: {
          ...(shellSession !== undefined ? { "x-mostra-shell": shellSession } : {}),
          origin: apex,
          "content-type": "application/json",
        },
        body: "{}",
      });
    const crossed = await ticket(session);
    expect(crossed.status).toBe(401);
    const none = await ticket(undefined);
    expect({ status: crossed.status, body: shape(crossed.body) }).toEqual({
      status: none.status,
      body: shape(none.body),
    });
  });

  it("tells one account nothing of another account's version files, and takes none of them from it", async () => {
    const { ada, grace } = world;
    const graceClient = join(grace.owner.home.home, "versions", grace.versionId, "client");
    const bytes = readFileSync(filesUnder(graceClient)[0] as string);
    const theirs = createHash("sha256").update(bytes).digest("hex");
    const upload = (sha: string, body: Buffer) =>
      send(world.port, `api.localhost:${world.port}`, `/files/${sha}`, {
        method: "PUT",
        headers: {
          authorization: `Bearer ${ada.signedIn.accessToken}`,
          "content-type": "application/octet-stream",
        },
        body,
      });
    const held = await upload(theirs, bytes);
    const other = Buffer.from("a file no one named");
    const none = await upload(createHash("sha256").update(other).digest("hex"), other);
    expect(held.status).toBe(409);
    expect({ status: held.status, body: held.body }).toEqual({
      status: none.status,
      body: none.body,
    });
  });

  it("refuses another page's live channel and its events to a session of another page", async () => {
    const { ada, grace } = world;
    const browser = new Browser();
    const adaPage = await openLink(browser, ada.url);
    const gracePage = await openLink(new Browser(), grace.url);
    const adaSession = browser.frames.get(adaPage.frameOrigin) as string;
    const live = await send(
      world.port,
      new URL(gracePage.frameOrigin).host,
      `/_mostra/v/${REVISION}/live`,
      {
        method: "POST",
        headers: {
          "x-mostra-frame": adaSession,
          origin: gracePage.frameOrigin,
          "content-type": "application/json",
          "x-mostra-csrf": adaPage.frameCsrf,
        },
        body: JSON.stringify({ viewId: adaPage.viewId, keys: [{ key: "counter" }] }),
      },
    );
    expect([401, 403]).toContain(live.status);
    expect(live.body).not.toContain(grace.artifactId);
    const events = await send(
      world.port,
      new URL(gracePage.frameOrigin).host,
      `/_mostra/v/${REVISION}/events/poll?view=${adaPage.viewId}&wait=0`,
      { headers: { "x-mostra-frame": adaSession } },
    );
    expect([401, 403]).toContain(events.status);
    expect(events.body).not.toContain(grace.artifactId);
  });

  it("answers an MCP client about another account's artifact exactly as about one that doesn't exist", async () => {
    const { grace } = world;
    const client = await world.mcp("Ada");
    for (const name of ["artifact_results", "artifact_open"]) {
      const theirs = await tool(client, name, { artifact: grace.artifactId });
      const none = await tool(client, name, { artifact: NOWHERE.artifact });
      expect(theirs.isError, name).toBe(true);
      expect(shape(theirs.text), name).toBe(shape(none.text));
    }
  }, 180_000);

  it("never serves a removed artifact's label again, for anyone's page", async () => {
    const { grace, operator, apex } = world;
    const opened = await openLink(new Browser(), grace.url);
    const label = new URL(opened.frameOrigin).host;
    expect((await operator.handle("remove", grace.routeId)).status).toBe(200);
    const gone = await send(world.port, label, "/");
    expect(gone.status).toBe(421);
    const shell = await new Browser().fetchJson(apex, `/a/${grace.routeId}/_mostra/session`, {
      body: { token: new URL(grace.url).hash.slice(3) },
    });
    expect(shell.status).toBeGreaterThanOrEqual(400);
    // Shared again, the page gets a new route and label; the old ones stay dead.
    const shared = ok<{ url: string }>(
      await grace.owner.client.call(
        "share/start",
        { artifact: { artifactId: grace.artifactId }, via: "remote" },
        60_000,
      ),
    );
    expect(routeOf(shared.url)).not.toBe(grace.routeId);
    const again = await openLink(new Browser(), shared.url);
    expect(new URL(again.frameOrigin).host).not.toBe(label);
    expect((await send(world.port, label, "/")).status).toBe(421);
  }, 180_000);
});
