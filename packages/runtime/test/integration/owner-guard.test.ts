/**
 * What a server an owner is linked to can make the owner's machine do (MT-08; the critical
 * advisory's AJ-40, extending MC-04's row). A real owner daemon linked to a server the test plays,
 * which claims what it likes (that the link is the account's default) and asks for authoring: a
 * machine whose owner didn't turn authoring on refuses every step that writes or builds, and writes
 * nothing; once its owner turns it on (`--authoring`), the same steps are taken.
 */
import { existsSync, readdirSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GatewayHome, ok } from "../gateway-home.ts";
import { type PlayedServer, playServer } from "../played-server.ts";
import { ownerEnv } from "../server-support.ts";
import { tempDir } from "../support.ts";

describe("a server an owner is linked to (MT-08)", () => {
  let played: PlayedServer;
  let owner: GatewayHome;
  let workspace: string;

  const link = async (authoring: boolean): Promise<void> => {
    const started = ok<{ loginId: string }>(
      await owner.client.call("remote/login", {
        server: `http://api.localhost:${played.port}`,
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
    await played.connected();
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
