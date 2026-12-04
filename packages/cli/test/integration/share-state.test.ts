/**
 * #232 (MT-09): `share --cloud` carries the artifact's shared state to the hosted copy, and
 * `share stop` brings it home, through the built `mostra`, a real daemon and a real
 * `mostra-runtime server`: the same values and revision before, during and after a share; a
 * write racing the stop is never lost; a share whose link expired still hands back on stop; a
 * second share carries the state back again.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { createServer } from "node:net";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BIN, cli, envelope, eventually, type TestHome, testHome } from "../support.ts";

/** Polls an asynchronous condition until it holds, failing after `ms`. */
async function until(condition: () => Promise<boolean>, ms: number): Promise<void> {
  const deadline = Date.now() + ms;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error("the condition never held");
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

let home: TestHome;
let server: ChildProcess | undefined;
let serverPort = 0;
let operatorPort = 0;
const OPERATOR = fileURLToPath(
  new URL("../../../runtime/test/fixtures/operator.mjs", import.meta.url),
);
const SERVER_BIN = fileURLToPath(new URL("../../../runtime/dist/bin.js", import.meta.url));

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
}

/** Runs a command with --json and returns its envelope. */
async function json(args: string[]): Promise<{ ok: boolean; result?: unknown; code?: string }> {
  const ran = await cli([...args, "--json"], { env: home.env });
  const value = envelope(ran);
  return value.ok
    ? { ok: true, result: value.result }
    : { ok: false, code: value.error?.code as string };
}

/** The artifact's shared state as `mostra state get` reads it. */
async function state(
  artifact: string,
): Promise<{ revision: string; fields: Record<string, unknown> }> {
  const read = await json(["state", "get", artifact]);
  expect(read.ok, JSON.stringify(read)).toBe(true);
  const { revision, fields } = read.result as {
    revision: string;
    fields: Record<string, { value: unknown }>;
  };
  return {
    revision,
    fields: Object.fromEntries(Object.entries(fields).map(([id, field]) => [id, field.value])),
  };
}

const PAGE = `import { defineArtifact, useField } from "@mostra/react";

export const artifact = defineArtifact({ title: "Plan", submission: { policy: "epochs" } });

export default function Page() {
  const [done, setDone] = useField<Record<string, boolean>>("plan.done", {}, { scope: "artifact" });
  return (
    <main className="p-8">
      <button type="button" onClick={() => setDone({ ...done, a: true })}>
        {Object.keys(done).join(", ") || "nothing done"}
      </button>
    </main>
  );
}
`;

let data = "";
let config = "";

/** Starts the remote server on its port and data directory, once it says it started. */
async function startServer(): Promise<void> {
  const started = spawn(
    process.execPath,
    [
      SERVER_BIN,
      "server",
      "--data",
      data,
      "--config",
      config,
      "--listen",
      `127.0.0.1:${serverPort}`,
    ],
    { stdio: ["ignore", "pipe", "inherit"], env: home.env },
  );
  server = started;
  await new Promise<void>((resolve, reject) => {
    started.stdout?.setEncoding("utf8");
    started.stdout?.once("data", (line: string) =>
      line.includes('"started"') ? resolve() : reject(new Error(`server: ${line}`)),
    );
    started.once("exit", (code) => reject(new Error(`the server exited (${code})`)));
  });
}

/** Stops the remote server and waits for it to exit. */
async function stopServer(): Promise<void> {
  const running = server;
  if (running === undefined || running.exitCode !== null) return;
  const exited = new Promise((resolve) => running.once("exit", resolve));
  running.kill();
  await exited;
}

/**
 * Waits until this home's link to the server is connected: up to the binding's longest backoff
 * (60 s, with jitter) after the server came back, and a slow runner's margin.
 */
async function connected(): Promise<void> {
  await until(async () => {
    const status = await json(["status"]);
    return ((status.result as { links?: { state: string }[] }).links ?? []).some(
      (one) => one.state === "connected",
    );
  }, 150_000);
}

