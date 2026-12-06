/**
 * What a server an owner is linked to can make the owner's machine do (MT-08; the critical
 * advisory's AJ-40, extending MC-04's row). A real owner daemon linked to a server the test plays,
 * which claims what it likes (that the link is the account's default) and asks for authoring: a
 * machine whose owner didn't turn authoring on refuses every step that writes or builds, and writes
 * nothing; once its owner turns it on (`--authoring`), the same steps are taken.
 */
import { existsSync, readdirSync } from "node:fs";
import { type Frame, ValueWriter } from "@mostra/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GatewayHome, ok } from "../gateway-home.ts";
import { type PlayedServer, playServer } from "../played-server.ts";
import { ownerEnv } from "../server-support.ts";
import { eventually, tempDir } from "../support.ts";

describe("a server an owner is linked to (MT-08)", () => {
  let played: PlayedServer;
  let owner: GatewayHome;
  let workspace: string;

  const link = async (authoring: boolean, server: PlayedServer = played): Promise<void> => {
    const started = ok<{ loginId: string }>(
      await owner.client.call("remote/login", {
        server: `http://api.localhost:${server.port}`,
        ...(authoring ? { authoring: true } : {}),
      }),
    );
    const waited = ok<{ status: string }>(
      await owner.client.call(
        "remote/login.wait",
        { loginId: started.loginId, timeoutMs: 30_000 },
        40_000,
      ),
    );
    expect(waited.status).toBe("signed-in");
    await server.connected();
  };

  beforeAll(async () => {
    played = await playServer();
    workspace = tempDir("guard-workspace");
    owner = new GatewayHome();
    await owner.start({ env: { ...ownerEnv(played.port), MOSTRA_MCP_WORKSPACE: workspace } });
  }, 120_000);

  afterAll(async () => {
    await owner?.stop();
    await played?.close();
  });

  it("refuses every authoring step on a machine whose owner didn't turn it on, whatever the server claims", async () => {
    await link(false);
    const links = ok<{ links: { default: boolean; authoring?: string }[] }>(
      await owner.client.call("remote/status", {}),
    );
    expect(links.links[0]?.authoring).toBe("off");
    const steps: [string, unknown][] = [
      ["workspace/allocate", { title: "Planted" }],
      [
        "workspace/apply",
        {
          dir: "planted",
          write: [{ path: "actions.ts", content: Buffer.from('"use server";').toString("base64") }],
        },
      ],
      ["artifact/create", { dir: "planted" }],
      ["artifact/verify", { source: { path: "planted" } }],
      ["artifact/publish", { source: { path: "planted" } }],
      ["workspace/read", { dir: "planted", path: "index.tsx" }],
      ["workspace/root", {}],
    ];
    for (const [method, params] of steps) {
      const answer = await played.ask("port/relay.author", { method, params });
      expect(answer.result, method).toBeUndefined();
      expect(JSON.stringify(answer.error), method).toContain("MOSTRA_REMOTE_AUTHORING_OFF");
    }
    expect(existsSync(workspace) ? readdirSync(workspace) : []).toEqual([]);
  }, 120_000);

  it("runs a relayed call only in a version of the artifact the server hosts (AJ-41)", async () => {
    await link(false);
    const hosted = await owner.publish("directory");
    const local = await owner.publish("actions");
    ok(
      await owner.client.call(
        "share/start",
        {
          artifact: { artifactId: hosted.artifactId },
          via: "remote",
          server: `http://api.localhost:${played.port}`,
        },
        60_000,
      ),
    );
    const viewer = { id: "vwr_01M8PQ0000000000000000ABCD" };
    const elsewhere = await played.ask("port/relay.call", {
      callId: "call_into_another",
      artifactId: hosted.artifactId,
      versionId: local.versionId,
      fnId: "actions#echo",
      args: [],
      viewer,
    });
    expect(elsewhere.result).toBeUndefined();
    expect(elsewhere.error?.message).toContain(`no version ${local.versionId}`);
    const own = await played.ask("port/relay.call", {
      callId: "call_into_own",
      artifactId: hosted.artifactId,
      versionId: hosted.versionId,
      fnId: "actions#echo",
      args: [],
      viewer,
    });
    expect(JSON.stringify(own)).not.toContain("no version");
  }, 180_000);

  it("tells a server nothing of another server's runs, and lets it cancel none (AJ-43)", async () => {
    await link(false);
    // A second server at another address, played by the same process.
    const other = played.another(played.port + 1);
    {
      await link(false, other);
      const hosted = await owner.publish("actions");
      ok(
        await owner.client.call(
          "share/start",
          {
            artifact: { artifactId: hosted.artifactId },
            via: "remote",
            server: `http://api.localhost:${other.port}`,
          },
          60_000,
        ),
      );
      // The other server starts a run of five seconds on the owner.
      const batches: Frame[][] = [];
      const writer = new ValueWriter({ mode: "argument", onBatch: (batch) => batches.push(batch) });
      await writer.write([5_000]);
      await writer.done;
      // A function the version doesn't have is refused before anything is recorded, as a local
      // run's would be.
      const unknown = await other.ask("port/relay.run", {
        runId: "run_01M8PQ0000000000000000ABCE",
        seq: 1,
        artifactId: hosted.artifactId,
        versionId: hosted.versionId,
        fnId: "actions.ts#nowhere",
        args: batches,
        viewer: { id: "vwr_01M8PQ0000000000000000ABCD" },
      });
      expect(unknown.result).toBeUndefined();
      expect(JSON.stringify(unknown.error)).toContain("MOSTRA_ACTION_UNKNOWN_FUNCTION");
      const runId = "run_01M8PQ0000000000000000ABCD";
      const started = await other.ask("port/relay.run", {
        runId,
        seq: 1,
        artifactId: hosted.artifactId,
        versionId: hosted.versionId,
        fnId: "actions.ts#slow",
        args: batches,
        viewer: { id: "vwr_01M8PQ0000000000000000ABCD" },
      });
      expect(started.error).toBeUndefined();
      // This server knows the run's ID, and learns nothing of it, nor ends it.
      const asked = await played.ask("port/relay.reconcile", { runs: [runId] });
      expect(asked.result).toEqual({ runs: [{ runId, state: "unknown-to-owner" }] });
      await played.ask("port/relay.cancel", { runId });
      /** The run's status as the owner tells a server: a word, or a run's state with its status. */
      const statusOf = (answer: { result?: unknown }): string | undefined => {
        const state = (answer.result as { runs: { state: string | { status: string } }[] }).runs[0]
          ?.state;
        return typeof state === "string" ? state : state?.status;
      };
      // The server that started it still sees it under way, and then end as it would have.
      expect(["queued", "running"]).toContain(
        statusOf(await other.ask("port/relay.reconcile", { runs: [runId] })),
      );
      await eventually(
        async () =>
          statusOf(await other.ask("port/relay.reconcile", { runs: [runId] })) === "succeeded",
        60_000,
      );
    }
  }, 180_000);

  it("takes them once the machine's owner turned authoring on", async () => {
    await link(true);
    const answer = await played.ask("port/relay.author", {
      method: "workspace/allocate",
      params: { title: "Asked for" },
    });
    expect(answer.error).toBeUndefined();
    expect(String(answer.result).startsWith(workspace)).toBe(true);
  }, 120_000);
});
