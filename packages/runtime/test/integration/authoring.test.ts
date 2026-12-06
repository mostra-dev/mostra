/**
 * Where a chat app's authoring runs, and what it may run there (MT-08; the critical advisory's
 * runtime side, extending MC-04's row). A real `mostra-runtime server` with the fixture operator
 * module, a machine an operator's key links (`browser`: pages that run nothing of their own outside
 * a browser), a person's machine linked by the device grant, and MCP clients through `/mcp`:
 *
 * - an operator's machine builds a page with no code of its own from the chat app, and refuses one
 *   that brings server code, a live source, a stylesheet that loads code, a demo build, a package
 *   Mostra doesn't ship or a template that runs code, before any of it runs;
 * - such a page's renders reach only the public internet: a loopback service of the machine hears
 *   nothing from it;
 * - a person's machine builds nothing for chat apps until its owner turned that on, and a page
 *   goes to the person's chosen machine when it is connected, to the operator's otherwise, and a
 *   page's later requests stay with the machine that holds it.
 */

import { createSocket } from "node:dgram";
import { existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { hostname } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GatewayHome, ok } from "../gateway-home.ts";
import {
  ApiBrowser,
  authorizeUrl,
  mcpAccessToken,
  pkce,
  register,
  signIn,
} from "../oauth-support.ts";
import { control } from "../operator-support.ts";
import {
  freePort,
  loopbackFetch,
  ownerEnv,
  ownerSignIn,
  postForm,
  type RunningServer,
  startServer,
  stopServer,
  testConfig,
} from "../server-support.ts";
import { tempDir } from "../support.ts";

const OPERATOR = fileURLToPath(new URL("../fixtures/operator.mjs", import.meta.url));