beforeAll(async () => {
  serverPort = await freePort();
  operatorPort = await freePort();
  home = testHome({
    MOSTRA_OFFLINE: "1",
    MOSTRA_TEST_SERVER_ADDRESS: `127.0.0.1:${serverPort}`,
    // The fixture operator module, whose limits a test sets through its control port.
    MOSTRA_TEST_OPERATOR_PORT: String(operatorPort),
  });
  data = join(home.root, "server-data");
  config = join(home.root, "server.json");
  writeFileSync(
    config,
    JSON.stringify({
      apiOrigin: `http://api.localhost:${serverPort}`,
      domains: { active: `content.localhost:${serverPort}` },
      scheme: "http",
      identityProviders: [{ id: "dev", kind: "development", label: "Development" }],
      operator: OPERATOR,
    }),
  );
  await startServer();
  // Signed in by the device grant, approved on the server's page as a person would.
  const origin = `http://api.localhost:${serverPort}`;
  const login = spawn(process.execPath, [BIN, "login", origin, "--json"], {
    env: home.env,
    cwd: home.root,
    stdio: ["pipe", "pipe", "pipe"],
  });
  login.stdin.end();
  let out = "";
  login.stdout.setEncoding("utf8");
  login.stdout.on("data", (chunk: string) => {
    out += chunk;
  });
  await eventually(() => out.includes("\n"), 60_000);
  const first = JSON.parse(out.split("\n")[0] as string) as { event: { userCode: string } };
  await new Promise<void>((resolve, reject) => {
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port: serverPort,
        path: "/device",
        method: "POST",
        setHost: false,
        headers: {
          host: `api.localhost:${serverPort}`,
          origin,
          "content-type": "application/x-www-form-urlencoded",
        },
      },
      (res) => {
        res.resume();
        res.on("end", () => resolve());
      },
    );
    req.on("error", reject);
    req.end(
      new URLSearchParams({
        user_code: first.event.userCode,
        name: "Ada",
        provider: "dev",
        decision: "approve",
      }).toString(),
    );
  });
  expect(await new Promise<number>((resolve) => login.once("close", (c) => resolve(c ?? -1)))).toBe(
    0,
  );
  await connected();
}, 180_000);

afterAll(async () => {
  server?.kill();
  await home.cleanup();
});

describe("shared state across a share (#232)", () => {
  it("is the same before, during and after a share, and a write racing the stop is never lost", async () => {
    const dir = join(home.root, "plan");
    mkdirSync(dir, { recursive: true });
    const made = await json(["new", dir, "--title", "Plan"]);
    expect(made.ok).toBe(true);
    const id = (made.result as { artifactId: string }).artifactId;
    writeFileSync(
      join(dir, "index.tsx"),
      PAGE.replace('title: "Plan"', `id: "${id}", title: "Plan"`),
    );
    expect((await json(["publish", dir])).ok).toBe(true);
    expect((await json(["state", "set", id, "plan.done", '{"a":true,"b":true,"c":true}'])).ok).toBe(
      true,
    );
    const before = await state(id);
    expect(before.fields).toEqual({ "plan.done": { a: true, b: true, c: true } });

    // Shared: the hosted copy starts at the same revision with the same values.
    const shared = await json(["share", id, "--cloud"]);
    expect(shared.ok, JSON.stringify(shared)).toBe(true);
    const shareId = (shared.result as { shareId: string }).shareId;
    expect(await state(id)).toEqual(before);

    // While shared the hosted copy is the one place it changes.
    expect((await json(["state", "set", id, "plan.done", '{"z":true}'])).ok).toBe(true);
    const during = await state(id);
    expect(during.fields).toEqual({ "plan.done": { z: true } });
    expect(Number(during.revision)).toBeGreaterThan(Number(before.revision));

    // A write racing the stop: whichever wins, an answered write is in the home after it, and a
    // refused one says where the state lives, never accepted and dropped.
    const [raced, stopped] = await Promise.all([
      json(["state", "set", id, "raced", "1"]),
      json(["share", "stop", shareId]),
    ]);
    expect(stopped.ok, JSON.stringify(stopped)).toBe(true);
    const after = await state(id);
    if (raced.ok) expect(after.fields["raced"]).toBe(1);
    else {
      expect(raced.code).toBe("MOSTRA_REMOTE_STATE_ELSEWHERE");
      expect(after.fields["raced"]).toBeUndefined();
    }
    expect(after.fields["plan.done"]).toEqual({ z: true });
    // Home again: this home's own state, read and changed here with the server down.
    await stopServer();
    expect((await json(["state", "set", id, "plan.done", '{"y":true}'])).ok).toBe(true);
    const home1 = await state(id);
    expect(home1.fields["plan.done"]).toEqual({ y: true });
    await startServer();
    await connected();

    // Shared again: the hosted copy takes this home's newer state, revision and all.
    const again = await json(["share", id, "--cloud", "--ttl", "3s"]);
    expect(again.ok, JSON.stringify(again)).toBe(true);
    expect(await state(id)).toEqual(home1);
    // Its link expires, and the artifact stays hosted, its state there.
    await until(async () => {
      const listed = await json(["share", "list", id]);
      return (listed.result as { shares: unknown[] }).shares.length === 0;
    }, 30_000);
    expect((await json(["state", "set", id, "plan.done", '{"x":true}'])).ok).toBe(true);
    const hosted = await state(id);
    // Stopping the artifact's shares hands it back though none is active.
    expect((await json(["share", "stop", id])).ok).toBe(true);
    expect(await state(id)).toEqual(hosted);
    await stopServer();
    expect((await json(["state", "set", id, "plan.done", '{"w":true}'])).ok).toBe(true);
    expect((await state(id)).fields["plan.done"]).toEqual({ w: true });
    // The server is back for the next suite: this home's binding redials while it runs, rather
    // than after a long backoff (Windows CI, run 47220266772).
    await startServer();
  }, 240_000);
});

