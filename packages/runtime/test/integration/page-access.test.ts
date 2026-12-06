/**
 * Page access against an adversary (MT-08; the page-access advisory, extending HY-08's, HY-09's,
 * RM-09's and AC-'s rows). A real `mostra-runtime server` behind a trusted proxy (so each request
 * names its client's address), the fixture operator module, and a real owner daemon:
 *
 * - wrong secrets from one address hold back that address only: a visitor elsewhere with the right
 *   link opens the page (AJ-04);
 * - a failed relayed run tells the page its message, never the owner's stack (AJ-25);
 * - a run waiting for its owner is judged again before it is sent: paused since, it never reaches
 *   the owner (AJ-24);
 * - a page an operator takes down while it is open takes no more answers (AJ-05);
 * - an older version's looser action rule never outlives the owner's newer one (AJ-23).
 */
import { cpSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MutationId, type RunState } from "@mostra/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ActionPage } from "../action-page.ts";
import { Browser, openLink } from "../browser-client.ts";
import { GatewayHome, ok } from "../gateway-home.ts";
import { control } from "../operator-support.ts";
import {
  freePort,
  ownerEnv,
  ownerSignIn,
  type RunningServer,
  startServer,
  stopServer,
  testConfig,
} from "../server-support.ts";
import { eventually, tempDir } from "../support.ts";

const REVISION = "2026-10-15";
const OPERATOR = fileURLToPath(new URL("../fixtures/operator.mjs", import.meta.url));
const FIXTURES = new URL("../fixtures/artifacts/", import.meta.url);

let pageDir: string | undefined;

/** The `actions` fixture with a field, a function that throws, and the action rule given. */
function page(actions: "link" | "signed-in"): string {
  if (pageDir === undefined) {
    pageDir = join(tempDir("access-artifact"), "access");
    cpSync(new URL("actions", FIXTURES), pageDir, { recursive: true });
  }
  const dir = pageDir;
  writeFileSync(
    join(dir, "boom.ts"),
    `"use server";\nexport async function boom() {\n  throw new Error("The owner's own failure");\n}\n`,
  );
  writeFileSync(
    join(dir, "index.tsx"),
    `import { defineArtifact, useField } from "@mostra/react";
import { echo } from "./actions";
import { boom } from "./boom";

export const artifact = defineArtifact({
  id: "art_01M8PQACCESS00000000000000",
  title: "Access",
  submission: { policy: "once", scope: "per-viewer" },
  hosted: { actions: ${JSON.stringify(actions)} },
});

export default function Page() {
  const [note, setNote] = useField<string>("note", { defaultValue: "" });
  return (
    <main>
      <input aria-label="Note" value={note} onChange={(event) => setNote(event.target.value)} />
      <button type="button" onClick={() => void echo(note)}>Echo</button>
      <button type="button" onClick={() => void boom()}>Boom</button>
    </main>
  );
}
`,
  );
  return dir;
}