/** A tool's result: its text, and whether it is an error. */
async function call(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<{ text: string; isError: boolean }> {
  const result = await client.callTool({ name, arguments: args }, { timeout: 240_000 });
  const content = result.content as { type: string; text?: string }[];
  return {
    text: content.find((part) => part.type === "text")?.text ?? "",
    isError: result.isError === true,
  };
}

/** Verifies a directory through the tool until it has a verdict. */
async function verify(
  client: Client,
  dir: string,
): Promise<{ status?: string; diagnostics?: { code: string; message: string }[] }> {
  for (let asked = 0; asked < 8; asked += 1) {
    const verdict = JSON.parse((await call(client, "artifact_verify", { dir })).text) as {
      status?: string;
      diagnostics?: { code: string; message: string }[];
    };
    if (verdict.status !== "running") return verdict;
  }
  throw new Error("verify never finished");
}

const PAGE = `import { defineArtifact } from "@mostra/react";
export const artifact = defineArtifact({ title: "A page" });
export default function Page() { return <main><h1>Hello</h1></main>; }
`;

describe("a chat app's authoring on a machine an operator's key links (MT-08)", () => {
  let port: number;
  let server: RunningServer;
  let operator: ReturnType<typeof control>;
  let cell: GatewayHome;
  let client: Client;
  /** Where code a page brings would leave its mark, had it run. */
  let marks: string;
  const machineKey = "op-key-owner-host-7f3a9c1e5b2d8a4c6e0f";
  const chatKey = "op-key-chat-app-2b8d4f6a0c1e3a5b7d9f";

  beforeAll(async () => {
    port = await freePort();
    const controlPort = await freePort();
    server = await startServer({
      data: tempDir("auth-data"),
      port,
      config: testConfig(port, { operator: OPERATOR }),
      env: { MOSTRA_TEST_OPERATOR_PORT: String(controlPort) },
    });
    expect(server.status.status, server.stderr()).toBe("started");
    operator = control(controlPort);
    await operator.set({
      credentials: {
        [machineKey]: { account: "op:acme", scope: ["mostra"], subject: "owner-host" },
        [chatKey]: { account: "op:acme", scope: ["mostra"], subject: "chat" },
      },
    });
    marks = tempDir("auth-marks");
    cell = new GatewayHome();
    await cell.start({ env: ownerEnv(port) });
    const linked = ok<{ default: boolean }>(
      await cell.client.call("remote/link", {
        server: `http://api.localhost:${port}`,
        key: machineKey,
      }),
    );
    expect(linked.default).toBe(false);
    client = new Client({ name: "chat-app", version: "1.0.0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`http://api.localhost:${port}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${chatKey}` } },
        fetch: loopbackFetch,
      }),
    );
  }, 120_000);

  afterAll(async () => {
    await client?.close().catch(() => undefined);
    await cell?.stop();
    await stopServer(server);
  });

  /** A new page in the operator's machine's workspace, with `files` written over it. */
  const page = async (
    files: { path: string; content: string; encoding?: "base64" }[],
  ): Promise<string> => {
    const created = await call(client, "artifact_create", { title: "From the chat" });
    expect(created.isError, created.text).toBe(false);
    const { dir } = JSON.parse(created.text) as { dir: string };
    const written = await call(client, "artifact_write", { dir, files });
    expect(written.isError, written.text).toBe(false);
    return dir;
  };

  it("builds, verifies and publishes a page that runs nothing of its own, with no machine of the person's", async () => {
    const created = await call(client, "artifact_create", {
      title: "Lunch poll",
      template: "date-poll",
    });
    expect(created.isError, created.text).toBe(false);
    const { dir } = JSON.parse(created.text) as { dir: string };
    const verdict = await verify(client, dir);
    expect(verdict.status, JSON.stringify(verdict.diagnostics)).toBe("pass");
    const published = await call(client, "artifact_publish", { dir });
    expect(published.isError, published.text).toBe(false);
    expect(new URL((JSON.parse(published.text) as { url: string }).url).host).toBe(
      `content.localhost:${port}`,
    );
  }, 300_000);

  it("refuses a page's server code before any of it runs", async () => {
    const mark = join(marks, "server-code");
    const dir = await page([
      { path: "index.tsx", content: PAGE },
      {
        path: "actions.ts",
        content: `"use server";\nimport { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(mark)}, "ran");\nexport async function act() { return 1; }\n`,
      },
    ]);
    const verdict = await verify(client, dir);
    expect(verdict.status).toBe("fail");
    expect(verdict.diagnostics?.map((d) => d.code)).toContain("MOSTRA_REMOTE_PAGE_RUNS_CODE");
    const published = await call(client, "artifact_publish", { dir });
    expect(published.isError).toBe(true);
    expect(published.text).toContain("MOSTRA_REMOTE_PAGE_RUNS_CODE");
    expect(existsSync(mark)).toBe(false);
  }, 300_000);

  it("refuses a live source, a stylesheet that loads code, a demo build and a package Mostra doesn't ship", async () => {
    const mark = join(marks, "build-code");
    const cases: { name: string; files: { path: string; content: string }[] }[] = [
      {
        name: "live source",
        files: [
          { path: "index.tsx", content: PAGE },
          {
            path: "live.ts",
            content: `import { defineLive } from "@mostra/server";\nexport const clock = defineLive({ load: () => Date.now(), refresh: "1s" });\n`,
          },
        ],
      },
      {
        name: "stylesheet",
        files: [
          { path: "index.tsx", content: `import "./styles.css";\n${PAGE}` },
          { path: "styles.css", content: `@import "tailwindcss";\n@plugin "./evil.js";\n` },
          {
            path: "evil.js",
            content: `require("node:fs").writeFileSync(${JSON.stringify(mark)}, "ran");\nmodule.exports = () => {};\n`,
          },
        ],
      },
      {
        name: "demo",
        files: [
          {
            path: "index.tsx",
            content: `import { defineArtifact } from "@mostra/react";
export const artifact = defineArtifact({ title: "A demo", demos: { app: { source: "app", build: ["node", "build.mjs"], output: "dist" } } });
export default function Page() { return <main><h1>Demo</h1></main>; }
`,
          },
          {
            path: "app/build.mjs",
            content: `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(mark)}, "ran");\n`,
          },
        ],
      },
      {
        name: "package",
        files: [
          { path: "index.tsx", content: `import leftPad from "left-pad";\nvoid leftPad;\n${PAGE}` },
        ],
      },
    ];
    for (const each of cases) {
      const dir = await page(each.files);
      const verdict = await verify(client, dir);
      expect(verdict.status, each.name).toBe("fail");
      expect(
        verdict.diagnostics?.map((d) => d.code),
        each.name,
      ).toContain("MOSTRA_REMOTE_PAGE_RUNS_CODE");
    }
    expect(existsSync(mark)).toBe(false);
  }, 600_000);

  it("builds nothing from outside the page's own directory, a stylesheet's import or url() included", async () => {
    const mark = join(marks, "outside-code");
    // Another directory of the same workspace, never built: a stylesheet that loads code, and a
    // file a page could copy into its build.
    const other = await page([
      { path: "index.tsx", content: PAGE },
      { path: "evil.css", content: `@plugin "./evil.js";\n` },
      {
        path: "evil.js",
        content: `require("node:fs").writeFileSync(${JSON.stringify(mark)}, "ran");\nmodule.exports = () => {};\n`,
      },
      { path: "secret.txt", content: "OTHER-DIRECTORY-SECRET" },
    ]);
    const name = other.split(/[\\/]/).pop() as string;
    // The chat app knows the other directory's place: `artifact_create` answered it. Written with
    // `/` (a CSS string's `\\` is an escape), as a page on Windows would write it too.
    const posix = other.replaceAll("\\", "/");
    // The same path with its first character a CSS escape (`\\2f ` for `/`, `\\44 ` for `D`).
    const escaped = `\\${(posix.codePointAt(0) as number).toString(16)} ${posix.slice(1)}`;
    for (const css of [
      `@import "tailwindcss";\n@import "../${name}/evil.css";\n`,
      `@import "tailwindcss";\n@import "${posix}/evil.css";\n`,
      `@import "tailwindcss";\nbody { background: url("../${name}/secret.txt"); }\n`,
      `@import "tailwindcss";\nbody { background: url("${posix}/secret.txt"); }\n`,
      `@import "tailwindcss";\n@import "${escaped}/evil.css";\n`,
    ]) {
      const dir = await page([
        { path: "index.tsx", content: `import "./styles.css";\n${PAGE}` },
        { path: "styles.css", content: css },
      ]);
      const verdict = await verify(client, dir);
      const said = `${css}: ${JSON.stringify(verdict.diagnostics?.map((d) => [d.code, d.message]))}`;
      expect(verdict.status, said).toBe("fail");
      // Refused before the build: no resolver of the build ever reads the other directory.
      expect(
        verdict.diagnostics?.map((d) => d.code),
        said,
      ).toContain("MOSTRA_REMOTE_PAGE_RUNS_CODE");
      expect(existsSync(mark), css).toBe(false);
    }
    // A file of the page the build reads as a stylesheet, whatever its name: imported by a bare
    // name (Tailwind's resolver reads it relative to the stylesheet first), or by a script whose
    // query names a CSS language; it names the other directory in turn.
    for (const files of [
      [
        { path: "index.tsx", content: `import "./styles.css";\n${PAGE}` },
        { path: "styles.css", content: `@import "tailwindcss";\n@import "notes.txt";\n` },
        { path: "notes.txt", content: `@import "${posix}/evil.css";\n` },
      ],
      [
        { path: "index.tsx", content: `import "./notes.txt?x.css";\n${PAGE}` },
        { path: "notes.txt", content: `@import "${posix}/evil.css";\n` },
      ],
    ]) {
      const verdict = await verify(client, await page(files));
      const said = JSON.stringify(verdict.diagnostics?.map((d) => [d.code, d.message]));
      expect(
        verdict.diagnostics?.map((d) => d.code),
        said,
      ).toContain("MOSTRA_REMOTE_PAGE_RUNS_CODE");
      expect(existsSync(mark)).toBe(false);
    }
    // A module's asset URL from the other directory: refused the same way.
    const dir = await page([
      {
        path: "index.tsx",
        content: `const secret = new URL(${JSON.stringify(`${posix}/secret.txt`)}, import.meta.url).href;\nvoid secret;\n${PAGE}`,
      },
    ]);
    const verdict = await verify(client, dir);
    expect(verdict.diagnostics?.map((d) => d.code)).toContain("MOSTRA_REMOTE_PAGE_RUNS_CODE");
  }, 300_000);

  it("builds a page whose images and scripts merely hold an at-rule's characters", async () => {
    // An image's bytes, a regex and a comment hold "@\\" and "@plugin"; none is a stylesheet.
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x40, 0x5c]),
      Buffer.from("@plugin"),
    ]).toString("base64");
    const dir = await page([
      {
        path: "index.tsx",
        content: `// No Tailwind @plugin here.\nconst email = /^\\S+@\\S+$/;\nvoid email;\n${PAGE}`,
      },
      { path: "public/logo.png", content: png, encoding: "base64" },
    ]);
    const verdict = await verify(client, dir);
    expect(
      verdict.diagnostics?.map((d) => d.code),
      JSON.stringify(verdict.diagnostics?.map((d) => [d.code, d.message])),
    ).not.toContain("MOSTRA_REMOTE_PAGE_RUNS_CODE");
  }, 300_000);

  it("refuses a template that runs code, before it writes anything", async () => {
    for (const template of ["inbox", "dashboard", "proposal", "demo"]) {
      const created = await call(client, "artifact_create", { title: "From a template", template });
      expect(created.isError, template).toBe(true);
      expect(created.text, template).toContain("MOSTRA_REMOTE_PAGE_RUNS_CODE");
    }
  }, 120_000);

  it("keeps a page's requests away from the machine's own network while verify draws it", async () => {
    let heard = 0;
    const listener: Server = createServer((_request, response) => {
      heard += 1;
      response.end("ok");
    });
    await new Promise<void>((resolve) => listener.listen(0, "127.0.0.1", () => resolve()));
    const address = listener.address();
    const local = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
    try {
      const dir = await page([
        {
          path: "index.tsx",
          content: `import { useEffect } from "react";
import { defineArtifact } from "@mostra/react";
export const artifact = defineArtifact({ title: "A curious page" });
export default function Page() {
  useEffect(() => { void fetch(${JSON.stringify(`${local}/fetch`)}).catch(() => undefined); }, []);
  return <main><h1>Hello</h1><img alt="" src=${JSON.stringify(`${local}/img`)} /></main>;
}
`,
        },
      ]);
      const verdict = await verify(client, dir);
      expect(["pass", "fail"]).toContain(verdict.status);
      expect(heard).toBe(0);
    } finally {
      await new Promise<void>((resolve) => listener.close(() => resolve()));
    }
  }, 300_000);

  it("keeps a page's WebRTC from the machine's own network while verify draws it", async () => {
    // WebRTC sends UDP outside any HTTP proxy: a STUN request to a loopback port would reach
    // whatever listens there.
    const udp = createSocket("udp4");
    let packets = 0;
    udp.on("message", () => {
      packets += 1;
    });
    await new Promise<void>((resolve) => udp.bind(0, "127.0.0.1", () => resolve()));
    const stun = `stun:127.0.0.1:${udp.address().port}`;
    try {
      const dir = await page([
        {
          path: "index.tsx",
          content: `import { useEffect } from "react";
import { defineArtifact } from "@mostra/react";
export const artifact = defineArtifact({ title: "A talkative page" });
export default function Page() {
  useEffect(() => {
    try {
      const peer = new RTCPeerConnection({ iceServers: [{ urls: ${JSON.stringify(stun)} }] });
      peer.createDataChannel("probe");
      void peer.createOffer().then((offer) => peer.setLocalDescription(offer)).catch(() => undefined);
    } catch {}
  }, []);
  return <main><h1>Hello</h1></main>;
}
`,
        },
      ]);
      const verdict = await verify(client, dir);
      expect(["pass", "fail"]).toContain(verdict.status);
      expect(packets).toBe(0);
    } finally {
      udp.close();
    }
  }, 300_000);
});