describe("links only this computer opens (#287, #297)", () => {
  it("publish, roster add and open --viewer say so, and that they stop when Mostra idles out", async () => {
    const dir = join(home.root, "poll");
    mkdirSync(dir, { recursive: true });
    const made = await json(["new", dir, "--title", "Poll"]);
    const id = (made.result as { artifactId: string }).artifactId;
    const published = await cli(["publish", dir, "--json"], { env: home.env });
    const warned = (ran: Awaited<ReturnType<typeof cli>>) =>
      (envelope(ran).warnings as { code: string; message: string; hint?: string }[]).filter(
        (warning) => warning.code === "MOSTRA_SHARE_LINKS_LOCAL",
      );
    const [onPublish] = warned(published);
    expect(onPublish?.message).toMatch(/only on this computer/);
    // No login service runs this test home's daemon, so its links stop when it idles out.
    expect(onPublish?.message).toMatch(/30 idle minutes/);
    expect(onPublish?.hint).toMatch(/mostra daemon install/);
    const roster = await cli(["roster", "add", id, "ada", "ben"], { env: home.env });
    expect(roster.code).toBe(0);
    expect(roster.stdout).not.toMatch(/Send each person their own link/);
    expect(roster.stdout).toMatch(/These links open only on this computer/);
    expect(roster.stdout).toContain(`mostra share ${id} --cloud --respondent ada,ben`);
    expect(roster.stderr).toMatch(/MOSTRA_SHARE_LINKS_LOCAL/);
    expect(
      warned(await cli(["open", id, "--viewer", "cem", "--json"], { env: home.env })),
    ).toHaveLength(1);
    // The owner's own link, opened here, needs no warning.
    expect(warned(await cli(["open", id, "--json"], { env: home.env }))).toHaveLength(0);
  }, 120_000);
});

/** Sets the fixture operator's limits, `{}` for none. */
async function operatorLimits(limits: Record<string, unknown>): Promise<void> {
  const answer = await fetch(`http://127.0.0.1:${operatorPort}/state`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ limits }),
  });
  expect(answer.status).toBe(200);
}