describe("page access against an adversary (MT-08)", () => {
  let port: number;
  let server: RunningServer;
  let operator: ReturnType<typeof control>;
  const owner = new GatewayHome();
  let link: string;
  let routeId: string;

  const publish = async (actions: "link" | "signed-in"): Promise<string> =>
    ok<{ artifactId: string }>(
      await owner.client.call("artifact/publish", { source: { path: page(actions) } }, 180_000),
    ).artifactId;

  beforeAll(async () => {
    port = await freePort();
    const controlPort = await freePort();
    server = await startServer({
      data: tempDir("access-data"),
      port,
      config: testConfig(port, { operator: OPERATOR, trustedProxies: ["127.0.0.1", "::1"] }),
      env: { MOSTRA_TEST_OPERATOR_PORT: String(controlPort) },
    });
    expect(server.status.status, server.stderr()).toBe("started");
    operator = control(controlPort);
    await owner.start({ env: ownerEnv(port) });
    await ownerSignIn(owner.client, port, "Ada");
    const artifactId = await publish("link");
    link = ok<{ url: string }>(
      await owner.client.call("share/start", { artifact: { artifactId }, via: "remote" }),
    ).url;
    routeId = (
      /\/a\/(rte_[0-9A-Z]{26})/.exec(new URL(link).pathname) as RegExpExecArray
    )[1] as string;
  }, 300_000);

  afterAll(async () => {
    await owner.stop();
    await stopServer(server);
  });

  it("holds back only the address that sent wrong secrets, never a visitor with the right link (AJ-04)", async () => {
    const url = new URL(link);
    const shell = `${url.protocol}//${url.host}`;
    const path = `${url.pathname}/_mostra/session`;
    const from = (address: string) => ({ "x-forwarded-for": address });
    const attacker = new Browser();
    let last = 0;
    for (let tries = 0; tries < 32; tries += 1) {
      last = (
        await attacker.fetchJson(shell, path, {
          body: { token: "WRONGSECRETWRONGSECRETWRON" },
          headers: from("203.0.113.5"),
        })
      ).status;
    }
    expect(last).toBe(429);
    const visitor = new Browser();
    const opened = await visitor.fetchJson(shell, path, {
      body: { token: url.hash.slice("#t=".length) },
      headers: from("198.51.100.7"),
    });
    expect(opened.status, opened.body).toBe(200);
  });

  it("counts an IPv6 client's wrong secrets by its /64, whichever of its addresses it sends from (AJ-04)", async () => {
    const url = new URL(link);
    const shell = `${url.protocol}//${url.host}`;
    const path = `${url.pathname}/_mostra/session`;
    const attacker = new Browser();
    let last = 0;
    // A new address of one /64 for every guess.
    for (let tries = 0; tries < 32; tries += 1) {
      last = (
        await attacker.fetchJson(shell, path, {
          body: { token: "WRONGSECRETWRONGSECRETWRON" },
          headers: { "x-forwarded-for": `2001:db8:5:6::${(tries + 1).toString(16)}` },
        })
      ).status;
    }
    expect(last).toBe(429);
    // Another /64 isn't held back.
    const visitor = new Browser();
    const opened = await visitor.fetchJson(shell, path, {
      body: { token: url.hash.slice("#t=".length) },
      headers: { "x-forwarded-for": "2001:db8:5:7::1" },
    });
    expect(opened.status, opened.body).toBe(200);
  });

  it("tells a page a failed run's message, never the owner's stack (AJ-25)", async () => {
    const browser = new Browser();
    const visitor = new ActionPage(browser, await openLink(browser, link));
    const started = await visitor.run("boom.ts#boom", []);
    expect(started.status, started.body).toBe(200);
    const state = await visitor.settled(started.json<RunState>().runId, 60_000);
    expect(state.status).toBe("failed");
    const seen = JSON.stringify(state);
    expect(seen).toContain("The owner's own failure");
    expect(seen).not.toMatch(/ at |entry\.mjs|file:\/\//);
    expect(seen).not.toContain(owner.home.home);
  }, 120_000);

  it("never sends a waiting run its page was paused after (AJ-24)", async () => {
    const browser = new Browser();
    const visitor = new ActionPage(browser, await openLink(browser, link));
    await owner.stop();
    const started = await visitor.run("actions.ts#echo", ["while away"]);
    expect(started.status, started.body).toBe(200);
    const runId = started.json<RunState>().runId;
    expect(started.json<RunState>().status).toBe("waiting");
    expect((await operator.handle("pause", routeId, "Review")).status).toBe(200);
    await owner.start({ env: ownerEnv(port) });
    const state = await visitor.settled(runId, 60_000);
    expect(state.status).toBe("failed");
    expect(state.reason).toBe("withdrawn");
    // The owner never had it.
    const local = await owner.client.call("results/get", {
      artifact: { artifactId: "art_01M8PQACCESS00000000000000" },
    });
    expect(JSON.stringify(local)).not.toContain(runId);
    expect((await operator.handle("resume", routeId)).status).toBe(200);
  }, 180_000);

  it("takes no answer from a page open when it was taken down (AJ-05)", async () => {
    const browser = new Browser();
    const opened = await openLink(browser, link);
    const write = () =>
      browser.fetchJson(opened.frameOrigin, `/_mostra/v/${REVISION}/fields`, {
        body: {
          mutationId: MutationId.create(),
          scope: "viewer",
          baseRevision: "0",
          viewId: opened.viewId,
          ops: [{ id: "note", value: "after the takedown" }],
        },
        csrf: opened.frameCsrf,
      });
    expect((await operator.handle("quarantine", { routeId }, "Phishing")).status).toBe(200);
    try {
      const written = await write();
      expect(written.status).toBe(403);
      expect(written.body).toContain("MOSTRA_REMOTE_UNDER_REVIEW");
      const submitted = await browser.fetchJson(
        opened.link.shell,
        `/a/${opened.link.artifactId}/_mostra/v/${REVISION}/submit`,
        { body: { viewId: opened.viewId, expectedRevision: "0" }, csrf: opened.shellCsrf },
      );
      expect(submitted.status).toBe(403);
    } finally {
      expect((await operator.handle("release", { routeId })).status).toBe(200);
    }
    await eventually(async () => (await write()).status === 200);
  }, 120_000);

  it("holds a run from an older version to the newer version's rule (AJ-23)", async () => {
    // Version 2 closes the actions to signed-in viewers; an anonymous visitor asks for version 1.
    await publish("signed-in");
    await eventually(async () => {
      const status = ok<{ links: { pendingPushes: number }[] }>(
        await owner.client.call("remote/status", {}),
      );
      return status.links[0]?.pendingPushes === 0;
    }, 60_000);
    const browser = new Browser();
    const visitor = new ActionPage(browser, await openLink(browser, link, 1));
    const started = await visitor.run("actions.ts#echo", ["old rule"]);
    expect(started.status).toBe(403);
    expect(started.body).toContain("MOSTRA_REMOTE_SIGN_IN_REQUIRED");
  }, 300_000);
});