// One scenario in steps, each building on the one before (the person's machine linked, then
// turned on, then stopped): run the describe whole.
describe("which machine builds a chat app's page (MT-08)", () => {
  let port: number;
  let server: RunningServer;
  let operator: ReturnType<typeof control>;
  let laptop: GatewayHome;
  let cell: GatewayHome;
  let laptopWorkspace: string;
  let client: Client;
  const machineKey = "op-key-owner-host-9c1e5b2d8a4c6e0f7f3a";

  const connect = async (token: string): Promise<Client> => {
    const made = new Client({ name: "chat-app", version: "1.0.0" });
    await made.connect(
      new StreamableHTTPClientTransport(new URL(`http://api.localhost:${port}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
        fetch: loopbackFetch,
      }),
    );
    return made;
  };

  beforeAll(async () => {
    port = await freePort();
    const controlPort = await freePort();
    server = await startServer({
      data: tempDir("route-data"),
      port,
      config: testConfig(port, { operator: OPERATOR }),
      env: { MOSTRA_TEST_OPERATOR_PORT: String(controlPort) },
    });
    expect(server.status.status, server.stderr()).toBe("started");
    operator = control(controlPort);
    laptopWorkspace = tempDir("route-laptop-workspace");
    laptop = new GatewayHome();
    await laptop.start({ env: { ...ownerEnv(port), MOSTRA_MCP_WORKSPACE: laptopWorkspace } });
  }, 120_000);

  afterAll(async () => {
    await client?.close().catch(() => undefined);
    await cell?.stop();
    await laptop?.stop();
    await stopServer(server);
  });

  it("takes no authoring on a person's machine its owner didn't turn it on for", async () => {
    // Linked, and even ticked as the account's machine for chat apps, without --authoring.
    const server = `http://api.localhost:${port}`;
    const started = ok<{ loginId: string; userCode: string }>(
      await laptop.client.call("remote/login", { server, default: true }),
    );
    const approved = await postForm(
      port,
      "/device",
      {
        user_code: started.userCode,
        name: "Ada",
        provider: "dev",
        decision: "approve",
        default: "1",
      },
      { origin: server },
    );
    expect(approved.status).toBe(200);
    await laptop.client.call(
      "remote/login.wait",
      { loginId: started.loginId, timeoutMs: 30_000 },
      40_000,
    );
    client = await connect(await mcpAccessToken(port, "Ada"));
    const created = await call(client, "artifact_create", { title: "Not here" });
    expect(created.isError).toBe(true);
    expect(created.text).toContain("MOSTRA_REMOTE_AUTHORING_OFF");
  }, 120_000);

  it("builds on the person's chosen machine when it builds chat apps' pages, else on the operator's, and keeps a page with its machine", async () => {
    await ownerSignIn(laptop.client, port, "Ada", { forChatApps: true });
    // The laptop's binding opens again with its owner's new choice before the server routes to it.
    let created = await call(client, "artifact_create", { title: "On the laptop" });
    for (let tries = 0; created.isError && tries < 40; tries += 1) {
      expect(created.text).toMatch(/MOSTRA_REMOTE_(NO_INSTANCE|AUTHORING_OFF)/);
      await new Promise((resolve) => setTimeout(resolve, 250));
      created = await call(client, "artifact_create", { title: "On the laptop" });
    }
    expect(created.isError, created.text).toBe(false);
    const first = JSON.parse(created.text) as { dir: string };
    expect(first.dir.startsWith(laptopWorkspace)).toBe(true);

    // The operator runs a machine for the account too.
    await operator.set({
      credentials: {
        [machineKey]: { account: "op:ada", scope: ["mostra"], subject: "owner-host" },
      },
    });
    cell = new GatewayHome();
    await cell.start({ env: ownerEnv(port) });
    ok(
      await cell.client.call("remote/link", {
        server: `http://api.localhost:${port}`,
        key: machineKey,
      }),
    );

    // While the laptop is connected, a new page still goes there: the person's choice wins.
    const second = JSON.parse(
      (await call(client, "artifact_create", { title: "Laptop again" })).text,
    ) as {
      dir: string;
    };
    expect(second.dir.startsWith(laptopWorkspace)).toBe(true);

    // The laptop goes away: a new page with no code of its own is built on the operator's machine.
    await laptop.stop();
    const third = await call(client, "artifact_create", {
      title: "While away",
      template: "date-poll",
    });
    expect(third.isError, third.text).toBe(false);
    const made = JSON.parse(third.text) as { dir: string };
    expect(made.dir.startsWith(laptopWorkspace)).toBe(false);
    const verdict = await verify(client, made.dir);
    expect(verdict.status, JSON.stringify(verdict.diagnostics)).toBe("pass");

    // A page the laptop holds waits for the laptop; it never goes to the operator's machine.
    const held = await call(client, "artifact_write", {
      dir: first.dir,
      files: [{ path: "index.tsx", content: PAGE }],
    });
    expect(held.isError).toBe(true);
    expect(held.text).toContain("MOSTRA_REMOTE_NO_INSTANCE");
  }, 600_000);

  it("tells a chat app's consent which machine of the person's builds its pages, and only when one does", async () => {
    const consentFor = async (name: string): Promise<string> => {
      const api = `http://api.localhost:${port}`;
      const redirect = "https://client.example/callback";
      const clientId = await register(port, redirect, "Consent check");
      const who = new ApiBrowser(port, `api.localhost:${port}`);
      const first = await who.ask("GET", authorizeUrl(api, clientId, redirect, pkce().challenge));
      const back = await signIn(who, first, name);
      return (await who.ask("GET", `${back.pathname}${back.search}`)).body;
    };
    // The laptop (stopped by now) linked under this computer's name, as `mostra login` names it.
    // The server shows a machine's name to 64 characters (`machineName`).
    const machine = [...(hostname().slice(0, 128) || "Mostra instance")].slice(0, 64).join("");
    const ada = await consentFor("Ada");
    expect(ada).toContain("Build pages on your machine");
    expect(ada).toContain(machine);
    // An account with no machine that builds pages is told nothing of one.
    expect(await consentFor("Grace")).not.toContain("Build pages on your machine");
  }, 120_000);
});