describe("shared state when a share goes wrong (the review of #321)", () => {
  it("keeps the hosted state on request, stops when the server is away, and changes nothing when a share fails", async () => {
    if (server === undefined || server.exitCode !== null) await startServer();
    await connected();
    const dir = join(home.root, "review");
    mkdirSync(dir, { recursive: true });
    const made = await json(["new", dir, "--title", "Plan"]);
    const id = (made.result as { artifactId: string }).artifactId;
    writeFileSync(
      join(dir, "index.tsx"),
      PAGE.replace('title: "Plan"', `id: "${id}", title: "Plan"`),
    );
    expect((await json(["publish", dir])).ok).toBe(true);
    expect((await json(["state", "set", id, "plan.done", '{"a":true}'])).ok).toBe(true);
    expect((await json(["share", id, "--cloud"])).ok).toBe(true);
    expect((await json(["share", "stop", id])).ok).toBe(true);
    expect((await json(["state", "set", id, "plan.done", '{"b":true}'])).ok).toBe(true);

    // Finding 1: shared again keeping the hosted copy's state, which takes writes again.
    const kept = await json(["share", id, "--cloud", "--keep-hosted-state"]);
    expect(kept.ok, JSON.stringify(kept)).toBe(true);
    expect((await state(id)).fields["plan.done"]).toEqual({ a: true });
    const write = await json(["state", "set", id, "plan.done", '{"k":true}']);
    expect(write.ok, JSON.stringify(write)).toBe(true);
    expect((await json(["share", "stop", id])).ok).toBe(true);
    expect((await state(id)).fields["plan.done"]).toEqual({ k: true });

    // Finding 5: a stop of the artifact while the server is away stops what it can, and the
    // state stays hosted until a later stop brings it home.
    expect((await json(["share", id, "--cloud", "--ttl", "3s"])).ok).toBe(true);
    await until(async () => {
      const listed = await json(["share", "list", id]);
      return (listed.result as { shares: unknown[] }).shares.length === 0;
    }, 30_000);
    await stopServer();
    const away = await json(["share", "stop", id]);
    expect(away.ok, JSON.stringify(away)).toBe(true);
    await startServer();
    await connected();
    expect((await json(["share", "stop", id])).ok).toBe(true);
    await stopServer();
    expect((await json(["state", "set", id, "plan.done", '{"h":true}'])).ok).toBe(true);
    await startServer();
    await connected();

    // Finding 2: a share whose link the server refuses changes nothing: the home keeps its state.
    // The refusal names the limit's numbers (#271): in the JSON error for an agent, and in the
    // words a person reads, in units a person reads.
    const figures = { name: "links", unit: "count", limit: 1000, used: 1000, requested: 1 };
    await operatorLimits({
      link: { code: "MOSTRA_REMOTE_LIMIT_REACHED", message: "No more links.", limit: figures },
    });
    try {
      const refused = await json(["share", id, "--cloud"]);
      expect(refused.ok).toBe(false);
      const ran = await cli(["share", id, "--cloud", "--json"], { env: home.env });
      const error = envelope(ran).error as { message?: string; limit?: unknown } | undefined;
      expect(error?.limit).toEqual(figures);
      const said = "The links limit is 1,000; 1,000 is used, and this needs 1 more.";
      expect(error?.message).toContain(said);
      const plain = await cli(["share", id, "--cloud"], { env: home.env });
      expect(plain.stderr).toContain(said);
    } finally {
      await operatorLimits({});
    }
    await stopServer();
    const home2 = await json(["state", "set", id, "plan.done", '{"r":true}']);
    expect(home2.ok, JSON.stringify(home2)).toBe(true);
    expect((await state(id)).fields["plan.done"]).toEqual({ r: true });

    // Finding 7: a share that began hosting and never finished (a process stopped mid-share, or a
    // release before this one) leaves no hold on the home's writes after a restart.
    expect((await json(["daemon", "stop"])).ok).toBe(true);
    const ledger = new DatabaseSync(
      join(home.env["MOSTRA_HOME"] as string, "store", "ledger.sqlite"),
    );
    try {
      // The artifact's row as a share that never finished leaves it: active, with no route.
      const changed = ledger
        .prepare(
          "UPDATE hosted_artifact SET route_id = '', stopped_at = NULL WHERE artifact_id = ?",
        )
        .run(id);
      expect(changed.changes).toBe(1);
    } finally {
      ledger.close();
    }
    const after = await json(["state", "set", id, "plan.done", '{"u":true}']);
    expect(after.ok, JSON.stringify(after)).toBe(true);
  }, 600_000);
});
